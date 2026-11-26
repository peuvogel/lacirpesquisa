import { CholeskyDecomposition, Matrix } from 'ml-matrix';
import { diagnoseCollinearity } from './collinearity';
import { logistic, summarizeGlm, type GeeCorrelation, type GlmInput, type SolverTrace } from './models';
import { prepareBinaryClusters, unscaleCovariance } from './clusterDesign';

function dot(x: number[], beta: number[]) {
  let sum = 0;
  for (let j = 0; j < beta.length; j += 1) sum += x[j] * beta[j];
  return sum;
}

export function fitLogisticGee(input: GlmInput, correlation: GeeCorrelation, onTrace?: SolverTrace) {
  if (input.model !== 'logistic-gee' || input.variance !== 'cluster') {
    throw new Error('GEE logístico requer desfecho binário e inferência robusta por agrupamento.');
  }
  const { groups, scales, design, initial, maxSize, singletonGroups } = prepareBinaryClusters(input);
  const p = scales.length;
  if (groups.length <= p) throw new Error('O sanduíche GEE requer mais agrupamentos independentes que coeficientes.');
  const pairs = groups.reduce((sum, rows) => sum + rows.length * (rows.length - 1) / 2, 0);
  if (correlation === 'exchangeable' && !pairs) throw new Error('A correlação permutável exige observações repetidas em pelo menos um grupo.');
  onTrace?.(`gee.init(clusters=${groups.length}, p=${p}, corr=${correlation})`, 'step');

  function estimatingEquations(beta: number[], includeMeat = false) {
    const mean = design.map((row) => logistic(dot(row, beta)));
    const weights = mean.map((value) => value * (1 - value));
    const deviations = weights.map(Math.sqrt);
    const pearson = mean.map((value, i) => (input.y[i] - value) / deviations[i]);
    let moment = 0;
    if (correlation === 'exchangeable') {
      for (const rows of groups) {
        let total = 0;
        let squares = 0;
        for (const i of rows) {
          total += pearson[i];
          squares += pearson[i] ** 2;
        }
        moment += (total ** 2 - squares) / 2;
      }
      moment /= pairs;
    }
    // A margin inside the positive-definite range keeps the inverse well-conditioned.
    const alpha = correlation === 'independence' ? 0 : Math.max(-0.99 / (maxSize - 1), Math.min(0.99, moment));
    const bread = Matrix.zeros(p, p);
    const meat = Matrix.zeros(p, p);
    const score = new Float64Array(p);
    for (const rows of groups) {
      const xSum = new Float64Array(p);
      const clusterScore = new Float64Array(p);
      let rSum = 0;
      const factor = 1 / (1 - alpha);
      const rankOne = alpha / (1 + (rows.length - 1) * alpha);
      for (const i of rows) {
        rSum += pearson[i];
        const row = design[i];
        for (let j = 0; j < p; j += 1) {
          if (row[j] === 0) continue;
          const weighted = row[j] * deviations[i];
          xSum[j] += weighted;
          clusterScore[j] += row[j] * (input.y[i] - mean[i]);
          for (let k = 0; k <= j; k += 1) {
            const value = factor * weights[i] * row[j] * row[k];
            bread.set(j, k, bread.get(j, k) + value);
          }
        }
      }
      for (let j = 0; j < p; j += 1) {
        clusterScore[j] = factor * (clusterScore[j] - rankOne * xSum[j] * rSum);
        score[j] += clusterScore[j];
        for (let k = 0; k <= j; k += 1) {
          bread.set(j, k, bread.get(j, k) - factor * rankOne * xSum[j] * xSum[k]);
          if (includeMeat) meat.set(j, k, meat.get(j, k) + clusterScore[j] * clusterScore[k]);
        }
      }
    }
    for (let j = 0; j < p; j += 1) for (let k = 0; k < j; k += 1) {
      bread.set(k, j, bread.get(j, k));
      if (includeMeat) meat.set(k, j, meat.get(j, k));
    }
    return { alpha, moment, bread, meat, score: Array.from(score), mean, weights };
  }

  let beta = initial.beta.slice();
  let converged = false;
  for (let iteration = 0; iteration < 75; iteration += 1) {
    const { alpha, bread, score, weights: iterWeights } = estimatingEquations(beta);
    const solver = new CholeskyDecomposition(bread);
    if (!solver.isPositiveDefinite()) {
      throw new Error(diagnoseCollinearity({
        matrix: input.matrix,
        terms: input.terms,
        weights: iterWeights,
        y: input.y,
        binaryOutcome: true,
        contextPrefix: 'A matriz GEE ficou singular',
      }));
    }
    const change = solver.solve(Matrix.columnVector(score)).to1DArray();
    const maxChange = Math.max(...change.map(Math.abs));
    const isStable = change.every((value, j) => Math.abs(value) <= 1e-8 * (1 + Math.abs(beta[j])));
    if (onTrace && (iteration < 5 || iteration % 3 === 0 || isStable)) {
      onTrace(`gee.step(iter=${iteration + 1}) -> α=${alpha.toFixed(4)}, max|Δβ|=${maxChange.toExponential(1)}`, 'iter');
    }
    if (isStable) {
      converged = true;
      break;
    }
    const step = Math.max(1, ...change.map(Math.abs));
    beta = beta.map((value, j) => value + change[j] / step);
  }
  if (!converged) throw new Error('O GEE não convergiu. Revise a separação do desfecho ou tente independência de trabalho.');
  onTrace?.(`gee.sandwich(p=${p}, clusters=${groups.length})`, 'step');
  const { alpha, moment, bread, meat, mean, weights } = estimatingEquations(beta, true);
  const solver = new CholeskyDecomposition(bread);
  if (!solver.isPositiveDefinite()) {
    throw new Error(diagnoseCollinearity({
      matrix: input.matrix,
      terms: input.terms,
      weights,
      y: input.y,
      binaryOutcome: true,
      contextPrefix: 'A matriz GEE ficou singular',
    }));
  }
  const inverseBread = solver.solve(Matrix.eye(p));
  const sandwich = inverseBread.mmul(meat).mmul(inverseBread);
  const logLikelihoodIndependent = mean.reduce((sum, value, i) => sum + (input.y[i] ? Math.log(value) : Math.log1p(-value)), 0);
  const result = summarizeGlm(input, { beta: beta.map((value, j) => value / scales[j]), mean, weights, deviance: -2 * logLikelihoodIndependent },
    undefined, groups.length, 0, unscaleCovariance(sandwich, scales));
  result.gee = { correlation, alpha, singletonGroups, pairs };
  if (alpha !== moment) result.warnings.push('A correlação de trabalho foi limitada ao intervalo em que a matriz é invertível.');
  return result;
}
