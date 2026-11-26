/**
 * Seleção hierárquica de território do coletor. Toda escolha (Brasil, macrorregião, UF, Macrorregião de Saúde,
 * Região de Saúde ou município) vira um conjunto único de municípios (códigos IBGE de 6 dígitos), pela união
 * deduplicada das seleções. Fonte: crosswalk oficial 2024 já embutido no site (src/geo/territory).
 */
import type { HealthRegionCatalog } from '@/geo/territory/territory';
import { UF_SIGLA_BY_PREFIX } from '@/geo/territory/territory';
import type { TerritoryKind, TerritoryPick } from './types';

export const MACRORREGIOES: ReadonlyArray<{ codigo: string; rotulo: string; ufs: readonly string[] }> = [
  { codigo: 'N', rotulo: 'Norte', ufs: ['RO', 'AC', 'AM', 'RR', 'PA', 'AP', 'TO'] },
  { codigo: 'NE', rotulo: 'Nordeste', ufs: ['MA', 'PI', 'CE', 'RN', 'PB', 'PE', 'AL', 'SE', 'BA'] },
  { codigo: 'SE', rotulo: 'Sudeste', ufs: ['MG', 'ES', 'RJ', 'SP'] },
  { codigo: 'S', rotulo: 'Sul', ufs: ['PR', 'SC', 'RS'] },
  { codigo: 'CO', rotulo: 'Centro-Oeste', ufs: ['MS', 'MT', 'GO', 'DF'] },
];

export const UF_NOMES: Readonly<Record<string, string>> = {
  RO: 'Rondônia', AC: 'Acre', AM: 'Amazonas', RR: 'Roraima', PA: 'Pará', AP: 'Amapá', TO: 'Tocantins', MA: 'Maranhão', PI: 'Piauí',
  CE: 'Ceará', RN: 'Rio Grande do Norte', PB: 'Paraíba', PE: 'Pernambuco', AL: 'Alagoas', SE: 'Sergipe', BA: 'Bahia', MG: 'Minas Gerais',
  ES: 'Espírito Santo', RJ: 'Rio de Janeiro', SP: 'São Paulo', PR: 'Paraná', SC: 'Santa Catarina', RS: 'Rio Grande do Sul',
  MS: 'Mato Grosso do Sul', MT: 'Mato Grosso', GO: 'Goiás', DF: 'Distrito Federal',
};

const PREFIX_BY_UF: Record<string, string> = Object.fromEntries(Object.entries(UF_SIGLA_BY_PREFIX).map(([prefix, uf]) => [uf, prefix]));

export const macrorregiaoDaUf = (uf: string) => MACRORREGIOES.find(({ ufs }) => ufs.includes(uf))?.rotulo ?? '';

/**
 * O crosswalk embutido traz nomes com UTF-8 lido como Latin-1 e depois capitalizado ("Cafã©", "Mã©Dio").
 * Repara sem tocar no arquivo: "ã©" → "é" e desfaz a maiúscula indevida que vem logo depois.
 */
export function repairMojibake(text: string): string {
  if (!/[ãÃ][\u0080-¿]/.test(text)) return text;
  return text
    .replace(/[ãÃ]([\u0080-¿])/g, (_, ch: string) => String.fromCharCode(0xC0 + ch.charCodeAt(0) - 0x80))
    .replace(/([à-ÿ])([A-Z])/g, (_, a: string, b: string) => a + b.toLowerCase());
}

export interface TerritoryModel {
  municipios: ReadonlyMap<string, { nome: string; uf: string; regiao: string; macro: string; cod7: string }>;
  regioes: ReadonlyMap<string, { nome: string; macro: string; uf: string }>;
  macros: ReadonlyMap<string, { nome: string; uf: string }>;
  ufs: readonly string[];
  vizinhasUf: Readonly<Record<string, readonly string[]>>;
}

export function buildTerritoryModel(catalog: HealthRegionCatalog, nomes: Record<string, string>, vizinhas: Record<string, string[]>): TerritoryModel {
  const nomePorCodigo6 = new Map(Object.entries(nomes).map(([code, nome]) => [code.slice(0, 6), { nome, cod7: code }]));
  const municipios = new Map<string, { nome: string; uf: string; regiao: string; macro: string; cod7: string }>();
  for (const [code, regiao] of Object.entries(catalog.municipios)) {
    const uf = UF_SIGLA_BY_PREFIX[code.slice(0, 2)] ?? '';
    const nome = nomePorCodigo6.get(code);
    municipios.set(code, { nome: nome?.nome ?? code, cod7: nome?.cod7 ?? code, uf, regiao, macro: catalog.regions[regiao]?.[1] ?? '' });
  }
  const regioes = new Map(Object.entries(catalog.regions).map(([code, [nome, macro]]) => [code, { nome: repairMojibake(nome), macro, uf: UF_SIGLA_BY_PREFIX[code.slice(0, 2)] ?? '' }]));
  const macros = new Map(Object.entries(catalog.macros).map(([code, nome]) => [code, { nome: repairMojibake(nome), uf: UF_SIGLA_BY_PREFIX[code.slice(0, 2)] ?? '' }]));
  const ufs = MACRORREGIOES.flatMap(({ ufs: list }) => list);
  return { municipios, regioes, macros, ufs, vizinhasUf: vizinhas };
}

/** Municípios de uma escolha isolada. */
export function municipiosDaEscolha(pick: Pick<TerritoryPick, 'tipo' | 'codigo'>, model: TerritoryModel): string[] {
  const all = [...model.municipios.entries()];
  switch (pick.tipo) {
    case 'brasil': return all.map(([code]) => code);
    case 'macrorregiao': {
      const ufs = new Set(MACRORREGIOES.find(({ codigo }) => codigo === pick.codigo)?.ufs ?? []);
      return all.filter(([, m]) => ufs.has(m.uf)).map(([code]) => code);
    }
    case 'uf': return all.filter(([, m]) => m.uf === pick.codigo).map(([code]) => code);
    case 'macro-saude': return all.filter(([, m]) => m.macro === pick.codigo).map(([code]) => code);
    case 'regiao-saude': return all.filter(([, m]) => m.regiao === pick.codigo).map(([code]) => code);
    case 'municipio': return model.municipios.has(pick.codigo) ? [pick.codigo] : [];
    default: return [];
  }
}

export interface ResolvedTerritory {
  municipios: string[];
  ufs: string[];
  regioes: string[];
  macros: string[];
  macrorregioes: string[];
  rotulo: string;
}

/** União deduplicada das escolhas (menos as exclusões), com as unidades de nível superior tocadas e um rótulo legível. */
export function resolveTerritory(picks: readonly TerritoryPick[], model: TerritoryModel): ResolvedTerritory {
  const set = new Set<string>();
  for (const pick of picks) if (!pick.excluir) for (const code of municipiosDaEscolha(pick, model)) set.add(code);
  for (const pick of picks) if (pick.excluir) for (const code of municipiosDaEscolha(pick, model)) set.delete(code);
  const municipios = [...set].sort();
  const ufs = new Set<string>(); const regioes = new Set<string>(); const macros = new Set<string>();
  for (const code of municipios) {
    const m = model.municipios.get(code)!;
    ufs.add(m.uf); regioes.add(m.regiao); macros.add(m.macro);
  }
  const ufList = model.ufs.filter((uf) => ufs.has(uf));
  const macrorregioes = MACRORREGIOES.filter(({ ufs: list }) => list.some((uf) => ufs.has(uf))).map(({ rotulo }) => rotulo);
  const included = picks.filter(({ excluir }) => !excluir);
  const excluded = picks.filter(({ excluir }) => excluir);
  const base = included.length === 0 ? '' : included.some(({ tipo }) => tipo === 'brasil') ? 'Brasil'
    : included.length <= 3 ? included.map(({ rotulo: label }) => label).join(' + ')
      : `${included.slice(0, 2).map(({ rotulo: label }) => label).join(' + ')} + ${included.length - 2} seleções`;
  const rotulo = base && excluded.length ? `${base}, exceto ${excluded.length <= 2 ? excluded.map(({ rotulo: label }) => label).join(' e ') : `${excluded.length} municípios`}` : base;
  return { municipios, ufs: ufList, regioes: [...regioes].sort(), macros: [...macros].sort(), macrorregioes, rotulo };
}

/**
 * UFs de busca = território + vizinhas (ou todas). O script decide por fonte: o SIH (arquivo por UF do hospital) usa
 * esta lista na residência; SIM e SINASC (arquivos por UF de residência) usam-na na ocorrência.
 */
export function ufsDeBusca(ufs: readonly string[], model: TerritoryModel, completa: boolean): string[] {
  if (completa) return [...model.ufs];
  const out = new Set(ufs);
  for (const uf of ufs) for (const vizinha of model.vizinhasUf[uf] ?? []) out.add(vizinha);
  return model.ufs.filter((uf) => out.has(uf));
}

export const UF_CODIGO_IBGE = PREFIX_BY_UF;

/**
 * Rótulo de uma escolha a partir do modelo. Região e Macro de Saúde levam o tipo no nome: 117 das 450 Regiões de
 * Saúde têm o nome de um município (a Região de Saúde Serrinha, BA, tem 19), e "Serrinha (BA)" nos dois casos
 * fazia a região inteira passar pelo município.
 */
export function rotuloEscolha(tipo: TerritoryKind, codigo: string, model: TerritoryModel): string {
  switch (tipo) {
    case 'brasil': return 'Brasil';
    case 'macrorregiao': return MACRORREGIOES.find((m) => m.codigo === codigo)?.rotulo ?? codigo;
    case 'uf': return UF_NOMES[codigo] ?? codigo;
    case 'macro-saude': { const m = model.macros.get(codigo); return m ? `Macro de Saúde ${m.nome} (${m.uf})` : codigo; }
    case 'regiao-saude': { const r = model.regioes.get(codigo); return r ? `Região de Saúde ${r.nome} (${r.uf})` : codigo; }
    case 'municipio': { const m = model.municipios.get(codigo); return m ? `${m.nome} (${m.uf})` : codigo; }
    default: return codigo;
  }
}

let modelPromise: Promise<TerritoryModel> | undefined;
/** Carrega crosswalk, nomes e vizinhanças sob demanda. */
export function loadTerritoryModel(): Promise<TerritoryModel> {
  modelPromise ??= Promise.all([
    import('@/geo/territory/healthRegions2024.json'),
    import('@/geo/municipioNomeById.json'),
    import('@/geo/territory/adjacencyUfs.json'),
  ]).then(([regions, names, adjacency]) => buildTerritoryModel(
    regions.default as unknown as HealthRegionCatalog,
    names.default as unknown as Record<string, string>,
    (adjacency.default as unknown as { neighbors: Record<string, string[]> }).neighbors,
  ));
  return modelPromise;
}

/** Clique num município (mapa): inclui ou exclui, preservando as escolhas maiores (UF, Região de Saúde…). */
export function toggleMunicipioPick(picks: readonly TerritoryPick[], code: string, selected: boolean, model: TerritoryModel): TerritoryPick[] {
  const own = picks.find((p) => p.tipo === 'municipio' && p.codigo === code);
  const label = rotuloEscolha('municipio', code, model);
  if (selected) {
    if (own && !own.excluir) {
      const rest = picks.filter((p) => p !== own);
      return resolveTerritory(rest, model).municipios.includes(code) ? [...rest, { tipo: 'municipio', codigo: code, rotulo: label, excluir: true }] : rest;
    }
    return [...picks.filter((p) => p !== own), { tipo: 'municipio', codigo: code, rotulo: label, excluir: true }];
  }
  if (own?.excluir) return picks.filter((p) => p !== own);
  return [...picks.filter((p) => p.tipo !== 'brasil' || !p.excluir), { tipo: 'municipio', codigo: code, rotulo: label }];
}

/** Clique em "incluir/remover estado": tira exclusões da UF ao incluir; ao remover, tira tudo que é só da UF. */
export function toggleUfPick(picks: readonly TerritoryPick[], uf: string, model: TerritoryModel): TerritoryPick[] {
  const resolved = resolveTerritory(picks, model);
  const all = municipiosDaEscolha({ tipo: 'uf', codigo: uf }, model);
  const full = all.every((code) => resolved.municipios.includes(code));
  const inUf = (p: TerritoryPick) => p.tipo !== 'brasil' && p.tipo !== 'macrorregiao' && UF_SIGLA_BY_PREFIX[p.codigo.slice(0, 2)] === uf;
  if (full) {
    const rest = picks.filter((p) => !inUf(p));
    const still = resolveTerritory(rest, model).municipios.filter((code) => all.includes(code));
    // A UF ainda vem de uma escolha maior (Brasil/macrorregião): exclui a UF inteira.
    return still.length ? [...rest, { tipo: 'uf', codigo: uf, rotulo: rotuloEscolha('uf', uf, model), excluir: true }] : rest;
  }
  return [...picks.filter((p) => !inUf(p)), { tipo: 'uf', codigo: uf, rotulo: rotuloEscolha('uf', uf, model) }];
}
