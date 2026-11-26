import { TABULAR_OPTIONS as binomialNegativaOptions } from '@/features/tests/binomial-negativa/binomialNegativaConfig';
import { TABULAR_OPTIONS as correlacaoOptions } from '@/features/tests/correlacao/correlacaoConfig';
import { TABULAR_OPTIONS as kruskalOptions } from '@/features/tests/kruskal-dunn/kruskalConfig';
import { TABULAR_OPTIONS as logisticaOptions } from '@/features/tests/logistica/logisticaConfig';
import { getMannWhitneyTabularOptions } from '@/features/tests/mann-whitney/mannWhitneyConfig';
import { TABULAR_OPTIONS as poissonOptions } from '@/features/tests/poisson/poissonConfig';
import { TABULAR_OPTIONS as praisOptions } from '@/features/tests/prais-winsten/praisConfig';
import { TABULAR_OPTIONS as quiQuadradoOptions } from '@/features/tests/qui-quadrado/quiQuadradoConfig';
import type { TestId } from '@/features/tests/registry';
import type { AdvancedHandoffBindings } from '@/features/tests/advanced/modules/types';
import { deriveRecognizedColumnsFromDocument } from '@/shared/data-input/analysisTable';
import { deriveRecognizedColumnsFromTabular } from '@/shared/data-input/recognizedColumnsFromTabular';
import { enabledRows, isColumnActive, type TableDocument } from '@/shared/data-input/tableDocument';
import type { TabularInputOptions } from '@/shared/data-input/types';
import type { SessionDataset } from '@/shared/session/StatisticsSessionProvider';

export interface ActiveDatasetTable {
  headers: string[];
  rows: string[][];
}

export interface BasicToAdvancedTransfer {
  table: ActiveDatasetTable;
  bindings?: AdvancedHandoffBindings;
}

/**
 * Extracts active (non-ignored, enabled) columns and enabled rows from a session
 * dataset, honoring any column/row edits made in the basic preview table.
 */
export function extractActiveDatasetTable(dataset: SessionDataset): ActiveDatasetTable {
  const doc = dataset.table;
  if (!doc) {
    return {
      headers: [...dataset.headers],
      rows: dataset.rows.map((row) => [...row]),
    };
  }
  const activeIndices = doc.columns
    .map((column, index) => (isColumnActive(column) ? index : -1))
    .filter((index) => index >= 0);

  return {
    headers: activeIndices.map((index) => doc.columns[index]!.name),
    rows: enabledRows(doc).map((row) => activeIndices.map((index) => row[index] ?? '')),
  };
}

function resolveRecognized(
  testId: TestId,
  options: TabularInputOptions,
  doc: TableDocument | undefined,
  fallbackTable: ActiveDatasetTable,
): Record<string, number> {
  return doc
    ? deriveRecognizedColumnsFromDocument(doc, testId, options)
    : deriveRecognizedColumnsFromTabular(fallbackTable.headers, fallbackTable.rows, options);
}

function resolveActiveColumn(
  index: number | undefined,
  doc: TableDocument | undefined,
  fallbackTable: ActiveDatasetTable,
): { name: string; kind: 'numeric' | 'categorical' } | undefined {
  if (index === undefined || index < 0) return undefined;
  if (doc) {
    const col = doc.columns[index];
    if (!col || !isColumnActive(col)) return undefined;
    return { name: col.name, kind: col.type === 'categorica' ? 'categorical' : 'numeric' };
  }
  const name = fallbackTable.headers[index];
  return name ? { name, kind: 'numeric' } : undefined;
}

/**
 * Converts a basic test's active table and role mappings into an advanced-analysis
 * handoff payload, reshaping wide Mann–Whitney tables to tidy long format when needed.
 */
export function buildBasicToAdvancedHandoff(
  testId: TestId,
  dataset: SessionDataset,
  settings?: Record<string, unknown>,
): BasicToAdvancedTransfer {
  const table = extractActiveDatasetTable(dataset);
  const doc = dataset.table;

  if (testId === 'poisson' || testId === 'binomial-negativa') {
    const options = testId === 'poisson' ? poissonOptions : binomialNegativaOptions;
    const recognized = resolveRecognized(testId, options, doc, table);
    const outcome = resolveActiveColumn(recognized.contagem, doc, table);
    const predictor = resolveActiveColumn(recognized.preditor, doc, table);
    const offset = resolveActiveColumn(recognized.offset_exposure, doc, table);
    return {
      table,
      bindings: {
        outcome: outcome?.name,
        offset: offset?.name,
        predictors: predictor ? [{ column: predictor.name, kind: predictor.kind, role: 'exposure' }] : undefined,
      },
    };
  }

  if (testId === 'logistica') {
    const recognized = resolveRecognized(testId, logisticaOptions, doc, table);
    const outcome = resolveActiveColumn(recognized.desfecho_binario, doc, table);
    const predictor = resolveActiveColumn(recognized.preditor, doc, table);
    return {
      table,
      bindings: {
        outcome: outcome?.name,
        predictors: predictor ? [{ column: predictor.name, kind: predictor.kind, role: 'exposure' }] : undefined,
      },
    };
  }

  if (testId === 'qui-quadrado') {
    const recognized = resolveRecognized(testId, quiQuadradoOptions, doc, table);
    const outcome = resolveActiveColumn(recognized.categoria_b, doc, table);
    const group = resolveActiveColumn(recognized.categoria_a, doc, table);
    return {
      table,
      bindings: {
        outcome: outcome?.name,
        group: group?.name,
      },
    };
  }

  if (testId === 'kruskal-dunn') {
    const recognized = resolveRecognized(testId, kruskalOptions, doc, table);
    const outcome = resolveActiveColumn(recognized.desfecho, doc, table);
    const group = resolveActiveColumn(recognized.grupo, doc, table);
    return {
      table,
      bindings: {
        outcome: outcome?.name,
        group: group?.name,
      },
    };
  }

  if (testId === 'correlacao') {
    const recognized = resolveRecognized(testId, correlacaoOptions, doc, table);
    const outcome = resolveActiveColumn(recognized.variavel_y, doc, table);
    const x = resolveActiveColumn(recognized.variavel_x, doc, table);
    const group = resolveActiveColumn(recognized.id, doc, table);
    return {
      table,
      bindings: {
        outcome: outcome?.name,
        x: x?.name,
        group: group?.name,
      },
    };
  }

  if (testId === 'prais-winsten') {
    const recognized = resolveRecognized(testId, praisOptions, doc, table);
    const outcome = resolveActiveColumn(recognized.variavel_y, doc, table);
    const x = resolveActiveColumn(recognized.tempo, doc, table);
    const group = resolveActiveColumn(recognized.id, doc, table);
    return {
      table,
      bindings: {
        outcome: outcome?.name,
        x: x?.name,
        group: group?.name,
      },
    };
  }

  if (testId === 'mann-whitney') {
    const format = settings?.format === 'wide' ? 'wide' : settings?.format === 'long' ? 'long' : undefined;
    const longRec = resolveRecognized(testId, getMannWhitneyTabularOptions('long'), doc, table);
    const longOutcome = resolveActiveColumn(longRec.desfecho, doc, table);
    const longGroup = resolveActiveColumn(longRec.grupo, doc, table);

    if (format !== 'wide' && longOutcome && longGroup) {
      return {
        table,
        bindings: {
          outcome: longOutcome.name,
          group: longGroup.name,
        },
      };
    }

    const wideRec = resolveRecognized(testId, getMannWhitneyTabularOptions('wide'), doc, table);
    const activeNumericColumns = doc
      ? doc.columns
          .map((col, idx) => ({ col, idx }))
          .filter(({ col }) => isColumnActive(col) && col.type === 'numerica')
          .map(({ col }) => ({ name: col.name, kind: 'numeric' as const }))
      : table.headers.map((name) => ({ name, kind: 'numeric' as const }));
    const colA = resolveActiveColumn(wideRec.grupo_a, doc, table)
      ?? (format === 'wide' ? activeNumericColumns[0] : undefined);
    const colB = resolveActiveColumn(wideRec.grupo_b, doc, table)
      ?? (format === 'wide' ? activeNumericColumns.find((c) => c.name !== (colA?.name ?? '')) : undefined);
    if (colA && colB && colA.name !== colB.name) {
      const posA = table.headers.indexOf(colA.name);
      const posB = table.headers.indexOf(colB.name);
      if (posA >= 0 && posB >= 0) {
        const meltedRows: string[][] = [];
        for (const row of table.rows) {
          const valA = (row[posA] ?? '').trim();
          if (valA !== '') meltedRows.push([valA, colA.name]);
        }
        for (const row of table.rows) {
          const valB = (row[posB] ?? '').trim();
          if (valB !== '') meltedRows.push([valB, colB.name]);
        }
        if (meltedRows.length > 0) {
          return {
            table: {
              headers: ['desfecho', 'grupo'],
              rows: meltedRows,
            },
            bindings: {
              outcome: 'desfecho',
              group: 'grupo',
            },
          };
        }
      }
    }
  }

  return { table };
}
