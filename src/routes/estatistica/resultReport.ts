import type { ResultMetric } from './ResultMetricCard';

/** Computed only on demand. Preserve numerical precision and identify values
 * that JSON normally silently turns into null. No raw input rows are omitted
 * from the analysis itself; this is the complete calculation audit. */
interface BasicMethodNote { name: string; why: string; computes: string; assumptions: string }

/** English method notes for the basic module (no curly braces: the audit JSON must be the first brace in the report). */
const BASIC_METHODS: Array<{ match: RegExp; note: BasicMethodNote }> = [
  { match: /student|teste t\b|t independente|welch|t pareado/i, note: { name: 't-test (independent: Welch by default; paired when the two columns are matched measurements)',
    why: 'Compares the mean of a numeric outcome between two groups (or the mean within-pair difference). Welch does not assume equal variances or equal group sizes.',
    computes: 'Group means and SDs, mean difference with 95% CI, t statistic, Welch–Satterthwaite degrees of freedom, two-sided p, and a standardized effect size (Cohen d / Hedges g as reported in the audit).',
    assumptions: 'Independent observations (or correctly paired); approximately normal sampling distribution of the mean (robust with moderate n); outliers can dominate means.' } },
  { match: /mann.?whitney/i, note: { name: 'Mann–Whitney U (Wilcoxon rank-sum)',
    why: 'Compares two independent groups when the outcome is skewed, ordinal or has outliers, without assuming normality.',
    computes: 'U statistic, exact or normal-approximation p (with tie and continuity correction as reported), rank-biserial correlation and probability of superiority.',
    assumptions: 'Independent observations; tests whether values in one group tend to be larger (stochastic dominance), not a difference in means or medians unless distributions have the same shape.' } },
  { match: /correla|pearson|spearman/i, note: { name: 'Pearson or Spearman correlation',
    why: 'Quantifies the strength and direction of association between two numeric variables; Pearson for linear association, Spearman for monotonic association robust to outliers.',
    computes: 'Coefficient r or rho, 95% CI when available, two-sided p and n of complete pairs.',
    assumptions: 'Independent pairs; Pearson assumes linearity and is sensitive to outliers; correlation between areas is ecological and not causal.' } },
  { match: /prais/i, note: { name: 'Prais–Winsten trend regression (single series)',
    why: 'Estimates the temporal trend of an annual indicator while correcting for first-order autocorrelation of the residuals, which ordinary least squares ignores.',
    computes: 'AR(1) coefficient rho, slope on the log10 scale converted to annual percent change APC = (10^beta − 1) × 100 with 95% CI (or absolute change on the original scale), p and trend classification.',
    assumptions: 'Consecutive periods; positive values on the log scale; one constant trend over the period (no breakpoints).' } },
  { match: /qui.?quadrado|chi.?square/i, note: { name: 'Pearson chi-square test of independence',
    why: 'Tests whether two categorical variables are associated.',
    computes: 'Chi-square statistic, degrees of freedom, p, expected counts and Cramér V; flags cells with expected count below 5.',
    assumptions: 'Independent observations; large-sample approximation (use Fisher exact test for small expected counts).' } },
  { match: /anova|tukey/i, note: { name: 'One-way ANOVA with Tukey HSD post hoc',
    why: 'Compares means of a numeric outcome across three or more independent groups and identifies which pairs differ.',
    computes: 'F statistic, degrees of freedom, p, eta squared, and Tukey HSD pairwise differences with family-wise adjusted p and CIs.',
    assumptions: 'Independent observations, approximately normal residuals and homogeneous variances (check Levene/Welch in the audit when available).' } },
  { match: /kruskal|dunn/i, note: { name: 'Kruskal–Wallis with Dunn post hoc (Holm adjustment)',
    why: 'Compares three or more independent groups without assuming normality.',
    computes: 'H statistic with tie correction, degrees of freedom, p, and pairwise Dunn z statistics with Holm-adjusted p.',
    assumptions: 'Independent observations; tests distributional differences (stochastic dominance), not means.' } },
  { match: /binomial negativa|negative binomial/i, note: { name: 'Negative binomial regression (NB2)',
    why: 'Models overdispersed counts (variance greater than the mean), common in health-service data; with a population offset the coefficients are rate ratios.',
    computes: 'Coefficients, exp(beta) as rate or mean ratios with 95% CI, p, dispersion parameter theta and fit statistics.',
    assumptions: 'Independent counts; log-linear mean; correct offset on the log scale.' } },
  { match: /poisson/i, note: { name: 'Poisson regression',
    why: 'Models counts of events; with an offset log(population or person-time) it compares rates.',
    computes: 'Coefficients, exp(beta) as rate ratios with 95% CI, p, deviance and dispersion.',
    assumptions: 'Variance equal to the mean (check dispersion; prefer negative binomial if overdispersed); independent counts.' } },
  { match: /log[ií]stica|logistic/i, note: { name: 'Logistic regression',
    why: 'Models a binary outcome (event yes/no) as a function of one or more predictors.',
    computes: 'Log-odds coefficients, odds ratios exp(beta) with 95% CI, p and model fit (as reported in the audit, including grouped/GEE/random-intercept variants when selected).',
    assumptions: 'Independent observations unless a clustered option is used; linearity in the logit for continuous predictors; no separation; enough events per parameter.' } },
];

function basicMethodNote(report: string, details: unknown): BasicMethodNote | undefined {
  const scope = typeof details === 'object' && details && 'teste' in details ? String((details as Record<string, unknown>).teste) : '';
  const firstLine = report.split('\n', 1)[0] ?? '';
  return BASIC_METHODS.find(({ match }) => match.test(scope) || match.test(firstLine))?.note;
}

/**
 * "Copiar para IA" of the basic module: English reviewer brief + method rationale, the on-screen report
 * (Portuguese, verbatim) and the full machine-readable audit with original numeric precision.
 */
export function formatAiReport(report: string, details: unknown): string {
  const note = basicMethodNote(report, details);
  return [
    'STATISTICAL ANALYSIS DOSSIER FOR AI REVIEW (Bioestatística LACIR, basic module)',
    'Please review the method, its assumptions, the effective sample, the handling of missing values and the interpretation. Confidence intervals are 95%; the decision threshold is the alpha stated in the audit. Do not infer causality from p-values alone; observational and area-level data describe associations.',
    ...(note ? [
      `METHOD: ${note.name}`,
      `WHY THIS METHOD: ${note.why}`,
      `WHAT IT COMPUTES: ${note.computes}`,
      `ASSUMPTIONS TO VERIFY: ${note.assumptions}`,
    ] : []),
    'ON-SCREEN RESULTS AND INTERPRETATION (Portuguese, verbatim)',
    report, '', 'FULL AUDIT (machine-readable JSON, original numeric precision)',
    JSON.stringify(details, (_key, value: unknown) => typeof value === 'number' && !Number.isFinite(value) ? String(value) : value, 2),
  ].join('\n\n');
}

export function formatResultReport(
  title: string,
  metrics: readonly ResultMetric[],
  interpretation: readonly string[],
): string {
  const metricBlocks = metrics.map(({ label, value, hint }) =>
    [`${label}: ${value}`, hint].filter(Boolean).join('\n'),
  );
  return [
    title,
    '',
    'Resultados',
    metricBlocks.join('\n\n'),
    '',
    'Interpretação',
    interpretation.join('\n\n'),
  ].join('\n');
}

export async function copyTextToClipboard(text: string): Promise<void> {
  const browserNavigator = globalThis.navigator;
  if (browserNavigator?.clipboard?.writeText) {
    try {
      await browserNavigator.clipboard.writeText(text);
      return;
    } catch {
      // Continue into the local textarea fallback.
    }
  }

  const browserDocument = globalThis.document;
  const previousActiveElement =
    browserDocument.activeElement instanceof HTMLElement ? browserDocument.activeElement : null;
  const textarea = browserDocument.createElement('textarea');
  textarea.value = text;
  textarea.setAttribute('readonly', '');
  textarea.style.position = 'fixed';
  textarea.style.opacity = '0';
  browserDocument.body.appendChild(textarea);

  try {
    textarea.focus();
    textarea.select();
    const copied =
      typeof browserDocument.execCommand === 'function'
      && browserDocument.execCommand('copy');
    if (!copied) {
      throw new Error('clipboard unavailable');
    }
  } finally {
    textarea.remove();
    if (previousActiveElement?.isConnected) {
      previousActiveElement.focus();
    }
  }
}
