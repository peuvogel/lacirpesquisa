import { detectTableCids } from '@/features/tests/shared/cidDetection';
import {
  profileTable,
  summarizeDatasetColumns,
  type DatasetColumn,
  type DatasetColumnStats,
  type DatasetProfile,
} from '@/features/advanced-analysis/dataset';
import { encodeTable } from '@/features/advanced-analysis/join';
import { parseDelimitedRows } from '@/shared/data-input/parseTabular';
import type { TabularColumnRole } from '@/shared/data-input/recognizedColumnsFromTabular';
import {
  createTableDocument,
  enabledRows,
  isColumnActive,
  type TableDocument,
} from '@/shared/data-input/tableDocument';

export const MAX_EDITABLE_BYTES = 500_000;
export const MAX_EDITABLE_ROWS = 2_500;

export function isBinaryDatasetName(fileName: string): boolean {
  return /\.(xlsx|parquet)$/i.test(fileName);
}

export function columnKindToRole(kind: DatasetColumn['kind']): TabularColumnRole {
  if (kind === 'numeric') return 'numerica';
  if (kind === 'date') return 'tempo';
  return 'categorica';
}

export function roleToColumnKind(
  role: TabularColumnRole,
  baseKind?: DatasetColumn['kind'],
): DatasetColumn['kind'] {
  if (role === 'numerica') return 'numeric';
  if (role === 'tempo') return 'date';
  return baseKind === 'identifier' ? 'identifier' : 'categorical';
}

export function detectAdvancedColumnRoles(
  columns: readonly DatasetColumn[],
): TabularColumnRole[] {
  return columns.map((column) => columnKindToRole(column.kind));
}

function parseEditableRows(
  text: string | undefined,
  profile: DatasetProfile,
): { headers: string[]; rows: string[][] } | null {
  if (isBinaryDatasetName(profile.name)) return null;

  if (text && text.length <= MAX_EDITABLE_BYTES) {
    try {
      const parsed = parseDelimitedRows(text, 'file');
      if (parsed.rows.length >= 2 && parsed.rows.length - 1 <= MAX_EDITABLE_ROWS) {
        const headers = parsed.rows[0]!;
        if (
          headers.length === profile.columns.length
          && headers.every((name, index) => name === profile.columns[index]!.name)
        ) {
          return { headers, rows: parsed.rows.slice(1) };
        }
      }
    } catch {
      return null;
    }
  }

  if (
    !text
    && profile.rowsTotal > 0
    && profile.rowsTotal <= profile.previewRows.length
    && profile.rowsTotal <= MAX_EDITABLE_ROWS
    && profile.columns.length > 0
  ) {
    return {
      headers: profile.columns.map((column) => column.name),
      rows: profile.previewRows,
    };
  }

  return null;
}

/**
 * Builds an editable TableDocument when the full dataset is delimited text
 * within safe interactive limits; leaves binary or sampled large datasets in
 * preview-only column-review mode.
 */
export function buildEditableTableDocument(
  profile: DatasetProfile,
  sourceLabel: string,
  text?: string,
): TableDocument | undefined {
  const parsed = parseEditableRows(text, profile);
  if (!parsed) return undefined;
  const document = createTableDocument(parsed.headers, parsed.rows, sourceLabel);
  return {
    ...document,
    columns: document.columns.map((column, index) => ({
      ...column,
      type: columnKindToRole(profile.columns[index]?.kind ?? 'categorical'),
      explicitType: false,
    })),
  };
}

export interface DocumentReviewResult {
  profile?: DatasetProfile;
  file?: File;
  csv?: string;
  error?: string;
}

/**
 * Projects active columns and enabled rows from an edited TableDocument back into
 * a live DatasetProfile and delimited CSV File for immediate validation and worker analysis.
 */
export function applyDocumentReviewUpdate(
  nextDoc: TableDocument,
  baseProfile: DatasetProfile,
  currentProfile: DatasetProfile,
  fileName: string,
): DocumentReviewResult {
  const activeColumns = nextDoc.columns
    .map((column, index) => ({ column, index }))
    .filter(({ column }) => isColumnActive(column));

  if (!activeColumns.length) {
    return { error: 'Mantenha pelo menos uma coluna incluída na análise.' };
  }

  const activeHeaders = activeColumns.map(({ column }) => column.name.trim());
  if (activeHeaders.some((header) => !header)) {
    return { error: 'Preencha o nome de todas as colunas incluídas.' };
  }

  const seenHeaders = new Set<string>();
  for (const header of activeHeaders) {
    const normalized = header.toLocaleLowerCase('pt-BR');
    if (seenHeaders.has(normalized)) {
      return { error: 'Os nomes das colunas incluídas devem ser únicos.' };
    }
    seenHeaders.add(normalized);
  }

  const activeRowsAll = enabledRows(nextDoc).map((row) => activeColumns.map(({ index }) => row[index] ?? ''));
  const nonEmptyRows = activeRowsAll.filter((row) => row.some((cell) => cell.trim() !== ''));
  if (!nonEmptyRows.length) {
    return { error: 'Mantenha pelo menos uma linha com dados incluída na análise.' };
  }

  try {
    const emptyRowsCount = activeRowsAll.length - nonEmptyRows.length;
    const profiled = profileTable(activeHeaders, nonEmptyRows, emptyRowsCount);
    const columns: DatasetColumn[] = activeColumns.map(({ column, index }, position) => {
      const baseCol = baseProfile.columns[index];
      const liveCol = profiled.columns[position]!;
      const kind = column.explicitType
        ? roleToColumnKind(column.type, baseCol?.kind ?? liveCol.kind)
        : liveCol.kind;
      return {
        ...liveCol,
        kind,
        ...(column.explicitType ? { explicitKind: true } : {}),
      };
    });
    const columnStats: Record<string, DatasetColumnStats> = summarizeDatasetColumns(
      columns,
      nonEmptyRows,
      true,
    );
    const csv = encodeTable(activeHeaders, nonEmptyRows);
    const file = new File([csv], fileName || baseProfile.name, { type: 'text/csv;charset=utf-8' });
    return {
      file,
      csv,
      profile: {
        ...currentProfile,
        columns,
        columnStats,
        rowsTotal: nonEmptyRows.length,
        emptyRows: emptyRowsCount,
        previewRows: nonEmptyRows.slice(0, 12),
        detectedCids: detectTableCids(activeHeaders, nonEmptyRows).cids,
      },
    };
  } catch (reason: unknown) {
    return {
      error: reason instanceof Error ? reason.message : 'Os dados editados na prévia são inválidos.',
    };
  }
}

export interface PreviewColumnReviewResult {
  profile?: DatasetProfile;
  error?: string;
}

/**
 * Applies column-type and inclusion overrides on preview-only datasets
 * (e.g., Parquet, Excel, or files exceeding the in-memory edit cap).
 */
export function applyPreviewColumnOverrides(
  baseProfile: DatasetProfile,
  currentProfile: DatasetProfile,
  roles: readonly TabularColumnRole[],
  enabled: readonly boolean[],
): PreviewColumnReviewResult {
  const columns: DatasetColumn[] = [];
  const columnStats: Record<string, DatasetColumnStats> = Object.create(null);

  baseProfile.columns.forEach((column, index) => {
    const role = roles[index] ?? columnKindToRole(column.kind);
    if (enabled[index] === false || role === 'ignorar') return;
    const baseRole = columnKindToRole(column.kind);
    const nextCol: DatasetColumn = {
      ...column,
      kind: roleToColumnKind(role, column.kind),
      ...(role !== baseRole ? { explicitKind: true } : {}),
    };
    columns.push(nextCol);
    const existingStats = baseProfile.columnStats?.[column.name];
    if (existingStats) columnStats[nextCol.name] = existingStats;
  });

  if (!columns.length) {
    return { error: 'Mantenha pelo menos uma coluna incluída na análise.' };
  }

  return {
    profile: {
      ...currentProfile,
      columns,
      ...(baseProfile.columnStats ? { columnStats } : {}),
    },
  };
}

/**
 * Indexes `column.id -> profile column name` for active columns of a committed
 * `TableDocument`, aligning with `profile.columns` when lengths match.
 */
export function indexActiveColumnNames(
  document: TableDocument | undefined,
  profile: DatasetProfile | undefined,
): Map<string, string> {
  const map = new Map<string, string>();
  if (!document) return map;
  const active = document.columns.filter(isColumnActive);
  const aligned = active.length === profile?.columns.length;
  active.forEach((column, position) => {
    const name = (aligned ? profile?.columns[position]?.name : undefined) ?? column.name.trim();
    if (name) map.set(column.id, name);
  });
  return map;
}

/**
 * Computes old-to-new header renames between a committed column map (keyed by
 * stable `column.id`) and a validated `nextDoc` / `nextProfile` pair.
 * Preserves previously known names for temporarily disabled columns so
 * toggling them off, renaming, and toggling back on still tracks renames.
 */
export function diffActiveColumnRenames(
  previousNamesById: ReadonlyMap<string, string>,
  nextDoc: TableDocument,
  nextProfile: DatasetProfile,
): { renameMap: Map<string, string>; nextNamesById: Map<string, string> } {
  const renameMap = new Map<string, string>();
  const nextNamesById = new Map<string, string>(previousNamesById);
  const active = nextDoc.columns.filter(isColumnActive);
  const aligned = active.length === nextProfile.columns.length;
  active.forEach((column, position) => {
    const nextName = (aligned ? nextProfile.columns[position]?.name : undefined) ?? column.name.trim();
    const prevName = previousNamesById.get(column.id);
    if (prevName && nextName && prevName !== nextName) {
      renameMap.set(prevName, nextName);
    }
    if (nextName) nextNamesById.set(column.id, nextName);
  });
  return { renameMap, nextNamesById };
}

/**
 * Drops stale cutpoint/spline raw-error keys whose predictor column was renamed,
 * matching React remount cleanup when `<div key={term.column}>` re-keys.
 */
export function dropRenamedPredictorErrors(
  errors: Record<string, string>,
  renameMap: ReadonlyMap<string, string>,
): Record<string, string> {
  if (!renameMap.size) return errors;
  const suffixes = ['.cutpoints', '.splineKnots'] as const;
  let changed = false;
  const next: Record<string, string> = {};
  for (const [key, value] of Object.entries(errors)) {
    let renamed = false;
    if (key.startsWith('predictor.')) {
      for (const suffix of suffixes) {
        if (key.endsWith(suffix)) {
          const column = key.slice('predictor.'.length, -suffix.length);
          const mapped = renameMap.get(column);
          if (mapped && mapped !== column) {
            renamed = true;
            changed = true;
          }
          break;
        }
      }
    }
    if (!renamed) next[key] = value;
  }
  return changed ? next : errors;
}

/** Removes renamed column keys from `invalidCutpoints` when predictor cards remount. */
export function dropRenamedCutpointFlags(
  flags: Set<string>,
  renameMap: ReadonlyMap<string, string>,
): Set<string> {
  if (!flags.size || !renameMap.size) return flags;
  let changed = false;
  const next = new Set<string>();
  flags.forEach((column) => {
    const mapped = renameMap.get(column);
    if (mapped && mapped !== column) changed = true;
    else next.add(column);
  });
  return changed ? next : flags;
}

