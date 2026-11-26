import { profileUfColumn } from '@/geo/brazilianUf';
import { findWorldLocationColumn } from '@/geo/worldLocations';
import { normalizeHeaderToken } from '@/shared/data-input/parseTabular';
import { parseTimeToken } from '@/features/tests/advanced/components/geoCoverage';

export interface DetectedFigureColumn {
  index: number;
  name: string;
  distinctCount: number;
}

const MISSING_RE = /^(?:na|n\/a|nan|null|none|-|--|\.\.\.)$/i;
const TIME_HEADER_RE = /^(?:ano|year|compet|competencia|data|date|mes|month|periodo|period|trimestre|semestre|quarter|tempo|time)\b|(?:\b(?:ano|year|compet|data|periodo)\b)/;
const YEAR_ONLY_RE = /^(?:19|20|21)\d{2}$/;
const GROUP_HEADER_BONUS_RE = /^(?:cid|cid10|diagnostico|diag_princ|uf|estado|sigla_uf|regiao|macrorregiao|pais|country|municipio|cnes|hospital|hosp|estabelecimento|sexo|genero|raca|cor|faixa|grupo|porte|esfera|carater|rede|tipo|categoria)\b/;

function isMissingCell(raw: string | undefined): boolean {
  if (!raw) return true;
  const trimmed = raw.trim();
  return !trimmed || MISSING_RE.test(trimmed);
}

/** Normalizes any DATASUS/ISO/BR temporal value into a chronologically sortable label. */
export function normalizeFigureTimeLabel(raw: string | undefined): string | undefined {
  if (isMissingCell(raw)) return undefined;
  const trimmed = raw!.trim();
  const parsed = parseTimeToken(trimmed);
  if (parsed) return parsed.label;
  return trimmed.replace(/^(\d{2})\/(\d{2})\/(\d{4})$/, '$3-$2-$1');
}

/**
 * Automatically detects the primary temporal column (`ano`, `competencia`, `data`,
 * `mes`, etc.) in a dataset table so temporal DATASUS charts and map year selectors
 * work automatically across all statistical tests.
 */
export function detectFigureTimeColumn(
  columns: readonly { name: string; kind?: string }[],
  rows: readonly (readonly string[])[],
  excludedNames?: ReadonlySet<string>,
): DetectedFigureColumn | undefined {
  if (!columns.length || !rows.length) return undefined;

  const sampleLimit = Math.min(rows.length, 240);
  const currentYear = Math.max(2026, new Date().getFullYear());
  let best: (DetectedFigureColumn & { score: number }) | undefined;

  for (let colIdx = 0; colIdx < columns.length; colIdx += 1) {
    const col = columns[colIdx]!;
    if (excludedNames?.has(col.name)) continue;

    const headerToken = normalizeHeaderToken(col.name);
    const headerMatches = TIME_HEADER_RE.test(headerToken);
    const isDateKind = col.kind === 'date';

    let nonEmpty = 0;
    let parsedCount = 0;
    let nonYearDateCount = 0;
    let reasonableYearCount = 0;
    const distinct = new Set<string>();

    for (let r = 0; r < sampleLimit; r += 1) {
      const cell = rows[r]?.[colIdx];
      if (isMissingCell(cell)) continue;
      nonEmpty += 1;
      const trimmed = cell!.trim();
      const parsed = parseTimeToken(trimmed);
      if (parsed) {
        parsedCount += 1;
        distinct.add(parsed.label);
        if (!YEAR_ONLY_RE.test(trimmed)) {
          nonYearDateCount += 1;
        } else {
          const year = Number(trimmed);
          if (year >= 1950 && year <= currentYear + 5) reasonableYearCount += 1;
        }
      }
    }

    if (nonEmpty === 0) continue;
    const ratio = parsedCount / nonEmpty;
    if (ratio < 0.75) continue;

    if (nonYearDateCount === 0 && !headerMatches && !isDateKind) continue;
    if (nonYearDateCount === 0 && reasonableYearCount / nonEmpty < 0.75) continue;

    let score = ratio * 10;
    if (isDateKind) score += 6;
    if (headerMatches) score += 5;
    if (/^(?:ano|year)$/.test(headerToken)) score += 4;
    if (distinct.size >= 2) score += 4;
    if (nonYearDateCount > 0) score += 2;

    if (!best || score > best.score) {
      best = { index: colIdx, name: col.name, distinctCount: distinct.size, score };
    }
  }

  return best ? { index: best.index, name: best.name, distinctCount: best.distinctCount } : undefined;
}

/**
 * Detects a meaningful geographic or clinical grouping column (`uf`, `pais`,
 * `regiao`, `cnes`, `hospital`, `sexo`, etc.) when no explicit group is set.
 */
export function detectFigureGroupColumn(
  columns: readonly { name: string; kind?: string; geography?: { kind?: string } }[],
  rows: readonly (readonly string[])[],
  excludedNames?: ReadonlySet<string>,
): DetectedFigureColumn | undefined {
  if (!columns.length || !rows.length) return undefined;

  const sampleLimit = Math.min(rows.length, 240);

  // 1. Prefer explicit Brazilian UF column
  for (let i = 0; i < columns.length; i += 1) {
    const col = columns[i]!;
    if (excludedNames?.has(col.name)) continue;
    const hasUf = col.geography?.kind === 'uf' || Boolean(profileUfColumn(col.name, rows, i));
    if (hasUf) {
      const distinct = new Set<string>();
      for (let r = 0; r < sampleLimit; r += 1) {
        const cell = rows[r]?.[i];
        if (!isMissingCell(cell)) distinct.add(cell!.trim());
      }
      if (distinct.size >= 2) return { index: i, name: col.name, distinctCount: distinct.size };
    }
  }

  // 2. World country / continent column
  const worldIdx = findWorldLocationColumn(columns, rows);
  if (worldIdx >= 0 && !excludedNames?.has(columns[worldIdx]!.name)) {
    const distinct = new Set<string>();
    for (let r = 0; r < sampleLimit; r += 1) {
      const cell = rows[r]?.[worldIdx];
      if (!isMissingCell(cell)) distinct.add(cell!.trim());
    }
    if (distinct.size >= 2) {
      return { index: worldIdx, name: columns[worldIdx]!.name, distinctCount: distinct.size };
    }
  }

  // 3. Categorical column with 2..30 distinct values (preferring DATASUS/clinical headers)
  let best: (DetectedFigureColumn & { score: number }) | undefined;
  for (let i = 0; i < columns.length; i += 1) {
    const col = columns[i]!;
    if (excludedNames?.has(col.name)) continue;
    if (col.kind === 'numeric' || col.kind === 'date') continue;

    const distinct = new Set<string>();
    let nonEmpty = 0;
    for (let r = 0; r < sampleLimit; r += 1) {
      const cell = rows[r]?.[i];
      if (isMissingCell(cell)) continue;
      nonEmpty += 1;
      distinct.add(cell!.trim());
    }
    if (nonEmpty < 2 || distinct.size < 2 || distinct.size > 30) continue;

    const token = normalizeHeaderToken(col.name);
    let score = 10;
    if (GROUP_HEADER_BONUS_RE.test(token)) score += 8;
    if (distinct.size <= 12) score += 3;
    if (!best || score > best.score) {
      best = { index: i, name: col.name, distinctCount: distinct.size, score };
    }
  }

  return best ? { index: best.index, name: best.name, distinctCount: best.distinctCount } : undefined;
}

