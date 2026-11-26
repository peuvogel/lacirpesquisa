import { expect, it } from 'vitest';
import { buildDistributedLag, distributedLagEffects } from './distributedLag';
import { fitFixedEffectsPoisson } from './panel';
import r from './testData/distributed-lag-r.json';

it('reproduz razões por defasagem, cumulativas e ICs com a base de splines do R', () => {
  const { histories, y, groups, cluster } = r.input;
  const plan = { ...r.plan, columns: histories[0].map((_, k) => `lag${k}`) };
  const basis = buildDistributedLag(plan, histories, 0);
  const result = fitFixedEffectsPoisson({
    model: 'poisson', y, matrix: basis.matrices, terms: basis.terms, variance: 'cluster', clusters: cluster,
  }, [{ name: 'estrato', values: groups }]);
  expect(result.predictions).toHaveLength(r.analyzed);
  const curves = distributedLagEffects(basis, result);
  for (const [j, point] of curves.byLag.entries()) {
    for (const [m, value] of [point.logRatio, point.lower, point.upper].entries()) expect(value).toBeCloseTo(r.byLag[j][m], 6);
  }
  const exact = curves.cumulative.find((point) => point.x === plan.contrast)!;
  for (const [m, value] of [exact.logRatio, exact.lower, exact.upper].entries()) expect(value).toBeCloseTo(r.cumulative[m], 6);
  expect(curves.cumulative.find((point) => point.x === plan.reference)).toMatchObject({ logRatio: 0, lower: 0, upper: 0 });
});
