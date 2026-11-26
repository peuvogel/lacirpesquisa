import { useCallback } from 'react';
import diseasesLista from '@/features/catalog/diseases.lista.json';
import { useOptionalStatisticsSession } from '@/shared/session/StatisticsSessionProvider';

export interface CidSelection {
  id?: string;
  code: string;
  label: string;
  origin?: 'table';
  sourceColumn?: string;
  count?: number;
}

export interface StudyContext {
  cids: CidSelection[];
  groupsLabel?: string;
  variablesLabel?: string;
  studyNote?: string;
}

export const EMPTY_STUDY_CONTEXT: StudyContext = { cids: [] };

export const STUDY_CONTEXT_PREF_PREFIX = 'study-context:';

const BASIC_SCOPE_PREFIXES = [
  'binomial-negativa',
  'mann-whitney',
  'prais-winsten',
  'qui-quadrado',
  'anova-tukey',
  'kruskal-dunn',
  't-student',
  'correlacao',
  'logistica',
  'poisson',
] as const;

export function normalizeStudyContextKey(scope: string): string {
  for (const prefix of BASIC_SCOPE_PREFIXES) {
    if (scope === prefix || scope.startsWith(`${prefix}-`)) return prefix;
  }
  return scope;
}

interface CatalogDiseaseRecord {
  id: string;
  label: string;
  cid?: string | null;
}

const CATALOG_RECORDS = diseasesLista as readonly CatalogDiseaseRecord[];

function normalizeSearch(value: string): string {
  return value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim();
}

export interface CidCatalogOption {
  id: string;
  code: string;
  label: string;
  normalized: string;
}

const CID_CATALOG_OPTIONS: readonly CidCatalogOption[] = CATALOG_RECORDS
  .filter((entry) => Boolean(entry.cid && entry.label))
  .map((entry) => ({
    id: entry.id,
    code: String(entry.cid),
    label: entry.label,
    normalized: `${normalizeSearch(entry.label)} ${normalizeSearch(String(entry.cid))}`,
  }));

/** Searches TabNet SIH Lista Morb CID-10 catalog by code or Portuguese disease label. */
export function searchCidCatalog(query: string, limit = 12): CidCatalogOption[] {
  const token = normalizeSearch(query);
  if (!token) return CID_CATALOG_OPTIONS.slice(0, limit);
  const terms = token.split(/\s+/).filter(Boolean);
  const prefixMatches: CidCatalogOption[] = [];
  const otherMatches: CidCatalogOption[] = [];

  for (const item of CID_CATALOG_OPTIONS) {
    if (!terms.every((t) => item.normalized.includes(t))) continue;
    if (normalizeSearch(item.code).startsWith(token) || normalizeSearch(item.label).startsWith(token)) {
      prefixMatches.push(item);
    } else {
      otherMatches.push(item);
    }
    if (prefixMatches.length + otherMatches.length >= limit * 2) break;
  }

  return [...prefixMatches, ...otherMatches].slice(0, limit);
}

export interface StudyContextPreset {
  subtitle: string;
  groupsLabel: string;
  groupsPlaceholder: string;
  variablesLabel: string;
  variablesPlaceholder: string;
  notePlaceholder: string;
}

const STUDY_CONTEXT_PRESETS: Record<string, StudyContextPreset> = {
  't-student': {
    subtitle: 'Identifique o agravo (CID-10) e os dois grupos cuja média está sendo comparada.',
    groupsLabel: 'Grupos comparados',
    groupsPlaceholder: 'Ex.: Região Nordeste vs. Sudeste · Sexo masculino vs. feminino',
    variablesLabel: 'Medida numérica analisada',
    variablesPlaceholder: 'Ex.: Tempo médio de internação (dias) · Taxa por 100 mil hab.',
    notePlaceholder: 'Ex.: SIH/SUS · Internações em 2023',
  },
  'mann-whitney': {
    subtitle: 'Registre a condição estudada e os dois grupos independentes comparados por postos.',
    groupsLabel: 'Dois grupos independentes',
    groupsPlaceholder: 'Ex.: Rede pública vs. privada · Com vs. sem complicação',
    variablesLabel: 'Variável avaliada',
    variablesPlaceholder: 'Ex.: Dias de UTI · Valor gasto por AIH',
    notePlaceholder: 'Ex.: Pacientes adultos · 2022–2024',
  },
  'anova-tukey': {
    subtitle: 'Especifique o CID-10 e os três ou mais estratos avaliados nas comparações múltiplas.',
    groupsLabel: 'Grupos / macrorregiões comparadas',
    groupsPlaceholder: 'Ex.: Macrorregiões do Brasil · Faixas etárias',
    variablesLabel: 'Indicador numérico',
    variablesPlaceholder: 'Ex.: Média de permanência · Taxa de mortalidade',
    notePlaceholder: 'Ex.: Tukey pós-hoc · α = 5%',
  },
  'kruskal-dunn': {
    subtitle: 'Identifique o CID-10 e os grupos independentes comparados pelo teste de Kruskal–Wallis.',
    groupsLabel: 'Grupos / categorias',
    groupsPlaceholder: 'Ex.: Três indicações cirúrgicas · Regiões de saúde',
    variablesLabel: 'Desfecho contínuo / assimétrico',
    variablesPlaceholder: 'Ex.: Permanência hospitalar (dias)',
    notePlaceholder: 'Ex.: Ajuste de Dunn-Holm',
  },
  'qui-quadrado': {
    subtitle: 'Especifique a condição clínica e as duas variáveis categóricas da tabela de contingência.',
    groupsLabel: 'Fator / exposição categórica',
    groupsPlaceholder: 'Ex.: Status vacinal · Porte hospitalar',
    variablesLabel: 'Desfecho categórico avaliado',
    variablesPlaceholder: 'Ex.: Óbito hospitalar (Sim/Não) · Uso de UTI',
    notePlaceholder: 'Ex.: Admissões de urgência · SUS',
  },
  correlacao: {
    subtitle: 'Informe a doença/CID e o par de variáveis quantitativas relacionadas no estudo.',
    groupsLabel: 'Unidades / território analisado',
    groupsPlaceholder: 'Ex.: Unidades da Federação · Municípios brasileiros',
    variablesLabel: 'Par de variáveis (X e Y)',
    variablesPlaceholder: 'Ex.: Cobertura de APS (%) × Internações evitáveis',
    notePlaceholder: 'Ex.: Correlação ecológica · 2023',
  },
  'prais-winsten': {
    subtitle: 'Descreva o agravo (CID-10), o território e o período da série temporal analisada.',
    groupsLabel: 'Território / série temporal',
    groupsPlaceholder: 'Ex.: Brasil · Bahia e Pernambuco',
    variablesLabel: 'Indicador / taxa na série',
    variablesPlaceholder: 'Ex.: Taxa de internação por 100 mil hab.',
    notePlaceholder: 'Ex.: Série anual · 2010–2024',
  },
  poisson: {
    subtitle: 'Defina o agravo (CID-10), a exposição principal e o denominador populacional/tempo.',
    groupsLabel: 'População e estratos',
    groupsPlaceholder: 'Ex.: Municípios brasileiros · Cobertura de APS',
    variablesLabel: 'Contagem / offset / covariáveis',
    variablesPlaceholder: 'Ex.: Óbitos ~ Cobertura + População (offset)',
    notePlaceholder: 'Ex.: Razão de taxas ajustada',
  },
  'binomial-negativa': {
    subtitle: 'Especifique a doença (CID-10) e as exposições da modelagem de contagens superdispersas.',
    groupsLabel: 'Unidades / estratos',
    groupsPlaceholder: 'Ex.: Municípios · Regiões de saúde',
    variablesLabel: 'Contagem e ajustes do modelo',
    variablesPlaceholder: 'Ex.: Internações ~ Altitude + Macrorregião',
    notePlaceholder: 'Ex.: Correção para superdispersão (NB2)',
  },
  logistica: {
    subtitle: 'Registre o desfecho clínico (CID-10), a exposição e os ajustes ou agrupamentos.',
    groupsLabel: 'Coorte / agrupamento',
    groupsPlaceholder: 'Ex.: Pacientes internados · Agrupados por CNES',
    variablesLabel: 'Desfecho binário e preditores',
    variablesPlaceholder: 'Ex.: Óbito (0/1) ~ Idade + Sexo + Urgência',
    notePlaceholder: 'Ex.: Odds ratio ajustado · IC95%',
  },
  'advanced-linear': {
    subtitle: 'Informe os agravos/indicadores (CID-10) e os preditores do modelo linear múltiplo.',
    groupsLabel: 'Unidades / países / estratos',
    groupsPlaceholder: 'Ex.: Países da amostra · Estados brasileiros',
    variablesLabel: 'Desfecho numérico e exposições',
    variablesPlaceholder: 'Ex.: Mortalidade ~ IDH + Gasto per capita + Ano',
    notePlaceholder: 'Ex.: Regressão linear múltipla',
  },
  'advanced-series': {
    subtitle: 'Defina o CID-10 estudado, o evento de intervenção e a unidade temporal da série.',
    groupsLabel: 'Território / série',
    groupsPlaceholder: 'Ex.: Rede SUS estadual · Hospitais sentinelas',
    variablesLabel: 'Desfecho e data da intervenção',
    variablesPlaceholder: 'Ex.: Internações mensais · Intervenção em 2020-07',
    notePlaceholder: 'Ex.: Erros HAC · Sazonalidade com harmônicos',
  },
  'advanced-dlnm': {
    subtitle: 'Indique o agravo sensível ao ambiente (CID-10) e a exposição defasada ao longo dos dias.',
    groupsLabel: 'População e janela de lags',
    groupsPlaceholder: 'Ex.: Residentes urbanos · Lags de 0 a 7 dias',
    variablesLabel: 'Exposição ambiental e desfecho',
    variablesPlaceholder: 'Ex.: PM2,5 (µg/m³) → Internações respiratórias',
    notePlaceholder: 'Ex.: Desenho case-crossover / DLNM',
  },
  'advanced-cox': {
    subtitle: 'Identifique o evento clínico (CID-10), os braços comparados e a origem do seguimento.',
    groupsLabel: 'Grupos / braços de seguimento',
    groupsPlaceholder: 'Ex.: Protocolo A vs. B · Com vs. sem comorbidade',
    variablesLabel: 'Evento, tempo e covariáveis',
    variablesPlaceholder: 'Ex.: Reinternação até 90 dias · Ajuste por idade',
    notePlaceholder: 'Ex.: Curvas de Kaplan–Meier e modelo de Cox',
  },
  'advanced-moran': {
    subtitle: 'Defina o agravo (CID-10), o indicador espacial e a malha geográfica de vizinhança.',
    groupsLabel: 'Malha territorial',
    groupsPlaceholder: 'Ex.: UFs do Brasil · Regiões de saúde IBGE',
    variablesLabel: 'Indicador espacial analisado',
    variablesPlaceholder: 'Ex.: Taxa de cirurgias por 100 mil hab.',
    notePlaceholder: 'Ex.: Moran global e LISA local',
  },
  'advanced-concentration': {
    subtitle: 'Especifique a condição/procedimento (CID-10) e a unidade cujo acúmulo é medido.',
    groupsLabel: 'Unidades ordenadas',
    groupsPlaceholder: 'Ex.: UFs · Municípios · Hospitais SUS',
    variablesLabel: 'Oferta ou volume concentrado',
    variablesPlaceholder: 'Ex.: Procedimentos cirúrgicos / Leitos',
    notePlaceholder: 'Ex.: Curva de Lorenz · Gini e HHI',
  },
  'advanced-propensity': {
    subtitle: 'Informe a condição clínica (CID-10), a exposição pareada e as covariáveis basais.',
    groupsLabel: 'Grupo exposto vs. controle pareado',
    groupsPlaceholder: 'Ex.: Hospital universitário vs. geral',
    variablesLabel: 'Desfecho e covariáveis pré-exposição',
    variablesPlaceholder: 'Ex.: Letalidade (%) ~ Leitos basais + Porte',
    notePlaceholder: 'Ex.: Pareamento por escore de propensão (ATT)',
  },
  'advanced-loess': {
    subtitle: 'Informe o CID/indicador, a unidade de referência destacada e os eixos da curva local.',
    groupsLabel: 'Unidades e unidade de referência',
    groupsPlaceholder: 'Ex.: Países comparados (ref.: Brasil)',
    variablesLabel: 'Relação suavizada (X → Y)',
    variablesPlaceholder: 'Ex.: IDH × Taxa de mortalidade',
    notePlaceholder: 'Ex.: LOESS com intervalo por bootstrap',
  },
};

const DEFAULT_PRESET: StudyContextPreset = {
  subtitle: 'Selecione CID-10, doenças e grupos para rotular gráficos, mapas e relatórios exportados.',
  groupsLabel: 'Grupos / população do estudo',
  groupsPlaceholder: 'Ex.: UFs selecionadas · Grupos de exposição',
  variablesLabel: 'Variáveis e desfecho principal',
  variablesPlaceholder: 'Ex.: Desfecho ~ Exposição + Ajustes',
  notePlaceholder: 'Ex.: Fonte DATASUS / Período de análise',
};

export function getStudyContextPreset(testId: string): StudyContextPreset {
  return STUDY_CONTEXT_PRESETS[testId] ?? DEFAULT_PRESET;
}

export function sanitizeStudyContext(raw: unknown): StudyContext {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return EMPTY_STUDY_CONTEXT;
  const source = raw as Record<string, unknown>;
  const cids: CidSelection[] = Array.isArray(source.cids)
    ? source.cids
        .filter(
          (item): item is CidSelection =>
            Boolean(item)
            && typeof item === 'object'
            && typeof (item as CidSelection).code === 'string'
            && typeof (item as CidSelection).label === 'string',
        )
        .slice(0, 20_000)
        .map((item) => ({
          ...(typeof item.id === 'string' ? { id: item.id } : {}),
          code: item.code.trim(),
          label: item.label.trim(),
          ...(item.origin === 'table' ? { origin: 'table' as const } : {}),
          ...(typeof item.sourceColumn === 'string' ? { sourceColumn: item.sourceColumn } : {}),
          ...(typeof item.count === 'number' && Number.isSafeInteger(item.count) && item.count >= 0 ? { count: item.count } : {}),
        }))
        .filter((item) => item.code.length > 0 || item.label.length > 0)
    : [];

  return {
    cids,
    ...(typeof source.groupsLabel === 'string' && source.groupsLabel.length > 0
      ? { groupsLabel: source.groupsLabel }
      : {}),
    ...(typeof source.variablesLabel === 'string' && source.variablesLabel.length > 0
      ? { variablesLabel: source.variablesLabel }
      : {}),
    ...(typeof source.studyNote === 'string' && source.studyNote.length > 0
      ? { studyNote: source.studyNote }
      : {}),
  };
}

export function hasStudyContextContent(context?: StudyContext): boolean {
  if (!context) return false;
  return Boolean(
    context.cids.length > 0
      || context.groupsLabel?.trim()
      || context.variablesLabel?.trim()
      || context.studyNote?.trim(),
  );
}

export function formatCidTag(cid: CidSelection): string {
  if (!cid.code) return cid.label;
  if (!cid.label || cid.label.toUpperCase() === cid.code.toUpperCase()) return cid.code;
  return `${cid.code} · ${cid.label}`;
}

export function formatStudyContextSubtitle(context?: StudyContext): string {
  if (!hasStudyContextContent(context) || !context) return '';
  const parts: string[] = [];
  if (context.cids.length > 0) {
    parts.push(`CID-10: ${context.cids.slice(0, 3).map(formatCidTag).join('; ')}${context.cids.length > 3 ? `; +${context.cids.length - 3} CIDs` : ''}`);
  }
  if (context.groupsLabel?.trim()) parts.push(context.groupsLabel.trim());
  if (context.variablesLabel?.trim()) parts.push(context.variablesLabel.trim());
  if (context.studyNote?.trim()) parts.push(context.studyNote.trim());
  return parts.join(' | ');
}

export function formatStudyContextLines(context?: StudyContext): string[] {
  if (!hasStudyContextContent(context) || !context) return [];
  const lines: string[] = [];
  if (context.cids.length > 0) {
    lines.push(`Condição / CID-10: ${context.cids.map(formatCidTag).join('; ')}`);
  }
  if (context.groupsLabel?.trim()) lines.push(`Grupos / população: ${context.groupsLabel.trim()}`);
  if (context.variablesLabel?.trim()) lines.push(`Variáveis analisadas: ${context.variablesLabel.trim()}`);
  if (context.studyNote?.trim()) lines.push(`Recorte / observação: ${context.studyNote.trim()}`);
  return lines;
}

export function readStudyContext(
  visualPreferences: Record<string, unknown>,
  testKey: string,
): StudyContext {
  return sanitizeStudyContext(visualPreferences[`${STUDY_CONTEXT_PREF_PREFIX}${testKey}`]);
}

export function useStudyContext(testKey: string): [StudyContext, (next: StudyContext) => void] {
  const session = useOptionalStatisticsSession();
  const visualPreferences = session?.visualPreferences ?? {};
  const setVisualPreferences = session?.setVisualPreferences;
  const context = readStudyContext(visualPreferences, testKey);

  const setContext = useCallback(
    (next: StudyContext) => {
      if (!setVisualPreferences) return;
      const cleaned = sanitizeStudyContext(next);
      const prefKey = `${STUDY_CONTEXT_PREF_PREFIX}${testKey}`;
      const updated = { ...visualPreferences };
      if (hasStudyContextContent(cleaned)) {
        updated[prefKey] = cleaned;
      } else {
        delete updated[prefKey];
      }
      setVisualPreferences(updated);
    },
    [setVisualPreferences, testKey, visualPreferences],
  );

  return [context, setContext];
}
