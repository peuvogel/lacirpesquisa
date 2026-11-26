import { describe, expect, it } from 'vitest';
import { fitGlm, twoSidedWaldP, type GlmInput } from './models';
import golden from './testData/glm-r.json';

describe('regressões avançadas concordantes com R', () => {
  for (const fixture of golden) {
    it(`reproduz ${fixture.name}`, () => {
      const result = fitGlm(fixture.input as GlmInput);
      expect(result.coefficients.map((coefficient) => coefficient.beta)).toHaveLength(fixture.beta.length);
      for (const [j, coefficient] of result.coefficients.entries()) {
        expect(coefficient.beta).toBeCloseTo(fixture.beta[j], 5);
        expect(coefficient.se).toBeCloseTo(fixture.se[j], 5);
        expect(coefficient.p).toBeCloseTo(fixture.p[j], 5);
      }
      expect(result.deviance).toBeCloseTo(fixture.deviance, 4);
      if (fixture.theta === null) expect(result.theta).toBeUndefined();
      else expect(result.theta).toBeCloseTo(fixture.theta, 4);
      expect(result.predictions[0].fitted).toBeCloseTo(fixture.fitted[0], 5);
    });
  }

  it('bloqueia separação e agrupamento com um único hospital', () => {
    const input: GlmInput = {
      model: 'logistic', terms: ['(Intercept)', 'x'],
      matrix: [[1, 0], [1, 0], [1, 1], [1, 1]], y: [0, 0, 1, 1],
      variance: 'model',
    };
    expect(() => fitGlm(input)).toThrow(/separa/i);
    expect(() => fitGlm({ ...input, variance: 'cluster', clusters: ['a', 'a', 'a', 'a'] })).toThrow(/dois agrupamentos/i);
  });

  it('sinaliza alta alavancagem que afeta a inferência robusta', () => {
    const result = fitGlm({
      model: 'poisson', terms: ['(Intercept)', 'grupo isolado'],
      matrix: [[1, 1], [1, 0], [1, 0], [1, 0], [1, 0]], y: [2, 1, 2, 3, 4], variance: 'hc0',
    });
    expect(result.highLeverage).toBe(1);
    expect(result.warnings.join(' ')).toMatch(/alavancagem/i);
  });

  it('reproduz as caudas extremas do teste z calculadas pelo R', () => {
    expect(twoSidedWaldP(8.5) / 1.8959069644406638e-17).toBeCloseTo(1, 10);
    expect(twoSidedWaldP(10) / 1.5239706048321054e-23).toBeCloseTo(1, 10);
  });
});
