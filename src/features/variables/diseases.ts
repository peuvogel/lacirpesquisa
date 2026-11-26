/**
 * Passo 1 do coletor: doenças (e grupos de procedimentos) e o que contar de cada uma. Cada patologia do catálogo
 * tem recortes por fonte (internações no SIH, óbitos no SIM, casos do Painel Oncologia, notificações no SINAN,
 * nascidos vivos no SINASC). Doenças agrupadas viram uma coluna só por desfecho: um recorte novo com a união dos
 * códigos dos membros, em que cada registro conta uma vez (mesmo que atenda a mais de uma doença do grupo).
 */
import type { CatalogIndex } from './catalog';
import { normalizeSearch } from './catalog';
import { whoRateId } from './whoMortalityCatalog';
import type { AreaItem, ClinicalArea, CollectionSpec, DiseaseBlock, DiseaseGroup, MeasureId, SourceId, VariableDefinition } from './types';

export interface MeasureInfo {
  id: MeasureId;
  /** Rótulo da linha no cartão da doença. */
  label: string;
  /** Prefixo do rótulo das colunas de grupo (mesmo padrão do catálogo). */
  prefix: string;
  fonte: SourceId;
  /** Campo da coleta que guarda os códigos (o script lê qualquer um deles como lista de prefixos). */
  campo: 'diag' | 'causa' | 'painel' | 'diag_esp' | 'anomalia' | 'proc';
  coluna: (slug: string) => string;
}

export const MEASURES: readonly MeasureInfo[] = [
  { id: 'internacoes', label: 'Internações (SIH)', prefix: 'Internações', fonte: 'sih', campo: 'diag', coluna: (s) => `aih_${s}` },
  { id: 'procedimentos', label: 'Internações com o procedimento (SIH)', prefix: 'Internações', fonte: 'sih', campo: 'proc', coluna: (s) => `aih_proc_${s}` },
  { id: 'obitos_cb', label: 'Óbitos, causa básica (SIM)', prefix: 'Óbitos', fonte: 'sim', campo: 'causa', coluna: (s) => `obitos_${s}_cb` },
  { id: 'obitos_qm', label: 'Óbitos, qualquer menção (SIM)', prefix: 'Óbitos', fonte: 'sim', campo: 'causa', coluna: (s) => `obitos_${s}_qm` },
  { id: 'painel', label: 'Casos (Painel Oncologia)', prefix: 'Painel Oncologia: casos de', fonte: 'painel-oncologia', campo: 'painel', coluna: (s) => `casos_po_${s}` },
  { id: 'notificacoes', label: 'Notificações (SINAN)', prefix: 'Notificações', fonte: 'sinan', campo: 'diag_esp', coluna: (s) => `notificacoes_${s}` },
  { id: 'nascidos', label: 'Nascidos vivos com a anomalia (SINASC)', prefix: 'Nascidos com', fonte: 'sinasc', campo: 'anomalia', coluna: (s) => `nascidos_${s}` },
  // Mundo: WHO Mortality Database (causa básica, país × ano). Fica por último: nunca é o desfecho padrão.
  { id: 'obitos_oms', label: 'Óbitos no mundo (OMS)', prefix: 'Óbitos no mundo', fonte: 'internacional', campo: 'causa', coluna: (s) => `obitos_oms_${s}` },
  { id: 'taxa_oms', label: 'Mortalidade padronizada no mundo (OMS)', prefix: 'Mortalidade padronizada no mundo', fonte: 'internacional', campo: 'causa', coluna: (s) => `taxa_oms_${s}` },
];
export const MEASURE_BY_ID = new Map(MEASURES.map((m) => [m.id, m]));

/** Desfecho do mundo (OMS): fica numa aba própria da planilha, por país × ano. */
export const isWorldMeasure = (m: MeasureId) => m === 'obitos_oms' || m === 'taxa_oms';

/**
 * Outras séries da OMS para uma doença do passo 1 (além de óbitos e taxa padronizada): aparecem nas opções de "Óbitos
 * no mundo" da linha. As estimativas de tuberculose vêm do Global TB Programme.
 */
export const WORLD_EXTRAS: Readonly<Record<string, readonly string[]>> = {
  tuberculose: ['who_tb_incidencia_100k', 'who_tb_mortalidade_100k', 'who_tb_incidencia_100k_lo', 'who_tb_incidencia_100k_hi'],
};

/** Que desfecho uma variável conta (recortes de registros e óbitos da OMS; o resto não é "desfecho de doença"). */
export function measureOf(v: VariableDefinition): MeasureId | null {
  if (v.coleta.conector === 'who_mortality' && v.coleta.medida === 'obitos') return 'obitos_oms';
  if (v.coleta.conector === 'who_mortality' && v.coleta.medida === 'taxa_padronizada') return 'taxa_oms';
  if (!v.recorte || v.coleta.tipo !== 'recorte' || v.coleta.todos) return null;
  switch (v.fonte) {
    case 'sih': return v.coleta.proc ? 'procedimentos' : 'internacoes';
    case 'sim': return v.coleta.mencao === 'qualquer' ? 'obitos_qm' : 'obitos_cb';
    case 'painel-oncologia': return 'painel';
    case 'sinan': return 'notificacoes';
    case 'sinasc': return 'nascidos';
    default: return null;
  }
}

export interface DiseaseOption {
  item: AreaItem;
  area: ClinicalArea;
  /** Variáveis de cada desfecho, a principal primeiro. */
  measures: Map<MeasureId, VariableDefinition[]>;
}

const sameCodes = (a: readonly string[] = [], b: readonly string[] = []) => a.length === b.length && a.every((x) => b.includes(x));
/** Mesmos CIDs ignorando ponto, espaço e o tipo de traço do intervalo (a OMS grava "C34.0"; o catálogo, "J60-J65"). */
const compactCodes = (codes: readonly string[] = []) => [...new Set(codes.map((c) => c.toUpperCase().replace(/[.\s]/g, '').replace(/[–—]/g, '-')))].sort().join(',');
const sameCodesLoose = (a?: readonly string[], b?: readonly string[]) => Boolean(a?.length && b?.length) && compactCodes(a) === compactCodes(b);

/** Doenças e grupos de procedimentos do catálogo, com os desfechos disponíveis de cada um. */
export function diseaseOptions(index: CatalogIndex): DiseaseOption[] {
  return (index.catalog.areas ?? []).filter((area) => area.tipo !== 'contexto').flatMap((area) => area.itens.map((item) => {
    const measures = new Map<MeasureId, VariableDefinition[]>();
    for (const id of item.variaveis) {
      const v = index.byId.get(id);
      const m = v && measureOf(v);
      if (!v || !m) continue;
      measures.set(m, [...(measures.get(m) ?? []), v]);
    }
    // Mundo: só a causa da OMS com os mesmos CIDs da doença (as outras ficam em "Países e mundo").
    const who = [...(index.variablesByItem.get(item.id) ?? [])].map((id) => index.byId.get(id))
      .find((v): v is VariableDefinition => Boolean(v) && measureOf(v!) === 'obitos_oms' && sameCodesLoose(v!.codigos?.cid, item.cids));
    if (who) {
      measures.set('obitos_oms', [who]);
      // A taxa padronizada da mesma causa (a do catálogo, se houver, senão a gerada a partir dos óbitos).
      const taxa = index.byId.get(whoRateId(who.id));
      if (taxa) measures.set('taxa_oms', [taxa]);
    } else if (measures.has('taxa_oms') && !measures.has('obitos_oms')) {
      measures.delete('taxa_oms');
    }
    // Principal = a que tem exatamente os CIDs da doença (ex.: J86 inteiro, não J86.0 nem J85+J86+J90).
    for (const [m, list] of measures) {
      const main = list.find((v) => sameCodes(v.codigos?.cid, item.cids)) ?? list[0]!;
      measures.set(m, [main, ...list.filter((v) => v !== main)]);
    }
    return { item, area, measures };
  })).filter((d) => d.measures.size > 0);
}

/** Primeiro desfecho marcado ao escolher uma doença: internações, se houver. */
export function defaultMeasure(option: DiseaseOption): VariableDefinition | undefined {
  for (const m of ['internacoes', 'procedimentos', 'painel', 'obitos_cb', 'nascidos', 'notificacoes', 'obitos_qm'] as MeasureId[]) {
    const main = option.measures.get(m)?.[0];
    if (main) return main;
  }
  return undefined;
}

/** Doença a que um recorte selecionado pertence (a de CIDs iguais, senão a primeira). */
export function diseaseOfVariable(options: readonly DiseaseOption[], variableId: string): DiseaseOption | undefined {
  const holders = options.filter((d) => [...d.measures.values()].some((list) => list.some((v) => v.id === variableId)));
  return holders.find((d) => [...d.measures.values()].some((list) => list[0]?.id === variableId)) ?? holders[0];
}

/**
 * Doença (linha do passo 1) em que entra uma variável escolhida na busca do topo: a do recorte, ou a doença que tem a
 * série da OMS entre as opções de "Óbitos no mundo" (ex.: estimativas de tuberculose). Fora disso, nenhuma.
 */
export function diseaseOfSearchVariable(options: readonly DiseaseOption[], v: VariableDefinition | undefined): DiseaseOption | undefined {
  if (!v) return undefined;
  if (measureOf(v)) return diseaseOfVariable(options, v.id);
  return options.find((d) => WORLD_EXTRAS[d.item.id]?.includes(v.id));
}

/* ───────────── grupos de doenças → uma coluna por desfecho ───────────── */

export const groupSlug = (nome: string) => normalizeSearch(nome).replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 32) || 'grupo';

/** Nome de coluna de cada grupo, sem repetir (dois grupos com o mesmo nome ganham _2, _3…). */
export function groupSlugs(groups: readonly DiseaseGroup[]): Map<string, string> {
  const usados = new Map<string, number>();
  return new Map(groups.map((g) => {
    const base = groupSlug(g.nome);
    const n = (usados.get(base) ?? 0) + 1;
    usados.set(base, n);
    return [g.id, n === 1 ? base : `${base}_${n}`];
  }));
}

/** Por que um desfecho não pode virar coluna do grupo (vazio = pode). */
export function groupMeasureIssue(group: Pick<DiseaseGroup, 'itens'>, measure: MeasureId, options: readonly DiseaseOption[]): string {
  const members = group.itens.map((id) => options.find((d) => d.item.id === id)).filter((d): d is DiseaseOption => Boolean(d));
  const faltam = members.filter((d) => !d.measures.get(measure)?.length).map((d) => d.item.rotulo);
  if (faltam.length) return `Sem esse desfecho no catálogo: ${faltam.join(', ')}.`;
  const mains = members.map((d) => d.measures.get(measure)![0]!);
  const spec = (v: VariableDefinition) => v.coleta;
  if (measure === 'notificacoes' && !mains.every((v) => spec(v).regra === 'diag_esp' && spec(v).agravo === spec(mains[0]!).agravo)) {
    return 'As notificações dessas doenças vêm de fichas diferentes do SINAN e não podem ser somadas numa coluna.';
  }
  if (measure === 'nascidos' && mains.some((v) => spec(v).idanomal)) return 'O total de nascidos com qualquer anomalia não entra em grupo.';
  if (measure === 'internacoes' && new Set(mains.map((v) => spec(v).campos_diag ?? 'principal')).size > 1) {
    return 'As doenças usam campos de diagnóstico diferentes no SIH (principal × secundários).';
  }
  return '';
}

const codesOf = (v: VariableDefinition, campo: MeasureInfo['campo']): string[] => {
  const c = v.coleta;
  const raw = campo === 'painel' ? c.diag : c[campo];
  return Array.isArray(raw) ? raw.map(String) : [];
};

/** Variáveis sintéticas dos grupos (um recorte com a união dos códigos por desfecho marcado). */
export function diseaseGroupVariables(groups: readonly DiseaseGroup[], index: CatalogIndex): VariableDefinition[] {
  if (!groups.length) return [];
  const options = diseaseOptions(index);
  const slugs = groupSlugs(groups);
  const out: VariableDefinition[] = [];
  for (const group of groups) {
    const members = group.itens.map((id) => options.find((d) => d.item.id === id)).filter((d): d is DiseaseOption => Boolean(d));
    if (members.length < 2) continue;
    const slug = slugs.get(group.id)!;
    for (const measure of group.medidas) {
      const info = MEASURE_BY_ID.get(measure);
      if (!info || groupMeasureIssue(group, measure, options)) continue;
      const mains = members.map((d) => d.measures.get(measure)![0]!);
      const base = mains[0]!;
      const campoColeta = info.campo === 'painel' ? 'diag' : info.campo;
      const codes = [...new Set(mains.flatMap((v) => codesOf(v, info.campo)))];
      const cids = [...new Set(mains.flatMap((v) => v.codigos?.cid ?? []))];
      const sigtap = [...new Set(mains.flatMap((v) => v.codigos?.sigtap ?? []))];
      const rotulosSigtap = [...new Set(mains.flatMap((v) => (v.codigos?.outros?.rotulos_sigtap as string[] | undefined) ?? []))];
      const codeLabel = (cids.length ? cids : sigtap.length ? [`${sigtap.length} procedimentos SIGTAP`] : []).join(', ').replace(/-/g, '–');
      const inicio = mains.map((v) => v.periodo_disponivel.inicio).sort().at(-1)!;
      const fim = mains.map((v) => v.periodo_disponivel.fim).sort()[0]!;
      const sufixo = measure === 'obitos_cb' || measure === 'obitos_oms' || measure === 'taxa_oms' ? ', causa básica' : measure === 'obitos_qm' ? ', qualquer menção' : '';
      const nomes = members.map((d) => d.item.rotulo).join(' + ');
      const coleta: CollectionSpec = { ...base.coleta, [campoColeta]: codes };
      out.push({
        ...base,
        id: `dg_${slug}_${measure}`,
        grupo_doencas: group.id,
        medida_grupo: measure,
        coluna: info.coluna(slug),
        rotulo_pt: `${info.prefix}${info.prefix.endsWith('de') ? ' ' : ': '}${group.nome}${codeLabel ? ` (${codeLabel})` : ''}${sufixo}`,
        descricao_pt: `Grupo de doenças (${nomes}). Cada registro conta uma vez, mesmo que atenda a mais de uma doença do grupo.`,
        tema: [...new Set(mains.flatMap((v) => v.tema))],
        transformacao: `união dos recortes do grupo (${mains.map((v) => v.id).join(', ')}); cada registro conta uma vez`,
        filtros_padrao: [...new Set(mains.flatMap((v) => v.filtros_padrao ?? []))],
        codigos: {
          ...(cids.length ? { cid: cids } : {}),
          ...(sigtap.length ? { sigtap } : {}),
          ...(rotulosSigtap.length ? { outros: { rotulos_sigtap: rotulosSigtap } } : {}),
        },
        periodo_disponivel: { inicio: inicio <= fim ? inicio : base.periodo_disponivel.inicio, fim: inicio <= fim ? fim : base.periodo_disponivel.fim },
        limitacoes_pt: [...new Set(mains.flatMap((v) => v.limitacoes_pt))],
        coleta,
        // A coluna do mundo não é recorte de registros brasileiros (não separa grupos de comparação).
        recorte: info.fonte === 'internacional' ? undefined : true,
        derivada: undefined,
      });
    }
  }
  return out;
}

/** Índice com as colunas dos grupos de doenças (assim prévia, script e alertas as tratam como qualquer recorte). */
export function withDiseaseGroups(index: CatalogIndex, groups: readonly DiseaseGroup[] | undefined): CatalogIndex {
  const extra = diseaseGroupVariables(groups ?? [], index);
  if (!extra.length) return index;
  return {
    ...index,
    catalog: { ...index.catalog, variaveis: [...index.catalog.variaveis, ...extra] },
    byId: new Map([...index.byId, ...extra.map((v) => [v.id, v] as const)]),
  };
}

/** Ids das colunas de grupo que existem para a lista atual de grupos. */
export function diseaseGroupIds(groups: readonly DiseaseGroup[], index: CatalogIndex): string[] {
  return diseaseGroupVariables(groups, index).map((v) => v.id);
}

/* ───────────── linhas do passo 1 (doenças e grupos) ───────────── */

export const groupsOfBlocks = (blocks: readonly DiseaseBlock[]): DiseaseGroup[] =>
  blocks.flatMap((b) => (b.tipo === 'grupo' ? [{ id: b.id, nome: b.nome, itens: b.itens, medidas: b.medidas }] : []));

export const blockVariables = (blocks: readonly DiseaseBlock[]): string[] =>
  [...new Set(blocks.flatMap((b) => (b.tipo === 'doenca' ? b.variaveis : [])))];

/** Desfechos que um grupo novo herda: os marcados em todas as doenças; senão, o primeiro possível. */
export function inheritedMeasures(itens: readonly string[], marked: readonly string[], options: readonly DiseaseOption[]): MeasureId[] {
  const possiveis = MEASURES.map((m) => m.id).filter((m) => !groupMeasureIssue({ itens: [...itens] }, m, options));
  const membros = itens.map((x) => options.find((d) => d.item.id === x)).filter((d): d is DiseaseOption => Boolean(d));
  const herdadas = possiveis.filter((m) => membros.every((d) => d.measures.get(m)?.some((v) => marked.includes(v.id))));
  return herdadas.length ? herdadas : possiveis.slice(0, 1);
}

/**
 * Receita anterior (doencas + grupos + variáveis soltas) → linhas do passo 1. Recortes de doença soltos entram na
 * linha da doença; o resto continua em `outras`.
 */
export function blocksFromRecipe(r: { variaveis: string[]; doencas?: string[]; grupos_doencas?: DiseaseGroup[]; blocos_doencas?: DiseaseBlock[] }, index: CatalogIndex, newId: () => string): { blocos: DiseaseBlock[]; outras: string[] } {
  const options = diseaseOptions(index);
  if (r.blocos_doencas) {
    const delas = new Set(blockVariables(r.blocos_doencas));
    return { blocos: r.blocos_doencas, outras: r.variaveis.filter((v) => !delas.has(v) && !v.startsWith('dg_')) };
  }
  const blocos: DiseaseBlock[] = (r.grupos_doencas ?? []).map((g) => ({ tipo: 'grupo' as const, ...g }));
  const porItem = new Map<string, Extract<DiseaseBlock, { tipo: 'doenca' }>>();
  const linha = (item: string) => {
    let b = porItem.get(item);
    if (!b) { b = { tipo: 'doenca', id: newId(), item, variaveis: [] }; porItem.set(item, b); blocos.push(b); }
    return b;
  };
  for (const item of r.doencas ?? []) if (options.some((d) => d.item.id === item)) linha(item);
  const outras: string[] = [];
  for (const vid of r.variaveis) {
    if (vid.startsWith('dg_')) continue;
    const v = index.byId.get(vid);
    const d = v && measureOf(v) ? diseaseOfVariable(options, vid) : undefined;
    if (d) linha(d.item.id).variaveis.push(vid); else outras.push(vid);
  }
  return { blocos, outras };
}
