import type { CoefficientResult } from './models';

export interface SplinePlan {
  knots: number[];
  reference: number;
}

export interface CompiledSpline extends SplinePlan {
  column: string;
  indices: number[];
  range: [number, number];
}

export interface SplineCurve {
  column: string;
  knots: number[];
  reference: number;
  terms: string[];
  points: Array<{ x: number; logRatio: number; lower: number; upper: number }>;
}

export function restrictedCubic(value: number, knots: number[]): number[] {
  const first = knots[0];
  const penultimate = knots.at(-2)!;
  const last = knots.at(-1)!;
  const span = last - first;
  const tail = (knot: number) => Math.max(0, (value - knot) / span) ** 3;
  const middle = tail(penultimate);
  const end = tail(last);
  return [value, ...knots.slice(0, -2).map((knot) => {
    // The truncated cubic terms cancel their cubic and quadratic tails.
    return span * (tail(knot) - (middle * (last - knot) - end * (penultimate - knot)) / (last - penultimate));
  })];
}

export function splineCurve(spline: CompiledSpline, result: CoefficientResult): SplineCurve {
  const [min, max] = spline.range;
  const values = new Set(Array.from({ length: 81 }, (_, i) => min + i / 80 * (max - min)));
  values.add(spline.reference);
  for (const knot of spline.knots) values.add(knot);
  const reference = restrictedCubic(spline.reference, spline.knots);
  const points = [...values].sort((a, b) => a - b).map((x) => {
    const differences = restrictedCubic(x, spline.knots).map((value, i) => value - reference[i]);
    let logRatio = 0;
    let variance = 0;
    for (const [i, row] of spline.indices.entries()) {
      logRatio += differences[i] * result.coefficients[row].beta;
      for (const [j, column] of spline.indices.entries()) variance += differences[i] * differences[j] * result.covariance[row][column];
    }
    if (!Number.isFinite(logRatio) || !Number.isFinite(variance) || variance < -1e-8) {
      throw new Error(`O contraste da spline de “${spline.column}” não pôde ser estimado. Revise nós e escala da variável.`);
    }
    const margin = result.confidenceCritical * Math.sqrt(Math.max(0, variance));
    return { x, logRatio, lower: logRatio - margin, upper: logRatio + margin };
  });
  return { column: spline.column, knots: spline.knots, reference: spline.reference, points,
    terms: spline.indices.map((index) => result.coefficients[index].term) };
}
