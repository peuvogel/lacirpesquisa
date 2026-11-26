import jStat from 'jstat';
import { Matrix, QrDecomposition, inverse } from 'ml-matrix';
import { diagnoseCollinearity } from './collinearity';

export type RegressionId = 'poisson' | 'logistic' | 'logistic-gee' | 'logistic-mixed' | 'binomial' | 'quasi-binomial' | 'negative-binomial' | 'cox' | 'linear';
export type ModelId = RegressionId | 'summary';
export type Variance = 'model' | 'hc0' | 'cluster' | 'hac';
export type GeeCorrelation = 'independence' | 'exchangeable';

export const MODEL_LABELS: Record<ModelId, string> = {
  logistic: 'Logística binária', binomial: 'Binomial agrupada (sucessos e tentativas)',
  'logistic-gee': 'Logística GEE (efeito marginal)',
  'logistic-mixed': 'Logística multinível (intercepto aleatório)',
  'quasi-binomial': 'Quase-binomial agrupada',
  poisson: 'Poisson', 'negative-binomial': 'Binomial negativa (NB2)',
  cox: 'Sobrevivência (Kaplan–Meier e Cox)',
  linear: 'Regressão linear',
  summary: 'Estatística descritiva e testes',
};

export function usesTrials(model: ModelId) {
  return model === 'binomial' || model === 'quasi-binomial';
}

export function isBinaryLogistic(model: ModelId) {
  return model === 'logistic' || model === 'logistic-gee' || model === 'logistic-mixed';
}

export interface GlmInput {
  model: ModelId;
  y: number[];
  terms: string[];
  matrix: number[][];
  trials?: number[];
  offset?: number[];
  variance: Variance;
  clusters?: string[];
  hac?: { bandwidth: number; periods: number[] };
}

export interface CoefficientResult {
  coefficients: Array<{ term: string; beta: number; se: number; p: number; ci95: [number, number] }>;
  covariance: number[][];
  confidenceCritical: number;
  warnings: string[];
}

export interface GlmResult extends CoefficientResult {
  predictions: Array<{ fitted: number; pearsonResidual: number }>;
  deviance: number;
  dispersion: number;
  observedZeros: number;
  expectedZeros: number;
  highLeverage?: number;
  usedRows?: number[];
  dfResid: number;
  clusters?: number;
  theta?: number;
  fixedEffects?: { columns: string[]; levels: number[]; components: number; excluded: number; excludedEvents: number };
  gee?: { correlation: GeeCorrelation; alpha: number; singletonGroups: number; pairs: number };
  mixed?: { stdDev: number; icc: number; logLikelihood: number; quadraturePoints: number; boundary: boolean; singletonGroups: number };
}

export interface LinearResult extends CoefficientResult {
  predictions: Array<{ fitted: number; pearsonResidual: number }>;
  linear: { dfResid: number; residualSd: number; rSquared: number; clusters?: number };
}

type MeanFit = { beta: number[]; mean: number[]; weights: number[]; deviance: number };
const maxTheta = 100_000;
const tolerance = 1e-9;
export const z95 = 1.959963984540054;

export function twoSidedWaldP(statistic: number): number {
  const z = Math.abs(statistic);
  if (z < 5) return jStat.erfc(z / Math.SQRT2);
  // Mills ratio by continued fraction. A direct upper tail avoids subtracting
  // from 1, which cancels representable probabilities for large z.
  let tail = 0;
  for (let term = 40; term > 0; term -= 1) tail = term / (z + tail);
  return Math.exp(0.5 * Math.log(2 / Math.PI) - 0.5 * z * z - Math.log(z + tail));
}

export function waldCoefficients(terms: string[], beta: number[], covariance: Matrix, df?: number) {
  const confidenceCritical = df === undefined ? z95 : jStat.studentt.inv(0.975, df);
  const coefficients = terms.map((term, j) => {
    const estimate = beta[j];
    const se = Math.sqrt(covariance.get(j, j));
    if (!Number.isFinite(estimate) || !Number.isFinite(se) || se <= 0) throw new Error('O modelo não produziu erros-padrão válidos.');
    const p = df === undefined ? twoSidedWaldP(estimate / se) : 2 * jStat.studentt.cdf(-Math.abs(estimate / se), df);
    const margin = confidenceCritical * se;
    return { term, beta: estimate, se, p, ci95: [estimate - margin, estimate + margin] as [number, number] };
  });
  return { coefficients, confidenceCritical, covariance: covariance.to2DArray() };
}

export function validateGlmInput(input: GlmInput): number | undefined {
  const { y, matrix, terms, offset, trials, clusters, variance, model } = input;
  if (!terms.length || y.length <= terms.length) throw new Error('O número de observações deve superar o de parâmetros.');
  if (matrix.length !== y.length || matrix.some((row) => row.length !== terms.length || row.some((value) => !Number.isFinite(value)))) {
    throw new Error('A matriz do modelo contém dimensões ou valores inválidos.');
  }
  if (offset && (offset.length !== y.length || offset.some((value) => !Number.isFinite(value)))) {
    throw new Error('O offset contém valores inválidos.');
  }
  if (usesTrials(model) && (!trials || trials.length !== y.length || trials.some((value) => !Number.isSafeInteger(value) || value < 1))) {
    throw new Error('O denominador binomial precisa conter números inteiros positivos.');
  }
  if (model === 'linear' ? y.some((value) => !Number.isFinite(value))
    : y.some((value, i) => !Number.isSafeInteger(value) || value < 0 || value > (isBinaryLogistic(model) ? 1 : trials?.[i] ?? Infinity))) {
    throw new Error('O desfecho deve conter contagens compatíveis com a família e o denominador.');
  }
  if (variance === 'hac') {
    const hac = input.hac;
    if (!hac || !Number.isSafeInteger(hac.bandwidth) || hac.bandwidth < 1 || hac.bandwidth > 60 || hac.bandwidth >= y.length
      || hac.periods.length !== y.length || new Set(hac.periods).size !== y.length || hac.periods.some((period) => !Number.isSafeInteger(period))) {
      throw new Error('HAC requer uma série única e uma defasagem máxima entre 1 e 60, menor que o número de períodos observados.');
    }
  }
  if (variance !== 'cluster' && model !== 'logistic-mixed') return undefined;
  if (clusters?.length !== y.length || clusters.some((group) => !group.trim())) {
    throw new Error('Informe o agrupamento de cada observação usada.');
  }
  const count = new Set(clusters).size;
  if (count < 2) throw new Error('São necessários pelo menos dois agrupamentos distintos.');
  return count;
}

export function logistic(value: number) {
  const exponential = Math.exp(-Math.abs(value));
  const probability = value >= 0 ? 1 / (1 + exponential) : exponential / (1 + exponential);
  return Math.max(1e-15, Math.min(1 - 1e-15, probability));
}

export function weightedQr(
  matrix: number[][],
  weights: number[],
  terms?: readonly string[],
  y?: readonly number[],
  binaryOutcome = false,
) {
  const weighted = new Matrix(matrix.length, matrix[0].length);
  const norms = new Float64Array(weighted.columns);
  for (const [i, row] of matrix.entries()) {
    const scale = Math.sqrt(weights[i]);
    row.forEach((value, j) => {
      const cell = value * scale;
      weighted.set(i, j, cell);
      norms[j] += cell * cell;
    });
  }
  const qr = new QrDecomposition(weighted);
  const triangular = qr.upperTriangularMatrix;
  if (norms.some((norm, j) => !norm || Math.abs(triangular.get(j, j)) / Math.sqrt(norm) < 1e-10)) {
    throw new Error(diagnoseCollinearity({ matrix, weights, terms, y, binaryOutcome }));
  }
  return { qr, triangular };
}

export type SolverTrace = (text: string, kind?: 'step' | 'iter' | 'ok') => void;

export function fitMean(input: GlmInput, theta?: number, start?: number[], onTrace?: SolverTrace): MeanFit {
  const { y, model, terms, matrix, offset, trials } = input;
  const binomial = isBinaryLogistic(model) || usesTrials(model);
  const n = y.length;
  const total = y.reduce((sum, value) => sum + value, 0);
  const totalTrials = trials?.reduce((sum, value) => sum + value, 0) ?? n;
  if (!total || (binomial && total === totalTrials)) throw new Error('O desfecho não tem eventos ou não tem variação para estimação.');
  let beta = start ?? terms.map(() => 0);
  if (!start && terms[0] === '(Intercept)') {
    beta[0] = binomial ? Math.log(total / (totalTrials - total))
      : Math.log(total / (offset?.reduce((sum, value) => sum + Math.exp(value), 0) ?? n));
  }

  const evaluate = (current: number[]) => {
    const mean = new Array<number>(n);
    const weights = new Array<number>(n);
    const working = new Array<number>(n);
    let deviance = 0;
    let maxLinear = 0;
    let nearBoundary = 0;
    for (const [i, row] of matrix.entries()) {
      const linear = row.reduce((sum, value, j) => sum + value * current[j], 0);
      const eta = linear + (offset?.[i] ?? 0);
      const count = y[i];
      if (binomial) {
        const probability = logistic(eta);
        const size = trials?.[i] ?? 1;
        mean[i] = probability * size;
        weights[i] = size * probability * (1 - probability);
        const failures = size - count;
        deviance += 2 * ((count ? count * Math.log(count / mean[i]) : 0)
          + (failures ? failures * Math.log(failures / (size * (1 - probability))) : 0));
        if (probability < 1e-8 || probability > 1 - 1e-8) nearBoundary += 1;
      } else {
        mean[i] = Math.max(1e-15, Math.exp(eta));
        weights[i] = mean[i] / (1 + (theta ? mean[i] / theta : 0));
        deviance += 2 * ((count ? count * Math.log(count / mean[i]) : 0)
          - (theta ? (count + theta) * Math.log1p((count - mean[i]) / (mean[i] + theta)) : count - mean[i]));
      }
      working[i] = linear + (count - mean[i]) / (binomial ? weights[i] : mean[i]);
      maxLinear = Math.max(maxLinear, Math.abs(eta));
    }
    return { mean, weights, working, deviance, maxLinear, nearBoundary };
  };

  let state = evaluate(beta);
  for (let iteration = 0; iteration < 80; iteration += 1) {
    if (binomial && state.nearBoundary && state.maxLinear > 30 && (state.deviance < 1e-6 || iteration >= 30)) {
      throw new Error(diagnoseCollinearity({
        matrix,
        terms,
        weights: state.weights,
        y,
        binaryOutcome: isBinaryLogistic(model),
        contextPrefix: 'Separação ou estimativas logísticas no limite',
      }));
    }
    const { qr } = weightedQr(matrix, state.weights, terms, y, isBinaryLogistic(model));
    const target = Matrix.columnVector(state.working.map((value, i) => value * Math.sqrt(state.weights[i])));
    let next = qr.solve(target).to1DArray();
    let nextState = evaluate(next);
    let steps = 0;
    while ((!Number.isFinite(nextState.deviance) || nextState.deviance > state.deviance + 1e-8) && steps < 24) {
      next = next.map((value, i) => (value + beta[i]) / 2);
      nextState = evaluate(next);
      steps += 1;
    }
    if (!Number.isFinite(nextState.deviance) || nextState.deviance > state.deviance + 1e-8) break;
    let maxDelta = 0;
    const stable = next.every((value, i) => {
      const diff = Math.abs(value - beta[i]);
      if (diff > maxDelta) maxDelta = diff;
      return diff <= tolerance * (1 + Math.abs(value));
    });
    beta = next;
    state = nextState;
    if (onTrace && (iteration < 6 || iteration % 3 === 0 || stable)) {
      const halveNote = steps > 0 ? `, step_halve=${steps}` : '';
      onTrace(`irls.step(iter=${iteration + 1}) -> deviance=${state.deviance.toFixed(2)}, max|Δβ|=${maxDelta.toExponential(1)}${halveNote}`, 'iter');
    }
    if (stable) {
      onTrace?.(`irls.converged(iters=${iteration + 1}, deviance=${state.deviance.toFixed(2)})`, 'step');
      return { beta, mean: state.mean, weights: state.weights, deviance: state.deviance };
    }
  }
  throw new Error(binomial ? 'O ajuste logístico não convergiu. Verifique possível separação.' : 'O modelo não convergiu.');
}

function digamma(value: number): number {
  let shifted = value;
  let correction = 0;
  while (shifted < 10) {
    correction -= 1 / shifted;
    shifted += 1;
  }
  const square = 1 / (shifted * shifted);
  return correction + Math.log(shifted) - 0.5 / shifted
    - square * (1 / 12 - square * (1 / 120 - square * (1 / 252 - square / 240)));
}

function estimateTheta(y: number[], mean: number[]): number {
  function score(theta: number) {
    const psi = digamma(theta);
    return y.reduce((sum, count, i) => {
      const mu = mean[i];
      return sum + digamma(theta + count) - psi - Math.log1p(mu / theta) + (mu - count) / (theta + mu);
    }, 0);
  }
  let low = 1e-5;
  let high = maxTheta;
  if (score(high) >= 0) return high;
  for (let iteration = 0; iteration < 45; iteration += 1) {
    const middle = Math.sqrt(low * high);
    if (score(middle) > 0) low = middle;
    else high = middle;
  }
  return Math.sqrt(low * high);
}

function fitNegativeBinomial(input: GlmInput, onTrace?: SolverTrace): [MeanFit, number] {
  onTrace?.(`nb2.init(n=${input.y.length}, p=${input.terms.length})`, 'step');
  let fit = fitMean(input, undefined, undefined, onTrace);
  let theta = estimateTheta(input.y, fit.mean);
  for (let iteration = 0; iteration < 50; iteration += 1) {
    fit = fitMean(input, theta, fit.beta);
    const next = estimateTheta(input.y, fit.mean);
    if (onTrace && (iteration < 5 || iteration % 3 === 0)) {
      onTrace(`nb2.theta(iter=${iteration + 1}) -> θ=${next.toFixed(4)}, deviance=${fit.deviance.toFixed(2)}`, 'iter');
    }
    if (Math.abs(Math.log(next) - Math.log(theta)) < 1e-8) {
      if (theta >= maxTheta) throw new Error('A dispersão da binomial negativa está no limite de Poisson. Compare o ajuste de Poisson.');
      onTrace?.(`nb2.converged(θ=${theta.toFixed(4)}, iters=${iteration + 1})`, 'step');
      return [fit, theta];
    }
    theta = next;
  }
  throw new Error('A estimativa de dispersão da binomial negativa não convergiu.');
}

function covariance(input: GlmInput, fit: MeanFit, theta?: number, clusterCount?: number) {
  const size = input.terms.length;
  const inverseR = inverse(weightedQr(input.matrix, fit.weights, input.terms, input.y, isBinaryLogistic(input.model)).triangular);
  const bread = inverseR.mmul(inverseR.transpose());
  const highLeverage = input.matrix.reduce((count, row, i) => {
    const diagonal = row.reduce((sum, value, j) => {
      const contribution = row.reduce((dot, cell, k) => dot + bread.get(j, k) * cell, 0);
      return sum + value * contribution;
    }, 0);
    return count + Number(fit.weights[i] * diagonal >= 0.99);
  }, 0);
  if (input.variance === 'model') return { matrix: bread, highLeverage };
  const meat = Matrix.zeros(size, size);
  const clusterScores = new Map<string, number[]>();
  const scores = input.variance === 'hac' ? new Map<number, number[]>() : undefined;
  function accumulate(score: number[], other = score, weight = 1) {
    score.forEach((a, i) => other.forEach((b, j) => meat.set(i, j, meat.get(i, j) + weight * a * b)));
  }
  for (const [i, row] of input.matrix.entries()) {
    const mu = fit.mean[i];
    const residual = (input.y[i] - mu) / (theta ? 1 + mu / theta : 1);
    const score = row.map((value) => value * residual);
    if (scores) scores.set(input.hac!.periods[i], score);
    if (!clusterCount) accumulate(score);
    else {
      const key = input.clusters![i];
      const group = clusterScores.get(key);
      clusterScores.set(key, group ? group.map((value, j) => value + score[j]) : score);
    }
  }
  for (const score of clusterScores.values()) accumulate(score);
  if (clusterCount) meat.mul(clusterCount / (clusterCount - 1));
  if (scores) {
    const bandwidth = input.hac!.bandwidth;
    for (const [period, score] of scores) {
      for (let lag = 1; lag <= bandwidth; lag += 1) {
        const prior = scores.get(period - lag);
        if (!prior) continue;
        const weight = 1 - lag / (bandwidth + 1);
        accumulate(score, prior, weight);
        accumulate(prior, score, weight);
      }
    }
  }
  return { matrix: bread.mmul(meat).mmul(bread), highLeverage };
}

export function fitGlm(input: GlmInput, onTrace?: SolverTrace): GlmResult {
  if (input.model === 'logistic-mixed' || input.model === 'logistic-gee') throw new Error('Use o estimador para dados agrupados.');
  if (input.model === 'cox') throw new Error('Use o estimador de sobrevivência.');
  if (input.model === 'linear' || input.model === 'summary') throw new Error('Escolha o estimador correspondente ao modelo.');
  const clusters = validateGlmInput(input);
  onTrace?.(`glm.init(family=${input.model}, n=${input.y.length}, p=${input.terms.length}, var=${input.variance})`, 'step');
  const [fit, theta] = input.model === 'negative-binomial'
    ? fitNegativeBinomial(input, onTrace)
    : [fitMean(input, undefined, undefined, onTrace), undefined];
  onTrace?.(`cov.${input.variance}(${input.terms.length}×${input.terms.length}) -> wald.ci95()`, 'step');
  return summarizeGlm(input, fit, theta, clusters);
}

export function fitLinear(input: GlmInput, onTrace?: SolverTrace): LinearResult {
  const clusters = validateGlmInput(input);
  const { y, matrix, terms } = input;
  onTrace?.(`ols.qr(X[${y.length}×${terms.length}], var=${input.variance})`, 'step');
  const weights = y.map(() => 1);
  const fit = weightedQr(matrix, weights, terms);
  const beta = fit.qr.solve(Matrix.columnVector(y)).to1DArray();
  const mean = matrix.map((row) => row.reduce((sum, value, j) => sum + value * beta[j], 0));
  const residualSS = y.reduce((sum, value, i) => sum + (value - mean[i]) ** 2, 0);
  const dfResid = y.length - terms.length;
  const yMean = y.reduce((sum, value) => sum + value, 0) / y.length;
  const totalSS = y.reduce((sum, value) => sum + (value - yMean) ** 2, 0);
  if (totalSS <= 0 || residualSS <= 1e-24 * totalSS) throw new Error('A regressão precisa de variação residual para calcular a inferência.');
  const residualVariance = residualSS / dfResid;
  onTrace?.(`ols.solved(df=${dfResid}, R²=${(1 - residualSS / totalSS).toFixed(4)})`, 'iter');
  const cov = covariance(input, { beta, mean, weights, deviance: residualSS }, undefined, clusters).matrix;
  if (input.variance === 'model') cov.mul(residualVariance);
  return {
    ...waldCoefficients(terms, beta, cov, clusters !== undefined ? clusters - 1 : dfResid),
    predictions: mean.map((fitted, i) => ({ fitted, pearsonResidual: (y[i] - fitted) / Math.sqrt(residualVariance) })),
    linear: { dfResid, residualSd: Math.sqrt(residualVariance), rSquared: 1 - residualSS / totalSS, clusters },
    warnings: clusters !== undefined && clusters < 30 ? [`Há ${clusters} agrupamentos. Avalie a estabilidade da inferência.`] : [],
  };
}

export function summarizeGlm(
  input: GlmInput, fit: MeanFit, theta?: number, clusters?: number, absorbed = 0, covarianceOverride?: Matrix,
): GlmResult {
  const binomial = isBinaryLogistic(input.model) || usesTrials(input.model);
  const { matrix: cov, highLeverage } = covarianceOverride ? { matrix: covarianceOverride, highLeverage: undefined }
    : covariance(input, fit, theta, clusters);
  let expectedZeros = 0;
  let observedZeros = 0;
  const predictions = fit.mean.map((fitted, i) => {
    const size = input.trials?.[i] ?? 1;
    const variance = binomial ? fit.weights[i] : fitted * (1 + (theta ? fitted / theta : 0));
    const zeroProbability = binomial ? (1 - fitted / size) ** size
      : theta ? Math.exp(-theta * Math.log1p(fitted / theta)) : Math.exp(-fitted);
    expectedZeros += zeroProbability;
    if (!input.y[i]) observedZeros += 1;
    return { fitted, pearsonResidual: (input.y[i] - fitted) / Math.sqrt(variance) };
  });
  const dfResid = input.y.length - input.terms.length - absorbed;
  const dispersion = predictions.reduce((sum, row) => sum + row.pearsonResidual ** 2, 0) / dfResid;
  const studentized = input.model === 'quasi-binomial' && input.variance === 'model';
  if (studentized) {
    if (dispersion <= 1e-12) throw new Error('A quase-binomial não obteve dispersão residual suficiente para estimar os intervalos.');
    cov.mul(dispersion);
  }
  const estimates = waldCoefficients(input.terms, fit.beta, cov, studentized ? dfResid : undefined);
  const warnings: string[] = [];
  if (highLeverage) warnings.push(`${highLeverage} observação(ões) com alavancagem próxima de 1. A inferência, especialmente a robusta, pode ser instável.`);
  if (clusters !== undefined && clusters < 30) warnings.push(`Há ${clusters} agrupamentos. A inferência por aproximação normal pode ser instável.`);
  if (binomial) {
    const events = input.y.reduce((sum, value) => sum + value, 0);
    const total = input.trials?.reduce((sum, value) => sum + value, 0) ?? input.y.length;
    if (Math.min(events, total - events) < 10 * input.terms.length) warnings.push('Há poucos eventos ou não eventos em relação ao número de parâmetros.');
  }
  if (!covarianceOverride && dispersion > 1.5) warnings.push('A dispersão de Pearson está elevada. Examine o ajuste e compare modelos antes de interpretar os intervalos.');
  return {
    ...estimates, predictions, deviance: fit.deviance,
    dfResid, dispersion, theta, clusters, observedZeros, expectedZeros, highLeverage, warnings,
  };
}
