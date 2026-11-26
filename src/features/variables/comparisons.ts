/**
 * Grupos de comparação (A vs B…). Cada comparação vira uma aba própria da planilha (e um CSV), com a mesma tabela da
 * aba `dados` e uma coluna com o nome do grupo; no agregado, os grupos são chaves extras das linhas dessa aba. Um grupo pode juntar doença (recortes), meses e território: o construtor de
 * arrastar e soltar monta grupos "compostos"; os tipos simples (só doenças, só período, só território) continuam
 * valendo. Dimensão vazia num grupo composto = sem restrição (todas as doenças, todo o período, todo o território).
 */
import type { CatalogIndex } from './catalog';
import { normalizeSearch } from './catalog';
import { resolveTerritory, type TerritoryModel } from './territorySelection';
import type { CollectionRecipe, Comparison, ComparisonGroup, ComparisonKind, TerritoryPick } from './types';

export const COMPARISON_COLUMN: Record<ComparisonKind, string> = {
  doencas: 'grupo_doencas', periodo: 'grupo_periodo', territorio: 'grupo_territorio', composto: 'grupo_comparacao',
};
export const COMPARISON_LABEL: Record<ComparisonKind, string> = { doencas: 'Doenças', periodo: 'Períodos', territorio: 'Territórios', composto: 'Grupos' };
export const GROUP_COLORS = ['#34d399', '#38bdf8', '#a78bfa', '#fbbf24', '#f472b6', '#fb923c'];
export const MAX_GROUPS = 6;

let counter = 0;
export const groupId = () => `g${Date.now().toString(36)}${(counter += 1).toString(36)}`;
export const groupLetter = (i: number) => String.fromCharCode(65 + i);

const monthIndex = (v: string) => Number(v.slice(0, 4)) * 12 + Number(v.slice(5, 7)) - 1;
const fromIndex = (i: number) => `${Math.floor(i / 12)}-${String((i % 12) + 1).padStart(2, '0')}`;
const fmtMes = (v: string) => v.split('-').reverse().join('/');

/** Rótulo curto de uma variável/doença (sem o prefixo "Internações:", "Óbitos:" etc.). */
export const shortVariableLabel = (id: string, index: CatalogIndex): string =>
  index.byId.get(id)?.rotulo_pt.replace(/^(Internações|Óbitos|Nascidos com|Painel Oncologia): ?/, '') ?? id;

/** Nova comparação com dois grupos já preenchidos de forma útil. */
export function newComparison(tipo: Exclude<ComparisonKind, 'composto'>, ctx: { recortes: string[]; periodo: { inicio: string; fim: string }; picks: TerritoryPick[] }, model?: TerritoryModel): Comparison {
  const grupos: ComparisonGroup[] = [];
  if (tipo === 'doencas') {
    grupos.push({ id: groupId(), nome: 'Grupo A', recortes: ctx.recortes.slice(0, 1) }, { id: groupId(), nome: 'Grupo B', recortes: ctx.recortes.slice(1, 2) });
  } else if (tipo === 'periodo') {
    const a = monthIndex(ctx.periodo.inicio); const b = monthIndex(ctx.periodo.fim);
    const mid = Math.max(a, Math.floor((a + b) / 2));
    grupos.push({ id: groupId(), nome: 'Período 1', inicio: fromIndex(a), fim: fromIndex(mid) }, { id: groupId(), nome: 'Período 2', inicio: fromIndex(Math.min(b, mid + 1)), fim: fromIndex(b) });
  } else {
    const picks = ctx.picks.filter((p) => !p.excluir && p.tipo !== 'brasil');
    const make = (pick: TerritoryPick | undefined, nome: string): ComparisonGroup => {
      const selecoes = pick ? [pick] : [];
      return { id: groupId(), nome: pick?.rotulo ?? nome, selecoes, municipios: model ? resolveTerritory(selecoes, model).municipios : [] };
    };
    grupos.push(make(picks[0], 'Território 1'), make(picks[1], 'Território 2'));
  }
  return { id: groupId(), tipo, coluna: COMPARISON_COLUMN[tipo], grupos };
}

/* ───────────── construtor (arrastar e soltar) ↔ receita ───────────── */

/** Grupo do construtor visual: o que ficar vazio não restringe. */
export interface ComposedGroup {
  id: string;
  nome: string;
  /** Variáveis/doenças do passo 1 (só os recortes separam registros; vazio = todas). */
  variaveis: string[];
  /** Territórios do grupo (vazio = todo o território da coleta). */
  territorios: TerritoryPick[];
  /** Meses AAAA-MM dentro do período (ausente = período inteiro). */
  periodo?: { inicio: string; fim: string };
}

export interface GroupComparisonItem { id: string; nome: string; groupIds: string[] }

/** Aba (e CSV) das variáveis do mundo quando a coleta também tem dados do Brasil (mesmo nome no lacir_coleta.py). */
export const WORLD_SHEET = 'mundo';
export const WORLD_CSV = 'mundo.csv';

/** Abas fixas da planilha gerada; as comparações recebem outros nomes. */
const RESERVED_SHEETS = ['dados', WORLD_SHEET, 'metadados', 'proveniencia', 'fluxo', 'contexto', 'parametros'];

/**
 * Nome da aba de cada comparação (mesma regra de nome_aba_comparacao em lacir_coleta.py): o nome dado no site, sem os
 * caracteres que o Excel recusa, até 31 caracteres e sem repetir outra aba.
 */
export function comparisonSheetNames(comparisons: readonly Pick<Comparison, 'nome' | 'coluna'>[]): string[] {
  const used = new Set(RESERVED_SHEETS);
  return comparisons.map((c) => {
    const raw = (c.nome ?? '').trim() || c.coluna.replace(/^grupo_/, '').replace(/_/g, ' ');
    const base = raw.replace(/[[\]:*?/\\]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 31).trim() || 'comparacao';
    let nome = base;
    for (let i = 2; used.has(nome.toLowerCase()); i += 1) {
      const sufixo = ` (${i})`;
      nome = base.slice(0, 31 - sufixo.length).trim() + sufixo;
    }
    used.add(nome.toLowerCase());
    return nome;
  });
}

/** CSV gravado ao lado do dados.csv para cada comparação. */
export const comparisonCsvName = (coluna: string) => `dados_${coluna.replace(/^grupo_/, '')}.csv`;

/** Coluna do CSV a partir do nome da comparação (grupo_<nome>), sem repetir nomes já usados. */
export function comparisonColumn(nome: string, position: number, taken: Set<string> = new Set()): string {
  const clean = normalizeSearch(nome).replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 28) || String(position + 1);
  let coluna = `grupo_${clean}`;
  for (let k = 2; taken.has(coluna); k += 1) coluna = `grupo_${clean}_${k}`;
  taken.add(coluna);
  return coluna;
}

type Dimension = Exclude<ComparisonKind, 'composto'>;
function dimensions(g: ComparisonGroup): Dimension[] {
  const out: Dimension[] = [];
  if (g.recortes?.length) out.push('doencas');
  if (g.inicio || g.fim) out.push('periodo');
  if (g.selecoes?.length) out.push('territorio');
  return out;
}

/** Tipo simples quando todos os grupos usam só a mesma dimensão; senão, composto. */
function inferKind(grupos: readonly ComparisonGroup[]): ComparisonKind {
  const dims = grupos.map(dimensions);
  const first = dims[0];
  return first?.length === 1 && dims.every((d) => d.length === 1 && d[0] === first[0]) ? first[0]! : 'composto';
}

/** Comparações prontas (2+ grupos) do construtor → formato da receita lido pelo script Python. */
export function composedToComparisons(groups: readonly ComposedGroup[], items: readonly GroupComparisonItem[], index: CatalogIndex): Comparison[] {
  const byId = new Map(groups.map((g) => [g.id, g]));
  const taken = new Set<string>();
  return items.flatMap((item, position) => {
    const members = item.groupIds.map((id) => byId.get(id)).filter((g): g is ComposedGroup => Boolean(g));
    if (members.length < 2) return [];
    const grupos = members.map((g): ComparisonGroup => {
      const recortes = g.variaveis.filter((id) => index.byId.get(id)?.recorte);
      const outras = g.variaveis.filter((id) => !index.byId.get(id)?.recorte);
      return {
        id: g.id, nome: g.nome,
        ...(recortes.length ? { recortes } : {}),
        ...(outras.length ? { outras } : {}),
        ...(g.territorios.length ? { selecoes: g.territorios } : {}),
        ...(g.periodo ? { inicio: g.periodo.inicio, fim: g.periodo.fim } : {}),
      };
    });
    return [{ id: item.id, nome: item.nome, tipo: inferKind(grupos), coluna: comparisonColumn(item.nome, position, taken), grupos }];
  });
}

/** Receita → estado do construtor (reimportar uma coleta e regerar o script). */
export function comparisonsToComposed(comparisons: readonly Comparison[]): { groups: ComposedGroup[]; items: GroupComparisonItem[] } {
  const groups = new Map<string, ComposedGroup>();
  const items = comparisons.map((c) => {
    for (const g of c.grupos) {
      if (groups.has(g.id)) continue;
      groups.set(g.id, {
        id: g.id, nome: g.nome, variaveis: [...(g.recortes ?? []), ...(g.outras ?? [])], territorios: g.selecoes ?? [],
        ...(g.inicio && g.fim ? { periodo: { inicio: g.inicio, fim: g.fim } } : {}),
      });
    }
    return { id: c.id, nome: c.nome ?? COMPARISON_LABEL[c.tipo], groupIds: c.grupos.map((g) => g.id) };
  });
  return { groups: [...groups.values()], items };
}

/* ───────────── descrição, receita final e avisos ───────────── */

/** Descrição curta de um grupo (para o CSV/metadados e o resumo "A vs B"). */
export function describeGroup(comparison: Comparison, group: ComparisonGroup, index: CatalogIndex): string {
  const parts: string[] = [];
  if (group.recortes?.length || comparison.tipo === 'doencas') parts.push((group.recortes ?? []).map((id) => shortVariableLabel(id, index)).join(' + ') || 'vazio');
  if (group.inicio || group.fim || comparison.tipo === 'periodo') parts.push(group.inicio && group.fim ? `${fmtMes(group.inicio)} a ${fmtMes(group.fim)}` : 'vazio');
  if (group.selecoes?.length || comparison.tipo === 'territorio') {
    parts.push(`${(group.selecoes ?? []).map((p) => (p.excluir ? `sem ${p.rotulo}` : p.rotulo)).join(' + ') || 'vazio'} (${(group.municipios ?? []).length} municípios)`);
  }
  return parts.join(' · ') || 'toda a coleta (sem restrição)';
}

export function comparisonSummary(comparisons: readonly Comparison[]): string {
  return comparisons.map((c) => c.grupos.map((g) => g.nome).join(' vs ')).join(' · ');
}

/** Receita final: municípios e período da coleta cobrem os grupos; cada grupo ganha a descrição legível. */
export function applyComparisons(recipe: CollectionRecipe, model: TerritoryModel, index?: CatalogIndex): CollectionRecipe {
  const comparacoes = (recipe.comparacoes ?? []).map((c) => {
    const grupos = c.grupos.map((g) => (g.selecoes?.length || c.tipo === 'territorio' ? { ...g, municipios: resolveTerritory(g.selecoes ?? [], model).municipios } : g));
    const resolved = { ...c, grupos };
    return index ? { ...resolved, grupos: grupos.map((g) => ({ ...g, nome: g.nome.trim(), descricao: describeGroup(resolved, g, index) })) } : resolved;
  });
  if (!comparacoes.length) return { ...recipe, comparacoes: [] };
  const union = new Set(recipe.territorio.municipios);
  let grew = false;
  let { inicio, fim } = recipe.periodo;
  for (const c of comparacoes) {
    for (const g of c.grupos) {
      for (const m of g.municipios ?? []) if (!union.has(m)) { union.add(m); grew = true; }
      if (g.inicio && g.inicio < inicio) inicio = g.inicio;
      if (g.fim && g.fim > fim) fim = g.fim;
    }
  }
  const municipios = grew ? [...union].sort() : recipe.territorio.municipios;
  return { ...recipe, comparacoes, territorio: { ...recipe.territorio, municipios }, periodo: { ...recipe.periodo, inicio, fim } };
}

export interface ComparisonIssue { nivel: 'erro' | 'aviso' | 'info'; texto: string; campo?: 'comparacoes' }

const signature = (g: ComparisonGroup) => JSON.stringify([[...(g.recortes ?? [])].sort(), g.inicio ?? '', g.fim ?? '', [...(g.municipios ?? [])].sort()]);

export function comparisonIssues(recipe: CollectionRecipe, index: CatalogIndex, before?: { inicio: string; fim: string; municipios: number }): ComparisonIssue[] {
  const out: ComparisonIssue[] = [];
  const selected = new Set(recipe.variaveis);
  const recortes = recipe.variaveis.filter((id) => index.byId.get(id)?.recorte);
  for (const c of recipe.comparacoes ?? []) {
    const label = c.nome ? `“${c.nome}”` : COMPARISON_LABEL[c.tipo].toLowerCase();
    const titulo = c.nome ? `Comparação ${label}` : `Comparação de ${label}`;
    if (c.grupos.length < 2) out.push({ nivel: 'aviso', texto: `${titulo}: defina pelo menos dois grupos.` });
    const names = c.grupos.map((g) => g.nome.trim());
    if (names.some((n) => !n)) out.push({ nivel: 'erro', campo: 'comparacoes', texto: `${titulo}: dê um nome a cada grupo.` });
    if (new Set(names).size !== names.length) out.push({ nivel: 'erro', campo: 'comparacoes', texto: `${titulo}: os grupos precisam de nomes diferentes.` });
    for (const g of c.grupos) {
      const nome = g.nome || 'Grupo sem nome';
      const empty = (c.tipo === 'doencas' && !(g.recortes ?? []).length)
        || (c.tipo === 'periodo' && (!g.inicio || !g.fim))
        || (c.tipo === 'territorio' && !(g.municipios ?? []).length)
        || (Boolean(g.inicio) !== Boolean(g.fim))
        || (Boolean(g.inicio && g.fim) && g.inicio! > g.fim!)
        || (Boolean(g.selecoes?.length) && !(g.municipios ?? []).length);
      if (empty) out.push({ nivel: 'erro', campo: 'comparacoes', texto: `${nome} (${label}) está vazio ou incompleto.` });
      if (c.tipo === 'composto' && !dimensions(g).length) {
        out.push({ nivel: 'info', texto: g.outras?.length
          ? `${nome}: ${g.outras.map((id) => shortVariableLabel(id, index)).join(', ')} não ${g.outras.length > 1 ? 'são doenças' : 'é doença'} nem recorte e não separa registros; o grupo vale para toda a coleta.`
          : `${nome} não tem doença, período nem território: inclui toda a coleta.` });
      }
    }
    if (c.tipo === 'composto') {
      const seen = new Map<string, string>();
      for (const g of c.grupos) {
        const sig = signature(g);
        if (seen.has(sig)) out.push({ nivel: 'aviso', texto: `${seen.get(sig)} e ${g.nome} têm as mesmas condições: as linhas dos dois grupos serão iguais.` });
        else seen.set(sig, g.nome);
      }
    }
    if (c.tipo === 'doencas' && !recortes.length) out.push({ nivel: 'erro', campo: 'comparacoes', texto: 'Para comparar doenças, escolha no passo 1 recortes de CID/procedimento (ex.: Empiema, Trauma torácico).' });
    if (c.grupos.some((g) => (g.recortes ?? []).some((id) => !selected.has(id)))) out.push({ nivel: 'erro', campo: 'comparacoes', texto: `${titulo}: um grupo usa uma doença que não está mais selecionada no passo 1.` });
    if (c.tipo === 'doencas') {
      const used = new Set(c.grupos.flatMap((g) => g.recortes ?? []));
      const left = recortes.filter((id) => !used.has(id));
      if (left.length) out.push({ nivel: 'info', texto: `Recortes fora dos grupos não entram nas linhas da comparação: ${left.map((id) => index.byId.get(id)?.rotulo_pt ?? id).join('; ')}.` });
    }
    if (c.tipo === 'periodo') {
      const sorted = [...c.grupos].filter((g) => g.inicio && g.fim).sort((a, b) => a.inicio!.localeCompare(b.inicio!));
      for (let i = 1; i < sorted.length; i += 1) if (sorted[i]!.inicio! <= sorted[i - 1]!.fim!) out.push({ nivel: 'aviso', texto: `${sorted[i - 1]!.nome} e ${sorted[i]!.nome} se sobrepõem: os meses em comum aparecem nos dois grupos.` });
    }
    if (c.tipo === 'territorio') {
      const seen = new Set<string>(); let overlap = false;
      for (const g of c.grupos) for (const m of g.municipios ?? []) { if (seen.has(m)) overlap = true; seen.add(m); }
      if (overlap) out.push({ nivel: 'aviso', texto: 'Os grupos de território se sobrepõem: municípios em comum aparecem nos dois grupos.' });
    }
  }
  if ((recipe.comparacoes ?? []).length && before) {
    if (recipe.periodo.inicio < before.inicio || recipe.periodo.fim > before.fim) out.push({ nivel: 'info', texto: `O período da coleta foi ampliado para ${recipe.periodo.inicio} a ${recipe.periodo.fim}, cobrindo todos os grupos.` });
    if (recipe.territorio.municipios.length > before.municipios) out.push({ nivel: 'info', texto: `Os municípios dos grupos entram na coleta (${recipe.territorio.municipios.length.toLocaleString('pt-BR')} no total).` });
  }
  if ((recipe.comparacoes ?? []).length) {
    const fontes = recipe.variaveis.map((id) => index.byId.get(id)?.fonte).filter(Boolean);
    if (fontes.length && fontes.every((f) => f === 'internacional')) out.push({ nivel: 'aviso', texto: 'Grupos de comparação não se aplicam a variáveis internacionais (país × ano).' });
    else if (fontes.includes('internacional')) out.push({ nivel: 'info', texto: `Os grupos de comparação valem para os dados do Brasil; a aba "${WORLD_SHEET}" (país × ano) fica sem grupos.` });
  }
  return out;
}
