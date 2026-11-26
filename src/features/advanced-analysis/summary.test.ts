import { describe, expect, it } from 'vitest';
import { fitLinear, type GlmInput } from './models';
import { localLinear, runLoess } from './loess';
import { fisherExact2x2 } from './summary';
import { compileRecipe, parseRecipe, parseRecipeCollection, type AnalysisRecipe } from './recipe';
import { profileTable } from './dataset';
import golden from './testData/summary-r.json';

describe('referência R das famílias adicionadas', () => {
  for (const expected of golden.linear.reference) {
    it(`reproduz regressão linear, IC e testes t com variância ${expected.kind}`, () => {
      const input: GlmInput = { model: 'linear', matrix: golden.linear.matrix, terms: golden.linear.terms,
        y: golden.linear.y, clusters: golden.linear.clusters, variance: expected.kind as GlmInput['variance'] };
      const fit = fitLinear(input);
      fit.coefficients.forEach((coefficient, j) => {
        expect(coefficient.beta).toBeCloseTo(expected.beta[j], 11);
        expect(coefficient.p).toBeCloseTo(expected.p[j], 9);
        coefficient.ci95.forEach((value, k) => expect(value).toBeCloseTo(expected.ci[j][k], 7));
        fit.covariance[j].forEach((value, k) => expect(value).toBeCloseTo(expected.covariance[j][k], 10));
      });
    });
  }

  it('reproduz a interpolação direta de LOESS linear local do R', () => {
    const sample = golden.loess.x.map((x, i) => ({ x, y: golden.loess.y[i] }));
    golden.loess.at.forEach((x, i) => expect(localLinear(sample, x, .75)).toBeCloseTo(golden.loess.fitted[i], 10));
    expect(runLoess(sample, sample[12], .75, 199, 2027)).toEqual(runLoess(sample, sample[12], .75, 199, 2027));
  });

  for (const expected of golden.fisher) {
    it(`reproduz Fisher bilateral para ${expected.cells.join(', ')}`, () => {
      const [a, b, c, d] = expected.cells;
      expect(fisherExact2x2(a, b, c, d)).toBeCloseTo(expected.p, 12);
    });
  }
});

it('preserva receitas antigas e exige um único operador de filtro', () => {
  const recipe: AnalysisRecipe = { version: 1, fingerprint: 'a'.repeat(64), question: '', model: 'poisson', outcome: 'y',
    variance: 'model', predictors: [], interactions: [], filters: [{ column: 'pop', greaterThan: 0 }] };
  const table = profileTable(['y', 'pop'], [['0', '0'], ['4', '100'], ['3', '80'], ['1', 'NA']]);
  const compiled = compileRecipe({ ...recipe, offset: 'pop' }, table, recipe.fingerprint);
  expect(compiled.cohort.filtered).toBe(2);
  expect(compiled.cohort.analyzed).toBe(2);
  expect(() => parseRecipe(JSON.stringify({ ...recipe, filters: [{ column: 'pop', equals: '1', greaterThan: 0 }] }))).toThrow(/único operador/);
  const collection = parseRecipeCollection(JSON.stringify({ version: 1, analyses: Array.from({ length: 120 }, (_, i) => ({ label: `Receita ${i}`, recipe })) }));
  expect(collection).toHaveLength(120);
});

it('mantém Dunn com Holm e as opções de Mann–Whitney nas receitas da família existente', async () => {
  const { summarizeDataset } = await import('./summary');
  const { dunnPostHoc } = await import('@/shared/stats/statsEngine');
  const fingerprint = 'b'.repeat(64);
  const base: AnalysisRecipe = { version: 1, fingerprint, question: '', model: 'summary', outcome: 'value',
    variance: 'model', predictors: [], interactions: [], filters: [], summary: { method: 'kruskal', group: 'group' } };
  const values = { A: [1, 2, 4, 5], B: [5, 6, 8, 10], C: [11, 12, 13, 15] };
  const data = profileTable(['value', 'group'], Object.entries(values).flatMap(([group, numbers]) => numbers.map((value) => [String(value), group])));
  const kruskal = summarizeDataset(parseRecipe(JSON.stringify(base)), data, fingerprint);
  const expected = dunnPostHoc(values).sort((a, b) => a.pAdj - b.pAdj).map((row) => [row.groupA, row.groupB, row.statistic, row.pAdj]);
  expect(kruskal.result.tabulation.tables.find(({ title }) => title === 'Dunn com ajuste de Holm')?.rows).toEqual(expected);
  const recipe = parseRecipe(JSON.stringify({ ...base, filters: [{ column: 'group', oneOf: ['A', 'B'] }],
    summary: { method: 'mann-whitney', group: 'group', mannWhitney: { method: 'asymptotic', continuityCorrection: false } } }));
  const run = summarizeDataset(recipe, data, fingerprint);
  expect(run.result.tabulation.tables.find(({ title }) => title === 'Diagnóstico dos postos')?.rows[0][2]).toBe('Não aplicada');
});

it('mantém desfechos com dois níveis ao passar do qui-quadrado para Fisher ou para logística', async () => {
  const { summarizeDataset } = await import('./summary');
  const fingerprint = 'c'.repeat(64);
  const data = profileTable(['evento', 'grupo', 'idade'], [
    ['sim', 'A', '31'], ['sim', 'A', '42'], ['nao', 'A', '52'], ['nao', 'B', '61'],
    ['nao', 'B', '36'], ['sim', 'B', '47'],
  ]);
  const base: AnalysisRecipe = { version: 1, fingerprint, question: '', outcome: 'evento', eventValue: 'sim',
    model: 'summary', variance: 'model', predictors: [], interactions: [], filters: [], summary: { method: 'fisher', group: 'grupo' } };
  const fisher = summarizeDataset(parseRecipe(JSON.stringify(base)), data, fingerprint);
  expect(fisher.cohort.events).toBe(3);
  expect(fisher.result.tabulation.tables[0].rows.map((row) => row.slice(0, 3))).toEqual([['A', 2, 1], ['B', 1, 2]]);
  const logistic = parseRecipe(JSON.stringify({ ...base, model: 'logistic', summary: undefined,
    predictors: [{ column: 'idade', kind: 'numeric' }] }));
  expect(compileRecipe(logistic, data, fingerprint).input.y).toEqual([1, 1, 0, 0, 0, 1]);
  expect(() => compileRecipe({ ...logistic, eventValue: 'ausente' }, data, fingerprint)).toThrow(/categoria de evento/);
  expect(() => parseRecipe(JSON.stringify({ ...logistic, model: 'poisson' }))).toThrow(/categoria do evento/i);
});


it('mantém todas as colunas nas linhas filtradas para recalcular gráficos descritivos', async () => {
  const { summarizeDataset } = await import('./summary');
  const fingerprint = 'd'.repeat(64);
  const recipe: AnalysisRecipe = { version: 1, fingerprint, question: '', model: 'summary', outcome: 'y', variance: 'model', predictors: [], interactions: [], filters: [{ column: 'grupo', equals: 'A' }], summary: { method: 'describe', group: 'grupo' } };
  const table = profileTable(['y', 'grupo', 'outra'], [['1', 'A', '10'], ['3', 'A', '20'], ['NA', 'A', '30'], ['8', 'B', '40']]);
  const run = summarizeDataset(recipe, table, fingerprint, 'teste.csv');
  expect(run.figureData).toMatchObject({ headers: ['y', 'grupo', 'outra'], rows: [['1', 'A', '10'], ['3', 'A', '20']], name: 'teste.csv', version: fingerprint });
});
