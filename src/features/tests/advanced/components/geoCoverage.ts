import type { DatasetColumn, DatasetProfile } from '@/features/advanced-analysis/dataset';
import { profileUfColumn, resolveBrazilianUf } from '@/geo/brazilianUf';
import { detectDatasetMunicipalities, resolveMunicipioCode } from '@/geo/municipioNames';
import { REGION_PRESETS, type RegionPresetId } from '@/geo/territoryCatalog';
import { normalizeHeaderToken } from '@/shared/data-input/parseTabular';

const REGION_ID_BY_UF = new Map<string, RegionPresetId>(
  (Object.values(REGION_PRESETS) as ReadonlyArray<(typeof REGION_PRESETS)[RegionPresetId]>).flatMap((region) =>
    region.siglas.map((sigla) => [sigla, region.id] as const),
  ),
);

export interface ParsedTimeToken {
  sortKey: number;
  label: string;
}

export interface CollectedVariableCoverage {
  name: string;
  count: number;
  periodRange?: string;
  sampleValue?: string;
}

export interface TerritoryVariableSummary {
  rowCount: number;
  overallPeriod?: string;
  variables: CollectedVariableCoverage[];
}

export interface DatasetGeoCoverage {
  timeColumnName?: string;
  byUf: Map<string, TerritoryVariableSummary>;
  byMuni: Map<string, TerritoryVariableSummary>;
  byRegion: Map<RegionPresetId, TerritoryVariableSummary>;
}

const MISSING_RE = /^(?:na|n\/a|nan|null|none|-|--|\.\.\.)$/i;
const TIME_HEADER_RE = /^(?:ano|year|compet|competencia|data|date|mes|month|periodo|period|trimestre|semestre|quarter)\b|(?:\b(?:ano|year|compet|data|mes|periodo)\b)/;

function isMissingCell(raw: string | undefined): boolean {
  if (!raw) return true;
  const trimmed = raw.trim();
  return !trimmed || MISSING_RE.test(trimmed);
}

/** Parses common Brazilian/ISO temporal tokens into a sortable integer key + readable label. */
export function parseTimeToken(raw: string | undefined): ParsedTimeToken | null {
  if (!raw) return null;
  const text = raw.trim();
  if (!text) return null;

  // 4-digit year: 1900..2100
  if (/^(?:19|20|21)\d{2}$/.test(text)) {
    const year = Number(text);
    if (year >= 1900 && year <= 2100) {
      return { sortKey: year * 10000, label: text };
    }
  }

  // ISO year-month: YYYY-MM or YYYY/MM
  const ym = text.match(/^((?:19|20|21)\d{2})[-/](0?[1-9]|1[0-2])$/);
  if (ym) {
    const year = Number(ym[1]);
    const month = Number(ym[2]);
    return {
      sortKey: year * 10000 + month * 100,
      label: `${year}-${String(month).padStart(2, '0')}`,
    };
  }

  // BR month/year: MM/YYYY or MM-YYYY
  const my = text.match(/^(0?[1-9]|1[0-2])[-/]((?:19|20|21)\d{2})$/);
  if (my) {
    const month = Number(my[1]);
    const year = Number(my[2]);
    return {
      sortKey: year * 10000 + month * 100,
      label: `${year}-${String(month).padStart(2, '0')}`,
    };
  }

  // ISO date: YYYY-MM-DD (optionally with time)
  const ymd = text.match(/^((?:19|20|21)\d{2})[-/](0?[1-9]|1[0-2])[-/](0?[1-9]|[12]\d|3[01])(?:[T\s].*)?$/);
  if (ymd) {
    const year = Number(ymd[1]);
    const month = Number(ymd[2]);
    const day = Number(ymd[3]);
    return {
      sortKey: year * 10000 + month * 100 + day,
      label: `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`,
    };
  }

  // BR date: DD/MM/YYYY
  const dmy = text.match(/^(0?[1-9]|[12]\d|3[01])[-/](0?[1-9]|1[0-2])[-/]((?:19|20|21)\d{2})$/);
  if (dmy) {
    const day = Number(dmy[1]);
    const month = Number(dmy[2]);
    const year = Number(dmy[3]);
    return {
      sortKey: year * 10000 + month * 100 + day,
      label: `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`,
    };
  }

  // Compact YYYYMM (DATASUS competência, e.g., 202307)
  const compactYm = text.match(/^((?:19|20|21)\d{2})(0[1-9]|1[0-2])$/);
  if (compactYm) {
    const year = Number(compactYm[1]);
    const month = Number(compactYm[2]);
    return {
      sortKey: year * 10000 + month * 100,
      label: `${year}-${String(month).padStart(2, '0')}`,
    };
  }

  // Quarter or semester: 2023-Q1, 2023T2, 2023-S1
  const qtr = text.match(/^((?:19|20|21)\d{2})[-/\s]?([QqTtSs])([1-4])$/);
  if (qtr) {
    const year = Number(qtr[1]);
    const unit = qtr[2]!.toUpperCase();
    const num = Number(qtr[3]);
    const monthApprox = unit === 'S' ? num * 6 : num * 3;
    return {
      sortKey: year * 10000 + monthApprox * 100,
      label: `${year}-${unit}${num}`,
    };
  }

  return null;
}

function detectTimeColumnIndex(
  columns: readonly DatasetColumn[],
  rows: readonly (readonly string[])[],
  excludedIndices: ReadonlySet<number>,
): number {
  let bestIdx = -1;
  let bestScore = 0;
  const sampleLimit = Math.min(rows.length, 120);

  for (let colIdx = 0; colIdx < columns.length; colIdx += 1) {
    if (excludedIndices.has(colIdx)) continue;
    const col = columns[colIdx]!;
    const token = normalizeHeaderToken(col.name);
    const headerMatches = TIME_HEADER_RE.test(token);

    let nonEmpty = 0;
    let parsedCount = 0;
    for (let r = 0; r < sampleLimit; r += 1) {
      const cell = rows[r]?.[colIdx];
      if (isMissingCell(cell)) continue;
      nonEmpty += 1;
      if (parseTimeToken(cell)) parsedCount += 1;
    }

    if (nonEmpty === 0) continue;
    const ratio = parsedCount / nonEmpty;
    if (ratio < 0.7) continue;

    let score = ratio * 10;
    if (col.kind === 'date') score += 5;
    if (headerMatches) score += 4;
    if (score > bestScore) {
      bestScore = score;
      bestIdx = colIdx;
    }
  }

  return bestIdx;
}

interface MutableVarAcc {
  count: number;
  minTime?: ParsedTimeToken;
  maxTime?: ParsedTimeToken;
  firstValue?: string;
}

interface MutableTerritoryAcc {
  rowCount: number;
  minTime?: ParsedTimeToken;
  maxTime?: ParsedTimeToken;
  vars: Map<number, MutableVarAcc>;
}

function formatRange(minTime?: ParsedTimeToken, maxTime?: ParsedTimeToken): string | undefined {
  if (!minTime || !maxTime) return undefined;
  return minTime.label === maxTime.label ? minTime.label : `${minTime.label}–${maxTime.label}`;
}

function recordTerritoryRow(
  map: Map<string, MutableTerritoryAcc>,
  key: string,
  row: readonly string[],
  timeToken: ParsedTimeToken | null,
  variableIndices: readonly number[],
) {
  let acc = map.get(key);
  if (!acc) {
    acc = { rowCount: 0, vars: new Map() };
    map.set(key, acc);
  }
  acc.rowCount += 1;
  if (timeToken) {
    if (!acc.minTime || timeToken.sortKey < acc.minTime.sortKey) acc.minTime = timeToken;
    if (!acc.maxTime || timeToken.sortKey > acc.maxTime.sortKey) acc.maxTime = timeToken;
  }

  for (const colIdx of variableIndices) {
    const raw = row[colIdx];
    if (isMissingCell(raw)) continue;
    let varAcc = acc.vars.get(colIdx);
    if (!varAcc) {
      varAcc = { count: 0, firstValue: raw!.trim() };
      acc.vars.set(colIdx, varAcc);
    }
    varAcc.count += 1;
    if (timeToken) {
      if (!varAcc.minTime || timeToken.sortKey < varAcc.minTime.sortKey) varAcc.minTime = timeToken;
      if (!varAcc.maxTime || timeToken.sortKey > varAcc.maxTime.sortKey) varAcc.maxTime = timeToken;
    }
  }
}

function finalizeTerritoryMap(
  rawMap: Map<string, MutableTerritoryAcc>,
  columns: readonly DatasetColumn[],
  variableIndices: readonly number[],
): Map<string, TerritoryVariableSummary> {
  const result = new Map<string, TerritoryVariableSummary>();
  for (const [key, acc] of rawMap.entries()) {
    const variables: CollectedVariableCoverage[] = [];
    for (const colIdx of variableIndices) {
      const varAcc = acc.vars.get(colIdx);
      if (!varAcc || varAcc.count === 0) continue;
      variables.push({
        name: columns[colIdx]!.name,
        count: varAcc.count,
        periodRange: formatRange(varAcc.minTime, varAcc.maxTime),
        sampleValue: varAcc.count === 1 ? varAcc.firstValue : undefined,
      });
    }
    result.set(key, {
      rowCount: acc.rowCount,
      overallPeriod: formatRange(acc.minTime, acc.maxTime),
      variables,
    });
  }
  return result;
}

/**
 * Computes per-UF and per-municipality variable coverage (including individual
 * temporal ranges like `cobertura_aps (2010–2025)`) for interactive map tooltips.
 */
export function summarizeTerritoryVariables(
  columns: readonly DatasetColumn[],
  rows: readonly (readonly string[])[],
  ufColIndices: readonly number[],
  muniColIndices: readonly number[],
): DatasetGeoCoverage {
  const geoIndexSet = new Set<number>([...ufColIndices, ...muniColIndices]);
  const timeColIdx = detectTimeColumnIndex(columns, rows, geoIndexSet);
  const excluded = new Set<number>(geoIndexSet);
  if (timeColIdx >= 0) excluded.add(timeColIdx);

  const variableIndices: number[] = [];
  for (let i = 0; i < columns.length; i += 1) {
    if (!excluded.has(i)) variableIndices.push(i);
  }

  const rawByUf = new Map<string, MutableTerritoryAcc>();
  const rawByMuni = new Map<string, MutableTerritoryAcc>();
  const rawByRegion = new Map<string, MutableTerritoryAcc>();
  const ufCache = new Map<string, string | null>();

  const resolveUfCached = (cell: string): string | null => {
    const trimmed = cell.trim();
    if (!trimmed) return null;
    if (ufCache.has(trimmed)) return ufCache.get(trimmed)!;
    const res = resolveBrazilianUf(trimmed);
    const sigla = res.status === 'matched' ? res.uf.sigla : null;
    if (ufCache.size < 512) ufCache.set(trimmed, sigla);
    return sigla;
  };

  for (const row of rows) {
    const timeToken = timeColIdx >= 0 ? parseTimeToken(row[timeColIdx]) : null;
    const rowUfs = new Set<string>();
    const rowMunis = new Set<string>();
    const rowRegions = new Set<RegionPresetId>();

    for (const ufIdx of ufColIndices) {
      const sigla = resolveUfCached(row[ufIdx] ?? '');
      if (sigla) rowUfs.add(sigla);
    }

    for (const muniIdx of muniColIndices) {
      const muni = resolveMunicipioCode(row[muniIdx] ?? '');
      if (muni) {
        rowMunis.add(muni.id7);
        if (muni.ufSigla) rowUfs.add(muni.ufSigla);
      }
    }

    for (const sigla of rowUfs) {
      recordTerritoryRow(rawByUf, sigla, row, timeToken, variableIndices);
      const regionId = REGION_ID_BY_UF.get(sigla);
      if (regionId) rowRegions.add(regionId);
    }
    for (const regionId of rowRegions) {
      recordTerritoryRow(rawByRegion, regionId, row, timeToken, variableIndices);
    }
    for (const id7 of rowMunis) {
      recordTerritoryRow(rawByMuni, id7, row, timeToken, variableIndices);
    }
  }

  return {
    timeColumnName: timeColIdx >= 0 ? columns[timeColIdx]!.name : undefined,
    byUf: finalizeTerritoryMap(rawByUf, columns, variableIndices),
    byMuni: finalizeTerritoryMap(rawByMuni, columns, variableIndices),
    byRegion: finalizeTerritoryMap(rawByRegion, columns, variableIndices) as Map<RegionPresetId, TerritoryVariableSummary>,
  };
}

/**
 * Builds a lightweight `DatasetProfile` for basic tests so `IdentifiedGeographyPanel`
 * can appear automatically whenever Brazilian states or municipalities are present.
 * Returns `null` if no geographic column is detected.
 */
export function buildBasicGeographyProfile(
  headers: readonly string[],
  rows: readonly (readonly string[])[],
  sourceLabel = 'base-atual',
): DatasetProfile | null {
  if (!headers.length || !rows.length) return null;

  let hasUf = false;
  const columns: DatasetColumn[] = headers.map((header, index) => {
    const name = header.trim() || `Coluna ${index + 1}`;
    const geography = profileUfColumn(name, rows, index);
    if (geography) hasUf = true;
    return {
      name,
      kind: geography ? 'categorical' : 'numeric',
      missing: null,
      ...(geography ? { geography } : {}),
    };
  });

  if (!hasUf) {
    const munis = detectDatasetMunicipalities(columns, rows);
    if (munis.length === 0) return null;
  }

  return {
    name: sourceLabel,
    rowsTotal: rows.length,
    emptyRows: 0,
    fingerprint: 'basic-geo-preview',
    previewRows: rows.slice(0, 8).map((row) => [...row]),
    columns,
  };
}

