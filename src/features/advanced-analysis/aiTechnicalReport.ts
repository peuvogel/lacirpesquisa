/**
 * English technical report for AI-assisted statistical review ("Copiar para IA").
 *
 * The on-screen report is in Portuguese for students; this export is written in English so that any
 * reviewer model receives an unambiguous methods-and-results dossier: data provenance, exact attrition,
 * full model specification, the rationale for each modelling choice, what every procedure computes,
 * all estimates and diagnostics, the figures produced, a reviewer checklist and the raw audit JSON.
 */
import type { AnalysisRecipe, AnalysisRun, Predictor } from './recipe';
import type { GlmResult, LinearResult } from './models';
import type { SummaryResult } from './summary';
import type { SurvivalResult } from './survival';
import { collectionProvenanceLines } from '@/features/variables/collectionReport';
import type { RowFilter } from './rowFilter';

const MAX_TABLE_ROWS = 400;

function num(value: number | null | undefined, digits = 6): string {
  if (value === null || value === undefined || !Number.isFinite(value)) return 'NA';
  if (value !== 0 && Math.abs(value) < 1e-4) return value.toExponential(3);
  if (Number.isInteger(value)) return String(value);
  return String(Number(value.toPrecision(digits)));
}
function pValue(value: number | null | undefined): string {
  if (value === null || value === undefined || !Number.isFinite(value)) return 'NA';
  return value < 1e-4 ? `< 0.0001 (${value.toExponential(2)})` : value.toFixed(4);
}
const pct = (part: number, whole: number) => whole ? `${(100 * part / whole).toFixed(2)}%` : 'NA';

function describeFilter(filter: RowFilter): string {
  if ('equals' in filter) return `${filter.column} == "${filter.equals}"`;
  if ('oneOf' in filter) return `${filter.column} in [${filter.oneOf.map((value) => `"${value}"`).join(', ')}]`;
  if ('greaterThan' in filter) return `${filter.column} > ${filter.greaterThan}`;
  if ('atLeast' in filter) return `${filter.column} >= ${filter.atLeast}`;
  return `${filter.column} <= ${filter.atMost}`;
}

function isBinaryModel(model: AnalysisRecipe['model']) {
  return model === 'logistic' || model === 'logistic-gee' || model === 'logistic-mixed';
}

interface ModelNarrative { name: string; family: string; estimator: string; effect: string; why: string[]; computes: string[]; assumptions: string[] }

/** Describes the model actually fitted and why it is the appropriate tool for this outcome and design. */
export function describeModel(recipe: AnalysisRecipe): ModelNarrative {
  const offset = recipe.offset ? ` An offset log(${recipe.offset}) makes the model compare rates per unit of ${recipe.offset}, so exp(β) is a rate ratio.` : '';
  if (recipe.model === 'summary' && recipe.summary) {
    const plan = recipe.summary;
    const s = (name: string, why: string[], computes: string[], assumptions: string[], effect = 'see tables'): ModelNarrative =>
      ({ name, family: 'descriptive / non-model-based procedure', estimator: name, effect, why, computes, assumptions });
    switch (plan.method) {
      case 'table1': return s('Table 1 (baseline characteristics by group)',
        ['Describes who is being compared before any model, as recommended by STROBE (item 14a).', `Columns are defined by ${plan.group ?? 'no grouping (overall only)'}; ${plan.variables?.length ?? 0} variables described.`],
        ['Numeric variables: mean (SD) and median [P25–P75]; Mann–Whitney U (2 groups, normal approximation with tie and continuity correction) or Kruskal–Wallis H (3+ groups).',
          'Categorical variables: n (% of non-missing in the column); Pearson chi-square, or two-sided Fisher exact test for 2×2 tables with any expected count < 5.',
          'Two groups: standardized mean difference (SMD) = (m1 − m2)/sqrt((s1² + s2²)/2) for numeric, (p1 − p2)/sqrt((p1(1−p1) + p2(1−p2))/2) per level for categorical.',
          'Missing values are counted per variable (available-case description).'],
        ['p-values describe imbalance, not effects; with large samples nearly every p is small, so judge imbalance by |SMD| ≥ 0.1.']);
      case 'describe': return s('Group summary and pooled rates',
        ['Descriptive summary of the outcome by group before inferential modelling.'],
        [plan.denominator ? `Rates = Σ events / Σ ${plan.denominator} × ${plan.multiplier ?? 1} per group (ratio of sums, never the mean of unit rates).` : 'N, sum, median, P25 and P75 per group.'],
        ['No adjustment for confounders.']);
      case 'prais': return s('Prais–Winsten trend regression by group',
        ['Annual series are serially autocorrelated; ordinary least squares would understate the standard errors. Prais–Winsten estimates the trend with an AR(1) error structure.'],
        [`For each ${plan.group ?? 'series'}: regress ${plan.scale === 'original' ? 'the outcome' : 'log10(outcome)'} on time (${plan.x}); ρ is the AR(1) coefficient.`,
          plan.scale === 'original' ? 'Effect = absolute change per period with 95% CI.' : 'Annual percent change APC = (10^β − 1) × 100 with 95% CI; trend classified as increasing, decreasing or stationary by the chosen α.',
          plan.denominator ? `Outcome expressed as a rate: ${recipe.outcome} / ${plan.denominator} × ${plan.multiplier ?? 1}.` : ''].filter(Boolean),
        ['Requires consecutive annual periods and, on the log scale, strictly positive values; a single constant trend over the whole period (no joinpoints).']);
      case 'spearman': return s('Spearman rank correlation by group',
        ['Monotonic (not necessarily linear) association between two variables, robust to outliers and skewness.'],
        [`ρ between ${plan.x} and ${recipe.outcome}${plan.denominator ? ` (as a rate per ${plan.multiplier ?? 1})` : ''}, with approximate p-value, per ${plan.group ?? 'whole sample'}.`],
        ['Ecological if units are areas; no adjustment.']);
      case 'concentration': return s('Concentration: Gini, Herfindahl–Hirschman index and Lorenz curve',
        ['Quantifies how unequally a total (e.g., surgeons or surgeries) is distributed across units.'],
        ['Lorenz curve of cumulative share of the total against cumulative share of units ordered ascending; Gini = 1 − 2 × area under the Lorenz curve; HHI = Σ (unit share)² on the 0–1 scale.'],
        ['Uses counts, not rates; one row per unit.']);
      case 'moran': return s("Moran's I (global) and local Moran (LISA)",
        ['Tests whether similar values cluster in space, which also violates the independence assumption of non-spatial models.'],
        [`Row-standardized contiguity weights from adjacency "${plan.adjacency?.grain ?? ''}" (${plan.adjacency?.version ?? ''}); global I with conditional permutation inference (${plan.permutations} permutations, seed ${plan.seed}); local I per unit with Benjamini–Hochberg adjusted p and quadrant (HH, LL, HL, LH); isolates and units without geometry reported.`],
        ['Run on rates, not raw counts; results depend on the neighbourhood definition.']);
      case 'propensity': return s('Propensity-score matching (hospital level)',
        ['Compares exposed and unexposed hospitals with similar pre-exposure characteristics.'],
        [`Logistic propensity model for ${plan.x} on baseline covariates (${plan.baseline?.map(({ name }) => name).join(', ')}); 1:1 nearest-neighbour matching on the logit with caliper; balance by standardized differences before/after; ATT = mean paired difference in ${recipe.outcome} with paired-t inference.`],
        ['Only measured confounding is addressed; one row per hospital; inference treats hospitals, not admissions, as units.']);
      case 'loess': return s('LOESS curve with bootstrap residual for a target unit',
        ['Flexible expected-value curve without imposing a functional form; answers "is the target unit above or below what its exposure predicts?"'],
        [`Local linear regression (span ${plan.span}) of ${recipe.outcome} on ${plan.x}, using the observation closest to ${plan.anchorYear} per ${plan.group}; residual of "${plan.target}" standardized by RMSE; ${plan.replicates} bootstrap resamples of units (seed ${plan.seed}) for the 95% CI of the residual.`],
        ['Requires 10–300 independent units; the curve is descriptive.']);
      case 'fisher': return s('Two-sided Fisher exact test (2×2)', ['Exact inference for a binary outcome in two groups, valid with small expected counts.'],
        ['Hypergeometric probability of tables at least as extreme as observed, conditional on margins.'], ['Unadjusted; two groups only.']);
      case 'chi-square': return s('Pearson chi-square test of independence', ['Association between group and a binary outcome.'],
        ["Chi-square statistic, df, p; Cramér's V; count of cells with expected < 5 (approximation warning)."], ['Unadjusted; large-sample approximation.']);
      case 'kruskal': return s('Kruskal–Wallis with Dunn–Holm post hoc', ['Compares distributions of a skewed numeric outcome across 3+ groups without assuming normality.'],
        ['H statistic with tie correction, df, p; pairwise Dunn z with Holm-adjusted p.'], ['Tests stochastic dominance, not means; unadjusted.']);
      case 'mann-whitney': return s('Mann–Whitney U test', ['Compares a skewed numeric outcome between two independent groups.'],
        [`U, p (${plan.mannWhitney?.method ?? 'auto'} method; continuity correction ${plan.mannWhitney?.continuityCorrection === false ? 'off' : 'on'}), rank-biserial correlation and probability of superiority.`], ['Unadjusted; assumes independent observations.']);
    }
  }
  const series = recipe.series;
  const lag = recipe.distributedLag;
  const splines = recipe.predictors.filter((term) => term.spline);
  if (recipe.fixedEffects?.length) {
    return { name: 'Poisson pseudo-maximum likelihood (PPML) with absorbed fixed effects', family: 'Poisson quasi-likelihood, log link',
      estimator: 'IRLS with fixed effects absorbed by alternating projections', effect: recipe.offset ? 'rate ratio exp(β)' : 'ratio of means exp(β)',
      why: [`Panel data (repeated observations of the same ${recipe.fixedEffects[0]}${recipe.fixedEffects[1] ? ` over ${recipe.fixedEffects[1]}` : ''}): fixed effects remove all time-invariant differences between units${recipe.fixedEffects[1] ? ' and shocks common to each period' : ''}, so the association is identified from within-unit variation.`,
        'PPML is consistent for the conditional mean even when the variance is not Poisson (overdispersion), which makes it preferable to a fixed-effects negative binomial.' + offset],
      computes: ['Units/periods with no events or a single observation are dropped iteratively (reported as excluded).', 'Standard errors as specified in the variance section.'],
      assumptions: ['Correct conditional mean (log-linear); exposure varies within units; strict exogeneity of time-varying covariates; associational, not causal, unless a design (e.g., DiD) justifies it.'] };
  }
  const fam = recipe.model === 'negative-binomial' ? 'Negative binomial (NB2), log link' : recipe.model === 'poisson' ? 'Poisson, log link' : '';
  if (series) {
    return { name: 'Interrupted time series (segmented regression)', family: fam, estimator: 'Maximum likelihood (IRLS)', effect: 'exp(β): ratio for level and slope terms',
      why: [`Monthly/annual counts before and after interventions at ${series.interventions.join(', ')}: segmented regression separates the pre-existing trend from a level change (step) and a slope change after each intervention.`,
        series.season ? `Seasonality modelled with ${series.season.harmonics} Fourier harmonic pair(s) over a ${series.season.period}-period cycle.` : 'No seasonal terms.',
        recipe.model === 'negative-binomial' ? 'Negative binomial chosen to accommodate overdispersion of counts.' : 'Poisson counts.', offset],
      computes: ['Durbin–Watson and residual autocorrelation function (ACF) reported to assess serial correlation.', recipe.variance === 'hac' ? `HAC (Newey–West, Bartlett kernel, max lag ${recipe.hacLag}) standard errors for autocorrelation.` : ''].filter(Boolean),
      assumptions: ['No co-occurring events at the intervention dates; stable coding over time; linear trends within segments.'] };
  }
  if (lag) {
    return { name: 'Distributed lag non-linear model (DLNM)', family: fam, estimator: 'Maximum likelihood (IRLS) on a cross-basis', effect: 'rate/count ratio for the contrast exposure vs reference',
      why: ['Exposure (e.g., PM2.5) may act with delay and non-linearly; the cross-basis models the exposure–response and lag–response surfaces jointly.'],
      computes: [`Cross-basis of natural cubic splines over exposure (knots: ${lag.exposureKnots}) and lags 0–${lag.columns.length - 1} (lag knots ${lag.lagKnots.join(', ')}); contrast ${lag.contrast} vs reference ${lag.reference}; lag-specific and cumulative ratios with pointwise 95% CI.`],
      assumptions: ['Lag columns must be consecutive days starting at lag 0; time-varying confounders (temperature, season) need adjustment.'] };
  }
  switch (recipe.model) {
    case 'logistic': return { name: 'Binary logistic regression', family: 'Binomial, logit link', estimator: 'Maximum likelihood (IRLS)', effect: 'odds ratio exp(β)',
      why: [`${recipe.outcome} is a binary event observed once per row, so a binomial GLM with logit link is the standard model; it adjusts the exposure for several covariates simultaneously.`,
        splines.length ? `Restricted cubic splines relax linearity in the logit for ${splines.map(({ column }) => column).join(', ')}.` : ''].filter(Boolean),
      computes: ['Coefficients are log-odds; exp(β) compares the odds for one unit (on the stated scale) or for a category vs its reference, holding other covariates fixed.', 'Separation and collinearity are checked before reporting.'],
      assumptions: ['Independent observations unless cluster-robust SEs are used; linearity in the logit for continuous terms; no separation; adequate events per parameter.'] };
    case 'binomial': case 'quasi-binomial': return { name: recipe.model === 'binomial' ? 'Grouped binomial regression' : 'Quasi-binomial regression',
      family: 'Binomial, logit link', estimator: recipe.model === 'binomial' ? 'Maximum likelihood (IRLS)' : 'Quasi-likelihood; variance scaled by Pearson dispersion, t-based inference', effect: 'odds ratio exp(β)',
      why: [`Each row carries ${recipe.outcome} events out of ${recipe.trials} trials (aggregated proportions).`, recipe.model === 'quasi-binomial' ? 'Quasi-binomial chosen because proportions across units vary more than the binomial allows (overdispersion).' : ''].filter(Boolean),
      computes: ['exp(β) compares the odds of the event per unit/category.'], assumptions: ['Trials are positive integers; events ≤ trials; ecological when rows are areas.'] };
    case 'logistic-gee': return { name: 'Logistic GEE (generalized estimating equations)', family: 'Binomial, logit link', estimator: `GEE with ${recipe.geeCorrelation ?? 'exchangeable'} working correlation; robust sandwich variance`,
      effect: 'population-averaged (marginal) odds ratio',
      why: [`Rows are clustered within ${recipe.cluster} (e.g., admissions in the same hospital) and are not independent. GEE estimates the average association in the population with sandwich SEs that remain valid even if the working correlation is misspecified, provided there are many clusters.`],
      computes: ['Working correlation α estimated; number of within-cluster pairs reported; no small-sample correction.'],
      assumptions: ['Many clusters (≳ 40); missing data completely at random within clusters; marginal ORs are closer to 1 than conditional ORs.'] };
    case 'logistic-mixed': return { name: 'Multilevel (random-intercept) logistic regression', family: 'Binomial, logit link, normal random intercept', estimator: 'Maximum likelihood with adaptive Gauss–Hermite quadrature',
      effect: 'conditional (cluster-specific) odds ratio',
      why: [`Rows are nested in ${recipe.cluster}, which have different baseline risks. A random intercept per ${recipe.cluster} accounts for this and yields odds ratios conditional on the cluster; used here as the in-browser alternative to fixed-effects/conditional logistic regression.`],
      computes: ['Random-intercept SD and latent-scale ICC = σ²/(σ² + π²/3); log-likelihood; boundary flag if σ ≈ 0.'],
      assumptions: ['Random intercepts are normal and independent of covariates (otherwise prefer fixed effects); enough clusters.'] };
    case 'poisson': return { name: 'Poisson regression', family: 'Poisson, log link', estimator: 'Maximum likelihood (IRLS)', effect: recipe.offset ? 'rate ratio exp(β)' : 'ratio of expected counts exp(β)',
      why: [`${recipe.outcome} is a count.${offset}`, splines.length ? `Restricted cubic splines model a curved association for ${splines.map(({ column }) => column).join(', ')}.` : ''].filter(Boolean),
      computes: ['Pearson dispersion and observed vs expected zeros reported to check the Poisson variance.'], assumptions: ['Variance equals the mean; independent counts unless robust SEs; log-linear mean.'] };
    case 'negative-binomial': return { name: 'Negative binomial regression (NB2)', family: 'Negative binomial, log link', estimator: 'Maximum likelihood; dispersion θ estimated jointly',
      effect: recipe.offset ? 'rate ratio exp(β)' : 'ratio of expected counts exp(β)',
      why: [`${recipe.outcome} is an overdispersed count (variance > mean, common in administrative data with many zeros and heavy tails); NB2 models Var = μ + μ²/θ.${offset}`, splines.length ? `Restricted cubic splines for ${splines.map(({ column }) => column).join(', ')}.` : ''].filter(Boolean),
      computes: ['θ, observed vs expected zeros (to judge whether zero inflation is needed).'], assumptions: ['Log-linear mean; correct dispersion model.'] };
    case 'linear': return { name: recipe.outcomeLog ? 'Linear regression of log(outcome)' : 'Linear regression (OLS)', family: 'Gaussian, identity link', estimator: 'Ordinary least squares',
      effect: recipe.outcomeLog ? 'exp(β): ratio of geometric means' : 'adjusted mean difference β',
      why: [`${recipe.outcome} is continuous${recipe.outcomeLog ? ' and right-skewed/multiplicative, so it is modelled on the log scale' : ''}.`],
      computes: ['R², residual SD and residual degrees of freedom reported.'], assumptions: ['Linearity, homoscedasticity (or robust SEs), independence (or clustered SEs).'] };
    case 'cox': return { name: 'Kaplan–Meier, log-rank test and Cox proportional hazards', family: 'Semi-parametric proportional hazards', estimator: 'Partial likelihood with Efron ties',
      effect: 'hazard ratio exp(β)',
      why: [`Time-to-event outcome: ${recipe.survival?.time} from "${recipe.survival?.origin}" (unit: ${recipe.survival?.unit}) with event indicator ${recipe.outcome} (1 = event, 0 = censored); censoring requires survival methods instead of comparing mean times.`],
      computes: ['Kaplan–Meier curves with number at risk; log-rank test across groups; Cox hazard ratios; proportional-hazards test per term (identity transform).'],
      assumptions: ['Non-informative censoring; proportional hazards; competing risks not modelled.'] };
    default: return { name: recipe.model, family: '', estimator: '', effect: '', why: [], computes: [], assumptions: [] };
  }
}

export function describeVariance(recipe: AnalysisRecipe, result: AnalysisRun['result']): string {
  const clusters = 'clusters' in result && typeof result.clusters === 'number' ? result.clusters
    : 'linear' in result && typeof result.linear.clusters === 'number' ? result.linear.clusters : undefined;
  if (recipe.model === 'summary') return 'Inference as defined by each descriptive procedure (see "What each procedure computes").';
  if (recipe.model === 'logistic-gee') return `Robust sandwich variance clustered by ${recipe.cluster}${clusters ? ` (G = ${clusters} clusters)` : ''}, no small-sample correction. Chosen because observations within the same ${recipe.cluster} are correlated.`;
  if (recipe.model === 'logistic-mixed') return `Model-based variance from the observed information of the marginal likelihood (random intercept by ${recipe.cluster}).`;
  if (recipe.variance === 'cluster') return `Cluster-robust (CR0/HC0 by ${recipe.cluster}${clusters ? `, G = ${clusters}` : ''}) with finite-cluster correction G/(G−1). Chosen because rows sharing ${recipe.cluster} (e.g., same hospital or municipality) are not independent; model-based SEs would be too small.`;
  if (recipe.variance === 'hc0') return 'Heteroscedasticity-consistent (White HC0) variance. Chosen to protect inference against non-constant variance.';
  if (recipe.variance === 'hac') return `HAC (Newey–West) variance, Bartlett kernel, maximum lag ${recipe.hacLag}, no prewhitening. Chosen because residuals of a single time series are serially autocorrelated.`;
  return recipe.model === 'quasi-binomial' ? 'Model-based variance multiplied by the Pearson dispersion; t reference distribution.' : 'Model-based variance (inverse Fisher information). Assumes independent observations.';
}

function predictorLine(term: Predictor, references: Record<string, string>): string {
  const parts = [`  - ${term.column}: ${term.role === 'exposure' ? 'MAIN EXPOSURE' : 'adjustment'}; ${term.kind}`];
  if (term.kind === 'categorical') parts.push(`reference level = "${references[term.column] ?? term.reference ?? 'first level'}"`);
  if (term.prefix) parts.push(`codes truncated to the first ${term.prefix} characters`);
  if (term.transform === 'log') parts.push('log-transformed');
  if (term.scale) parts.push(`divided by ${term.scale} (effect per ${term.scale} units)`);
  if (term.cutpoints?.length) parts.push(`categorized at cut-points ${term.cutpoints.join(', ')}`);
  if (term.spline) parts.push(`restricted cubic spline, knots [${term.spline.knots.join(', ')}], reference value ${term.spline.reference}`);
  return parts.join('; ');
}

function table(title: string, columns: string[], rows: Array<Array<string | number | null>>): string[] {
  const shown = rows.slice(0, MAX_TABLE_ROWS);
  const cell = (value: string | number | null, column: string) => typeof value === 'number'
    ? (/^p\b|p ajustado|p por|p exato|^p$/i.test(column) ? pValue(value) : num(value)) : value ?? 'NA';
  return [`#### ${title}`, `| ${columns.join(' | ')} |`, `| ${columns.map(() => '---').join(' | ')} |`,
    ...shown.map((row) => `| ${row.map((value, i) => cell(value, columns[i] ?? '')).join(' | ')} |`),
    ...(rows.length > shown.length ? [`(${rows.length - shown.length} further rows omitted here; all rows are in the audit JSON below.)`] : []), ''];
}


function usedColumns(recipe: AnalysisRecipe): string[] {
  const names = new Set<string>();
  const add = (name?: string) => { if (name) names.add(name); };
  add(recipe.outcome);
  recipe.predictors.forEach(({ column }) => add(column));
  [recipe.offset, recipe.trials, recipe.cluster, recipe.series?.column, recipe.series?.group, recipe.survival?.time, recipe.survival?.group,
    recipe.summary?.group, recipe.summary?.x, recipe.summary?.denominator, recipe.summary?.time].forEach(add);
  recipe.fixedEffects?.forEach(add);
  recipe.distributedLag?.columns.forEach(add);
  recipe.summary?.variables?.forEach(({ name }) => add(name));
  recipe.summary?.baseline?.forEach(({ name }) => add(name));
  return [...names];
}

/** Distribution of every variable used, computed on the rows retained for figures (analysed sample). */
function variableDictionary(run: AnalysisRun): string[] {
  const data = run.figureData;
  if (!data?.rows.length) return [];
  const lines = [`## Variables used — distribution in the analysed sample (${data.rows.length} rows; ${data.scope ?? 'rows after filters'})`];
  for (const name of usedColumns(run.recipe)) {
    const index = data.headers.indexOf(name);
    if (index < 0) continue;
    const raw = data.rows.map((row) => (row[index] ?? '').trim());
    const filled = raw.filter((value) => value !== '' && value.toUpperCase() !== 'NA');
    const numbers = filled.map((value) => Number(value.replace(',', '.'))).filter(Number.isFinite);
    const distinct = new Set(filled);
    if (numbers.length === filled.length && numbers.length && distinct.size > 2) {
      const sorted = [...numbers].sort((a, b) => a - b);
      const q = (p: number) => { const i = (sorted.length - 1) * p; const lo = Math.floor(i); return sorted[lo]! + (sorted[Math.ceil(i)]! - sorted[lo]!) * (i - lo); };
      const mean = numbers.reduce((a, b) => a + b, 0) / numbers.length;
      const sd = Math.sqrt(numbers.reduce((a, b) => a + (b - mean) ** 2, 0) / Math.max(1, numbers.length - 1));
      lines.push(`- ${name} (numeric): n ${numbers.length}, missing ${raw.length - filled.length}, mean ${num(mean, 4)}, SD ${num(sd, 4)}, min ${num(sorted[0])}, P25 ${num(q(0.25))}, median ${num(q(0.5))}, P75 ${num(q(0.75))}, max ${num(sorted.at(-1))}, zeros ${numbers.filter((value) => value === 0).length}`);
    } else {
      const counts = new Map<string, number>();
      filled.forEach((value) => counts.set(value, (counts.get(value) ?? 0) + 1));
      const top = [...counts].sort((a, b) => b[1] - a[1]);
      lines.push(`- ${name} (categorical, ${counts.size} levels): ${top.slice(0, 15).map(([level, count]) => `${level} = ${count} (${pct(count, filled.length)})`).join('; ')}${top.length > 15 ? `; … ${top.length - 15} more levels` : ''}; missing ${raw.length - filled.length}`);
    }
  }
  return [...lines, ''];
}

export interface AiReportOptions { interpretation?: readonly string[]; onScreenSummary?: string; studyContext?: unknown; alpha?: number }

export function buildAiTechnicalReport(run: AnalysisRun, options: AiReportOptions = {}): string {
  const { recipe, cohort, result } = run;
  const alpha = options.alpha ?? recipe.alpha ?? 0.05;
  const model = describeModel(recipe);
  const regression = 'deviance' in result ? result as GlmResult : undefined;
  const linear = 'linear' in result ? (result as LinearResult).linear : undefined;
  const summary = 'tabulation' in result ? (result as SummaryResult).tabulation : undefined;
  const survival = 'survival' in result ? (result as SurvivalResult).survival : undefined;
  const ratioScale = !(linear && !recipe.outcomeLog) && recipe.model !== 'summary';
  const out: string[] = [];
  const push = (...lines: string[]) => out.push(...lines);

  push('# STATISTICAL ANALYSIS DOSSIER FOR AI REVIEW (Bioestatística LACIR)',
    'You are reviewing an analysis run entirely in the browser by Bioestatística LACIR. Please check: (1) whether the model matches the outcome type and study design; (2) the effective sample and attrition; (3) the adjustment set, reference levels, scales and functional forms; (4) the variance estimator; (5) diagnostics and warnings; (6) whether the interpretation avoids causal language unsupported by the design. Confidence intervals are 95%; the decision threshold is α stated below. Do not infer causality from p-values alone.',
    '');

  push('## 1. Research question and context',
    `- Question (as typed by the user, Portuguese): ${recipe.question || 'not provided'}`,
    `- Study identifier: ${recipe.studyId ?? 'not provided'}`,
    `- Significance level α = ${alpha}; CI level = 95%`,
    `- Engine: ${run.engine}; executed at ${run.executedAt}`,
    ...(options.studyContext ? [`- Study context (CID-10 conditions, as selected): ${JSON.stringify(options.studyContext)}`] : []), '');

  push('## 2. Data provenance');
  push(`- Main file: ${run.dataName}${recipe.sheet ? ` (sheet "${recipe.sheet}")` : ''}; SHA-256 fingerprint ${recipe.fingerprint || 'not linked'}`);
  for (let audit = run.join; audit; audit = audit.previous) {
    push(`- Join: ${audit.left.name} (${audit.leftRows} rows) ⟵ ${audit.right.name} (${audit.rightRows} rows) on ${audit.plan.keys.map((key) => `${key.left}=${key.right} [${key.format}]`).join(' AND ')}; columns brought: ${audit.plan.columns.join(', ')}; matched ${audit.matched}, unmatched ${audit.unmatched}.`);
  }
  if (run.environment) {
    const env = run.environment;
    push(`- Daily environmental linkage: events "${env.events.name}", exposure "${env.exposure.name}", coverage "${env.coverage.name}"; ${env.strata} case-crossover strata; events read ${env.eventsRead}, retained ${env.eventsRetained}; discarded for SIH coverage ${env.discardedForSihCoverage}, for missing PM2.5 ${env.discardedForPm25}; exposure days required ${env.exposureDaysRequired}, missing ${env.exposureDaysMissing}; max lag ${env.plan.maxLag}.`);
  }
  if (run.collection) push(...collectionProvenanceLines(run.collection));
  push(`- Missing-data policy: ${run.missingPolicy} (rows with a missing value in any variable required by the analysis are excluded).`, '');

  push('## 3. Cohort and attrition (exact counts)',
    `- Rows read: ${cohort.imported + cohort.empty} (empty rows: ${cohort.empty})`,
    `- Excluded by inclusion filters: ${cohort.filtered}`);
  const attrition = cohort.attrition;
  const filterTotal = attrition?.filters.reduce((sum, value) => sum + value, 0) ?? 0;
  if (cohort.filtered - filterTotal > 0) push(`  - excluded while reading the file (pre-filter): ${cohort.filtered - filterTotal}`);
  recipe.filters.forEach((filter, index) => push(`  - filter ${index + 1}: keep ${describeFilter(filter)} → excluded ${attrition?.filters[index] ?? 'not recorded'} (rows failing an earlier filter are counted there)`));
  push(`- Excluded for missing values: ${cohort.missing}`);
  attrition?.missing.forEach(({ column, excluded }) => push(`  - first missing variable = ${column}: ${excluded}`));
  if (cohort.excludedFixedEffects) push(`- Dropped by fixed-effects absorption (no variation / singletons): ${cohort.excludedFixedEffects}`);
  if (cohort.excludedWithStrata) push(`- Dropped as incomplete strata: ${cohort.excludedWithStrata} (${cohort.incompleteStrata} strata)`);
  if (cohort.excludedSpatial) push(`- Units outside the spatial neighbourhood: ${cohort.excludedSpatial}`);
  if (cohort.excludedMatching) push(`- Hospitals without a match: ${cohort.excludedMatching}`);
  push(`- ANALYSED: ${cohort.analyzed}${cohort.events !== null ? `; events/outcome total = ${cohort.events}` : ''}`, '');

  push('## 4. Model specification',
    `- Procedure: ${model.name}`, `- Family / link: ${model.family || 'not applicable'}`, `- Estimator: ${model.estimator}`,
    `- Effect measure reported: ${model.effect}`, `- Formula: ${run.formula}`,
    `- Outcome: ${recipe.outcome}${recipe.eventValue ? ` (event category = "${recipe.eventValue}")` : ''}${recipe.outcomeLog ? ' (log scale)' : ''}`);
  if (recipe.offset) push(`- Offset: log(${recipe.offset})`);
  if (recipe.trials) push(`- Trials (denominator): ${recipe.trials}`);
  if (recipe.cluster) push(`- Cluster / grouping: ${recipe.cluster}`);
  if (recipe.fixedEffects?.length) push(`- Absorbed fixed effects: ${recipe.fixedEffects.join(' + ')}`);
  if (recipe.series) push(`- Time series: column ${recipe.series.column}, unit ${recipe.series.unit}${recipe.series.group ? `, separate series by ${recipe.series.group}` : ''}, interventions [${recipe.series.interventions.join(', ')}]${recipe.series.season ? `, seasonality ${recipe.series.season.harmonics} harmonic(s) / period ${recipe.series.season.period}` : ''}`);
  if (recipe.survival) push(`- Survival: time ${recipe.survival.time} (${recipe.survival.unit}) from "${recipe.survival.origin}"${recipe.survival.group ? `; KM/log-rank groups ${recipe.survival.group}` : ''}`);
  if (recipe.summary) push(`- Procedure settings: ${JSON.stringify({ ...recipe.summary, adjacency: recipe.summary.adjacency ? `${recipe.summary.adjacency.grain} · ${recipe.summary.adjacency.version} · ${Object.keys(recipe.summary.adjacency.neighbors).length} units` : undefined })}`);
  if (recipe.predictors.length) push('- Predictors:', ...recipe.predictors.map((term) => predictorLine(term, run.references)));
  if (recipe.interactions.length) push(`- Interactions: ${recipe.interactions.map(([a, b]) => `${a} × ${b}`).join('; ')}`);
  push(`- Variance: ${describeVariance(recipe, result)}`, '');

  push(...variableDictionary(run));
  push('## 5. Why this approach was chosen', ...model.why.map((line) => `- ${line}`), '',
    '## 6. What each procedure computes', ...model.computes.map((line) => `- ${line}`), '',
    '## 7. Assumptions to verify', ...model.assumptions.map((line) => `- ${line}`), '');

  push('## 8. Results');
  if (result.warnings.length) push('### Engine warnings', ...result.warnings.map((warning) => `- ${warning}`), '');
  if (result.coefficients.length) {
    push(...table(`Coefficients (${ratioScale ? `${model.effect}; β on the log scale` : 'β on the outcome scale'})`,
      ['term', 'β', 'SE', ratioScale ? 'exp(β)' : 'effect', '95% CI', 'p'],
      result.coefficients.map(({ term, beta, se, p, ci95 }) => [term, num(beta), num(se),
        num(ratioScale ? Math.exp(beta) : beta), `${num(ratioScale ? Math.exp(ci95[0]) : ci95[0])} to ${num(ratioScale ? Math.exp(ci95[1]) : ci95[1])}`, p])));
    if (isBinaryModel(recipe.model) && cohort.events !== null) {
      const parameters = result.coefficients.filter(({ term }) => term !== '(Intercept)').length;
      push(`- Events per parameter (EPV): ${cohort.events} events / ${parameters} parameters = ${num(cohort.events / Math.max(1, parameters), 3)}; non-events ${cohort.analyzed - cohort.events}.`, '');
    }
  }
  if (regression) {
    push('### Fit statistics',
      `- Deviance ${num(regression.deviance)}; Pearson dispersion ${num(regression.dispersion)}; residual df ${regression.dfResid}`,
      `- Observed zeros ${regression.observedZeros}; expected zeros ${num(regression.expectedZeros)}${regression.theta !== undefined ? `; NB θ = ${num(regression.theta)}` : ''}${regression.clusters ? `; clusters ${regression.clusters}` : ''}${regression.highLeverage ? `; high-leverage observations ${regression.highLeverage}` : ''}`);
    if (regression.gee) push(`- GEE: ${regression.gee.correlation} working correlation, α = ${num(regression.gee.alpha)}, within-cluster pairs ${regression.gee.pairs}, singleton clusters ${regression.gee.singletonGroups}`);
    if (regression.mixed) push(`- Random intercept SD ${num(regression.mixed.stdDev)}; ICC ${num(regression.mixed.icc)}; log-likelihood ${num(regression.mixed.logLikelihood)}; quadrature points ${regression.mixed.quadraturePoints}; boundary ${regression.mixed.boundary}; singleton clusters ${regression.mixed.singletonGroups}`);
    if (regression.fixedEffects) push(`- Fixed effects: ${regression.fixedEffects.columns.map((column, i) => `${column} (${regression.fixedEffects!.levels[i]} levels)`).join(', ')}; ${regression.fixedEffects.excluded} rows and ${regression.fixedEffects.excludedEvents} events removed by absorption`);
    push('');
  }
  if (linear) push('### Fit statistics', `- R² ${num(linear.rSquared)}; residual SD ${num(linear.residualSd)}; residual df ${linear.dfResid}${linear.clusters ? `; clusters ${linear.clusters}` : ''}`, '');
  if (run.series) {
    const s = run.series;
    push('### Time-series diagnostics', `- Unit ${s.unit}; origin ${s.origin}; interventions ${s.interventions.map(({ label }) => label).join(', ')}; series ${s.groups}; missing periods ${s.missingPeriods}; Durbin–Watson ${num(s.durbinWatson)}`,
      `- Residual ACF: ${s.acf.slice(0, 12).map(({ lag, correlation }) => `lag ${lag}: ${num(correlation, 3)}`).join('; ')}`, '');
  }
  if (survival) {
    push('### Survival', `- Censored observations: ${survival.censored}; ties: Efron`,
      ...survival.curves.map((curve) => `- KM group "${curve.label}": n = ${curve.total}; S(t) at last time = ${num(curve.points.at(-1)?.survival ?? null, 4)}`),
      ...(survival.logRank ? [`- Log-rank χ² = ${num(survival.logRank.chiSquare)}, df ${survival.logRank.df}, p ${pValue(survival.logRank.p)}`] : []),
      ...(survival.proportionalHazards ?? []).map((test) => `- PH test ${test.term}: χ² ${num(test.chiSquare)}, df ${test.df}, p ${pValue(test.p)}`), '');
  }
  for (const curve of run.splines ?? []) {
    const step = Math.max(1, Math.floor(curve.points.length / 12));
    push(...table(`Spline curve for ${curve.column} (reference ${curve.reference}; ratio vs reference)`, ['value', 'ratio', '95% CI'],
      curve.points.filter((_, i) => i % step === 0).map(({ x, logRatio, lower, upper }) => [num(x), num(Math.exp(logRatio)), `${num(Math.exp(lower))} to ${num(Math.exp(upper))}`])));
  }
  if (run.distributedLag) {
    const d = run.distributedLag;
    push(...table(`DLNM lag-specific ratio (exposure ${d.contrast} vs ${d.reference})`, ['lag', 'ratio', '95% CI'],
      d.byLag.map(({ x, logRatio, lower, upper }) => [num(x), num(Math.exp(logRatio)), `${num(Math.exp(lower))} to ${num(Math.exp(upper))}`])));
    push(...table('DLNM cumulative ratio over the lag window', ['exposure', 'ratio', '95% CI'],
      d.cumulative.map(({ x, logRatio, lower, upper }) => [num(x), num(Math.exp(logRatio)), `${num(Math.exp(lower))} to ${num(Math.exp(upper))}`])));
  }
  if (summary) {
    summary.tables.forEach((entry) => push(...table(`${entry.title} (column labels as shown on screen, Portuguese)`, entry.columns, entry.rows)));
    if (summary.notes) push(`Table notes (Portuguese, verbatim): ${summary.notes}`, '');
    if (summary.moran) push(`- Moran global I ${num(summary.moran.globalI)} (expected ${num(summary.moran.expectedI)}), permutation p ${pValue(summary.moran.pPermutation)}, z ${num(summary.moran.zScore)}, units ${summary.moran.unitCount}`, '');
  }

  if (run.figures?.length) {
    push('## 9. Figures produced (all exportable as PNG/SVG/CSV/JSON)',
      ...run.figures.map((figure) => `- [${figure.tipo_apexcharts}] ${figure.titulo} (n = ${figure.n}; x: ${figure.xLabel}; y: ${figure.yLabel})${figure.nota_metodologica ? ` — note: ${figure.nota_metodologica}` : ''}`), '');
  }

  push('## 10. Reviewer checklist (auto-generated for this design)');
  const checks: string[] = [];
  if (recipe.model !== 'summary' && cohort.missing / Math.max(1, cohort.imported) > 0.05) checks.push(`More than 5% of rows were excluded for missing data (${pct(cohort.missing, cohort.imported)}); consider whether data are missing at random and whether multiple imputation or a sensitivity analysis is needed.`);
  if (isBinaryModel(recipe.model) && cohort.events !== null && result.coefficients.length && cohort.events / Math.max(1, result.coefficients.length - 1) < 10) checks.push('Fewer than 10 events per parameter: consider Firth-penalized logistic regression or fewer covariates.');
  if (regression && recipe.model === 'poisson' && regression.dispersion > 1.5) checks.push(`Poisson dispersion ${num(regression.dispersion, 3)} > 1.5 suggests overdispersion; compare with negative binomial or use robust SEs.`);
  if (regression && regression.observedZeros > 1.2 * regression.expectedZeros && regression.observedZeros > 20) checks.push('Observed zeros clearly exceed expected zeros; consider zero-inflation or aggregation.');
  if (recipe.model === 'logistic-mixed') checks.push('Conditional ORs from the random-intercept model are not directly comparable with marginal ORs (GEE) or with fixed-effects (conditional logistic) estimates; state which estimand is reported.');
  if (recipe.variance === 'model' && recipe.cluster === undefined && recipe.model !== 'summary' && recipe.model !== 'cox') checks.push('Model-based SEs assume independent rows; if rows share hospitals, municipalities or periods, cluster-robust SEs may be required.');
  if (recipe.fixedEffects?.length) checks.push('Fixed-effects estimates use within-unit variation only; units without variation were dropped (see attrition).');
  if (recipe.series) checks.push('Check for co-interventions and coding changes at the intervention dates and residual autocorrelation (Durbin–Watson, ACF).');
  checks.push('Observational data: describe estimates as associations unless the design supports causal inference; consider residual confounding and, for area-level data, the ecological fallacy.');
  push(...checks.map((line) => `- ${line}`), '');

  if (options.onScreenSummary || options.interpretation?.length) {
    push('## 11. On-screen summary and interpretation shown to the student (Portuguese, verbatim)');
    if (options.onScreenSummary) push(options.onScreenSummary);
    if (options.interpretation?.length) push('', ...options.interpretation);
    push('');
  }

  push('## 12. Full audit (machine-readable JSON with original numeric precision: recipe, cohort, all coefficients, covariance matrix, predictions, figures and the analysed data)',
    JSON.stringify({ ...run, alpha, contexto: options.studyContext },
      (_key, value: unknown) => typeof value === 'number' && !Number.isFinite(value) ? String(value) : value, 2));
  return out.join('\n');
}
