/**
 * Territórios subnacionais usados pelos mapas e pela vizinhança espacial:
 * municípios (código IBGE de 6 ou 7 dígitos) e Regiões de Saúde (CIR, 5 dígitos).
 *
 * Os arquivos de geometria, crosswalk e vizinhança são embutidos no aplicativo e
 * carregados sob demanda (import dinâmico), sem chamadas de rede em tempo de execução.
 * Fonte: Ministério da Saúde (Regiões e Macrorregiões de Saúde 2024) sobre a malha
 * municipal do IBGE, distribuídas pelo pacote geobr (IPEA).
 */
import type { SpatialAdjacency } from '@/features/advanced-analysis/spatial';

export type TerritoryLevel = 'municipio' | 'regiao-saude';
export type TerritoryDisplayLevel = TerritoryLevel | 'macro-saude' | 'uf';

const VALID_UF_PREFIX = new Set([
  '11', '12', '13', '14', '15', '16', '17',
  '21', '22', '23', '24', '25', '26', '27', '28', '29',
  '31', '32', '33', '35', '41', '42', '43', '50', '51', '52', '53',
]);

export const UF_SIGLA_BY_PREFIX: Record<string, string> = {
  '11': 'RO', '12': 'AC', '13': 'AM', '14': 'RR', '15': 'PA', '16': 'AP', '17': 'TO',
  '21': 'MA', '22': 'PI', '23': 'CE', '24': 'RN', '25': 'PB', '26': 'PE', '27': 'AL', '28': 'SE', '29': 'BA',
  '31': 'MG', '32': 'ES', '33': 'RJ', '35': 'SP', '41': 'PR', '42': 'SC', '43': 'RS',
  '50': 'MS', '51': 'MT', '52': 'GO', '53': 'DF',
};

const MUNICIPIO_NAME = /codmun|cod_mun|code_muni|munic|ibge|mun_res|mun_int|mun_mov|municipio|codigo_municipio/;
const REGIAO_SAUDE_NAME = /regiao_saude|regiao de saude|regiaosaude|reg_saude|cod_cir|health_region|regiao_de_saude/;
const NOT_TERRITORY_NAME = /cnes|aih|cbo|cid|sigtap|procedimento/;

function normalizeName(name: string) {
  return name.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim();
}

/** Código municipal IBGE normalizado para 6 dígitos, ou null. Aceita 6 ou 7 dígitos (com dígito verificador). */
export function normalizeMunicipioCode(raw: string | number | null | undefined): string | null {
  if (raw === null || raw === undefined) return null;
  const text = String(raw).trim().replace(/\.0+$/, '');
  if (!/^\d{6,7}$/.test(text)) return null;
  if (!VALID_UF_PREFIX.has(text.slice(0, 2))) return null;
  return text.slice(0, 6);
}

/** Código de Região de Saúde (CIR) com 5 dígitos e prefixo de UF válido, ou null. */
export function normalizeHealthRegionCode(raw: string | number | null | undefined): string | null {
  if (raw === null || raw === undefined) return null;
  const text = String(raw).trim().replace(/\.0+$/, '');
  if (!/^\d{5}$/.test(text)) return null;
  return VALID_UF_PREFIX.has(text.slice(0, 2)) ? text : null;
}

export interface TerritoryColumn { index: number; level: TerritoryLevel; name: string }

/**
 * Encontra a coluna territorial da base. Exige um nome reconhecível (para não confundir
 * CNES de 7 dígitos com município) e que ao menos 95% dos valores preenchidos sejam códigos válidos.
 * Entre colunas municipais, prefere a de residência.
 */
export function detectTerritoryColumn(columns: ReadonlyArray<{ name: string }>, rows: ReadonlyArray<ReadonlyArray<string>>, sampleSize = 2000): TerritoryColumn | undefined {
  const sample = rows.length > sampleSize
    ? Array.from({ length: sampleSize }, (_, i) => rows[Math.floor(i * (rows.length - 1) / (sampleSize - 1))]!)
    : rows;
  const candidates: Array<TerritoryColumn & { score: number }> = [];
  columns.forEach(({ name }, index) => {
    const normalized = normalizeName(name);
    if (NOT_TERRITORY_NAME.test(normalized)) return;
    const level: TerritoryLevel | undefined = REGIAO_SAUDE_NAME.test(normalized) ? 'regiao-saude'
      : MUNICIPIO_NAME.test(normalized) ? 'municipio' : undefined;
    if (!level) return;
    const normalize = level === 'municipio' ? normalizeMunicipioCode : normalizeHealthRegionCode;
    let filled = 0;
    let valid = 0;
    const distinct = new Set<string>();
    for (const row of sample) {
      const raw = row[index];
      if (raw === undefined || !String(raw).trim()) continue;
      filled += 1;
      const code = normalize(raw);
      if (code) { valid += 1; distinct.add(code); }
    }
    if (!filled || valid / filled < 0.95 || distinct.size < 3) return;
    const score = (level === 'municipio' && /res/.test(normalized) ? 2 : 0) + (/(_int|_mov|intern)/.test(normalized) ? -2 : 0);
    candidates.push({ index, level, name, score });
  });
  candidates.sort((a, b) => b.score - a.score || a.index - b.index);
  const best = candidates[0];
  return best ? { index: best.index, level: best.level, name: best.name } : undefined;
}

/** Reconhece um rótulo de grupo que já é território (ex.: Moran ou concentração por Região de Saúde). */
export function detectTerritoryFromValues(groupName: string | undefined, values: readonly string[]): TerritoryLevel | undefined {
  if (!groupName || !values.length) return undefined;
  const normalized = normalizeName(groupName);
  if (NOT_TERRITORY_NAME.test(normalized)) return undefined;
  if (REGIAO_SAUDE_NAME.test(normalized) && values.every((value) => normalizeHealthRegionCode(value))) return 'regiao-saude';
  if (MUNICIPIO_NAME.test(normalized) && values.every((value) => normalizeMunicipioCode(value))) return 'municipio';
  return undefined;
}

export interface HealthRegionCatalog {
  version: string;
  /** código da Região de Saúde → [nome, código da Macrorregião] */
  regions: Record<string, [string, string]>;
  /** código da Macrorregião → nome */
  macros: Record<string, string>;
  /** código municipal de 6 dígitos → código da Região de Saúde */
  municipios: Record<string, string>;
}

let catalogPromise: Promise<HealthRegionCatalog> | undefined;
export function loadHealthRegionCatalog(): Promise<HealthRegionCatalog> {
  catalogPromise ??= import('./healthRegions2024.json').then((mod) => mod.default as unknown as HealthRegionCatalog);
  return catalogPromise;
}

export type OfficialAdjacencyKind = 'municipios' | 'regioes-saude' | 'ufs';

export const OFFICIAL_ADJACENCY_LABELS: Record<OfficialAdjacencyKind, string> = {
  municipios: 'Municípios · IBGE 2022/2024',
  'regioes-saude': 'Regiões de Saúde · 2024',
  ufs: 'Unidades da Federação',
};

/**
 * Vizinhança oficial embutida (contiguidade queen). Para municípios, `codeLength` converte
 * os códigos para 6 dígitos quando a base usa o código IBGE sem dígito verificador.
 */
export async function loadOfficialAdjacency(kind: OfficialAdjacencyKind, codeLength: 6 | 7 = 7): Promise<SpatialAdjacency> {
  const mod = kind === 'municipios' ? await import('./adjacencyMunicipios2024.json')
    : kind === 'regioes-saude' ? await import('./adjacencyRegioesSaude2024.json')
      : await import('./adjacencyUfs.json');
  const graph = mod.default as unknown as SpatialAdjacency;
  if (kind !== 'municipios' || codeLength === 7) return graph;
  const neighbors: Record<string, string[]> = {};
  for (const [id, list] of Object.entries(graph.neighbors)) neighbors[id.slice(0, 6)] = list.map((code) => code.slice(0, 6));
  return { version: graph.version, grain: 'Município (IBGE, 6 dígitos)', neighbors };
}

/** Escolhe 6 ou 7 dígitos pelo formato predominante na amostra. */
export function municipioCodeLength(values: readonly string[]): 6 | 7 {
  let seven = 0;
  let six = 0;
  for (const value of values) {
    const text = String(value).trim();
    if (/^\d{7}$/.test(text)) seven += 1;
    else if (/^\d{6}$/.test(text)) six += 1;
  }
  return seven > six ? 7 : 6;
}

export interface TerritoryPoint { code: string; sum: number; weight: number; n?: number }

/** Como reagregar: razão (eventos/denominador × escala; média; %) ou soma simples. */
export interface TerritoryAggregate { mode: 'ratio' | 'sum'; scale: number }

/**
 * Reagrega pontos territoriais para um nível superior somando numeradores e pesos
 * (eventos e denominadores, ou soma e contagem). Evita a média de taxas.
 */
export function aggregateTerritoryPoints(
  points: readonly TerritoryPoint[],
  from: TerritoryLevel,
  to: TerritoryDisplayLevel,
  catalog: HealthRegionCatalog,
  aggregate: TerritoryAggregate,
): Map<string, { value: number | null; n: number; members: number }> {
  const keyOf = (code: string): string | undefined => {
    if (to === from) return code;
    const region = from === 'municipio' ? catalog.municipios[code] : code;
    if (!region) return undefined;
    if (to === 'regiao-saude') return region;
    if (to === 'macro-saude') return catalog.regions[region]?.[1];
    return UF_SIGLA_BY_PREFIX[code.slice(0, 2)];
  };
  const buckets = new Map<string, { sum: number; weight: number; n: number; members: number }>();
  for (const point of points) {
    const key = keyOf(point.code);
    if (!key) continue;
    const bucket = buckets.get(key) ?? { sum: 0, weight: 0, n: 0, members: 0 };
    bucket.sum += point.sum;
    bucket.weight += point.weight;
    bucket.n += point.n ?? 0;
    bucket.members += 1;
    buckets.set(key, bucket);
  }
  return new Map([...buckets].map(([key, bucket]) => [key, {
    value: aggregate.mode === 'sum' ? bucket.sum : bucket.weight > 0 ? bucket.sum / bucket.weight * aggregate.scale : null,
    n: bucket.n, members: bucket.members,
  }]));
}

/** Para um código municipal (6 dígitos), devolve a chave do nível exibido. */
export function territoryKeyForMunicipio(code6: string, level: TerritoryDisplayLevel, catalog: HealthRegionCatalog): string | undefined {
  if (level === 'municipio') return code6;
  const region = catalog.municipios[code6];
  if (level === 'regiao-saude') return region;
  if (level === 'macro-saude') return region ? catalog.regions[region]?.[1] : undefined;
  return UF_SIGLA_BY_PREFIX[code6.slice(0, 2)];
}

export function territoryLevelLabel(level: TerritoryDisplayLevel): string {
  return level === 'municipio' ? 'Município' : level === 'regiao-saude' ? 'Região de Saúde'
    : level === 'macro-saude' ? 'Macrorregião de Saúde' : 'UF';
}
