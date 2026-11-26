/**
 * Todo o DATASUS a partir das tabelas oficiais (não só o catálogo curado de cirurgia torácica):
 *
 * - CID-10 completa (DATASUS 2008): qualquer capítulo, grupo, categoria ou subcategoria vira uma linha do passo 1, com
 *   internações (SIH), óbitos por causa básica e por qualquer menção (SIM), óbitos no mundo (OMS), casos do Painel
 *   Oncologia (neoplasias malignas) e nascidos vivos com a anomalia (SINASC, capítulo Q);
 * - SIGTAP: grupos, subgrupos, formas de organização e procedimentos que podem ser o principal de uma AIH viram linhas
 *   de "internações com o procedimento";
 * - SINAN: todos os agravos publicados no FTP (notificações por agravo), como área "Agravos de notificação";
 * - CNES: profissionais por ocupação (CBO), leitos por especialidade (existentes e SUS), equipamentos (por código e por
 *   tipo), estabelecimentos por tipo de unidade, com serviço especializado e com habilitação.
 *
 * As variáveis são sintéticas, com id que diz tudo (ex.: `cid_j86_internacoes`, `sigtap_0412_internacoes`,
 * `cnes_pf_225240`): o site as recria a partir do id (receita reaberta, prévia, script) e o script Python as coleta
 * com os conectores genéricos que já existem. Tabelas em `data/` geradas por scripts/catalog/tabelas_datasus.py.
 */
import type { CatalogIndex } from './catalog';
import sinanTable from './data/sinanAgravos.json';
import { whoCauseVariable, whoRateOf } from './whoMortalityCatalog';
import { cboGroup } from './cboAreas';
import type { AreaItem, ClinicalArea, MeasureId, ThemeId, VariableCatalog, VariableDefinition } from './types';

/* ───────────── tabelas ───────────── */

interface TableSource { rotulo: string; url: string; sha256: string; documentacao?: string; competencia?: string }
export interface Cid10Table {
  fonte: TableSource;
  /** [número, primeira categoria, última categoria, descrição] */
  capitulos: Array<[number, string, string, string]>;
  /** [primeira categoria, última categoria, descrição] */
  grupos: Array<[string, string, string]>;
  /** [categoria, descrição, classificação: "*" manifestação, "+" etiologia] */
  categorias: Array<[string, string, string]>;
  /** [subcategoria sem ponto, descrição] */
  subcategorias: Array<[string, string]>;
}
export interface SigtapTable {
  fonte: TableSource;
  grupos: Array<[string, string]>;
  subgrupos: Array<[string, string]>;
  formas: Array<[string, string]>;
  /** [código, nome, 1 se pode ser o procedimento principal de uma AIH] */
  procedimentos: Array<[string, string, number]>;
  ocupacoes: Array<[string, string]>;
  habilitacoes: Array<[string, string]>;
  servicos: Array<[string, string]>;
}
/** Tabelas de conversão do TabWin do CNES (TAB_CNES.zip): os mesmos códigos dos arquivos LT, EQ e ST. */
export interface CnesTable {
  fonte: TableSource;
  /** [CODLEITO com 2 dígitos, especialidade] */
  leitos: Array<[string, string]>;
  /** [TIPEQUIP com 2 dígitos, tipo] */
  tiposEquipamento: Array<[string, string]>;
  /** [TIPEQUIP + CODEQUIP (4 dígitos), equipamento] */
  equipamentos: Array<[string, string]>;
  /** [TP_UNID com 2 dígitos, tipo de estabelecimento] */
  estabelecimentos: Array<[string, string]>;
}
export interface DatasusTables { cid10: Cid10Table; sigtap: SigtapTable; cnes: CnesTable }

let tablesPromise: Promise<DatasusTables> | undefined;
/** Carrega a CID-10 e o SIGTAP sob demanda (chunks próprios, fora do bundle inicial). */
export function loadDatasusTables(): Promise<DatasusTables> {
  tablesPromise ??= Promise.all([import('./data/cid10.json'), import('./data/sigtap.json'), import('./data/cnes.json')])
    .then(([cid, sigtap, cnes]) => ({ cid10: cid.default as unknown as Cid10Table, sigtap: sigtap.default as unknown as SigtapTable, cnes: cnes.default as unknown as CnesTable }));
  return tablesPromise;
}

/* ───────────── nós navegáveis (CID-10, SIGTAP, CNES) ───────────── */

export interface TableNode {
  /** Código como aparece para o usuário: "A00-B99", "A15-A19", "J86", "J86.0", "04", "0412", "041201", "0412010046". */
  code: string;
  label: string;
  nivel: 'capitulo' | 'grupo' | 'categoria' | 'subcategoria' | 'sig-grupo' | 'subgrupo' | 'forma' | 'procedimento' | 'ocupacao' | 'servico' | 'habilitacao'
    | 'leito' | 'tipo-equipamento' | 'equipamento' | 'estabelecimento'
    | 'cbo-raiz' | 'cbo-area' | 'cbo-especialidade' | 'cbo-grande-grupo' | 'cbo-subgrupo'
    | 'hb-categoria' | 'hb-subcategoria'
    | 'oms-capitulo' | 'oms-bloco' | 'oms-causa';
  /** Texto pesquisável (sem acentos, códigos com e sem ponto). */
  busca: string;
  temFilhos: boolean;
  /** Código mostrado ao lado do nome, quando difere de `code` ("" esconde: nós que só agrupam). */
  rotuloCodigo?: string;
}

const semAcento = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
const subDisplay = (code: string) => (code.length === 4 ? `${code.slice(0, 3)}.${code[3]}` : code);
const inRange = (cat: string, ini: string, fim: string) => cat >= ini && cat <= fim;

interface CidIndex {
  byCode: Map<string, TableNode>;
  chapters: TableNode[];
  children: Map<string, TableNode[]>;
  all: TableNode[];
  /** Categoria → classificação ("*" manifestação). */
  classif: Map<string, string>;
  /** Capítulo (código "A00-B99") de cada categoria. */
  chapterOf: (cat: string) => TableNode | undefined;
}
const cidCache = new WeakMap<Cid10Table, CidIndex>();

/** Árvore da CID-10: capítulos → grupos → categorias → subcategorias (cada nível pode virar uma linha). */
export function cidIndex(t: Cid10Table): CidIndex {
  const cached = cidCache.get(t);
  if (cached) return cached;
  const node = (code: string, label: string, nivel: TableNode['nivel'], temFilhos: boolean): TableNode =>
    ({ code, label, nivel, temFilhos, busca: semAcento(`${code} ${code.replace(/[.-]/g, '')} ${label}`) });
  const chapters = t.capitulos.map(([, ini, fim, label]) => node(`${ini}-${fim}`, label, 'capitulo', true));
  const groups = t.grupos.map(([ini, fim, label]) => node(`${ini}-${fim}`, label, 'grupo', true));
  const subsByCat = new Map<string, TableNode[]>();
  for (const [code, label] of t.subcategorias) {
    const cat = code.slice(0, 3);
    subsByCat.set(cat, [...(subsByCat.get(cat) ?? []), node(subDisplay(code), label, 'subcategoria', false)]);
  }
  const cats = t.categorias.map(([code, label]) => node(code, label, 'categoria', subsByCat.has(code)));
  const children = new Map<string, TableNode[]>();
  for (const ch of chapters) {
    const [ini, fim] = ch.code.split('-') as [string, string];
    // Capítulo → grupos dentro do intervalo (o mesmo grupo não aparece em dois capítulos).
    children.set(ch.code, groups.filter((g) => inRange(g.code.slice(0, 3), ini, fim) && inRange(g.code.slice(4), ini, fim)));
  }
  for (const g of groups) {
    const [ini, fim] = g.code.split('-') as [string, string];
    children.set(g.code, cats.filter((c) => inRange(c.code, ini, fim)));
  }
  for (const c of cats) if (subsByCat.has(c.code)) children.set(c.code, subsByCat.get(c.code)!);
  const all = [...chapters, ...groups, ...cats, ...[...subsByCat.values()].flat()];
  const byCode = new Map(all.map((n) => [n.code, n]));
  const out: CidIndex = {
    byCode, chapters, children, all,
    classif: new Map(t.categorias.map(([code, , c]) => [code, c])),
    chapterOf: (cat) => chapters.find((ch) => { const [a, b] = ch.code.split('-') as [string, string]; return inRange(cat, a, b); }),
  };
  cidCache.set(t, out);
  return out;
}

/** Categorias (3 caracteres) cobertas por um código da CID-10 (capítulo, grupo, categoria ou subcategoria). */
export function cidCategories(t: Cid10Table, code: string): string[] {
  const [ini, fim] = code.split('-') as [string, string | undefined];
  if (fim) return t.categorias.map(([c]) => c).filter((c) => inRange(c, ini, fim));
  return [ini.slice(0, 3)];
}

interface SigtapIndex { byCode: Map<string, TableNode>; roots: TableNode[]; children: Map<string, TableNode[]>; all: TableNode[]; aihUnder: (code: string) => string[]; procName: Map<string, string> }
const sigtapCache = new WeakMap<SigtapTable, SigtapIndex>();

/** Árvore do SIGTAP só com o que pode ser procedimento principal de AIH (o que o SIH registra em PROC_REA). */
export function sigtapIndex(t: SigtapTable): SigtapIndex {
  const cached = sigtapCache.get(t);
  if (cached) return cached;
  const aih = t.procedimentos.filter(([, , a]) => a === 1);
  const aihUnder = (code: string) => aih.filter(([c]) => c.startsWith(code)).map(([c]) => c);
  const keep = (code: string) => aih.some(([c]) => c.startsWith(code));
  const node = (code: string, label: string, nivel: TableNode['nivel'], temFilhos: boolean): TableNode =>
    ({ code, label, nivel, temFilhos, busca: semAcento(`${code} ${label}`) });
  const roots = t.grupos.filter(([c]) => keep(c)).map(([c, n]) => node(c, n, 'sig-grupo', true));
  const subs = t.subgrupos.filter(([c]) => keep(c)).map(([c, n]) => node(c, n, 'subgrupo', true));
  const formas = t.formas.filter(([c]) => keep(c)).map(([c, n]) => node(c, n, 'forma', true));
  const procs = aih.map(([c, n]) => node(c, n, 'procedimento', false));
  const children = new Map<string, TableNode[]>();
  for (const parent of [...roots, ...subs, ...formas]) {
    const pool = parent.nivel === 'sig-grupo' ? subs : parent.nivel === 'subgrupo' ? formas : procs;
    children.set(parent.code, pool.filter((n) => n.code.startsWith(parent.code) && n.code.length === parent.code.length + (parent.nivel === 'forma' ? 4 : 2)));
  }
  const all = [...roots, ...subs, ...formas, ...procs];
  const out = { byCode: new Map(all.map((n) => [n.code, n])), roots, children, all, aihUnder, procName: new Map(t.procedimentos.map(([c, n]) => [c, n])) };
  sigtapCache.set(t, out);
  return out;
}

/** Busca (todos os termos, sem acento) numa lista de nós; código exato primeiro. */
export function searchNodes(nodes: readonly TableNode[], query: string, limit = 400): TableNode[] {
  const q = semAcento(query).trim();
  if (!q) return [];
  const terms = q.split(/\s+/);
  const compact = q.replace(/[.\s-]/g, '');
  const hits = nodes.filter((n) => terms.every((term) => n.busca.includes(term)));
  return hits.sort((a, b) => Number(semAcento(b.code).replace(/[.-]/g, '') === compact) - Number(semAcento(a.code).replace(/[.-]/g, '') === compact)).slice(0, limit);
}

/* ───────────── ids sintéticos ───────────── */

const CID_MEASURES = ['internacoes', 'obitos_cb', 'obitos_qm', 'obitos_oms', 'taxa_oms', 'painel', 'nascidos'] as const;
type CidMeasure = typeof CID_MEASURES[number];

/** "A15-A19" → "a15_a_a19"; "J86.0" → "j860". */
export const cidKey = (code: string) => code.toLowerCase().replace(/\./g, '').replace(/-/g, '_a_');
/** Inverso de cidKey. */
export const cidFromKey = (key: string) => key.toUpperCase().split('_A_').map((c) => (c.length === 4 ? `${c.slice(0, 3)}.${c[3]}` : c)).join('-');

export const CID_ITEM = 'cid:';
export const SIGTAP_ITEM = 'sigtap:';
export const SINAN_ITEM = 'sinan:';
/** Itens do passo 1 que vêm das tabelas (não ficam na árvore curada). */
export const isTableItem = (item: string) => item.startsWith(CID_ITEM) || item.startsWith(SIGTAP_ITEM);

const CID_ID = /^cid_([a-z]\d{2}\d?(?:_a_[a-z]\d{2}\d?)?)_(internacoes|obitos_cb|obitos_qm|obitos_oms|taxa_oms|painel|nascidos)$/;
const SIGTAP_ID = /^sigtap_(\d{2}|\d{4}|\d{6}|\d{10})_internacoes$/;
// Ocupações do CBO-SUS podem ter letras ("2231F9"): no id ficam em minúsculas.
const CNES_ID = /^cnes_(?:(pf)_([0-9a-z]{6})|(sr|hb|st|lt|ltsus|eq|eqt)_(\d{2,6})|(pfg)_([a-z0-9_]{2,24}))$/;
/** Tipo de dado do CNES em cada variável sintética (`pfg`: grupo de ocupações da CBO, ver cboAreas.ts). */
export type CnesTipo = 'pf' | 'pfg' | 'sr' | 'hb' | 'st' | 'lt' | 'ltsus' | 'eq' | 'eqt';
/** Variável que o site gera a partir das tabelas do DATASUS (e não está no catálogo). */
export const isSyntheticVariable = (id: string) => CID_ID.test(id) || SIGTAP_ID.test(id) || CNES_ID.test(id);

/* ───────────── moldes (variáveis curadas usadas como base) ───────────── */

const MOLDES = { sih: 'sih_recorte_j86', sihProc: 'sih_proc_resseccao_pulmonar', simCb: 'sim_j86_cb', simQm: 'sim_j86_qm', painel: 'po_c34', sinasc: 'sinasc_q30_q31', sinan: 'sinan_tb_casos',
  pf: 'cnes_cbo225240_vinculos', sr: 'cnes_servico_108', lt: 'cnes_leitos_uti_adulto_existentes', eq: 'cnes_tomografos' } as const;

function molde(index: Pick<CatalogIndex, 'byId'>, key: keyof typeof MOLDES): VariableDefinition {
  const v = index.byId.get(MOLDES[key]);
  if (!v) throw new Error(`Variável de molde ausente no catálogo: ${MOLDES[key]}`);
  return v;
}

/** Copia o molde e troca só o que é específico (identidade, rótulos, códigos, coleta). */
function derive(base: VariableDefinition, patch: Partial<VariableDefinition> & Pick<VariableDefinition, 'id' | 'coluna' | 'rotulo_pt' | 'descricao_pt' | 'tema'>): VariableDefinition {
  const { codigos: _c, filtros_padrao: _f, ...resto } = base;
  return { ...resto, limitacoes_pt: [], ...patch, coleta: { ...base.coleta, ...(patch.coleta ?? {}) } };
}

const label = (code: string, nome: string) => `${nome} (${code.replace(/-/g, '–')})`;

/** Variável sintética de uma CID (ou null se esse desfecho não existe para esse código). */
export function cidVariable(tables: DatasusTables, index: Pick<CatalogIndex, 'byId'>, code: string, measure: CidMeasure): VariableDefinition | null {
  const ci = cidIndex(tables.cid10);
  const node = ci.byCode.get(code);
  if (!node) return null;
  const cats = cidCategories(tables.cid10, code);
  const key = cidKey(code);
  const nome = label(code, node.label);
  const id = `cid_${key}_${measure}`;
  const tema: ThemeId[] = ['cid10'];
  const lesao = cats.every((c) => c[0] === 'S' || c[0] === 'T');
  const asterisco = cats.every((c) => ci.classif.get(c) === '*');
  switch (measure) {
    case 'internacoes': {
      const qualquer = asterisco;
      return derive(molde(index, 'sih'), {
        id, coluna: `aih_cid_${key}`, tema,
        rotulo_pt: `Internações: ${nome}${qualquer ? ', qualquer diagnóstico' : ''}`,
        descricao_pt: qualquer
          ? `AIHs com ${nome} no diagnóstico principal ou secundário (categoria de manifestação, que não é diagnóstico principal).`
          : `AIHs com ${nome} no diagnóstico principal (DIAG_PRINC).`,
        codigos: { cid: [code] }, filtros_padrao: [`${qualquer ? 'DIAG_PRINC ou DIAG_SECUN/DIAGSEC1–9' : 'DIAG_PRINC'} começa com ${code}`, 'IDENT = 1'],
        coleta: { conector: 'sih', tipo: 'recorte', diag: [code], campos_diag: qualquer ? 'qualquer' : 'principal' },
      });
    }
    case 'obitos_cb':
      // Lesões (S00–T98) e categorias de manifestação não são causa básica: a causa básica é a causa externa (V01–Y98) ou a doença de base.
      if (lesao || asterisco) return null;
      return derive(molde(index, 'simCb'), {
        id, coluna: `obitos_cid_${key}_cb`, tema, rotulo_pt: `Óbitos: ${nome}, causa básica`, descricao_pt: `Óbitos com causa básica (CAUSABAS) em ${nome}.`,
        codigos: { cid: [code] }, filtros_padrao: [`CAUSABAS começa com ${code}`], coleta: { conector: 'sim', tipo: 'recorte', causa: [code], mencao: 'basica' },
      });
    case 'obitos_qm':
      return derive(molde(index, 'simQm'), {
        id, coluna: `obitos_cid_${key}_qm`, tema, rotulo_pt: `Óbitos: ${nome}, qualquer menção`,
        descricao_pt: `Óbitos com ${nome} na causa básica ou em qualquer linha do atestado (LINHAA–LINHAD, LINHAII).`,
        codigos: { cid: [code] }, filtros_padrao: [`CAUSABAS ou LINHAA..LINHAII contêm ${code}`], coleta: { conector: 'sim', tipo: 'recorte', causa: [code], mencao: 'qualquer' },
      });
    case 'obitos_oms': {
      const who = whoCauseVariable(node.label, [code]);
      if (!who) return null;
      return { ...who, id, coluna: `obitos_oms_cid_${key}`, tema: ['internacional', 'cid10'], rotulo_pt: `Óbitos no mundo: ${nome}, causa básica (OMS)` };
    }
    case 'taxa_oms': {
      const obitos = cidVariable(tables, index, code, 'obitos_oms');
      return obitos ? whoRateOf(obitos) : null;
    }
    case 'painel':
      // DIAG_DETH tem 3 caracteres: só capítulo, grupo ou categoria de neoplasia maligna (C00–C97).
      if (node.nivel === 'subcategoria' || !cats.every((c) => c[0] === 'C' && c <= 'C97')) return null;
      return derive(molde(index, 'painel'), {
        id, coluna: `casos_po_cid_${key}`, tema, rotulo_pt: `Painel Oncologia: casos de ${nome}`, descricao_pt: `Registros do Painel Oncologia com DIAG_DETH em ${nome}.`,
        codigos: { cid: [code] }, coleta: { conector: 'painel', tipo: 'recorte', diag: [code] },
      });
    case 'nascidos':
      if (!cats.every((c) => c[0] === 'Q')) return null;
      return derive(molde(index, 'sinasc'), {
        id, coluna: `nascidos_cid_${key}`, tema, rotulo_pt: `Nascidos com ${nome}`,
        descricao_pt: `CODANOMAL contém ${code} (busca por substring: um nascido pode ter vários códigos).`,
        codigos: { cid: [code] }, filtros_padrao: ['substring em CODANOMAL'], coleta: { conector: 'sinasc', tipo: 'recorte', anomalia: [code] },
      });
    default: return null;
  }
}

/** Internações com qualquer procedimento (principal da AIH) sob um código do SIGTAP (grupo, subgrupo, forma ou procedimento). */
export function sigtapVariable(tables: DatasusTables, index: Pick<CatalogIndex, 'byId'>, code: string): VariableDefinition | null {
  const si = sigtapIndex(tables.sigtap);
  const node = si.byCode.get(code);
  const procs = si.aihUnder(code);
  if (!node || !procs.length) return null;
  const nome = procs.length === 1 ? `${node.label} (${code})` : `${node.label} (${procs.length} procedimentos SIGTAP)`;
  return derive(molde(index, 'sihProc'), {
    id: `sigtap_${code}_internacoes`, coluna: `aih_proc_sigtap_${code}`, tema: ['procedimentos-sus'],
    rotulo_pt: `Internações: ${nome}`, descricao_pt: `AIHs com procedimento realizado (PROC_REA) em ${nome}, conforme o SIGTAP (${tables.sigtap.fonte.rotulo}).`,
    transformacao: `lista exata de códigos SIGTAP sob ${code} que podem ser o procedimento principal de uma AIH (${tables.sigtap.fonte.rotulo})`,
    codigos: { sigtap: procs, outros: { rotulos_sigtap: procs.slice(0, 60).map((c) => `${c} ${si.procName.get(c) ?? ''}`.trim()) } },
    filtros_padrao: [`PROC_REA em ${procs.length} código${procs.length > 1 ? 's' : ''} SIGTAP sob ${code}`, 'IDENT = 1'],
    coleta: { conector: 'sih', tipo: 'recorte', proc: procs },
  });
}

/** Nome de um código do CNES na tabela do tipo (ocupação, serviço, habilitação, leito, equipamento, estabelecimento). */
export function cnesNome(tables: DatasusTables, tipo: CnesTipo, code: string): string | undefined {
  if (tipo === 'pfg') return cboGroup(tables.sigtap.ocupacoes, code)?.rotulo;
  if (tipo === 'pf') return tables.sigtap.ocupacoes.find(([c]) => c.toUpperCase() === code.toUpperCase())?.[1];
  const tabela: Array<[string, string]> = tipo === 'sr' ? tables.sigtap.servicos : tipo === 'hb' ? tables.sigtap.habilitacoes
    : tipo === 'lt' || tipo === 'ltsus' ? tables.cnes.leitos : tipo === 'eq' ? tables.cnes.equipamentos : tipo === 'eqt' ? tables.cnes.tiposEquipamento : tables.cnes.estabelecimentos;
  return tabela.find(([c]) => c === code)?.[1];
}

/**
 * Rede do CNES: profissionais por ocupação (PF), leitos por especialidade (LT, existentes ou SUS), equipamentos (EQ,
 * por código ou tipo) e estabelecimentos por tipo de unidade (ST), com serviço especializado (SR) ou habilitação (HB).
 */
export function cnesVariable(tables: DatasusTables, index: Pick<CatalogIndex, 'byId'>, tipo: CnesTipo, code: string): VariableDefinition | null {
  const nome = cnesNome(tables, tipo, code);
  if (!nome) return null;
  const id = `cnes_${tipo}_${code.toLowerCase()}`;
  const tema: ThemeId[] = ['rede-cnes'];
  switch (tipo) {
    case 'pf': {
      const cbo = code.toUpperCase();
      return derive(molde(index, 'pf'), {
        id, coluna: `vinculos_cbo_${code.toLowerCase()}`, tema, rotulo_pt: `${nome} (CBO ${cbo}): vínculos`,
        descricao_pt: `Linhas do CNES-PF com CBO ${cbo} (${nome}); um profissional pode ter vários vínculos.`,
        codigos: { cbo: [cbo] }, filtros_padrao: [`CBO ∈ {${cbo}}`], coleta: { conector: 'cnes', arquivo: 'PF', medida: 'linhas', filtro: { CBO: [cbo] } },
      });
    }
    case 'pfg': {
      const { codigos } = cboGroup(tables.sigtap.ocupacoes, code)!;
      const lista = `${codigos.slice(0, 8).join(', ')}${codigos.length > 8 ? ', …' : ''}`;
      return derive(molde(index, 'pf'), {
        id, coluna: `vinculos_cbo_${code}`, tema, rotulo_pt: `${nome} (${codigos.length} ocupações da CBO): vínculos`,
        descricao_pt: `Linhas do CNES-PF com CBO de ${nome} (${codigos.length} ocupações: ${lista}); um profissional pode ter vários vínculos.`,
        codigos: { cbo: codigos }, filtros_padrao: [`CBO ∈ {${lista}}`], coleta: { conector: 'cnes', arquivo: 'PF', medida: 'linhas', filtro: { CBO: codigos } },
      });
    }
    case 'lt': case 'ltsus': {
      const sus = tipo === 'ltsus';
      // O conector compara CODLEITO sem zeros à esquerda ("01" → "1").
      const valor = String(Number(code));
      return derive(molde(index, 'lt'), {
        id, coluna: `leitos_${code}_${sus ? 'sus' : 'existentes'}`, tema, rotulo_pt: `Leitos ${sus ? 'SUS' : 'existentes'}: ${nome} (especialidade ${code})`,
        descricao_pt: `Soma de ${sus ? 'QT_SUS' : 'QT_EXIST'} no CNES-LT com CODLEITO ${code} (${nome}), por município do estabelecimento.`,
        codigos: { outros: { CODLEITO: [valor] } }, filtros_padrao: [`CODLEITO ∈ {${code}}`],
        coleta: { conector: 'cnes', arquivo: 'LT', medida: 'soma', campo_valor: sus ? 'QT_SUS' : 'QT_EXIST', filtro: { CODLEITO: [valor] } },
      });
    }
    case 'eq': case 'eqt': {
      const codigos = tipo === 'eq' ? [code] : tables.cnes.equipamentos.filter(([c]) => c.startsWith(code)).map(([c]) => c);
      if (!codigos.length) return null;
      return derive(molde(index, 'eq'), {
        id, coluna: tipo === 'eq' ? `equipamentos_${code}` : `equipamentos_tipo_${code}`, tema,
        rotulo_pt: tipo === 'eq' ? `Equipamentos existentes: ${nome} (${code})` : `Equipamentos existentes: ${nome} (tipo ${code}, ${codigos.length} equipamentos)`,
        descricao_pt: `Soma de QT_EXIST no CNES-EQ com TIPEQUIP + CODEQUIP em ${codigos.length === 1 ? code : `${codigos.length} códigos do tipo ${code}`} (${nome}).`,
        codigos: { outros: { COD_EQUIP_4D: codigos } }, filtros_padrao: [`COD_EQUIP_4D ∈ {${codigos.slice(0, 8).join(', ')}${codigos.length > 8 ? ', …' : ''}}`],
        coleta: { conector: 'cnes', arquivo: 'EQ', medida: 'soma', campo_valor: 'QT_EXIST', filtro: { COD_EQUIP_4D: codigos } },
      });
    }
    default: {
      const arquivo = tipo === 'sr' ? 'SR' : tipo === 'hb' ? 'HB' : 'ST';
      const campo = tipo === 'sr' ? 'SERV_ESP' : tipo === 'hb' ? 'SGRUPHAB' : 'TP_UNID';
      const coluna = tipo === 'sr' ? `estabelecimentos_servico_${code}` : tipo === 'hb' ? `estabelecimentos_habilitacao_${code}` : `estabelecimentos_tipo_${code}`;
      const oque = tipo === 'sr' ? `com o serviço ${code}` : tipo === 'hb' ? `com a habilitação ${code}` : `do tipo ${code}`;
      return derive(molde(index, 'sr'), {
        id, coluna, tema, rotulo_pt: `Estabelecimentos ${oque}: ${nome}`,
        descricao_pt: `CNES distintos no CNES-${arquivo} com ${campo} ${code} (${nome}).`,
        codigos: { outros: { [campo]: [code] } }, filtros_padrao: [`${campo} ∈ {${code}}`],
        coleta: { conector: 'cnes', arquivo, medida: 'cnes_distintos', filtro: { [campo]: [code] } },
      });
    }
  }
}

/** Recria uma variável sintética a partir do id (null se o id não é sintético ou o código não existe nas tabelas). */
export function syntheticVariable(tables: DatasusTables, index: Pick<CatalogIndex, 'byId'>, id: string): VariableDefinition | null {
  const cid = CID_ID.exec(id);
  if (cid) return cidVariable(tables, index, cidFromKey(cid[1]!), cid[2] as CidMeasure);
  const sig = SIGTAP_ID.exec(id);
  if (sig) return sigtapVariable(tables, index, sig[1]!);
  const cnes = CNES_ID.exec(id);
  if (cnes) {
    const [, pf, pfCode, tipo, code, pfg, key] = cnes;
    if (pf) return cnesVariable(tables, index, 'pf', pfCode!.toUpperCase());
    if (pfg) return cnesVariable(tables, index, 'pfg', key!);
    return cnesVariable(tables, index, tipo as CnesTipo, code!);
  }
  return null;
}

/* ───────────── itens do passo 1 vindos das tabelas ───────────── */

const CID_AREA: Omit<ClinicalArea, 'itens'> = { id: 'cid10', rotulo: 'CID-10 completa', tipo: 'doencas' };
const SIGTAP_AREA: Omit<ClinicalArea, 'itens'> = { id: 'sigtap', rotulo: 'Procedimentos do SUS (SIGTAP)', tipo: 'procedimentos' };
export const TABLE_AREA_IDS: ReadonlySet<string> = new Set([CID_AREA.id, SIGTAP_AREA.id]);

/** Item do passo 1 (com as variáveis de cada desfecho) para um código da CID-10 ou do SIGTAP. */
export function tableItem(tables: DatasusTables, index: Pick<CatalogIndex, 'byId'>, item: string): { item: AreaItem; variables: VariableDefinition[] } | null {
  if (item.startsWith(CID_ITEM)) {
    const code = item.slice(CID_ITEM.length);
    const node = cidIndex(tables.cid10).byCode.get(code);
    if (!node) return null;
    const variables = CID_MEASURES.flatMap((m) => cidVariable(tables, index, code, m) ?? []);
    return { item: { id: item, rotulo: node.label, cids: [code], sinonimos: [], variaveis: variables.map((v) => v.id) }, variables };
  }
  if (item.startsWith(SIGTAP_ITEM)) {
    const code = item.slice(SIGTAP_ITEM.length);
    const v = sigtapVariable(tables, index, code);
    const node = sigtapIndex(tables.sigtap).byCode.get(code);
    if (!v || !node) return null;
    return { item: { id: item, rotulo: `${node.label} (SIGTAP ${code})`, sinonimos: [], variaveis: [v.id] }, variables: [v] };
  }
  return null;
}

/**
 * Índice com os itens das tabelas que estão nas linhas do passo 1 e as variáveis sintéticas usadas na coleta
 * (assim diseaseOptions, prévia, script e alertas as tratam como qualquer variável do catálogo).
 */
export function withDatasus(index: CatalogIndex, tables: DatasusTables | null, items: readonly string[], ids: readonly string[]): CatalogIndex {
  if (!tables) return index;
  const extra = new Map<string, VariableDefinition>();
  const cidItems: AreaItem[] = [];
  const sigtapItems: AreaItem[] = [];
  for (const it of new Set(items.filter(isTableItem))) {
    const built = tableItem(tables, index, it);
    if (!built) continue;
    (it.startsWith(CID_ITEM) ? cidItems : sigtapItems).push(built.item);
    for (const v of built.variables) extra.set(v.id, v);
  }
  for (const id of ids) {
    if (index.byId.has(id) || extra.has(id) || !isSyntheticVariable(id)) continue;
    const v = syntheticVariable(tables, index, id);
    if (v) extra.set(v.id, v);
  }
  if (!extra.size && !cidItems.length && !sigtapItems.length) return index;
  const areas = [...(index.catalog.areas ?? []),
    ...(cidItems.length ? [{ ...CID_AREA, itens: cidItems }] : []), ...(sigtapItems.length ? [{ ...SIGTAP_AREA, itens: sigtapItems }] : [])];
  const variablesByItem = new Map(index.variablesByItem);
  for (const item of [...cidItems, ...sigtapItems]) variablesByItem.set(item.id, new Set(item.variaveis));
  return {
    ...index,
    catalog: { ...index.catalog, areas, variaveis: [...index.catalog.variaveis, ...extra.values()] },
    byId: new Map([...index.byId, ...extra]),
    variablesByItem,
  };
}

/* ───────────── SINAN: todos os agravos (fica no catálogo, área própria) ───────────── */

interface SinanAgravo { codigo: string; rotulo: string; inicio: number; fim: number }
export const SINAN_AGRAVOS: readonly SinanAgravo[] = (sinanTable as { agravos: SinanAgravo[] }).agravos;

const NEW_THEMES: VariableCatalog['temas'] = [
  { id: 'cid10', rotulo: 'Doenças (CID-10 completa)' }, { id: 'procedimentos-sus', rotulo: 'Procedimentos do SUS (SIGTAP)' },
  { id: 'notificacao', rotulo: 'Agravos de notificação (SINAN)' }, { id: 'rede-cnes', rotulo: 'Rede de saúde (CNES)' },
];

/**
 * Catálogo com os agravos do SINAN que ainda não têm linha curada (tuberculose e pneumoconioses já têm): uma
 * variável de notificações por agravo, na área "Agravos de notificação (SINAN)".
 */
export function withSinanAgravos(catalog: VariableCatalog): VariableCatalog {
  const base = catalog.variaveis.find((v) => v.id === MOLDES.sinan);
  if (!base || catalog.areas?.some((a) => a.id === 'sinan')) return catalog;
  const curados = new Set(catalog.variaveis.flatMap((v) => (v.fonte === 'sinan' && typeof v.coleta.agravo === 'string' ? [v.coleta.agravo] : [])));
  const agravos = SINAN_AGRAVOS.filter((a) => !curados.has(a.codigo));
  const variaveis = agravos.map((a): VariableDefinition => derive(base, {
    id: `sinan_${a.codigo.toLowerCase()}_notificacoes`, coluna: `notificacoes_${a.codigo.toLowerCase()}`, tema: ['notificacao'],
    rotulo_pt: `Notificações: ${a.rotulo}`, descricao_pt: `Todas as notificações de ${a.rotulo} no SINAN (arquivos ${a.codigo}BR{AA}.dbc), pela data de diagnóstico ou, sem ela, de notificação.`,
    unidade: 'notificações', periodo_disponivel: { inicio: String(a.inicio), fim: String(a.fim), observacao: 'Anos recentes podem estar na pasta de dados preliminares.' },
    transformacao: `${a.codigo}BR{AA}.dbc, FINAIS → PRELIM`,
    coleta: { conector: 'sinan', agravo: a.codigo, tipo: 'recorte', regra: 'todos' },
  }));
  const area: ClinicalArea = {
    id: 'sinan', rotulo: 'Agravos de notificação (SINAN)', tipo: 'agravos',
    itens: agravos.map((a, i) => ({ id: `${SINAN_ITEM}${a.codigo}`, rotulo: a.rotulo, sinonimos: [a.codigo, 'SINAN', 'notificação'], variaveis: [variaveis[i]!.id] })),
  };
  return { ...catalog, temas: [...catalog.temas, ...NEW_THEMES.filter((t) => !catalog.temas.some((x) => x.id === t.id))], variaveis: [...catalog.variaveis, ...variaveis], areas: [...(catalog.areas ?? []), area] };
}

/** Desfecho que cada medida do passo 1 representa, para quem lê o id de uma variável CID. */
export const CID_MEASURE_OF: Record<CidMeasure, MeasureId> = {
  internacoes: 'internacoes', obitos_cb: 'obitos_cb', obitos_qm: 'obitos_qm', obitos_oms: 'obitos_oms', taxa_oms: 'taxa_oms', painel: 'painel', nascidos: 'nascidos',
};
