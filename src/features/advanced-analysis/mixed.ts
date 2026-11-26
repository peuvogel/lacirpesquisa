import { CholeskyDecomposition, Matrix } from 'ml-matrix';
import { diagnoseCollinearity } from './collinearity';
import { prepareBinaryClusters, unscaleCovariance } from './clusterDesign';
import { logistic, summarizeGlm, type GlmInput } from './models';

// Standard-normal nodes and normalized weights for a 17-point Hermite rule.
const halfRule = [
  [0, 0.2995383701266054], [0.7518426007038961, 0.2267063084689769],
  [1.5098833077967413, 0.0974063711627211], [2.2810194402529893, 0.0230866570257110],
  [3.0737971753281936, 0.00285894606228462], [3.900065717198011, 0.000168491431551339],
  [4.778531589629984, 0.00000401267944797986], [5.744460078659405, 2.80801611793058e-8],
  [6.889122439895332, 2.5843149193749e-11],
];
const rule = halfRule.flatMap(([z, weight]) => z ? [[-z, weight], [z, weight]] : [[z, weight]])
  .map(([z, weight]) => ({ z, logWeight: Math.log(weight) + z * z / 2 }));

function dot(left: number[], right: number[]) {
  let sum = 0;
  for (let j = 0; j < left.length; j += 1) sum += left[j] * right[j];
  return sum;
}

function adaptiveMode(rows: number[], eta: number[], y: number[], precision: number) {
  let low = -rows.length / precision;
  let high = rows.length / precision;
  let mode = 0;
  for (let iteration = 0; iteration < 60; iteration += 1) {
    let score = -mode * precision;
    let information = precision;
    for (const i of rows) {
      const probability = logistic(eta[i] + mode);
      score += y[i] - probability;
      information += probability * (1 - probability);
    }
    const shift = score / information;
    if (Math.abs(shift) <= 1e-10 * (1 + Math.abs(mode))) return { mode, scale: 1 / Math.sqrt(information) };
    if (score > 0) low = mode;
    else high = mode;
    const next = mode + shift;
    mode = next > low && next < high ? next : (low + high) / 2;
  }
  throw new Error('A integração do efeito aleatório não convergiu.');
}

interface FitState {
  loss: number;
  gradient: number[];
  mean?: number[];
}

function minimize(
  evaluate: (params: number[]) => FitState,
  start: number[],
  informationScale: number,
  onTrace?: (text: string, kind?: 'step' | 'iter' | 'ok') => void,
) {
  let params = start;
  let state = evaluate(params);
  let converged = false;
  const size = params.length;
  const initialInverse = () => Matrix.eye(size).mul(informationScale);
  let hessianInverse = initialInverse();
  for (let iteration = 0; iteration < 160; iteration += 1) {
    const gradNorm = Math.max(...state.gradient.map(Math.abs));
    if (gradNorm < 7e-10) {
      converged = true;
      onTrace?.(`glmm.bfgs.converged(iters=${iteration}, loss=${state.loss.toFixed(6)})`, 'step');
      break;
    }
    let direction = hessianInverse.mmul(Matrix.columnVector(state.gradient)).mul(-1).to1DArray();
    if (dot(direction, state.gradient) >= 0) {
      hessianInverse = initialInverse();
      direction = state.gradient.map((value) => -value * informationScale);
    }
    const largest = Math.max(...direction.map(Math.abs));
    if (largest > 1) direction = direction.map((value) => value / largest);
    const slope = dot(direction, state.gradient);
    let step = 1;
    let trial = params.map((value, j) => value + direction[j]);
    let next = evaluate(trial);
    while (next.loss > state.loss + 1e-4 * step * slope && step > 1e-8) {
      step /= 2;
      trial = params.map((value, j) => value + step * direction[j]);
      next = evaluate(trial);
    }
    if (step <= 1e-8 || !Number.isFinite(next.loss)) break;
    const displacement = direction.map((value) => value * step);
    const difference = next.gradient.map((value, j) => value - state.gradient[j]);
    const curvature = dot(displacement, difference);
    if (curvature > 1e-15) {
      const inverseTimesDifference = hessianInverse.mmul(Matrix.columnVector(difference)).to1DArray();
      const multiplier = (1 + dot(difference, inverseTimesDifference) / curvature) / curvature;
      for (let j = 0; j < size; j += 1) for (let k = 0; k < size; k += 1) {
        const update = multiplier * displacement[j] * displacement[k]
          - (inverseTimesDifference[j] * displacement[k] + displacement[j] * inverseTimesDifference[k]) / curvature;
        hessianInverse.set(j, k, hessianInverse.get(j, k) + update);
      }
    }
    params = trial;
    state = next;
    if (onTrace && (iteration < 5 || iteration % 4 === 0)) {
      onTrace(`glmm.bfgs(iter=${iteration + 1}) -> loss=${state.loss.toFixed(5)}, |∇|=${gradNorm.toExponential(1)}, σ=${Math.exp(params[size - 1]).toFixed(3)}`, 'iter');
    }
  }
  return { params, state, converged };
}

export function fitLogisticMixed(input: GlmInput, onTrace?: (text: string, kind?: 'step' | 'iter' | 'ok') => void) {
  if (input.model !== 'logistic-mixed' || input.variance !== 'model') {
    throw new Error('A logística multinível usa erros-padrão da máxima verossimilhança e um intercepto aleatório.');
  }
  const { groups, scales, design, initial, maxSize, singletonGroups } = prepareBinaryClusters(input);
  if (maxSize < 2) throw new Error('O intercepto aleatório exige observações repetidas no mesmo grupo.');
  onTrace?.(`glmm.init(groups=${groups.length}, p=${scales.length}, quad=${rule.length}pt Gauss-Hermite)`, 'step');
  const { y } = input;
  const p = scales.length;
  const probabilities = new Float64Array(rule.length * maxSize);
  const logNodeWeights = new Float64Array(rule.length);
  const effects = new Float64Array(rule.length);
  const initialLoss = initial.deviance / (2 * y.length);

  function evaluate(params: number[], predictions = false): FitState {
    const logSd = params[p];
    if (logSd < -10 || logSd > 3 || params.some((value) => !Number.isFinite(value))) return { loss: Infinity, gradient: [] };
    const precision = Math.exp(-2 * logSd);
    const fixed = params.slice(0, p);
    const eta = design.map((row) => dot(row, fixed));
    const gradient = Array<number>(p + 1).fill(0);
    const mean = predictions ? new Array<number>(y.length) : undefined;
    let llik = 0;
    for (const rows of groups) {
      const { mode, scale } = adaptiveMode(rows, eta, y, precision);
      let peak = -Infinity;
      for (const [q, { z, logWeight }] of rule.entries()) {
        const effect = mode + scale * z;
        effects[q] = effect;
        let joint = logWeight - effect * effect * precision / 2;
        for (let j = 0; j < rows.length; j += 1) {
          const i = rows[j];
          const linear = eta[i] + effect;
          const exponential = Math.exp(-Math.abs(linear));
          probabilities[q * maxSize + j] = linear >= 0 ? 1 / (1 + exponential) : exponential / (1 + exponential);
          joint -= Math.log1p(exponential) + Math.max(0, y[i] ? -linear : linear);
        }
        logNodeWeights[q] = joint;
        peak = Math.max(peak, joint);
      }
      let totalWeight = 0;
      for (let q = 0; q < rule.length; q += 1) {
        logNodeWeights[q] = Math.exp(logNodeWeights[q] - peak);
        totalWeight += logNodeWeights[q];
      }
      llik += peak + Math.log(totalWeight) + Math.log(scale) - logSd;
      for (let q = 0; q < rule.length; q += 1) {
        logNodeWeights[q] /= totalWeight;
        gradient[p] += logNodeWeights[q] * (effects[q] ** 2 * precision - 1);
      }
      for (let j = 0; j < rows.length; j += 1) {
        const i = rows[j];
        let mu = 0;
        for (let q = 0; q < rule.length; q += 1) mu += logNodeWeights[q] * probabilities[q * maxSize + j];
        if (mean) mean[i] = Math.min(1 - 1e-15, Math.max(1e-15, mu));
        const residual = y[i] - mu;
        for (let k = 0; k < p; k += 1) gradient[k] += design[i][k] * residual;
      }
    }
    return { loss: -llik / y.length, gradient: gradient.map((value) => -value / y.length), mean };
  }

  const eventFraction = y.reduce((sum, value) => sum + value, 0) / y.length;
  const result = minimize(evaluate, [...initial.beta, Math.log(0.6)], 1 / (eventFraction * (1 - eventFraction)), onTrace);
  const sd = Math.exp(result.params[p]);
  const boundaryScore = groups.reduce((total, group) => {
    const score = group.reduce((sum, i) => sum + y[i] - initial.mean[i], 0);
    return total + (score ** 2 - group.reduce((sum, i) => sum + initial.weights[i], 0)) / 2;
  }, 0);
  const boundary = boundaryScore <= 1e-6 && initialLoss - result.state.loss < 1e-9;
  if (!boundary && (!result.converged || sd >= 19)) {
    throw new Error('A logística multinível não convergiu. Revise grupos pequenos e possível separação do desfecho.');
  }
  let summary;
  if (boundary) {
    summary = summarizeGlm(input, { ...initial, beta: initial.beta.map((value, j) => value / scales[j]) }, undefined, groups.length);
    summary.warnings.push('A variância do intercepto foi estimada no limite zero. A inferência dos coeficientes coincide com a logística sem efeito aleatório.');
  } else {
    onTrace?.(`glmm.hessian(cholesky(${p + 1}×${p + 1}), σ=${sd.toFixed(4)})`, 'step');
    const information = Matrix.zeros(p + 1, p + 1);
    for (let j = 0; j <= p; j += 1) {
      const step = 1e-4 * (1 + Math.abs(result.params[j]));
      const upper = result.params.slice();
      const lower = result.params.slice();
      upper[j] += step;
      lower[j] -= step;
      const plus = evaluate(upper).gradient;
      const minus = evaluate(lower).gradient;
      for (let k = 0; k <= p; k += 1) information.set(k, j, (plus[k] - minus[k]) * y.length / (2 * step));
    }
    for (let j = 0; j <= p; j += 1) for (let k = 0; k < j; k += 1) {
      const midpoint = (information.get(j, k) + information.get(k, j)) / 2;
      information.set(j, k, midpoint);
      information.set(k, j, midpoint);
    }
    const solver = new CholeskyDecomposition(information);
    if (!solver.isPositiveDefinite()) {
      throw new Error(diagnoseCollinearity({
        matrix: input.matrix,
        terms: input.terms,
        y: input.y,
        binaryOutcome: true,
        contextPrefix: 'A curvatura da verossimilhança multinível ficou singular',
      }));
    }
    const covariance = solver.solve(Matrix.eye(p + 1)).subMatrix(0, p - 1, 0, p - 1);
    const { mean, loss } = evaluate(result.params, true);
    const beta = scales.map((scale, j) => result.params[j] / scale);
    summary = summarizeGlm(input, { beta, mean: mean!, weights: mean!.map((value) => value * (1 - value)), deviance: 2 * loss * y.length },
      undefined, groups.length, 1, unscaleCovariance(covariance, scales));
  }
  const stdDev = boundary ? 0 : sd;
  summary.mixed = { stdDev, icc: stdDev ** 2 / (stdDev ** 2 + Math.PI ** 2 / 3),
    logLikelihood: -summary.deviance / 2, quadraturePoints: rule.length, boundary, singletonGroups };
  return summary;
}
