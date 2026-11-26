import { deriveRecognizedColumnsFromDocument } from '@/shared/data-input/analysisTable';
import { enabledRows, type TableDocument } from '@/shared/data-input/tableDocument';
import type { TabularInputOptions } from '@/shared/data-input/types';
import type { LiveValidationItem } from './LiveValidationAlert';

export interface BasicLoadedInput {
  headers: string[];
  rows: string[][];
  recognizedColumns: Record<string, number>;
}

export interface LiveTableResolution {
  headers: string[];
  rows: string[][];
  recognizedColumns: Record<string, number>;
  requiredMappingsComplete: boolean;
  explicitlyWrongType: boolean;
}

/**
 * Resolves the exact active headers, enabled rows, and role bindings used at
 * confirmation time so live config validation matches engine execution 1:1.
 */
export function resolveLiveTableInput(
  loadedInput: BasicLoadedInput,
  document: TableDocument | undefined,
  testId: string | undefined,
  tabularOptions: TabularInputOptions,
): LiveTableResolution {
  const headers = document ? document.columns.map((column) => column.name) : loadedInput.headers;
  const rows = document ? enabledRows(document) : loadedInput.rows;
  const recognizedColumns = document && testId
    ? deriveRecognizedColumnsFromDocument(document, testId, tabularOptions)
    : loadedInput.recognizedColumns;

  const requiredKeys = tabularOptions.requiredKeys ?? [];
  const numericKeys = tabularOptions.numericKeys ?? [];
  const temporalKeys = tabularOptions.temporalKeys ?? [];

  const requiredMappingsComplete = requiredKeys.every((key) => recognizedColumns[key] !== undefined);
  const explicitlyWrongType = Boolean(
    document
    && Object.entries(recognizedColumns).some(([role, index]) => {
      const col = document.columns[index];
      if (!col?.explicitType) return false;
      if (numericKeys.includes(role) && col.type !== 'numerica') return true;
      if (temporalKeys.includes(role) && col.type !== 'tempo') return true;
      return false;
    }),
  );

  return {
    headers,
    rows,
    recognizedColumns,
    requiredMappingsComplete,
    explicitlyWrongType,
  };
}

export function errorsToValidationItems(messages: readonly string[], prefix = 'live'): LiveValidationItem[] {
  return messages.map((message, index) => ({
    code: `${prefix}-${index}`,
    severity: 'error',
    message,
  }));
}

