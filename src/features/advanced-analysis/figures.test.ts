import { expect, it } from 'vitest';
import { compileRecipe, parseRecipe, type AnalysisRecipe } from './recipe';
import { profileTable } from './dataset';
import { summarizeDataset } from './summary';
import { modelFigures } from './figures';
import { fitGlm } from './models';
import { fitFixedEffectsPoisson } from './panel';

const fingerprint = 'a'.repeat(64);
const recipe: AnalysisRecipe = { version: 1, fingerprint, question: '', model: 'poisson', outcome: 'casos',
  predictors: [{ column: 'uf', kind: 'categorical', reference: 'Bahia' }, { column: 'x', kind: 'numeric' }],
  variance: 'model', interactions: [], filters: [], figures: { group: 'uf', x: 'x', time: 'ano' } };

it('reúne as etiquetas de UF em filtros, regressões e gráficos mantendo as células originais', () => {
  const table = profileTable(['casos', 'uf', 'x', 'ano'], [
    ['1', 'BA', '1', '2020'], ['2', 'Bahia', '2', '2020'], ['1', '29', '3', '2021'],
    ['4', 'SP', '1', '2020'], ['3', 'São Paulo', '2', '2021'], ['6', '35', '3', '2021'],
  ]);
  const compiled = compileRecipe(parseRecipe(JSON.stringify(recipe)), table, fingerprint);
  expect(compiled.references.uf).toBe('BA');
  expect(compiled.input.terms).toContain('uf [SP]');
  const result = fitGlm(compiled.input);
  const figures = modelFigures({ version: 1, recipe, result, engine: 'teste', dataName: 'dados.csv', executedAt: '',
    formula: compiled.formula, missingPolicy: 'complete-cases', cohort: compiled.cohort, references: compiled.references }, table, compiled.rows, compiled.input.y);
  expect(figures.find(({ figure_id }) => figure_id === 'group-size')!.series[0].data.map(({ x }) => x)).toEqual(['BA', 'SP']);
  expect(table.rows[1][1]).toBe('Bahia');
  const filtered = compileRecipe({ ...recipe, filters: [{ column: 'uf', equals: 'Bahia' }], predictors: [{ column: 'x', kind: 'numeric' }] }, table, fingerprint);
  expect(filtered.cohort.analyzed).toBe(3);
});

it('produz figuras descritivas e contagens nas receitas de Fisher e séries de taxas', () => {
  const table = profileTable(['casos', 'uf', 'pop', 'ano'], [
    ['0', 'BA', '100', '2020'], ['1', 'Bahia', '100', '2021'], ['1', 'SP', '200', '2020'], ['0', 'São Paulo', '200', '2021'],
  ]);
  const fisher = summarizeDataset({ ...recipe, model: 'summary', predictors: [], figures: { group: 'uf', time: 'ano' }, summary: { method: 'fisher', group: 'uf' } }, table, fingerprint);
  expect(fisher.figures.some(({ figure_id }) => figure_id === 'contingency-percent')).toBe(true);
  expect(fisher.figures.every(({ fonte }) => fonte === 'Base local')).toBe(true);
});

it('marca as linhas efetivamente usadas pelo PPML para as figuras da mesma coorte', () => {
  const matrix = Array.from({ length: 24 }, (_, i) => [i % 3 + (i % 2) * .2]);
  const y = Array.from({ length: 24 }, (_, i) => i < 4 ? 0 : 2 + i % 4);
  const input = { model: 'poisson' as const, variance: 'model' as const, terms: ['x'], matrix, y };
  const result = fitFixedEffectsPoisson(input, [{ name: 'grupo', values: Array.from({ length: 24 }, (_, i) => String(Math.floor(i / 4))) }]);
  expect(result.usedRows).toHaveLength(20);
  expect(result.usedRows).not.toContain(0);
});

it('detecta automaticamente ano e UF/grupo nas figuras do modelo sem configuração manual de figuras', () => {
  const autoRecipe: AnalysisRecipe = {
    version: 1,
    fingerprint,
    question: '',
    model: 'poisson',
    outcome: 'casos',
    predictors: [{ column: 'x', kind: 'numeric' }],
    variance: 'model',
    interactions: [],
    filters: [],
  };
  const table = profileTable(['casos', 'uf', 'x', 'ano'], [
    ['1', 'BA', '1', '2020'], ['2', 'BA', '2', '2021'], ['3', 'BA', '3', '2022'],
    ['4', 'SP', '1', '2020'], ['5', 'SP', '2', '2021'], ['6', 'SP', '3', '2022'],
  ]);
  const compiled = compileRecipe(autoRecipe, table, fingerprint);
  const result = fitGlm(compiled.input);
  const figs = modelFigures({
    version: 1,
    recipe: autoRecipe,
    result,
    engine: 'teste',
    dataName: 'datasus.csv',
    executedAt: '',
    formula: compiled.formula,
    missingPolicy: 'complete-cases',
    cohort: compiled.cohort,
    references: compiled.references,
  }, table, compiled.rows, compiled.input.y);

  expect(figs.some(({ figure_id }) => figure_id === 'temporal-observed')).toBe(true);
  expect(figs.some(({ figure_id }) => figure_id === 'temporal-heatmap')).toBe(true);
  const map = figs.find(({ figure_id }) => figure_id === 'brazil-uf-heatmap')!;
  expect(map).toBeDefined();
  expect(map.series.map(({ name }) => name)).toContain('2020');
  expect(map.series.map(({ name }) => name)).toContain('2022');
});
