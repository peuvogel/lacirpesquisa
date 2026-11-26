import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { profileTable } from './dataset';
import { fitGlm } from './models';
import { compileRecipe, parseRecipe, type AnalysisRecipe } from './recipe';
import { buildSeriesDesign, civilPeriod, diagnoseSeries } from './timeSeries';
import { splineCurve } from './spline';
import golden from './testData/series-r.json';

const fingerprint = '1'.repeat(64);
const recipe: AnalysisRecipe = {
  version: 1, fingerprint, question: 'Intervenções e contagem mensal', model: 'poisson', outcome: 'aih_proc_traqueal',
  predictors: [], offset: 'total_aih_sus_mes', variance: 'model', interactions: [], filters: [],
  series: { column: 'data_mes', unit: 'month', interventions: ['2020-03', '2022-01'], season: { period: 12, harmonics: 1 } },
};

function compareWithR(fixture: typeof golden) {
  // Reversing input also checks that diagnostics and HAC use calendar order.
  const table = profileTable(fixture.columns, fixture.rows.slice().reverse());
  const compiled = compileRecipe(parseRecipe(JSON.stringify(recipe)), table, fingerprint);
  const poisson = fitGlm(compiled.input);
  const diagnostics = diagnoseSeries(compiled.series!, compiled.input.y, poisson.predictions, compiled.input.offset);
  expect(diagnostics.interventions.map(({ label }) => label)).toEqual(['2020-03', '2022-01']);
  expect(diagnostics.durbinWatson).toBeCloseTo(fixture.poisson.dw, 6);
  diagnostics.acf.forEach(({ correlation }, i) => expect(correlation).toBeCloseTo(fixture.poisson.acf[i], 6));
  expect(diagnostics.points?.[0].observed).toBeCloseTo(Number(fixture.rows[0][1]) / Number(fixture.rows[0][2]) * 100_000);
  const hac = fitGlm(compileRecipe({ ...recipe, variance: 'hac', hacLag: 3 }, table, fingerprint).input);
  const nb = fitGlm(compileRecipe({ ...recipe, model: 'negative-binomial' }, table, fingerprint).input);
  for (const [index, { beta, se }] of poisson.coefficients.entries()) {
    expect(beta).toBeCloseTo(fixture.poisson.beta[index], 6);
    expect(se).toBeCloseTo(fixture.poisson.se[index], 6);
    expect(hac.coefficients[index].se).toBeCloseTo(fixture.poisson.hac[index], 6);
    expect(nb.coefficients[index].beta).toBeCloseTo(fixture.nb.beta[index], 5);
    expect(nb.coefficients[index].se).toBeCloseTo(fixture.nb.se[index], 5);
  }
  expect(nb.theta).toBeCloseTo(fixture.nb.theta, 3);
}

describe('série temporal interrompida', () => {
  it('reproduz Poisson, NB2, HAC Bartlett, ACF e Durbin–Watson do R', () => compareWithR(golden));

  it('reproduz a curva de contrastes e IC de splines::ns apesar da base diferente', () => {
    const { knots, reference, contrast, se } = golden.spline;
    const data = profileTable([...golden.columns, 'time'], golden.rows.map((row, i) => [...row, String(i)]));
    const configuration = parseRecipe(JSON.stringify({
      ...recipe, series: undefined, predictors: [{ column: 'time', kind: 'numeric', spline: { knots, reference } }],
    }));
    const { input, splines } = compileRecipe(configuration, data, fingerprint);
    const curve = splineCurve(splines[0], fitGlm(input));
    for (const [i, x] of knots.entries()) {
      const point = curve.points.find((candidate) => candidate.x === x)!;
      expect(point.logRatio).toBeCloseTo(contrast[i], 6);
      expect(point.upper).toBeCloseTo(contrast[i] + 1.959963984540054 * se[i], 6);
    }
    expect(curve.points.find(({ x }) => x === reference)).toEqual({ x: reference, logRatio: 0, lower: 0, upper: 0 });
  });

  const privateFixture = process.env.LACIR_PRIVATE_SERIES_R;
  it.runIf(!!privateFixture)('reproduz os modelos da base privada I-07', () => {
    compareWithR(JSON.parse(readFileSync(privateFixture!, 'utf8')));
  });

  it('ancora a rampa no dia civil e identifica lacunas sem misturar unidades', () => {
    const plan = { column: 'dia', unit: 'day', interventions: ['2024-01-03'] } as const;
    const dates = ['2024-01-01', '2024-01-02', '2024-01-03', '2024-01-05', '2024-01-05'];
    const groups = ['A', 'A', 'A', 'A', 'B'];
    const design = buildSeriesDesign({ ...plan, interventions: [...plan.interventions] }, dates, groups);
    expect(design.matrix).toEqual([[0, 0, 0], [1, 0, 0], [2, 1, 0], [4, 1, 2], [4, 1, 2]]);
    const residuals = [1, 2, 3, 4, 10].map((pearsonResidual) => ({ fitted: 1, pearsonResidual }));
    const diagnostics = diagnoseSeries(design, [1, 2, 3, 4, 10], residuals);
    expect(diagnostics.missingPeriods).toBe(1);
    expect(diagnostics.durbinWatson).toBeNull();
    expect(diagnostics.acf.slice(0, 3).map(({ pairs }) => pairs)).toEqual([2, 2, 1]);
    expect(() => buildSeriesDesign({ ...plan, interventions: [] }, dates)).toThrow(/mais de uma/);
    expect(() => civilPeriod('2023-02-29', 'day')).toThrow(/inválido/);
  });
});
