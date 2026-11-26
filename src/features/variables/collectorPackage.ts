/**
 * Pacote lacir-coletor (PyPI). O motor do coletor (collector/lacir_coleta.py) e as tabelas fixas (catálogo, 5.570
 * municípios com Região e Macro de Saúde, sedes, países) vão no pacote; o comando do site leva só a receita:
 *
 *   uvx --python 3.12 lacir-coletor@1.0.0 L1…
 *
 * "L1…" = JSON → deflate (sem cabeçalho) → base64url. O JSON tem a receita como diferença de um padrão (JSON Merge
 * Patch), as variáveis e fontes que mudaram desde a publicação e alguns números; o que dá para deduzir (municípios do
 * território, geografia, sedes, países) fica de fora. O pacote (pacote-coletor/src/lacir_coletor/receita.py) remonta
 * o mesmo CONFIG do script colado, e collectorPackage.test.ts compara os dois.
 *
 * O comando mira a versão PUBLICADA (data/pacoteColetor.json, gravado depois do `uv publish`). Variáveis e fontes que
 * mudaram depois disso vão inteiras na receita. Se o motor mudou, ou o pacote ainda não foi publicado, o site volta
 * ao script colado: o que roda é sempre o código desta versão do site.
 */
import template from './collector/lacir_coleta.py?raw';
import { COUNTRIES, WHO_COUNTRY_ALIASES } from './countries';
import { DEFAULT_CALENDAR, DEFAULT_RECIPE_OUTPUT } from './recipe';
import { compactSource, compactVariable } from './scriptGenerator';
import { MACRORREGIOES, resolveTerritory, type TerritoryModel } from './territorySelection';
import { continentOfCountry } from './worldSheet';
import type { CatalogIndex } from './catalog';
import type { CollectionRecipe } from './types';

export const PACKAGE_NAME = 'lacir-coletor';
/** Python fixo: o datasus-dbc 0.1.3 tem wheel até o 3.12 e o pyarrow do PM2,5 pede 3.11+. */
export const PACKAGE_PYTHON = '3.12';
export const PAYLOAD_PREFIX = 'L1';
/** Formato do JSON da receita (muda só se o pacote passar a ler outro formato). */
export const PAYLOAD_FORMAT = 1;
/** Acima disso o comando volta a ser o script colado (o cmd do Windows aceita até 8.191 caracteres numa linha). */
export const MAX_PAYLOAD_CHARS = 6000;

/** Registro da versão publicada no PyPI (data/pacoteColetor.json). */
export interface PublishedPackage {
  /** Versão no PyPI; null = ainda não publicado (o site usa o script colado). */
  versao: string | null;
  formato: number;
  /** Hash do motor publicado (collector/lacir_coleta.py daquela versão). */
  motor: string;
  /** Hash de cada tabela fixa publicada (geo, sedes, paises, padroes). */
  dados: Record<string, string>;
  catalogo_versao: string;
  /** Impressão digital de cada variável e fonte do catálogo publicado. */
  variaveis: Record<string, string>;
  fontes: Record<string, string>;
}

/* ───────────── hash estável (síncrono, sem crypto: só detecta mudança) ───────────── */

/** cyrb53: 53 bits em 14 dígitos hexadecimais. */
export function hashText(text: string): string {
  let h1 = 0xdeadbeef;
  let h2 = 0x41c6ce57;
  for (let i = 0; i < text.length; i++) {
    const ch = text.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 2654435761);
    h2 = Math.imul(h2 ^ ch, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return (4294967296 * (2097151 & h2) + (h1 >>> 0)).toString(16).padStart(14, '0');
}

function sortKeys(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(sortKeys);
  if (value && typeof value === 'object') {
    return Object.fromEntries(Object.keys(value).sort().map((k) => [k, sortKeys((value as Record<string, unknown>)[k])]));
  }
  return value;
}

/** JSON com as chaves em ordem (e sem os `undefined`, como no arquivo). */
export const stableJson = (value: unknown): string => JSON.stringify(sortKeys(JSON.parse(JSON.stringify(value ?? null))));
export const fingerprint = (value: unknown): string => hashText(stableJson(value));

/* ───────────── tabelas fixas do pacote ───────────── */

export const ALL_UFS: readonly string[] = MACRORREGIOES.flatMap(({ ufs }) => ufs);

/** Receita padrão: a receita da página sem nenhuma escolha (os campos iguais a este não vão no comando). */
export function defaultRecipe() {
  return {
    versao_receita: 1,
    variaveis: [] as string[],
    territorio: { selecoes: [], referencia: 'residencia', ufs_busca: [...ALL_UFS], busca_completa: true },
    periodo: { inicio: '2024-01', fim: '2024-12', granularidade: 'mes', base_sih: 'competencia', margem_competencias: 6 },
    saida: { ...DEFAULT_RECIPE_OUTPUT },
    calendario: { ...DEFAULT_CALENDAR },
    comparacoes: [],
    paises: [],
  };
}

export interface PackageData {
  'catalogo.json': { versao: string; variaveis: Record<string, unknown>; fontes: Record<string, unknown> };
  'geo.json': { municipios: Record<string, [string, string, string, string, string]>; regioes: Record<string, [string, string]>; macros: Record<string, string>; macrorregioes: Record<string, readonly string[]> };
  'sedes.json': Record<string, readonly [number, number]>;
  'paises.json': { iso3: string[]; nomes: Record<string, string[]>; continentes: Record<string, string> };
  'padroes.json': { receita: ReturnType<typeof defaultRecipe> };
}

/**
 * Variáveis do catálogo do pacote. As ~23 mil causas da OMS geradas de whoMortalityCauses.json (31 MB) ficam fora,
 * menos a primeira de cada medida (óbitos, taxa…), que serve de molde: uma causa usada vai na receita como diferença dela.
 */
function packageVariables(index: CatalogIndex) {
  const curadas = new Set(index.catalog.variaveis.map((v) => v.id));
  const moldes = new Set<string>();
  return [...index.byId.values()].filter((v) => {
    if (curadas.has(v.id) || v.coleta.conector !== 'who_mortality') return true;
    const medida = String(v.coleta.medida ?? '');
    if (moldes.has(medida)) return false;
    moldes.add(medida);
    return true;
  });
}

/** O que vai em pacote-coletor/src/lacir_coletor/dados (gerado pelo teste do pacote, sempre a partir do site). */
export function packageData(index: CatalogIndex, model: TerritoryModel, seats: Readonly<Record<string, readonly [number, number]>>): PackageData {
  const plain = <T,>(value: T): T => JSON.parse(JSON.stringify(value)) as T;
  return {
    'catalogo.json': {
      versao: index.catalog.versao,
      variaveis: Object.fromEntries(packageVariables(index).map((v) => [v.id, plain(compactVariable(v))])),
      fontes: Object.fromEntries(index.catalog.fontes.map((s) => [s.id, plain(compactSource(s))])),
    },
    'geo.json': {
      municipios: Object.fromEntries([...model.municipios].map(([code, m]) => [code, [m.nome, m.uf, m.regiao, m.macro, m.cod7]])),
      regioes: Object.fromEntries([...model.regioes].map(([code, r]) => [code, [r.nome, r.macro]])),
      macros: Object.fromEntries([...model.macros].map(([code, m]) => [code, m.nome])),
      macrorregioes: Object.fromEntries(MACRORREGIOES.map(({ codigo, ufs }) => [codigo, ufs])),
    },
    'sedes.json': Object.fromEntries(Object.entries(seats).map(([code, [lat, lon]]) => [code, [lat, lon] as const])),
    'paises.json': {
      iso3: COUNTRIES.map((c) => c.iso3),
      nomes: Object.fromEntries(COUNTRIES.map(({ iso3, nome, aliases }) => {
        const whoName = WHO_COUNTRY_ALIASES[iso3];
        return [iso3, [...new Set([nome, ...aliases, ...(whoName ? [whoName] : [])])]];
      })),
      continentes: continentOfCountry(),
    },
    'padroes.json': { receita: defaultRecipe() },
  };
}

/** Registro de publicação a partir dos dados do pacote (gravado em data/pacoteColetor.json depois do `uv publish`). */
export function publicationRecord(versao: string, data: PackageData, motor: string = template): PublishedPackage {
  return {
    versao,
    formato: PAYLOAD_FORMAT,
    motor: hashText(motor),
    dados: Object.fromEntries((['geo.json', 'sedes.json', 'paises.json', 'padroes.json'] as const).map((f) => [f, fingerprint(data[f])])),
    catalogo_versao: data['catalogo.json'].versao,
    variaveis: Object.fromEntries(Object.entries(data['catalogo.json'].variaveis).map(([id, v]) => [id, fingerprint(v)])),
    fontes: Object.fromEntries(Object.entries(data['catalogo.json'].fontes).map(([id, s]) => [id, fingerprint(s)])),
  };
}

/* ───────────── receita compacta ───────────── */

const isPlainObject = (v: unknown): v is Record<string, unknown> => Boolean(v) && typeof v === 'object' && !Array.isArray(v);

function hasNull(value: unknown): boolean {
  if (value === null) return true;
  if (Array.isArray(value)) return value.some(hasNull);
  if (isPlainObject(value)) return Object.values(value).some(hasNull);
  return false;
}

const SAME = Symbol('igual');

/** Diferença no formato JSON Merge Patch (RFC 7386): só o que muda; chave que sumiu vira null. */
export function mergePatchDiff(base: unknown, target: unknown): unknown {
  if (isPlainObject(base) && isPlainObject(target)) {
    const out: Record<string, unknown> = {};
    for (const key of Object.keys(base)) if (target[key] === undefined) out[key] = null;
    for (const [key, value] of Object.entries(target)) {
      if (value === undefined) continue;
      if (!(key in base) || base[key] === undefined) { out[key] = value; continue; }
      const diff = mergePatchDiff(base[key], value);
      if (diff !== SAME) out[key] = diff;
    }
    return Object.keys(out).length ? out : SAME;
  }
  return stableJson(base) === stableJson(target) ? SAME : target;
}

/** Aplica um Merge Patch (o mesmo que o pacote faz). */
export function applyMergePatch(base: unknown, patch: unknown): unknown {
  if (!isPlainObject(patch)) return JSON.parse(JSON.stringify(patch));
  const out: Record<string, unknown> = isPlainObject(base) ? JSON.parse(JSON.stringify(base)) : {};
  for (const [key, value] of Object.entries(patch)) {
    if (value === null) delete out[key];
    else out[key] = applyMergePatch(out[key], value);
  }
  return out;
}

const sameList = (a: readonly string[] | undefined, b: readonly string[] | undefined) => JSON.stringify(a ?? []) === JSON.stringify(b ?? []);

/** Tira da receita os municípios que o pacote deduz das escolhas (mesma regra de applyComparisons). */
function withoutDerivedMunicipalities(receita: CollectionRecipe, model: TerritoryModel): CollectionRecipe {
  const out = JSON.parse(JSON.stringify(receita)) as CollectionRecipe;
  const uniao = new Set(resolveTerritory(out.territorio.selecoes ?? [], model).municipios);
  for (const c of out.comparacoes ?? []) {
    for (const g of c.grupos) {
      for (const m of g.municipios ?? []) uniao.add(m);
      if ((g.selecoes?.length || c.tipo === 'territorio') && sameList(g.municipios, resolveTerritory(g.selecoes ?? [], model).municipios)) delete g.municipios;
    }
  }
  if (sameList(out.territorio.municipios, [...uniao].sort())) delete (out.territorio as Partial<CollectionRecipe['territorio']>).municipios;
  return out;
}

const roundTripMs = (iso: unknown): number | undefined => {
  if (typeof iso !== 'string') return undefined;
  const ms = Date.parse(iso);
  return Number.isFinite(ms) && new Date(ms).toISOString() === iso ? ms : undefined;
};

/**
 * Variável que não está no pacote publicado (gerada no site ou mudada depois): vai como diferença da variável do
 * catálogo publicado mais parecida ({"@": id_do_molde, ...diferença}), ou inteira se nenhuma ajudar. Só servem de molde
 * as que estão iguais no site e no pacote publicado.
 */
function definitionAgainstCatalog(v: Record<string, unknown>, moldes: ReadonlyArray<readonly [string, Record<string, unknown>]>): unknown {
  if (hasNull(v)) return v;
  let melhor: unknown = v;
  let tamanho = JSON.stringify(v).length;
  for (const [id, molde] of moldes) {
    if (molde.fonte !== v.fonte) continue;
    const diff = mergePatchDiff(molde, v);
    const candidato = diff === SAME ? { '@': id } : { '@': id, ...(diff as Record<string, unknown>) };
    const n = JSON.stringify(candidato).length;
    if (n < tamanho) { melhor = candidato; tamanho = n; }
  }
  return melhor;
}

/** O JSON da receita compacta (antes de comprimir). `index` = índice do site (as variáveis atuais, para os moldes). */
export function payloadObject(config: Record<string, unknown>, model: TerritoryModel, published: PublishedPackage, index?: CatalogIndex): Record<string, unknown> {
  const receita = config.receita as CollectionRecipe;
  const variaveis = config.variaveis as Array<{ id: string; fonte: string }>;
  const fontes = config.fontes as Record<string, unknown>;
  const out: Record<string, unknown> = {};
  const t = roundTripMs(receita.criada_em);
  if (hasNull(receita)) {
    out.R = receita;
  } else {
    const base = { ...defaultRecipe(), catalogo_versao: published.catalogo_versao, criada_em: t !== undefined ? receita.criada_em : '' };
    const patch = mergePatchDiff(base, withoutDerivedMunicipalities(receita, model));
    if (patch !== SAME) out.p = patch;
  }
  if (t !== undefined) out.t = t;
  const ids = variaveis.map((v) => v.id);
  if (!sameList(ids, receita.variaveis)) out.v = ids;
  const novas = variaveis.filter((v) => published.variaveis[v.id] !== fingerprint(v));
  if (novas.length) {
    const fontesNovas = new Set(novas.map((v) => v.fonte));
    const moldes = index ? [...index.byId.values()].filter((m) => fontesNovas.has(m.fonte) && published.variaveis[m.id])
      .map((m) => [m.id, JSON.parse(JSON.stringify(compactVariable(m))) as Record<string, unknown>] as const)
      .filter(([id, m]) => published.variaveis[id] === fingerprint(m)) : [];
    out.d = Object.fromEntries(novas.map((v) => [v.id, definitionAgainstCatalog(JSON.parse(JSON.stringify(v)) as Record<string, unknown>, moldes)]));
  }
  const fontesNovas = Object.entries(fontes).filter(([id, s]) => published.fontes[id] !== fingerprint(s));
  if (fontesNovas.length) out.f = Object.fromEntries(fontesNovas);
  if (config.taxas_epidemiologicas) out.r = config.taxas_epidemiologicas;
  out.e = config.estimativa_mb;
  const g = roundTripMs(config.gerado_em);
  if (g === undefined) out.G = config.gerado_em;
  else if (t !== undefined) { if (g !== t) out.g = g - t; } else out.G = config.gerado_em;
  if ('sedes' in config) out.s = 1;
  if (config.catalogo_versao !== receita.catalogo_versao) out.c = config.catalogo_versao;
  return out;
}

async function deflateRaw(bytes: Uint8Array): Promise<Uint8Array> {
  const stream = new ReadableStream<Uint8Array>({ start(controller) { controller.enqueue(bytes); controller.close(); } })
    .pipeThrough(new CompressionStream('deflate-raw') as unknown as TransformStream<Uint8Array, Uint8Array>);
  const reader = stream.getReader();
  const parts: Uint8Array[] = [];
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    parts.push(value);
  }
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let offset = 0;
  for (const part of parts) { out.set(part, offset); offset += part.length; }
  return out;
}

function base64Url(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i += 0x8000) binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export type PackagePlan =
  | { ok: true; versao: string; receita: string; pyarrow: boolean; json: string }
  | { ok: false; motivo: 'nao-publicado' | 'motor-mudou' | 'formato' | 'sem-compressao' | 'grande' };

/**
 * Decide se esta coleta roda pelo pacote publicado e monta a receita compacta. As tabelas fixas (geo, sedes, países,
 * padrões) não são conferidas aqui: collectorPackage.test.ts falha se mudarem sem uma publicação nova.
 */
export async function planPackageRun(config: Record<string, unknown>, model: TerritoryModel, published: PublishedPackage,
  index?: CatalogIndex, motor: string = template): Promise<PackagePlan> {
  if (!published.versao) return { ok: false, motivo: 'nao-publicado' };
  if (published.formato !== PAYLOAD_FORMAT) return { ok: false, motivo: 'formato' };
  if (published.motor !== hashText(motor)) return { ok: false, motivo: 'motor-mudou' };
  if (typeof CompressionStream === 'undefined') return { ok: false, motivo: 'sem-compressao' };
  const json = JSON.stringify(payloadObject(config, model, published, index));
  const receita = PAYLOAD_PREFIX + base64Url(await deflateRaw(new TextEncoder().encode(json)));
  if (receita.length > MAX_PAYLOAD_CHARS) return { ok: false, motivo: 'grande' };
  const pyarrow = (config.variaveis as Array<{ coleta?: { conector?: unknown } }>).some((v) => v.coleta?.conector === 'pm25');
  return { ok: true, versao: published.versao, receita, pyarrow, json };
}

let publishedPromise: Promise<PublishedPackage> | undefined;
/** Registro da versão publicada, carregado só ao gerar o comando (fica fora do pacote inicial do site). */
export function loadPublishedPackage(): Promise<PublishedPackage> {
  publishedPromise ??= import('./data/pacoteColetor.json').then((m) => m.default as unknown as PublishedPackage)
    .catch((error) => { publishedPromise = undefined; throw error; });
  return publishedPromise;
}
