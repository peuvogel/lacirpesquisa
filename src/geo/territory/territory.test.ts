import { describe, expect, it } from 'vitest';
import {
  aggregateTerritoryPoints,
  detectTerritoryColumn,
  detectTerritoryFromValues,
  loadHealthRegionCatalog,
  loadOfficialAdjacency,
  municipioCodeLength,
  normalizeHealthRegionCode,
  normalizeMunicipioCode,
} from './territory';
import { validateSpatialAdjacency } from '@/features/advanced-analysis/spatial';

describe('códigos territoriais', () => {
  it('normaliza municípios IBGE de 6 ou 7 dígitos e rejeita prefixos inválidos', () => {
    expect(normalizeMunicipioCode('2927408')).toBe('292740');
    expect(normalizeMunicipioCode('292740')).toBe('292740');
    expect(normalizeMunicipioCode(' 292740.0 ')).toBe('292740');
    expect(normalizeMunicipioCode('992740')).toBeNull();
    expect(normalizeMunicipioCode('29274')).toBeNull();
    expect(normalizeHealthRegionCode('29001')).toBe('29001');
    expect(normalizeHealthRegionCode('99001')).toBeNull();
  });

  it('detecta a coluna municipal pelo nome e pelos códigos, preferindo a residência e ignorando CNES', () => {
    const columns = [{ name: 'cnes' }, { name: 'codmun6_int' }, { name: 'codmun6_res' }, { name: 'idade' }];
    const rows = [['2493888', '292740', '280030', '40'], ['2001152', '292740', '292740', '51'], ['2493888', '280030', '110001', '62']];
    expect(detectTerritoryColumn(columns, rows)).toEqual({ index: 2, level: 'municipio', name: 'codmun6_res' });
    expect(detectTerritoryColumn([{ name: 'cod_regiao_saude' }], [['29001'], ['29002'], ['28001']])?.level).toBe('regiao-saude');
    expect(detectTerritoryColumn([{ name: 'cnes' }], [['2493888'], ['2001152'], ['2493887']])).toBeUndefined();
    expect(detectTerritoryFromValues('cod_regiao_saude', ['29001', '11005'])).toBe('regiao-saude');
    expect(detectTerritoryFromValues('grupo', ['29001', '11005'])).toBeUndefined();
    expect(municipioCodeLength(['2927408', '2800308', '292740'])).toBe(7);
  });

  it('reagrega taxas somando eventos e denominadores, nunca pela média das taxas', async () => {
    const catalog = await loadHealthRegionCatalog();
    const salvador = '292740';
    const region = catalog.municipios[salvador]!;
    const neighbor = Object.entries(catalog.municipios).find(([code, reg]) => reg === region && code !== salvador)![0];
    const out = aggregateTerritoryPoints([
      { code: salvador, sum: 100, weight: 1_000_000, n: 1 },
      { code: neighbor, sum: 10, weight: 10_000, n: 1 },
    ], 'municipio', 'regiao-saude', catalog, { mode: 'ratio', scale: 100_000 });
    expect(out.get(region)?.value).toBeCloseTo(110 / 1_010_000 * 100_000, 8);
    const uf = aggregateTerritoryPoints([{ code: salvador, sum: 3, weight: 1 }, { code: neighbor, sum: 4, weight: 1 }],
      'municipio', 'uf', catalog, { mode: 'sum', scale: 1 });
    expect(uf.get('BA')?.value).toBe(7);
  });

  it('carrega o crosswalk oficial e as vizinhanças embutidas em formato válido', async () => {
    const catalog = await loadHealthRegionCatalog();
    expect(Object.keys(catalog.municipios)).toHaveLength(5570);
    expect(Object.keys(catalog.regions)).toHaveLength(450);
    const regions = await loadOfficialAdjacency('regioes-saude');
    expect(() => validateSpatialAdjacency(regions)).not.toThrow();
    expect(Object.keys(regions.neighbors)).toHaveLength(450);
    const munis6 = await loadOfficialAdjacency('municipios', 6);
    expect(Object.keys(munis6.neighbors)).toHaveLength(5570);
    expect(Object.keys(munis6.neighbors).every((code) => code.length === 6)).toBe(true);
    expect(() => validateSpatialAdjacency(munis6)).not.toThrow();
  });
});
