import { legacyStats, parseNumber } from './legacyAdapters';
import { matchStructuredPositionFallback, matchTabularColumns } from './parseTabular';
import {
  enabledRowEntries,
  enabledRows,
  isColumnActive,
  resolveBindings,
  type TableDocument,
} from './tableDocument';
import { isSupportedTemporalToken } from './temporalPeriods';
import { twoLevelIssue, twoLevelRule } from './binaryColumns';
import type { TabularInputOptions } from './types';

export interface TableValiditySummary {
  valid: number;
  incomplete: number[];
  invalid: number[];
}

export interface TableValidityOptions {
  /** Independent wide samples may contribute one valid group value per row. */
  allowPartialRequiredRows?: boolean;
}

function valueMatchesRole(
  value: string,
  key: string,
  numericKeys: readonly string[],
  temporalKeys: readonly string[],
): boolean {
  if (!value.trim()) return false;
  if (temporalKeys.includes(key)) return isSupportedTemporalToken(value);
  if (numericKeys.includes(key)) return parseNumber(value) !== null;
  return true;
}

/**
 * Produces existing engine indexes from stable bindings. Missing bindings are
 * suggested directly from column names and position fallback; cells are never
 * serialized and parsed again during an internal handoff.
 */
export function deriveRecognizedColumnsFromDocument(
  document: TableDocument,
  testId: string,
  options: TabularInputOptions,
): Record<string, number> {
  const bound = resolveBindings(document, testId);
  const requiredKeys = options.requiredKeys ?? [];
  const aliases = options.aliases ?? {};
  const matched = matchTabularColumns(document.columns.map((column) => column.name), aliases, requiredKeys);
  // Um único conjunto de exclusão cobre tanto o tipo 'ignorar' quanto o
  // interruptor de coluna — a coluna continua nas linhas (senão todo índice
  // posicional dos engines deslocaria), só não é reconhecida.
  const ignoredIndexes = new Set(
    document.columns
      .map((column, index) => ({ column, index }))
      .filter(({ column }) => !isColumnActive(column))
      .map(({ index }) => index),
  );
  const manuallyBoundRoles = new Set(Object.keys(document.bindings[testId] ?? {}));
  const manuallyBoundIndexes = new Set(Object.values(bound));
  const recognized: Record<string, number> = {
    ...Object.fromEntries(
      Object.entries(matched.recognizedColumns)
        .filter(([key, column]) => (
          !ignoredIndexes.has(column.index)
          && !manuallyBoundRoles.has(key)
          && !manuallyBoundIndexes.has(column.index)
        ))
        .map(([key, column]) => [key, column.index]),
    ),
    ...bound,
  };

  const rows = enabledRows(document);
  // Papéis de dois níveis (desfecho binário, dois grupos) nunca recebem por
  // sugestão uma coluna que não sirva: melhor deixar sem vínculo do que
  // "reconhecer" uma coluna de 5 regiões e só falhar na hora de analisar.
  const fitsRole = (key: string, index: number) => {
    const rule = twoLevelRule(options, key);
    return !rule || !twoLevelIssue(rows, index, rule);
  };
  Object.entries(recognized).forEach(([key, index]) => {
    if (!manuallyBoundRoles.has(key) && !fitsRole(key, index)) delete recognized[key];
  });

  const positional = matchStructuredPositionFallback(
    document.columns.map((column) => column.name),
    rows,
    options,
    legacyStats,
  );
  Object.entries(positional).forEach(([key, column]) => {
    const index = column.index;
    const usedByAnotherRole = Object.entries(recognized)
      .some(([role, usedIndex]) => role !== key && usedIndex === index);
    if (
      recognized[key] === undefined
      && !manuallyBoundRoles.has(key)
      && index < document.columns.length
      && !ignoredIndexes.has(index)
      && !usedByAnotherRole
      && fitsRole(key, index)
    ) {
      recognized[key] = index;
    }
  });

  // Sem sugestão pelo nome ou pela posição: se só uma coluna livre serve ao
  // papel de dois níveis, ela é a escolha óbvia.
  [...(options.binaryKeys ?? []), ...(options.twoGroupKeys ?? [])].forEach((key) => {
    if (recognized[key] !== undefined || manuallyBoundRoles.has(key)) return;
    const used = new Set(Object.values(recognized));
    const candidates = document.columns
      .map((_, index) => index)
      .filter((index) => !ignoredIndexes.has(index) && !used.has(index) && fitsRole(key, index));
    if (candidates.length === 1) recognized[key] = candidates[0]!;
  });

  const knownKeys = new Set([
    ...Object.keys(aliases),
    ...requiredKeys,
    ...(options.numericKeys ?? []),
    ...(options.temporalKeys ?? []),
  ]);
  return Object.fromEntries(Object.entries(recognized).filter(([key, index]) => (
    knownKeys.has(key)
    && index >= 0
    && index < document.columns.length
    && !ignoredIndexes.has(index)
  )));
}

/** Reports current editable-table rows for the roles this test actually uses. */
export function tableValiditySummary(
  document: TableDocument,
  testId: string,
  requiredKeys: readonly string[],
  numericKeys: readonly string[] = [],
  resolved?: Record<string, number>,
  temporalKeys: readonly string[] = [],
  options: TableValidityOptions = {},
): TableValiditySummary {
  const bindings = resolved ?? resolveBindings(document, testId);
  const validRows: number[] = [];
  const incomplete: number[] = [];
  const invalid: number[] = [];

  // Linhas desligadas não são contadas, mas as demais mantêm o número original:
  // essas listas são exibidas ao usuário ("linha 7 incompleta").
  enabledRowEntries(document).forEach(({ row, index }) => {
    const requiredValues = requiredKeys.map((key) => String(row[bindings[key] ?? -1] ?? ''));
    if (options.allowPartialRequiredRows) {
      if (requiredValues.every((value) => !value.trim())) {
        incomplete.push(index + 1);
        return;
      }
      const hasValidRequiredValue = requiredKeys.some((key) => {
        const columnIndex = bindings[key];
        return columnIndex !== undefined && valueMatchesRole(
          String(row[columnIndex] ?? ''),
          key,
          numericKeys,
          temporalKeys,
        );
      });
      if (hasValidRequiredValue) validRows.push(index + 1);
      else invalid.push(index + 1);
      return;
    }

    const missing = requiredValues.some((value) => !value.trim());
    if (missing) {
      incomplete.push(index + 1);
      return;
    }
    const mismatchedRole = [...numericKeys, ...temporalKeys].some((key) => {
      const columnIndex = bindings[key];
      return columnIndex !== undefined && !valueMatchesRole(
        String(row[columnIndex] ?? ''),
        key,
        numericKeys,
        temporalKeys,
      );
    });
    if (mismatchedRole) {
      invalid.push(index + 1);
      return;
    }
    validRows.push(index + 1);
  });
  return { valid: validRows.length, incomplete, invalid };
}
