import type { DatasetColumn } from '@/features/advanced-analysis/dataset';
import { normalizeHeaderToken } from '@/shared/data-input/parseTabular';
import { parseTimeToken } from '@/features/tests/advanced/components/geoCoverage';

/** Bounded distinct values for metadata inference; never used as analysis observations. */
export function createStudyContextProjection(columns: readonly DatasetColumn[]) {
  const selected = columns.filter(({ name, kind, geography }) => kind === 'date' || geography?.kind === 'uf'
    || /\b(uf|estado|state|pais|country|continent|continente|municipio|cidade|grupo|group|sexo|sex|genero|gender|braco|arm|tratamento|treatment|categoria|category|regiao|region|ano|year|mes|month|data|date|competencia|compet|periodo|period)\b/.test(normalizeHeaderToken(name)));
  const values = selected.map(() => new Set<string>());
  const bounds = selected.map(() => ({ min: Infinity, max: -Infinity, first: '', last: '', years: new Map<number, string>() }));
  return {
    columns: selected,
    add(rows: readonly (readonly string[])[]) {
      for (const row of rows) selected.forEach((column, index) => {
        const raw = row[index]?.trim(); if (!raw) return;
        if (values[index].size < 256) values[index].add(raw);
        if (column.kind !== 'date' && !/\b(ano|year|mes|month|data|date|competencia|compet|periodo|period)\b/.test(normalizeHeaderToken(column.name))) return;
        const time = parseTimeToken(raw); if (!time) return;
        const bound = bounds[index];
        if (time.sortKey < bound.min) { bound.min = time.sortKey; bound.first = raw; }
        if (time.sortKey > bound.max) { bound.max = time.sortKey; bound.last = raw; }
        bound.years.set(Math.floor(time.sortKey / 10000), raw);
      });
    },
    rows() {
      const distinct = values.map((items, index) => [...new Set([...items, bounds[index].first, bounds[index].last, ...bounds[index].years.values()])].filter(Boolean));
      const length = distinct.reduce((maximum, items) => Math.max(maximum, items.length), 0);
      return Array.from({ length }, (_, row) => distinct.map((items) => items[row] ?? ''));
    },
  };
}
