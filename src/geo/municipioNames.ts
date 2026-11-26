import { UF_LIST } from '@/routes/mapas/ufCodes';
import { normalizeHeaderToken } from '@/shared/data-input/parseTabular';
import municipioNomeById from './municipioNomeById.json';
import type { TerritoryRef } from './types';

const NOME_BY_ID = municipioNomeById as Record<string, string>;
const UF_SIGLA_BY_IBGE = new Map(UF_LIST.map((uf) => [uf.ibgeCode, uf.sigla]));

export interface ResolvedMunicipioCode {
  id7: string;
  id6: string;
  nome: string;
  ufIbge: string;
  ufSigla: string;
}

let cachedByPrefix: Map<string, ResolvedMunicipioCode> | null = null;

function municipioLookup(): Map<string, ResolvedMunicipioCode> {
  if (cachedByPrefix) return cachedByPrefix;
  const map = new Map<string, ResolvedMunicipioCode>();
  for (const [id7, nome] of Object.entries(NOME_BY_ID)) {
    const id6 = id7.slice(0, 6);
    const ufIbge = id7.slice(0, 2);
    const ufSigla = UF_SIGLA_BY_IBGE.get(ufIbge) ?? '';
    const entry: ResolvedMunicipioCode = { id7, id6, nome, ufIbge, ufSigla };
    map.set(id7, entry);
    if (!map.has(id6)) map.set(id6, entry);
  }
  cachedByPrefix = map;
  return map;
}

/** Resolve 6-digit (`codmun6`) or 7-digit (`codmun7`) IBGE municipality code. */
export function resolveMunicipioCode(raw: string): ResolvedMunicipioCode | undefined {
  const digits = raw.trim();
  if (!/^\d{6,7}$/.test(digits)) return undefined;
  return municipioLookup().get(digits);
}

export interface DetectedMunicipalityColumn {
  columnName: string;
  matched: number;
  unknown: number;
  municipalities: ResolvedMunicipioCode[];
}

const MUNI_HEADER_RE = /^(?:(?:cd|cod|codigo|code|id)[ _-]*)?(?:mun\w*|muni\w*|ibge\w*)$|^municipio(?:[ _-].+)?$/;

/**
 * Inspects table rows for columns carrying 6- or 7-digit IBGE municipality codes
 * without mutating `DatasetColumn.geography` (which stays UF-only for engine compatibility).
 */
export function detectDatasetMunicipalities(
  columns: readonly { name: string }[],
  rows: readonly (readonly string[])[],
): DetectedMunicipalityColumn[] {
  if (!columns.length || !rows.length) return [];
  const results: DetectedMunicipalityColumn[] = [];
  for (let colIdx = 0; colIdx < columns.length; colIdx += 1) {
    const name = columns[colIdx]!.name;
    const token = normalizeHeaderToken(name);
    const headerHint = MUNI_HEADER_RE.test(token);
    let matched = 0;
    let unknown = 0;
    const unique = new Map<string, ResolvedMunicipioCode>();
    for (const row of rows) {
      const raw = String(row[colIdx] ?? '').trim();
      if (!raw || /^(?:NA|N\/A|NULL|N\/D|NAN)$/i.test(raw)) continue;
      const found = resolveMunicipioCode(raw);
      if (found) {
        matched += 1;
        unique.set(found.id7, found);
      } else {
        unknown += 1;
      }
    }
    const observed = matched + unknown;
    if (!observed || matched === 0) continue;
    if (!headerHint && (matched < observed * 0.8 || unique.size < 2)) continue;
    if (headerHint || matched / observed >= 0.8) {
      results.push({
        columnName: name,
        matched,
        unknown,
        municipalities: [...unique.values()].sort((a, b) => a.nome.localeCompare(b.nome, 'pt-BR')),
      });
    }
  }
  return results;
}

/** Resolve município display name from IBGE 7-digit code. */
export function municipioNome(ibgeCode: string): string {
  return NOME_BY_ID[ibgeCode] ?? ibgeCode;
}

/** Build a TerritoryRef for a município with a human-readable name. */
export function municipioTerritory(
  ibgeCode: string,
  sigla?: string,
): TerritoryRef {
  return {
    level: 'municipio',
    ibgeCode,
    sigla,
    name: municipioNome(ibgeCode),
  };
}

/**
 * Suggest a short group label from selected territories.
 * Prefer UF siglas / município names — never raw IBGE code lists.
 */
export function suggestGroupName(territories: readonly TerritoryRef[]): string {
  if (territories.length === 0) return 'Novo grupo';

  const ufs = territories
    .filter((t) => t.level === 'uf' && t.sigla)
    .map((t) => t.sigla!);
  const munis = territories.filter((t) => t.level === 'municipio');

  if (munis.length === 0) {
    if (ufs.length === 1) return ufs[0]!;
    if (ufs.length <= 3) return ufs.join(' · ');
    return `${ufs.slice(0, 2).join(' · ')} +${ufs.length - 2}`;
  }

  const ufHint =
    ufs[0] ??
    munis.find((t) => t.sigla)?.sigla ??
    (munis[0]?.ibgeCode ? undefined : undefined);

  const names = munis
    .map((t) => (t.name && !/^\d{7}$/.test(t.name) ? t.name : municipioNome(t.ibgeCode)))
    .filter(Boolean);

  if (names.length === 1) {
    const base = names[0]!;
    return ufHint && !ufs.length ? `${base} (${ufHint})` : base.slice(0, 40);
  }

  const prefix = ufHint ?? ufs[0];
  if (prefix) return `${prefix} · ${munis.length} mun.`;
  if (names.length <= 2) return names.join(' · ').slice(0, 40);
  return `${munis.length} municípios`;
}
