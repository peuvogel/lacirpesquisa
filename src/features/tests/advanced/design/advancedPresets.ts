import type { DatasetColumn, DatasetColumnStats } from '@/features/advanced-analysis/dataset';
import type { AnalysisRecipe, Predictor } from '@/features/advanced-analysis/recipe';
import type { SummaryPlan } from '@/features/advanced-analysis/summary';
import type { AdvancedTestId } from '../registry';
import type { ModeChoiceDetailSection, ModeChoiceOption } from '@/features/tests/shared/ModeChoiceCard';

export interface PresetGuide {
  /** Quando aplicar o preset na prática epidemiológica. */
  whenToUse: string;
  /** Contraindicações estatísticas e epidemiológicas explícitas. */
  whenNotToUse: string;
  /** Peculiaridades operacionais de bases DATASUS / Saúde Pública (SIH, SIM, SINAN, CNES, SINASC). */
  datasusContext: string;
  /** Minúcias matemáticas dos parâmetros configurados automaticamente. */
  technicalDetails: string;
  /** Armadilhas clássicas de leitura de resultados e pressupostos. */
  pitfalls: string;
  /** Cenário aplicado passo a passo com nomes reais de colunas e interpretação. */
  example: string;
}

export interface PresetApplyContext {
  testId: AdvancedTestId;
  columns: DatasetColumn[];
  columnStats?: Record<string, DatasetColumnStats>;
  current: AnalysisRecipe;
}

export interface AdvancedPresetDefinition {
  id: string;
  shortLabel: string;
  title: string;
  badge: string;
  summary: string;
  guide: PresetGuide;
  apply: (ctx: PresetApplyContext) => AnalysisRecipe;
}

function normalizeCol(name: string): string {
  return name
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim();
}

function hasUsableVariation(col: DatasetColumn, stats?: Record<string, DatasetColumnStats>): boolean {
  const s = stats?.[col.name];
  if (!s?.exact) return true;
  return s.nonMissing > 0 && s.distinctCount >= 2;
}

function isBinary01Stats(stats?: DatasetColumnStats): boolean {
  return Boolean(stats && stats.nonMissing > 0 && stats.numericCount > 0 && stats.binary01Count === stats.nonMissing);
}

function isNumericOrBinary01Column(col: DatasetColumn, stats?: DatasetColumnStats): boolean {
  return col.kind === 'numeric' || (!col.explicitKind && isBinary01Stats(stats));
}

function pickColumn(
  columns: DatasetColumn[],
  columnStats: Record<string, DatasetColumnStats> | undefined,
  patterns: readonly RegExp[],
  opts: {
    kind?: 'numeric' | 'categorical';
    exclude?: readonly (string | undefined)[];
    fallbackFirst?: boolean;
    requireBinary01?: boolean;
    requirePositive?: boolean;
    requireVariation?: boolean;
  } = {},
): string | undefined {
  const excluded = new Set((opts.exclude ?? []).filter((v): v is string => !!v));
  const pool = columns.filter((col) => {
    if (excluded.has(col.name)) return false;
    const s = columnStats?.[col.name];
    if (opts.requireBinary01) {
      if (s?.exact) {
        if (s.nonMissing === 0 || s.binary01Count < s.nonMissing) return false;
      } else if (opts.kind && col.kind !== opts.kind && col.kind !== 'categorical') {
        return false;
      }
    } else if (opts.kind && col.kind !== opts.kind) {
      return false;
    }
    if (opts.requireVariation && !hasUsableVariation(col, columnStats)) return false;
    if (opts.requirePositive && s?.exact && s.numericCount > 0 && s.positiveCount < s.numericCount) {
      return false;
    }
    return true;
  });

  for (const pattern of patterns) {
    const matched = pool.find((col) => pattern.test(normalizeCol(col.name)));
    if (matched) return matched.name;
  }

  return opts.fallbackFirst ? pool[0]?.name : undefined;
}

function roundForKnot(value: number, span: number): number {
  if (!Number.isFinite(value)) return 0;
  if (span >= 50) return Math.round(value);
  if (span >= 5) return Number(value.toFixed(1));
  if (span >= 0.5) return Number(value.toFixed(2));
  return Number(value.toFixed(3));
}

function buildSafeSpline(
  columnName: string,
  columnStats?: Record<string, DatasetColumnStats>,
): { knots: number[]; reference: number } | undefined {
  const stats = columnStats?.[columnName];
  if (!stats?.exact || stats.min === undefined || stats.max === undefined) {
    return undefined;
  }
  const span = stats.max - stats.min;
  if (!Number.isFinite(span) || span <= 0) return undefined;

  const k1 = roundForKnot(stats.min + span * 0.15, span);
  const k2 = roundForKnot(stats.min + span * 0.5, span);
  const k3 = roundForKnot(stats.min + span * 0.85, span);

  if (k1 >= k2 || k2 >= k3 || k1 < stats.min || k3 > stats.max) {
    const step = span / 4;
    const a = Number((stats.min + step).toPrecision(4));
    const b = Number((stats.min + step * 2).toPrecision(4));
    const c = Number((stats.min + step * 3).toPrecision(4));
    if (!(a < b && b < c && a >= stats.min && c <= stats.max)) return undefined;
    return { knots: [a, b, c], reference: b };
  }
  return { knots: [k1, k2, k3], reference: k2 };
}

function buildSafeCutpoints(
  columnName: string,
  columnStats?: Record<string, DatasetColumnStats>,
): number[] | undefined {
  const stats = columnStats?.[columnName];
  if (!stats?.exact || stats.min === undefined || stats.max === undefined) return undefined;
  const span = stats.max - stats.min;
  if (span <= 0) return undefined;
  if (/idade|age|faixa/.test(normalizeCol(columnName)) && stats.min <= 40 && stats.max >= 65) {
    return [40, 60, 75].filter((v) => v > stats.min! && v < stats.max!);
  }
  const q1 = roundForKnot(stats.min + span * 0.33, span);
  const q2 = roundForKnot(stats.min + span * 0.67, span);
  return q1 < q2 ? [q1, q2] : undefined;
}

export function presetGuideToSections(guide: PresetGuide): ModeChoiceDetailSection[] {
  return [
    { label: 'Quando usar', text: guide.whenToUse },
    { label: 'Quando NÃO usar (contraindicações)', text: guide.whenNotToUse },
    { label: 'Contexto Epidemiologia e DATASUS', text: guide.datasusContext },
    { label: 'Minúcias técnicas configuradas', text: guide.technicalDetails },
    { label: 'Armadilhas e pressupostos', text: guide.pitfalls },
  ];
}

export function presetsToModeOptions(presets: readonly AdvancedPresetDefinition[]): ModeChoiceOption[] {
  return presets.map((preset) => ({
    id: preset.id,
    title: preset.shortLabel,
    badge: preset.badge,
    description: preset.summary,
    sections: presetGuideToSections(preset.guide),
    example: preset.guide.example,
  }));
}

// Common regex matchers tuned for DATASUS (SIH, SIM, SINAN, SINASC, CNES, IBGE) & epidemiology tables
const RE_COUNT_OUTCOME = [
  /internac|obito|obitos|mortal|caso|casos|cirurg|notific|parto|evento|desfecho|lesao/,
];
const RE_CONTINUOUS_OUTCOME = [
  /mortal|taxa|letalid|permanenc|dias|custo|valor|gasto|obito|internac|cirurg|desfecho/,
];
const RE_BINARY_OUTCOME = [/obito|morte|event|falha|desfecho|uti|alta|cura|sucesso/];
const RE_TRIALS = [/casos|eleg|total|tentativ|internac|n_obs|nascidos|n$/];
const RE_OFFSET = [/pessoa|pess_ano|pop|habit|denom|leito_dia|nasc/];
const RE_CLUSTER = [/cnes|hosp|estab|codmun|munic|ibge|uf|regiao|pais|unidade|grupo/];
const RE_AGE = [/idade|age|faixa_et/];
const RE_TIME_YEAR = [/ano|compet|period|year|data/];
const RE_TIME_SERIAL = [/mes|compet|data|dia|ano|period|time/];
const RE_EXPOSURE_MAIN = [
  /exposicao|cobert|aps|idh|pm25|altitud|universit|gasto|renda|vacina|trat|intervenc|grupo|estagio|diag|tipo/,
];
const RE_CONTINUOUS_X = [
  /idh|cobert|aps|pm25|altitud|gasto|renda|idade|escore|score|leitos|exposicao/,
];
const RE_SURVIVAL_TIME = [/tempo|seguimento|dias|durac|permanenc|sobrev|meses|anos/];
const RE_GEO_OR_GROUP = [/uf|codmun|munic|ibge|regiao|pais|hosp|cnes|grupo|estagio|sexo|indicac/];

function findLagColumns(columns: DatasetColumn[]): string[] {
  const lagged = columns
    .filter((col) => col.kind === 'numeric' && /lag[_-]?\d+|\bd\d+\b/i.test(normalizeCol(col.name)))
    .sort((a, b) => {
      const aNum = Number((normalizeCol(a.name).match(/\d+/) ?? ['999'])[0]);
      const bNum = Number((normalizeCol(b.name).match(/\d+/) ?? ['999'])[0]);
      return aNum - bNum;
    })
    .map((c) => c.name);
  if (lagged.length >= 3) return lagged.slice(0, 12);
  return columns.filter((col) => col.kind === 'numeric').slice(1, 5).map((c) => c.name);
}

function buildPredictor(
  col: DatasetColumn,
  role: 'exposure' | 'adjustment',
  opts: {
    scale?: number;
    useSpline?: boolean;
    useLog?: boolean;
    cutpoints?: boolean;
    columnStats?: Record<string, DatasetColumnStats>;
  } = {},
): Predictor {
  const kind = opts.cutpoints ? 'categorical' : (col.kind === 'numeric' ? 'numeric' : 'categorical');
  if (kind === 'numeric') {
    const spline = opts.useSpline ? buildSafeSpline(col.name, opts.columnStats) : undefined;
    if (spline) {
      return { column: col.name, kind: 'numeric', role, spline };
    }
    const stats = opts.columnStats?.[col.name];
    const safeLog = Boolean(opts.useLog && (!stats?.exact || stats.positiveCount === stats.nonMissing));
    return {
      column: col.name,
      kind: 'numeric',
      role,
      ...(opts.scale && opts.scale > 0 ? { scale: opts.scale } : {}),
      ...(safeLog ? { transform: 'log' as const } : {}),
    };
  }
  const cutpoints = opts.cutpoints ? buildSafeCutpoints(col.name, opts.columnStats) : undefined;
  return {
    column: col.name,
    kind: 'categorical',
    role,
    ...(cutpoints?.length ? { cutpoints } : {}),
  };
}

function resolveStandardPredictors(
  columns: DatasetColumn[],
  columnStats: Record<string, DatasetColumnStats> | undefined,
  excluded: readonly (string | undefined)[],
  opts: {
    scaleNumericBy?: number;
    scaleExposureBy?: number;
    preferSplineOnFirst?: boolean;
    preferLogOnExposure?: boolean;
    maxCount?: number;
  } = {},
): Predictor[] {
  const maxCount = opts.maxCount ?? 3;
  const ex = new Set(excluded.filter((v): v is string => !!v));
  const eligible = columns.filter((c) => !ex.has(c.name) && hasUsableVariation(c, columnStats));
  if (!eligible.length) return [];

  const mainColName =
    pickColumn(eligible, columnStats, RE_EXPOSURE_MAIN, { requireVariation: true })
    ?? pickColumn(eligible, columnStats, [/.*/], { kind: 'numeric', requireVariation: true })
    ?? eligible[0]!.name;

  const selected: DatasetColumn[] = [];
  const mainCol = eligible.find((c) => c.name === mainColName);
  if (mainCol) selected.push(mainCol);

  const ageColName = pickColumn(eligible, columnStats, RE_AGE, { exclude: [mainCol?.name], requireVariation: true });
  if (ageColName && selected.length < maxCount) {
    const c = eligible.find((col) => col.name === ageColName);
    if (c) selected.push(c);
  }

  for (const col of eligible) {
    if (selected.length >= maxCount) break;
    if (selected.some((s) => s.name === col.name)) continue;
    if (RE_GEO_OR_GROUP.some((p) => p.test(normalizeCol(col.name))) || col.kind === 'numeric' || col.kind === 'categorical') {
      selected.push(col);
    }
  }

  return selected.map((col, idx) => {
    const role: 'exposure' | 'adjustment' = idx === 0 ? 'exposure' : 'adjustment';
    const isAge = RE_AGE.some((p) => p.test(normalizeCol(col.name)));
    const scale =
      role === 'exposure' && opts.scaleExposureBy
        ? opts.scaleExposureBy
        : isAge && opts.scaleNumericBy
          ? opts.scaleNumericBy
          : opts.scaleNumericBy && role === 'adjustment' && col.kind === 'numeric'
            ? undefined
            : undefined;
    return buildPredictor(col, role, {
      scale,
      useSpline: idx === 0 && opts.preferSplineOnFirst && col.kind === 'numeric',
      useLog: idx === 0 && opts.preferLogOnExposure && col.kind === 'numeric',
      columnStats,
    });
  });
}

function withResolvedQuestion(currentQuestion: string, fallbackQuestion: string): string {
  const trimmed = currentQuestion.trim();
  if (!trimmed || trimmed.startsWith('Dados simulados.')) return fallbackQuestion;
  return trimmed;
}

// ============================================================================
// Shared factory helpers to keep preset definitions concise & DRY
// ============================================================================

function countRatePresets(family: 'poisson' | 'negative-binomial'): readonly AdvancedPresetDefinition[] {
  const isNb = family === 'negative-binomial';
  const modelLabel = isNb ? 'Binomial negativa (NB2)' : 'Poisson';

  return [
    {
      id: `${family}-rate-offset`,
      shortLabel: 'Taxas SUS c/ offset',
      title: isNb ? 'Taxas epidemiológicas (NB2 com offset)' : 'Taxas epidemiológicas (Poisson com offset)',
      badge: `${modelLabel} · Offset log · Robusto HC0`,
      summary: 'Estima Razões de Taxas de Incidência/Mortalidade (IRR) usando população ou pessoas-ano como denominador logarítmico e erros-padrão robustos HC0.',
      guide: {
        technicalDetails: `Define família ${modelLabel} com ligação log, vincula automaticamente a coluna de denominador em offset (log) para modelar eventos/população e ativa erros-padrão robustos de sandwich (HC0), corrigindo violações leves da relação média=variância sem alterar os coeficientes pontuais.`,
        whenToUse: 'Estudos ecológicos municipais/estaduais de incidência, internação hospitalar ou mortalidade (SIH, SIM, SINAN) quando o tamanho populacional varia entre unidades ou anos.',
        whenNotToUse: 'Não use sem denominador se populações variam de 5 mil a 12 milhões de habitantes; não use se houver excesso severo de zeros estruturais sem inflação por zero (ZIP/ZINB); em Poisson, evite HC0 sozinho se houver dispersão extrema (Pearson >> 2,5 — migre para Binomial Negativa).',
        datasusContext: 'No DATASUS (TabNet/SIM/SIH), combine contagens absolutas por codmun6/UF (ex.: internações por asma ou óbitos por CID-10) com estimativas populacionais IBGE ou nascidos vivos (SINASC). Lembre que o SIH conta AIHs (eventos/reinternações), não indivíduos únicos, salvo linkage prévio.',
        pitfalls: 'O coeficiente exponenciado expressa Razão de Taxas (IRR), nunca Risco Relativo individual quando os dados forem agregados (risco de falácia ecológica). Confirme que o denominador está na escala original (> 0), nunca pré-logaritmizado.',
        example: 'Modelar internacoes por DPOC em municípios usando offset = populacao, exposição = cobertura_aps (por 10 p.p.) e ajuste por regiao/UF.',
      },
      apply: ({ columns, columnStats, current }) => {
        const outcome = current.outcome || pickColumn(columns, columnStats, RE_COUNT_OUTCOME, { kind: 'numeric', fallbackFirst: true }) || '';
        const offset = pickColumn(columns, columnStats, RE_OFFSET, { kind: 'numeric', exclude: [outcome], requirePositive: true });
        const predictors = resolveStandardPredictors(columns, columnStats, [outcome, offset], { scaleNumericBy: 10, scaleExposureBy: 10 });
        const geo = pickColumn(columns, columnStats, [/uf|pais|regiao|codmun/]);
        const time = pickColumn(columns, columnStats, RE_TIME_YEAR, { exclude: [outcome, offset] });
        return {
          ...current,
          model: family,
          outcome,
          offset,
          variance: 'hc0',
          cluster: undefined,
          predictors,
          figures: {
            group: geo ?? current.figures?.group,
            x: predictors[0]?.column ?? current.figures?.x,
            time: time ?? current.figures?.time,
          },
          question: withResolvedQuestion(current.question, 'Associação ajustada com taxas epidemiológicas ponderadas pela população (offset).'),
        };
      },
    },
    {
      id: `${family}-cluster-cnes`,
      shortLabel: 'Cluster CNES / UF',
      title: isNb ? 'Contagens agrupadas (NB2 · Cluster)' : 'Contagens agrupadas (Poisson · Cluster)',
      badge: `${modelLabel} · Erros agrupados (Cluster)`,
      summary: 'Corrige erros-padrão pela correlação intra-unidade (mesmo CNES, município ou UF) quando existem múltiplas competências ou registros ligados.',
      guide: {
        technicalDetails: `Usa modelo ${modelLabel} com erro-padrão robusto agrupado (CR0 / HC0 com correção G/(G-1)) por unidade de cluster (hospital CNES, município ou UF) e mantém denominador log quando presente na base.`,
        whenToUse: 'Quando a mesma instituição (CNES) ou município aparece repetida ao longo de vários anos/meses na tabela ou quando internações são correlacionadas dentro de unidades regionais (além de 15–20 clusters distintos).',
        whenNotToUse: 'NÃO use erros de cluster quando houver menos de 10–15 clusters (ex.: apenas 5 macrorregiões), pois o estimador CR0 subestima a variância e infla falsos positivos. Não confunda cluster com efeito fixo de painel (PPML absorve o intercepto da unidade).',
        datasusContext: 'No SIH-SUS (RD*.dbc) ou CNES, registros de múltiplos trimestres ou equipes de um mesmo estabelecimento compartilham infraestrutura, codificação e equipe. Agrupar por CNES ou codmun6 evita falsos p < 0,05 artificiais por pseudorreplicação.',
        pitfalls: 'Erros em cluster corrigem a inferência (IC95% e valor p), mas NÃO removem confundimento não medido constante no tempo do município/hospital — para isso, considere Poisson de Painel (PPML).',
        example: 'Analisar complicações cirúrgicas anuais em 120 hospitais (cnes) durante 4 anos: ajuste cluster = cnes e offset = cirurgias_realizadas.',
      },
      apply: ({ columns, columnStats, current }) => {
        const outcome = current.outcome || pickColumn(columns, columnStats, RE_COUNT_OUTCOME, { kind: 'numeric', fallbackFirst: true }) || '';
        const offset = pickColumn(columns, columnStats, RE_OFFSET, { kind: 'numeric', exclude: [outcome], requirePositive: true });
        const cluster = pickColumn(columns, columnStats, RE_CLUSTER, { exclude: [outcome, offset], requireVariation: true });
        const predictors = resolveStandardPredictors(columns, columnStats, [outcome, offset, cluster], { scaleNumericBy: 10 });
        return {
          ...current,
          model: family,
          outcome,
          offset,
          variance: cluster ? 'cluster' : 'hc0',
          cluster,
          predictors,
          question: withResolvedQuestion(current.question, 'Associação ajustada com correção de erros-padrão por unidade agrupada (cluster).'),
        };
      },
    },
    {
      id: `${family}-spline`,
      shortLabel: 'Curva dose-resposta',
      title: isNb ? 'NB2 não linear (Spline cúbica)' : 'Poisson não linear (Spline cúbica)',
      badge: `${modelLabel} · Spline cúbica restrita`,
      summary: 'Substitui a suposição de linearidade da exposição contínua por uma curva suave (splines cúbicas restritas com 3 nós internos).',
      guide: {
        technicalDetails: `Modela a exposição principal com splines cúbicas restritas (3 nós internos posicionados dentro do intervalo observado [P15, P50, P85] e valor de referência na mediana observada onde IRR = 1,00), mantendo ajuste linear/categórico pelas covariáveis.`,
        whenToUse: 'Quando a relação biológica ou ambiental tem formato em U, J ou limiar/platô (ex.: altitude × pneumotórax, idade × mortalidade, cobertura APS × internações evitáveis, temperatura/PM2,5 × desfechos).',
        whenNotToUse: 'Não use em bases pequenas (< 40–50 observações ou < 20 eventos), com variável categórica, ou com exposição contínua de baixíssima variabilidade (< 5 valores distintos), pois a spline sobreajusta ruído nas caudas.',
        datasusContext: 'Em estudos ecológicos do SUS, relações entre cobertura de ESF, renda per capita municipal (IBGE/Atlas Brasil) ou altitude municipal e internações CSAP frequentemente atingem efeito-teto acima de certos patamares, invisíveis em modelos puramente lineares.',
        pitfalls: 'Splines não produzem um único RR resumido: interprete a curva inteira em relação à referência (onde a razão vale 1). Evite extrapolar fora da faixa entre os nós extremos; interações com termos de spline são bloqueadas para preservar estabilidade.',
        example: 'Investigar se altitude municipal (nós 150; 450; 850 m, referência 450 m) eleva internações por pneumotórax apenas acima de 600 m.',
      },
      apply: ({ columns, columnStats, current }) => {
        const outcome = current.outcome || pickColumn(columns, columnStats, RE_COUNT_OUTCOME, { kind: 'numeric', fallbackFirst: true }) || '';
        const offset = pickColumn(columns, columnStats, RE_OFFSET, { kind: 'numeric', exclude: [outcome], requirePositive: true });
        const predictors = resolveStandardPredictors(columns, columnStats, [outcome, offset], {
          preferSplineOnFirst: true,
          scaleNumericBy: 10,
        });
        return {
          ...current,
          model: family,
          outcome,
          offset,
          variance: 'hc0',
          cluster: undefined,
          predictors,
          interactions: [],
          question: withResolvedQuestion(current.question, 'Associação dose-resposta não linear por splines cúbicas restritas em dados de contagem/taxa.'),
        };
      },
    },
    {
      id: `${family}-pure-counts`,
      shortLabel: isNb ? 'Sem offset (NB2 HC0)' : 'Clássico (Variância modelo)',
      title: isNb ? 'Contagem absoluta superdispersa' : 'Modelo clássico sem offset',
      badge: `${modelLabel} · Sem denominador · ${isNb ? 'HC0' : 'Modelo'}`,
      summary: isNb
        ? 'Modela contagens brutas heterogêneas com dispersão adicional estimada (theta), sem depender de coluna de população.'
        : 'Modelo Poisson canônico para eventos contáveis homogêneos com denominadores idênticos por linha.',
      guide: {
        technicalDetails: `Remove offset (denominador) e modela diretamente E[Y] via ligação log (${modelLabel}). ${isNb ? 'Estima parâmetro adicional de dispersão α/θ acomodando variância maior que a média.' : 'Assume média condicional igual à variância condicional (equidispersão).'} `,
        whenToUse: isNb
          ? 'Contagem de eventos por paciente ou por unidade onde não há população em risco variável (ex.: número de reinternações em 1 ano por paciente acompanhado no mesmo período, ou dias de UTI quando o denominador é unitário).'
          : 'Contagens em janelas/unidades rigorosamente idênticas (ex.: nº de complicações por equipe em período fixo) quando a dispersão de Pearson permanece próxima de 1,0.',
        whenNotToUse: 'NÃO use quando unidades representarem municípios/hospitais de portes muito distintos sem ajustar por porte/leitos/população — sem offset, municípios grandes parecem “de maior risco” apenas pelo tamanho populacional.',
        datasusContext: 'Útil em coortes individuais derivadas do SIH/SINAN com seguimento fixo (ex.: total de consultas ou internações por indivíduo em 12 meses), ou na ausência temporária de estimativa populacional quando o porte entra como covariável.',
        pitfalls: isNb
          ? 'Embora NB2 absorva sobredispersão, não corrige viés por tempo de seguimento desigual — inclua tempo ou população como offset sempre que existir.'
          : 'Confira sempre “Dispersão de Pearson” nos resultados: valores > 1,3–1,5 invalidam os erros-padrão ingênuos do modelo Poisson e pedem HC0 ou Binomial Negativa.',
        example: 'Comparar número de internações psiquiátricas em 12 meses entre pacientes com e sem vínculo prévio em CAPS.',
      },
      apply: ({ columns, columnStats, current }) => {
        const outcome = current.outcome || pickColumn(columns, columnStats, RE_COUNT_OUTCOME, { kind: 'numeric', fallbackFirst: true }) || '';
        const predictors = resolveStandardPredictors(columns, columnStats, [outcome], { scaleNumericBy: 10 });
        return {
          ...current,
          model: family,
          outcome,
          offset: undefined,
          variance: isNb ? 'hc0' : 'model',
          cluster: undefined,
          predictors,
          question: withResolvedQuestion(current.question, 'Comparação de contagens brutas sem denominador logarítmico.'),
        };
      },
    },
  ];
}

function logisticPresets(targetModel: 'logistic' | 'logistic-gee' | 'logistic-mixed'): readonly AdvancedPresetDefinition[] {
  const isGee = targetModel === 'logistic-gee';
  const isMixed = targetModel === 'logistic-mixed';
  const familyLabel = isGee ? 'GEE marginal' : isMixed ? 'Multinível (intercepto aleatório)' : 'Logística binária';

  return [
    {
      id: `${targetModel}-clinical-decade`,
      shortLabel: 'Letalidade c/ idade ÷10',
      title: `${familyLabel} ajustada (idade por década)`,
      badge: `${familyLabel} · Idade / 10 anos`,
      summary: 'Modela desfecho binário (0/1, ex.: óbito, UTI, complicação) interpretando o efeito contínuo por década (+10 anos) e comparando exposição vs referência.',
      guide: {
        technicalDetails: `Configura regressão ${familyLabel} para desfecho 0/1${isGee ? ' com matriz de correlação permutável por grupo e variância sanduíche' : isMixed ? ' com intercepto aleatório por estabelecimento/unidade via quadratura adaptativa de Gauss–Hermite' : ' com erro-padrão robusto HC0'}, dividindo variáveis etárias por 10 (OR por década de idade).`,
        whenToUse: isGee
          ? 'Para estimar associações médias populacionais (policy/saúde pública: “qual o efeito esperado na rede inteira?”) com pacientes agrupados por hospital/CNES ou município.'
          : isMixed
            ? 'Para estimar risco condicional específico do paciente comparando indivíduos dentro do mesmo hospital (“no mesmo hospital, quanto a exposição altera a chance de óbito?”) e quantificar variação inter-hospitalar.'
            : 'Coortes transversais ou casos-controles individuais sem agrupamento hierárquico forte (desfecho binário raro <10% para OR aproximar RR).',
        whenNotToUse: 'NÃO use Odds Ratio como sinônimo de Risco Relativo se a prevalência/incidência do evento superar 10–15% (ex.: parto cesáreo > 50%, morbidade comum — OR superestima drasticamente o RR!). Em GEE/Multinível, não use sem coluna de agrupamento com pelo menos 15–20 grupos.',
        datasusContext: 'Cenário clássico do SIH-SUS (variável MORTE = 0/1 ou UTI_MES_TO > 0) ou SINASC (óbito neonatal precoce, baixo peso < 2.500 g). Em dados do SIH com múltiplos hospitais (CNES), ignorar o cluster hospitalar viola independência porque condutas e gravidade basal agrupam por serviço.',
        pitfalls: 'Em GEE os ORs tendem a ser menores em magnitude absoluta que em modelos multiníveis com grande variância entre hospitais — ambos estão corretos para perguntas distintas (marginal vs condicional). Sem escore clínico de entrada (ex.: Apache/SOFA ausentes no SIH), ajuste ao máximo por idade, sexo, caráter (urgência/eletiva) e comorbidades.',
        example: 'Avaliar óbito hospitalar (obito = 0/1) por fim de semana vs dia útil ou caráter de atendimento no SIH, ajustado por idade (a cada 10 anos) agrupado por cnes.',
      },
      apply: ({ columns, columnStats, current }) => {
        const outcome = current.outcome
          || pickColumn(columns, columnStats, RE_BINARY_OUTCOME, { kind: 'numeric', requireBinary01: true })
          || pickColumn(columns, columnStats, [/.*/], { kind: 'numeric', requireBinary01: true, fallbackFirst: true })
          || '';
        const cluster = (isGee || isMixed)
          ? (current.cluster || pickColumn(columns, columnStats, RE_CLUSTER, { exclude: [outcome], requireVariation: true }))
          : undefined;
        const predictors = resolveStandardPredictors(columns, columnStats, [outcome, cluster], { scaleNumericBy: 10 });
        return {
          ...current,
          model: targetModel,
          outcome,
          variance: isGee || isMixed ? 'model' : 'hc0',
          cluster,
          geeCorrelation: isGee ? 'exchangeable' : current.geeCorrelation,
          predictors,
          question: withResolvedQuestion(current.question, `Chance ajustada (OR) do evento binário com ajuste etário por década (${familyLabel}).`),
        };
      },
    },
    {
      id: `${targetModel}-cluster-or-indep`,
      shortLabel: isGee ? 'GEE Independência' : isMixed ? 'Multinível Spline' : 'Cluster hospitalar (CNES)',
      title: isGee
        ? 'GEE com matriz de independência robusta'
        : isMixed
          ? 'Logística multinível com efeito contínuo não linear'
          : 'Logística com cluster por estabelecimento (CNES)',
      badge: isGee ? 'GEE · Matriz independência' : isMixed ? 'Multinível · Spline cúbica' : 'Logística · Cluster CR0',
      summary: isGee
        ? 'Mantém inferência robusta ao agrupamento sem assumir correlação uniforme quando o tamanho dos hospitais varia intensamente.'
        : isMixed
          ? 'Intercepto aleatório hospitalar combinado com curva suave (spline cúbica) para exposição ou idade contínua.'
          : 'Mantém odds ratio marginal clássico mas corrige intervalos de confiança para correlação intra-hospitalar ou intra-municipal.',
      guide: {
        technicalDetails: isGee
          ? 'Seleciona correlação de trabalho `independence` mantendo o estimador sanduíche robusto por cluster. Protege contra viés quando a correlação não é uniforme ou o cluster size é informativo.'
          : isMixed
            ? 'Ativa intercepto aleatório por CNES/grupo e modela o preditor contínuo com spline cúbica restrita dentro da faixa observada.'
            : 'Usa `variance = "cluster"` na coluna de hospital/município/UF sem introduzir efeito aleatório paramétrico.',
        whenToUse: isGee
          ? 'Quando alguns hospitais têm 5 internações e outros 5.000 (tamanho de cluster informativo) ou quando a convergência de correlação permutável falha.'
          : isMixed
            ? 'Quando idade ou indicador contínuo de qualidade assistencial apresenta efeito em J ou platô dentro de uma estrutura hospitalar hierárquica.'
            : 'Quando interessa a estimativa populacional simples do hospital/município com correção direta da variância pelo identificador CNES.',
        whenNotToUse: 'Evite quando há < 10 grupos no cluster/intercepto ou eventos muito raros (< 10 eventos por variável preditora — regra EPV ≥ 10). Com eventos raros em muitos estratos pequenos, considere agrupar em macrorregião ou usar Poisson ajustada.',
        datasusContext: 'No SIH-SUS existem grandes hospitais universitários/referências com milhares de AIHs ao lado de hospitais de pequeno porte com dezenas de internações; tamanhos tão desiguais frequentemente tornam a correlação de trabalho independente no GEE mais estável e segura.',
        pitfalls: 'No modelo com poucos eventos em um hospital específico, a variância do intercepto aleatório pode colapsar próximo a zero; confira sempre o número de grupos e o DP do intercepto.',
        example: 'Analisar mortalidade perinatal por via de parto entre 60 maternidades (cnes) de volumes muito distintos usando correlação independente.',
      },
      apply: ({ columns, columnStats, current }) => {
        const outcome = current.outcome
          || pickColumn(columns, columnStats, RE_BINARY_OUTCOME, { kind: 'numeric', requireBinary01: true })
          || pickColumn(columns, columnStats, [/.*/], { kind: 'numeric', requireBinary01: true, fallbackFirst: true })
          || '';
        const cluster = current.cluster || pickColumn(columns, columnStats, RE_CLUSTER, { exclude: [outcome], requireVariation: true });
        const predictors = resolveStandardPredictors(columns, columnStats, [outcome, cluster], {
          scaleNumericBy: 10,
          preferSplineOnFirst: isMixed,
        });
        return {
          ...current,
          model: targetModel,
          outcome,
          cluster,
          variance: !isGee && !isMixed && cluster ? 'cluster' : 'model',
          geeCorrelation: isGee ? 'independence' : current.geeCorrelation,
          predictors,
          interactions: isMixed ? [] : current.interactions,
          question: withResolvedQuestion(current.question, `Associação em desfecho binário considerando agrupamento institucional (${familyLabel}).`),
        };
      },
    },
    {
      id: `${targetModel}-spline-risk`,
      shortLabel: 'Risco não linear (Spline)',
      title: `${familyLabel} com curva não linear`,
      badge: `${familyLabel} · Spline + década`,
      summary: 'Avalia limiares e curvas em U/J em exposição contínua ou idade no risco de evento binário.',
      guide: {
        technicalDetails: `Aplica splines cúbicas restritas (3 nós nos percentis observados, referência na mediana) no primeiro preditor numérico sobre regressão ${familyLabel}.`,
        whenToUse: 'Risco de óbito/complicação em função da idade, peso ao nascer (SINASC — curva clássica em U invertido!), tempo até atendimento ou volume de cirurgias do hospital.',
        whenNotToUse: 'Com poucos eventos (< 30 eventos no total) ou exposição binária/categórica com menos de 5 valores distintos.',
        datasusContext: 'No SINASC, peso ao nascer (< 2.500 g e macrossomia > 4.000 g) e idade materna (< 18 e ≥ 35 anos) têm relação notoriamente não linear em formato de U com mortalidade neonatal e Apgar baixo.',
        pitfalls: 'Se nenhum preditor numérico contínuo estiver disponível, cai automaticamente em categorização tradicional; nunca adicione interação com termo modelado via spline.',
        example: 'Estimar como o peso ao nascer (ou idade) altera o odds ratio de óbito neonatal sem forçar risco constante por grama/ano.',
      },
      apply: ({ columns, columnStats, current }) => {
        const outcome = current.outcome
          || pickColumn(columns, columnStats, RE_BINARY_OUTCOME, { kind: 'numeric', requireBinary01: true })
          || pickColumn(columns, columnStats, [/.*/], { kind: 'numeric', requireBinary01: true, fallbackFirst: true })
          || '';
        const cluster = (isGee || isMixed)
          ? (current.cluster || pickColumn(columns, columnStats, RE_CLUSTER, { exclude: [outcome], requireVariation: true }))
          : undefined;
        const predictors = resolveStandardPredictors(columns, columnStats, [outcome, cluster], {
          preferSplineOnFirst: true,
          scaleNumericBy: 10,
        });
        return {
          ...current,
          model: targetModel,
          outcome,
          cluster,
          variance: isGee || isMixed ? 'model' : 'hc0',
          predictors,
          interactions: [],
          question: withResolvedQuestion(current.question, `Curva não linear de chance do evento (${familyLabel}).`),
        };
      },
    },
  ];
}

function proportionPresets(model: 'binomial' | 'quasi-binomial'): readonly AdvancedPresetDefinition[] {
  const isQuasi = model === 'quasi-binomial';
  const name = isQuasi ? 'Quase-binomial' : 'Binomial agrupada';
  return [
    {
      id: `${model}-institutional-rate`,
      shortLabel: 'Proporção institucional',
      title: `${name} · Taxa agregada por tentativas`,
      badge: `${name} · Eventos / Total`,
      summary: 'Modela proporções agregadas por unidade/município (curas/casos, óbitos/internações, cesáreas/partos) com denominador exato de tentativas.',
      guide: {
        technicalDetails: `Usa ligação logito sobre eventos (sucessos) e coluna total de tentativas${isQuasi ? ', estimando fator de dispersão de Pearson (φ) para reescalar erros-padrão via distribuição t quando há heterogeneidade extra-binomial' : ', com erro robusto HC0 contra leve violação entre unidades'}.`,
        whenToUse: 'Tabelas já consolidadas por município, regional de saúde ou hospital contendo numerador inteiro (0 ≤ k ≤ n) e denominador inteiro positivo n (casos, partos, notificações encerradas).',
        whenNotToUse: 'NÃO use se possuir microdados por paciente (use Logística ajustada) ou se o numerador puder exceder o denominador por erros de linkage (validação exige eventos ≤ tentativas). Se houver grande heterogeneidade institucional e usar Binomial padrão, migre para Quase-binomial.',
        datasusContext: 'Excelente para indicadores agregados do TabNet: proporção de cura na tuberculose/hanseníase (SINAN: curas / encerrados), letalidade cirúrgica hospitalar (óbitos / internações no CNES), ou proporção de cesarianas (SINASC: cesáreas / nascidos vivos).',
        pitfalls: 'Unidades com n = 1 ou n = 3 recebem peso muito menor que serviços com n = 1.000 — diferente de modelar porcentagem bruta por OLS linear (que daria peso igual a ambos e violaria [0,1]).',
        example: 'Analisar letalidade hospitalar (obitos / internacoes) segundo volume cirúrgico ou porte do hospital no CNES/SIH.',
      },
      apply: ({ columns, columnStats, current }) => {
        const outcome = current.outcome || pickColumn(columns, columnStats, RE_COUNT_OUTCOME, { kind: 'numeric', fallbackFirst: true }) || '';
        const trials = current.trials || pickColumn(columns, columnStats, RE_TRIALS, { kind: 'numeric', exclude: [outcome], requirePositive: true }) || '';
        const predictors = resolveStandardPredictors(columns, columnStats, [outcome, trials], { scaleExposureBy: 10 });
        return {
          ...current,
          model,
          outcome,
          trials,
          variance: isQuasi ? 'model' : 'hc0',
          predictors,
          question: withResolvedQuestion(current.question, `Associação ajustada com proporção institucional de eventos (${name}).`),
        };
      },
    },
    {
      id: `${model}-coverage-per10`,
      shortLabel: 'Cobertura / efeito ÷10',
      title: `${name} · Escala de exposição em 10 pontos`,
      badge: `${name} · Escala ÷ 10 · ${isQuasi ? 'φ dispersão' : 'HC0'}`,
      summary: 'Expressa o Odds Ratio para cada incremento de 10 unidades percentuais (ex.: +10% de cobertura vacinal/APS) na proporção observada.',
      guide: {
        technicalDetails: `Define \`scale = 10\` na exposição contínua (dividindo coeficientes de porcentagem 0–100 por 10) para retornar OR clinicamente legíveis em vez de incrementos microscópicos de 1 ponto percentual.`,
        whenToUse: 'Quando exposição é percentual (cobertura ESF, cobertura vacinal PNI, taxa de escolarização, proporção de leitos SUS) variando entre 0% e 100%.',
        whenNotToUse: 'Não use `scale = 10` se a exposição já varia entre 0 e 1 (proporção decimal — nesse caso o incremento deve ser 0,1) ou em exposições categóricas.',
        datasusContext: 'Indicadores do e-Gestor AB / PNI / IDB expressam coberturas de 0 a 100%. Reportar OR por +10 p.p. evita confundimento de leitura em relatórios de gestão.',
        pitfalls: 'Nunca interprete OR de proporções frequentes (>15%, como cura ~80%) como razão de proporções direta; traduza sempre em termos de chance (odds) ou probabilidades preditas.',
        example: 'Avaliar como +10% na cobertura de pré-natal adequado altera a chance proporcional de parto adequado por município.',
      },
      apply: ({ columns, columnStats, current }) => {
        const outcome = current.outcome || pickColumn(columns, columnStats, RE_COUNT_OUTCOME, { kind: 'numeric', fallbackFirst: true }) || '';
        const trials = current.trials || pickColumn(columns, columnStats, RE_TRIALS, { kind: 'numeric', exclude: [outcome], requirePositive: true }) || '';
        const predictors = resolveStandardPredictors(columns, columnStats, [outcome, trials], { scaleExposureBy: 10, scaleNumericBy: 10 });
        return {
          ...current,
          model,
          outcome,
          trials,
          variance: isQuasi ? 'model' : 'hc0',
          predictors,
          question: withResolvedQuestion(current.question, `Efeito por incremento de 10 pontos da exposição sobre a proporção (${name}).`),
        };
      },
    },
    {
      id: `${model}-nonlinear`,
      shortLabel: 'Proporção c/ Spline',
      title: `${name} · Dose-resposta não linear`,
      badge: `${name} · Spline cúbica`,
      summary: 'Verifica efeito-teto ou pontos de virada na proporção agregada (ex.: estagnação da cura após certo volume).',
      guide: {
        technicalDetails: `Habilita spline cúbica restrita de 3 nós internos sobre a exposição contínua em modelo ${name}.`,
        whenToUse: 'Suspeita de retornos decrescentes (efeito volume–desfecho em centros cirúrgicos ou saturação de cobertura vacinal).',
        whenNotToUse: 'Bases com menos de 30 municípios/serviços ou onde grande parte dos denominadores é menor que 5.',
        datasusContext: 'Comum em curvas de volume cirúrgico hospitalar × letalidade no SIH: ganhos expressivos ao sair de muito baixo volume para médio porte, estabilizando em grandes centros.',
        pitfalls: 'Em Quase-binomial, se houver forte superdispersão (φ >> 1), os intervalos de confiança da curva se alargam corretamente — não force significância estatística artificial.',
        example: 'Curva volume de partos anual × mortalidade neonatal intra-hospitalar.',
      },
      apply: ({ columns, columnStats, current }) => {
        const outcome = current.outcome || pickColumn(columns, columnStats, RE_COUNT_OUTCOME, { kind: 'numeric', fallbackFirst: true }) || '';
        const trials = current.trials || pickColumn(columns, columnStats, RE_TRIALS, { kind: 'numeric', exclude: [outcome], requirePositive: true }) || '';
        const predictors = resolveStandardPredictors(columns, columnStats, [outcome, trials], { preferSplineOnFirst: true });
        return {
          ...current,
          model,
          outcome,
          trials,
          variance: isQuasi ? 'model' : 'hc0',
          predictors,
          interactions: [],
          question: withResolvedQuestion(current.question, `Associação não linear sobre proporções agregadas (${name}).`),
        };
      },
    },
  ];
}

export const ADVANCED_PRESETS_BY_TEST: Record<AdvancedTestId, readonly AdvancedPresetDefinition[]> = {
  'advanced-poisson': countRatePresets('poisson'),
  'advanced-nb': countRatePresets('negative-binomial'),
  'advanced-binomial': proportionPresets('binomial'),
  'advanced-quasi': proportionPresets('quasi-binomial'),
  'advanced-logistic': logisticPresets('logistic'),
  'advanced-gee': logisticPresets('logistic-gee'),
  'advanced-mixed': logisticPresets('logistic-mixed'),

  'advanced-linear': [
    {
      id: 'linear-ols-hc0',
      shortLabel: 'Diferença ajustada (HC0)',
      title: 'Regressão linear com erros robustos (HC0)',
      badge: 'OLS · Escala original · HC0',
      summary: 'Estima variação média direta na unidade original do desfecho (dias, taxa, escore) com proteção robusta contra heterocedasticidade.',
      guide: {
        technicalDetails: 'Estima regressão linear por mínimos quadrados ordinários na escala nativa (sem log do desfecho) utilizando matriz de covariância robusta HC0 para heterocedasticidade.',
        whenToUse: 'Desfechos numéricos contínuos razoavelmente simétricos ou estudos ecológicos onde a diferença absoluta média (ex.: +2,4 pontos na taxa por 100 mil ou −1,5 dias) é o foco clínico.',
        whenNotToUse: 'NÃO use para desfechos de contagem raros com muitos zeros (use Poisson/NB2), desfechos estritamente binários 0/1 (use Logística) ou valores de custo/permanência altamente assimétricos à direita com outliers extremos (use Log natural do desfecho).',
        datasusContext: 'Adequado para comparar taxas padronizadas ou indicadores sintéticos (mortalidade infantil, esperança de vida, razão de mortalidade materna) entre países ou UFs ajustados por IDH, gasto per capita e ano.',
        pitfalls: 'Confundimento entre média e mediana em variáveis assimétricas; verifique o histograma dos resíduos nos gráficos gerados após executar.',
        example: 'Avaliar quantos pontos na taxa de mortalidade mudam por +0,10 de IDH ajustado por gasto em saúde e ano.',
      },
      apply: ({ columns, columnStats, current }) => {
        const outcome = current.outcome || pickColumn(columns, columnStats, RE_CONTINUOUS_OUTCOME, { kind: 'numeric', fallbackFirst: true }) || '';
        const predictors = resolveStandardPredictors(columns, columnStats, [outcome]);
        return {
          ...current,
          model: 'linear',
          outcome,
          outcomeLog: undefined,
          variance: 'hc0',
          cluster: undefined,
          predictors,
          question: withResolvedQuestion(current.question, 'Diferença média ajustada do desfecho contínuo (erros robustos HC0).'),
        };
      },
    },
    {
      id: 'linear-log-geometric',
      shortLabel: 'Log desfecho (Razão)',
      title: 'Linear em log natural (Razão geométrica)',
      badge: 'OLS log(Y) · Média geométrica · HC0',
      summary: 'Aplica logaritmo natural no desfecho para modelar custos de AIH e dias de permanência hospitalar assimétricos como razões percentuais.',
      guide: {
        technicalDetails: 'Habilita `outcomeLog = true` com `variance = "hc0"`. Ao exponenciar o coeficiente β (exp(β)), o resultado expressa a razão na média geométrica da escala original do desfecho.',
        whenToUse: 'Variáveis clínicas e econômicas estritamente positivas e fortemente assimétricas à direita: custo/valor pago por AIH (VAL_TOT no SIH), tempo de permanência hospitalar (DIAS_PERM > 0) ou marcadores laboratoriais.',
        whenNotToUse: 'NÃO use se o desfecho contiver qualquer valor igual a ZERO ou negativo (o log natural é indefinido e as linhas serão bloqueadas na validação!). Nesses casos use Poisson/NB2 ou filtre Y > 0 explicitamente.',
        datasusContext: 'No SIH-SUS, `VAL_TOT` e `DIAS_PERM` exibem cauda direita longuíssima (poucas internações de UTI de alto custo puxando a média aritmética). Modelar em log(Y) estabiliza os resíduos e relata p.ex. “+18% no custo médio geométrico”.',
        pitfalls: 'Interprete sempre como razão na média geométrica (aprox. mediana log-normal), e NUNCA adicione constantes arbitrárias como log(Y + 1) sem justificar o viés de escala em valores pequenos.',
        example: 'Comparar valor da AIH (VAL_TOT > 0) ou dias de internação em pacientes cirúrgicos ajustando por idade (÷10 anos) e caráter da internação.',
      },
      apply: ({ columns, columnStats, current }) => {
        const outcome = current.outcome
          || pickColumn(columns, columnStats, [/custo|valor|permanenc|dias|mortal|taxa/], { kind: 'numeric', requirePositive: true })
          || pickColumn(columns, columnStats, [/.*/], { kind: 'numeric', requirePositive: true, fallbackFirst: true })
          || '';
        const predictors = resolveStandardPredictors(columns, columnStats, [outcome], { scaleNumericBy: 10 });
        return {
          ...current,
          model: 'linear',
          outcome,
          outcomeLog: true,
          variance: 'hc0',
          cluster: undefined,
          predictors,
          question: withResolvedQuestion(current.question, 'Razão ajustada na média geométrica do desfecho positivo assimétrico.'),
        };
      },
    },
    {
      id: 'linear-ecological-cluster',
      shortLabel: 'Painel/Cluster ecológico',
      title: 'Linear ecológico agrupado por território/ano',
      badge: 'OLS · Cluster territorial',
      summary: 'Estima associação em séries/unidades geográficas (países, UFs, municípios) corrigindo dependência serial dentro do território.',
      guide: {
        technicalDetails: 'Configura regressão linear com erros-padrão em cluster na coluna geográfica/territorial (ex.: país, UF, município) quando múltiplos anos estão empilhados.',
        whenToUse: 'Bases em formato longo com múltiplas medições anuais por país, UF ou região de saúde.',
        whenNotToUse: 'Não use cluster quando cada linha já é um território único (1 ano só) ou quando há < 12 territórios distintos.',
        datasusContext: 'Bases anuais do SIM/IDB/OMS trazem repetidas observações por país ou UF; sem erros agrupados por unidade, os intervalos de confiança ficam artificialmente estreitos.',
        pitfalls: 'Cluster corrige erros-padrão mas não remove características fixas não observadas (para remover efeito fixo da unidade com contagens, prefira PPML).',
        example: 'Relacionar IDH e mortalidade ao longo de 5 anos por país ajustando por gasto e cluster por pais.',
      },
      apply: ({ columns, columnStats, current }) => {
        const outcome = current.outcome || pickColumn(columns, columnStats, RE_CONTINUOUS_OUTCOME, { kind: 'numeric', fallbackFirst: true }) || '';
        const cluster = pickColumn(columns, columnStats, RE_CLUSTER, { exclude: [outcome], requireVariation: true });
        const predictors = resolveStandardPredictors(columns, columnStats, [outcome, cluster]);
        return {
          ...current,
          model: 'linear',
          outcome,
          outcomeLog: undefined,
          variance: cluster ? 'cluster' : 'hc0',
          cluster,
          predictors,
          question: withResolvedQuestion(current.question, 'Associação linear ecológica com correção de correlação intra-territorial.'),
        };
      },
    },
  ],

  'advanced-panel': [
    {
      id: 'panel-twfe-ppml',
      shortLabel: 'Bidirecional (UF/Mun × Ano)',
      title: 'Painel PPML com efeitos fixos bidirecionais (Unidade e Ano)',
      badge: 'PPML · 2 Efeitos Fixos · Cluster Unidade',
      summary: 'Compara cada município/UF com ele mesmo ao longo do tempo e absorve choques nacionais anuais (ex.: pandemia 2020), com erros agrupados.',
      guide: {
        technicalDetails: 'Estima Poisson Pseudo-Maximum Likelihood (PPML) com dois efeitos fixos absorvidos (`[unidade, tempo]`), offset populacional quando disponível e erros robustos em cluster na unidade.',
        whenToUse: 'Painéis longitudinais de municípios (`codmun6` × `ano`) ou UFs avaliando impacto de políticas públicas (ex.: expansão do Mais Médicos, aumento de cobertura APS/ESF, variação orçamentária municipal).',
        whenNotToUse: 'NÃO use se a exposição for constante no tempo dentro da unidade (ex.: região geográfica ou sexo — os efeitos fixos absorvem integralmente variáveis invariantes!). Não use se todos os valores do município forem zero (estratos zerados são descartados pela verossimilhança condicional de Poisson).',
        datasusContext: 'Padrão-ouro em avaliação de políticas de saúde no Brasil com SIH/SIM/e-Gestor: absorve diferenças estruturais permanentes entre municípios pobres e ricos (saneamento, urbanização basais) e tendências seculares/choques como 2020–2021 (COVID-19).',
        pitfalls: 'Se uma coluna selecionada como preditor não variar no tempo dentro do município, ela é colinear ao efeito fixo. Verifique quantos estratos foram excluídos por ausência de variação.',
        example: 'Analisar se expansão anual de cobertura ESF reduziu internações por condições sensíveis (CSAP) em 12+ UFs ao longo de 8 anos com offset de população.',
      },
      apply: ({ columns, columnStats, current }) => {
        const outcome = current.outcome || pickColumn(columns, columnStats, RE_COUNT_OUTCOME, { kind: 'numeric', fallbackFirst: true }) || '';
        const offset = pickColumn(columns, columnStats, RE_OFFSET, { kind: 'numeric', exclude: [outcome], requirePositive: true });
        const unit = pickColumn(columns, columnStats, [/codmun|munic|ibge|uf|hosp|cnes|pais/], { exclude: [outcome, offset], requireVariation: true }) ?? '';
        const period = pickColumn(columns, columnStats, RE_TIME_YEAR, { exclude: [outcome, offset, unit], requireVariation: true });
        const fixedEffects = period ? [unit, period] : [unit];
        const predictors = resolveStandardPredictors(columns, columnStats, [outcome, offset, unit, period], { scaleExposureBy: 10 });
        return {
          ...current,
          model: 'poisson',
          outcome,
          offset,
          fixedEffects,
          completeStrata: undefined,
          variance: unit ? 'cluster' : 'hc0',
          cluster: unit || undefined,
          predictors,
          question: withResolvedQuestion(current.question, 'Efeito longitudinal intra-territorial ajustado por efeitos fixos de unidade e período (PPML).'),
        };
      },
    },
    {
      id: 'panel-unit-only',
      shortLabel: 'Só unidade (1 efeito fixo)',
      title: 'Painel PPML com efeito fixo apenas de unidade',
      badge: 'PPML · 1 Efeito Fixo · Ano livre',
      summary: 'Absorve características fixas da unidade mantendo o ano como preditor explícito caso queira estimar a tendência temporal diretamente.',
      guide: {
        technicalDetails: 'Mantém apenas `[unidade]` em `fixedEffects` com cluster na própria unidade e libera o período como variável explicativa no modelo.',
        whenToUse: 'Quando interessa medir explicitamente a tendência anual média em paralelo ao efeito da política, ou quando há poucos anos (< 4).',
        whenNotToUse: 'Não use se houver choques anuais não lineares abruptos (ex.: pico pandêmico de 2021) sem ajustá-los — prefira dois efeitos fixos.',
        datasusContext: 'Útil em séries curtas estaduais de 3–5 anos onde se deseja reportar a mudança anual média além do impacto da exposição.',
        pitfalls: 'Inclua ao menos 1 covariável variante no tempo dentro de cada unidade; ajuste `completeStrata` caso períodos com missing precisem remover o município inteiro.',
        example: 'Monitorar tendência anual de internações e efeito da cobertura usando efeito fixo por `uf` e tendência contínua por `ano`.',
      },
      apply: ({ columns, columnStats, current }) => {
        const outcome = current.outcome || pickColumn(columns, columnStats, RE_COUNT_OUTCOME, { kind: 'numeric', fallbackFirst: true }) || '';
        const offset = pickColumn(columns, columnStats, RE_OFFSET, { kind: 'numeric', exclude: [outcome], requirePositive: true });
        const unit = pickColumn(columns, columnStats, [/codmun|munic|ibge|uf|hosp|cnes|pais/], { exclude: [outcome, offset], requireVariation: true }) ?? '';
        const predictors = resolveStandardPredictors(columns, columnStats, [outcome, offset, unit]);
        return {
          ...current,
          model: 'poisson',
          outcome,
          offset,
          fixedEffects: [unit],
          completeStrata: undefined,
          variance: unit ? 'cluster' : 'hc0',
          cluster: unit || undefined,
          predictors,
          question: withResolvedQuestion(current.question, 'Painel com efeito fixo de unidade e covariáveis temporais livres.'),
        };
      },
    },
    {
      id: 'panel-balanced-strata',
      shortLabel: 'Estrato completo estrito',
      title: 'Painel PPML excluindo estratos incompletos',
      badge: 'PPML · completeStrata = true',
      summary: 'Garante painel rigorosamente balanceado excluindo toda a unidade se qualquer competência/variável estiver faltante.',
      guide: {
        technicalDetails: 'Ativa `completeStrata = true` com 1 efeito fixo de unidade para assegurar que falhas seletivas de digitação em um ano não desequilibrem a comparação pré/pós da mesma unidade.',
        whenToUse: 'Quando municípios ou CNES com meses faltantes apresentam comportamento sistematicamente distinto dos períodos completos (subnotificação seletiva).',
        whenNotToUse: 'Não use em painéis com muitas faltas aleatórias esparsas, pois descartará grande fração da amostra; indisponível com 2 efeitos fixos simultâneos.',
        datasusContext: 'No SIH/SINAN, municípios pequenos frequentemente deixam meses sem envio de BPA/AIH. Excluir o município incompleto evita viés artificial de redução naquele ano.',
        pitfalls: 'Confira a contagem final de observações analisadas para garantir que a exclusão de estratos incompletos não deixou poucos municípios.',
        example: 'Painel municipal mensal exigindo integridade dos 12 meses de competência para cada codmun6.',
      },
      apply: ({ columns, columnStats, current }) => {
        const outcome = current.outcome || pickColumn(columns, columnStats, RE_COUNT_OUTCOME, { kind: 'numeric', fallbackFirst: true }) || '';
        const offset = pickColumn(columns, columnStats, RE_OFFSET, { kind: 'numeric', exclude: [outcome], requirePositive: true });
        const unit = pickColumn(columns, columnStats, [/codmun|munic|ibge|uf|hosp|cnes/], { exclude: [outcome, offset], requireVariation: true }) ?? '';
        const predictors = resolveStandardPredictors(columns, columnStats, [outcome, offset, unit]);
        return {
          ...current,
          model: 'poisson',
          outcome,
          offset,
          fixedEffects: [unit],
          completeStrata: true,
          variance: unit ? 'cluster' : 'hc0',
          cluster: unit || undefined,
          predictors,
          question: withResolvedQuestion(current.question, 'Painel PPML estritamente balanceado por integridade completa do estrato.'),
        };
      },
    },
  ],

  'advanced-series': [
    {
      id: 'series-monthly-seasonal',
      shortLabel: 'Mensal + sazonal (1 harm.)',
      title: 'ITS Mensal com ciclo anual (1 harmônico) e HAC',
      badge: 'ITS Mensal · Ciclo 12 · 1 Harmônico · HAC',
      summary: 'Modelo clássico de Série Temporal Interrompida (ITS) mensal para dados do DATASUS com onda sazonal anual e erro robusto HAC.',
      guide: {
        technicalDetails: 'Configura série mensal (`unit = "month"`), ciclo sazonal de 12 meses com 1 par de harmônicos seno/cosseno (onda anual suave) e erros-padrão robustos à autocorrelação e heterocedasticidade (`variance = "hac"`, `hacLag = 3`).',
        whenToUse: 'Monitoramento mensal de competências do DATASUS (2018-01, 2018-02...) avaliando impacto de políticas/intervenções (ex.: entrada da pandemia 2020-03, implantação de protocolo ou programa municipal) quando há forte ciclo inverno/verão.',
        whenNotToUse: 'NÃO use com menos de 12 meses antes e 12 meses depois (menos de 24 pontos perde poder para sazonalidade anual); não aplique em séries anuais (não há ciclo subanual!).',
        datasusContext: 'Competências mensais do SIH-SUS (AAAMM / YYYY-MM) apresentam acentuada sazonalidade respiratória e férias hospitalares em dezembro–fevereiro. O par seno/cosseno separa a queda/pico sazonal do salto real da intervenção.',
        pitfalls: 'Defina datas de intervenção a priori pelo protocolo — buscar a data após olhar os gráficos gera erro tipo I grave. Use população mensal interpolada como offset sempre que disponível.',
        example: 'Série mensal de internações por asma (2017-01 a 2022-12) testando mudança de nível e inclinação após 2020-03 com ajuste sazonal anual.',
      },
      apply: ({ columns, columnStats, current }) => {
        const outcome = current.outcome || pickColumn(columns, columnStats, RE_COUNT_OUTCOME, { kind: 'numeric', fallbackFirst: true }) || '';
        const offset = pickColumn(columns, columnStats, RE_OFFSET, { kind: 'numeric', exclude: [outcome], requirePositive: true });
        const timeCol = current.series?.column || pickColumn(columns, columnStats, RE_TIME_SERIAL, { exclude: [outcome, offset] }) || '';
        const unit = current.series?.unit ?? 'month';
        const period = unit === 'month' ? 12 : unit === 'day' ? 7 : 4;
        return {
          ...current,
          model: 'poisson',
          outcome,
          offset,
          variance: 'hac',
          hacLag: 3,
          series: {
            column: timeCol,
            unit,
            interventions: current.series?.unit === unit ? current.series.interventions : [],
            season: unit !== 'year' ? { period, harmonics: 1 } : undefined,
          },
          question: withResolvedQuestion(current.question, 'Série temporal interrompida com controle de sazonalidade e autocorrelação (HAC).'),
        };
      },
    },
    {
      id: 'series-monthly-complex-season',
      shortLabel: 'Sazonalidade dupla (2 harm.)',
      title: 'ITS Mensal com ciclo bimodal (2 harmônicos · NB2)',
      badge: 'ITS · Binomial Negativa · 2 Harmônicos · HAC 6',
      summary: 'Captura dois picos sazonais por ano (ex.: outono e primavera, ou arboviroses/respiratórias bimodais) usando Binomial Negativa e defasagem HAC ampliada.',
      guide: {
        technicalDetails: 'Usa `model = "negative-binomial"`, ciclo de 12 meses com `harmonics = 2` (adiciona componente semestral de 6 meses além da onda anual) e `hacLag = 6` meses.',
        whenToUse: 'Séries mensais com dois picos ao ano (dengue/chikungunya em ciclos tropicais, síndrome gripal com dois picos) ou elevada dispersão residual nos meses epidêmicos.',
        whenNotToUse: 'Exige pelo menos 36–48 meses de série para estimar 4 parâmetros sazonais mais termos de intervenção sem sobreajuste.',
        datasusContext: 'No SINAN/SIVEP-Gripe e SIH respiratório de regiões Norte/Nordeste e Sudeste, a curva sazonal foge da senoide simétrica única — 2 harmônicos acomodam picos estreitos e assimétricos.',
        pitfalls: 'Observe a visualização interativa da onda de harmônicos no editor para verificar se 2 harmônicos realmente refletem padrão epidemiológico esperado e não ruído.',
        example: 'Internações mensais por infecções respiratórias com onda bimodal e defasagem HAC = 6 meses.',
      },
      apply: ({ columns, columnStats, current }) => {
        const outcome = current.outcome || pickColumn(columns, columnStats, RE_COUNT_OUTCOME, { kind: 'numeric', fallbackFirst: true }) || '';
        const offset = pickColumn(columns, columnStats, RE_OFFSET, { kind: 'numeric', exclude: [outcome], requirePositive: true });
        const timeCol = current.series?.column || pickColumn(columns, columnStats, RE_TIME_SERIAL, { exclude: [outcome, offset] }) || '';
        const unit = current.series?.unit === 'day' ? 'day' : 'month';
        return {
          ...current,
          model: 'negative-binomial',
          outcome,
          offset,
          variance: 'hac',
          hacLag: 6,
          series: {
            column: timeCol,
            unit,
            interventions: current.series?.unit === unit ? current.series.interventions : [],
            season: { period: unit === 'month' ? 12 : 7, harmonics: 2 },
          },
          question: withResolvedQuestion(current.question, 'Série temporal interrompida com sazonalidade bimodal (2 harmônicos) e Binomial Negativa.'),
        };
      },
    },
    {
      id: 'series-daily-weekly',
      shortLabel: 'Diária (ciclo semanal 7d)',
      title: 'Série diária com sazonalidade semanal (7 dias)',
      badge: 'ITS Diária · Ciclo 7d · 2 Harmônicos',
      summary: 'Remove o efeito de dias úteis vs fins de semana em séries diárias de atendimentos, óbitos ou internações de urgência.',
      guide: {
        technicalDetails: 'Configura `unit = "day"`, `season = { period: 7, harmonics: 2 }` e erro robusto `hacLag = 7` dias para capturar efeito segunda-feira vs domingo.',
        whenToUse: 'Séries diárias do SIH (DT_INTER), SIM (DTOBITO) ou prontuários eletrônicos de pronto-socorro/UPA onde internações eletivas caem aos sábados/domingos.',
        whenNotToUse: 'Séries com buracos não preenchidos (dias sem linha): dias faltantes quebram a periodicidade de 7 dias se não forem completados com zeros auditados.',
        datasusContext: 'Internações no SIH caem até 40–60% aos fins de semana para causas eletivas e concentram registros administrativos na segunda-feira — ajustar o ciclo de 7 dias é obrigatório em análises diárias.',
        pitfalls: 'Confirme ausência de lacunas de calendário; datas devem seguir estritamente `YYYY-MM-DD`.',
        example: 'Avaliar impacto diário de decreto municipal ou implantação de protocolo de sepse com série diária contínua.',
      },
      apply: ({ columns, columnStats, current }) => {
        const outcome = current.outcome || pickColumn(columns, columnStats, RE_COUNT_OUTCOME, { kind: 'numeric', fallbackFirst: true }) || '';
        const offset = pickColumn(columns, columnStats, RE_OFFSET, { kind: 'numeric', exclude: [outcome], requirePositive: true });
        const timeCol = current.series?.column || pickColumn(columns, columnStats, RE_TIME_SERIAL, { exclude: [outcome, offset] }) || '';
        return {
          ...current,
          model: 'negative-binomial',
          outcome,
          offset,
          variance: 'hac',
          hacLag: 7,
          series: {
            column: timeCol,
            unit: 'day',
            interventions: current.series?.unit === 'day' ? current.series.interventions : [],
            season: { period: 7, harmonics: 2 },
          },
          question: withResolvedQuestion(current.question, 'Série temporal diária ajustada para variação semanal de 7 dias.'),
        };
      },
    },
    {
      id: 'series-annual-no-season',
      shortLabel: 'Anual sem sazonalidade',
      title: 'Tendência e intervenção em dados anuais',
      badge: 'ITS Anual · Tendência + degrau',
      summary: 'Avalia mudança de nível e inclinação ao longo dos anos sem ajuste harmônico subanual.',
      guide: {
        technicalDetails: 'Seleciona `unit = "year"`, remove `season` (não existem estações dentro de observações anuais) e mantém `hacLag = 2` anos.',
        whenToUse: 'Tabulações consolidadas por ano (`2010, 2011, ...`) do SIM, SIH ou TabNet quando se investiga mudança após marco legislativo/sanitário.',
        whenNotToUse: 'Menos de 8–10 anos totais produzem estimação muito instável para mudança simultânea de nível e inclinação (prefira comparar taxas ou Prais–Winsten).',
        datasusContext: 'Mudanças históricas como implantação da Rede Cegonha (2011) ou vigência da EC-95 em séries anuais estaduais.',
        pitfalls: 'Com séries anuais curtas, preveja intervalos de confiança largos — não interprete p > 0,05 em 6 anos como evidência de ausência de efeito.',
        example: 'Analisar tendência anual de mortalidade materna estadual antes e após implantação de comitê regional.',
      },
      apply: ({ columns, columnStats, current }) => {
        const outcome = current.outcome || pickColumn(columns, columnStats, RE_COUNT_OUTCOME, { kind: 'numeric', fallbackFirst: true }) || '';
        const offset = pickColumn(columns, columnStats, RE_OFFSET, { kind: 'numeric', exclude: [outcome], requirePositive: true });
        const timeCol = current.series?.column || pickColumn(columns, columnStats, RE_TIME_YEAR, { exclude: [outcome, offset] }) || '';
        return {
          ...current,
          model: 'poisson',
          outcome,
          offset,
          variance: 'hac',
          hacLag: 2,
          series: {
            column: timeCol,
            unit: 'year',
            interventions: current.series?.unit === 'year' ? current.series.interventions : [],
            season: undefined,
          },
          question: withResolvedQuestion(current.question, 'Série temporal interrompida anual sem componente sazonal.'),
        };
      },
    },
  ],

  'advanced-spline': [
    {
      id: 'spline-poisson-curve',
      shortLabel: 'Curva Poisson (HC0)',
      title: 'Spline cúbica restrita em taxas (Poisson · HC0)',
      badge: 'Poisson · Spline 3 nós · Offset',
      summary: 'Estima curva dose-resposta flexível em taxas populacionais com referência central na mediana observada (IRR = 1,00).',
      guide: {
        technicalDetails: 'Configura exposição contínua principal com `spline = { knots: [P15, P50, P85], reference: P50 }`, offset populacional quando presente e erro robusto HC0, preservando ajustes adicionais.',
        whenToUse: 'Investigar não-linearidade, pontos de corte naturais ou efeito limiar em variáveis ecológicas/clínicas contínuas (altitude, cobertura vacinal, PM2,5, renda, idade média).',
        whenNotToUse: 'Evite quando há poucas observações (< 30) ou distribuição bimodal extrema concentrada em zero e cem (0% e 100%). Se houver superdispersão alta, use o preset Binomial Negativa.',
        datasusContext: 'Em análises municipais do DATASUS, a mortalidade evitável raramente cai linearmente do IDH 0,45 ao 0,85 — frequentemente despenca até 0,65 e estabiliza. A spline revela exatamente o ponto de inflexão.',
        pitfalls: 'Mudar o valor de referência desloca verticalmente toda a curva sem alterar sua forma nem a significância do teste de não linearidade.',
        example: 'Modelar taxa de internações por 10 mil hab. vs cobertura de APS com 3 nós e referência na mediana municipal.',
      },
      apply: ({ columns, columnStats, current }) => {
        const outcome = current.outcome || pickColumn(columns, columnStats, RE_COUNT_OUTCOME, { kind: 'numeric', fallbackFirst: true }) || '';
        const offset = pickColumn(columns, columnStats, RE_OFFSET, { kind: 'numeric', exclude: [outcome], requirePositive: true });
        const predictors = resolveStandardPredictors(columns, columnStats, [outcome, offset], { preferSplineOnFirst: true });
        return {
          ...current,
          model: 'poisson',
          outcome,
          offset,
          variance: 'hc0',
          predictors,
          interactions: [],
          question: withResolvedQuestion(current.question, 'Curva não linear de razão de taxas com splines cúbicas restritas.'),
        };
      },
    },
    {
      id: 'spline-nb-overdispersed',
      shortLabel: 'Curva NB2 (Superdispersa)',
      title: 'Spline cúbica restrita em Binomial Negativa (NB2)',
      badge: 'Binomial Negativa · Spline 3 nós',
      summary: 'Versão robusta para taxas heterogêneas do SUS onde a variância entre municípios ou hospitais supera muito a prevista pela Poisson.',
      guide: {
        technicalDetails: 'Alterna a família de contagem para `negative-binomial` mantendo spline cúbica restrita com nós ajustados ao intervalo observado.',
        whenToUse: 'Sempre que a dispersão de Pearson no modelo Poisson passar de 1,5–2,0 (comum em morbidades raras, pneumotórax, neoplasias raras ou pequenas populações).',
        whenNotToUse: 'Não use em dados já em proporção com teto rígido (casos ≤ tentativas — prefira Binomial/Quase-binomial).',
        datasusContext: 'Municípios brasileiros variam 2.000× em tamanho populacional; mesmo usando offset, eventos como doenças raras exibem sobredispersão maciça no SIH/SIM, exigindo NB2 para que o IC95% da curva não seja estreito demais.',
        pitfalls: 'Compare as bandas de confiança entre Poisson e NB2 antes de concluir significância nos extremos da curva.',
        example: 'Curva altitude × internação por pneumotórax entre municípios ajustada por macrorregião em NB2.',
      },
      apply: ({ columns, columnStats, current }) => {
        const outcome = current.outcome || pickColumn(columns, columnStats, RE_COUNT_OUTCOME, { kind: 'numeric', fallbackFirst: true }) || '';
        const offset = pickColumn(columns, columnStats, RE_OFFSET, { kind: 'numeric', exclude: [outcome], requirePositive: true });
        const predictors = resolveStandardPredictors(columns, columnStats, [outcome, offset], { preferSplineOnFirst: true });
        return {
          ...current,
          model: 'negative-binomial',
          outcome,
          offset,
          variance: 'hc0',
          predictors,
          interactions: [],
          question: withResolvedQuestion(current.question, 'Curva dose-resposta não linear com ajuste de sobredispersão (NB2).'),
        };
      },
    },
  ],

  'advanced-dlnm': [
    {
      id: 'dlnm-acute-p90',
      shortLabel: 'Agudo (P90 vs Mediana)',
      title: 'DLNM · Efeito agudo em poluição/clima (P90 vs Mediana)',
      badge: 'DLNM · Nós quantis · P90 vs P50',
      summary: 'Avalia o risco diário e acumulado (efeito colheita ou acúmulo) comparando exposição alta (P90) contra a mediana da série.',
      guide: {
        technicalDetails: 'Identifica automaticamente todas as colunas ordenadas de lag (`lag0`, `lag1`, `lag2`...), ajusta nós da exposição pelos percentis P5/P50/P95 (`exposureKnots = "quantiles"`), coloca nós nas defasagens `[0, meio, último]` e compara P90 contra a mediana (`reference = "median"`, `contrast = "p90"`).',
        whenToUse: 'Estudos de poluição do ar (PM₂,₅, O₃, NO₂), ondas de calor/frio ou queimadas ligando exposição diária do dia do evento (lag 0) e dias anteriores a internações ou óbitos respiratórios/cardiovasculares.',
        whenNotToUse: 'NÃO use com menos de 3 colunas ordenadas sem pular dias; não use se os dados não estiverem pareados temporalmente (ex.: case-crossover estratificado ou série diária ajustada).',
        datasusContext: 'No Brasil, estudos ligam PM₂,₅ de focos de calor/INPE ou sensores com internações diárias do SIH-SUS (CID J00-J99 ou I00-I99). Respostas agudas respiratórias em crianças costumam ter pico no lag 0–2 e efeito acumulado positivo em 3–7 dias.',
        pitfalls: 'Um efeito positivo no lag 0 seguido de queda abaixo de 1 nos lags 3–5 sugere efeito “colheita” (*harvesting* — antecipação de evento em pacientes muito frágeis), perceptível apenas olhando a curva por defasagem e o risco acumulado juntos.',
        example: 'Estimar o RR acumulado em `lag0; lag1; lag2` para internações por doença respiratória quando PM₂,₅ atinge o P90 frente à mediana.',
      },
      apply: ({ columns, columnStats, current }) => {
        const outcome = current.outcome || pickColumn(columns, columnStats, RE_COUNT_OUTCOME, { kind: 'numeric', fallbackFirst: true }) || '';
        const lagCols = current.distributedLag?.columns.length ? current.distributedLag.columns : findLagColumns(columns.filter((c) => c.name !== outcome));
        const lastLag = Math.max(2, lagCols.length - 1);
        const midLag = Math.max(1, Math.floor(lastLag / 2));
        return {
          ...current,
          model: 'poisson',
          outcome,
          variance: 'hc0',
          distributedLag: {
            columns: lagCols,
            exposureKnots: 'quantiles',
            lagKnots: [0, midLag, lastLag],
            reference: 'median',
            contrast: 'p90',
          },
          question: withResolvedQuestion(current.question, 'Efeito distribuído no tempo (DLNM) comparando percentil 90 contra a mediana da exposição.'),
        };
      },
    },
    {
      id: 'dlnm-overdispersed-nb',
      shortLabel: 'DLNM Sobredisperso (NB2)',
      title: 'DLNM em Binomial Negativa (internações raras)',
      badge: 'DLNM · NB2 · Efeito acumulado',
      summary: 'Combina a matriz cruzada exposição-defasagem com verossimilhança Binomial Negativa para contagens diárias esparsas.',
      guide: {
        technicalDetails: 'Mantém base cruzada DLNM com nós quantílicos e defasagens automáticas, trocando a distribuição de Poisson para Binomial Negativa (NB2) com HC0.',
        whenToUse: 'Internações diárias por causas mais raras (ex.: empiema J86, IAM em município médio, crises asmáticas graves) com muitos zeros ou variância residual elevada.',
        whenNotToUse: 'Evite adicionar múltiplos termos lineares redundantes junto das colunas de lag para não gerar colinearidade na matriz cruzada.',
        datasusContext: 'Municípios brasileiros de porte pequeno/médio frequentemente têm 0–4 internações respiratórias por dia com surtos sazonais — a NB2 impede superestimação da significância dos lags.',
        pitfalls: 'Verifique sempre se os nomes das colunas estão estritamente na sequência cronológica reversa (`lag0`, `lag1`, `lag2`...) antes de analisar.',
        example: 'Analisar PM₂,₅ de 0 a 7 dias antes da internação para internações cardiovasculares esparsas usando NB2.',
      },
      apply: ({ columns, columnStats, current }) => {
        const outcome = current.outcome || pickColumn(columns, columnStats, RE_COUNT_OUTCOME, { kind: 'numeric', fallbackFirst: true }) || '';
        const lagCols = current.distributedLag?.columns.length ? current.distributedLag.columns : findLagColumns(columns.filter((c) => c.name !== outcome));
        const lastLag = Math.max(2, lagCols.length - 1);
        const midLag = Math.max(1, Math.floor(lastLag / 2));
        return {
          ...current,
          model: 'negative-binomial',
          outcome,
          variance: 'hc0',
          distributedLag: {
            columns: lagCols,
            exposureKnots: 'quantiles',
            lagKnots: [0, midLag, lastLag],
            reference: 'median',
            contrast: 'p90',
          },
          question: withResolvedQuestion(current.question, 'Efeito distribuído não linear com ajuste de sobredispersão (NB2).'),
        };
      },
    },
  ],

  'advanced-cox': [
    {
      id: 'cox-km-decade',
      shortLabel: 'KM + Cox (idade ÷10)',
      title: 'Kaplan–Meier + Cox ajustado (idade por década)',
      badge: 'KM · Log-rank · Cox (÷10 anos)',
      summary: 'Gera curvas de Kaplan–Meier com teste log-rank entre grupos e estima Hazard Ratios ajustados interpretando idade por década de vida.',
      guide: {
        technicalDetails: 'Configura modelo de riscos proporcionais de Cox: detecta coluna de tempo não negativa, indicador binário de evento (1 = evento, 0 = censura), define grupo para estratificar as curvas de Kaplan–Meier e aplica divisor `scale = 10` em idade (HR por +10 anos).',
        whenToUse: 'Coortes longitudinais individuais medindo tempo até desfecho clínico (óbito hospitalar/pós-alta, reinternação em 30/90 dias, falha de enxerto, início de tratamento oncológico após diagnóstico no PAINEL-Oncologia/SIH/SIM).',
        whenNotToUse: 'NÃO use Cox simples quando eventos competitivos forem muito frequentes (ex.: óbito por outras causas impedindo reinternação sem modelo de risco competitivo Fine–Gray — reporte como censura crítica com ressalva!), nem quando as curvas de Kaplan–Meier se cruzarem abruptamente (violação grave de riscos proporcionais!).',
        datasusContext: 'No PAINEL-Oncologia / APAC / SIH-SIM (linkage de tempo até início de tratamento ou óbito após alta hospitalar), o indicador 0 representa censura administrativa no fim da janela ou perda de seguimento — jamais descarte os censurados ou trate tempo até censura como evento!',
        pitfalls: 'Atenção extrema ao viés de tempo imortal (*immortal time bias*): a origem do relógio (`Tempo = 0`, ex.: data do diagnóstico ou alta) precisa ser a mesma para expostos e não expostos. Se as curvas KM cruzarem no início vs fim, o HR único é apenas uma média ponderada no tempo.',
        example: 'Comparar tempo até óbito/reinternação (dias desde a alta) entre exposição cirúrgica ou protocolo A vs B (Kaplan–Meier + log-rank), ajustando o HR pela idade a cada 10 anos.',
      },
      apply: ({ columns, columnStats, current }) => {
        const outcome = current.outcome
          || pickColumn(columns, columnStats, RE_BINARY_OUTCOME, { kind: 'numeric', requireBinary01: true })
          || '';
        const time = current.survival?.time
          || pickColumn(columns, columnStats, RE_SURVIVAL_TIME, { kind: 'numeric', exclude: [outcome] })
          || '';
        const group = current.survival?.group
          || pickColumn(columns, columnStats, [/grupo|exposicao|trat|estagio|sexo|tipo|diag/], { exclude: [outcome, time], requireVariation: true });
        const predictors = resolveStandardPredictors(columns, columnStats, [outcome, time], { scaleNumericBy: 10 });
        return {
          ...current,
          model: 'cox',
          outcome,
          variance: 'model',
          survival: {
            time,
            origin: current.survival?.origin?.trim() || 'Início do seguimento / alta',
            unit: current.survival?.unit?.trim() || 'dias',
            group,
          },
          predictors,
          question: withResolvedQuestion(current.question, 'Curvas de Kaplan–Meier, teste log-rank e modelo de Cox ajustado por década etária.'),
        };
      },
    },
    {
      id: 'cox-unadjusted-km',
      shortLabel: 'KM descritiva + Cox bruto',
      title: 'Sobrevida comparativa entre grupos (KM + Log-rank)',
      badge: 'KM · Log-rank · Cox univariado',
      summary: 'Foca na comparação direta das curvas de sobrevivência (Kaplan–Meier e log-rank) usando apenas o grupo principal como preditor no Cox.',
      guide: {
        technicalDetails: 'Mantém exclusivamente a variável de agrupamento categórico como preditor do modelo de Cox e eixo de estratificação das curvas Kaplan–Meier, sem ajustes contínuos adicionais.',
        whenToUse: 'Análise exploratória de sobrevida entre 2–4 categorias clínicas (estadiamento I vs II vs III, sexo, presença de comorbidade, faixa etária), ensaios clínicos randomizados bem balanceados ou etapa descritiva inicial de coorte.',
        whenNotToUse: 'Em dados observacionais do SIH/SIM/SINAN com forte desequilíbrio basal (ex.: pacientes do grupo A são 20 anos mais velhos que o grupo B) — o log-rank bruto e HR não ajustado ficam gravemente confundidos pela idade.',
        datasusContext: 'Permite verificar visualmente medianas de tempo (ex.: regra da Lei dos 60 Dias em oncologia no SUS, ou janela crítica de 30 dias pós-IAM/AVC) e checar paralelismo das curvas antes de adicionar covariáveis.',
        pitfalls: 'Observe o painel de “Pessoas em risco ao longo do tempo” — quedas bruscas no número em risco no final da curva produzem degraus enganosos e IC95% muito largos na cauda direita.',
        example: 'Comparar tempo até início de tratamento (dias do diagnóstico) por estádio clínico usando Kaplan–Meier e log-rank.',
      },
      apply: ({ columns, columnStats, current }) => {
        const outcome = current.outcome
          || pickColumn(columns, columnStats, RE_BINARY_OUTCOME, { kind: 'numeric', requireBinary01: true })
          || '';
        const time = current.survival?.time
          || pickColumn(columns, columnStats, RE_SURVIVAL_TIME, { kind: 'numeric', exclude: [outcome] })
          || '';
        const group = current.survival?.group
          || pickColumn(columns, columnStats, [/grupo|exposicao|trat|estagio|sexo|tipo/], { exclude: [outcome, time], requireVariation: true });
        const groupCol = group ? columns.find((c) => c.name === group) : undefined;
        return {
          ...current,
          model: 'cox',
          outcome,
          variance: 'model',
          survival: {
            time,
            origin: current.survival?.origin?.trim() || 'Data do diagnóstico',
            unit: current.survival?.unit?.trim() || 'dias',
            group,
          },
          predictors: groupCol
            ? [{ column: groupCol.name, kind: 'categorical', role: 'exposure' }]
            : [],
          interactions: [],
          question: withResolvedQuestion(current.question, 'Comparação das curvas de Kaplan–Meier e risco relativo instantâneo entre grupos.'),
        };
      },
    },
    {
      id: 'cox-nonlinear-age',
      shortLabel: 'Cox + Spline etária',
      title: 'Modelo de Cox com spline cúbica em variável contínua',
      badge: 'Cox · Spline cúbica restrita · KM',
      summary: 'Avalia efeito não linear da idade ou escore clínico sobre o risco instantâneo (HR) mantendo estratificação do Kaplan–Meier no grupo.',
      guide: {
        technicalDetails: 'Aplica spline cúbica restrita (3 nós internos no intervalo observado) no primeiro preditor numérico (priorizando idade quando presente) enquanto mantém a exposição/grupo categórico nas curvas KM.',
        whenToUse: 'Quando o efeito da idade ou tempo de permanência prévio sobre a mortalidade pós-alta acelera exponencialmente após os 60–70 anos ou segue formato em U (neonatos e idosos).',
        whenNotToUse: 'Com poucos eventos (< 40 eventos observados = 1), ajustar spline + grupo gera instabilidade na verossimilhança parcial de Cox (separação / convergência difícil).',
        datasusContext: 'No seguimento pós-internação SIH-SIM, o risco de óbito aos 90 dias cresce devagar dos 20 aos 55 anos e dispara após os 70 — forçar termo linear único distorce resíduos e previsões.',
        pitfalls: 'Consulte o gráfico da spline nos resultados (referência = mediana observada onde HR = 1) e garanta que nenhuma interação inclua a variável com spline.',
        example: 'Estimar curvas KM por procedimento cirúrgico ajustando o efeito não linear da idade por splines cúbicas no modelo de Cox.',
      },
      apply: ({ columns, columnStats, current }) => {
        const outcome = current.outcome
          || pickColumn(columns, columnStats, RE_BINARY_OUTCOME, { kind: 'numeric', requireBinary01: true })
          || '';
        const time = current.survival?.time
          || pickColumn(columns, columnStats, RE_SURVIVAL_TIME, { kind: 'numeric', exclude: [outcome] })
          || '';
        const group = current.survival?.group
          || pickColumn(columns, columnStats, [/grupo|exposicao|trat|estagio|sexo/], { exclude: [outcome, time], requireVariation: true });
        const ageOrNum =
          pickColumn(columns, columnStats, RE_AGE, { kind: 'numeric', exclude: [outcome, time, group], requireVariation: true })
          ?? pickColumn(columns, columnStats, [/.*/], { kind: 'numeric', exclude: [outcome, time, group], requireVariation: true });

        const predictors: Predictor[] = [];
        if (group) predictors.push({ column: group, kind: 'categorical', role: 'exposure' });
        if (ageOrNum) {
          const spline = buildSafeSpline(ageOrNum, columnStats);
          predictors.push(
            spline
              ? { column: ageOrNum, kind: 'numeric', role: group ? 'adjustment' : 'exposure', spline }
              : { column: ageOrNum, kind: 'numeric', role: group ? 'adjustment' : 'exposure', scale: 10 },
          );
        }
        return {
          ...current,
          model: 'cox',
          outcome,
          variance: 'model',
          survival: {
            time,
            origin: current.survival?.origin?.trim() || 'Início do acompanhamento',
            unit: current.survival?.unit?.trim() || 'dias',
            group,
          },
          predictors,
          interactions: [],
          question: withResolvedQuestion(current.question, 'Modelo de Cox com curva de risco não linear por spline cúbica e estratificação KM.'),
        };
      },
    },
  ],

  'advanced-prais': [
    {
      id: 'prais-rate-log',
      shortLabel: 'VPA% de taxas (log · 100k)',
      title: 'Prais–Winsten em taxas por 100 mil (Variação Percentual Anual)',
      badge: 'Prais · Escala log · Taxa × 100.000',
      summary: 'Padrão ouro da literatura brasileira em séries anuais do DATASUS: calcula a APC / VPA% anual com correção de autocorrelação AR(1).',
      guide: {
        technicalDetails: 'Configura método `prais` com escala logarítmica (`scale = "log"`), multiplicador populacional `100000` (quando há coluna de população/denominador) e regressão iterativa AR(1) por grupo/UF para produzir Variação Percentual Anual (APC/VPA%) e IC95%.',
        whenToUse: 'Séries anuais consecutivas (≥ 7–8 anos) de taxas de mortalidade, incidência ou internação por UF, região ou Brasil no SIM/SIH/SINAN, classificando tendências em crescente, decrescente ou estacionária.',
        whenNotToUse: 'NÃO use na escala `log` se alguma série anual contiver TAXA = 0 (o log de zero não existe — alterne para escala `original` ou agregue pequenos municípios por região de saúde). NÃO use se houver lacunas de anos pulados sem preencher.',
        datasusContext: 'Metodologia consagrada nos artigos epidemiológicos brasileiros (Antunes & Cardoso, *Epidemiologia e Serviços de Saúde*, 2015) para séries anuais do SIM e SIH por UF ou macrorregião.',
        pitfalls: 'Prais–Winsten assume tendência MONOTÔNICA linear na escala log durante todo o período! Se a série sobe entre 2010–2016 e despenca entre 2017–2023, a linha única resulta falsamente “estacionária” — sempre inspecione o gráfico temporal.',
        example: 'Analisar VPA% da taxa de mortalidade por 100 mil habitantes por UF de 2014 a 2023 classificando quais estados têm tendência crescente ou estacionária.',
      },
      apply: ({ columns, columnStats, current }) => {
        const outcome = current.outcome || pickColumn(columns, columnStats, RE_COUNT_OUTCOME, { kind: 'numeric', fallbackFirst: true }) || '';
        const x = current.summary?.x || pickColumn(columns, columnStats, RE_TIME_YEAR, { kind: 'numeric', exclude: [outcome] });
        const group = current.summary?.group || pickColumn(columns, columnStats, [/uf|regiao|pais|grupo|codmun/], { exclude: [outcome, x], requireVariation: true });
        const denominator = pickColumn(columns, columnStats, RE_OFFSET, { kind: 'numeric', exclude: [outcome, x, group], requirePositive: true });
        return {
          ...current,
          model: 'summary',
          outcome,
          summary: {
            ...(current.summary ?? { method: 'prais' }),
            method: 'prais',
            x,
            group,
            denominator,
            multiplier: denominator ? 100000 : undefined,
            scale: undefined,
          },
          question: withResolvedQuestion(current.question, 'Tendência temporal anual (VPA%) com correção AR(1) de Prais–Winsten por unidade/UF.'),
        };
      },
    },
    {
      id: 'prais-original-zero-safe',
      shortLabel: 'Mudança absoluta (aceita zeros)',
      title: 'Prais–Winsten em escala original (aceita zeros)',
      badge: 'Prais · Escala original · Variação anual',
      summary: 'Estima variação anual absoluta por período (Δ/ano), segura quando existem anos ou estados com contagem zero.',
      guide: {
        technicalDetails: 'Define `scale = "original"` (regressão AR(1) sobre taxa/valor bruto sem logaritmo), usando multiplicador 100.000 se houver denominador.',
        whenToUse: 'Quando a base apresenta zeros legítimos em agravos raros/regionais (ex.: óbitos por causa específica em estados menores como RR/AP/AC) ou quando o indicador já é uma taxa padronizada / proporção percentual (0–100%).',
        whenNotToUse: 'Quando taxas variam por ordens de grandeza diferentes ao longo do tempo e variação relativa (% ao ano) é comparativamente mais justa entre UFs com patamares basais distintos.',
        datasusContext: 'Agravos de notificação compulsória rara no SINAN ou causas externas/maternas por UF pequena contêm zeros reais que impediriam `scale = "log"`.',
        pitfalls: 'Em escala original, uma mudança média de +2 casos/100 mil representa 50% de alta em uma UF com base 4, mas apenas 2% em uma UF com base 100.',
        example: 'Analisar variação anual absoluta da proporção de partos cesáreos (ou agravos com zeros) por UF sem perder observações.',
      },
      apply: ({ columns, columnStats, current }) => {
        const outcome = current.outcome || pickColumn(columns, columnStats, RE_COUNT_OUTCOME, { kind: 'numeric', fallbackFirst: true }) || '';
        const x = current.summary?.x || pickColumn(columns, columnStats, RE_TIME_YEAR, { kind: 'numeric', exclude: [outcome] });
        const group = current.summary?.group || pickColumn(columns, columnStats, [/uf|regiao|pais|grupo/], { exclude: [outcome, x], requireVariation: true });
        const denominator = pickColumn(columns, columnStats, RE_OFFSET, { kind: 'numeric', exclude: [outcome, x, group], requirePositive: true });
        return {
          ...current,
          model: 'summary',
          outcome,
          summary: {
            ...(current.summary ?? { method: 'prais' }),
            method: 'prais',
            x,
            group,
            denominator,
            multiplier: denominator ? 100000 : undefined,
            scale: 'original',
          },
          question: withResolvedQuestion(current.question, 'Tendência temporal anual absoluta (escala original compatível com zeros) por grupo.'),
        };
      },
    },
    {
      id: 'prais-per-1000',
      shortLabel: 'Taxa infantil / × 1.000',
      title: 'Prais–Winsten com taxa por 1.000 (SINASC / NV)',
      badge: 'Prais · Escala log · Taxa × 1.000',
      summary: 'Ajusta multiplicador para 1.000 (padrão internacional de mortalidade infantil, neonatal e materna por nascidos vivos).',
      guide: {
        technicalDetails: 'Configura escala logarítmica com `multiplier = 1000` (quando há coluna denominadora de nascidos vivos / internações).',
        whenToUse: 'Taxas expressas tradicionalmente por 1.000 nascidos vivos (SINASC + SIM: TMI, mortalidade neonatal precoce/tardia, pós-neonatal) ou por 1.000 internações.',
        whenNotToUse: 'Não aplique ×1.000 se o denominador for população geral em estudos de câncer/mortalidade adulta (padrão é ×100.000).',
        datasusContext: 'No cálculo da Taxa de Mortalidade Infantil (SIM ÷ SINASC), o padrão universal da OMS/MS é óbitos menores de 1 ano por 1.000 nascidos vivos.',
        pitfalls: 'Certifique-se de que a variável de desfecho seja contagem bruta de óbitos e o denominador seja nascidos vivos — nunca multiplique uma taxa que já veio previamente calculada por 1.000!',
        example: 'Calcular a tendência anual (VPA%) da mortalidade neonatal (óbitos < 28 dias / nascidos vivos × 1.000) por UF.',
      },
      apply: ({ columns, columnStats, current }) => {
        const outcome = current.outcome || pickColumn(columns, columnStats, RE_COUNT_OUTCOME, { kind: 'numeric', fallbackFirst: true }) || '';
        const x = current.summary?.x || pickColumn(columns, columnStats, RE_TIME_YEAR, { kind: 'numeric', exclude: [outcome] });
        const group = current.summary?.group || pickColumn(columns, columnStats, [/uf|regiao|pais|grupo/], { exclude: [outcome, x], requireVariation: true });
        const denominator = pickColumn(columns, columnStats, RE_OFFSET, { kind: 'numeric', exclude: [outcome, x, group], requirePositive: true });
        return {
          ...current,
          model: 'summary',
          outcome,
          summary: {
            ...(current.summary ?? { method: 'prais' }),
            method: 'prais',
            x,
            group,
            denominator,
            multiplier: denominator ? 1000 : undefined,
            scale: undefined,
          },
          question: withResolvedQuestion(current.question, 'Tendência anual (VPA%) com taxa expressa por 1.000 no denominador.'),
        };
      },
    },
  ],

  'advanced-loess': [
    {
      id: 'loess-balanced-ecologic',
      shortLabel: 'Curva padrão (span 0,75)',
      title: 'LOESS exploratório ecológico (span 0,75 · 999 bootstraps)',
      badge: 'LOESS · Span 0,75 · 999 bootstraps',
      summary: 'Configuração clássica balanceada para comparar o valor observado de um país, UF ou município contra a curva esperada para seu nível socioeconômico.',
      guide: {
        technicalDetails: 'Ajusta regressão polinomial ponderada local com fração de vizinhos `span = 0,75` (75% mais próximos ponderados tricubicamente) e estima o intervalo de confiança no resíduo da unidade-alvo via `999` reamostragens bootstrap.',
        whenToUse: 'Estudos ecológicos descritivos/exploratórios (IDH × mortalidade entre países, PIB/IVS/cobertura APS × taxa de internação/cirurgia por UF ou região de saúde) com n ≈ 20 a 150 unidades.',
        whenNotToUse: 'NÃO use com amostras minúsculas (< 12 unidades) porque vizinhos locais se esgotam rapidamente e o bootstrap oscila. NÃO trate o resíduo do LOESS como relação causal isolada de outros confundidores geográficos ou etários!',
        datasusContext: 'Muito usado para avaliar se a taxa observada do Brasil ou de uma UF específica (ex.: BA, SP, AM) está significativamente acima ou abaixo do esperado pelo seu IDH/PIB/cobertura frente ao restante das unidades do país ou mundo.',
        pitfalls: 'Quando há múltiplos anos para o mesmo território, escolha o `Ano de referência` corretamente para não misturar observações de anos distintos da mesma unidade como se fossem independentes.',
        example: 'Comparar mortalidade observada do Brasil vs esperada para o seu IDH entre 24 países em 2021 (span 0,75, 999 bootstraps).',
      },
      apply: ({ columns, columnStats, current }) => {
        const outcome = current.outcome || pickColumn(columns, columnStats, RE_CONTINUOUS_OUTCOME, { kind: 'numeric', fallbackFirst: true }) || '';
        const x = current.summary?.x || pickColumn(columns, columnStats, RE_CONTINUOUS_X, { kind: 'numeric', exclude: [outcome], fallbackFirst: true });
        const group = current.summary?.group || pickColumn(columns, columnStats, RE_GEO_OR_GROUP, { exclude: [outcome, x], requireVariation: true });
        const time = current.summary?.time || pickColumn(columns, columnStats, RE_TIME_YEAR, { exclude: [outcome, x, group] });
        return {
          ...current,
          model: 'summary',
          outcome,
          summary: {
            ...(current.summary ?? { method: 'loess' }),
            method: 'loess',
            group,
            x,
            time,
            span: 0.75,
            replicates: 999,
            seed: current.summary?.seed ?? 2027,
          },
          question: withResolvedQuestion(current.question, 'Curva suavizada LOESS (span 0,75) com resíduo e IC bootstrap para unidade de referência.'),
        };
      },
    },
    {
      id: 'loess-local-detail',
      shortLabel: 'Alta resolução (span 0,50)',
      title: 'LOESS local sensível a inflexões (span 0,50)',
      badge: 'LOESS · Span 0,50 · 999 bootstraps',
      summary: 'Janela menor (50% dos vizinhos) para revelar degraus ou mudanças rápidas ao longo de grande volume de municípios/regiões.',
      guide: {
        technicalDetails: 'Reduz `span` para `0,50`, aumentando flexibilidade local da curva sem suavizar em excesso inflexões regionais.',
        whenToUse: 'Bases com ≥ 50–500 unidades (ex.: todas as 450 Regiões de Saúde ou municípios de um estado brasileiro) onde existe quebra acentuada entre municípios de baixíssimo IDH-M e médios.',
        whenNotToUse: 'NÃO use em análises com menos de 30 unidades (ex.: apenas 27 UFs — `span 0,50` torna a curva ondulada seguindo outliers individuais!).',
        datasusContext: 'Em análises municipais do Atlas do Desenvolvimento Humano + SIM/SIH dentro de um grande estado (MG, BA, SP), um span menor capta melhor gradientes entre o semiárido/interior e regiões metropolitanas.',
        pitfalls: 'Quanto menor o `span`, maior a variância da curva nas bordas (primeiro e último decil de IDH/renda).',
        example: 'Analisar 200+ regiões/municípios comparando mortalidade precoce × cobertura APS mantendo resolução local.',
      },
      apply: ({ columns, columnStats, current }) => {
        const outcome = current.outcome || pickColumn(columns, columnStats, RE_CONTINUOUS_OUTCOME, { kind: 'numeric', fallbackFirst: true }) || '';
        const x = current.summary?.x || pickColumn(columns, columnStats, RE_CONTINUOUS_X, { kind: 'numeric', exclude: [outcome], fallbackFirst: true });
        const group = current.summary?.group || pickColumn(columns, columnStats, RE_GEO_OR_GROUP, { exclude: [outcome, x], requireVariation: true });
        const time = current.summary?.time || pickColumn(columns, columnStats, RE_TIME_YEAR, { exclude: [outcome, x, group] });
        return {
          ...current,
          model: 'summary',
          outcome,
          summary: {
            ...(current.summary ?? { method: 'loess' }),
            method: 'loess',
            group,
            x,
            time,
            span: 0.5,
            replicates: 999,
            seed: current.summary?.seed ?? 2027,
          },
          question: withResolvedQuestion(current.question, 'Curva LOESS de alta resolução local (span 0,50) em grande amostra territorial.'),
        };
      },
    },
    {
      id: 'loess-conservative-small',
      shortLabel: 'Suavização ampla (span 0,90)',
      title: 'LOESS conservador para poucas unidades (span 0,90)',
      badge: 'LOESS · Span 0,90 · 1499 bootstraps',
      summary: 'Fração ampla (90% dos vizinhos) e maior replicação bootstrap para evitar oscilações artificiais com apenas 15–30 UFs ou países.',
      guide: {
        technicalDetails: 'Aumenta `span` para `0,90` e `replicates` para `1499`, estabilizando fortemente tanto a curva esperada quanto os percentis extremos do intervalo de confiança.',
        whenToUse: 'Comparação interestadual brasileira (máximo 27 UFs!), sub-grupos continentais ou listas enxutas de países (n = 15–30) onde há outliers extremos.',
        whenNotToUse: 'Evite quando suspeitar de mudança de trajetória muito estreita e localizada no meio do eixo X — `0,90` tende a linearizar demais.',
        datasusContext: 'Ideal para comparar um estado específico (ex.: BA ou PE) contra a curva das 27 Unidades Federativas do Brasil no DATASUS/IBGE.',
        pitfalls: 'Mesmo com 1.499 repetições bootstrap, intervalos próximos das pontas (UFs com menor/maior IDH como MA/DF) continuam naturalmente largos pelo menor número de vizinhos bilaterais.',
        example: 'Avaliar desempenho esperado das 27 UFs brasileiras em indicador hospitalar segundo renda estadual média.',
      },
      apply: ({ columns, columnStats, current }) => {
        const outcome = current.outcome || pickColumn(columns, columnStats, RE_CONTINUOUS_OUTCOME, { kind: 'numeric', fallbackFirst: true }) || '';
        const x = current.summary?.x || pickColumn(columns, columnStats, RE_CONTINUOUS_X, { kind: 'numeric', exclude: [outcome], fallbackFirst: true });
        const group = current.summary?.group || pickColumn(columns, columnStats, RE_GEO_OR_GROUP, { exclude: [outcome, x], requireVariation: true });
        const time = current.summary?.time || pickColumn(columns, columnStats, RE_TIME_YEAR, { exclude: [outcome, x, group] });
        return {
          ...current,
          model: 'summary',
          outcome,
          summary: {
            ...(current.summary ?? { method: 'loess' }),
            method: 'loess',
            group,
            x,
            time,
            span: 0.9,
            replicates: 1499,
            seed: current.summary?.seed ?? 2027,
          },
          question: withResolvedQuestion(current.question, 'Curva LOESS conservadora (span 0,90) para poucas unidades territoriais.'),
        };
      },
    },
  ],

  'advanced-concentration': [
    {
      id: 'conc-supply-inequality',
      shortLabel: 'Desigualdade territorial (Gini/HHI)',
      title: 'Desigualdade de oferta assistencial (Gini, HHI e Lorenz)',
      badge: 'Lorenz · Gini · HHI · Territorial',
      summary: 'Mede quanto de cirurgias, leitos ou atendimentos se concentra em poucas UFs ou regiões de saúde usando uma linha por território.',
      guide: {
        technicalDetails: 'Vincula identificador único territorial (`group`) e desfecho não negativo (`outcome`) para traçar a Curva de Lorenz acumulativa e calcular Gini (0 = igualdade perfeita, 1 = monopólio) e Índice Herfindahl-Hirschman (HHI em escala 0–10.000 ou 0–1).',
        whenToUse: 'Diagnóstico de iniquidade regional na distribuição de oferta cirúrgica, leitos de UTI, equipamentos CNES (ressonância/tomógrafos) ou produção ambulatorial de alta complexidade entre UFs ou Regiões de Saúde.',
        whenNotToUse: 'NÃO use se houver várias linhas para o mesmo município/ano misturados na tabela sem filtrar um único ano/recorte (Gini exige 1 observação única por unidade!). NÃO aplique em variáveis negativas.',
        datasusContext: 'No planejamento de redes do SUS (CIR/CIB), mostra quantos % dos municípios concentram 80% da oferta cirúrgica — complementa diretamente mapas de acesso ao SUS (CNES + SIA/SIH).',
        pitfalls: 'Gini bruto sobre volumes absolutos confunde concentração populacional com concentração *assistencial*. Para medir desigualdade de acesso real, passe a *taxa por 100 mil habitantes* ou *razão cirurgias/leitos* como desfecho, ou use filtros temporais.',
        example: 'Analisar desigualdade estadual ou regional de cirurgias eletivas ou leitos de UTI em 2023 (1 linha por Região de Saúde).',
      },
      apply: ({ columns, columnStats, current }) => {
        const outcome = current.outcome || pickColumn(columns, columnStats, RE_COUNT_OUTCOME, { kind: 'numeric', fallbackFirst: true }) || '';
        const group = current.summary?.group || pickColumn(columns, columnStats, RE_CLUSTER, { exclude: [outcome], requireVariation: true });
        return {
          ...current,
          model: 'summary',
          outcome,
          summary: {
            ...(current.summary ?? { method: 'concentration' }),
            method: 'concentration',
            group,
          },
          question: withResolvedQuestion(current.question, 'Medição da desigualdade e concentração territorial (Gini, HHI e curva de Lorenz).'),
        };
      },
    },
    {
      id: 'conc-hospital-market',
      shortLabel: 'Concentração por CNES',
      title: 'Concentração da produção por estabelecimento (CNES)',
      badge: 'HHI · Monopólio/Concentração CNES',
      summary: 'Avalia dependência da rede em poucos hospitais prestadores via Índice de Herfindahl–Hirschman (HHI).',
      guide: {
        technicalDetails: 'Prioriza identificador institucional (`cnes`/`hospital`) para medir a parcela do volume assistencial concentrada nos maiores prestadores.',
        whenToUse: 'Auditoria da rede hospitalar regional: identificar se a média/alta complexidade (ex.: cirurgias cardiovasculares, parto de alto risco) depende de 1–2 hospitais monopolistas (HHI > 2.500).',
        whenNotToUse: 'Não misture estabelecimentos inativos/com produção zerada em massa se o objetivo for medir apenas competição entre ofertantes ativos (filtre produção > 0 se pertinente), nem misture anos diferentes na mesma tabela.',
        datasusContext: 'O HHI é padrão internacional para avaliação de vulnerabilidade e dependência assistencial da rede CNES-SIH: alta concentração indica risco crítico de desassistência caso um único prestador feche ou suspenda contrato SUS.',
        pitfalls: 'HHI próximo de 1 (ou 10.000) com apenas 3 hospitais reflete naturalmente baixa oferta instalada; interprete junto à curva de Lorenz e número N de prestadores.',
        example: 'Avaliar concentração da produção de hemodiálise ou cirurgias oncológicas entre estabelecimentos CNES de uma macrorregião.',
      },
      apply: ({ columns, columnStats, current }) => {
        const outcome = current.outcome || pickColumn(columns, columnStats, RE_COUNT_OUTCOME, { kind: 'numeric', fallbackFirst: true }) || '';
        const group = current.summary?.group || pickColumn(columns, columnStats, [/cnes|hosp|estab|uf|codmun/], { exclude: [outcome], requireVariation: true });
        return {
          ...current,
          model: 'summary',
          outcome,
          summary: {
            ...(current.summary ?? { method: 'concentration' }),
            method: 'concentration',
            group,
          },
          question: withResolvedQuestion(current.question, 'Concentração da produção assistencial entre estabelecimentos de saúde (HHI e Gini).'),
        };
      },
    },
  ],

  'advanced-moran': [
    {
      id: 'moran-exact-999',
      shortLabel: 'Moran padrão (999 perm.)',
      title: 'Autocorrelação espacial global e local LISA (999 permutações)',
      badge: 'Moran I + LISA (BH-FDR) · 999 perm.',
      summary: 'Testa agrupamentos regionais (clusters Alto-Alto e Baixo-Baixo) via I de Moran global e índices locais com correção de múltiplos testes.',
      guide: {
        technicalDetails: 'Define `permutations = 999` com semente fixa (`seed = 2027`), calculando I de Moran Global e clusters LISA locais com ajuste de taxa de falsas descobertas (Benjamini–Hochberg) usando a matriz JSON de vizinhança espacial.',
        whenToUse: 'Identificar vazios assistenciais contínuos (Baixo-Baixo) ou polos/surtos regionalizados (Alto-Alto) em malhas de UFs, Regiões de Saúde ou municípios contíguos do IBGE.',
        whenNotToUse: 'NÃO use sem arquivo de vizinhança simétrica correspondente aos mesmos códigos da tabela; NUNCA rode Moran sobre contagens brutas sem ajustar pela população (taxas/taxas bayesianas), ou apenas detectará “clusters de grandes capitais populosas”!',
        datasusContext: 'Fundamental em geoprocessamento no SUS: exige que o identificador da base casa exatamente com as chaves do JSON de vizinhança (sigla da UF, `codmun6` ou código da CIR), preservando simetria bidirecional e tratando ilhas adequadamente.',
        pitfalls: 'Em testes LISA com centenas de municípios, p-valores locais brutos geram dezenas de falsos clusters por multiplicidade; utilize os p-valores corrigidos (FDR) já entregues nos resultados.',
        example: 'Detectar agrupamentos Alto-Alto e Baixo-Baixo na oferta cirúrgica por região/UF usando vizinhança IBGE validada.',
      },
      apply: ({ columns, columnStats, current }) => {
        const outcome = current.outcome || pickColumn(columns, columnStats, RE_CONTINUOUS_OUTCOME, { kind: 'numeric', fallbackFirst: true }) || '';
        const group = current.summary?.group || pickColumn(columns, columnStats, [/uf|codmun|regiao|ibge/], { exclude: [outcome], requireVariation: true });
        return {
          ...current,
          model: 'summary',
          outcome,
          summary: {
            ...(current.summary ?? { method: 'moran' }),
            method: 'moran',
            group,
            permutations: 999,
            seed: current.summary?.seed ?? 2027,
          },
          question: withResolvedQuestion(current.question, 'Autocorrelação espacial global (I de Moran) e clusters locais LISA (999 permutações).'),
        };
      },
    },
    {
      id: 'moran-high-precision-4999',
      shortLabel: 'Alta precisão (4.999 perm.)',
      title: 'Moran global e LISA de alta precisão (4.999 permutações)',
      badge: 'Moran + LISA · 4.999 permutações · FDR',
      summary: 'Amplia resolução do p-valor mínimo empírico (até p = 0,0002) reduzindo flutuação estocástica na correção Benjamini–Hochberg.',
      guide: {
        technicalDetails: 'Configura `permutations = 4999`, elevando a precisão dos p-valores locais LISA necessários para sobreviver à correção FDR de Benjamini–Hochberg em grandes malhas municipais.',
        whenToUse: 'Malhas grandes (≥ 50–500 municípios ou todas as 450 Regiões de Saúde do Brasil) para publicação científica exigindo alta precisão em valores-p empíricos.',
        whenNotToUse: 'Para prototipagem rápida em notebooks mais lentos ou em bases pequenas (< 15 áreas) onde 999 permutações já saturam a significância possível.',
        datasusContext: 'Em estudos ecológicos estaduais com 417 municípios da Bahia ou 853 de Minas Gerais, 999 permutações limitam p mínimo a 0,001, o que pode impedir clusters fronteiriços de passarem pelo ajuste FDR de 853 testes.',
        pitfalls: 'Mantenha a mesma `Semente de reamostragem` na receita salva para reprodutibilidade exata em auditoria.',
        example: 'Publicação de análise espacial municipal LISA com rigor estatístico sob múltipla testagem (4.999 permutações).',
      },
      apply: ({ columns, columnStats, current }) => {
        const outcome = current.outcome || pickColumn(columns, columnStats, RE_CONTINUOUS_OUTCOME, { kind: 'numeric', fallbackFirst: true }) || '';
        const group = current.summary?.group || pickColumn(columns, columnStats, [/uf|codmun|regiao|ibge/], { exclude: [outcome], requireVariation: true });
        return {
          ...current,
          model: 'summary',
          outcome,
          summary: {
            ...(current.summary ?? { method: 'moran' }),
            method: 'moran',
            group,
            permutations: 4999,
            seed: current.summary?.seed ?? 2027,
          },
          question: withResolvedQuestion(current.question, 'Autocorrelação espacial global e LISA de alta resolução empírica (4.999 permutações).'),
        };
      },
    },
    {
      id: 'moran-descriptive-fast',
      shortLabel: 'Exploração rápida (0 perm.)',
      title: 'Índices espaciais sem teste de permutação',
      badge: 'Moran descritivo · 0 permutações',
      summary: 'Calcula instantaneamente o I global e os quadrantes LISA (HH, LL, HL, LH) sem executar permutações de Monte Carlo.',
      guide: {
        technicalDetails: 'Define `permutations = 0`, gerando coeficientes locais/globais de imediato sem inferência por Monte Carlo.',
        whenToUse: 'Validação inicial da malha JSON e inspeção rápida dos quadrantes espaciais (vizinhos semelhantes vs discrepantes) em tabelas enormes.',
        whenNotToUse: 'Nunca use p = 0 ou o modo descritivo para declarar clusters estatisticamente significativos sem testar por permutação.',
        datasusContext: 'Útil para verificar se os códigos IBGE do JSON de vizinhança casam 100% com sua tabela SUS antes de rodar 4.999 permutações.',
        pitfalls: 'Sem permutações, áreas discrepantes extremas podem ter I local alto apenas pelo desvio individual, sem evidência estatística de vizinhança.',
        example: 'Conferir cobertura da matriz de vizinhança e quadrantes Alto-Alto / Baixo-Baixo preliminarmente.',
      },
      apply: ({ columns, columnStats, current }) => {
        const outcome = current.outcome || pickColumn(columns, columnStats, RE_CONTINUOUS_OUTCOME, { kind: 'numeric', fallbackFirst: true }) || '';
        const group = current.summary?.group || pickColumn(columns, columnStats, [/uf|codmun|regiao|ibge/], { exclude: [outcome], requireVariation: true });
        return {
          ...current,
          model: 'summary',
          outcome,
          summary: {
            ...(current.summary ?? { method: 'moran' }),
            method: 'moran',
            group,
            permutations: 0,
            seed: current.summary?.seed ?? 2027,
          },
          question: withResolvedQuestion(current.question, 'Diagnóstico descritivo rápido dos quadrantes e I de Moran sem permutações.'),
        };
      },
    },
  ],

  'advanced-propensity': [
    {
      id: 'propensity-institutional-matching',
      shortLabel: 'Pareamento pré-exposição (CNES)',
      title: 'Pareamento por escore de propensão pré-exposição',
      badge: 'Propensity Score · Covariáveis basais · Love plot',
      summary: 'Seleciona apenas covariáveis medidas ANTES da exposição para formar pares comparáveis de hospitais/unidades e conferir o balanceamento (SMD).',
      guide: {
        technicalDetails: 'Estima escore de propensão via regressão logística sobre covariáveis basais (porte, leitos, localização, natureza antes da exposição), pareia hospitais expostos (1) e controles (0) próximos e calcula Diferença de Médias Padronizada (SMD) pré e pós-pareamento.',
        whenToUse: 'Estudos quase-experimentais de avaliação institucional no SUS: comparar hospitais universitários/habilitados ou municípios aderidos a um programa contra controles semelhantes em estrutura basal.',
        whenNotToUse: 'JAMAIS inclua como covariável do escore de propensão uma variável medida DEPOIS da exposição (mediadores ou desfechos — gera viés de colisor!) nem inclua identificadores determinísticos que prevejam 100% a exposição (viola positividade / sobreposição)!',
        datasusContext: 'Use colunas pré-adesão extraídas do CNES em competência anterior (nº de leitos basais, presença prévia de UTI, município capital, esfera jurídica) para comparar letalidade no SIH em competência subsequente.',
        pitfalls: 'Após parear, examine obrigatoriamente o gráfico Dumbbell (“Balanceamento antes e depois”) e o gráfico de “Sobreposição dos escores”: um bom pareamento reduz a maioria das SMDs para < 0,10. Variáveis não medidas (ex.: gravidade dos casos encaminhados) podem persistir como confusão residual.',
        example: 'Comparar letalidade hospitalar entre hospitais universitários (1) e não universitários (0) pareados por `leitos_basais` e `capital`.',
      },
      apply: ({ columns, columnStats, current }) => {
        const outcome = current.outcome || pickColumn(columns, columnStats, [/letalid|taxa|mortal|permanenc|obito|desfecho/], { kind: 'numeric', fallbackFirst: true }) || '';
        const group = current.summary?.group || pickColumn(columns, columnStats, [/hosp|cnes|estab|codmun|unidade/], { exclude: [outcome], requireVariation: true });
        const exposure = current.summary?.x
          || pickColumn(columns, columnStats, [/exposicao|universit|habilit|trat|adesao|programa/], { kind: 'numeric', exclude: [outcome, group], requireBinary01: true })
          || pickColumn(columns, columnStats, [/.*/], { kind: 'numeric', exclude: [outcome, group], requireBinary01: true });
        const excluded = new Set([outcome, group, exposure].filter((v): v is string => !!v));
        const baseline = columns
          .filter((col) => !excluded.has(col.name) && isNumericOrBinary01Column(col, columnStats?.[col.name]) && hasUsableVariation(col, columnStats))
          .slice(0, 6)
          .map((col) => {
            const s = columnStats?.[col.name];
            const isBinary = isBinary01Stats(s);
            return {
              name: col.name,
              kind: (isBinary ? 'binary' : 'numeric') as 'numeric' | 'binary',
              timing: 'pre-exposure' as const,
            };
          });
        return {
          ...current,
          model: 'summary',
          outcome,
          summary: {
            ...(current.summary ?? { method: 'propensity' }),
            method: 'propensity',
            group,
            x: exposure,
            baseline,
          },
          question: withResolvedQuestion(current.question, 'Comparação causal por escore de propensão com verificação de equilíbrio pré-exposição.'),
        };
      },
    },
    {
      id: 'propensity-minimal-porte',
      shortLabel: 'Pareamento enxuto (porte + local)',
      title: 'Pareamento focado em porte estrutural e região',
      badge: 'Propensity · Seleção estrutural enxuta',
      summary: 'Prioriza apenas porte (leitos/capacidade) e indicador geográfico/urbano evitando diluição de pares comuns em amostras moderadas.',
      guide: {
        technicalDetails: 'Filtra a seleção automática para priorizar características estruturais (leitos, porte, capital/metrópole, natureza), reduzindo o risco de sobreajuste do escore de propensão quando o número de hospitais expostos é reduzido.',
        whenToUse: 'Quando há apenas 20 a 60 unidades tratadas (ex.: poucos hospitais habilitados em um estado), onde colocar 10 covariáveis impediria achar pares comparáveis com bom suporte comum.',
        whenNotToUse: 'Não descarte confundidores basais fortes (como perfil etário prévio dos pacientes atendidos) se houver amostra suficiente para incluí-los.',
        datasusContext: 'Hospitais de referência no SUS são majoritariamente de grande porte e concentrados nas capitais; sem parear porte e capital, diferenças de infraestrutura distorcem toda a comparação.',
        pitfalls: 'Menos covariáveis facilitam o equilíbrio das medidas selecionadas, mas deixam potencial confusão residual em variáveis omitidas.',
        example: 'Parear 25 hospitais aderidos apenas por porte basal (leitos) e localização na capital antes de comparar desfecho.',
      },
      apply: ({ columns, columnStats, current }) => {
        const outcome = current.outcome || pickColumn(columns, columnStats, [/letalid|taxa|mortal|permanenc|obito|desfecho/], { kind: 'numeric', fallbackFirst: true }) || '';
        const group = current.summary?.group || pickColumn(columns, columnStats, [/hosp|cnes|estab|codmun/], { exclude: [outcome], requireVariation: true });
        const exposure = current.summary?.x
          || pickColumn(columns, columnStats, [/exposicao|universit|habilit|trat/], { kind: 'numeric', exclude: [outcome, group], requireBinary01: true })
          || pickColumn(columns, columnStats, [/.*/], { kind: 'numeric', exclude: [outcome, group], requireBinary01: true });
        const excluded = new Set([outcome, group, exposure].filter((v): v is string => !!v));
        const structural = columns
          .filter((col) => !excluded.has(col.name) && isNumericOrBinary01Column(col, columnStats?.[col.name]) && hasUsableVariation(col, columnStats))
          .filter((col) => /leito|porte|cap|urban|reg|uti|idade/.test(normalizeCol(col.name)));
        const fallback = structural.length
          ? structural.slice(0, 3)
          : columns.filter((col) => !excluded.has(col.name) && isNumericOrBinary01Column(col, columnStats?.[col.name]) && hasUsableVariation(col, columnStats)).slice(0, 2);
        const baseline = fallback.map((col) => {
          const s = columnStats?.[col.name];
          const isBinary = isBinary01Stats(s);
          return { name: col.name, kind: (isBinary ? 'binary' : 'numeric') as 'numeric' | 'binary', timing: 'pre-exposure' as const };
        });
        return {
          ...current,
          model: 'summary',
          outcome,
          summary: {
            ...(current.summary ?? { method: 'propensity' }),
            method: 'propensity',
            group,
            x: exposure,
            baseline,
          },
          question: withResolvedQuestion(current.question, 'Pareamento estrutural enxuto preservando sobreposição máxima entre unidades.'),
        };
      },
    },
  ],

  'advanced-fisher': [
    {
      id: 'fisher-2x2-small',
      shortLabel: 'Tabela 2 × 2 (Eventos raros)',
      title: 'Teste exato de Fisher 2 × 2 para eventos raros',
      badge: 'Fisher Exato · Pequenas amostras · 2 × 2',
      summary: 'Calcula probabilidade hipergeométrica exata entre dois grupos binários sem depender de aproximação assintótica nem de frequências esperadas ≥ 5.',
      guide: {
        technicalDetails: 'Configura `method = "fisher"` para duas categorias de exposição contra desfecho binário (0/1 ou categoria informada), condicionando exatamente pelas margens da tabela 2 × 2.',
        whenToUse: 'Obrigatório quando alguma célula da tabela 2 × 2 apresenta frequência esperada < 5, amostra total reduzida (ex.: comparação entre dois procedimentos raros em um serviço cirúrgico ou surto localizado) ou zero casos em um dos braços.',
        whenNotToUse: 'NÃO use se o grupo tiver 3 ou mais categorias (exige Qui-quadrado); não use para estimar associação ajustada por confundidores (exige Regressão Logística exata/ajustada).',
        datasusContext: 'Comum ao comparar letalidade de procedimentos raros em único hospital (CNES), eventos adversos pós-vacinais no SINAN ou desfechos cirúrgicos de baixa incidência onde o Qui-quadrado falha nas premissas.',
        pitfalls: 'Por condicionar pelas margens fixas, o teste de Fisher é levemente conservador. Além do p-valor, avalie as diferenças absolutas de proporção e a amplitude dos intervalos.',
        example: 'Comparar ocorrência de óbito (obito = 0/1) entre duas indicações cirúrgicas (Grupo 1 vs Grupo 2) quando há células menores que 5.',
      },
      apply: ({ columns, columnStats, current }) => {
        const outcome = current.outcome
          || pickColumn(columns, columnStats, RE_BINARY_OUTCOME, { kind: 'numeric', requireBinary01: true })
          || pickColumn(columns, columnStats, [/.*/], { kind: 'numeric', requireBinary01: true })
          || '';
        const twoLevelGroup = columns.find((col) => {
          if (col.name === outcome) return false;
          const s = columnStats?.[col.name];
          return s?.exact ? s.distinctCount === 2 : true;
        });
        return {
          ...current,
          model: 'summary',
          outcome,
          summary: {
            ...(current.summary ?? { method: 'fisher' }),
            method: 'fisher',
            group: current.summary?.group || twoLevelGroup?.name,
          },
          question: withResolvedQuestion(current.question, 'Associação exata 2 × 2 em eventos raros ou pequenas amostras (Teste Exato de Fisher).'),
        };
      },
    },
  ],

  'advanced-chi-square': [
    {
      id: 'chi-square-groups',
      shortLabel: 'Contingência R × 2',
      title: 'Qui-quadrado de Pearson em múltiplos grupos (com resíduos)',
      badge: 'Qui-quadrado · Resíduos padronizados',
      summary: 'Compara proporções de um evento binário entre 2 ou mais categorias/regiões/grupos apontando quais células puxam a diferença.',
      guide: {
        technicalDetails: 'Configura `method = "chi-square"` e gera tabela de contagens observadas/esperadas, gráficos de proporções 100% empilhadas e matriz de resíduos padronizados.',
        whenToUse: 'Comparar frequência de desfecho categórico (ex.: uso de UTI, óbito, cura, tipo de parto) entre 3 ou mais grupos (macrorregiões, faixas etárias, naturezas jurídicas hospitalares) com frequências esperadas adequadas.',
        whenNotToUse: 'NÃO use se mais de 20% das células tiverem frequência esperada < 5 ou alguma < 1 (em 2 × 2, migre para Teste Exato de Fisher!). NÃO use para observações pareadas/antes-e-depois no mesmo paciente (exige McNemar).',
        datasusContext: 'Clássico para explorar tabulações brutas do SIH (proporção de internação em UTI por natureza do hospital ou faixa etária) e do SINAN antes de passar à modelagem ajustada (Logística / Poisson).',
        pitfalls: 'Com bases imensas do DATASUS (n > 50.000 AIHs), diferenças mínimas de 0,3% dão p < 0,0001! Nunca confunda significância estatística em amostras massivas com relevância clínica — observe o V de Cramér, proporções por grupo e resíduos padronizados.',
        example: 'Verificar se a proporção de UTI ou óbito difere entre 3 indicações cirúrgicas ou entre macrorregiões do Brasil.',
      },
      apply: ({ columns, columnStats, current }) => {
        const outcome = current.outcome
          || pickColumn(columns, columnStats, RE_BINARY_OUTCOME, { kind: 'numeric', requireBinary01: true })
          || pickColumn(columns, columnStats, [/.*/], { kind: 'numeric', requireBinary01: true })
          || '';
        const group = current.summary?.group || pickColumn(columns, columnStats, RE_GEO_OR_GROUP, { exclude: [outcome], requireVariation: true });
        return {
          ...current,
          model: 'summary',
          outcome,
          summary: {
            ...(current.summary ?? { method: 'chi-square' }),
            method: 'chi-square',
            group,
          },
          question: withResolvedQuestion(current.question, 'Comparação de proporções e contagens do evento entre grupos (Qui-quadrado de Pearson).'),
        };
      },
    },
  ],

  'advanced-kruskal': [
    {
      id: 'kruskal-dunn-skewed',
      shortLabel: 'Não paramétrico (≥ 3 grupos)',
      title: 'Kruskal–Wallis com pós-hoc de Dunn-Holm',
      badge: 'Kruskal–Wallis · Dunn (Holm) · Postos',
      summary: 'Compara variáveis numéricas assimétricas (dias de internação, custo, taxas) entre 3 ou mais grupos independentes sem exigir normalidade.',
      guide: {
        technicalDetails: 'Configura `method = "kruskal"`, aplicando teste H global por postos e comparações múltiplas pareadas de Dunn com ajuste de Holm para erro familiar.',
        whenToUse: 'Desfechos numéricos fortemente assimétricos ou ordinais comparados entre 3+ grupos independentes (ex.: dias de permanência hospitalar em 4 indicações cirúrgicas, custos entre 5 regiões, cobertura entre macrorregiões).',
        whenNotToUse: 'NÃO use para 2 grupos apenas (prefira Mann–Whitney com estimador de Hodges-Lehmann), NÃO use para dados pareados/repetidos no mesmo paciente/município (exige Friedman) e não confunda com comparação de medianas puras se as variâncias/formas das distribuições entre grupos forem radicalmente distintas.',
        datasusContext: 'No SIH-SUS, dias de permanência hospitalar e valor pago por AIH quase sempre violam grosseiramente a normalidade da ANOVA clássica (assimetria positiva severa + outliers de UTI). Kruskal–Wallis + Dunn é a escolha padrão segura.',
        pitfalls: 'Relate mediana e intervalo interquartil (IQR: Q1–Q3) junto ao resultado do Kruskal–Wallis — nunca reporte apenas média ± DP para justificar um teste de postos.',
        example: 'Comparar dias de internação e custos de AIH entre 3+ macrorregiões ou diagnósticos principais CID-10.',
      },
      apply: ({ columns, columnStats, current }) => {
        const outcome = current.outcome || pickColumn(columns, columnStats, RE_CONTINUOUS_OUTCOME, { kind: 'numeric', fallbackFirst: true }) || '';
        const group = current.summary?.group || pickColumn(columns, columnStats, RE_GEO_OR_GROUP, { exclude: [outcome], requireVariation: true });
        return {
          ...current,
          model: 'summary',
          outcome,
          summary: {
            ...(current.summary ?? { method: 'kruskal' }),
            method: 'kruskal',
            group,
          },
          question: withResolvedQuestion(current.question, 'Comparação não paramétrica de distribuições entre múltiplos grupos (Kruskal–Wallis).'),
        };
      },
    },
  ],

  'advanced-mann-whitney': [
    {
      id: 'mw-auto-exact',
      shortLabel: 'Automático (Exato / Normal)',
      title: 'Mann–Whitney U automático com correção de continuidade',
      badge: 'Mann–Whitney · Automático · Correção continuidade',
      summary: 'Seleciona distribuição exata em pequenas amostras sem empates ou aproximação normal ajustada a empates em dados hospitalares.',
      guide: {
        technicalDetails: 'Define `mannWhitneyMethod = "auto"` e `continuity = true`: usa p exato sempre que o tamanho amostral e ausência de empates permitirem, mudando automaticamente para aproximação normal com correção de empates e continuidade caso contrário.',
        whenToUse: 'Comparar duas coortes ou dois procedimentos independentes quanto a permanência hospitalar, custo, idade ou escore não normal.',
        whenNotToUse: 'NÃO use quando o mesmo indivíduo foi medido antes e depois (dados pareados exigem Wilcoxon pareado / dumbbell pareado); NÃO use se a coluna de grupo possuir 3+ níveis (use Kruskal–Wallis).',
        datasusContext: 'Em dias de internação do SIH (variável inteira com muitos valores empatados em 1, 2, 3 dias), a fórmula assintótica com correção para empates garante p-valor preciso mesmo com milhares de empates.',
        pitfalls: 'Se as duas curvas têm mesma mediana mas formas/dispersões opostas, Mann–Whitney ainda pode dar significativo porque testa estocasticidade de postos (probabilidade de um acaso de A superar B).',
        example: 'Comparar tempo de permanência hospitalar (dias) entre pacientes com e sem complicação pós-operatória.',
      },
      apply: ({ columns, columnStats, current }) => {
        const outcome = current.outcome || pickColumn(columns, columnStats, RE_CONTINUOUS_OUTCOME, { kind: 'numeric', fallbackFirst: true }) || '';
        const twoLevel = columns.find((col) => {
          if (col.name === outcome) return false;
          const s = columnStats?.[col.name];
          return s?.exact ? s.distinctCount === 2 : true;
        });
        return {
          ...current,
          model: 'summary',
          outcome,
          summary: {
            ...(current.summary ?? { method: 'mann-whitney' }),
            method: 'mann-whitney',
            group: current.summary?.group || twoLevel?.name,
            mannWhitney: { method: 'auto', continuityCorrection: true },
          },
          question: withResolvedQuestion(current.question, 'Comparação não paramétrica entre dois grupos independentes (Mann–Whitney).'),
        };
      },
    },
    {
      id: 'mw-asymptotic-ties',
      shortLabel: 'Grandes bases / Muitos empates',
      title: 'Mann–Whitney assintótico ajustado para empates no SUS',
      badge: 'Mann–Whitney · Aproximação normal · Empates',
      summary: 'Otimizado para tabelas clínicas ou DATASUS com dezenas/milhares de repetições de valores inteiros (1 dia, 2 dias, etc.).',
      guide: {
        technicalDetails: 'Força `mannWhitneyMethod = "asymptotic"` com ajuste formal de variância para empates e `continuity = true`.',
        whenToUse: 'Grandes coortes do SIH/SINAN ou comparações de variáveis discretas inteiras (idade, contagem de consultas, escore de Apgar 0–10, dias de internação) onde o cálculo exato é inaplicável por muitos empates.',
        whenNotToUse: 'Amostras minúsculas (n < 10 por grupo) sem empates — nesses casos a distribuição exata é superior.',
        datasusContext: 'No SINASC, escore de Apgar no 5º minuto concentra 95% das observações entre notas 8, 9 e 10 (altíssima taxa de empates) — a aproximação com correção de empates evita p enviesados.',
        pitfalls: 'Para amostras muito grandes (n > 5.000), inclua tamanho de efeito (diferença de Hodges-Lehmann / r de posto-bisserial) além do valor p.',
        example: 'Comparar Apgar ou dias de internação em dois grupos com alta frequência de empates inteiros.',
      },
      apply: ({ columns, columnStats, current }) => {
        const outcome = current.outcome || pickColumn(columns, columnStats, RE_CONTINUOUS_OUTCOME, { kind: 'numeric', fallbackFirst: true }) || '';
        const twoLevel = columns.find((col) => {
          if (col.name === outcome) return false;
          const s = columnStats?.[col.name];
          return s?.exact ? s.distinctCount === 2 : true;
        });
        return {
          ...current,
          model: 'summary',
          outcome,
          summary: {
            ...(current.summary ?? { method: 'mann-whitney' }),
            method: 'mann-whitney',
            group: current.summary?.group || twoLevel?.name,
            mannWhitney: { method: 'asymptotic', continuityCorrection: true },
          },
          question: withResolvedQuestion(current.question, 'Mann–Whitney assintótico com tratamento de empates para bases clínicas.'),
        };
      },
    },
  ],

  'advanced-spearman': [
    {
      id: 'spearman-monotonic-overall',
      shortLabel: 'Correlação ecológica (ρ global)',
      title: 'Correlação de Spearman global (associação monotônica)',
      badge: 'Spearman ρ · Postos · Não linear',
      summary: 'Mede associação crescente ou decrescente entre duas métricas contínuas/ordinais sem exigir relação retilínea nem normalidade.',
      guide: {
        technicalDetails: 'Configura `method = "spearman"` correlacionando o posto dos valores da variável explicativa (`x`) com o desfecho (`outcome`), robusto a outliers.',
        whenToUse: 'Exploração inicial entre indicadores de saúde e socioeconômicos (ex.: IDH municipal × taxa de internação CSAP; cobertura de APS × produção de exames; escore de gravidade × dias de permanência).',
        whenNotToUse: 'NÃO detecta relações em formato de U ou V (curvas que sobem depois descem têm ρ próximo de zero mesmo sendo altamente associadas — use LOESS ou Splines!). NUNCA afirma causalidade nem controla confundidores (use regressão).',
        datasusContext: 'Muito usado em painéis transversais municipais/regionais com indicadores assimétricos do DATASUS e IBGE (muitos municípios pequenos gerando outliers extremos que distorcem Pearson).',
        pitfalls: 'Correlação significativa em estudo ecológico por município não prova associação no nível do paciente individual; cheque também o gráfico de dispersão por postos gerado nos resultados.',
        example: 'Avaliar associação monotônica entre cobertura de atenção primária (%) e oferta de cirurgias nas Regiões de Saúde.',
      },
      apply: ({ columns, columnStats, current }) => {
        const outcome = current.outcome || pickColumn(columns, columnStats, RE_CONTINUOUS_OUTCOME, { kind: 'numeric', fallbackFirst: true }) || '';
        const x = current.summary?.x || pickColumn(columns, columnStats, RE_CONTINUOUS_X, { kind: 'numeric', exclude: [outcome], fallbackFirst: true });
        return {
          ...current,
          model: 'summary',
          outcome,
          summary: {
            ...(current.summary ?? { method: 'spearman' }),
            method: 'spearman',
            x,
            group: undefined,
            denominator: undefined,
            multiplier: undefined,
          },
          question: withResolvedQuestion(current.question, 'Correlação monotônica por postos de Spearman entre exposição e desfecho.'),
        };
      },
    },
    {
      id: 'spearman-by-group',
      shortLabel: 'Estratificada por grupo / região',
      title: 'Spearman estratificado por grupo ou macrorregião',
      badge: 'Spearman ρ · Por estrato / região',
      summary: 'Calcula o coeficiente de Spearman separadamente dentro de cada região, sexo ou ano para revelar reversões de tendência (Paradoxo de Simpson).',
      guide: {
        technicalDetails: 'Vincula coluna de estratificação (`group`) em `method = "spearman"` além das variáveis `x` e `outcome`, calculando ρ por grupo e global.',
        whenToUse: 'Para investigar se a correlação observada no país inteiro muda de força ou sinal entre regiões (ex.: Norte vs Sul) ou períodos (antes vs durante pandemia).',
        whenNotToUse: 'Evite estratificar em dezenas de micro-grupos com menos de 5–8 observações por grupo, onde o IC de Spearman perde utilidade.',
        datasusContext: 'No Brasil, correlações nacionais frequentemente mascaram heterogeneidades regionais: cobertura × mortalidade pode ser negativa no Sudeste/Sul e neutra ou positiva onde há melhora simultânea de sub-registro no Norte/Nordeste.',
        pitfalls: 'Compare o sinal de cada estrato no heatmap/gráfico comparativo frente ao resultado global não estratificado.',
        example: 'Avaliar correlação entre IDH e taxa hospitalar separadamente por macrorregião brasileira.',
      },
      apply: ({ columns, columnStats, current }) => {
        const outcome = current.outcome || pickColumn(columns, columnStats, RE_CONTINUOUS_OUTCOME, { kind: 'numeric', fallbackFirst: true }) || '';
        const x = current.summary?.x || pickColumn(columns, columnStats, RE_CONTINUOUS_X, { kind: 'numeric', exclude: [outcome], fallbackFirst: true });
        const group = current.summary?.group || pickColumn(columns, columnStats, RE_GEO_OR_GROUP, { exclude: [outcome, x], requireVariation: true });
        return {
          ...current,
          model: 'summary',
          outcome,
          summary: {
            ...(current.summary ?? { method: 'spearman' }),
            method: 'spearman',
            x,
            group,
          },
          question: withResolvedQuestion(current.question, 'Correlação de Spearman estratificada entre grupos territoriais ou clínicos.'),
        };
      },
    },
  ],

  'advanced-table1': [
    {
      id: 'table1-exposure-groups',
      shortLabel: 'Tabela 1 por exposição',
      title: 'Características da coorte segundo a exposição principal',
      badge: 'Descritivo · n (%), média (DP), mediana [IQR], p e DMP',
      summary: 'Monta a Tabela 1 de artigo comparando os grupos da exposição: idade, sexo, caráter da internação, UTI e demais características, com teste adequado a cada tipo de variável e diferença média padronizada.',
      guide: {
        technicalDetails: 'Configura `method = "table1"` com o grupo de comparação e as variáveis escolhidas. Numéricas: média (DP) e mediana [P25–P75] com Mann–Whitney (2 grupos) ou Kruskal–Wallis. Categóricas: n (%) por coluna com qui-quadrado, ou Fisher exato em 2 × 2 com esperadas < 5. Com dois grupos, calcula a DMP.',
        whenToUse: 'Primeira tabela de qualquer coorte ou estudo transversal com dado individual (internações do SIH, casos do Painel Oncologia), antes dos modelos ajustados, para mostrar quem são os grupos comparados.',
        whenNotToUse: 'Não use a Tabela 1 para concluir efeito da exposição: p de características basais descreve desequilíbrio, não causalidade. Em bases ecológicas (uma linha por município), prefira o resumo por grupo com taxas.',
        datasusContext: 'No SIH/SUS, descreva idade, sexo, urgência (CAR_INT), uso de UTI, região e ano por grupo de exposição; os ausentes aparecem por variável, o que ajuda a reportar a completude de RACA_COR ou de estadiamento.',
        pitfalls: 'Com dezenas de milhares de internações, quase todo p fica abaixo de 0,05; use a DMP (|DMP| ≥ 0,1) para julgar desequilíbrio relevante e não escolha ajustes só pelo p.',
        example: 'Comparar internações por empiema com e sem fístula broncopleural quanto a idade, sexo, urgência, UTI e região.',
      },
      apply: ({ columns, columnStats, current }) => {
        const group = current.summary?.group || pickColumn(columns, columnStats, RE_EXPOSURE_MAIN, { requireVariation: true })
          || pickColumn(columns, columnStats, RE_GEO_OR_GROUP, { requireVariation: true });
        const existing = current.summary?.variables?.filter(({ name }) => name !== group);
        const variables = existing?.length ? existing : columns
          .filter(({ name }) => name !== group)
          .slice(0, 8)
          .map(({ name, kind }) => {
            const stats = columnStats?.[name];
            const binary = Boolean(stats && stats.nonMissing > 0 && stats.binary01Count === stats.nonMissing);
            return { name, kind: kind === 'numeric' && !binary ? 'numeric' as const : 'categorical' as const };
          });
        return {
          ...current,
          model: 'summary',
          outcome: variables[0]?.name ?? '',
          summary: { method: 'table1', group, variables },
          question: withResolvedQuestion(current.question, 'Características da amostra segundo o grupo de exposição (Tabela 1).'),
        };
      },
    },
  ],

  'advanced-describe': [
    {
      id: 'describe-rates-100k',
      shortLabel: 'Taxas brutas × 100.000',
      title: 'Taxas epidemiológicas consolidadas por grupo (× 100.000)',
      badge: 'Descritivo · Taxa exata = ΣEventos / ΣPop × 100k',
      summary: 'Resume os grupos somando eventos e somando denominadores antes de dividir (evita viés de “média de taxas municipais”) e exibe mapas do Brasil/Mundo.',
      guide: {
        technicalDetails: 'Configura `method = "describe"` com `denominator` populacional e `multiplier = 100000`. O algoritmo divide a soma agregada dos eventos pela soma agregada dos denominadores em cada grupo.',
        whenToUse: 'Tabelas epidemiológicas de incidência, internação ou mortalidade agregando municípios para obter taxas por UF, macrorregião, faixa etária ou ano.',
        whenNotToUse: 'JAMAIS faça média aritmética simples de taxas municipais de municípios com 3 mil e 5 milhões de habitantes — use sempre este cálculo ponderado pelo denominador verdadeiro!',
        datasusContext: 'Sempre que a coluna de grupo contiver siglas/nomes de UF (IBGE) ou países, o módulo gera automaticamente o Mapa de Calor do Brasil ou Mapa Mundial interativo em harmonia com a tabela exata!',
        pitfalls: 'Se o desfecho já for uma taxa calculada anteriormente, não adicione denominador populacional de novo — deixe denominador vazio no modo descritivo contínuo.',
        example: 'Calcular taxa agregada de óbitos ou internações por 100 mil habitantes por UF e visualizar no Mapa do Brasil.',
      },
      apply: ({ columns, columnStats, current }) => {
        const outcome = current.outcome || pickColumn(columns, columnStats, RE_COUNT_OUTCOME, { kind: 'numeric', fallbackFirst: true }) || '';
        const group = current.summary?.group || pickColumn(columns, columnStats, RE_GEO_OR_GROUP, { exclude: [outcome], requireVariation: true });
        const denominator = pickColumn(columns, columnStats, RE_OFFSET, { kind: 'numeric', exclude: [outcome, group], requirePositive: true });
        return {
          ...current,
          model: 'summary',
          outcome,
          summary: {
            ...(current.summary ?? { method: 'describe' }),
            method: 'describe',
            group,
            denominator,
            multiplier: denominator ? 100000 : undefined,
          },
          question: withResolvedQuestion(current.question, 'Resumo agregado de taxas por 100 mil habitantes ponderado pelo denominador populacional.'),
        };
      },
    },
    {
      id: 'describe-hospital-stay',
      shortLabel: 'Distribuição clínica (Mediana/IQR)',
      title: 'Resumo clínico de permanência, custo ou indicador por grupo',
      badge: 'Descritivo contínuo · Média, DP, Mediana e IQR',
      summary: 'Calcula médias, desvios-padrão, medianas e quartis sem denominador populacional, gerando boxplots e histogramas comparativos.',
      guide: {
        technicalDetails: 'Limpa `denominator` e `multiplier` para sintetizar diretamente a distribuição observada de variáveis contínuas entre grupos.',
        whenToUse: 'Análise descritiva inicial de idade, dias de permanência, valor de AIH ou taxas já calculadas entre grupos (hospitais, sexos, macrorregiões).',
        whenNotToUse: 'Não use sem denominador quando o desfecho é uma contagem bruta absoluta de eventos em populações diferentes (dará impressão falsa de risco maior em regiões mais populosas).',
        datasusContext: 'Etapa inicial obrigatória antes de testes de hipótese (Tabela 1 em artigos epidemiológicos): inspecione assimetria comparando Média vs Mediana e visualizando os boxplots gerados.',
        pitfalls: 'Diferença grande entre Média e Mediana indica forte assimetria — use Mediana (IQR) e testes não paramétricos nas comparações seguintes.',
        example: 'Descrever distribuição de permanência hospitalar (dias) por macrorregião ou tipo de admissão.',
      },
      apply: ({ columns, columnStats, current }) => {
        const outcome = current.outcome || pickColumn(columns, columnStats, RE_CONTINUOUS_OUTCOME, { kind: 'numeric', fallbackFirst: true }) || '';
        const group = current.summary?.group || pickColumn(columns, columnStats, RE_GEO_OR_GROUP, { exclude: [outcome], requireVariation: true });
        return {
          ...current,
          model: 'summary',
          outcome,
          summary: {
            ...(current.summary ?? { method: 'describe' }),
            method: 'describe',
            group,
            denominator: undefined,
            multiplier: undefined,
          },
          question: withResolvedQuestion(current.question, 'Descrição estatística da distribuição clínica (média, DP, mediana, IQR) por grupo.'),
        };
      },
    },
  ],
};

export function presetsForTest(testId: AdvancedTestId): readonly AdvancedPresetDefinition[] {
  return ADVANCED_PRESETS_BY_TEST[testId];
}
