import jStat from 'jstat';
import { fitMean, logistic, validateGlmInput, type GlmInput } from './models';

export interface PropensityCovariate {
  name: string;
  kind: 'numeric' | 'binary';
  timing: 'pre-exposure';
}

export interface PropensityHospital {
  id: string;
  treated: 0 | 1;
  baseline: Readonly<Record<string, number>>;
}

export interface PropensityInput {
  covariates: readonly PropensityCovariate[];
  hospitals: readonly PropensityHospital[];
}

export interface PropensityPair {
  treatedId: string;
  controlId: string;
  distance: number;
}

export interface PropensityDesign {
  unit: 'hospital';
  estimand: 'att-matched-treated-hospitals';
  assignmentCoefficients: Array<{ term: string; beta: number }>;
  pairs: PropensityPair[];
  hospitals: Array<{ id: string; treated: 0 | 1; logit: number; score: number; weight: 0 | 1; inCommonSupport: boolean }>;
  balance: Array<{ name: string; before: number | null; after: number | null; standardizer: number }>;
  support: { treated: [number, number]; control: [number, number]; common: [number, number] };
  caliper: number;
  pooledLogitSd: number;
  diagnostics: {
    treated: number;
    controls: number;
    matchedPairs: number;
    outsideSupport: string[];
    unmatchedInSupport: string[];
  };
  warnings: string[];
}

export class PropensityError extends Error {
  constructor(readonly code: 'BASELINE_REQUIRED' | 'INVALID_HOSPITAL_DESIGN' | 'POSITIVITY_FAILURE', message: string) {
    super(message);
    this.name = 'PropensityError';
  }
}

export interface HospitalOutcome {
  id: string;
  value: number | null;
}

export interface MatchedAttResult {
  unit: 'hospital';
  estimand: PropensityDesign['estimand'];
  estimate: number;
  treatedMean: number;
  controlMean: number;
  se: number | null;
  ci95: [number, number] | null;
  p: number | null;
  df: number;
  pairs: Array<PropensityPair & { treatedOutcome: number; controlOutcome: number; difference: number }>;
  warnings: string[];
}

const idOrder = (a: string, b: string) => a < b ? -1 : Number(a > b);
function mean(values: readonly number[]) {
  const origin = values[0];
  const centered = origin + values.reduce((sum, value) => sum + (value - origin) / values.length, 0);
  return Number.isFinite(centered) ? centered : values.reduce((sum, value) => sum + value / values.length, 0);
}
const sampleVariance = (values: readonly number[], center = mean(values)) =>
  values.reduce((sum, value) => sum + (value - center) ** 2 / (values.length - 1), 0);

function scoreRange(values: readonly number[]): [number, number] {
  return values.reduce<[number, number]>(([low, high], value) => [Math.min(low, value), Math.max(high, value)], [Infinity, -Infinity]);
}

function validateHospitalDesign({ covariates, hospitals }: PropensityInput) {
  if (!covariates.length || covariates.some(({ timing }) => timing !== 'pre-exposure')) {
    throw new PropensityError('BASELINE_REQUIRED', 'Informe covariáveis medidas no hospital antes da exposição.');
  }
  const names = covariates.map(({ name }) => name);
  if (new Set(names).size !== names.length || covariates.some(({ name, kind }) =>
    typeof name !== 'string' || !name.trim() || name === '(Intercept)' || kind !== 'numeric' && kind !== 'binary')) {
    throw new PropensityError('INVALID_HOSPITAL_DESIGN', 'Identifique cada covariável basal por um nome único e um tipo válido.');
  }
  const seen = new Set<string>();
  for (const hospital of hospitals) {
    const { id, treated, baseline } = hospital;
    if (typeof id !== 'string' || !id.trim() || id.trim() !== id || seen.has(id) || treated !== 0 && treated !== 1) {
      throw new PropensityError(
        'INVALID_HOSPITAL_DESIGN', 'Use uma observação por código hospitalar único e exposição binária (0 ou 1).',
      );
    }
    seen.add(id);
    for (const { name, kind } of covariates) {
      const value = baseline?.[name];
      if (!baseline || !Object.hasOwn(baseline, name) || !Number.isFinite(value) || kind === 'binary' && value !== 0 && value !== 1) {
        throw new PropensityError('BASELINE_REQUIRED', `Valor basal inválido para “${name}” no hospital “${id}”.`);
      }
    }
  }
  const treated = hospitals.filter(({ treated }) => treated === 1).length;
  if (treated < 2 || hospitals.length - treated < 2) {
    throw new PropensityError(
      'POSITIVITY_FAILURE', 'São necessários pelo menos dois hospitais expostos e dois controles para estimar o desvio-padrão dos logits por grupo.',
    );
  }
}

function fitAssignment(hospitals: PropensityHospital[], covariates: readonly PropensityCovariate[]) {
  // Affine scaling preserves the fitted logits and avoids singular fits
  // caused only by the units in which covariates were measured.
  const centered = covariates.map(({ name }) => {
    const values = hospitals.map(({ baseline }) => baseline[name]);
    const center = mean(values);
    const sd = Math.sqrt(sampleVariance(values, center));
    if (!Number.isFinite(sd) || sd <= 0) {
      throw new PropensityError('INVALID_HOSPITAL_DESIGN', `A covariável basal “${name}” precisa de variação finita.`);
    }
    return { center, sd };
  });
  const terms = ['(Intercept)', ...covariates.map(({ name }) => name)];
  const input: GlmInput = {
    model: 'logistic', variance: 'model', y: hospitals.map(({ treated }) => treated), terms,
    matrix: hospitals.map(({ baseline }) => [1, ...covariates.map(({ name }, j) =>
      (baseline[name] - centered[j].center) / centered[j].sd,
    )]),
  };
  let beta: number[];
  try {
    validateGlmInput(input);
    ({ beta } = fitMean(input));
  } catch (error) {
    if (error instanceof Error) {
      if (/separação/iu.test(error.message)) {
        throw new PropensityError('POSITIVITY_FAILURE', 'O escore de exposição está no limite ou não tem ajuste logístico estável. Verifique separação entre os hospitais.');
      }
      throw new PropensityError('INVALID_HOSPITAL_DESIGN', error.message);
    }
    throw error;
  }
  const coefficients = terms.map((term, j) => ({ term, beta: j ? beta[j] / centered[j - 1].sd : beta[0] }));
  for (const [j, { center }] of centered.entries()) coefficients[0].beta -= coefficients[j + 1].beta * center;
  if (coefficients.some(({ beta }) => !Number.isFinite(beta))) {
    throw new PropensityError('INVALID_HOSPITAL_DESIGN', 'A escala das covariáveis impediu a estimação dos coeficientes do escore.');
  }
  const logits = input.matrix.map((row) => row.reduce((sum, value, j) => sum + value * beta[j], 0));
  return { coefficients, logits };
}

function calculateBalance(
  covariates: readonly PropensityCovariate[], treated: PropensityHospital[], controls: PropensityHospital[],
  matched: Set<string>,
) {
  return covariates.map(({ name, kind }) => {
    const groups = [treated, controls];
    const summaries = groups.map((group) => {
      const values = group.map(({ baseline }) => baseline[name]);
      const average = mean(values);
      const variance = kind === 'binary' ? average * (1 - average) : sampleVariance(values, average);
      const matchedMean = mean(group.filter(({ id }) => matched.has(id)).map(({ baseline }) => baseline[name]));
      return { average, variance, matchedMean };
    });
    const [a, b] = summaries;
    const standardizer = Math.sqrt(a.variance / 2 + b.variance / 2);
    return {
      name, standardizer,
      before: standardizer > 0 ? (a.average - b.average) / standardizer : null,
      after: standardizer > 0 ? (a.matchedMean - b.matchedMean) / standardizer : null,
    };
  });
}

/**
 * Score fitting uses one row per hospital, without outcomes. Common support is the
 * intersection of the two observed logit ranges. The caliper is 0.2 times the
 * square root of the mean of the two pre-match sample logit variances.
 * Greedy matches are processed from largest treated logit to smallest, breaking
 * treated-score or control-distance ties by hospital ID.
 */
export function fitPropensity(input: PropensityInput): PropensityDesign {
  validateHospitalDesign(input);
  const hospitals = [...input.hospitals].sort((a, b) => idOrder(a.id, b.id));
  const { coefficients, logits } = fitAssignment(hospitals, input.covariates);
  const scored = hospitals.map(({ id, treated }, i) => ({ id, treated, logit: logits[i], score: logistic(logits[i]) }));
  const treated = scored.filter(({ treated }) => treated === 1).sort((a, b) => b.logit - a.logit || idOrder(a.id, b.id));
  const controls = scored.filter(({ treated }) => treated === 0);
  const treatedLogits = treated.map(({ logit }) => logit);
  const controlLogits = controls.map(({ logit }) => logit);
  const treatedRange = scoreRange(treatedLogits);
  const controlRange = scoreRange(controlLogits);
  const lower = Math.max(treatedRange[0], controlRange[0]);
  const upper = Math.min(treatedRange[1], controlRange[1]);
  if (lower > upper) throw new PropensityError('POSITIVITY_FAILURE', 'Os logits estimados dos dois grupos não têm suporte comum.');

  const pooledLogitSd = Math.sqrt(sampleVariance(treatedLogits) / 2 + sampleVariance(controlLogits) / 2);
  const caliper = 0.2 * pooledLogitSd;
  const inSupport = (logit: number) => lower <= logit && logit <= upper;
  const available = new Set(controls.filter(({ logit }) => inSupport(logit)));
  const matched = new Set<string>();
  const pairs: PropensityPair[] = [];
  for (const exposed of treated.filter(({ logit }) => inSupport(logit))) {
    let nearest: typeof exposed | undefined;
    let distance = Infinity;
    for (const candidate of available) {
      const candidateDistance = Math.abs(exposed.logit - candidate.logit);
      if (candidateDistance <= caliper && candidateDistance < distance) {
        nearest = candidate;
        distance = candidateDistance;
      }
    }
    if (!nearest) continue;
    available.delete(nearest);
    matched.add(exposed.id);
    matched.add(nearest.id);
    pairs.push({ treatedId: exposed.id, controlId: nearest.id, distance });
  }
  if (!pairs.length) {
    throw new PropensityError('POSITIVITY_FAILURE', 'Nenhum par hospitalar no suporte comum atende ao caliper de 0,2 DP dos logits.');
  }

  const weighted: PropensityDesign['hospitals'] = scored.map((row) => ({
    ...row, inCommonSupport: inSupport(row.logit), weight: matched.has(row.id) ? 1 : 0,
  }));
  const balance = calculateBalance(input.covariates, hospitals.filter(({ treated }) => treated === 1),
    hospitals.filter(({ treated }) => treated === 0), matched);
  const diagnostics = {
    treated: treated.length, controls: controls.length, matchedPairs: pairs.length,
    outsideSupport: weighted.filter(({ inCommonSupport }) => !inCommonSupport).map(({ id }) => id),
    unmatchedInSupport: weighted.filter(({ inCommonSupport, weight }) => inCommonSupport && !weight).map(({ id }) => id),
  };
  const warnings: string[] = [];
  if (pairs.length < treated.length) {
    warnings.push(`O efeito médio refere-se aos ${pairs.length} hospitais expostos pareados de ${treated.length} elegíveis.`);
  }
  return {
    unit: 'hospital', estimand: 'att-matched-treated-hospitals', assignmentCoefficients: coefficients, pairs, hospitals: weighted, balance,
    support: { treated: treatedRange, control: controlRange, common: [lower, upper] }, caliper, pooledLogitSd, diagnostics, warnings,
  };
}

/** Each matched hospital has weight one. Inference uses the within-pair differences and nPairs - 1 df. */
export function estimateMatchedATT(design: PropensityDesign, outcomes: readonly HospitalOutcome[]): MatchedAttResult {
  const values = new Map<string, number | null>();
  for (const { id, value } of outcomes) {
    if (typeof id !== 'string' || !id.trim() || values.has(id)) {
      throw new PropensityError('INVALID_HOSPITAL_DESIGN', 'Informe um único desfecho agregado por código hospitalar.');
    }
    values.set(id, value);
  }
  const seen = new Set<string>();
  const pairs = design.pairs.map((pair) => {
    const { treatedId, controlId } = pair;
    if (treatedId === controlId || seen.has(treatedId) || seen.has(controlId)) {
      throw new PropensityError('INVALID_HOSPITAL_DESIGN', 'Os pares precisam ser formados por hospitais distintos sem reposição.');
    }
    seen.add(treatedId);
    seen.add(controlId);
    const treatedOutcome = values.get(treatedId);
    const controlOutcome = values.get(controlId);
    if (typeof treatedOutcome !== 'number' || !Number.isFinite(treatedOutcome)
      || typeof controlOutcome !== 'number' || !Number.isFinite(controlOutcome)) {
      throw new PropensityError('INVALID_HOSPITAL_DESIGN', 'Informe um desfecho hospitalar finito para cada hospital pareado.');
    }
    const difference = treatedOutcome - controlOutcome;
    if (!Number.isFinite(difference)) throw new Error('A diferença do par excede a precisão disponível. Reescale os desfechos.');
    return { ...pair, treatedOutcome, controlOutcome, difference };
  });
  if (!pairs.length) throw new PropensityError('POSITIVITY_FAILURE', 'A estimação do ATT requer pelo menos um par hospitalar.');

  const differences = pairs.map(({ difference }) => difference);
  const estimate = mean(differences);
  const df = pairs.length - 1;
  const se = df ? Math.sqrt(sampleVariance(differences, estimate) / pairs.length) : null;
  if (se !== null && !Number.isFinite(se)) throw new Error('A variância excede a precisão disponível. Reescale os desfechos.');
  const margin = se ? jStat.studentt.inv(0.975, df) * se : null;
  const warnings = [...design.warnings];
  if (!df) warnings.push('Um único par permite estimar a diferença, com inferência indisponível.');
  else if (!se) warnings.push('As diferenças entre pares são constantes. O teste t pareado está indefinido.');
  return {
    unit: 'hospital', estimand: design.estimand, estimate, se, df, pairs, warnings,
    treatedMean: mean(pairs.map(({ treatedOutcome }) => treatedOutcome)),
    controlMean: mean(pairs.map(({ controlOutcome }) => controlOutcome)),
    ci95: margin === null ? null : [estimate - margin, estimate + margin],
    p: se ? 2 * jStat.studentt.cdf(-Math.abs(estimate / se), df) : null,
  };
}
