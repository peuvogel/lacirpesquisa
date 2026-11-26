import { describe, expect, it } from 'vitest';
import { profileTable, summarizeDatasetColumns, type DatasetProfile } from './dataset';
import type { AnalysisRecipe } from './recipe';
import { validateAdvancedDraft } from './validateDraft';

function makeProfile(headers: string[], rows: string[][], exact = true): DatasetProfile {
  const table = profileTable(headers, rows);
  return {
    name: 'dados.csv',
    fingerprint: 'a'.repeat(64),
    columns: table.columns,
    columnStats: summarizeDatasetColumns(table.columns, table.rows, exact),
    rowsTotal: table.rows.length,
    emptyRows: 0,
    previewRows: table.rows.slice(0, 12),
  };
}

const baseRecipe: AnalysisRecipe = {
  version: 1,
  fingerprint: 'a'.repeat(64),
  question: '',
  model: 'poisson',
  outcome: 'casos',
  predictors: [{ column: 'idade', kind: 'numeric', role: 'exposure' }],
  variance: 'model',
  interactions: [],
  filters: [],
};

describe('validateAdvancedDraft', () => {
  it('permite analisar quando a receita e a base são válidas', () => {
    const profile = makeProfile(
      ['casos', 'idade', 'regiao'],
      [
        ['3', '20', 'Norte'],
        ['5', '35', 'Sul'],
        ['8', '50', 'Nordeste'],
      ],
    );
    const result = validateAdvancedDraft(baseRecipe, profile);
    expect(result.canRun).toBe(true);
    expect(result.issues).toHaveLength(0);
    expect(result.byField).toEqual({});
  });

  it('detecta imediatamente coluna categórica como desfecho de Poisson', () => {
    const profile = makeProfile(
      ['regiao', 'idade'],
      [
        ['Norte', '20'],
        ['Sul', '30'],
      ],
    );
    const result = validateAdvancedDraft({ ...baseRecipe, outcome: 'regiao' }, profile);
    expect(result.canRun).toBe(false);
    expect(result.byField.outcome).toMatch(/não contém valores numéricos/i);
  });

  it('detecta imediatamente valores não inteiros ou negativos em contagens', () => {
    const profile = makeProfile(
      ['taxa', 'idade'],
      [
        ['1.5', '20'],
        ['-2', '30'],
      ],
    );
    const result = validateAdvancedDraft({ ...baseRecipe, outcome: 'taxa' }, profile);
    expect(result.canRun).toBe(false);
    expect(result.byField.outcome).toMatch(/inteiros|não negativos/i);
  });

  it('exige origem e unidade na análise de sobrevivência Cox/Kaplan–Meier', () => {
    const profile = makeProfile(
      ['evento', 'tempo'],
      [
        ['1', '10'],
        ['0', '20'],
      ],
    );
    const recipe: AnalysisRecipe = {
      ...baseRecipe,
      model: 'cox',
      outcome: 'evento',
      predictors: [],
      survival: { time: 'tempo', origin: '', unit: 'dias' },
    };
    const result = validateAdvancedDraft(recipe, profile);
    expect(result.canRun).toBe(false);
    expect(result.byField['survival.origin']).toMatch(/origem/i);
  });

  it('bloqueia imediatamente quando um filtro está incompleto ou numérico inválido', () => {
    const profile = makeProfile(['casos', 'idade'], [['1', '20'], ['2', '30']]);
    const result = validateAdvancedDraft(
      { ...baseRecipe, filters: [{ column: '', equals: '' }] },
      profile,
    );
    expect(result.canRun).toBe(false);
    expect(result.byField['filter.0']).toMatch(/coluna do filtro/i);
  });

  it('sinaliza nós de spline fora do intervalo observado da base', () => {
    const profile = makeProfile(
      ['casos', 'idade'],
      [
        ['1', '20'],
        ['2', '30'],
        ['3', '40'],
      ],
    );
    const result = validateAdvancedDraft(
      {
        ...baseRecipe,
        predictors: [{ column: 'idade', kind: 'numeric', spline: { knots: [5, 10, 15], reference: 10 } }],
      },
      profile,
    );
    expect(result.canRun).toBe(false);
    expect(result.byField['predictor.idade.splineKnots']).toMatch(/20 a 40/);
  });

  it('sinaliza coluna de agrupamento com menos de 2 grupos distintos', () => {
    const profile = makeProfile(
      ['obito', 'hospital', 'idade'],
      [
        ['1', 'H1', '50'],
        ['0', 'H1', '60'],
      ],
    );
    const result = validateAdvancedDraft(
      {
        ...baseRecipe,
        model: 'logistic-gee',
        variance: 'cluster',
        outcome: 'obito',
        cluster: 'hospital',
        predictors: [{ column: 'idade', kind: 'numeric' }],
      },
      profile,
    );
    expect(result.canRun).toBe(false);
    expect(result.byField.cluster).toMatch(/2 grupos/i);
  });

  it('não bloqueia falsamente bases Parquet por coluna com estatística de amostra', () => {
    const profile = makeProfile(
      ['casos', 'idade'],
      [
        ['1', '20'],
        ['2', '30'],
      ],
      false,
    );
    const result = validateAdvancedDraft(baseRecipe, profile);
    expect(result.canRun).toBe(true);
  });

  it('bloqueia imediatamente colisão de colunas entre desfecho e agrupamento/efeito fixo/série', () => {
    const profile = makeProfile(
      ['casos', 'idade', 'tempo'],
      [
        ['1', '20', '2020'],
        ['2', '30', '2021'],
      ],
    );

    const clusterClash = validateAdvancedDraft(
      { ...baseRecipe, variance: 'cluster', cluster: 'casos' },
      profile,
    );
    expect(clusterClash.canRun).toBe(false);
    expect(clusterClash.byField.cluster).toMatch(/diferente do desfecho/i);

    const feClash = validateAdvancedDraft(
      { ...baseRecipe, fixedEffects: ['casos'] },
      profile,
    );
    expect(feClash.canRun).toBe(false);
    expect(feClash.byField['fixedEffects.0']).toMatch(/diferente do desfecho/i);

    const seriesClash = validateAdvancedDraft(
      { ...baseRecipe, series: { column: 'casos', unit: 'year', interventions: [] } },
      profile,
    );
    expect(seriesClash.canRun).toBe(false);
    expect(seriesClash.byField['series.column']).toMatch(/diferente do desfecho/i);
  });
});

