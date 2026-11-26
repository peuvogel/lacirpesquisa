import { describe, expect, it } from 'vitest';
import { fitLogisticGee } from './gee';
import { fitLogisticMixed } from './mixed';
import { fitGlm, type GlmResult, type GlmInput } from './models';
import reference from './testData/clustered-r.json';

function checkFit(result: GlmResult, expected: { beta: number[]; covariance: number[][] }, accuracy: number) {
  expect(result.coefficients).toHaveLength(expected.beta.length);
  for (const [i, coefficient] of result.coefficients.entries()) {
    expect(coefficient.beta).toBeCloseTo(expected.beta[i], accuracy);
    expect(coefficient.se).toBeCloseTo(Math.sqrt(expected.covariance[i][i]), accuracy);
    for (const [j, entry] of result.covariance[i].entries()) expect(entry).toBeCloseTo(expected.covariance[i][j], accuracy);
  }
}

describe('modelos logísticos agrupados', () => {
  it('reproduz a média marginal e o sanduíche GEE das equações resolvidas no R', () => {
    const input: GlmInput = { ...reference.input, model: 'logistic-gee', variance: 'cluster' };
    const fit = fitLogisticGee(input, 'exchangeable');
    expect(fit.gee?.alpha).toBeCloseTo(reference.gee.alpha, 7);
    checkFit(fit, reference.gee, 6);
    const independent = fitLogisticGee(input, 'independence');
    checkFit(independent, reference.independent, 6);
  });

  it('reproduz a logística multinível por quadratura adaptativa do lme4', () => {
    const fit = fitLogisticMixed({ ...reference.input, model: 'logistic-mixed', variance: 'model' });
    checkFit(fit, reference.mixed, 4);
    expect(fit.mixed?.stdDev).toBeCloseTo(reference.mixed.stdDev, 4);
    expect(fit.mixed?.logLikelihood).toBeCloseTo(reference.mixed.logLikelihood, 5);
    expect(fit.mixed?.boundary).toBe(false);
  });

  it('sinaliza variância de intercepto no limite zero', () => {
    const group = Array.from({ length: 20 }, (_, i) => String(i));
    const input: GlmInput = {
      model: 'logistic-mixed', variance: 'model', terms: ['(Intercept)', 'x'],
      matrix: group.flatMap(() => [[1, -1], [1, -1], [1, 1], [1, 1]]),
      y: group.flatMap(() => [0, 1, 0, 1]), clusters: group.flatMap((key) => [key, key, key, key]),
    };
    const fit = fitLogisticMixed(input);
    expect(fit.mixed).toMatchObject({ boundary: true, stdDev: 0, icc: 0 });
    const plain = fitGlm({ ...input, model: 'logistic' });
    checkFit(fit, { beta: plain.coefficients.map(({ beta }) => beta), covariance: plain.covariance }, 12);
  });
});
