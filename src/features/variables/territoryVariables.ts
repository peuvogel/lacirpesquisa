/**
 * Variáveis ligadas ao território (passo 2): altitude, clima NASA POWER, PM2,5, e-Gestor/SISAB, CNES, IBGE,
 * mineração, VIGITEL, calendário e comparações internacionais, agrupadas por tema a partir da área "contexto"
 * do catálogo. A seleção é a mesma do passo 1 (um só conjunto de variáveis escolhidas).
 */
import type { CatalogIndex } from './catalog';
import { matchesQuery, normalizeSearch, searchableText } from './catalog';
import type { SourceId, VariableDefinition } from './types';

export interface TerritorialCategory {
  id: string;
  label: string;
  shortLabel: string;
  description: string;
  badge?: string;
  variables: VariableDefinition[];
}

export const SOURCE_SHORT_LABELS: Partial<Record<SourceId, string>> = {
  sih: 'SIH/SUS', sim: 'SIM', 'painel-oncologia': 'Painel Oncologia', sinan: 'SINAN', sinasc: 'SINASC', cnes: 'CNES',
  sisab: 'e-Gestor / SISAB', ibge: 'IBGE', altitude: 'Altitude', meteorologia: 'NASA POWER', pm25: 'PM2,5', inpe: 'INPE',
  vigitel: 'VIGITEL', mineracao: 'ANM / Mineração', internacional: 'OMS / Internacional', calendario: 'Calendário',
};

type Spec = Omit<TerritorialCategory, 'variables'> & { itemIds: string[]; keep?: (v: VariableDefinition) => boolean };

const isCempre = (v: VariableDefinition) => v.id.startsWith('cempre_');
const isGeoKey = (v: VariableDefinition) => v.id.startsWith('geo_');

/**
 * Temas do território. Cada variável aparece em um só tema (o catálogo repete algumas entre áreas para a busca).
 * Calendário fica no passo 3 (Período), derivações no Formato da saída (passo 1) e o internacional junto de "Países e mundo".
 */
const SPECS: Spec[] = [
  { id: 'ambiente', label: 'Clima, altitude e ambiente', shortLabel: 'Clima & Ambiente', itemIds: ['ambiente'],
    description: 'Altitude (Open-Meteo e SRTM), meteorologia diária NASA POWER, material particulado PM2,5 e focos de calor INPE.' },
  { id: 'aps', label: 'Atenção Primária (e-Gestor / SISAB)', shortLabel: 'e-Gestor / APS', itemIds: ['aps'],
    description: 'Cobertura de Atenção Primária, equipes de Saúde da Família e série histórica da Atenção Básica do e-Gestor.' },
  { id: 'oferta', label: 'Oferta hospitalar e profissionais (CNES)', shortLabel: 'Oferta (CNES)', itemIds: ['oferta'],
    description: 'Cirurgiões torácicos, tomógrafos, leitos de UTI adulto, cirurgia torácica, saúde do trabalhador e hospitais universitários.' },
  { id: 'socio', label: 'População, Censo e renda (IBGE)', shortLabel: 'População & Censo', itemIds: ['socio'], keep: (v) => !isCempre(v) && !isGeoKey(v),
    description: 'População anual e pessoas-ano (denominadores), óbitos por todas as causas, Censo 2022 (saneamento, adensamento, renda) e Gini.' },
  { id: 'violencia', label: 'Violência e causas externas (Atlas da Violência)', shortLabel: 'Violência', itemIds: ['violencia'],
    description: 'Homicídios, armas de fogo e mortes de causa indeterminada pelos critérios do Atlas da Violência (Ipea e FBSP), além de suicídios e trânsito, a partir do SIM.' },
  { id: 'trabalho_mineracao', label: 'Trabalho e mineração (CEMPRE / ANM)', shortLabel: 'Trabalho & Mineração', itemIds: ['trabalho_mineracao'], keep: (v) => v.fonte !== 'cnes',
    description: 'Empresas e pessoal ocupado em indústrias extrativas (CEMPRE), CFEM, amianto, processos minerários (SIGMINE) e portarias de lavra.' },
  { id: 'tabagismo', label: 'Tabagismo nas capitais (VIGITEL)', shortLabel: 'Tabagismo', itemIds: ['tabagismo'], keep: (v) => v.fonte !== 'internacional',
    description: 'Prevalência ponderada de fumantes e número de entrevistas nas capitais e no Distrito Federal.' },
  { id: 'identificacao', label: 'Identificação do território', shortLabel: 'Identificação', itemIds: ['socio'], keep: isGeoKey,
    description: 'Nome do município, códigos e nomes da Região e da Macrorregião de Saúde, UF, macrorregião e coordenadas da sede.' },
];

function collect(index: CatalogIndex, itemIds: string[], keep?: (v: VariableDefinition) => boolean): VariableDefinition[] {
  const contexto = (index.catalog.areas ?? []).find((a) => a.id === 'contexto');
  const items = new Map((contexto?.itens ?? []).map((it) => [it.id, it]));
  const seen = new Set<string>();
  const out: VariableDefinition[] = [];
  for (const id of itemIds) {
    for (const vid of items.get(id)?.variaveis ?? []) {
      const v = index.byId.get(vid);
      if (!v || seen.has(vid) || (keep && !keep(v))) continue;
      seen.add(vid);
      out.push(v);
    }
  }
  return out;
}

export function buildTerritorialCategories(index: CatalogIndex): TerritorialCategory[] {
  return SPECS.map(({ itemIds, keep, ...meta }) => ({ ...meta, variables: collect(index, itemIds, keep) })).filter((c) => c.variables.length > 0);
}

/* ───────────── árvore organizada (tema → grupo → variável) para a caixa única do passo 2 ───────────── */

export interface TerritoryGroup { id: string; label: string; variables: VariableDefinition[] }
export interface TerritoryTheme { id: string; label: string; description: string; groups: TerritoryGroup[] }

const TREE: Array<{ theme: string; label: string; groups: Array<[string, string, string[]]> }> = [
  { theme: 'ambiente', label: 'Clima e ambiente', groups: [
    ['altitude', 'Altitude da sede', ['altitude_sede_m', 'altitude_srtm_m']],
    ['meteorologia', 'Meteorologia diária (NASA POWER)', ['met_temperatura_media_c', 'met_umidade_relativa_pct', 'met_precipitacao_mm', 'met_vento_ms']],
    ['poluicao', 'Poluição do ar (PM2,5)', ['pm25_media_ugm3']],
    ['queimadas', 'Queimadas (INPE)', ['inpe_focos_calor']],
  ] },
  { theme: 'aps', label: 'Atenção Primária (e-Gestor / SISAB)', groups: [
    ['aps_atual', 'Cobertura da APS (2021 em diante)', ['sisab_cobertura_aps_bruta_pct', 'sisab_cobertura_aps_truncada_pct', 'sisab_equipes_esf', 'sisab_populacao_sisab']],
    ['ab_historica', 'Série histórica da Atenção Básica (2008 a 2020)', ['sisab_cobertura_ab_pct', 'sisab_cobertura_ab_truncada_pct', 'sisab_cobertura_sf_pct']],
  ] },
  { theme: 'oferta', label: 'Oferta hospitalar (CNES)', groups: [
    ['cirurgia_toracica', 'Cirurgia torácica', ['cnes_cbo225240_vinculos', 'cnes_cbo225240_estabelecimentos', 'cnes_leitos_cirurgia_toracica']],
    ['uti', 'Leitos de UTI', ['cnes_leitos_uti_adulto_sus', 'cnes_leitos_uti_adulto_existentes']],
    ['tomografia', 'Tomografia', ['cnes_tomografos', 'cnes_estab_tomografo']],
    ['servicos', 'Serviços e hospitais de ensino', ['cnes_servico_108', 'cnes_hospital_universitario_federal']],
  ] },
  { theme: 'socio', label: 'População, Censo e renda (IBGE)', groups: [
    ['populacao', 'População e denominadores', ['ibge_populacao', 'ibge_pessoas_ano', 'ibge_populacao_2022']],
    ['mortalidade', 'Mortalidade geral (SIM)', ['sim_obitos_todos']],
    ['domicilios', 'Domicílios e saneamento (Censo 2022)', ['censo2022_domicilios_total', 'censo2022_media_moradores', 'censo2022_dom_mais2_mor_dorm_pct', 'censo2022_dom_mais3_mor_dorm_pct', 'censo2022_saneamento_rede_pct']],
    ['renda', 'Renda e desigualdade', ['censo2022_renda_pc_media_2022', 'censo2022_renda_pc_mediana_2022', 'ibge_gini_uf_2022']],
  ] },
  { theme: 'violencia', label: 'Violência e causas externas (Atlas da Violência)', groups: [
    ['homicidios', 'Homicídios e armas de fogo', ['sim_homicidios_atlas_cb', 'sim_x85_y09_cb', 'sim_x93_x95_cb']],
    ['indeterminadas', 'Causa indeterminada (qualidade do registro)', ['sim_mvci_cb']],
    ['outras_externas', 'Suicídio, trânsito e total de causas externas', ['sim_suicidios_cb', 'sim_transporte_terrestre_cb', 'sim_causas_externas_cb']],
  ] },
  { theme: 'trabalho_mineracao', label: 'Trabalho e mineração', groups: [
    ['cempre', 'Empresas extrativas (CEMPRE 2021)', ['cempre_unidades_locais_b', 'cempre_pessoal_ocupado_b', 'cempre_unidades_locais_0810', 'cempre_pessoal_ocupado_0810', 'cempre_unidades_locais_0899', 'cempre_pessoal_ocupado_0899', 'cempre_unidades_locais_total', 'cempre_pessoal_ocupado_total']],
    ['anm', 'Mineração (ANM)', ['cfem_valor_recolhido', 'anm_producao_bruta_t', 'anm_portarias_lavra']],
    ['amianto', 'Amianto (ANM)', ['cfem_amianto_valor', 'cfem_amianto_quantidade', 'sigmine_processos_amianto']],
  ] },
  { theme: 'tabagismo', label: 'Tabagismo nas capitais (VIGITEL)', groups: [
    ['vigitel', 'VIGITEL', ['vigitel_fumantes_ponderada', 'vigitel_entrevistas']],
  ] },
  { theme: 'identificacao', label: 'Identificação do território', groups: [
    ['nomes', 'Nomes e códigos', ['geo_municipio_nome', 'geo_uf', 'geo_macrorregiao', 'geo_regiao_saude', 'geo_regiao_saude_nome', 'geo_macro_saude', 'geo_macro_saude_nome']],
    ['coordenadas', 'Coordenadas da sede', ['geo_sede_lat', 'geo_sede_lon']],
  ] },
];

/** Nome curto dentro do grupo (o grupo já diz a fonte; óbitos do SIM sem o prefixo "Óbitos:" e sem ", causa básica"). */
/** Unidades que não dizem nada além de "é uma contagem" (não vão no rótulo). */
const UNIDADES_GENERICAS = new Set(['', 'unidade', 'unidades', 'sem unidade', 'texto', 'código', 'codigo', 'categoria']);

/** Unidade de medida a mostrar ("m", "mm", "°C", "%", "R$"…) ou "" quando é genérica ou já está no rótulo. */
export function unitToShow(v: Pick<VariableDefinition, 'unidade' | 'rotulo_pt'>, rotulo = v.rotulo_pt): string {
  const u = String(v.unidade ?? '').trim();
  if (UNIDADES_GENERICAS.has(u.toLowerCase())) return '';
  const r = rotulo.toLowerCase();
  return r.includes(`(${u.toLowerCase()})`) || r.includes(`(${u.toLowerCase()},`) || r.endsWith(` ${u.toLowerCase()}`) ? '' : u;
}

/** Rótulo curto com a unidade de medida (ex.: "Precipitação total corrigida · mm"), para a árvore e as etiquetas do território. */
export function territoryLabelWithUnit(v: VariableDefinition): string {
  const label = shortTerritoryLabel(v);
  const u = unitToShow(v, label);
  return u ? `${label} · ${u}` : label;
}

export function shortTerritoryLabel(v: VariableDefinition): string {
  const label = v.rotulo_pt.replace(/ \((NASA POWER|CEMPRE 2021)\)$/, '').replace(/^Altitude da sede \(m\): /, 'Altitude (m), ');
  return v.fonte === 'sim' && v.recorte ? label.replace(/^Óbitos: /, '').replace(/, causa básica$/, '') : label;
}

/** Tema → grupo → variável. Variáveis do tema que não estiverem em nenhum grupo caem em "Outras" (nada se perde). */
export function buildTerritoryTree(index: CatalogIndex): TerritoryTheme[] {
  const flat = new Map(buildTerritorialCategories(index).map((c) => [c.id, c]));
  return TREE.flatMap(({ theme, label, groups }) => {
    const category = flat.get(theme);
    if (!category) return [];
    const ids = new Set(category.variables.map((v) => v.id));
    const placed = new Set<string>();
    const built: TerritoryGroup[] = groups.map(([id, glabel, vids]) => {
      const variables = vids.filter((vid) => ids.has(vid)).map((vid) => index.byId.get(vid)!);
      variables.forEach((v) => placed.add(v.id));
      return { id, label: glabel, variables };
    }).filter((g) => g.variables.length > 0);
    const rest = category.variables.filter((v) => !placed.has(v.id));
    if (rest.length) built.push({ id: 'outras', label: 'Outras', variables: rest });
    return built.length ? [{ id: theme, label, description: category.description, groups: built }] : [];
  });
}

/** Variáveis internacionais (país × ano), mostradas junto de "Países e mundo". */
export function internationalVariables(index: CatalogIndex): VariableDefinition[] {
  return collect(index, ['internacional']);
}

/**
 * Variáveis internacionais do passo 2: o contexto de cada país (como as variáveis do território, mas país × ano). Os
 * desfechos de doença no mundo (óbitos e taxas da OMS por causa, tuberculose) ficam no passo 1, na doença.
 */
const INTERNATIONAL_GROUPS: Array<[string, string, string[]]> = [
  ['populacao', 'População (OMS)', ['who_populacao']],
  ['desenvolvimento', 'Desenvolvimento e gasto em saúde (PNUD, Banco Mundial)', ['undp_idh', 'wb_gasto_saude_pc_usd']],
  ['tabagismo', 'Tabagismo (OMS)', ['who_gho_tabagismo_padronizado']],
  ['violencia', 'Violência, suicídio e trânsito (OMS, UNODC)', ['wb_homicidios_unodc_100k', 'who_gho_homicidios_100k', 'who_gho_suicidio_padronizado', 'who_gho_transito_100k']],
  ['amianto', 'Amianto (IBAS)', ['ibas_banimento_amianto']],
];

/** Desfecho de doença no mundo (fica no passo 1): óbitos e taxas da OMS por causa e as estimativas de tuberculose. */
export function isWorldDiseaseVariable(v: VariableDefinition): boolean {
  return (v.coleta.conector === 'who_mortality' && v.coleta.medida !== 'populacao') || v.coleta.conector === 'who_tb';
}

export function buildInternationalGroups(index: CatalogIndex): TerritoryGroup[] {
  const all = internationalVariables(index).filter((v) => !isWorldDiseaseVariable(v));
  const ids = new Set(all.map((v) => v.id));
  const placed = new Set<string>();
  const groups = INTERNATIONAL_GROUPS.map(([id, label, vids]) => {
    const variables = vids.filter((vid) => ids.has(vid)).map((vid) => index.byId.get(vid)!);
    variables.forEach((v) => placed.add(v.id));
    return { id, label, variables };
  }).filter((g) => g.variables.length > 0);
  const rest = all.filter((v) => !placed.has(v.id));
  return rest.length ? [...groups, { id: 'outras', label: 'Outras', variables: rest }] : groups;
}

/** Calendário (passo 3), em grupos do mais simples ao mais técnico. */
const BINARY_CALENDAR_IDS = ['cal_fim_de_semana', 'cal_feriado_nacional'];
const LEGACY_CALENDAR_IDS = new Set([
  'cal_carnaval', 'cal_sexta_santa', 'cal_corpus_christi', 'cal_sao_joao', 'cal_sao_joao_nordeste',
  'cal_natal', 'cal_ano_novo', 'cal_dia_seguinte_feriado',
]);
export const isBinaryCalendarIndicator = (id: string): boolean => BINARY_CALENDAR_IDS.includes(id);
export const isLegacyCalendarVariable = (id: string): boolean => LEGACY_CALENDAR_IDS.has(id);

const CALENDAR_GROUPS: Array<{ id: string; label: string; ids: string[] }> = [
  { id: 'datas', label: 'Datas', ids: ['cal_data', 'cal_ano', 'cal_mes', 'cal_trimestre', 'cal_dia_semana'] },
  { id: 'feriados', label: 'Fim de semana e feriados', ids: BINARY_CALENDAR_IDS },
  { id: 'epidemias', label: 'Períodos de epidemia', ids: ['cal_periodo_covid', 'cal_periodo_zika'] },
  { id: 'sazonalidade', label: 'Sazonalidade', ids: ['cal_harmonicos'] },
];

export function buildCalendarGroups(index: CatalogIndex): Array<{ id: string; label: string; variables: VariableDefinition[] }> {
  const all = collect(index, ['calendario']);
  const placed = new Set(CALENDAR_GROUPS.flatMap((g) => g.ids));
  const groups = CALENDAR_GROUPS.map((g) => ({ id: g.id, label: g.label, variables: g.ids.map((id) => index.byId.get(id)).filter((v): v is VariableDefinition => Boolean(v)) }));
  const others = all.filter((v) => !placed.has(v.id) && !isLegacyCalendarVariable(v.id) && v.id !== 'cal_janela_feriado');
  return [...groups, ...(others.length ? [{ id: 'outros', label: 'Outros', variables: others }] : [])].filter((g) => g.variables.length > 0);
}

/** Derivações (Formato da saída, passo 1): colunas calculadas a partir das outras. */
export const DERIVATION_IDS = { taxa: 'deriv_taxa', lags: 'deriv_lags', mediaMovel: 'deriv_media_movel' } as const;

/** Busca em todas as categorias (nome, coluna, fonte, sinônimos do tema e apelidos como "e-Gestor"). */
export function searchTerritorial(categories: readonly TerritorialCategory[], query: string, index: CatalogIndex): VariableDefinition[] {
  const q = query.trim();
  if (!q) return [];
  const seen = new Set<string>();
  const out: VariableDefinition[] = [];
  for (const cat of categories) {
    for (const v of cat.variables) {
      if (seen.has(v.id)) continue;
      const extra = `${cat.label} ${cat.shortLabel} ${cat.description} ${SOURCE_SHORT_LABELS[v.fonte] ?? ''} ${v.fonte === 'sisab' ? 'egestor e-gestor aps atencao basica atenção primária' : ''}`;
      if (matchesQuery(`${searchableText(v, index.sourceById.get(v.fonte))} ${normalizeSearch(extra)}`, q)) {
        seen.add(v.id);
        out.push(v);
      }
    }
  }
  return out;
}
