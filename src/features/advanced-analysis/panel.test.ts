import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { profileTable } from './dataset';
import { fitFixedEffectsPoisson } from './panel';
import { compileRecipe, parseRecipe, type AnalysisRecipe } from './recipe';
import golden from './testData/panel-r.json';

const fingerprint = '2'.repeat(64);
const recipe: AnalysisRecipe = {
  version: 1, fingerprint, question: 'Exposição e contagem em painel', model: 'poisson', outcome: 'events',
  predictors: [{ column: 'exposure', kind: 'numeric' }], offset: 'population',
  fixedEffects: ['municipality', 'year'], cluster: 'municipality', variance: 'cluster', interactions: [], filters: [],
};

function compareWithR(fixture: typeof golden) {
  const table = profileTable(fixture.columns, fixture.rows);
  const compiled = compileRecipe(parseRecipe(JSON.stringify(recipe)), table, fingerprint);
  const result = fitFixedEffectsPoisson(compiled.input, compiled.fixedEffects!);
  expect(compiled.formula).toContain('| municipality + year');
  expect(result.predictions).toHaveLength(fixture.analyzed);
  expect(result.fixedEffects?.excluded).toBe(fixture.rows.length - fixture.analyzed);
  const eventsColumn = fixture.columns.indexOf('events');
  expect(result.fixedEffects?.excludedEvents).toBe(fixture.rows.reduce((sum, row) => sum + Number(row[eventsColumn]), 0) - fixture.events);
  expect(result.coefficients).toHaveLength(1);
  expect(result.coefficients[0].beta).toBeCloseTo(fixture.beta, 6);
  expect(result.coefficients[0].se).toBeCloseTo(fixture.se, 6);
  expect(result.deviance).toBeCloseTo(fixture.deviance, 4);
  return result;
}

describe('Poisson PPML com efeitos fixos absorvidos', () => {
  it('reproduz fixest::fepois com offset e cluster e reporta a exclusão dos níveis isolados', () => {
    const result = compareWithR(golden);
    expect(result.fixedEffects?.excludedEvents).toBe(3);
    expect(result.fixedEffects?.levels).toEqual([21, 11]);
  });

  const privateFixture = process.env.LACIR_PRIVATE_PANEL_R;
  it.runIf(!!privateFixture)('reproduz o painel municipal privado', () => {
    compareWithR(JSON.parse(readFileSync(privateFixture!, 'utf8')));
  });

  it('bloqueia um preditor constante por unidade', () => {
    const table = profileTable(golden.columns, golden.rows.map((row) => row.map((value, i) =>
      golden.columns[i] === 'exposure' ? row[0].replace(/^M/, '').replace('isolated', '1') : value,
    )));
    const { input, fixedEffects } = compileRecipe(recipe, table, fingerprint);
    expect(() => fitFixedEffectsPoisson(input, fixedEffects!)).toThrow(/sem variação/i);
  });
});
