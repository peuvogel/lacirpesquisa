import { describe, expect, it } from 'vitest';
import { readDelimitedDataset } from '@/features/advanced-analysis/dataset';
import { modelFigures } from '@/features/advanced-analysis/figures';
import { fitGlm, fitLinear } from '@/features/advanced-analysis/models';
import { compileRecipe, parseRecipe, type AnalysisRun } from '@/features/advanced-analysis/recipe';
import { summarizeDataset } from '@/features/advanced-analysis/summary';
import { fitFixedEffectsPoisson } from '@/features/advanced-analysis/panel';
import { fitLogisticGee } from '@/features/advanced-analysis/gee';
import { fitLogisticMixed } from '@/features/advanced-analysis/mixed';
import { fitSurvival } from '@/features/advanced-analysis/survival';
import { advancedTestForRecipe, advancedTestIds } from './registry';
import { makeAdvancedExample } from './examples';

describe('exemplos das abas avançadas', () => {
  for (const id of advancedTestIds) {
    it(`executa o exemplo de ${id} pelo compilador da receita`, async () => {
      const example = makeAdvancedExample(id);
      const data = await readDelimitedDataset((async function* () { yield example.csv; })());
      const fingerprint = 'a'.repeat(64);
      const recipe = parseRecipe(JSON.stringify({ ...example.recipe, fingerprint }));
      expect(advancedTestForRecipe(recipe)).toBe(id === 'advanced-spline' ? 'advanced-poisson' : id);
      if (recipe.summary) {
        const { result, cohort, figures } = summarizeDataset(recipe, data, fingerprint);
        expect(cohort.analyzed).toBeGreaterThan(0);
        expect(result.tabulation.tables.length).toBeGreaterThan(0);
        expect(JSON.stringify(result)).not.toMatch(/NaN|Infinity/);
        if (recipe.summary.method === 'prais') {
          expect(result.tabulation.tables[0].rows.every((row) => row[4] !== null)).toBe(true);
          expect(figures.some((figure) => figure.tipo_apexcharts === 'brazilMap')).toBe(true);
          expect(figures.some((figure) => figure.tipo_apexcharts === 'heatmap')).toBe(true);
        }
        if (recipe.summary.method === 'loess') {
          expect(figures.some((figure) => figure.tipo_apexcharts === 'worldMap')).toBe(true);
        }
        if (['moran', 'concentration', 'spearman'].includes(recipe.summary.method)) {
          expect(figures.some((figure) => figure.tipo_apexcharts === 'brazilMap')).toBe(true);
        }
        if (['chi-square', 'fisher'].includes(recipe.summary.method)) {
          expect(figures.some((figure) => figure.tipo_apexcharts === 'heatmap')).toBe(true);
        }
        return;
      }
      const compiled = compileRecipe(recipe, data, fingerprint);
      const input = compiled.input;
      const fit = compiled.survival
        ? fitSurvival(compiled.survival.time, input.y, input.matrix, input.terms, compiled.survival.group)
        : compiled.fixedEffects ? fitFixedEffectsPoisson(input, compiled.fixedEffects)
        : recipe.model === 'linear' ? fitLinear(input)
        : recipe.model === 'logistic-gee' ? fitLogisticGee(input, 'exchangeable')
        : recipe.model === 'logistic-mixed' ? fitLogisticMixed(input) : fitGlm(input);
      expect(fit.coefficients.length).toBeGreaterThan(0);
      expect(fit.coefficients.every(({ beta, se, p }) => Number.isFinite(beta) && se > 0 && p >= 0 && p <= 1)).toBe(true);
      if (id === 'advanced-panel' || id === 'advanced-poisson' || id === 'advanced-linear') {
        const run: AnalysisRun = {
          version: 1,
          engine: 'LACIR Teste',
          executedAt: '',
          dataName: 'exemplo.csv',
          recipe,
          cohort: { imported: data.rows.length, analyzed: compiled.input.y.length, empty: 0, missing: 0, filtered: 0, events: null },
          missingPolicy: 'complete-cases',
          formula: 'teste',
          references: {},
          result: fit,
        };
        const figs = modelFigures(run, data, data.rows, compiled.input.y);
        expect(figs.some((fig) => fig.tipo_apexcharts === 'heatmap')).toBe(true);
        if (id === 'advanced-linear') {
          expect(figs.some((fig) => fig.tipo_apexcharts === 'worldMap')).toBe(true);
        } else {
          expect(figs.some((fig) => fig.tipo_apexcharts === 'brazilMap')).toBe(true);
        }
      }
    }, 20000);
  }
});

it('mantém a família do modelo ao importar receitas com spline', () => {
  const { recipe } = makeAdvancedExample('advanced-spline');
  expect(advancedTestForRecipe({ ...recipe, model: 'negative-binomial' })).toBe('advanced-nb');
  expect(advancedTestForRecipe({ ...recipe, model: 'logistic' })).toBe('advanced-logistic');
  expect(advancedTestForRecipe({ ...recipe, model: 'logistic-gee' })).toBe('advanced-gee');
  expect(advancedTestForRecipe({ ...recipe, model: 'logistic-mixed' })).toBe('advanced-mixed');
});
