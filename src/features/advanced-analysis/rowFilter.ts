import { categoricalCell, numericCell, type DatasetColumn } from './dataset';

export type RowFilter = { column: string } & (
  { equals: string } | { oneOf: string[] } | { greaterThan: number } | { atLeast: number } | { atMost: number }
);

export function passesFilter(raw: string, filter: RowFilter, column?: Pick<DatasetColumn, 'geography'>): boolean {
  if ('equals' in filter) return categoricalCell(raw, column) === categoricalCell(filter.equals, column);
  if ('oneOf' in filter) {
    if (!column?.geography) return filter.oneOf.includes(raw.trim());
    const value = categoricalCell(raw, column);
    return filter.oneOf.some((choice) => value === categoricalCell(choice, column));
  }
  const value = numericCell(raw);
  if (value === null) return false;
  if ('greaterThan' in filter) return value > filter.greaterThan;
  if ('atLeast' in filter) return value >= filter.atLeast;
  return value <= filter.atMost;
}
