import { describe, expect, it } from 'vitest';
import { estimateMatchedATT, fitPropensity, type PropensityInput } from './propensity';
import golden from './testData/propensity-r.json';

const input = golden.input as PropensityInput;
const design = () => fitPropensity(input);

function oneCovariate(controls: number[], exposed: number[]): PropensityInput {
  return {
    covariates: [{ name: 'baseline', kind: 'numeric', timing: 'pre-exposure' }],
    hospitals: [
      ...controls.map((baseline, i) => ({ id: `C${i}`, treated: 0 as const, baseline: { baseline } })),
      ...exposed.map((baseline, i) => ({ id: `T${i}`, treated: 1 as const, baseline: { baseline } })),
    ],
  };
}

describe('escore de propensão hospitalar', () => {
  it('reproduz glm do R, suporte, caliper, pares sem reposição e balanço pré e pós-pareamento', () => {
    const result = design();
    expect(result.unit).toBe('hospital');
    expect(result.estimand).toBe('att-matched-treated-hospitals');
    expect(result.assignmentCoefficients.map(({ term }) => term)).toEqual(golden.coefficients.map(({ term }) => term));
    result.assignmentCoefficients.forEach(({ beta }, i) => expect(beta).toBeCloseTo(golden.coefficients[i].beta, 10));
    expect(result.pooledLogitSd).toBeCloseTo(golden.pooledLogitSd, 11);
    expect(result.caliper).toBeCloseTo(golden.caliper, 11);
    for (const group of ['treated', 'control', 'common'] as const) {
      result.support[group].forEach((limit, i) => expect(limit).toBeCloseTo(golden.support[group][i], 10));
    }
    expect(result.diagnostics).toEqual(golden.diagnostics);
    expect(result.hospitals).toHaveLength(golden.hospitals.length);
    result.hospitals.forEach((row, i) => {
      const { score, logit, ...expected } = golden.hospitals[i];
      expect(row).toMatchObject(expected);
      expect(row.logit).toBeCloseTo(logit, 10);
      expect(row.score).toBeCloseTo(score, 10);
    });
    expect(result.pairs).toHaveLength(golden.pairs.length);
    result.pairs.forEach(({ distance, ...ids }, i) => {
      expect(golden.pairs[i]).toMatchObject(ids);
      expect(distance).toBeCloseTo(golden.pairs[i].distance, 11);
      expect(distance).toBeLessThanOrEqual(result.caliper);
    });
    expect(new Set(result.pairs.flatMap(({ treatedId, controlId }) => [treatedId, controlId])).size)
      .toBe(2 * result.pairs.length);
    expect(result.balance).toHaveLength(golden.balance.length);
    result.balance.forEach(({ name, standardizer, before, after }, i) => {
      expect(name).toBe(golden.balance[i].name);
      expect(standardizer).toBeCloseTo(golden.balance[i].standardizer, 12);
      expect(before).toBeCloseTo(golden.balance[i].before, 12);
      expect(after).toBeCloseTo(golden.balance[i].after, 12);
    });
    expect(result.warnings).toContainEqual(expect.stringMatching(/13 hospitais expostos pareados de 16/));
  });

  it('desempata pelo código hospitalar e é invariável à ordem de importação', () => {
    const tied = oneCovariate([1, 1, 4, 4], [1, 1, 4, 4]);
    const result = fitPropensity(tied);
    expect(result.pairs.map(({ treatedId, controlId }) => [treatedId, controlId]).sort()).toEqual([
      ['T0', 'C0'], ['T1', 'C1'], ['T2', 'C2'], ['T3', 'C3'],
    ]);
    expect(fitPropensity({ ...tied, hospitals: [...tied.hospitals].reverse() })).toEqual(result);
  });

  it('exige covariáveis basais hospitalares e uma observação por hospital', () => {
    expect(() => fitPropensity({ ...input, covariates: [] })).toThrow(expect.objectContaining({ code: 'BASELINE_REQUIRED' }));
    const missing = { ...input.hospitals[0], baseline: {} };
    expect(() => fitPropensity({ ...input, hospitals: [missing, ...input.hospitals.slice(1)] }))
      .toThrow(expect.objectContaining({ code: 'BASELINE_REQUIRED' }));
    expect(() => fitPropensity({ ...input, hospitals: [input.hospitals[0], ...input.hospitals] }))
      .toThrow(expect.objectContaining({ code: 'INVALID_HOSPITAL_DESIGN' }));
    expect(() => fitPropensity(oneCovariate([1, 1], [1, 1])))
      .toThrow(expect.objectContaining({ code: 'INVALID_HOSPITAL_DESIGN' }));
  });

  it('devolve falha de positividade com separação ou nenhum par no caliper', () => {
    expect(() => fitPropensity(oneCovariate([1, 2, 3, 4], [21, 22, 23, 24])))
      .toThrow(expect.objectContaining({ code: 'POSITIVITY_FAILURE' }));
    expect(() => fitPropensity(oneCovariate([0, 10, 12], [2, 3, 5])))
      .toThrow(expect.objectContaining({ code: 'POSITIVITY_FAILURE', message: expect.stringMatching(/nenhum par/i) }));
  });
});

describe('ATT hospitalar pareado', () => {
  it('reproduz t.test pareado em R para o estimando entre hospitais expostos pareados', () => {
    const result = estimateMatchedATT(design(), golden.outcomes);
    expect(result.estimand).toBe('att-matched-treated-hospitals');
    expect(result.unit).toBe('hospital');
    expect(result.df).toEqual(golden.att.df);
    for (const field of ['estimate', 'treatedMean', 'controlMean', 'se'] as const) {
      expect(result[field]).toBeCloseTo(golden.att[field], 13);
    }
    expect(result.ci95?.[0]).toBeCloseTo(golden.att.ci95[0], 10);
    expect(result.ci95?.[1]).toBeCloseTo(golden.att.ci95[1], 10);
    expect(result.p! / golden.att.p).toBeCloseTo(1, 5);
    result.pairs.forEach(({ difference }, i) => expect(difference).toBeCloseTo(golden.pairs[i].difference, 13));
  });

  it('trata desfechos ausentes no conjunto pareado e aceita ausências fora dele', () => {
    const matched = design();
    const unmatched = new Set(matched.hospitals.filter(({ weight }) => !weight).map(({ id }) => id));
    expect(estimateMatchedATT(matched, golden.outcomes.filter(({ id }) => !unmatched.has(id))))
      .toEqual(estimateMatchedATT(matched, golden.outcomes));
    const missing = golden.outcomes.filter(({ id }) => id !== matched.pairs[0].treatedId);
    expect(() => estimateMatchedATT(matched, missing)).toThrow(/cada hospital pareado/);
    expect(() => estimateMatchedATT(matched, [golden.outcomes[0], ...golden.outcomes])).toThrow(/desfecho agregado/);
  });

  it('evita IC e valor p com um par ou diferenças constantes', () => {
    const matched = design();
    const result = estimateMatchedATT({ ...matched, pairs: matched.pairs.slice(0, 1) }, golden.outcomes);
    expect(result).toMatchObject({ se: null, ci95: null, p: null, df: 0 });
    const constantOutcomes = matched.hospitals.map(({ id, treated }) => ({ id, value: treated ? 0.25 : 0.125 }));
    const constant = estimateMatchedATT(matched, constantOutcomes);
    expect(constant).toMatchObject({ estimate: 0.125, se: 0, ci95: null, p: null });
  });
});
