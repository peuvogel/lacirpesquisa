import { parquetMetadataAsync, parquetSchema } from '../../../vendor/hyparquet/src/metadata.js';
import { parquetReadObjects } from '../../../vendor/hyparquet/src/read.js';
import { snappyUncompress } from '../../../vendor/hyparquet/src/snappy.js';
import { decompress } from '../../../vendor/fzstd/index';
import type { Compressors } from '../../../vendor/hyparquet/src/types';
import { MAX_INPUT_BYTES, MAX_ANALYSIS_CELLS, profileTable, type DatasetColumn, type DatasetTable } from './dataset';
import type { AnalysisRecipe } from './recipe';
import { passesFilter } from './rowFilter';

const maxBlockRows = 200_000;

function pageBuffer(length: number): Uint8Array {
  if (!Number.isSafeInteger(length) || length < 0 || length > MAX_INPUT_BYTES) {
    throw new Error('Uma página Parquet excede o limite de descompressão.');
  }
  return new Uint8Array(length);
}

const compressors: Compressors = {
  ZSTD: (input, length) => decompress(input, pageBuffer(length)),
  SNAPPY(input, length) {
    const buffer = pageBuffer(length);
    snappyUncompress(input, buffer);
    return buffer;
  },
};

function asCell(value: unknown, dateOnly: boolean): string {
  if (value === null || value === undefined) return '';
  if (value instanceof Date) return dateOnly ? value.toISOString().slice(0, 10) : value.toISOString();
  if (typeof value === 'boolean') return value ? '1' : '0';
  if (typeof value === 'string' || typeof value === 'number' || typeof value === 'bigint') return String(value);
  throw new Error('A importação Parquet requer colunas tabulares simples.');
}

export async function openParquet(file: { size: number; slice(start: number, end?: number): { arrayBuffer(): Promise<ArrayBuffer> } }) {
  if (file.size > MAX_INPUT_BYTES) throw new Error('O arquivo excede o limite de 48 MiB.');
  const buffer = { byteLength: file.size, slice: (start: number, end?: number) => file.slice(start, end).arrayBuffer() };
  const metadata = await parquetMetadataAsync(buffer, { geoparquet: false });
  const rowsTotal = Number(metadata.num_rows);
  if (!Number.isSafeInteger(rowsTotal) || rowsTotal < 1) throw new Error('O arquivo Parquet está vazio ou contém uma contagem de linhas inválida.');
  const fields = parquetSchema(metadata).children;
  const names = fields.map(({ element }) => element.name);
  if (names.length < 1 || names.length > 128 || new Set(names).size !== names.length || fields.some(({ children }) => children.length > 0)) {
    throw new Error('Use um Parquet plano com cabeçalhos distintos e até 128 colunas.');
  }
  const dates = new Set(fields.filter(({ element }) => element.converted_type === 'DATE' || element.logical_type?.type === 'DATE').map(({ element }) => element.name));

  async function read(columns: string[], rowStart: number, rowEnd: number): Promise<string[][]> {
    const rows = await parquetReadObjects({ file: buffer, metadata, columns, rowStart, rowEnd, compressors, geoparquet: false });
    if (rows.length !== rowEnd - rowStart) throw new Error('O número de linhas decodificadas não corresponde ao rodapé do Parquet.');
    return rows.map((row) => columns.map((name) => asCell(row[name], dates.has(name))));
  }
  const previewRows = await read(names, 0, Math.min(12, rowsTotal));
  const stats = new Map<string, { groups: number; missing: number }>();
  for (const group of metadata.row_groups) {
    for (const chunk of group.columns) {
      const name = chunk.meta_data?.path_in_schema[0];
      const missing = chunk.meta_data?.statistics?.null_count;
      if (name === undefined || missing === undefined) continue;
      const previous = stats.get(name) ?? { groups: 0, missing: 0 };
      stats.set(name, { groups: previous.groups + 1, missing: previous.missing + Number(missing) });
    }
  }
  const columns: DatasetColumn[] = profileTable(names, previewRows).columns.map((column) => {
    const count = stats.get(column.name);
    return { ...column, kind: dates.has(column.name) ? 'date' : column.kind, missing: count?.groups === metadata.row_groups.length ? count.missing : null };
  });
  const ranges: Array<[number, number]> = [];
  let offset = 0;
  for (const group of metadata.row_groups) {
    const groupRows = Number(group.num_rows);
    if (!Number.isSafeInteger(groupRows) || groupRows < 0 || offset + groupRows > rowsTotal) {
      throw new Error('Um grupo de linhas tem tamanho incompatível com o rodapé do Parquet.');
    }
    const end = offset + groupRows;
    for (let start = offset; start < end; start += maxBlockRows) ranges.push([start, Math.min(end, start + maxBlockRows)]);
    offset = end;
  }
  if (offset !== rowsTotal) throw new Error('Os grupos de linhas não correspondem ao total do Parquet.');
  return { columns, rowsTotal, previewRows, ranges, read };
}

export async function readParquetAnalysis(
  input: Awaited<ReturnType<typeof openParquet>>,
  recipe: AnalysisRecipe,
  progress: (rowsRead: number) => void,
): Promise<DatasetTable> {
  const selected = new Set([
    recipe.outcome, recipe.offset, recipe.trials,
    recipe.variance === 'cluster' || recipe.model === 'logistic-mixed' ? recipe.cluster : undefined,
    recipe.survival?.time, recipe.survival?.group,
    recipe.figures?.group, recipe.figures?.x, recipe.figures?.time,
    recipe.summary?.group, recipe.summary?.x, recipe.summary?.denominator, recipe.summary?.time,
    ...recipe.summary?.baseline?.map(({ name }) => name) ?? [],
    ...recipe.distributedLag?.columns ?? [],
    recipe.series?.column, recipe.series?.group,
    ...recipe.fixedEffects ?? [],
    ...recipe.predictors.map((term) => term.column), ...recipe.filters.map((term) => term.column),
  ].filter((name): name is string => typeof name === 'string' && name !== ''));
  const columns = input.columns.filter((column) => selected.has(column.name));
  const names = columns.map((column) => column.name);
  const missing = [...selected].filter((name) => !names.includes(name));
  if (missing.length) throw new Error(`Colunas ausentes: ${missing.join(', ')}.`);
  if (!names.length) throw new Error('Escolha pelo menos uma coluna para análise.');
  const errorLimit = 'A seleção excede o limite de células em memória. Defina filtros explícitos ou use menos colunas.';
  if (!recipe.filters.length && input.rowsTotal * columns.length > MAX_ANALYSIS_CELLS) throw new Error(errorLimit);
  const filters = recipe.filters.map((filter) => ({ index: names.indexOf(filter.column), filter }));
  let prefiltered = 0;
  const rows: string[][] = [];
  for (const [start, end] of input.ranges) {
    for (const row of await input.read(names, start, end)) {
      if (filters.some(({ index, filter }) => !passesFilter(row[index], filter, columns[index]))) prefiltered += 1;
      else {
        if ((rows.length + 1) * columns.length > MAX_ANALYSIS_CELLS) throw new Error(errorLimit);
        rows.push(row);
      }
    }
    progress(end);
  }
  return { ...profileTable(names, rows), prefiltered };
}
