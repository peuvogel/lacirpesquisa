import { describe, expect, it } from 'vitest';
import { fitSurvival } from './survival';
import { compileRecipe, parseRecipe, type AnalysisRecipe } from './recipe';
import { profileTable } from './dataset';
import r from './testData/survival-r.json';

describe('sobrevivência com censura à direita', () => {
  it('reproduz Kaplan–Meier, log-rank, Cox com Efron e o teste de proporcionalidade do R', () => {
    const result = fitSurvival(r.time, r.event, r.matrix, r.terms, r.group);
    for (const [j, coefficient] of result.coefficients.entries()) {
      expect(coefficient.beta).toBeCloseTo(r.cox.beta[j], 7);
      expect(coefficient.se).toBeCloseTo(Math.sqrt(r.cox.covariance[j][j]), 7);
    }
    expect(result.survival.logLikelihood).toBeCloseTo(r.cox.logLikelihood, 7);
    expect(result.survival.logRank?.chiSquare).toBeCloseTo(r.logRank.chiSquare, 7);
    expect(result.survival.logRank?.p).toBeCloseTo(r.logRank.p, 7);
    for (const [i, test] of (result.survival.proportionalHazards ?? []).entries()) {
      expect(test.chiSquare).toBeCloseTo(r.ph[i][0], 7);
      expect(test.df).toBe(r.ph[i][1]);
      expect(test.p).toBeCloseTo(r.ph[i][2], 7);
    }
    expect(result.survival.proportionalHazards).toHaveLength(3);
    for (const [i, point] of result.survival.curves.flatMap(({ points }) => points).entries()) {
      expect([point.time, point.atRisk, point.events, point.censored]).toEqual([
        r.curves.time[i], r.curves.risk[i], r.curves.event[i], r.curves.censor[i],
      ]);
      expect(point.survival).toBeCloseTo(r.curves.value[i], 9);
      if (r.curves.lower[i] !== null) expect(point.ci95[0]).toBeCloseTo(r.curves.lower[i]!, 7);
      if (r.curves.upper[i] !== null) expect(point.ci95[1]).toBeCloseTo(r.curves.upper[i]!, 7);
    }
  });

  it('usa censuras empatadas no denominador do evento e aceita Kaplan–Meier sem preditores', () => {
    const plan: AnalysisRecipe = {
      version: 1, fingerprint: '', model: 'cox', outcome: 'evento', question: '', variance: 'model',
      survival: { time: 'tempo', unit: 'dias', origin: 'alta' }, predictors: [], interactions: [], filters: [],
    };
    const table = profileTable(['tempo', 'evento'], [['1', '0'], ['1', '1'], ['2', '0'], ['3', '1']]);
    const { input, survival } = compileRecipe(parseRecipe(JSON.stringify(plan)), table, '');
    const fit = fitSurvival(survival!.time, input.y, input.matrix, input.terms);
    expect(fit.coefficients).toHaveLength(0);
    expect(fit.survival.curves[0].points[0]).toMatchObject({ atRisk: 4, events: 1, censored: 1, survival: .75 });
    expect(() => parseRecipe(JSON.stringify({ ...plan, outcome: '' }))).toThrow(/censura/);
    expect(() => fitSurvival(survival!.time, [1, 2, 1, 1], input.matrix, input.terms)).toThrow(/censura/);
  });
});
