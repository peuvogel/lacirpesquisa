import { describe, expect, it } from 'vitest';
import { largeDataset } from '@/test/largeDataset';
import oracle from '@/test/fixtures/large-statistics-r.json';
import { fitLogistic, fitNegativeBinomial, fitPoisson } from './glmEngine';
import { statsEngine, oneWayAnova, kruskalWallis } from './statsEngine';
import { fitGlm, fitLinear, type GlmInput } from '@/features/advanced-analysis/models';
import { fitLogisticGee } from '@/features/advanced-analysis/gee';
import { fitSurvival } from '@/features/advanced-analysis/survival';
import { buildDatasetFromConfirmed as buildPrais, runAnalysis as runPrais, validateSeriesIssues } from '@/features/tests/prais-winsten/praisEngine';
import { runMannWhitney } from '@/features/tests/mann-whitney/mannWhitneyEngine';

const rows = largeDataset();
const matrix = rows.map(({ x, z }) => [1, x, z]);
const terms = ['(Intercept)', 'x', 'z'];
const design = { matrix, terms };
const input: GlmInput = { ...design, model: 'logistic', y: rows.map(({ binary }) => binary), variance: 'model' };
describe('20.000 observações: resultados conferidos com R', () => {
  for (const [key, fit, outcome] of [
    ['logistic', fitLogistic, 'binary'], ['poisson', fitPoisson, 'count'], ['negative', fitNegativeBinomial, 'negative'],
  ] as const) {
    it(`${key}: todos os coeficientes, erros-padrão, p e deviance`, () => {
      const start = performance.now();
      const result = fit(rows.map((row) => row[outcome]), design);
      result.coefficients.forEach((coefficient, i) => {
        expect(coefficient.beta).toBeCloseTo(oracle[key].coefficients[i][0], 6);
        expect(coefficient.se).toBeCloseTo(oracle[key].coefficients[i][1], 6);
        expect(coefficient.p).toBeCloseTo(oracle[key].coefficients[i][3], 6);
      });
      expect(result.deviance).toBeCloseTo(oracle[key].deviance, 4);
      if ('theta' in result && result.theta !== undefined) expect(result.theta).toBeCloseTo(oracle.negative.theta!, 5);
      console.info(`${key}: ${rows.length} linhas em ${Math.round(performance.now() - start)} ms`);
    }, 30_000);
  }
  it('Welch, Pearson, Spearman, Mann–Whitney, ANOVA e Kruskal–Wallis', () => {
    const a = rows.filter(({ z }) => z === 0).map(({ value }) => value);
    const b = rows.filter(({ z }) => z === 1).map(({ value }) => value);
    const welch = statsEngine.welchT(a, b);
    expect(welch.t).toBeCloseTo(oracle.welch.t, 7);
    expect(welch.df).toBeCloseTo(oracle.welch.df, 6);
    expect(welch.p).toBeCloseTo(oracle.welch.p, 7);
    const mann = runMannWhitney(a, b);
    expect(mann.u1).toBeCloseTo(oracle.mann.u, 6);
    expect(mann.pValue).toBeCloseTo(oracle.mann.p, 7);
    const x = rows.map(({ x }) => x); const y = rows.map(({ value }) => value);
    expect(statsEngine.pearson(x, y).coef).toBeCloseTo(oracle.pearson, 10);
    expect(statsEngine.spearman(x, y).coef).toBeCloseTo(oracle.spearman, 10);
    const groups = Object.fromEntries(['G0', 'G1', 'G2', 'G3'].map((g) => [g, rows.filter(({ group }) => group === g).map(({ value }) => value)]));
    expect(oneWayAnova(groups).f).toBeCloseTo(oracle.anova, 8);
    expect(kruskalWallis(groups).h).toBeCloseTo(oracle.kruskal, 7);
  }, 30_000);
  it('Prais–Winsten aceita e calcula 20.000 períodos sem truncar a série', () => {
    const data = buildPrais({ headers: ['tempo', 'valor'], rows: rows.map(({ value }, i) => [String(i + 1), String(5 + i / 10000 + value / 10)]), recognizedColumns: { tempo: 0, variavel_y: 1 }, temporalMode: 'numeric' });
    expect(validateSeriesIssues(data).filter(({ severity }) => severity === 'error')).toEqual([]);
    const output = runPrais(data);
    expect(output.model.n).toBe(20_000);
    expect(output.fitted).toHaveLength(20_000);
    expect(Number.isFinite(output.model.p)).toBe(true);
  }, 30_000);
  it('regressão linear, GEE e sobrevivência concluem com 20.000 linhas', () => {
    const linear = fitLinear({ ...input, model: 'linear', y: rows.map(({ value }) => value) });
    linear.coefficients.forEach(({ beta, se }, i) => {
      expect(beta).toBeCloseTo(oracle.linear.coefficients[i][0], 7);
      expect(se).toBeCloseTo(oracle.linear.coefficients[i][1], 7);
    });
    const clusters = rows.map(({ cluster }) => cluster);
    const gee = fitLogisticGee({ ...input, model: 'logistic-gee', variance: 'cluster', clusters }, 'independence');
    const logistic = fitGlm(input);
    gee.coefficients.forEach(({ beta }, i) => expect(beta).toBeCloseTo(logistic.coefficients[i].beta, 6));
    const survival = fitSurvival(rows.map(({ x }, i) => i % 180 + 1 + (x + 2) / 10), input.y,
      rows.map(({ x }) => [x]), ['x']);
    expect(survival.survival.censored).toBe(rows.length - input.y.reduce((a, b) => a + b, 0));
    expect(survival.coefficients[0].p).toBeGreaterThanOrEqual(0);
  }, 30_000);
});
