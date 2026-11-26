import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { openParquet, readParquetAnalysis } from './parquet';

describe('Parquet local', () => {
  it('projeta colunas em um arquivo ZSTD com mais de dez mil linhas', async () => {
    const bytes = Uint8Array.from(await readFile(resolve('src/features/advanced-analysis/testData/municipios.parquet')));
    const file = { size: bytes.length, slice: (start: number, end?: number) => ({
      arrayBuffer: async () => bytes.slice(start, end).buffer,
    }) };
    const input = await openParquet(file);
    expect(input.rowsTotal).toBe(10_001);
    expect(input.columns.map((column) => column.name)).toEqual(['cnes', 'data', 'valor']);
    expect(await input.read(['cnes', 'data'], 9_999, 10_001)).toEqual([
      ['09999', '2024-01-01'], ['10000', '2024-01-01'],
    ]);
    expect(await input.read(['valor'], 0, 2)).toEqual([[''], ['1.5']]);
    const projected = await readParquetAnalysis(input, {
      version: 1, fingerprint: '', question: '', model: 'poisson', outcome: 'valor', predictors: [],
      variance: 'model', cluster: 'coluna_antiga', interactions: [], filters: [],
    }, () => {});
    expect(projected.columns.map((column) => column.name)).toEqual(['valor']);
  });
});
