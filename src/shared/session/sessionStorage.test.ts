import 'fake-indexeddb/auto';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  SESSION_RECORD_KEY,
  SESSION_STORE_NAME,
  SessionSnapshotValidationError,
  createIndexedDbSessionStorage,
  parseSessionSnapshot,
  type SessionSnapshot,
} from './sessionStorage';
import { createTableDocument, setTableRoleBinding } from '@/shared/data-input/tableDocument';
import type { TabularImportSummary } from '@/shared/data-input/importDiagnostics';

const databaseNames: string[] = [];

function nextDatabaseName(): string {
  const name = `lacirstat-session-test-${databaseNames.length + 1}-${Date.now()}`;
  databaseNames.push(name);
  return name;
}

function sampleSnapshot(): SessionSnapshot {
  const importSummary: TabularImportSummary = {
    sourceType: 'file', fileName: 'dados.xlsx', tableName: 'Dados', sheetNames: ['Dados', 'Notas'],
    formatLabel: 'XLSX', delimiter: '', rowCount: 2, columnCount: 2, headerRowNumber: 1,
    recognitionMode: 'aliases', recognitionDetails: ['Desfecho reconhecido'],
    diagnostics: [{ code: 'short_rows', severity: 'warning', message: 'Linha incompleta.', rowNumbers: [2] }],
    importWarnings: [{ code: 'unusable-cell', message: 'Célula indisponível.', cellReference: 'B3', rowNumber: 3, columnIndex: 1 }],
  };
  let table = createTableDocument(
    ['desfecho', 'grupo'],
    [['10', 'A'], ['12', 'B']],
    'colado',
    () => 'stable-table',
    importSummary,
  );
  table = setTableRoleBinding(table, 'mann-whitney', 'desfecho', 'stable-table-col-1');
  table = setTableRoleBinding(table, 'mann-whitney', 'grupo', 'stable-table-col-2');
  return {
    version: 1,
    savedAt: 123,
    dataset: {
      headers: ['desfecho', 'grupo'],
      rows: [['10', 'A'], ['12', 'B']],
      sourceLabel: 'colado',
      confirmedAt: 100,
      table,
    },
    visualPreferences: { 'mann-whitney:rank': { height: 520 } },
  };
}

type RawSnapshot = {
  dataset: { table: { importSummary: Record<string, unknown> } };
};

function rawSnapshot(): RawSnapshot {
  return structuredClone(sampleSnapshot()) as unknown as RawSnapshot;
}

function coherentDimensionSnapshot(dataRows: number, columnCount: number): RawSnapshot {
  const headers = Array.from({ length: columnCount }, (_, index) => `coluna-${index + 1}`);
  const rows = Array.from({ length: dataRows }, () => Array.from({ length: columnCount }, () => '1'));
  const importSummary: TabularImportSummary = {
    sourceType: 'file', fileName: 'limite.csv', tableName: 'Tabela', sheetNames: [], formatLabel: 'CSV', delimiter: ',',
    rowCount: dataRows, columnCount, headerRowNumber: 1, recognitionMode: 'aliases', recognitionDetails: [],
    diagnostics: [], importWarnings: [],
  };
  const table = createTableDocument(headers, rows, 'limite.csv', () => 'dimension-table', importSummary);
  return structuredClone({
    version: 1,
    savedAt: 123,
    dataset: { headers, rows, sourceLabel: 'limite.csv', confirmedAt: 100, table },
    visualPreferences: {},
  }) as unknown as RawSnapshot;
}

async function putRaw(dbName: string, value: unknown): Promise<void> {
  const request = indexedDB.open(dbName, 1);
  const db = await new Promise<IDBDatabase>((resolve, reject) => {
    request.onupgradeneeded = () => {
      if (!request.result.objectStoreNames.contains(SESSION_STORE_NAME)) {
        request.result.createObjectStore(SESSION_STORE_NAME);
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
  await new Promise<void>((resolve, reject) => {
    const transaction = db.transaction(SESSION_STORE_NAME, 'readwrite');
    transaction.objectStore(SESSION_STORE_NAME).put(value, SESSION_RECORD_KEY);
    transaction.oncomplete = () => resolve();
    transaction.onerror = () => reject(transaction.error);
    transaction.onabort = () => reject(transaction.error);
  });
  db.close();
}

afterEach(async () => {
  vi.unstubAllGlobals();
  await Promise.all(databaseNames.splice(0).map((name) => new Promise<void>((resolve) => {
    const request = indexedDB.deleteDatabase(name);
    request.onsuccess = () => resolve();
    request.onerror = () => resolve();
    request.onblocked = () => resolve();
  })));
});

describe('IndexedDB session storage', () => {
  it('round-trips the versioned table, bindings and serializable visual preferences', async () => {
    const storage = createIndexedDbSessionStorage({ dbName: nextDatabaseName() });
    const snapshot = sampleSnapshot();

    await storage.write(snapshot);

    expect(await storage.read()).toEqual(snapshot);
  });

  it('accepts old snapshots without a summary and rejects malformed summary fields', async () => {
    const oldSnapshot = sampleSnapshot();
    if (!oldSnapshot.dataset?.table) throw new Error('O fixture exige uma tabela.');
    delete oldSnapshot.dataset.table.importSummary;
    const oldStorage = createIndexedDbSessionStorage({ dbName: nextDatabaseName() });
    await oldStorage.write(oldSnapshot);
    expect(await oldStorage.read()).toEqual(oldSnapshot);

    const invalidSnapshot = sampleSnapshot() as unknown as { dataset: { table: { importSummary: Record<string, unknown> } } };
    invalidSnapshot.dataset.table.importSummary = {
      ...invalidSnapshot.dataset.table.importSummary,
      unexpected: true,
    };
    const dbName = nextDatabaseName();
    await putRaw(dbName, invalidSnapshot);
    await expect(createIndexedDbSessionStorage({ dbName }).read()).rejects.toBeInstanceOf(SessionSnapshotValidationError);
  });

  it.each([
    ['NaN row count', (summary: Record<string, unknown>) => { summary.rowCount = Number.NaN; }],
    ['infinite column count', (summary: Record<string, unknown>) => { summary.columnCount = Infinity; }],
    ['negative row count', (summary: Record<string, unknown>) => { summary.rowCount = -1; }],
    ['negative header row', (summary: Record<string, unknown>) => { summary.headerRowNumber = -1; }],
    ['too many rows', (summary: Record<string, unknown>) => { summary.rowCount = 150_001; }],
    ['too many columns', (summary: Record<string, unknown>) => { summary.columnCount = 129; }],
    ['diagnostic row zero', (summary: Record<string, unknown>) => { (summary.diagnostics as Array<Record<string, unknown>>)[0]!.rowNumbers = [0]; }],
    ['diagnostic row above limit', (summary: Record<string, unknown>) => { (summary.diagnostics as Array<Record<string, unknown>>)[0]!.rowNumbers = [150_001]; }],
    ['warning row above limit', (summary: Record<string, unknown>) => { (summary.importWarnings as Array<Record<string, unknown>>)[0]!.rowNumber = 150_001; }],
    ['warning row zero', (summary: Record<string, unknown>) => { (summary.importWarnings as Array<Record<string, unknown>>)[0]!.rowNumber = 0; }],
    ['warning column outside the import', (summary: Record<string, unknown>) => { (summary.importWarnings as Array<Record<string, unknown>>)[0]!.columnIndex = 2; }],
    ['negative warning column', (summary: Record<string, unknown>) => { (summary.importWarnings as Array<Record<string, unknown>>)[0]!.columnIndex = -1; }],
    ['too many sheets', (summary: Record<string, unknown>) => { summary.sheetNames = Array.from({ length: 33 }, () => 'Dados'); }],
    ['too many recognition details', (summary: Record<string, unknown>) => { summary.recognitionDetails = Array.from({ length: 129 }, () => 'detalhe'); }],
    ['too many diagnostics', (summary: Record<string, unknown>) => { summary.diagnostics = new Array(150_001); }],
    ['too many cell warnings', (summary: Record<string, unknown>) => { summary.importWarnings = new Array(3_000_001); }],
    ['oversized summary string', (summary: Record<string, unknown>) => { summary.fileName = 'a'.repeat(10_001); }],
    ['oversized diagnostic message', (summary: Record<string, unknown>) => { (summary.diagnostics as Array<Record<string, unknown>>)[0]!.message = 'a'.repeat(10_001); }],
    ['oversized warning reference', (summary: Record<string, unknown>) => { (summary.importWarnings as Array<Record<string, unknown>>)[0]!.cellReference = 'a'.repeat(10_001); }],
    ['invalid source union', (summary: Record<string, unknown>) => { summary.sourceType = 'api'; }],
    ['invalid recognition union', (summary: Record<string, unknown>) => { summary.recognitionMode = 'manual'; }],
    ['invalid diagnostic code', (summary: Record<string, unknown>) => { (summary.diagnostics as Array<Record<string, unknown>>)[0]!.code = 'other'; }],
    ['invalid diagnostic severity', (summary: Record<string, unknown>) => { (summary.diagnostics as Array<Record<string, unknown>>)[0]!.severity = 'error'; }],
    ['invalid warning code', (summary: Record<string, unknown>) => { (summary.importWarnings as Array<Record<string, unknown>>)[0]!.code = 'other'; }],
    ['extra summary key', (summary: Record<string, unknown>) => { summary.unexpected = true; }],
    ['extra diagnostic key', (summary: Record<string, unknown>) => { (summary.diagnostics as Array<Record<string, unknown>>)[0]!.unexpected = true; }],
    ['extra warning key', (summary: Record<string, unknown>) => { (summary.importWarnings as Array<Record<string, unknown>>)[0]!.unexpected = true; }],
  ])('rejects a persisted import summary with %s', async (_label, mutate) => {
    const raw = rawSnapshot();
    mutate(raw.dataset.table.importSummary);
    const dbName = nextDatabaseName();
    await putRaw(dbName, raw);

    await expect(createIndexedDbSessionStorage({ dbName }).read()).rejects.toBeInstanceOf(SessionSnapshotValidationError);
  });

  it('accepts strict summary boundary values through the persisted snapshot entrypoint', async () => {
    const raw = rawSnapshot();
    const summary = raw.dataset.table.importSummary;
    summary.delimiter = '';
    summary.fileName = 'a'.repeat(10_000);
    summary.sheetNames = Array.from({ length: 32 }, () => 'Dados');
    summary.recognitionDetails = Array.from({ length: 128 }, () => 'detalhe');
    summary.rowCount = 10_000;
    summary.columnCount = 1;
    summary.headerRowNumber = 10_000;
    (summary.diagnostics as Array<Record<string, unknown>>)[0]!.rowNumbers = [10_000];
    (summary.importWarnings as Array<Record<string, unknown>>)[0]!.rowNumber = 10_000;
    (summary.importWarnings as Array<Record<string, unknown>>)[0]!.columnIndex = 0;
    const dbName = nextDatabaseName();
    await putRaw(dbName, raw);
    await expect(createIndexedDbSessionStorage({ dbName }).read()).resolves.toEqual(raw);
  });

  it('accepts maximum columns when the strict bound is met', async () => {
    const maxColumns = rawSnapshot();
    maxColumns.dataset.table.importSummary.columnCount = 128;
    (maxColumns.dataset.table.importSummary.importWarnings as Array<Record<string, unknown>>)[0]!.columnIndex = 127;
    const columnsDbName = nextDatabaseName();
    await putRaw(columnsDbName, maxColumns);
    await expect(createIndexedDbSessionStorage({ dbName: columnsDbName }).read()).resolves.toEqual(maxColumns);
  });

  it('accepts tables above 200,000 cells up to 3,000,000 cells and rejects matrices above 3,000,000 cells', async () => {
    const large = coherentDimensionSnapshot(2_500, 100); // (2,500 data rows + header) × 100 = 250,100 cells (>200k)
    const largeDbName = nextDatabaseName();
    await putRaw(largeDbName, large);
    await expect(createIndexedDbSessionStorage({ dbName: largeDbName }).read()).resolves.toEqual(large);

    const makeLightBoundarySnapshot = (dataRows: number, columnCount: number) => {
      const headers = Array.from({ length: columnCount }, (_, index) => `coluna-${index + 1}`);
      const sharedRow = Array.from({ length: columnCount }, () => '1');
      const rows = Array.from({ length: dataRows }, () => sharedRow);
      const table = {
        id: 'dimension-table',
        revision: 1,
        sourceLabel: 'limite.csv',
        columns: headers.map((name, index) => ({
          id: `col-${index + 1}`,
          name,
          type: 'numerica' as const,
          explicitType: false,
          enabled: true,
        })),
        rows,
        bindings: {},
      };
      return {
        version: 1 as const,
        savedAt: 123,
        dataset: { headers, rows, sourceLabel: 'limite.csv', confirmedAt: 100, table },
        visualPreferences: {},
      };
    };

    // Exact 3,000,000 cells: (23,999 data rows + header) × 125 = 3,000,000
    expect(() => parseSessionSnapshot(makeLightBoundarySnapshot(23_999, 125))).not.toThrow();
    // Over 3,000,000 cells: (24,000 data rows + header) × 125 = 3,000,125
    expect(() => parseSessionSnapshot(makeLightBoundarySnapshot(24_000, 125))).toThrow(SessionSnapshotValidationError);
  });

  it('rejects summaries with a non-plain prototype at the public parser boundary', () => {
    const raw = rawSnapshot() as unknown as { dataset: { table: { importSummary: object } } };
    raw.dataset.table.importSummary = Object.assign(Object.create({ inherited: true }), raw.dataset.table.importSummary);

    expect(() => parseSessionSnapshot(raw)).toThrow(SessionSnapshotValidationError);
  });

  it('clears the single persisted session record', async () => {
    const storage = createIndexedDbSessionStorage({ dbName: nextDatabaseName() });
    await storage.write(sampleSnapshot());

    await storage.clear();

    expect(await storage.read()).toBeNull();
  });

  it('rejects access clearly when IndexedDB is absent', async () => {
    vi.stubGlobal('indexedDB', undefined);

    await expect(createIndexedDbSessionStorage().read()).rejects.toThrow(
      'IndexedDB não está disponível neste navegador.',
    );
  });

  it.each([
    { version: 2, savedAt: 1, dataset: null, visualPreferences: {} },
    { version: 1, savedAt: 1, dataset: { headers: [], rows: [[42]] }, visualPreferences: {} },
    { version: 1, savedAt: 1, dataset: null, visualPreferences: { chart: undefined } },
  ])('rejects unsupported or corrupt snapshots instead of partially restoring them', async (raw) => {
    const dbName = nextDatabaseName();
    const storage = createIndexedDbSessionStorage({ dbName });
    await putRaw(dbName, raw);

    await expect(storage.read()).rejects.toBeInstanceOf(SessionSnapshotValidationError);
  });
});

describe('row and column enablement in snapshots', () => {
  it('accepts a snapshot saved before rowsEnabled existed', () => {
    const raw = structuredClone(sampleSnapshot()) as unknown as {
      dataset: { table: Record<string, unknown> };
    };
    delete raw.dataset.table.rowsEnabled;
    delete raw.dataset.table.nextColumnSeq;

    expect(() => parseSessionSnapshot(raw)).not.toThrow();
  });

  it('round-trips disabled rows and columns', () => {
    const snapshot = sampleSnapshot();
    const table = snapshot.dataset!.table!;
    table.rowsEnabled = [true, false];
    table.columns[1] = { ...table.columns[1]!, enabled: false };
    // Coluna desligada não pode reter vínculo, igual a 'ignorar'.
    delete table.bindings['mann-whitney']!.grupo;

    const parsed = parseSessionSnapshot(structuredClone(snapshot));
    expect(parsed.dataset?.table?.rowsEnabled).toEqual([true, false]);
    expect(parsed.dataset?.table?.columns[1]?.enabled).toBe(false);
  });

  it('rejects rowsEnabled whose length does not match rows', () => {
    const snapshot = sampleSnapshot();
    snapshot.dataset!.table!.rowsEnabled = [true];

    expect(() => parseSessionSnapshot(structuredClone(snapshot)))
      .toThrow(SessionSnapshotValidationError);
  });

  it('rejects a binding that points at a switched-off column', () => {
    const snapshot = sampleSnapshot();
    snapshot.dataset!.table!.columns[1] = {
      ...snapshot.dataset!.table!.columns[1]!,
      enabled: false,
    };

    expect(() => parseSessionSnapshot(structuredClone(snapshot)))
      .toThrow(SessionSnapshotValidationError);
  });
});

describe('per-test slots in snapshots', () => {
  it('accepts a snapshot saved before testSlots existed', () => {
    const raw = structuredClone(sampleSnapshot()) as unknown as Record<string, unknown>;
    delete raw.testSlots;
    expect(() => parseSessionSnapshot(raw)).not.toThrow();
  });

  it('round-trips a slot with its confirmed revision and settings', () => {
    const snapshot = sampleSnapshot() as SessionSnapshot;
    snapshot.testSlots = {
      'mann-whitney': {
        dataset: snapshot.dataset!,
        confirmedRevision: 3,
        settings: { alpha: 0.1, format: 'wide' },
      },
    };

    const parsed = parseSessionSnapshot(structuredClone(snapshot));
    expect(parsed.testSlots?.['mann-whitney']?.confirmedRevision).toBe(3);
    expect(parsed.testSlots?.['mann-whitney']?.settings).toEqual({ alpha: 0.1, format: 'wide' });
  });

  it('rejects an invalid testSlots snapshot instead of restoring only its dataset', () => {
    const snapshot = sampleSnapshot() as SessionSnapshot;
    snapshot.testSlots = {
      't-student': {
        dataset: snapshot.dataset!,
        confirmedRevision: -1,
        settings: { alpha: 0.1 },
      },
    };

    expect(() => parseSessionSnapshot(snapshot)).toThrow(SessionSnapshotValidationError);
  });

  it('rejects settings that are not plain serializable data', () => {
    const snapshot = sampleSnapshot() as SessionSnapshot;
    snapshot.testSlots = {
      'mann-whitney': {
        dataset: snapshot.dataset!,
        settings: { onDone: (() => undefined) as unknown as string },
      },
    };

    expect(() => parseSessionSnapshot(snapshot)).toThrow(SessionSnapshotValidationError);
  });
});
