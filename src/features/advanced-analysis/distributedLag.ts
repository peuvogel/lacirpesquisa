import type { CoefficientResult } from './models';
import { restrictedCubic } from './spline';

export interface DistributedLagPlan {
  columns: string[];
  exposureKnots: number[] | 'quantiles';
  lagKnots: number[];
  reference: number | 'median';
  contrast: number | 'p90';
}

export interface DistributedLagFit {
  columns: string[];
  exposureKnots: number[];
  lagKnots: number[];
  reference: number;
  contrast: number;
  terms: string[];
  byLag: Array<{ x: number; logRatio: number; lower: number; upper: number }>;
  cumulative: Array<{ x: number; logRatio: number; lower: number; upper: number }>;
}

function quantile(sorted: number[], probability: number) {
  const index = (sorted.length - 1) * probability;
  const low = Math.floor(index);
  return sorted[low] + (index - low) * ((sorted[low + 1] ?? sorted[low]) - sorted[low]);
}

function tensor(left: number[], right: number[]) {
  return left.flatMap((value) => right.map((other) => value * other));
}

export function buildDistributedLag(plan: DistributedLagPlan, histories: number[][], firstIndex: number) {
  const maxLag = plan.columns.length - 1;
  if (maxLag < 2 || maxLag > 30 || !histories.length || histories.some((row) => row.length !== maxLag + 1 || row.some((cell) => !Number.isFinite(cell)))) {
    throw new Error('O DLNM requer 3 a 31 colunas de exposição consecutivas, a partir da defasagem 0.');
  }
  const values = histories.flat().sort((a, b) => a - b);
  const min = values[0];
  const max = values[values.length - 1];
  const exposureKnots = plan.exposureKnots === 'quantiles' ? [0.05, 0.5, 0.95].map((p) => quantile(values, p)) : plan.exposureKnots;
  const reference = plan.reference === 'median' ? quantile(values, 0.5) : plan.reference;
  const contrast = plan.contrast === 'p90' ? quantile(values, 0.9) : plan.contrast;
  const { lagKnots } = plan;
  if (exposureKnots.length < 3 || exposureKnots.some((knot, i) => !Number.isFinite(knot) || knot < min || knot > max || (i > 0 && knot <= exposureKnots[i - 1]))) {
    throw new Error('Escolha nós distintos e crescentes no intervalo observado de concentração.');
  }
  if (lagKnots.length < 3 || lagKnots[0] !== 0 || lagKnots.at(-1) !== maxLag
    || lagKnots.some((knot, i) => !Number.isFinite(knot) || (i > 0 && knot <= lagKnots[i - 1]))) {
    throw new Error('Os nós de defasagem devem ser crescentes, incluindo 0 e a última defasagem como limites.');
  }
  if (!Number.isFinite(reference) || !Number.isFinite(contrast)
    || reference < min || reference > max || contrast < min || contrast > max || reference === contrast) {
    throw new Error('Informe uma referência e um contraste distintos no intervalo observado da exposição.');
  }
  const lag = Array.from({ length: maxLag + 1 }, (_, day) => [1, ...restrictedCubic(day, lagKnots)]);
  const lagTotal = lag[0].map((_, i) => lag.reduce((sum, item) => sum + item[i], 0));
  const sample = restrictedCubic(reference, exposureKnots);
  const exposure = (value: number) => restrictedCubic(value, exposureKnots).map((entry, i) => entry - sample[i]);
  const size = sample.length * lag[0].length;
  const terms = sample.flatMap((_, i) => lag[0].map((__, j) => `DLNM exposição ${i + 1} × lag ${j + 1}`));
  const matrices = histories.map((row) => {
    const column = Array<number>(size).fill(0);
    for (const [day, value] of row.entries()) {
      const left = exposure(value);
      for (const [i, entry] of left.entries()) for (const [j, weight] of lag[day].entries()) column[i * lag[day].length + j] += entry * weight;
    }
    return column;
  });
  const indices = terms.map((_, j) => firstIndex + j);
  return { terms, matrices, lag, lagTotal, exposure, indices, plan, exposureKnots, reference, contrast, contrastRange: [min, max] };
}

export function distributedLagEffects(model: ReturnType<typeof buildDistributedLag>, fit: CoefficientResult): DistributedLagFit {
  const { plan, exposureKnots, reference, contrast, indices, lag, lagTotal, exposure, contrastRange: [min, max] } = model;
  function estimate(x: number, basis: number[]) {
    let logRatio = 0;
    let variance = 0;
    for (const [i, row] of indices.entries()) {
      logRatio += basis[i] * fit.coefficients[row].beta;
      for (const [j, col] of indices.entries()) variance += basis[i] * fit.covariance[row][col] * basis[j];
    }
    if (!Number.isFinite(logRatio) || !Number.isFinite(variance) || variance < -1e-8) throw new Error('O contraste do DLNM excede a precisão numérica.');
    const margin = fit.confidenceCritical * Math.sqrt(Math.max(0, variance));
    return { x, logRatio, lower: logRatio - margin, upper: logRatio + margin };
  }
  const contrastBasis = exposure(contrast);
  const grid = new Set(Array.from({ length: 81 }, (_, i) => min + (max - min) * (i / 80)));
  grid.add(reference);
  grid.add(contrast);
  return {
    columns: plan.columns, exposureKnots, lagKnots: plan.lagKnots, reference, contrast, terms: model.terms,
    byLag: lag.map((entry, j) => estimate(j, tensor(contrastBasis, entry))),
    cumulative: [...grid].sort((a, b) => a - b).map((x) => estimate(x, tensor(exposure(x), lagTotal))),
  };
}
