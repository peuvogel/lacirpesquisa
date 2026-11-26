import { parseAlpha, formatAlphaPercent } from '@/features/tests/shared/alpha';
import { MODEL_LABELS } from '@/features/advanced-analysis/models';
import type { AnalysisRun } from '@/features/advanced-analysis/recipe';
import { formatStudyContextLines, type StudyContext } from '@/features/tests/shared/studyContext';
import type { ResultMetric } from '@/routes/estatistica/ResultMetricCard';
import { formatResultReport } from '@/routes/estatistica/resultReport';
import { fmtNumber, fmtP } from '@/shared/format';
import { METRIC_HELP } from '@/shared/info/fieldHelp';

export interface AdvancedMetricCardItem {
  label: string;
  value: string;
  hint?: string;
  helpTitle?: string;
  helpDetail?: string;
}

export interface AdvancedAnalysisReport {
  title: string;
  cards: AdvancedMetricCardItem[];
  sampleSummary: string | null;
  copyMetrics: ResultMetric[];
  interpretation: string[];
  clipboardText: string;
}

function formatMetricNumber(value: number): string {
  return fmtNumber(value, Number.isInteger(value) ? 0 : 3);
}

function formatTableCell(column: string, cell: string | number | null | undefined): string {
  if (cell === null || cell === undefined || cell === '') return '—';
  if (typeof cell !== 'number') return String(cell);
  if (/^p\b|p por|\(bh\)/i.test(column)) return fmtP(cell);
  return formatMetricNumber(cell);
}

function isPColumn(header: string): boolean {
  return /^(p\b|p$)/i.test(header.trim()) || /\bp\b.*permut/i.test(header);
}

export function buildAdvancedAnalysisReport(
  run: AnalysisRun,
  options: {
    effectLabel: string;
    varianceLabel: string;
    native: boolean;
    basisTerms: ReadonlySet<string>;
    studyContext?: StudyContext;
  },
): AdvancedAnalysisReport {
  const { result, recipe, cohort } = run;
  const alpha = parseAlpha(recipe.alpha);
  const alphaLabel = formatAlphaPercent(alpha);
  const { effectLabel, varianceLabel, native, basisTerms, studyContext } = options;
  const regression = 'deviance' in result ? result : undefined;
  const linear = 'linear' in result ? result.linear : undefined;
  const summary = 'tabulation' in result ? result.tabulation : undefined;
  const survival = 'survival' in result ? result.survival : undefined;

  const modelTitle = `${MODEL_LABELS[recipe.model]} — Resultado da análise`;

  const nonBasisEffects = result.coefficients.filter(
    ({ term }) => term !== '(Intercept)' && !basisTerms.has(term),
  );

  const cards: AdvancedMetricCardItem[] = [];

  // Destaque principal para regressões/sobrevivência ou procedimentos com resumo tabular de 1 linha.
  const primaryTerm = nonBasisEffects[0];
  if (primaryTerm) {
    const estimate = native ? primaryTerm.beta : Math.exp(primaryTerm.beta);
    const low = native ? primaryTerm.ci95[0] : Math.exp(primaryTerm.ci95[0]);
    const high = native ? primaryTerm.ci95[1] : Math.exp(primaryTerm.ci95[1]);
    cards.push({
      label: `${effectLabel} · ${primaryTerm.term}`,
      value: fmtNumber(estimate),
      hint: `IC95% ${fmtNumber(low)} a ${fmtNumber(high)} · p ${fmtP(primaryTerm.p)}`,
    });
  } else if (summary && summary.tables[0]?.rows.length === 1) {
    const table = summary.tables[0];
    const row = table.rows[0];
    const highlights = table.columns
      .map((col, idx) => ({ col, val: row[idx] }))
      .filter(({ col, val }) => typeof val === 'number' && !/^(n|unidades|pares|permutações|períodos)$/i.test(col))
      .slice(0, 3);
    for (const item of highlights) {
      cards.push({
        label: item.col,
        value: formatTableCell(item.col, item.val),
        hint: table.title,
      });
    }
  } else if (survival?.logRank) {
    cards.push({
      label: 'Log-rank (p)',
      value: fmtP(survival.logRank.p),
      hint: `χ² = ${fmtNumber(survival.logRank.chiSquare)} (${survival.logRank.df} gl)`,
    });
  }

  // Cartões visíveis: apenas métricas do modelo/amostra efetiva (sem caixas redundantes de triagem ou zeros).
  cards.push({
    label: 'Observações analisadas',
    value: formatMetricNumber(cohort.analyzed),
    hint: cohort.imported !== cohort.analyzed ? `de ${formatMetricNumber(cohort.imported)} carregadas` : undefined,
    helpTitle: 'Observações analisadas',
    helpDetail: METRIC_HELP['Observações analisadas'],
  });
  if (cohort.events !== null) {
    cards.push({
      label: 'Eventos',
      value: formatMetricNumber(cohort.events),
      helpTitle: 'Eventos',
      helpDetail: METRIC_HELP['Eventos'],
    });
  }

  const modelEntries: Array<[string, number]> = [
    ...(linear
      ? ([
          ['R²', linear.rSquared],
          ['DP residual', linear.residualSd],
          ['Graus de liberdade', linear.dfResid],
        ] as Array<[string, number]>)
      : []),
    ...(linear?.clusters === undefined ? [] : ([['Grupos', linear.clusters]] as Array<[string, number]>)),
    ...(regression && !regression.gee && !regression.mixed
      ? ([
          ['Deviance', regression.deviance],
          ['Dispersão de Pearson', regression.dispersion],
        ] as Array<[string, number]>)
      : []),
    ...(regression?.gee
      ? ([
          ['Correlação de trabalho', regression.gee.alpha],
          ...(regression.gee.singletonGroups > 0
            ? ([['Grupos com 1 observação', regression.gee.singletonGroups]] as Array<[string, number]>)
            : []),
        ] as Array<[string, number]>)
      : []),
    ...(regression?.mixed
      ? ([
          ['DP do intercepto', regression.mixed.stdDev],
          ['CCI (escala latente)', regression.mixed.icc],
          ['Log-verossimilhança', regression.mixed.logLikelihood],
          ...(regression.mixed.singletonGroups > 0
            ? ([['Grupos com 1 observação', regression.mixed.singletonGroups]] as Array<[string, number]>)
            : []),
        ] as Array<[string, number]>)
      : []),
    ...(regression?.clusters === undefined ? [] : ([['Grupos', regression.clusters]] as Array<[string, number]>)),
    ...(regression?.theta === undefined ? [] : ([['Theta (NB2)', regression.theta]] as Array<[string, number]>)),
    ...(survival ? ([['Censuras', survival.censored]] as Array<[string, number]>) : []),
    ...(survival?.logLikelihood === undefined
      ? []
      : ([['Log-verossimilhança parcial', survival.logLikelihood]] as Array<[string, number]>)),
  ];

  for (const [name, value] of modelEntries) {
    cards.push({
      label: name,
      value: formatMetricNumber(value),
      helpTitle: name,
      helpDetail: METRIC_HELP[name],
    });
  }

  const exclusions: Array<[string, number]> = [
    ['linhas vazias', cohort.empty],
    ['fora dos filtros', cohort.filtered],
    ['dados ausentes', cohort.missing],
    ...(cohort.excludedSpatial ? ([['exclusões geográficas', cohort.excludedSpatial]] as Array<[string, number]>) : []),
    ...(cohort.excludedMatching ? ([['hospitais sem par', cohort.excludedMatching]] as Array<[string, number]>) : []),
    ...(cohort.incompleteStrata ? ([['estratos incompletos', cohort.incompleteStrata]] as Array<[string, number]>) : []),
    ...(cohort.excludedWithStrata ? ([['observações em estratos incompletos', cohort.excludedWithStrata]] as Array<[string, number]>) : []),
    ...(cohort.excludedFixedEffects ? ([['excluídas pelos efeitos fixos', cohort.excludedFixedEffects]] as Array<[string, number]>) : []),
  ];
  const nonZeroExclusions = exclusions.filter(([, count]) => count > 0);
  const sampleSummary = nonZeroExclusions.length > 0 || cohort.imported !== cohort.analyzed
    ? `Triagem da amostra: ${formatMetricNumber(cohort.imported)} carregadas${
        nonZeroExclusions.length
          ? ` · ${nonZeroExclusions.map(([label, count]) => `${formatMetricNumber(count)} ${label}`).join(' · ')}`
          : ''
      } · ${formatMetricNumber(cohort.analyzed)} analisadas.`
    : null;

  const auditEntries: Array<[string, number]> = [
    ['Observações carregadas', cohort.imported],
    ['Linhas vazias', cohort.empty],
    ['Fora dos filtros', cohort.filtered],
    ['Dados ausentes', cohort.missing],
  ];

  // Interpretação em linguagem simples e direta
  const interpretation: string[] = [...formatStudyContextLines(studyContext)];
  const sampleParts = [`Foram analisadas ${fmtNumber(cohort.analyzed, 0)} de ${fmtNumber(cohort.imported, 0)} observações carregadas no modelo ${MODEL_LABELS[recipe.model]}.`];
  if (cohort.events !== null) {
    sampleParts.push(`Ocorrências registradas do desfecho: ${fmtNumber(cohort.events, 0)}.`);
  }
  const excludedCount = cohort.filtered + cohort.missing + (cohort.excludedFixedEffects ?? 0) + (cohort.excludedSpatial ?? 0) + (cohort.excludedMatching ?? 0);
  if (excludedCount > 0) {
    sampleParts.push(`${fmtNumber(excludedCount, 0)} linha(s) ficaram fora da amostra final por filtros, ausência de dados ou critérios do modelo.`);
  }
  interpretation.push(sampleParts.join(' '));

  if (primaryTerm) {
    const nullValue = native ? 0 : 1;
    const estimate = native ? primaryTerm.beta : Math.exp(primaryTerm.beta);
    const low = native ? primaryTerm.ci95[0] : Math.exp(primaryTerm.ci95[0]);
    const high = native ? primaryTerm.ci95[1] : Math.exp(primaryTerm.ci95[1]);
    const significant = primaryTerm.p < alpha;
    const direction = estimate > nullValue ? 'aumento' : estimate < nullValue ? 'redução' : 'estabilidade';
    interpretation.push(
      `Para ${primaryTerm.term}, estimou-se ${effectLabel.toLowerCase()} de ${fmtNumber(estimate)} (IC95% ${fmtNumber(low)} a ${fmtNumber(high)}, p ${fmtP(primaryTerm.p)}), indicando ${direction} em relação à referência (${fmtNumber(nullValue, 0)}). ${
        !significant
          ? `O valor p não atende ao limiar de significância escolhido (α = ${alphaLabel}).`
          : `O valor p atende ao limiar de significância escolhido (α = ${alphaLabel}); isso não estabelece causalidade.`
      }`,
    );
  } else if (survival) {
    const base = `As curvas de Kaplan–Meier resumem ${survival.curves.length} curva(s) com ${fmtNumber(survival.censored, 0)} observação(ões) censurada(s).`;
    if (survival.logRank) {
      const diff = survival.logRank.p < alpha ? 'sugerindo diferença estatística entre os grupos comparados' : `sem evidência de diferença estatística entre as curvas ao nível de ${alphaLabel}`;
      interpretation.push(`${base} O teste log-rank obteve χ² = ${fmtNumber(survival.logRank.chiSquare)} (${survival.logRank.df} gl, p ${fmtP(survival.logRank.p)}), ${diff}.`);
    } else {
      interpretation.push(base);
    }
  } else if (summary && summary.tables.length > 0) {
    const first = summary.tables[0];
    if (recipe.summary?.method === 'prais') {
      const pIdx = first.columns.findIndex(isPColumn);
      const sigRows = pIdx >= 0 ? first.rows.filter((r) => typeof r[pIdx] === 'number' && (r[pIdx] as number) < alpha).length : 0;
      interpretation.push(
        `A análise de Prais–Winsten avaliou ${first.rows.length} série(s) temporal(is), identificando tendência estatisticamente significativa (p < ${alpha.toLocaleString('pt-BR')}) em ${sigRows} delas.`,
      );
    } else if (first.rows.length === 1) {
      const pairs = first.columns
        .map((col, idx) => `${col}: ${formatTableCell(col, first.rows[0][idx])}`)
        .join(' · ');
      interpretation.push(`Resumo principal (${first.title}): ${pairs}.`);
    } else {
      interpretation.push(`Foram geradas ${summary.tables.length} tabela(s) descritiva(s) e analítica(s), com ${first.rows.length} linha(s) no quadro principal (${first.title}).`);
    }
  }

  interpretation.push(
    result.warnings.length > 0
      ? `Atenção aos avisos do modelo (${result.warnings.length}): ${result.warnings.join(' ')}`
      : `Estimativa de erro-padrão / procedimento: ${varianceLabel}. A interpretação causal depende do desenho do estudo, do controle de confundimento e da qualidade dos dados.`,
  );

  const copyMetrics: ResultMetric[] = [
    ...cards.map(({ label, value, hint }) => ({ label, value, hint })),
    ...auditEntries.map(([label, val]) => ({ label, value: formatMetricNumber(val) })),
  ];
  const sections = [
    formatResultReport(modelTitle, copyMetrics, interpretation),
    '',
    'Detalhes do modelo',
    `Modelo: ${MODEL_LABELS[recipe.model]}`,
    `Nível de significância: α = ${alphaLabel}. Intervalos de confiança: 95%.`,
    `Variância: ${varianceLabel}`,
    `Motor: ${run.engine}`,
    `Fórmula: ${run.formula}`,
  ];

  if (Object.keys(run.references).length > 0) {
    sections.push(
      `Referências: ${Object.entries(run.references).map(([col, lvl]) => `${col} = ${lvl}`).join(' · ')}`,
    );
  }

  if (result.coefficients.length > 0) {
    const coeffHeaders = ['Termo', 'β', 'Erro-padrão', effectLabel, 'IC95%', 'p'];
    const coeffRows = result.coefficients.map(({ term, beta, se, p, ci95 }) => [
      term,
      fmtNumber(beta),
      fmtNumber(se),
      basisTerms.has(term) ? '—' : fmtNumber(native ? beta : Math.exp(beta)),
      basisTerms.has(term) ? '—' : ci95.map((v) => fmtNumber(native ? v : Math.exp(v))).join(' a '),
      fmtP(p),
    ]);
    sections.push('', 'Coeficientes estimados', coeffHeaders.join('\t'), ...coeffRows.map((row) => row.join('\t')));
  }

  if (summary?.tables.length) {
    for (const table of summary.tables) {
      if (!table.rows.length) continue;
      sections.push(
        '',
        table.title,
        table.columns.join('\t'),
        ...table.rows.map((row) => row.map((cell, idx) => formatTableCell(table.columns[idx], cell)).join('\t')),
      );
    }
  }

  if (survival?.logRank) {
    sections.push(
      '',
      `Log-rank: χ² = ${fmtNumber(survival.logRank.chiSquare)} · ${survival.logRank.df} gl · p ${fmtP(survival.logRank.p)}`,
    );
  }

  return {
    title: modelTitle,
    cards,
    sampleSummary,
    copyMetrics,
    interpretation,
    clipboardText: sections.join('\n'),
  };
}

