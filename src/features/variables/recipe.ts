/**
 * Receita da coleta: validação da seleção, alertas de período e estimativa de download.
 * Tudo aqui é determinístico e testável sem rede (a coleta acontece no computador do usuário).
 */
import { UF_SIGLA_BY_PREFIX as UF_BY_PREFIX } from '@/geo/territory/territory';
import { periodKey } from './catalogValidator';
import type { CatalogIndex } from './catalog';
import { collectionVariableIds } from './epidemiologicalRates';
import { WORLD_CSV, WORLD_SHEET } from './comparisons';
import { estimateWhoMortality } from './whoMortalityCatalog';
import { isBinaryCalendarIndicator } from './territoryVariables';
import type { CollectionRecipe, OutputLevel, SourceDefinition, SourceId, VariableDefinition, WorldOptions } from './types';

export type AlertLevel = 'erro' | 'aviso' | 'info';
/** `campo`: onde corrigir (o site rola até o elemento com `data-campo` igual e o destaca). */
export type AlertField = 'variaveis' | 'territorio' | 'periodo' | 'formato' | 'granularidade' | 'paises' | 'comparacoes' | 'linhas';
export interface RecipeAlert { nivel: AlertLevel; fonte?: SourceId; texto: string; campo?: AlertField }

export const DEFAULT_RECIPE_OUTPUT: CollectionRecipe['saida'] = {
  modo: 'agregado', nivel: 'municipio', estratos: [], faixas_etarias: [0, 15, 30, 45, 60, 75], cid_digitos: 3,
  taxa_por: 100_000, lags: [], media_movel: 0, harmonicos: 2, denominador: 'pessoas_ano', cnes_mes: 12,
};

/** Aba do mundo padrão: uma linha por país (sem somas por continente ou mundo, sem estratos). */
export const DEFAULT_WORLD: WorldOptions = { linhas: ['pais'] };

export const DEFAULT_CALENDAR: CollectionRecipe['calendario'] = {
  indicadores_binarios: true,
  janela_feriados: 1,
  covid: { pandemia_inicio: '2020-03', pos_inicio: '2022-01' },
  zika: { epidemia_inicio: 2015, pos_inicio: 2017 },
};

const MONTH = /^\d{4}-\d{2}$/;
const monthIndex = (value: string) => Number(value.slice(0, 4)) * 12 + Number(value.slice(5, 7)) - 1;
const fmtMonth = (value: string) => `${value.slice(5, 7)}/${value.slice(0, 4)}`;

/** Número de meses no intervalo (inclusivo). */
export function monthsInPeriod(inicio: string, fim: string): number {
  if (!MONTH.test(inicio) || !MONTH.test(fim)) return 0;
  return Math.max(0, monthIndex(fim) - monthIndex(inicio) + 1);
}

export function yearsInPeriod(inicio: string, fim: string): number[] {
  if (!MONTH.test(inicio) || !MONTH.test(fim)) return [];
  const out: number[] = [];
  for (let y = Number(inicio.slice(0, 4)); y <= Number(fim.slice(0, 4)); y += 1) out.push(y);
  return out;
}

export const recordSources = (variables: readonly VariableDefinition[]) => [...new Set(variables.filter((v) => v.coleta.tipo === 'recorte' || v.coleta.tipo === 'campo').map((v) => v.fonte))]
  .filter((source) => ['sih', 'sim', 'sinasc', 'sinan', 'painel-oncologia'].includes(source));

const SPECIFIC_WARNINGS: Partial<Record<string, (period: CollectionRecipe['periodo']) => string | null>> = {
  sisab_aps: (p) => p.inicio < '2021-01' ? 'SISAB APS (/cobertura/aps) só existe a partir de jan/2021: meses anteriores ficam vazios. Para 2008–2020 use a cobertura AB (e-Gestor), com quebra metodológica.' : null,
  sisab_ab: (p) => p.fim > '2020-12' || p.inicio < '2008-01' ? 'e-Gestor AB (/cobertura/ab) cobre só 2008–2020 e tem quebra metodológica em relação à APS 2021+.' : 'Cobertura AB (e-Gestor) tem quebra metodológica em relação à APS 2021+: não emende as duas séries sem declarar.',
  vigitel: (p) => {
    const years = yearsInPeriod(p.inicio, p.fim);
    const issues: string[] = [];
    if (years.some((y) => y < 2006 || y > 2024)) issues.push('só existe de 2006 a 2024');
    if (years.includes(2022)) issues.push('não houve edição em 2022');
    return `VIGITEL: ${issues.length ? `${issues.join(' e ')}; ` : ''}apenas as 26 capitais e o Distrito Federal.`;
  },
  pm25: (p) => (p.inicio < '2023-01' || p.fim > '2024-12') ? 'PM2,5 (Zenodo 22046144): o arquivo vai de 11/05/2019 a 31/12/2024, mas o período validado pelo LACIR é 2023–2024.' : null,
  meteorologia: (p) => (p.inicio < '2023-01' || p.fim > '2024-12') ? 'Meteorologia NASA POWER: período validado pelo LACIR é 2023–2024; fora dele a série existe, mas não foi conferida.' : null,
};

function availabilityWarning(variable: VariableDefinition, period: CollectionRecipe['periodo']): string | null {
  const { inicio, fim, lacunas } = variable.periodo_disponivel;
  const reqStart = periodKey(period.inicio, 'inicio');
  const reqEnd = periodKey(period.fim, 'fim');
  const availStart = periodKey(inicio, 'inicio');
  const availEnd = periodKey(fim, 'fim');
  const static_ = variable.granularidade_temporal.length === 1 && variable.granularidade_temporal[0] === 'estatico';
  if (static_) return null;
  const parts: string[] = [];
  if (reqStart < availStart || reqEnd > availEnd) parts.push(`disponível só de ${inicio} a ${fim}`);
  const gaps = (lacunas ?? []).filter((gap) => periodKey(gap, 'fim') >= reqStart && periodKey(gap, 'inicio') <= reqEnd);
  if (gaps.length) parts.push(`sem publicação em ${gaps.join(', ')} (fica vazio, sem interpolação)`);
  return parts.length ? `${variable.rotulo_pt}: ${parts.join('; ')}.` : null;
}

const LEVEL_ORDER: OutputLevel[] = ['registro', 'municipio', 'regiao-saude', 'macro-saude', 'uf', 'macrorregiao', 'brasil'];

/** Alertas de período, combinação de fontes, nível de saída e território. */
export function recipeAlerts(recipe: CollectionRecipe, index: CatalogIndex): RecipeAlert[] {
  const alerts: RecipeAlert[] = [];
  const variables = recipe.variaveis.map((id) => index.byId.get(id)).filter((v): v is VariableDefinition => Boolean(v));
  if (!variables.length) alerts.push({ nivel: 'erro', campo: 'variaveis', texto: 'Escolha ao menos uma variável.' });
  if (!MONTH.test(recipe.periodo.inicio) || !MONTH.test(recipe.periodo.fim) || recipe.periodo.inicio > recipe.periodo.fim) {
    alerts.push({ nivel: 'erro', campo: 'periodo', texto: 'Período inválido: o início deve ser anterior ou igual ao fim (AAAA-MM).' });
    return alerts;
  }
  const international = variables.filter((v) => v.fonte === 'internacional');
  const national = variables.filter((v) => v.fonte !== 'internacional');
  const mortalidadeOms = international.some((v) => v.coleta.conector === 'who_mortality');
  const linhasMundo = recipe.mundo?.linhas ?? DEFAULT_WORLD.linhas;
  if (mortalidadeOms && recipe.paises?.includes('WLD') && !linhasMundo.includes('mundo')) {
    const onlyWorld = recipe.paises.every((iso) => iso === 'WLD');
    const onlyMortality = international.every((v) => v.coleta.conector === 'who_mortality');
    alerts.push({ nivel: onlyWorld && onlyMortality ? 'erro' : 'aviso', fonte: 'internacional',
      texto: 'A base de mortalidade da OMS publica dados por país. Para a soma mundial, ligue "Mundo todo" nas opções de Óbitos no mundo (passo 1), ou inclua países na seleção.' });
  }
  if (mortalidadeOms && linhasMundo.some((l) => l !== 'pais')) {
    alerts.push({ nivel: 'info', fonte: 'internacional',
      texto: `As linhas de ${linhasMundo.includes('continente') ? 'continente' : ''}${linhasMundo.includes('continente') && linhasMundo.includes('mundo') ? ' e de ' : ''}${linhasMundo.includes('mundo') ? 'mundo' : ''} somam só os países que reportaram à OMS em cada ano (colunas paises_com_dado_oms e paises_sem_dado_oms); não são o total real.` });
  }
  if (!recipe.territorio.municipios.length && national.some((v) => v.fonte !== 'calendario' || v.id === 'cal_sao_joao_nordeste')) {
    alerts.push({ nivel: 'erro', campo: 'territorio', texto: 'Escolha o território (Brasil, região, UF, Região de Saúde ou municípios).' });
  }
  const records = recordSources(variables);
  if (recipe.saida.modo === 'microdado') {
    if (records.length === 0) alerts.push({ nivel: 'erro', campo: 'formato', texto: 'Microdado (uma linha por registro) exige uma fonte de registros: SIH, SIM, SINASC, SINAN ou Painel Oncologia.' });
    if (records.length > 1) alerts.push({ nivel: 'erro', campo: 'formato', texto: `Microdado aceita uma única fonte de registros por planilha; você escolheu ${records.join(', ').toUpperCase()}. Use o modo agregado ou gere coletas separadas.` });
  }
  if (recipe.saida.modo === 'agregado' && recipe.saida.nivel === 'registro') alerts.push({ nivel: 'erro', campo: 'linhas', texto: 'No modo agregado, escolha o nível geográfico de saída.' });
  if (recipe.calendario.indicadores_binarios && recipe.saida.modo === 'agregado' && recipe.periodo.granularidade !== 'dia'
      && variables.some((v) => isBinaryCalendarIndicator(v.id))) {
    alerts.push({ nivel: 'erro', campo: 'granularidade', fonte: 'calendario', texto: 'Para incluir Fim de semana ou Feriado nacional como 0/1, escolha Dia na granularidade de saída ou use Microdado.' });
  }
  const months = monthsInPeriod(recipe.periodo.inicio, recipe.periodo.fim);
  const seen = new Set<string>();
  for (const variable of variables) {
    const key = variable.fonte === 'sisab' ? `sisab_${String(variable.coleta.tipo)}` : variable.fonte;
    if (!seen.has(key)) {
      seen.add(key);
      const specific = SPECIFIC_WARNINGS[key]?.(recipe.periodo);
      if (specific) alerts.push({ nivel: 'aviso', fonte: variable.fonte, texto: specific });
    }
    const availability = availabilityWarning(variable, recipe.periodo);
    if (availability && !SPECIFIC_WARNINGS[key]) alerts.push({ nivel: 'aviso', fonte: variable.fonte, texto: availability });
    if (recipe.saida.modo === 'agregado' && !variable.niveis_geograficos.includes(recipe.saida.nivel as never) && variable.niveis_geograficos[0] !== 'pais') {
      const finest = LEVEL_ORDER.find((level) => variable.niveis_geograficos.includes(level as never));
      if (variable.agregacao === 'nao-agrega' && variable.niveis_geograficos.includes('registro')) {
        alerts.push({ nivel: 'aviso', fonte: variable.fonte, texto: `${variable.rotulo_pt} só existe por registro e será omitida da saída agregada (use-a como estrato ou mude para microdado).` });
      } else if (finest && LEVEL_ORDER.indexOf(finest) > LEVEL_ORDER.indexOf(recipe.saida.nivel)) {
        alerts.push({ nivel: 'aviso', fonte: variable.fonte, texto: `${variable.rotulo_pt} não existe abaixo de ${finest}: o valor será repetido nas unidades de ${recipe.saida.nivel}.` });
      }
    }
    if (recipe.periodo.granularidade === 'dia' && !variable.granularidade_temporal.includes('dia') && !variable.granularidade_temporal.includes('estatico')) {
      alerts.push({ nivel: 'info', fonte: variable.fonte, texto: `${variable.rotulo_pt} não é diária: o valor do mês/ano é repetido em cada dia.` });
    }
  }
  if (records.includes('sih') && recipe.territorio.referencia === 'residencia' && !recipe.territorio.busca_completa && recipe.territorio.ufs_busca.length < 27) {
    alerts.push({ nivel: 'aviso', fonte: 'sih', texto: `Residência: os arquivos do SIH são por UF do hospital. Serão lidas ${recipe.territorio.ufs_busca.join(', ')} (território + vizinhas). Internações de residentes em outras UFs ficam fora desta coleta.` });
  }
  if (records.includes('sih') && recipe.periodo.base_sih === 'data-internacao') {
    alerts.push({ nivel: 'info', fonte: 'sih', texto: `Data da internação: serão lidas também ${recipe.periodo.margem_competencias} competências após ${fmtMonth(recipe.periodo.fim)} para captar AIHs apresentadas depois; AIHs com DT_INTER fora do período são excluídas e contadas no fluxo.` });
  }
  // No microdado a faixa etária é uma coluna do registro; os outros estratos só valem para o agregado.
  if (recipe.saida.estratos.some((e) => e !== 'faixa_etaria') && recipe.saida.modo === 'microdado') alerts.push({ nivel: 'info', texto: 'Estratos valem para o modo agregado; no microdado as colunas já estão por registro.' });
  return alerts;
}

/* ───────────── estimativa de download ───────────── */

export interface SourceEstimate { fonte: SourceId; rotulo: string; arquivos: number; mb: number; segundos: number }

function filesFor(source: SourceDefinition, recipe: CollectionRecipe, variables: readonly VariableDefinition[]): number {
  const months = monthsInPeriod(recipe.periodo.inicio, recipe.periodo.fim)
    + (source.id === 'sih' && recipe.periodo.base_sih === 'data-internacao' ? recipe.periodo.margem_competencias : 0);
  const years = yearsInPeriod(recipe.periodo.inicio, recipe.periodo.fim).length;
  const territoryUfs = new Set(recipe.territorio.municipios.map((m) => m.slice(0, 2))).size || 1;
  const searchUfs = recipe.territorio.ufs_busca.length || territoryUfs;
  const residence = recipe.territorio.referencia === 'residencia';
  // SIH: arquivos por UF do hospital (residência lê também as vizinhas). SIM/SINASC: por UF de residência (ocorrência lê as vizinhas).
  const ufs = source.id === 'sih' ? (residence ? searchUfs : territoryUfs) : ['sim', 'sinasc'].includes(source.id) ? (residence ? territoryUfs : searchUfs) : territoryUfs;
  const municipios = recipe.territorio.municipios.length;
  switch (source.peso.por) {
    case 'uf-mes': {
      if (source.id === 'cnes') {
        const tipos = new Set(variables.filter((v) => v.coleta.conector === 'cnes').map((v) => String(v.coleta.arquivo)));
        return Math.max(1, tipos.size) * Math.max(1, years) * ufs;
      }
      return months * ufs;
    }
    case 'uf-ano': return years * ufs;
    case 'nacional-ano': {
      if (source.id === 'sinan') return years * new Set(variables.filter((v) => v.fonte === 'sinan').map((v) => String(v.coleta.agravo))).size;
      return years;
    }
    case 'nacional': return 1;
    case 'municipio': return municipios;
    case 'requisicao': {
      if (source.id === 'sisab') return months * Math.max(1, new Set(recipe.territorio.municipios.map((m) => m.slice(0, 2))).size) * new Set(variables.filter((v) => v.fonte === 'sisab').map((v) => String(v.coleta.tipo))).size;
      if (source.id === 'altitude') return Math.ceil(municipios / 100) * new Set(variables.filter((v) => v.fonte === 'altitude').map((v) => String(v.coleta.servico))).size;
      if (source.id === 'ibge') return Math.max(1, Math.ceil(municipios / 200)) * Math.max(1, new Set(variables.filter((v) => v.fonte === 'ibge' && v.coleta.conector !== 'geo').map((v) => v.id)).size) * (variables.some((v) => v.id === 'ibge_populacao') ? Math.max(1, years) : 1);
      return Math.max(1, new Set(variables.filter((v) => v.fonte === source.id).map((v) => JSON.stringify(v.coleta))).size);
    }
    default: return 0;
  }
}

/** Estimativa por fonte (arquivos, MB e tempo), em ordem de grandeza, mostrada antes de baixar. */
export function estimateCollection(recipe: CollectionRecipe, index: CatalogIndex): SourceEstimate[] {
  const variables = collectionVariableIds(recipe, index).map((id) => index.byId.get(id)!).filter(Boolean);
  const bySource = new Map<SourceId, VariableDefinition[]>();
  for (const variable of variables) {
    if (variable.coleta.conector === 'geo' || variable.coleta.conector === 'derivacao' || variable.coleta.conector === 'cnes_huf') continue;
    bySource.set(variable.fonte, [...(bySource.get(variable.fonte) ?? []), variable]);
  }
  const out: SourceEstimate[] = [];
  for (const [id, vars] of bySource) {
    const source = index.sourceById.get(id);
    if (!source) continue;
    let arquivos = filesFor(source, recipe, vars);
    let mb = arquivos * source.peso.mb;
    const mortality = vars.filter((v) => v.coleta.conector === 'who_mortality');
    if (mortality.length) {
      const remaining = vars.filter((v) => v.coleta.conector !== 'who_mortality');
      const otherFiles = remaining.length ? filesFor(source, recipe, remaining) : 0;
      const who = estimateWhoMortality(Number(recipe.periodo.inicio.slice(0, 4)), Number(recipe.periodo.fim.slice(0, 4)), mortality);
      arquivos = who.arquivos + otherFiles;
      mb = who.mb + otherFiles * source.peso.mb;
    }
    if (id === 'sih') {
      // Arquivos RD variam muito por UF: SP ~40 MB/mês, SE < 1 MB/mês.
      const weights: Record<string, number> = { SP: 40, MG: 18, RJ: 12, BA: 11, PR: 10, RS: 10, PE: 8, CE: 7, SC: 6, PA: 6, GO: 6, MA: 5 };
      const list = recipe.territorio.referencia === 'residencia' ? recipe.territorio.ufs_busca : [...new Set(recipe.territorio.municipios.map((m) => UF_BY_PREFIX[m.slice(0, 2)] ?? ''))];
      const perMonth = list.reduce((sum, uf) => sum + (weights[uf] ?? 1.5), 0);
      mb = perMonth * (arquivos / Math.max(1, list.length));
    }
    // Tempo: banda conservadora de 2 MB/s + 0,6 s por requisição; NASA POWER ~2 s por município com 3 conexões.
    const segundos = Math.round(mb / 2 + arquivos * (id === 'meteorologia' ? 2 / 3 : 0.6));
    out.push({ fonte: id, rotulo: source.rotulo, arquivos, mb: Math.round(mb * 10) / 10, segundos });
  }
  return out.sort((a, b) => b.mb - a.mb);
}

export function formatDuration(seconds: number): string {
  if (seconds < 60) return `${Math.max(1, seconds)} s`;
  const minutes = Math.round(seconds / 60);
  if (minutes < 60) return `${minutes} min`;
  return `${Math.floor(minutes / 60)} h ${minutes % 60} min`;
}

/** Variáveis que exigem coordenadas das sedes ou nomes oficiais embutidos no CONFIG. */
export function needsSeats(variables: readonly VariableDefinition[]): boolean {
  return variables.some((v) => ['nasa_power', 'altitude'].includes(v.coleta.conector) || v.id === 'sih_distancia_res_int_km' || v.id === 'geo_sede_lat' || v.id === 'geo_sede_lon');
}
export function needsNames(variables: readonly VariableDefinition[]): boolean {
  return variables.some((v) => ['inpe', 'anm_lavra'].includes(v.coleta.conector) || v.id === 'geo_municipio_nome');
}
