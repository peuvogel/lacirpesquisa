import type { CidSelection } from '@/features/tests/shared/studyContext';
import type { DetectedTableStudyContext } from '@/features/tests/shared/studyContextCatalog';
import type { CollectionMetadata } from '@/features/variables/types';
import { detectDelimiter, parseTabularNumber } from '@/shared/data-input/parseTabular';
import { looksLikeCodeOrIdentifierColumnName } from '@/shared/data-input/tableDocument';
import { looksLikeTemporalColumnName, looksLikeTemporalValue } from '@/shared/data-input/temporalPeriods';
import { profileUfColumn, ufCategory, type UfColumnProfile } from '@/geo/brazilianUf';

export type ColumnKind = 'numeric' | 'categorical' | 'identifier' | 'date';

export type { UfColumnProfile } from '@/geo/brazilianUf';

export interface DatasetColumnStats {
  nonMissing: number;
  numericCount: number;
  integerCount: number;
  nonNegativeCount: number;
  positiveCount: number;
  binary01Count: number;
  distinctCount: number;
  min?: number;
  max?: number;
  exact: boolean;
}

export interface DatasetColumn {
  name: string;
  kind: ColumnKind;
  missing: number | null;
  geography?: UfColumnProfile;
  explicitKind?: boolean;
}

export interface DatasetTable {
  columns: DatasetColumn[];
  rows: string[][];
  emptyRows: number;
  prefiltered?: number;
}

export interface DatasetProfile {
  detectedContext?: DetectedTableStudyContext;
  detectedCids?: CidSelection[];
  name: string;
  fingerprint: string;
  columns: DatasetColumn[];
  columnStats?: Record<string, DatasetColumnStats>;
  rowsTotal: number;
  emptyRows: number;
  previewRows: string[][];
  sheet?: string;
  sheets?: string[];
  /** Metadados de uma planilha gerada pelo Coletor de variáveis LACIR (abas metadados, fluxo, contexto…). */
  collection?: CollectionMetadata;
}

export const MAX_INPUT_BYTES = 48 * 1024 * 1024;
const MAX_RECORD_LENGTH = 256 * 1024;
export const MAX_ANALYSIS_CELLS = 3_000_000;
const MAX_COLUMNS = 128;
const missingTokens = new Set(['', 'NA', 'N/A', 'NULL', 'N/D', 'NAN']);

export function isMissing(value: string): boolean {
  return missingTokens.has(value.trim().toUpperCase());
}

export function numericCell(value: string): number | null {
  return isMissing(value) ? null : parseTabularNumber(value, undefined);
}

export function categoricalCell(raw: string, column?: Pick<DatasetColumn, 'geography'>): string {
  return ufCategory(raw, column?.geography);
}

function cleanHeaders(raw: string[]): string[] {
  const headers = raw.map((value) => value.replace(/^\ufeff/, '').trim());
  if (headers.length > MAX_COLUMNS) throw new Error(`A tabela tem mais de ${MAX_COLUMNS} colunas.`);
  if (headers.some((value) => !value)) throw new Error('Preencha todos os nomes de coluna no cabeçalho.');
  if (new Set(headers.map((value) => value.toLocaleLowerCase('pt-BR'))).size !== headers.length) {
    throw new Error('O cabeçalho contém nomes de coluna duplicados.');
  }
  return headers;
}

async function* records(chunks: AsyncIterable<string>) {
  let quoted = false;
  let pending = '';
  for await (const chunk of chunks) {
    let start = 0;
    for (let position = 0; position < chunk.length; position += 1) {
      const char = chunk[position];
      if (char === '"') quoted = !quoted;
      if (char !== '\n' || quoted) continue;
      const line = pending + chunk.slice(start, position);
      if (line.length > MAX_RECORD_LENGTH) throw new Error('Um registro excede o limite de tamanho.');
      yield line.replace(/\r$/, '');
      pending = '';
      start = position + 1;
    }
    pending += chunk.slice(start);
    if (pending.length > MAX_RECORD_LENGTH) throw new Error('Um registro excede o limite de tamanho.');
  }
  if (quoted) throw new Error('A tabela termina com aspas abertas.');
  if (pending) yield pending.replace(/\r$/, '');
}

function splitRecord(record: string, delimiter: string): string[] {
  const fields: string[] = [];
  let cell = '';
  let quoted = false;
  let closed = false;
  for (let position = 0; position < record.length; position += 1) {
    const char = record[position];
    if (quoted) {
      if (char !== '"') cell += char;
      else if (record[position + 1] === '"') {
        cell += '"';
        position += 1;
      } else {
        quoted = false;
        closed = true;
      }
    } else if (char === delimiter) {
      fields.push(cell.trim());
      cell = '';
      closed = false;
    } else if (char === '"' && !closed && !cell.trim()) {
      cell = '';
      quoted = true;
    } else if ((!closed && char !== '"') || !char.trim()) {
      cell += char;
    } else {
      throw new Error('Há aspas em posição inválida.');
    }
  }
  if (quoted) throw new Error('Há aspas abertas.');
  fields.push(cell.trim());
  return fields;
}

export function profileTable(headers: string[], rows: string[][], emptyRows = 0): DatasetTable {
  const names = cleanHeaders(headers);
  const columns = names.map((name, index): DatasetColumn => {
    let missing = 0;
    let numbers = 0;
    let binary01 = 0;
    let dates = 0;
    let temporalByName = 0;
    let leadingZeros = false;
    const namedTemporal = looksLikeTemporalColumnName(name);
    for (const row of rows) {
      const value = row[index] ?? '';
      if (isMissing(value)) missing += 1;
      else {
        const num = numericCell(value);
        if (num !== null) {
          numbers += 1;
          if (num === 0 || num === 1) binary01 += 1;
          leadingZeros ||= /^0\d+$/.test(value);
        } else if (/^(\d{4}-\d{2}(-\d{2})?|\d{2}\/\d{2}\/\d{4})$/.test(value)) dates += 1;
        if (namedTemporal && looksLikeTemporalValue(value)) temporalByName += 1;
      }
    }
    const observed = rows.length - missing;
    const geography = profileUfColumn(name, rows, index, isMissing);
    if (geography) return { name, kind: 'categorical', missing, geography };
    const isIdentifier = looksLikeCodeOrIdentifierColumnName(name) || leadingZeros;
    const isBinary01 = observed > 0 && binary01 === observed;
    const isNamedTemporal = namedTemporal && observed > 0 && temporalByName / observed >= 0.6;
    const kind = isIdentifier ? 'identifier'
      : isNamedTemporal ? 'date'
      : isBinary01 ? 'categorical'
      : observed && numbers === observed ? 'numeric'
      : observed && dates === observed ? 'date' : 'categorical';
    return { name, kind, missing };
  });
  if (!rows.length) throw new Error('A tabela contém apenas o cabeçalho ou linhas vazias.');
  return { columns, rows, emptyRows };
}

export async function readDelimitedDataset(chunks: AsyncIterable<string>): Promise<DatasetTable> {
  let headers: string[] | undefined;
  let delimiter = '';
  let sourceRow = 0;
  let emptyRows = 0;
  const rows: string[][] = [];
  for await (const original of records(chunks)) {
    sourceRow += 1;
    const record = sourceRow === 1 ? original.replace(/^\ufeff/, '') : original;
    if (!headers) {
      if (!record.trim()) continue;
      delimiter = detectDelimiter([record]);
      headers = cleanHeaders(splitRecord(record, delimiter));
      continue;
    }
    const values = splitRecord(record, delimiter);
    if (values.every((value) => !value)) {
      emptyRows += 1;
      continue;
    }
    if (values.length !== headers.length) {
      throw new Error(`A linha ${sourceRow} tem ${values.length} campos, mas o cabeçalho tem ${headers.length}.`);
    }
    if ((rows.length + 1) * headers.length > MAX_ANALYSIS_CELLS) {
      throw new Error('A tabela excede o limite de células desta sessão. Importe uma projeção explícita das colunas necessárias.');
    }
    rows.push(values);
  }
  if (!headers) throw new Error('A tabela está vazia.');
  return profileTable(headers, rows, emptyRows);
}

export async function* decodeDatasetFile(file: File) {
  const reader = file.stream().pipeThrough(new TextDecoderStream('utf-8', { fatal: true })).getReader();
  try {
    for (;;) {
      const block = await reader.read();
      if (block.done) return;
      yield block.value;
    }
  } finally {
    await reader.cancel();
    reader.releaseLock();
  }
}

const DISTINCT_TRACK_CAP = 512;

/**
 * Computes lightweight non-identifying per-column summaries for immediate
 * UI validation without leaking microdata.
 */
export function summarizeDatasetColumns(
  columns: readonly DatasetColumn[],
  rows: readonly string[][],
  exact = true,
): Record<string, DatasetColumnStats> {
  const result: Record<string, DatasetColumnStats> = Object.create(null);
  columns.forEach((column, index) => {
    let nonMissing = 0;
    let numericCount = 0;
    let integerCount = 0;
    let nonNegativeCount = 0;
    let positiveCount = 0;
    let binary01Count = 0;
    let min: number | undefined;
    let max: number | undefined;
    const distinct = new Set<string>();

    for (const row of rows) {
      const raw = row[index] ?? '';
      if (isMissing(raw)) continue;
      nonMissing += 1;
      if (distinct.size < DISTINCT_TRACK_CAP) {
        distinct.add(categoricalCell(raw, column));
      }
      const num = numericCell(raw);
      if (num === null) continue;
      numericCount += 1;
      if (Number.isSafeInteger(num)) integerCount += 1;
      if (num >= 0) nonNegativeCount += 1;
      if (num > 0) positiveCount += 1;
      if (num === 0 || num === 1) binary01Count += 1;
      if (min === undefined || num < min) min = num;
      if (max === undefined || num > max) max = num;
    }

    result[column.name] = {
      nonMissing,
      numericCount,
      integerCount,
      nonNegativeCount,
      positiveCount,
      binary01Count,
      distinctCount: distinct.size,
      min,
      max,
      exact,
    };
  });
  return result;
}

export async function fingerprintFile(file: File): Promise<string> {
  if (file.size > MAX_INPUT_BYTES) throw new Error('O arquivo excede o limite de 48 MiB.');
  if (!crypto.subtle) throw new Error('A identificação de arquivos requer HTTPS ou localhost.');
  const digest = await crypto.subtle.digest('SHA-256', await file.arrayBuffer());
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, '0')).join('');
}
