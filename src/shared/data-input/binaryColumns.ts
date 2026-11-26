import { parseNumber } from './legacyAdapters';
import type { TabularInputOptions } from './types';

/**
 * Papéis que só aceitam dois valores:
 * - `binary`: desfecho binário — 0/1 numérico (com os dois presentes) ou
 *   exatamente dois rótulos (ex.: sim/não), como exige a regressão logística;
 * - `two-groups`: exatamente dois grupos distintos, de qualquer tipo.
 */
export type TwoLevelRule = 'binary' | 'two-groups';

export function twoLevelRule(options: TabularInputOptions | undefined, role: string): TwoLevelRule | undefined {
  if (options?.binaryKeys?.includes(role)) return 'binary';
  if (options?.twoGroupKeys?.includes(role)) return 'two-groups';
  return undefined;
}

/**
 * Por que a coluna não serve para um papel de dois níveis, ou `undefined` se
 * serve. Para assim que encontra um terceiro valor, então é barato em bases
 * grandes. Células vazias não contam (os motores as ignoram).
 */
export function twoLevelIssue(
  rows: readonly (readonly string[])[],
  columnIndex: number,
  rule: TwoLevelRule,
): string | undefined {
  const distinct = new Set<string>();
  let allNumeric = true;
  for (const row of rows) {
    const value = String(row[columnIndex] ?? '').trim();
    if (!value) continue;
    if (allNumeric && parseNumber(value) === null) allNumeric = false;
    distinct.add(value);
    if (distinct.size > 2) return 'mais de dois valores';
  }
  if (distinct.size < 2) return distinct.size === 0 ? 'sem valores' : 'um só valor';
  if (rule === 'binary' && allNumeric) {
    const numbers = new Set([...distinct].map((value) => parseNumber(value)));
    if (!numbers.has(0) || !numbers.has(1)) return 'não é 0/1';
  }
  return undefined;
}

/** Índices das colunas que não servem para o papel, com o motivo. */
export function incompatibleTwoLevelColumns(
  rows: readonly (readonly string[])[],
  columnCount: number,
  rule: TwoLevelRule,
): Map<number, string> {
  const result = new Map<number, string>();
  for (let index = 0; index < columnCount; index += 1) {
    const issue = twoLevelIssue(rows, index, rule);
    if (issue) result.set(index, issue);
  }
  return result;
}
