import { CholeskyDecomposition, Matrix } from 'ml-matrix';
import { diagnoseCollinearity } from './collinearity';
import { twoSidedWaldP, waldCoefficients, z95, type CoefficientResult } from './models';

export interface SurvivalPlan {
  time: string;
  origin: string;
  unit: string;
  group?: string;
}

export interface SurvivalPoint {
  time: number;
  atRisk: number;
  events: number;
  censored: number;
  survival: number;
  ci95: [number, number];
}

interface TestStatistic { chiSquare: number; df: number; p: number }
interface TimeBlock { time: number; rows: number[]; events: number[] }

export interface SurvivalResult extends CoefficientResult {
  survival: {
    curves: Array<{ label: string; total: number; points: SurvivalPoint[] }>;
    logRank?: TestStatistic;
    logLikelihood?: number;
    proportionalHazards?: Array<TestStatistic & { term: string }>;
    ties: 'efron';
    censored: number;
  };
}

function chiSquareTail(statistic: number, df: number) {
  if (statistic <= 0) return 1;
  const x = statistic / 2;
  const seed = df % 2 ? 0.5 : 1;
  let value = df % 2 ? twoSidedWaldP(Math.sqrt(statistic)) : Math.exp(-x);
  let logGamma = seed === 1 ? 0 : Math.log(Math.PI) / 2 - Math.log(2);
  for (let a = seed; a < df / 2; a += 1) {
    value += Math.exp(a * Math.log(x) - x - logGamma);
    logGamma += Math.log(a + 1);
  }
  return Math.min(1, Math.max(0, value));
}

function testStatistic(chiSquare: number, df: number): TestStatistic {
  return { chiSquare, df, p: chiSquareTail(chiSquare, df) };
}

function blocksByTime(time: number[], event: number[]): TimeBlock[] {
  const order = time.map((_, i) => i).sort((a, b) => time[b] - time[a]);
  const result: TimeBlock[] = [];
  for (const i of order) {
    const last = result.at(-1);
    const block = last?.time === time[i] ? last : { time: time[i], rows: [], events: [] };
    if (block !== last) result.push(block);
    block.rows.push(i);
    if (event[i]) block.events.push(i);
  }
  return result;
}

function kaplanMeier(blocks: TimeBlock[], groups: string[]) {
  const levels = [...new Set(groups)].sort();
  const indices = new Map(levels.map((level, i) => [level, i]));
  const index = groups.map((group) => indices.get(group)!);
  const size = levels.length;
  const counts = Array<number>(size).fill(0);
  for (const i of index) counts[i] += 1;
  const curves = levels.map((label, i) => ({ label, total: counts[i], points: [] as SurvivalPoint[] }));
  const survival = counts.map(() => 1);
  const greenwood = counts.map(() => 0);
  const observedMinusExpected = counts.map(() => 0);
  const variance = Matrix.zeros(size, size);
  let riskSet = groups.length;
  for (let b = blocks.length - 1; b >= 0; b -= 1) {
    const { time, rows, events } = blocks[b];
    const affected = new Map<number, { events: number; entries: number }>();
    for (const row of rows) {
      const group = index[row];
      const value = affected.get(group);
      if (value) value.entries += 1;
      else affected.set(group, { events: 0, entries: 1 });
    }
    for (const row of events) affected.get(index[row])!.events += 1;
    if (size > 1 && events.length && riskSet > 1) {
      const fraction = counts.map((n) => n / riskSet);
      const weight = events.length * (riskSet - events.length) / (riskSet - 1);
      for (let j = 0; j < size; j += 1) {
        observedMinusExpected[j] += (affected.get(j)?.events ?? 0) - events.length * fraction[j];
        for (let k = 0; k < size; k += 1) {
          variance.set(j, k, variance.get(j, k) + weight * fraction[j] * (Number(j === k) - fraction[k]));
        }
      }
    }
    for (const [group, { events: failures, entries }] of affected) {
      const atRisk = counts[group];
      survival[group] *= 1 - failures / atRisk;
      if (failures && failures < atRisk) greenwood[group] += failures / (atRisk * (atRisk - failures));
      const estimate = survival[group];
      let ci95: [number, number] = [estimate, estimate];
      if (estimate > 0 && estimate < 1) {
        const logSurvival = Math.log(estimate);
        const width = z95 * Math.sqrt(greenwood[group]) / -logSurvival;
        ci95 = [Math.exp(logSurvival * Math.exp(width)), Math.exp(logSurvival * Math.exp(-width))];
      }
      curves[group].points.push({ time, atRisk, events: failures, censored: entries - failures, survival: estimate, ci95 });
      counts[group] -= entries;
    }
    riskSet -= rows.length;
  }
  let logRank: TestStatistic | undefined;
  if (size > 1) {
    const difference = Matrix.columnVector(observedMinusExpected.slice(0, -1));
    const solver = new CholeskyDecomposition(variance.subMatrix(0, size - 2, 0, size - 2));
    if (solver.isPositiveDefinite()) logRank = testStatistic(difference.transpose().mmul(solver.solve(difference)).get(0, 0), size - 1);
  }
  return { curves, logRank };
}

function fitCoxRegression(
  matrix: number[][],
  terms: string[],
  blocks: TimeBlock[],
  events: number,
  onTrace?: (text: string, kind?: 'step' | 'iter' | 'ok') => void,
) {
  const p = terms.length;
  const n = matrix.length;
  onTrace?.(`cox.init(n=${n}, p=${p}, events=${events}, ties=efron)`, 'step');
  const centers = terms.map((_, j) => matrix.reduce((sum, row) => sum + row[j] / n, 0));
  const scales = terms.map((_, j) => Math.sqrt(matrix.reduce((sum, row) => sum + ((row[j] - centers[j]) / Math.sqrt(n)) ** 2, 0)));
  if (scales.some((scale) => !scale || !Number.isFinite(scale))) throw new Error('Há um preditor sem variação no modelo de Cox.');
  const design = matrix.map((row) => row.map((value, j) => (value - centers[j]) / scales[j]));
  const timeCenter = blocks.reduce((sum, block) => sum + block.time * block.events.length / events, 0);
  const timeScale = Math.max(1, Math.abs(timeCenter), blocks[0].time);

  function evaluate(beta: number[], ph = false) {
    const eta = design.map((row) => row.reduce((sum, value, j) => sum + value * beta[j], 0));
    const score = new Float64Array(p);
    const phScore = new Float64Array(p);
    const info = new Float64Array(p * p);
    const cross = new Float64Array(p * p);
    const phInfo = new Float64Array(p * p);
    const riskX = new Float64Array(p);
    const riskXX = new Float64Array(p * p);
    let likelihood = 0;
    let risk = 0;
    let shift = Number.NEGATIVE_INFINITY;
    for (const { time, rows, events: failures } of blocks) {
      let nextShift = shift;
      for (const row of rows) nextShift = Math.max(nextShift, eta[row]);
      if (nextShift > shift) {
        const scale = Math.exp(shift - nextShift);
        risk *= scale;
        for (let j = 0; j < p; j += 1) riskX[j] *= scale;
        for (let j = 0; j < riskXX.length; j += 1) riskXX[j] *= scale;
        shift = nextShift;
      }
      const failingX = new Float64Array(p);
      const failingXX = new Float64Array(p * p);
      const quantity = failures.length;
      const timeWeight = (time - timeCenter) / timeScale;
      let failing = 0;
      for (const index of rows) {
        const weight = Math.exp(eta[index] - shift);
        const row = design[index];
        risk += weight;
        for (let j = 0; j < p; j += 1) {
          riskX[j] += weight * row[j];
          for (let k = 0; k <= j; k += 1) riskXX[j * p + k] += weight * row[j] * row[k];
        }
      }
      if (!quantity) continue;
      for (const index of failures) {
        const row = design[index];
        const weight = Math.exp(eta[index] - shift);
        failing += weight;
        likelihood += eta[index] - shift;
        for (let j = 0; j < p; j += 1) {
          score[j] += row[j];
          if (ph) phScore[j] += row[j] * timeWeight;
          failingX[j] += weight * row[j];
          for (let k = 0; k <= j; k += 1) failingXX[j * p + k] += weight * row[j] * row[k];
        }
      }
      const mean = new Float64Array(p);
      for (let i = 0; i < quantity; i += 1) {
        const fraction = i / quantity;
        const denominator = risk - fraction * failing;
        likelihood -= Math.log(denominator);
        for (let j = 0; j < p; j += 1) {
          mean[j] = (riskX[j] - fraction * failingX[j]) / denominator;
          score[j] -= mean[j];
          if (ph) phScore[j] -= timeWeight * mean[j];
          for (let k = 0; k <= j; k += 1) {
            const jk = j * p + k;
            const variance = (riskXX[jk] - fraction * failingXX[jk]) / denominator - mean[j] * mean[k];
            info[jk] += variance;
            if (ph) {
              cross[jk] += timeWeight * variance;
              phInfo[jk] += timeWeight ** 2 * variance;
            }
          }
        }
      }
    }
    const symmetric = (data: Float64Array) => new Matrix(terms.map((_, j) => terms.map((__, k) => data[Math.max(j, k) * p + Math.min(j, k)])));
    return { likelihood, score: Matrix.columnVector(Array.from(score)), info: symmetric(info),
      cross: symmetric(cross), phInfo: symmetric(phInfo), phScore: Matrix.columnVector(Array.from(phScore)) };
  }

  let beta = terms.map(() => 0);
  let fit = evaluate(beta);
  let converged = false;
  for (let i = 0; i < 50; i += 1) {
    const solver = new CholeskyDecomposition(fit.info);
    if (!solver.isPositiveDefinite()) {
      throw new Error(diagnoseCollinearity({
        matrix: design,
        terms,
        contextPrefix: 'A informação do modelo de Cox ficou singular',
      }));
    }
    const difference = solver.solve(fit.score).to1DArray();
    const maxDelta = Math.max(...difference.map(Math.abs));
    const isStable = difference.every((delta, j) => Math.abs(delta) <= 1e-9 * (1 + Math.abs(beta[j])));
    if (onTrace && (i < 5 || i % 3 === 0 || isStable)) {
      onTrace(`cox.nr(iter=${i + 1}) -> logLik=${fit.likelihood.toFixed(2)}, max|Δβ|=${maxDelta.toExponential(1)}`, 'iter');
    }
    if (isStable) {
      converged = true;
      onTrace?.(`cox.schoenfeld(p=${p})`, 'step');
      break;
    }
    let step = 1;
    let candidate = beta.map((value, j) => value + difference[j]);
    let next = evaluate(candidate);
    while ((!Number.isFinite(next.likelihood) || next.likelihood < fit.likelihood - 1e-9) && step > 1e-8) {
      step /= 2;
      candidate = beta.map((value, j) => value + step * difference[j]);
      next = evaluate(candidate);
    }
    if (step <= 1e-8) break;
    beta = candidate;
    fit = next;
  }
  if (!converged) throw new Error('O modelo de Cox não convergiu. Revise possível separação ou ausência de eventos em categorias.');
  const last = evaluate(beta, true);
  const inverse = new CholeskyDecomposition(last.info).solve(Matrix.eye(p));
  if (beta.some((value, j) => Math.abs(value) > 12 && inverse.get(j, j) > 1e4)) {
    throw new Error('O modelo de Cox estima um coeficiente no limite. Revise categorias com poucos eventos.');
  }
  const variance = last.phInfo.sub(last.cross.transpose().mmul(inverse).mmul(last.cross));
  // Remove floating point asymmetry in the Schur complement.
  const symVariance = variance.clone().add(variance.transpose()).mul(0.5);
  const ph = terms.flatMap((term, j) => symVariance.get(j, j) > 1e-12
    ? [{ term, ...testStatistic(last.phScore.get(j, 0) ** 2 / symVariance.get(j, j), 1) }] : []);
  const phSolver = new CholeskyDecomposition(symVariance);
  if (phSolver.isPositiveDefinite()) {
    const chiSquare = last.phScore.transpose().mmul(phSolver.solve(last.phScore)).get(0, 0);
    ph.push({ term: 'Global', ...testStatistic(chiSquare, p) });
  }
  const covariance = new Matrix(scales.map((scale, j) => scales.map((other, k) => inverse.get(j, k) / scale / other)));
  return { ...waldCoefficients(terms, beta.map((value, j) => value / scales[j]), covariance), logLikelihood: last.likelihood, proportionalHazards: ph };
}

export function fitSurvival(
  time: number[],
  event: number[],
  matrix: number[][],
  terms: string[],
  group?: string[],
  onTrace?: (text: string, kind?: 'step' | 'iter' | 'ok') => void,
): SurvivalResult {
  if (!event.length || time.length !== event.length || time.some((value) => !Number.isFinite(value) || value < 0)
    || event.some((value) => value !== 0 && value !== 1) || (group && (group.length !== event.length || group.some((label) => !label.trim())))) {
    throw new Error('Sobrevivência requer tempos não negativos e um indicador explícito de evento (1) ou censura (0).');
  }
  if (matrix.length !== event.length || matrix.some((row) => row.length !== terms.length || row.some((value) => !Number.isFinite(value)))) {
    throw new Error('A matriz do modelo de Cox contém valores inválidos.');
  }
  const events = event.reduce((sum, status) => sum + status, 0);
  const blocks = blocksByTime(time, event);
  const { curves, logRank } = kaplanMeier(blocks, group ?? event.map(() => 'Coorte'));
  onTrace?.(`km.estimate(curves=${curves.length}, events=${events}, censored=${event.length - events})`, 'step');
  if (terms.length && !events) throw new Error('É necessário observar eventos para estimar coeficientes de Cox.');
  const cox = terms.length ? fitCoxRegression(matrix, terms, blocks, events, onTrace) : undefined;
  const warnings: string[] = [];
  if (!events) warnings.push('Nenhum evento foi observado durante o acompanhamento.');
  if (group && curves.length > 1 && !logRank) warnings.push('O log-rank requer variação e sobreposição suficientes nos conjuntos de risco dos grupos.');
  if (terms.length && events < 10 * terms.length) warnings.push('Há poucos eventos em relação ao número de coeficientes ajustados.');
  const global = cox?.proportionalHazards.find((test) => test.term === 'Global');
  if (global && global.p < 0.05) warnings.push('O teste global sinaliza possível violação da proporcionalidade dos riscos.');
  return {
    coefficients: cox?.coefficients ?? [], covariance: cox?.covariance ?? [], confidenceCritical: z95, warnings,
    survival: { curves, logRank, logLikelihood: cox?.logLikelihood, proportionalHazards: cox?.proportionalHazards,
      censored: event.length - events, ties: 'efron' },
  };
}
