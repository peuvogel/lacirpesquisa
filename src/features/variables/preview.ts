/**
 * Prévia das abas de dados antes de rodar o script: a aba `dados` (tabela original, sem comparações), uma aba por
 * comparação e, quando a coleta junta Brasil e mundo, a aba `mundo` (país × ano). As colunas seguem a ordem que
 * lacir_coleta.py grava (montar_tabelas / montar_agregado / montar_microdado / montar_mundo) e as primeiras linhas
 * mostram as chaves reais (unidade × período × grupo).
 * Os valores só existem depois da coleta, por isso aparecem como "…".
 */
import type { CatalogIndex } from './catalog';
import { collectionVariableIds, PERSON_YEARS_COLUMN, selectedRateColumns } from './epidemiologicalRates';
import { SOURCE_SHORT_LABELS, unitToShow } from './territoryVariables';
import { countryName, COUNTRIES } from './countries';
import { macrorregiaoDaUf, type TerritoryModel } from './territorySelection';
import { comparisonCsvName, comparisonSheetNames, WORLD_CSV, WORLD_SHEET } from './comparisons';
import { continentRows, isWhoMortality, worldKeyColumns, worldOptions, worldVariableColumns, WORLD_COVERAGE_COLUMNS, WORLD_LEVEL_COLUMN, WORLD_STATUS_COLUMN, WORLD_SUM_LABEL } from './worldSheet';
import type { CollectionRecipe, Comparison, VariableDefinition } from './types';

export interface PreviewColumn {
  /** Nome que o script gera (chave das edições). */
  original: string;
  /** Nome que vai para o dados.xlsx (igual ao original se não foi renomeado). */
  nome: string;
  origem: string;
  /** Chave que identifica a linha (unidade ou período principal): não pode ser tirada. */
  protegida: boolean;
  /** Unidade de medida da coluna ("m", "mm", "%", "por 100.000 pessoas-ano"…), quando há. */
  unidade?: string;
}

export interface ColumnEdits { excluidas: string[]; renomeadas: Record<string, string> }

export interface TablePreview {
  /** Colunas que vão para o arquivo, na ordem, já com as edições. */
  colunas: PreviewColumn[];
  /** Colunas tiradas na prévia (nomes originais), na ordem em que o script as gera. */
  removidas: PreviewColumn[];
  edicoes: ColumnEdits;
  headers: string[];
  /** De onde vem cada coluna (fonte, "chave", "calculada"…), mostrado embaixo do nome. */
  origens: string[];
  rows: string[][];
  /** Linhas previstas (sem contar estratos, cujos níveis só aparecem nos dados); null = depende dos registros. */
  totalRows: number | null;
  nota: string;
}

// executar() percorre os conectores de registros em ordem alfabética.
const REGISTROS = ['painel', 'sih', 'sim', 'sinan', 'sinasc'];
const FONTE_DO_CONECTOR: Record<string, string> = { sih: 'sih', sim: 'sim', sinasc: 'sinasc', sinan: 'sinan', painel: 'painel-oncologia' };
const AREA = new Set(['cnes', 'cnes_huf', 'sisab', 'ibge_populacao', 'ibge_pessoas_ano', 'sidra', 'geo', 'altitude', 'nasa_power', 'pm25', 'inpe', 'vigitel', 'cfem', 'sigmine', 'anm_producao', 'anm_lavra']);
const EXPOSICOES = new Set(['pm25', 'meteorologia', 'inpe']);
const VALOR = '…';
const MAX_LINHAS = 8;

const conector = (v: VariableDefinition) => String(v.coleta.conector);
const tipoColeta = (v: VariableDefinition) => String(v.coleta.tipo ?? '');
const campo = (v: VariableDefinition) => String(v.coleta.campo ?? v.coluna);

/** Mesmo nome de coluna agregada do script (nome_agregado). */
export function aggregateName(v: VariableDefinition): string {
  if (v.agregacao === 'soma' && v.tipo === 'binaria') return `n_${v.coluna}`;
  if (v.agregacao === 'soma' || v.agregacao === 'media' || v.agregacao === 'mediana') return `${v.coluna}_${v.agregacao}`;
  return v.coluna;
}

/** Níveis que acrescentam ao microdado as colunas da unidade do registro (município e total não acrescentam). */
export const MICRODADO_COM_REGIAO: ReadonlySet<string> = new Set(['regiao-saude', 'macro-saude', 'uf', 'macrorregiao']);
const NOME_REGIAO: Record<string, string> = { 'regiao-saude': 'a Região de Saúde', 'macro-saude': 'a Macro de Saúde', uf: 'a UF', macrorregiao: 'a macrorregião' };

function unitColumns(nivel: string): string[] {
  return ({ municipio: ['codmun6', 'municipio', 'uf'], 'regiao-saude': ['cod_regiao_saude', 'nome_regiao_saude', 'uf'], 'macro-saude': ['cod_macro_saude', 'nome_macro_saude', 'uf'],
    uf: ['uf'], macrorregiao: ['macrorregiao'], brasil: ['territorio'] } as Record<string, string[]>)[nivel] ?? ['codmun6', 'municipio', 'uf'];
}

/** Mesmo rótulo do script (rotulo_territorio) para a linha "total do território". */
export function territoryLabel(recipe: CollectionRecipe): string {
  const sel = recipe.territorio.selecoes ?? [];
  const incluidos = sel.filter((s) => !s.excluir && s.rotulo).map((s) => s.rotulo);
  const excluidos = sel.filter((s) => s.excluir && s.rotulo).map((s) => s.rotulo);
  if (!incluidos.length) return 'Território da coleta';
  const rotulo = incluidos.slice(0, 3).join(' + ') + (incluidos.length > 3 ? ` + ${incluidos.length - 3} seleções` : '');
  return rotulo + (excluidos.length ? `, exceto ${excluidos.slice(0, 3).join(', ')}` : '');
}

function unitRows(nivel: string, municipios: readonly string[], model: TerritoryModel, totalLabel = 'Brasil'): string[][] {
  const seen = new Map<string, string[]>();
  for (const cm of municipios) {
    const m = model.municipios.get(cm);
    if (!m) continue;
    const row = nivel === 'regiao-saude' ? [m.regiao, model.regioes.get(m.regiao)?.nome ?? '', m.uf]
      : nivel === 'macro-saude' ? [m.macro, model.macros.get(m.macro)?.nome ?? '', m.uf]
        : nivel === 'uf' ? [m.uf] : nivel === 'macrorregiao' ? [macrorregiaoDaUf(m.uf)] : nivel === 'brasil' ? [totalLabel] : [cm, m.nome, m.uf];
    if (!seen.has(row[0]!)) seen.set(row[0]!, row);
  }
  return [...seen.values()];
}

function periodColumns(grao: string): string[] {
  return grao === 'dia' ? ['data', 'ano', 'mes'] : grao === 'mes' ? ['data_mes', 'ano', 'mes'] : ['ano'];
}

function periodRows(recipe: CollectionRecipe): { rows: string[][]; total: number } {
  const [ai, mi] = recipe.periodo.inicio.split('-').map(Number) as [number, number];
  const [af, mf] = recipe.periodo.fim.split('-').map(Number) as [number, number];
  const grao = recipe.periodo.granularidade;
  if (grao === 'ano') {
    const rows = Array.from({ length: Math.max(0, af - ai + 1) }, (_, i) => [String(ai + i)]);
    return { rows, total: rows.length };
  }
  if (grao === 'mes') {
    const total = Math.max(0, (af - ai) * 12 + (mf - mi) + 1);
    const rows = Array.from({ length: Math.min(total, MAX_LINHAS) }, (_, i) => {
      const k = mi - 1 + i; const a = ai + Math.floor(k / 12); const m = (k % 12) + 1;
      return [`${a}-${String(m).padStart(2, '0')}-01`, String(a), String(m)];
    });
    return { rows, total };
  }
  // Dia: o período pode começar e terminar no meio do mês (dia_inicio e dia_fim da receita).
  const inicio = Date.UTC(ai, mi - 1, recipe.periodo.dia_inicio ?? 1);
  const fim = recipe.periodo.dia_fim ? Date.UTC(af, mf - 1, Math.min(recipe.periodo.dia_fim, new Date(Date.UTC(af, mf, 0)).getUTCDate())) : Date.UTC(af, mf, 0);
  const total = Math.round((fim - inicio) / 86_400_000) + 1;
  const rows = Array.from({ length: Math.min(total, MAX_LINHAS) }, (_, i) => {
    const d = new Date(inicio + i * 86_400_000);
    return [d.toISOString().slice(0, 10), String(d.getUTCFullYear()), String(d.getUTCMonth() + 1)];
  });
  return { rows, total };
}

function calendarColumns(vars: VariableDefinition[], cab: string[], grao: string, harmonicos: number, microdado: boolean): string[] {
  const out: string[] = [];
  for (const v of vars.filter((x) => conector(x) === 'calendario')) {
    const c = campo(v);
    if (c === 'harmonicos') {
      const k = Math.max(1, harmonicos || 2);
      if (microdado) { for (let i = 1; i <= k; i += 1) out.push(`sen${i}`); for (let i = 1; i <= k; i += 1) out.push(`cos${i}`); }
      else for (let i = 1; i <= k; i += 1) out.push(`sen${i}`, `cos${i}`);
      continue;
    }
    if (microdado) { out.push([...cab, ...out].includes(c) ? `cal_${c}` : c); continue; }
    if ((c === 'data' || c === 'ano' || c === 'mes') && cab.includes(c)) continue;
    if (v.tipo === 'binaria' && grao !== 'dia') out.push(`dias_${c}`);
    else if (((c === 'dia_semana' || c === 'data') && grao !== 'dia') || ((c === 'mes' || c === 'trimestre') && grao === 'ano')) continue;
    else out.push(c);
  }
  return out;
}

/** Origem curta de cada coluna, deduzida do nome (mesmas regras de nomes do script). */
function originsFor(headers: readonly string[], vars: readonly VariableDefinition[], recipe: CollectionRecipe, index: CatalogIndex): string[] {
  const fonte = (v: VariableDefinition) => SOURCE_SHORT_LABELS[v.fonte] ?? index.sourceById.get(v.fonte)?.rotulo ?? v.fonte;
  const byCol = new Map<string, string>();
  for (const v of vars) {
    const f = conector(v) === 'calendario' ? 'calendário' : conector(v) === 'derivacao' ? 'calculada' : fonte(v);
    for (const nome of [v.coluna, aggregateName(v), `recorte_${v.coluna}`, `dias_${campo(v)}`, campo(v)]) if (!byCol.has(nome)) byCol.set(nome, f);
  }
  const chaves = new Set(['codmun6', 'municipio', 'uf', 'cod_regiao_saude', 'nome_regiao_saude', 'cod_macro_saude', 'nome_macro_saude', 'macrorregiao', 'territorio', 'data', 'data_mes', 'ano', 'mes', 'iso3', 'pais']);
  const grupos = new Set((recipe.comparacoes ?? []).map((c) => c.coluna));
  const estratos = new Set(recipe.saida.estratos ?? []);
  const taxas = new Set(selectedRateColumns(recipe, index).map((rate) => rate.coluna));
  const cobertura = new Set<string>([WORLD_STATUS_COLUMN, ...WORLD_COVERAGE_COLUMNS]);
  return headers.map((h) => {
    if (grupos.has(h) || h === 'n_registros_grupo') return 'grupo';
    if (h === WORLD_LEVEL_COLUMN) return 'chave';
    if (cobertura.has(h)) return 'cobertura (OMS)';
    // Medida da OMS separada por sexo ou faixa etária: a origem da medida.
    const estrato = /^(.+)_(masc|fem|\d+a\d+|85mais)$/.exec(h);
    if (estrato && byCol.has(estrato[1]!) && !byCol.has(h)) return `${byCol.get(estrato[1]!)} (${/masc|fem/.test(estrato[2]!) ? 'sexo' : 'faixa etária'})`;
    if (estratos.has(h as never) || h === 'faixa_etaria') return 'estrato';
    if (chaves.has(h)) return 'chave';
    if (/^(sen|cos)\d+$/.test(h) || h.startsWith('cal_')) return 'calendário';
    if (h === 'pessoas_ano' || h === 'populacao_periodo' || h === 'denominador' || h === PERSON_YEARS_COLUMN || h.startsWith('taxa_') || taxas.has(h)) return 'calculada';
    if (h.startsWith('registros_')) return SOURCE_SHORT_LABELS[h.slice(10).replace(/_/g, '-') as never] ?? 'registros';
    const lag = /^(.+)_(lag\d+|mm\d+)$/.exec(h);
    if (lag && byCol.has(lag[1]!)) return `${byCol.get(lag[1]!)} (${lag[2]!.startsWith('lag') ? 'defasagem' : 'média móvel'})`;
    return byCol.get(h) ?? '';
  });
}

/** Unidade de cada coluna, pelos mesmos nomes do script (agregada, lag, média móvel, taxa). */
function unitsFor(headers: readonly string[], vars: readonly VariableDefinition[], recipe: CollectionRecipe, index: CatalogIndex): string[] {
  const porColuna = new Map<string, string>();
  for (const v of vars) {
    // O cabeçalho da prévia mostra o nome da coluna, não o rótulo: a unidade aparece mesmo quando o rótulo já a traz
    // ("Altitude da sede (m)" vira a coluna altitude_sede_m, que sozinha não diz que é metro).
    const u = unitToShow(v, '');
    if (!u) continue;
    for (const nome of [v.coluna, aggregateName(v), campo(v)]) if (!porColuna.has(nome)) porColuna.set(nome, u);
  }
  for (const rate of selectedRateColumns(recipe, index)) if (rate.unidade) porColuna.set(rate.coluna, rate.unidade);
  return headers.map((h) => porColuna.get(h) ?? porColuna.get(/^(.+)_(lag\d+|mm\d+)$/.exec(h)?.[1] ?? '') ?? '');
}

const PROTEGIDAS = new Set(['codmun6', 'cod_regiao_saude', 'cod_macro_saude', 'territorio', 'data', 'data_mes', 'iso3']);

/** Nome de coluna válido para CSV/planilha e para os pacotes de análise: letras, números e "_", sem espaços. */
export const NOME_COLUNA_VALIDO = /^[A-Za-z_][A-Za-z0-9_]*$/;

/** Uma aba da planilha gerada: `dados`, a de uma comparação ou a do mundo. */
export interface SheetPreview {
  aba: string;
  csv: string;
  /** Coluna do grupo (só nas abas de comparação). */
  coluna?: string;
  preview: TablePreview;
}

/** Que parte da coleta vai para a aba: a do Brasil (aba `dados` e comparações) ou a do mundo (país × ano). */
type Parte = 'nacional' | 'mundo';
const isWorld = (v: VariableDefinition) => v.fonte === 'internacional';

/** Variáveis da coleta (com dependências) separadas em Brasil e mundo. */
function splitWorld(recipe: CollectionRecipe, index: CatalogIndex) {
  const vars = collectionVariableIds(recipe, index).map((id) => index.byId.get(id)).filter((v): v is VariableDefinition => Boolean(v));
  return { nacionais: vars.filter((v) => !isWorld(v)), mundo: vars.filter(isWorld) };
}

/** Coleta só do mundo: a aba `dados` já é país × ano. */
const onlyWorld = (recipe: CollectionRecipe, index: CatalogIndex) => {
  const { nacionais, mundo } = splitWorld(recipe, index);
  return mundo.length > 0 && nacionais.length === 0;
};

/** Brasil e mundo juntos: o mundo vai para a aba `mundo`. */
export const hasWorldSheet = (recipe: CollectionRecipe, index: CatalogIndex) => {
  const { nacionais, mundo } = splitWorld(recipe, index);
  return mundo.length > 0 && nacionais.length > 0;
};

/** Comparações que viram aba: com grupos e fora de coletas só do mundo (país × ano). */
export function activeComparisons(recipe: CollectionRecipe, index: CatalogIndex): Comparison[] {
  return onlyWorld(recipe, index) ? [] : (recipe.comparacoes ?? []).filter((c) => c.grupos.length > 0);
}

/** Aba `dados`: a tabela original, sem as colunas de grupo (as comparações têm abas próprias). */
export function buildTablePreview(recipe: CollectionRecipe, index: CatalogIndex, model: TerritoryModel): TablePreview {
  const preview = previewWithEdits({ ...recipe, comparacoes: [] }, index, model);
  const n = activeComparisons(recipe, index).length;
  const extras = [
    n ? (n === 1 ? 'A comparação fica numa aba própria.' : `As ${n} comparações ficam em abas próprias.`) : '',
    hasWorldSheet(recipe, index) ? `As variáveis do mundo (país × ano) ficam na aba ${WORLD_SHEET}.` : '',
  ].filter(Boolean);
  return extras.length ? { ...preview, nota: `${preview.nota} ${extras.join(' ')}` } : preview;
}

/** Aba do mundo (país × ano) de uma coleta que também tem dados do Brasil. */
export function buildWorldPreview(recipe: CollectionRecipe, index: CatalogIndex, model: TerritoryModel): TablePreview {
  return previewWithEdits({ ...recipe, comparacoes: [] }, index, model, [], 'mundo');
}

/** Aba de uma comparação: a mesma tabela, com a coluna do grupo (protegida) e só o que cai em algum grupo. */
export function buildComparisonPreview(recipe: CollectionRecipe, comparison: Comparison, index: CatalogIndex, model: TerritoryModel): TablePreview {
  return previewWithEdits({ ...recipe, comparacoes: [comparison] }, index, model, [comparison.coluna]);
}

/** Todas as abas de dados da planilha, na ordem do arquivo: `dados`, uma por comparação e a do mundo. */
export function buildWorkbookPreview(recipe: CollectionRecipe, index: CatalogIndex, model: TerritoryModel): SheetPreview[] {
  const comparacoes = activeComparisons(recipe, index);
  const nomes = comparisonSheetNames(comparacoes);
  return [
    { aba: 'dados', csv: 'dados.csv', preview: buildTablePreview(recipe, index, model) },
    ...comparacoes.map((c, i) => ({ aba: nomes[i]!, csv: comparisonCsvName(c.coluna), coluna: c.coluna, preview: buildComparisonPreview(recipe, c, index, model) })),
    ...(hasWorldSheet(recipe, index) ? [{ aba: WORLD_SHEET, csv: WORLD_CSV, preview: buildWorldPreview(recipe, index, model) }] : []),
  ];
}

function previewWithEdits(recipe: CollectionRecipe, index: CatalogIndex, model: TerritoryModel, extraProtected: readonly string[] = [], parte: Parte = 'nacional'): TablePreview {
  const base = buildTablePreviewBase(recipe, index, model, parte);
  const vars = collectionVariableIds(recipe, index).map((id) => index.byId.get(id)).filter((v): v is VariableDefinition => Boolean(v));
  const origens = originsFor(base.headers, vars, recipe, index);
  const unidades = unitsFor(base.headers, vars, recipe, index);
  // Protegida: a 1ª coluna que identifica a unidade e a 1ª do período (ou uf/ano/macrorregião quando são as únicas).
  const protegidas = new Set(base.headers.filter((h) => PROTEGIDAS.has(h) || extraProtected.includes(h)));
  if (!base.headers.some((h) => ['codmun6', 'cod_regiao_saude', 'cod_macro_saude', 'territorio', 'iso3'].includes(h)) && ['uf', 'macrorregiao'].includes(base.headers[0] ?? '')) protegidas.add(base.headers[0]!);
  if (!base.headers.some((h) => h === 'data' || h === 'data_mes') && base.headers.includes('ano')) protegidas.add('ano');
  const excluidas = new Set((recipe.saida.colunas_excluidas ?? []).filter((c) => !protegidas.has(c)));
  const renomeadas = recipe.saida.colunas_renomeadas ?? {};
  const todas = base.headers.map((h, i): PreviewColumn => ({ original: h, nome: renomeadas[h] || h, origem: origens[i] ?? '', protegida: protegidas.has(h), ...(unidades[i] ? { unidade: unidades[i] } : {}) }));
  const mantidas = todas.map((c, i) => [c, i] as const).filter(([c]) => !excluidas.has(c.original));
  return {
    ...base,
    colunas: mantidas.map(([c]) => c),
    removidas: todas.filter((c) => excluidas.has(c.original)),
    edicoes: { excluidas: [...excluidas], renomeadas: { ...renomeadas } },
    headers: mantidas.map(([c]) => c.nome),
    origens: mantidas.map(([c]) => c.origem),
    rows: base.rows.map((row) => mantidas.map(([, i]) => row[i] ?? '')),
  };
}

function buildTablePreviewBase(recipe: CollectionRecipe, index: CatalogIndex, model: TerritoryModel, parte: Parte = 'nacional'): Omit<TablePreview, 'origens' | 'colunas' | 'removidas' | 'edicoes'> {
  const { nacionais, mundo } = splitWorld(recipe, index);
  // Só mundo: a aba dados é país × ano. Brasil e mundo: a aba dados fica com o Brasil e a aba mundo com o resto.
  const vars = parte === 'mundo' || !nacionais.length ? mundo : nacionais;
  const ids = new Set(vars.map((v) => v.id));
  const saida = recipe.saida;
  const comparacoes = (recipe.comparacoes ?? []).filter((c) => c.grupos.length > 0);
  const compCols = comparacoes.map((c) => c.coluna);

  // Internacional: país × ano (e, se pedidas nas opções de "Óbitos no mundo", somas por continente e mundo).
  if (vars.some(isWorld)) {
    const intl = vars.filter(isWorld);
    const mundoOpcoes = worldOptions(recipe);
    const oms = intl.some(isWhoMortality);
    // "WLD" (total mundial do Banco Mundial e do GHO) vira a linha do mundo quando a soma mundial é pedida.
    const paises = recipe.paises?.length ? recipe.paises.filter((iso) => iso !== 'WLD' || !mundoOpcoes.linhas.includes('mundo')) : COUNTRIES.map((c) => c.iso3);
    const anos = Array.from({ length: Number(recipe.periodo.fim.slice(0, 4)) - Number(recipe.periodo.inicio.slice(0, 4)) + 1 }, (_, i) => Number(recipe.periodo.inicio.slice(0, 4)) + i);
    const chaves = worldKeyColumns(intl, mundoOpcoes);
    const colunas = intl.flatMap((v) => worldVariableColumns(v, mundoOpcoes));
    const somas = mundoOpcoes.linhas.some((l) => l !== 'pais');
    const linha = (iso: string, nome: string, ano: number, nivel: string, situacao: string, cobertura: [string, string]) => [iso, nome, String(ano),
      ...(somas ? [nivel] : []), ...(oms ? [situacao] : []), ...(oms && somas ? cobertura : []), ...colunas.map(() => VALOR)];
    const continentes = continentRows();
    const amostra = [
      ...(mundoOpcoes.linhas.includes('pais') ? paises.slice(0, 3).flatMap((iso) => anos.slice(0, 2).map((a) => linha(iso, countryName(iso), a, 'pais', 'reportou', ['', '']))) : []),
      ...(mundoOpcoes.linhas.includes('continente') ? continentes.slice(0, 2).map((c) => linha('', c.rotulo, anos[0]!, 'continente', `soma dos que reportaram`, [VALOR, VALOR])) : []),
      ...(mundoOpcoes.linhas.includes('mundo') ? anos.slice(0, 2).map((a) => linha('WLD', WORLD_SUM_LABEL, a, 'mundo', `soma dos que reportaram`, [VALOR, VALOR])) : []),
    ];
    const total = anos.length * ((mundoOpcoes.linhas.includes('pais') ? paises.length : 0) + (mundoOpcoes.linhas.includes('continente') ? continentes.length : 0) + (mundoOpcoes.linhas.includes('mundo') ? 1 : 0));
    const notas = [
      mundoOpcoes.linhas.includes('pais') ? (oms ? 'Uma linha por país × ano; quem não reportou à OMS no ano entra com os dados da OMS vazios e "sem dado".' : 'Uma linha por país × ano (só entram as combinações que a fonte publica).') : '',
      somas ? 'Continente e mundo somam só os países que reportaram à OMS no ano (paises_com_dado_oms e paises_sem_dado_oms dizem quantos).' : '',
    ].filter(Boolean);
    return { headers: [...chaves, ...colunas], rows: amostra.slice(0, MAX_LINHAS), totalRows: total, nota: notas.join(' ') };
  }

  const registros = REGISTROS.filter((c) => vars.some((v) => conector(v) === c)).map((c) => FONTE_DO_CONECTOR[c]!);
  const area = vars.filter((v) => AREA.has(conector(v)));
  const expos = area.filter((v) => EXPOSICOES.has(v.fonte));
  const lags = ids.has('deriv_lags') ? (saida.lags ?? []).filter((k) => k > 0) : [];
  const mm = ids.has('deriv_media_movel') ? Number(saida.media_movel || 0) : 0;

  // Microdado: uma linha por registro (da primeira fonte de registros).
  if (saida.modo === 'microdado' && registros.length) {
    const fonte = registros[0]!;
    const campos = vars.filter((v) => v.fonte === fonte && tipoColeta(v) === 'campo');
    const recortes = vars.filter((v) => v.fonte === fonte && tipoColeta(v) === 'recorte');
    // De Região de Saúde para cima, cada registro ganha as colunas da sua unidade (mesma regra de montar_microdado).
    const regiao = MICRODADO_COM_REGIAO.has(saida.nivel) ? unitColumns(saida.nivel) : [];
    const cab = [...campos.map((v) => v.coluna), ...regiao, ...compCols, ...recortes.map((v) => `recorte_${v.coluna}`)];
    if ((saida.estratos ?? []).includes('faixa_etaria') && campos.some((v) => v.coluna === 'idade_anos')) cab.push('faixa_etaria');
    cab.push(...area.map((v) => v.coluna));
    for (const v of expos) for (const k of lags) cab.push(`${v.coluna}_lag${k}`);
    cab.push(...calendarColumns(vars, cab, recipe.periodo.granularidade, saida.harmonicos, true));
    return { headers: cab, rows: Array.from({ length: 4 }, () => cab.map(() => VALOR)), totalRows: null,
      nota: `Uma linha por registro (internação, óbito ou notificação)${regiao.length ? `, com ${NOME_REGIAO[saida.nivel]} de cada registro` : ''}; a quantidade só se sabe depois da coleta.` };
  }

  // Agregado: unidade × período (× estratos × grupos).
  const soCalendarioSemTerritorio = !recipe.territorio.municipios.length && vars.length > 0 && vars.every((v) => v.fonte === 'calendario');
  const colunasUnidade = soCalendarioSemTerritorio ? [] : unitColumns(saida.nivel);
  const estratos = saida.estratos ?? [];
  const contagem: string[] = [];
  const campos: string[] = [];
  for (const fonte of registros) {
    const recortes = vars.filter((v) => v.fonte === fonte && tipoColeta(v) === 'recorte');
    contagem.push(...recortes.map((v) => v.coluna));
    if (!recortes.length) contagem.push(`registros_${fonte.replace(/-/g, '_')}`);
    campos.push(...vars.filter((v) => v.fonte === fonte && tipoColeta(v) === 'campo' && v.agregacao !== 'nao-agrega').map(aggregateName));
  }
  if (comparacoes.some((c) => c.grupos.some((g) => g.recortes?.length))) contagem.push('n_registros_grupo');
  const cab = [...colunasUnidade, ...periodColumns(recipe.periodo.granularidade), ...estratos, ...compCols, ...contagem, ...campos, ...area.map((v) => v.coluna)];
  for (const v of expos) {
    for (const k of lags) cab.push(`${v.coluna}_lag${k}`);
    if (mm > 1) cab.push(`${v.coluna}_mm${mm}`);
  }
  cab.push(...calendarColumns(vars, cab, recipe.periodo.granularidade, saida.harmonicos, false));
  if (ids.has('deriv_taxa')) {
    cab.push(saida.denominador === 'pessoas_ano' ? 'pessoas_ano' : saida.denominador === 'populacao' ? 'populacao_periodo' : 'denominador');
    cab.push(...contagem.map((c) => `taxa_${c}`));
  }
  const rates = selectedRateColumns(recipe, index);
  if (rates.some((rate) => rate.denominador === PERSON_YEARS_COLUMN)) cab.push(PERSON_YEARS_COLUMN);
  cab.push(...rates.map((rate) => rate.coluna));

  const unidades = soCalendarioSemTerritorio ? [[]] : unitRows(saida.nivel, recipe.territorio.municipios, model, territoryLabel(recipe));
  const periodos = periodRows(recipe);
  const grupos = comparacoes.reduce<string[][]>((acc, c) => acc.flatMap((combo) => c.grupos.map((g) => [...combo, g.nome])), [[]]);
  const fixos = colunasUnidade.length + periodColumns(recipe.periodo.granularidade).length;
  const rows: string[][] = [];
  // Amostra variada: algumas unidades × os primeiros períodos (em vez de 8 meses do mesmo município).
  const porUnidade = Math.max(1, Math.min(periodos.rows.length, Math.ceil(MAX_LINHAS / Math.max(1, Math.min(unidades.length, 4) * grupos.length))));
  for (const u of unidades) {
    for (const p of periodos.rows.slice(0, porUnidade)) {
      for (const g of grupos) {
        if (rows.length >= MAX_LINHAS) break;
        rows.push([...u, ...p, ...estratos.map(() => VALOR), ...g, ...cab.slice(fixos + estratos.length + g.length).map(() => VALOR)]);
      }
    }
  }
  const total = unidades.length * periodos.total * grupos.length;
  return {
    headers: cab, rows, totalRows: total,
    nota: `Uma linha por ${soCalendarioSemTerritorio ? '' : colunasUnidade[0] === 'codmun6' ? 'município × ' : 'unidade × '}${recipe.periodo.granularidade === 'dia' ? 'dia' : recipe.periodo.granularidade === 'mes' ? 'mês' : 'ano'}`
      + (grupos.length > 1 ? ' × grupo' : '') + (estratos.length ? ' × nível de cada estrato (multiplica as linhas)' : '') + '. Os valores (…) são preenchidos quando o script roda.',
  };
}
