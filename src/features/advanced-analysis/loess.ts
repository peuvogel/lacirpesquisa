export interface LoessObservation {
  x: number;
  y: number;
}

export function localLinear(sample: LoessObservation[], at: number, span: number): number | null {
  const distances = sample.map(({ x }) => Math.abs(x - at)).sort((a, b) => a - b);
  const radius = distances[Math.floor(span * distances.length) - 1];
  if (!(radius > 0)) return null;
  let n = 0;
  let x = 0;
  let y = 0;
  let xx = 0;
  let xy = 0;
  for (const point of sample) {
    const delta = (point.x - at) / radius;
    if (Math.abs(delta) >= 1) continue;
    const weight = (1 - Math.abs(delta) ** 3) ** 3;
    n += weight;
    x += weight * delta;
    y += weight * point.y;
    xx += weight * delta ** 2;
    xy += weight * delta * point.y;
  }
  const determinant = n * xx - x ** 2;
  return determinant > 1e-14 * n ** 2 ? (xx * y - x * xy) / determinant : null;
}

function standardizedResidual(sample: LoessObservation[], target: LoessObservation, span: number) {
  const fitted = localLinear(sample, target.x, span);
  if (fitted === null) return null;
  let sumSquares = 0;
  for (const point of sample) {
    const estimate = localLinear(sample, point.x, span);
    if (estimate === null) return null;
    sumSquares += (point.y - estimate) ** 2;
  }
  if (sumSquares === 0) return null;
  return { fitted, residual: target.y - fitted, standardized: (target.y - fitted) / Math.sqrt(sumSquares / sample.length) };
}

function quantile(sorted: number[], probability: number) {
  const index = (sorted.length - 1) * probability;
  const lower = Math.floor(index);
  return sorted[lower] + (sorted[Math.ceil(index)] - sorted[lower]) * (index - lower);
}

export function runLoess(sample: LoessObservation[], target: LoessObservation, span: number, replicates: number, seed: number) {
  if (sample.length < 10 || sample.length > 300) throw new Error('O LOESS com bootstrap requer de 10 a 300 unidades independentes.');
  const estimate = standardizedResidual(sample, target, span);
  if (!estimate) throw new Error('Variedade de exposições insuficiente para ajustar o LOESS.');
  const positions = [...new Set(sample.map(({ x }) => x))].sort((a, b) => a - b);
  const fittedCurve = positions.map((x) => ({ x, y: localLinear(sample, x, span) }));
  let state = seed;
  const intervals: number[] = [];
  for (let rep = 0; rep < replicates; rep += 1) {
    const resample = Array.from({ length: sample.length }, () => {
      state = (Math.imul(1664525, state) + 1013904223) >>> 0;
      return sample[Math.floor(state / 4294967296 * sample.length)];
    });
    const result = standardizedResidual(resample, target, span);
    if (result && Number.isFinite(result.standardized)) intervals.push(result.standardized);
  }
  if (intervals.length < 0.9 * replicates) throw new Error('O bootstrap não teve ajustes válidos suficientes para estimar o intervalo.');
  intervals.sort((a, b) => a - b);
  return { ...estimate, fittedCurve, successful: intervals.length, interval: [quantile(intervals, 0.025), quantile(intervals, 0.975)] };
}
