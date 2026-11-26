import { describe, expect, it } from 'vitest';
import { fitConcentration, fitMoran, validateSpatialAdjacency } from './spatial';
import golden from './testData/spatial-r.json';

describe('concentração espacial', () => {
  it('inclui as unidades com oferta zero no universo da curva de Lorenz', () => {
    const expected = golden.concentration;
    const result = fitConcentration([...expected.values].reverse());
    expect(result.unitCount).toBe(5);
    expect(result.total).toBeCloseTo(expected.total, 14);
    expect(result.gini).toBeCloseTo(expected.gini, 14);
    expect(result.hhi).toBeCloseTo(expected.hhi, 14);
    expect(result.lorenz.map(({ unitShare }) => unitShare)).toEqual([0, 0.2, 0.4, 0.6, 0.8, 1]);
    result.lorenz.forEach(({ valueShare }, i) => expect(valueShare).toBeCloseTo(expected.lorenz[i], 14));
  });

  it('reconhece oferta uniforme e oferta concentrada em uma única unidade', () => {
    expect(fitConcentration([1, 1, 1, 1])).toMatchObject({
      gini: 0, hhi: 0.25, lorenz: [0, 0.25, 0.5, 0.75, 1].map((share) => ({ unitShare: share, valueShare: share })),
    });
    expect(fitConcentration([1, 0, 0, 0])).toMatchObject({ gini: 0.75, hhi: 1 });
    expect(fitConcentration([5])).toMatchObject({ gini: 0, hhi: 1 });
  });

  it('requer medidas não negativas e um total positivo', () => {
    expect(() => fitConcentration([0, 0])).toThrow(/total positivo/);
    for (const values of [[], [-1, 3], [Number.NaN, 3], [Infinity]]) {
      expect(() => fitConcentration(values)).toThrow(/finitos e não negativos/);
    }
    expect(() => fitConcentration([Number.MAX_VALUE, Number.MAX_VALUE])).toThrow(/reescale/i);
  });
});

describe('Moran global e local', () => {
  it('reproduz estatísticas, permutações, ajuste de Benjamini–Hochberg e pesos da referência R', () => {
    const result = fitMoran(golden.observations, golden.adjacency, golden.config);
    expect(result.grain).toBe('regiao-saude');
    expect(result.version).toBe('sintetica-v1');
    expect(result.global.statistic).toBeCloseTo(golden.global.statistic, 13);
    expect(result.global.expected).toBeCloseTo(golden.global.expected, 13);
    expect(result.global.pValue).toBe(golden.global.pValue);
    expect(result.local.map(({ id }) => id)).toEqual(golden.effective);
    expect(result.weights.map(({ id }) => id)).toEqual(golden.effective);
    result.weights.forEach(({ id, neighbors }, i) => {
      expect(neighbors.some((neighbor) => neighbor.id === id)).toBe(false);
      expect(neighbors.reduce((sum, { weight }) => sum + weight, 0)).toBeCloseTo(1, 14);
      for (const [j, effectiveId] of golden.effective.entries()) {
        const weight = neighbors.find((neighbor) => neighbor.id === effectiveId)?.weight ?? 0;
        expect(weight).toBeCloseTo(golden.weights[i][j], 14);
      }
    });
    result.local.forEach((row, i) => {
      const expected = golden.local[i];
      for (const key of ['statistic', 'expected', 'standardizedValue', 'spatialLag', 'pAdjustedBh'] as const) {
        expect(row[key]).toBeCloseTo(expected[key], 13);
      }
      expect(row.pValue).toBe(expected.pValue);
      expect(row.neighborCount).toBe(result.weights[i].neighbors.length);
      expect(row.quadrant).toBe(i < 4 ? 'LL' : 'HH');
    });
  });

  it('distingue ilhas, valores ausentes e códigos sem geometria', () => {
    const result = fitMoran(golden.observations, golden.adjacency, golden.config);
    expect(result.isolates).toEqual(['ILHA', 'J']);
    expect(result.missingGeometry).toEqual(['SEM_GEOMETRIA']);
    expect(result.missingValues).toEqual(['K']);
    expect(result.geometryWithoutObservations).toEqual(['OFF']);
    expect(result.warnings).toEqual([
      expect.stringMatching(/sem código correspondente na geografia/),
      expect.stringMatching(/sem valor finito/),
      expect.stringMatching(/sem vizinhos efetivos/),
    ]);
    const modified = golden.observations.map((row) =>
      result.isolates.includes(row.id) || result.missingGeometry.includes(row.id) ? { ...row, value: 1e60 } : row,
    );
    expect(fitMoran(modified, golden.adjacency, golden.config)).toEqual(result);
  });

  it('reproduz todos os resultados com a mesma semente, inclusive após reordenar as entradas', () => {
    const result = fitMoran(golden.observations, golden.adjacency, golden.config);
    const neighbors = Object.fromEntries(Object.entries(golden.adjacency.neighbors).reverse()
      .map(([id, adjacent]) => [id, [...adjacent].reverse()]));
    expect(fitMoran([...golden.observations].reverse(), { ...golden.adjacency, neighbors }, golden.config)).toEqual(result);
    expect(fitMoran(golden.observations, golden.adjacency, { ...golden.config, seed: 33 })
      .local.map(({ pValue }) => pValue)).not.toEqual(result.local.map(({ pValue }) => pValue));
  });

  it('inclui empates no valor p bilateral e usa a variância populacional', () => {
    const adjacency = { grain: 'municipio', version: 'sintetica-v1', neighbors: { a: ['b'], b: ['a'] } };
    const observations = [{ id: 'a', value: -Number.MAX_VALUE }, { id: 'b', value: Number.MAX_VALUE }];
    const result = fitMoran(observations, adjacency, { permutations: 7, seed: 0 });
    expect(result.global).toEqual({ statistic: -1, expected: -1, pValue: 1 });
    expect(result.local).toMatchObject([
      { id: 'a', statistic: -1, expected: -1, quadrant: 'LH', pValue: 1, pAdjustedBh: 1 },
      { id: 'b', statistic: -1, expected: -1, quadrant: 'HL', pValue: 1, pAdjustedBh: 1 },
    ]);
    expect(fitMoran(observations, adjacency, { permutations: 0 }).global)
      .toEqual({ statistic: -1, expected: -1, pValue: null });
  });

  it('preserva os diagnósticos nas amostras sem pares ou sem variação', () => {
    const adjacency = { grain: 'municipio', version: 'sintetica-v1', neighbors: { a: ['b'], b: ['a'] } };
    const noPairs = fitMoran([{ id: 'a', value: 2 }], adjacency);
    expect(noPairs.isolates).toEqual(['a']);
    expect(noPairs.geometryWithoutObservations).toEqual(['b']);
    expect(noPairs.local).toEqual([]);
    expect(noPairs.global).toEqual({ statistic: null, expected: null, pValue: null });
    const noVariance = fitMoran([{ id: 'a', value: 2 }, { id: 'b', value: 2 }], adjacency);
    expect(noVariance.global).toEqual(noPairs.global);
    expect(noVariance.local).toMatchObject([
      { id: 'a', statistic: null, quadrant: null, pValue: null, pAdjustedBh: null },
      { id: 'b', statistic: null, quadrant: null, pValue: null, pAdjustedBh: null },
    ]);
    expect(noVariance.warnings).toContainEqual(expect.stringMatching(/variação/));
  });

  it('valida metadados, simetria e unicidade das chaves', () => {
    expect(() => validateSpatialAdjacency({ ...golden.adjacency, version: '' })).toThrow(/versão/);
    expect(() => validateSpatialAdjacency({ ...golden.adjacency, neighbors: { A: ['B'], B: [] } })).toThrow(/dois sentidos/);
    expect(() => validateSpatialAdjacency({ ...golden.adjacency, neighbors: { A: ['B'] } })).toThrow(/dois sentidos/);
    expect(() => validateSpatialAdjacency({ ...golden.adjacency, neighbors: { A: ['A'] } })).toThrow(/si mesma/);
    expect(() => validateSpatialAdjacency({ ...golden.adjacency, neighbors: { A: ['B', 'B'], B: ['A'] } }))
      .toThrow(/duplicados/);
    expect(() => fitMoran([golden.observations[0], ...golden.observations], golden.adjacency))
      .toThrow(/mais de uma observação/);
    expect(() => fitMoran(golden.observations, golden.adjacency, { permutations: 0.5 })).toThrow(/inteiro não negativo/);
    expect(() => fitMoran(golden.observations, golden.adjacency, { seed: -1 })).toThrow(/32 bits/);
  });
});
