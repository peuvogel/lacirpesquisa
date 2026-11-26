/**
 * Client-side GLM fits (Poisson, Negative Binomial, Logistic) via IRLS.
 * Validates against golden JSON at display precision (Phase 3 Wave 0).
 */
import { fitGlm, z95 } from '@/features/advanced-analysis/models';

const MAX_DESIGN_COLUMNS = 32;

export interface GlmCoefficient {
  term: string;
  beta: number;
  se: number;
  z: number;
  p: number;
}

export interface GlmFitResult {
  coefficients: GlmCoefficient[];
  deviance: number;
  dfResid: number;
  pearsonChi2: number;
  converged: boolean;
  iterations: number;
  covariance?: number[][];
  confidenceCritical?: number;
  predictions?: Array<{ fitted: number; pearsonResidual: number }>;
  warnings?: string[];
}

export interface NegativeBinomialFitResult extends GlmFitResult {
  theta: number;
}

export interface LogisticFitResult extends GlmFitResult {
  oddsRatios: Array<{ term: string; or: number; ci95: [number, number] }>;
}

export interface GlmDesign {
  terms: string[];
  matrix: number[][];
  /** Fixed contribution to the linear predictor, usually log(person-time/population). */
  offset?: number[];
}

// Use the same validated QR-based estimator as adjusted models. This keeps
// NB2 maximum-likelihood dispersion, covariance and tail probabilities consistent.
function runValidated(model: 'poisson' | 'negative-binomial' | 'logistic', y: number[], design: GlmDesign) {
  if (design.terms.length > MAX_DESIGN_COLUMNS) throw new Error(`Design matrix excede ${MAX_DESIGN_COLUMNS} colunas.`);
  let iterations = 0;
  const result = fitGlm({ model, y, matrix: design.matrix, terms: design.terms, offset: design.offset, variance: 'model' }, (text) => {
    const match = /irls\.(?:step\(iter|converged\(iters)=(\d+)/.exec(text);
    if (match) iterations = Math.max(iterations, Number(match[1]));
  });
  return {
    coefficients: result.coefficients.map(({ term, beta, se, p }) => ({ term, beta, se, p, z: beta / se })),
    deviance: result.deviance, dfResid: result.dfResid,
    pearsonChi2: result.dispersion * result.dfResid,
    converged: true, iterations, theta: result.theta,
    covariance: result.covariance, confidenceCritical: result.confidenceCritical,
    predictions: result.predictions, warnings: result.warnings,
  };
}
export function fitPoisson(y: number[], design: GlmDesign): GlmFitResult {
  return runValidated('poisson', y, design);
}
export function fitNegativeBinomial(y: number[], design: GlmDesign): NegativeBinomialFitResult {
  const result = runValidated('negative-binomial', y, design);
  return { ...result, theta: result.theta! };
}
export function fitLogistic(y: number[], design: GlmDesign): LogisticFitResult {
  const fit = runValidated('logistic', y, design);
  return { ...fit, oddsRatios: fit.coefficients.map(({ term, beta, se }) => ({
    term, or: Math.exp(beta), ci95: [Math.exp(beta - z95 * se), Math.exp(beta + z95 * se)] as [number, number],
  })) };
}

/** Build intercept + treatment dummy columns (contr.treatment) for a numeric + optional categorical predictor. */
export function buildTreatmentDesign(
  rows: Array<{ outcome: number; numeric?: number; category?: string }>,
  categoryLevels?: string[],
): GlmDesign {
  const levels = categoryLevels ?? [...new Set(rows.map((row) => row.category).filter(Boolean) as string[])].sort();
  const hasNumeric = rows.some((row) => row.numeric !== undefined && Number.isFinite(row.numeric));
  const hasCategory = levels.length > 0;
  const terms = ['(Intercept)'];
  if (hasNumeric) terms.push('x');
  if (hasCategory && levels.length > 1) {
    levels.slice(1).forEach((level) => terms.push(String(level)));
  }

  const matrix = rows.map((row) => {
    const vector = [1];
    if (hasNumeric) vector.push(row.numeric ?? 0);
    if (hasCategory && levels.length > 1) {
      levels.slice(1).forEach((level) => vector.push(row.category === level ? 1 : 0));
    }
    return vector;
  });

  return { terms, matrix };
}
