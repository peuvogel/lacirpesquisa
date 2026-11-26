/**
 * Gera o script Python único (PEP 723) a partir da receita: substitui o bloco CONFIG do modelo
 * (collector/lacir_coleta.py), fixa as dependências e remove os conectores que a seleção não usa.
 */
import template from './collector/lacir_coleta.py?raw';
import type { CatalogIndex } from './catalog';
import { collectionVariableIds, selectedRateColumns } from './epidemiologicalRates';
import { COUNTRIES, WHO_COUNTRY_ALIASES } from './countries';
import { continentOfCountry, worldOptions } from './worldSheet';
import { estimateCollection, needsSeats } from './recipe';
import type { TerritoryModel } from './territorySelection';
import type { CollectionRecipe, SourceDefinition, VariableDefinition } from './types';

export const SCRIPT_FILENAME = 'lacir_coleta.py';
export const PINNED = {
  openpyxl: 'openpyxl==3.1.5',
  datasusDbc: 'datasus-dbc==0.1.3',
  pyarrow: 'pyarrow==26.0.1',
} as const;

/** Plataformas com wheel do datasus-dbc 0.1.3 (macOS Intel/ARM, Windows x64, Linux x86_64/aarch64). */
const DBC_MARKER = "platform_machine == 'x86_64' or platform_machine == 'AMD64' or platform_machine == 'arm64' or platform_machine == 'aarch64'";

const CONNECTOR_BLOCKS: Record<string, string[]> = {
  sih: ['conector:sih', 'bloco:registros', 'bloco:dbc'],
  sim: ['conector:sim', 'bloco:registros', 'bloco:dbc'],
  sinasc: ['conector:sinasc', 'bloco:registros', 'bloco:dbc'],
  sinan: ['conector:sinan', 'bloco:registros', 'bloco:dbc'],
  painel: ['conector:painel', 'bloco:registros', 'bloco:dbc'],
  cnes: ['conector:cnes', 'bloco:registros', 'bloco:dbc'],
  cnes_huf: ['conector:cnes'],
  sisab: ['conector:sisab'],
  altitude: ['conector:altitude'],
  nasa_power: ['conector:nasa_power'],
  pm25: ['conector:pm25'],
  inpe: ['conector:inpe'],
  vigitel: ['conector:vigitel'],
  cfem: ['conector:mineracao'],
  sigmine: ['conector:mineracao', 'bloco:dbc'],
  anm_producao: ['conector:mineracao'],
  anm_lavra: ['conector:mineracao'],
  who_mortality: ['conector:internacional'],
  who_gho: ['conector:internacional'],
  who_tb: ['conector:internacional'],
  worldbank: ['conector:internacional'],
  undp_hdi: ['conector:internacional'],
  ibas: ['conector:internacional'],
};
/** Sempre mantidos: população e tabelas SIDRA servem de peso/denominador. */
const ALWAYS = ['conector:ibge'];

export interface GeneratedScript {
  script: string;
  config: Record<string, unknown>;
  dependencies: string[];
  requiresPython: string;
  blocks: string[];
  bytes: number;
  estimateMb: number;
}

/** Remove do modelo os trechos `# >>> tipo:nome` … `# <<< tipo:nome` cujo nome não está em `keep`. */
export function stripBlocks(source: string, keep: ReadonlySet<string>): string {
  const out: string[] = [];
  let skipping: string | null = null;
  for (const line of source.split('\n')) {
    const open = /^# >>> ((?:bloco|conector):[a-z0-9_]+)\s*$/.exec(line);
    const close = /^# <<< ((?:bloco|conector):[a-z0-9_]+)\s*$/.exec(line);
    if (skipping) {
      if (close?.[1] === skipping) skipping = null;
      continue;
    }
    if (open && !keep.has(open[1]!)) { skipping = open[1]!; continue; }
    if (open || close) continue;
    out.push(line);
  }
  return out.join('\n').replace(/\n{4,}/g, '\n\n\n');
}

export function compactVariable(variable: VariableDefinition) {
  const {
    id, coluna, rotulo_pt, fonte, tipo, unidade, fonte_primaria, ferramenta_extracao, acesso, endpoint, documentacao, codigos, filtros_padrao,
    transformacao, agregacao, recorte, derivada, coleta, granularidade_temporal, periodo_disponivel, limitacoes_pt,
  } = variable;
  return {
    id, coluna, rotulo_pt, fonte, tipo, unidade, fonte_primaria, ferramenta_extracao, acesso, endpoint, documentacao, codigos, filtros_padrao, transformacao,
    agregacao, recorte: Boolean(recorte), derivada: Boolean(derivada), coleta: { ...coleta }, granularidade_temporal, periodo_disponivel, limitacoes_pt,
  };
}

/** Fonte como vai no CONFIG (e no catálogo do pacote lacir-coletor). */
export function compactSource(s: SourceDefinition) {
  return { id: s.id, rotulo: s.rotulo, fonte_primaria: s.fonte_primaria, ferramenta_extracao: s.ferramenta_extracao, endpoint: s.endpoint, documentacao: s.documentacao, limitacoes_pt: s.limitacoes_pt };
}

export interface GeneratorInput {
  recipe: CollectionRecipe;
  index: CatalogIndex;
  model: TerritoryModel;
  /** Coordenadas das sedes (lat, lon) por município, carregadas só quando necessárias. */
  seats?: Readonly<Record<string, readonly [number, number]>>;
  now?: Date;
}

export function buildConfig({ recipe, index, model, seats, now = new Date() }: GeneratorInput): { config: Record<string, unknown>; variables: VariableDefinition[]; estimateMb: number } {
  const ids = collectionVariableIds(recipe, index);
  const variables = ids.map((id) => index.byId.get(id)!).filter(Boolean);
  const sources = [...new Set(variables.map(({ fonte }) => fonte))];
  const territorySet = new Set(recipe.territorio.municipios);
  const municipios: Record<string, [string, string, string]> = {};
  const regioes: Record<string, [string, string]> = {};
  const macros: Record<string, string> = {};
  for (const code of recipe.territorio.municipios) {
    const m = model.municipios.get(code);
    if (!m) continue;
    municipios[code] = [m.nome, m.regiao, m.cod7];
    const r = model.regioes.get(m.regiao);
    if (r) regioes[m.regiao] = [r.nome, r.macro];
    const macro = model.macros.get(m.macro);
    if (macro) macros[m.macro] = macro.nome;
  }
  let sedes: Record<string, [number, number]> | undefined;
  if (needsSeats(variables) && seats) {
    sedes = {};
    const wantsDistance = variables.some(({ id }) => id === 'sih_distancia_res_int_km');
    const searchUfs = new Set(recipe.territorio.ufs_busca);
    for (const [code, m] of model.municipios) {
      if (!territorySet.has(code) && !(wantsDistance && searchUfs.has(m.uf))) continue;
      const seat = seats[code];
      if (seat) sedes[code] = [seat[0], seat[1]];
    }
  }
  const estimateMb = Math.max(5, Math.round(estimateCollection(recipe, index).reduce((sum, e) => sum + e.mb, 0)));
  const international = sources.includes('internacional');
  const taxas = selectedRateColumns(recipe, index);
  const config: Record<string, unknown> = {
    site: 'Bioestatística LACIR · Coletor de variáveis',
    catalogo_versao: index.catalog.versao,
    gerado_em: now.toISOString(),
    receita: recipe,
    variaveis: variables.map(compactVariable),
    ...(taxas.length ? { taxas_epidemiologicas: taxas } : {}),
    fontes: Object.fromEntries(sources.map((id) => [id, compactSource(index.sourceById.get(id)!)])),
    geo: { municipios, regioes, macros },
    ...(sedes ? { sedes } : {}),
    estimativa_mb: estimateMb,
    // Internacional: lista vazia = todos os PAÍSES (sem agregados regionais do Banco Mundial); "WLD" = total mundial.
    paises: international ? (recipe.paises?.length ? recipe.paises : COUNTRIES.map((c) => c.iso3)) : [],
    ...(international ? {
      nomes_paises: Object.fromEntries(COUNTRIES.map(({ iso3, nome, aliases }) => {
        const whoName = WHO_COUNTRY_ALIASES[iso3];
        return [iso3, [...new Set([nome, ...aliases, ...(whoName ? [whoName] : [])])]];
      })),
      // Somas da aba do mundo por continente (opções de "Óbitos no mundo"): o continente de cada país.
      ...(worldOptions(recipe).linhas.includes('continente') ? { continentes: continentOfCountry() } : {}),
    } : {}),
  };
  return { config, variables, estimateMb };
}

const isPrimitive = (v: unknown): boolean =>
  v === null || typeof v === 'string' || typeof v === 'number' || typeof v === 'boolean';

const isCompactLeaf = (v: unknown): boolean =>
  isPrimitive(v) || (Array.isArray(v) && v.every(isPrimitive) && JSON.stringify(v).length <= 120);

function wrapJsonItems(items: string[], open: string, close: string, indent: number, maxLine: number): string {
  const pad = ' '.repeat(indent + 1);
  const lines: string[] = [];
  let current = pad;
  for (let i = 0; i < items.length; i++) {
    const piece = items[i]! + (i < items.length - 1 ? ',' : '');
    if (current.length > pad.length && current.length + 1 + piece.length > maxLine) {
      lines.push(current);
      current = pad + piece;
    } else {
      current += (current.length > pad.length ? ' ' : '') + piece;
    }
  }
  if (current.length > pad.length) lines.push(current);
  return `${open}\n${lines.join('\n')}\n${' '.repeat(indent)}${close}`;
}

/**
 * Serializa o CONFIG mantendo a receita e as variáveis legíveis, mas empacotando listas e tabelas densas
 * (municípios, regiões, sedes, países) em linhas curtas (~140 chars). Reduz um script nacional de ~38 mil
 * linhas para ~4–5 mil linhas sem usar codificação opaca e sem estourar limites de linha de terminal (MAX_CANON).
 */
export function formatConfigJson(value: unknown, indent = 0, maxLine = 140): string {
  if (isPrimitive(value)) return JSON.stringify(value);
  if (Array.isArray(value)) {
    if (value.length === 0) return '[]';
    if (value.every(isPrimitive)) {
      const inline = JSON.stringify(value);
      if (indent + inline.length <= maxLine) return inline;
      return wrapJsonItems(value.map((x) => JSON.stringify(x === undefined ? null : x)), '[', ']', indent, maxLine);
    }
    const pad = ' '.repeat(indent + 1);
    return `[\n${value.map((x) => `${pad}${formatConfigJson(x === undefined ? null : x, indent + 1, maxLine)}`).join(',\n')}\n${' '.repeat(indent)}]`;
  }
  const entries = Object.entries(value as Record<string, unknown>).filter(([, v]) => v !== undefined);
  if (entries.length === 0) return '{}';
  if (entries.length >= 6 && entries.every(([, v]) => isCompactLeaf(v))) {
    return wrapJsonItems(entries.map(([k, v]) => `${JSON.stringify(k)}:${JSON.stringify(v)}`), '{', '}', indent, maxLine);
  }
  const pad = ' '.repeat(indent + 1);
  return `{\n${entries.map(([k, v]) => `${pad}${JSON.stringify(k)}: ${formatConfigJson(v, indent + 1, maxLine)}`).join(',\n')}\n${' '.repeat(indent)}}`;
}

/** Monta o script final. Determinístico para a mesma entrada (inclusive `now`). */
export function generateScript(input: GeneratorInput): GeneratedScript {
  const { config, variables, estimateMb } = buildConfig(input);
  const connectors = new Set(variables.map(({ coleta }) => coleta.conector));
  const blocks = new Set<string>(ALWAYS);
  for (const connector of connectors) for (const block of CONNECTOR_BLOCKS[connector] ?? []) blocks.add(block);
  const needsDbc = blocks.has('bloco:dbc');
  const needsArrow = connectors.has('pm25');
  const requiresPython = needsArrow ? '>=3.11,<3.13' : '>=3.10,<3.13';
  const dependencies = [
    ...(needsDbc ? [`${PINNED.datasusDbc}; ${DBC_MARKER}`] : []),
    PINNED.openpyxl,
    ...(needsArrow ? [PINNED.pyarrow] : []),
  ];
  const json = formatConfigJson(config);
  if (json.includes('"""')) throw new Error('CONFIG contém aspas triplas; não é seguro embuti-lo no script.');
  let script = stripBlocks(template, blocks);
  script = script.replace(/^# requires-python = .*$/m, `# requires-python = "${requiresPython}"`);
  script = script.replace(/^#\s+"openpyxl==3\.1\.5",\s+# @@DEPENDENCIAS@@$/m, dependencies.map((dep) => `#   "${dep}",`).join('\n'));
  script = script.replace('{"_modelo": "@@CONFIG@@"}', () => json);
  if (script.includes('@@')) throw new Error('Modelo do coletor com marcador não substituído.');
  return { script, config, dependencies, requiresPython, blocks: [...blocks].sort(), bytes: new TextEncoder().encode(script).length, estimateMb };
}

let seatsPromise: Promise<Record<string, [number, number]>> | undefined;
/** Sedes municipais (IBGE 2010) carregadas sob demanda. */
export function loadSeats(): Promise<Record<string, [number, number]>> {
  seatsPromise ??= import('./data/sedesMunicipais.json')
    .then((module) => (module.default as unknown as { sedes: Record<string, [number, number]> }).sedes)
    .catch((error) => { seatsPromise = undefined; throw error; });
  return seatsPromise;
}
