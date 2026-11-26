import type { DatasetColumn } from '@/features/advanced-analysis/dataset';
import type { AnalysisRecipe } from '@/features/advanced-analysis/recipe';
import type { AdvancedTestId } from '@/features/tests/advanced/registry';
import { formatCidTag, type StudyContext } from './studyContext';

const KNOWN_COLUMN_LABELS: Record<string, string> = {
  uf: 'UF',
  estado: 'estado',
  sigla_uf: 'UF',
  cod_uf: 'UF',
  pais: 'país',
  country: 'país',
  municipio: 'município',
  codmun: 'município',
  codmun6: 'município',
  codmun7: 'município',
  ibge: 'município (IBGE)',
  regiao: 'região',
  macrorregiao: 'macrorregião',
  cnes: 'estabelecimento (CNES)',
  hospital: 'hospital',
  hosp: 'hospital',
  idh: 'IDH',
  pib: 'PIB',
  aps: 'APS',
  cobertura_aps: 'cobertura de APS',
  cobertura_esf: 'cobertura de ESF',
  obito: 'óbito',
  obitos: 'óbitos',
  internacao: 'internação',
  internacoes: 'internações',
  populacao: 'população',
  mortalidade: 'mortalidade',
  letalidade: 'letalidade',
  permanencia: 'permanência hospitalar',
  cirurgia: 'cirurgia',
  cirurgias: 'cirurgias',
  gasto: 'gasto',
  gastos: 'gastos',
  renda: 'renda',
  idade: 'idade',
  sexo: 'sexo',
  ano: 'ano',
  mes: 'mês',
  dia: 'dia',
  data: 'data',
  tempo: 'tempo',
  evento: 'evento',
  pm25: 'PM2,5',
  uti: 'UTI',
};

const UPPERCASE_TOKENS = new Set(['uf', 'idh', 'pib', 'aps', 'esf', 'sus', 'cnes', 'uti', 'sih', 'sim', 'sinan', 'ibge', 'cid', 'dlnm', 'hhi', 'dpoc', 'hiv']);

function normalizeKey(value: string): string {
  return value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim();
}

export function formatColumnHumanName(column?: string): string {
  if (!column) return '';
  const trimmed = column.trim();
  if (!trimmed) return '';
  const normalized = normalizeKey(trimmed);
  if (KNOWN_COLUMN_LABELS[normalized]) return KNOWN_COLUMN_LABELS[normalized]!;

  const tokens = trimmed
    .replace(/([a-z])([A-Z])/g, '$1 $2')
    .split(/[_\-\s]+/)
    .filter(Boolean)
    .map((token) => {
      const lower = normalizeKey(token);
      if (UPPERCASE_TOKENS.has(lower)) return token.toUpperCase();
      if (lower === 'pm25') return 'PM2,5';
      if (lower === 'obito') return 'óbito';
      if (lower === 'obitos') return 'óbitos';
      if (lower === 'populacao') return 'população';
      if (lower === 'internacoes') return 'internações';
      if (lower === 'internacao') return 'internação';
      if (lower === 'municipio') return 'município';
      if (lower === 'regiao') return 'região';
      if (lower === 'pais') return 'país';
      if (lower === 'mes') return 'mês';
      return token.toLowerCase();
    });

  return tokens.join(' ');
}

export function joinPortugueseList(items: readonly string[]): string {
  const clean = items.map((item) => item.trim()).filter(Boolean);
  if (clean.length === 0) return '';
  if (clean.length === 1) return clean[0]!;
  if (clean.length === 2) return `${clean[0]} e ${clean[1]}`;
  return `${clean.slice(0, -1).join(', ')} e ${clean[clean.length - 1]}`;
}

export interface ResearchQuestionOverflowGroup {
  marker: string;
  title: string;
  items: string[];
}

export interface ResearchQuestionOverflows {
  cid?: ResearchQuestionOverflowGroup;
  groups?: ResearchQuestionOverflowGroup;
}

const MAX_INLINE_QUESTION_ITEMS = 3;

function splitLocationTokens(raw?: string): string[] {
  if (!raw) return [];
  return raw
    .split(/[,;]+/)
    .map((item) => item.trim())
    .filter(Boolean);
}

/**
 * Returns overflow lists when >3 CIDs or >3 comma-separated locations/groups
 * are compacted into `+X` inside the automatic research question.
 */
export function getResearchQuestionOverflows(studyContext?: StudyContext): ResearchQuestionOverflows {
  const result: ResearchQuestionOverflows = {};
  if (studyContext && studyContext.cids.length > MAX_INLINE_QUESTION_ITEMS) {
    const rest = studyContext.cids.slice(MAX_INLINE_QUESTION_ITEMS).map(formatCidTag);
    result.cid = {
      marker: `+${rest.length}`,
      title: `Outras condições / CID-10 (${rest.length})`,
      items: rest,
    };
  }
  const groupTokens = splitLocationTokens(studyContext?.groupsLabel);
  if (groupTokens.length > MAX_INLINE_QUESTION_ITEMS) {
    const rest = groupTokens.slice(MAX_INLINE_QUESTION_ITEMS);
    result.groups = {
      marker: `+${rest.length}`,
      title: `Outros locais / grupos (${rest.length})`,
      items: rest,
    };
  }
  return result;
}

function formatCidPhrase(studyContext?: StudyContext): string {
  if (!studyContext || studyContext.cids.length === 0) return '';
  const labels = studyContext.cids.slice(0, MAX_INLINE_QUESTION_ITEMS).map((cid) => {
    if (cid.code && cid.label && cid.label.toUpperCase() !== cid.code.toUpperCase()) {
      return `${cid.label} (${cid.code})`;
    }
    return formatCidTag(cid);
  });
  if (studyContext.cids.length > MAX_INLINE_QUESTION_ITEMS) {
    return `${labels.join(', ')} +${studyContext.cids.length - MAX_INLINE_QUESTION_ITEMS}`;
  }
  return joinPortugueseList(labels);
}

function formatOutcomePhrase(outcome: string | undefined, studyContext?: StudyContext): string {
  const base = studyContext?.variablesLabel?.trim() || formatColumnHumanName(outcome) || 'o desfecho';
  const cidPhrase = formatCidPhrase(studyContext);
  if (!cidPhrase) return base;
  const normalizedBase = normalizeKey(base);
  const normalizedCid = normalizeKey(cidPhrase);
  if (normalizedBase.includes(normalizedCid)) return base;
  return `${base} por ${cidPhrase}`;
}

function compactGroupsText(raw: string): string {
  const tokens = splitLocationTokens(raw);
  if (tokens.length > MAX_INLINE_QUESTION_ITEMS) {
    return `${tokens.slice(0, MAX_INLINE_QUESTION_ITEMS).join(', ')} +${tokens.length - MAX_INLINE_QUESTION_ITEMS}`;
  }
  return raw.trim();
}

function formatLocationPreposition(raw: string): string {
  const trimmed = compactGroupsText(raw);
  if (/^(em|no|na|nos|nas|entre|para|por)\b/i.test(trimmed)) return trimmed;
  if (/^mundo$/i.test(trimmed)) return 'no mundo';
  if (/^(brasil|reino unido|paraguai|uruguai|peru|chile|mexico|méxico|canada|canadá|japao|japão|egito|ira|irã|iraque|libano|líbano|equador|panama|panamá|marrocos|quenia|quênia|vietna|vietnã)\b/i.test(trimmed)) {
    return `no ${trimmed}`;
  }
  if (/^(estados unidos|paises baixos|países baixos|emirados arabes|emirados árabes|municipios|municípios)\b/i.test(trimmed)) {
    return `nos ${trimmed}`;
  }
  if (/^(regiao|região|bahia|paraiba|paraíba|argentina|alemanha|franca|frança|espanha|italia|itália|china|india|índia|australia|austrália|colombia|colômbia|suica|suíça|suecia|suécia|africa|áfrica|europa|asia|ásia|america|américa|oceania)\b/i.test(trimmed)) {
    return `na ${trimmed}`;
  }
  return `em ${trimmed}`;
}

function formatLocationAndNoteClause(
  columns: readonly DatasetColumn[],
  studyContext?: StudyContext,
  opts: { skipGroups?: boolean } = {},
): string {
  const pieces: string[] = [];

  if (!opts.skipGroups && studyContext?.groupsLabel?.trim()) {
    pieces.push(formatLocationPreposition(studyContext.groupsLabel));
  } else if (!opts.skipGroups) {
    const geoCol = columns.find((col) => col.geography && col.geography.states.length > 0);
    if (geoCol?.geography) {
      const count = geoCol.geography.states.length;
      if (count === 27) pieces.push('nas 27 UFs do Brasil');
      else if (count > 1) pieces.push(`nas ${count} UFs analisadas`);
      else if (count === 1) pieces.push(`em ${geoCol.geography.states[0]}`);
    }
  }

  if (studyContext?.studyNote?.trim()) {
    const note = studyContext.studyNote.trim();
    const startsWithPrep = /^(em|no|na|nos|nas|durante|entre|período|periodo)\b/i.test(note);
    pieces.push(startsWithPrep ? note : `(${note})`);
  }

  return pieces.length > 0 ? ` ${pieces.join(' ')}` : '';
}

function formatUnitPlural(columnName?: string, studyContext?: StudyContext): string {
  const groups = studyContext?.groupsLabel?.trim();
  if (groups) {
    const ufMatch = groups.match(/^Brasil\s*\((\d+)\s*UFs?\)$/i);
    if (ufMatch) return `as ${ufMatch[1]} UFs do Brasil`;
    if (/^\d+\s+pa[ií]ses$/i.test(groups)) return `os ${groups}`;
    if (/^Munic[ií]pios\b/i.test(groups)) return `os ${groups.charAt(0).toLowerCase()}${groups.slice(1)}`;
    return compactGroupsText(groups);
  }
  const normalized = normalizeKey(columnName ?? '');
  if (!normalized) return 'as unidades analisadas';
  if (/^(uf|sigla_uf|cod_uf|estado)$/.test(normalized)) return 'as UFs';
  if (/^(pais|country)$/.test(normalized)) return 'os países';
  if (/^(municipio|codmun|codmun6|codmun7|ibge)$/.test(normalized)) return 'os municípios';
  if (/^(cnes|hosp|hospital|estab)$/.test(normalized)) return 'os estabelecimentos (CNES)';
  if (/^(regiao|macrorregiao)$/.test(normalized)) return 'as regiões';
  return `as unidades de ${formatColumnHumanName(columnName)}`;
}

function capitalizeSentence(text: string): string {
  const cleaned = text.replace(/\s+/g, ' ').replace(/\s+([?,.;:])/g, '$1').trim();
  if (!cleaned) return '';
  const withCapital = cleaned.charAt(0).toUpperCase() + cleaned.slice(1);
  return withCapital.endsWith('?') ? withCapital : `${withCapital}?`;
}

export interface DeterministicQuestionInput {
  testId: AdvancedTestId;
  recipe: AnalysisRecipe;
  columns: readonly DatasetColumn[];
  studyContext?: StudyContext;
}

/**
 * Deterministically builds a natural Portuguese epidemiological research question
 * from the active test, selected columns (outcome, exposures, adjustments, unit,
 * fixed effects, interventions), CID-10 / disease context, and territory/period.
 */
export function buildDeterministicResearchQuestion({
  testId,
  recipe,
  columns,
  studyContext,
}: DeterministicQuestionInput): string {
  const outcomePhrase = formatOutcomePhrase(recipe.outcome, studyContext);
  const offsetName = formatColumnHumanName(recipe.offset);
  const trialsName = formatColumnHumanName(recipe.trials);

  const predictorsWithRole = recipe.predictors
    .filter((term) => term.column.trim().length > 0)
    .map((term, index) => ({
      name: formatColumnHumanName(term.column),
      role: (term.role ?? (index === 0 ? 'exposure' : 'adjustment')) as 'exposure' | 'adjustment',
    }));

  const exposures = predictorsWithRole.filter((entry) => entry.role === 'exposure').map((entry) => entry.name);
  const adjustments = predictorsWithRole.filter((entry) => entry.role === 'adjustment').map((entry) => entry.name);
  const exposureText = joinPortugueseList(exposures);
  const adjustmentText = joinPortugueseList(adjustments);

  const fixedEffects = (recipe.fixedEffects ?? []).map(formatColumnHumanName).filter(Boolean);
  const fixedEffectsText = joinPortugueseList(fixedEffects);

  // 1. Summary / Spatial / Concentration / LOESS / Propensity / Grouped tests
  if (recipe.model === 'summary' && recipe.summary) {
    const plan = recipe.summary;
    const unitPlural = formatUnitPlural(plan.group, studyContext);
    const groupName = formatColumnHumanName(plan.group);
    const xName = formatColumnHumanName(plan.x);
    const locationClause = formatLocationAndNoteClause(columns, studyContext, {
      skipGroups: Boolean(studyContext?.groupsLabel?.trim() && ['concentration', 'moran', 'loess'].includes(plan.method)),
    });
    const noteOnlyClause = studyContext?.studyNote?.trim()
      ? ` ${/^(em|no|na|nos|nas|durante|entre)\b/i.test(studyContext.studyNote.trim()) ? studyContext.studyNote.trim() : `(${studyContext.studyNote.trim()})`}`
      : '';

    switch (plan.method) {
      case 'concentration':
        return capitalizeSentence(
          `Qual é o grau de desigualdade e concentração de ${outcomePhrase} entre ${unitPlural}${noteOnlyClause}`,
        );
      case 'moran':
        return capitalizeSentence(
          `Existe autocorrelação ou agrupamento espacial de ${outcomePhrase} entre ${unitPlural}${noteOnlyClause}`,
        );
      case 'loess': {
        const refClause = plan.target?.trim() ? `, com destaque para ${plan.target.trim()}` : '';
        return capitalizeSentence(
          `Como ${outcomePhrase} varia de forma não linear em função de ${xName || 'a variável explicativa'} entre ${unitPlural}${refClause}${noteOnlyClause}`,
        );
      }
      case 'propensity': {
        const baselineNames = (plan.baseline ?? []).map((b) => formatColumnHumanName(b.name)).filter(Boolean);
        const baselineClause = baselineNames.length > 0 ? `Após parear por ${joinPortugueseList(baselineNames)}, ` : '';
        const expClause = xName ? ` segundo ${xName}` : '';
        return capitalizeSentence(
          `${baselineClause}existe diferença em ${outcomePhrase}${expClause}${locationClause}`,
        );
      }
      case 'kruskal':
      case 'mann-whitney':
        return capitalizeSentence(
          `Existe diferença na distribuição de ${outcomePhrase} entre os grupos de ${groupName || 'comparação'}${locationClause}`,
        );
      case 'chi-square':
      case 'fisher':
        return capitalizeSentence(
          `Existe associação entre ${groupName || 'o fator categórico'} e ${outcomePhrase}${locationClause}`,
        );
      case 'spearman':
        return capitalizeSentence(
          `Existe correlação entre ${xName || 'a variável explicativa'} e ${outcomePhrase}${groupName ? ` por ${groupName}` : ''}${locationClause}`,
        );
      case 'prais':
        return capitalizeSentence(
          `Qual é a tendência temporal de ${outcomePhrase} ao longo de ${xName || 'o período'}${groupName ? ` por ${groupName}` : ''}${locationClause}`,
        );
      case 'describe':
      default: {
        const rateClause = plan.denominator ? ` (taxa por ${formatColumnHumanName(plan.denominator)})` : '';
        return capitalizeSentence(
          `Como se distribui ${outcomePhrase}${rateClause}${groupName ? ` segundo ${groupName}` : ''}${locationClause}`,
        );
      }
    }
  }

  const locationClause = formatLocationAndNoteClause(columns, studyContext);

  // 2. Survival (Kaplan-Meier / Cox)
  if (recipe.model === 'cox' || testId === 'advanced-cox') {
    const groupName = formatColumnHumanName(recipe.survival?.group);
    if (exposures.length > 0 && adjustments.length > 0) {
      return capitalizeSentence(
        `Quando ajustamos por ${adjustmentText}, existe diferença no tempo até ${outcomePhrase} segundo ${exposureText}${locationClause}`,
      );
    }
    if (exposures.length > 0) {
      return capitalizeSentence(
        `Existe diferença no tempo até ${outcomePhrase} segundo ${exposureText}${locationClause}`,
      );
    }
    if (groupName) {
      return capitalizeSentence(
        `Existe diferença na sobrevida (tempo até ${outcomePhrase}) entre os grupos de ${groupName}${locationClause}`,
      );
    }
    return capitalizeSentence(`Qual é o tempo até ${outcomePhrase} e os fatores associados${locationClause}`);
  }

  // 3. Distributed Lag Non-Linear Model (DLNM)
  if (recipe.distributedLag || testId === 'advanced-dlnm') {
    const lagCols = recipe.distributedLag?.columns ?? [];
    const baseLagLabel = lagCols.length > 0
      ? formatColumnHumanName(lagCols[0]!.replace(/[_-]?lag\d+$/i, '')) || formatColumnHumanName(lagCols[0])
      : 'a exposição ambiental';
    const adjPrefix = adjustments.length > 0 ? `Quando ajustamos por ${adjustmentText}, ` : '';
    return capitalizeSentence(
      `${adjPrefix}qual é o efeito defasado e cumulativo de ${baseLagLabel} sobre ${outcomePhrase}${locationClause}`,
    );
  }

  // 4. Interrupted Time Series (ITS)
  if (recipe.series || testId === 'advanced-series') {
    const interventions = (recipe.series?.interventions ?? []).filter(Boolean);
    const intClause = interventions.length > 0
      ? ` após ${joinPortugueseList(interventions)}`
      : ' após a intervenção';
    const adjPrefix = adjustments.length > 0 ? `Quando ajustamos por ${adjustmentText}, ` : '';
    return capitalizeSentence(
      `${adjPrefix}houve mudança de nível ou tendência em ${outcomePhrase}${intClause}${locationClause}`,
    );
  }

  // 5. Regression models (Linear, Poisson, NB, Logistic, GEE, Mixed, Binomial, Quasi-binomial, Panel PPML)
  const adjustPrefix = (() => {
    if (fixedEffectsText && adjustmentText) {
      return `Controlando efeitos fixos de ${fixedEffectsText} e ajustando por ${adjustmentText}, `;
    }
    if (fixedEffectsText) {
      return `Controlando efeitos fixos de ${fixedEffectsText}, `;
    }
    if (adjustmentText) {
      return `Quando ajustamos por ${adjustmentText}, `;
    }
    return '';
  })();

  const clusterName = formatColumnHumanName(recipe.cluster);
  const clusterSuffix = clusterName && !locationClause.toLowerCase().includes(clusterName.toLowerCase())
    ? ` (agrupado por ${clusterName})`
    : '';

  if (recipe.model === 'logistic' || recipe.model === 'logistic-gee' || recipe.model === 'logistic-mixed') {
    if (exposureText) {
      return capitalizeSentence(
        `${adjustPrefix}existe diferença na chance de ${outcomePhrase} segundo ${exposureText}${locationClause}${clusterSuffix}`,
      );
    }
    return capitalizeSentence(
      `${adjustPrefix}quais fatores estão associados à chance de ${outcomePhrase}${locationClause}${clusterSuffix}`,
    );
  }

  if (recipe.model === 'binomial' || recipe.model === 'quasi-binomial') {
    const denomClause = trialsName ? ` em relação a ${trialsName}` : '';
    if (exposureText) {
      return capitalizeSentence(
        `${adjustPrefix}existe diferença na proporção de ${outcomePhrase}${denomClause} segundo ${exposureText}${locationClause}`,
      );
    }
    return capitalizeSentence(
      `${adjustPrefix}quais fatores estão associados à proporção de ${outcomePhrase}${denomClause}${locationClause}`,
    );
  }

  if (recipe.model === 'poisson' || recipe.model === 'negative-binomial') {
    const metricPhrase = offsetName
      ? `na taxa de ${outcomePhrase} (ponderada por ${offsetName})`
      : `na ocorrência de ${outcomePhrase}`;
    if (exposureText) {
      return capitalizeSentence(
        `${adjustPrefix}existe diferença ${metricPhrase} segundo ${exposureText}${locationClause}${clusterSuffix}`,
      );
    }
    return capitalizeSentence(
      `${adjustPrefix}quais fatores explicam a variação ${metricPhrase}${locationClause}${clusterSuffix}`,
    );
  }

  // Default: Linear regression
  if (exposureText) {
    return capitalizeSentence(
      `${adjustPrefix}existe diferença na média de ${outcomePhrase} segundo ${exposureText}${locationClause}${clusterSuffix}`,
    );
  }
  return capitalizeSentence(
    `${adjustPrefix}existe variação na média de ${outcomePhrase}${locationClause}${clusterSuffix}`,
  );
}

