import diseases from '@/features/catalog/diseases.lista.json';
import type { CidSelection } from './studyContext';

const token = (value: string) => value.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]/g, '');
const codePattern = /\b([A-Z]\d{2})(?:[.,]?(\d{1,2}))?\b(?![.,]?\d)/gi;
export function normalizeCidCode(raw: string): string | undefined {
  const match = /^([A-Z]\d{2})(?:[.,]?(\d{1,2}))?$/i.exec(raw.trim());
  return match ? match[1].toUpperCase() + (match[2] ? `.${match[2]}` : '') : undefined;
}
const numericCode = (code: string) => (code.charCodeAt(0) - 65) * 100_000 + Number(code.slice(1, 3)) * 1000 + Number((code.split('.')[1] ?? '').padEnd(3, '0'));
const catalog = (diseases as Array<{ id: string; label: string; cid?: string | null }>).flatMap((item) =>
  (item.cid ?? '').split(/[,;]/).flatMap((raw) => {
    const parts = raw.trim().split(/\s*[-–—]\s*/);
    const low = normalizeCidCode(parts[0]);
    const high = normalizeCidCode(parts[1] ?? parts[0]);
    if (!low || !high) return [];
    const from = numericCode(low); const to = numericCode(high) + (high.includes('.') ? 0 : 999);
    return [{ ...item, low, high, from, to, width: to - from }];
  })).sort((a, b) => a.width - b.width);

/** Codes remain at their observed specificity. Catalog labels describe the
 * matching Lista Morb group; an unknown subcategory is never invented. */
export function describeCid(code: string): string {
  const normalized = normalizeCidCode(code);
  if (!normalized) return code;
  const n = numericCode(normalized);
  const match = catalog.find(({ from, to }) => n >= from && n <= to);
  return match?.label ?? normalized;
}

export function detectTableCids(headers: readonly string[], rows: readonly (readonly string[])[]) {
  const candidates = headers.flatMap((name, index) => {
    const key = token(name);
    const principal = /^(?:(?:codigo|cod)?cid(?:10)?(?:principal|princ|primario|primaria)|(?:codigo)?cid(?:10)?diagnosticoprincipal|diagprin|diagprinc|diagprincipal|diagnosticoprincipal(?:cid(?:10)?)?|primarydiagnosis|principaldiagnosis|icd(?:10)?(?:principal|primary))$/.test(key);
    const generic = /^(?:cid(?:10)?|(?:codigo|cod)cid(?:10)?|cid(?:10)?(?:codigo|cod)|icd(?:10)?(?:code)?|diagnostico|diagnosis)$/.test(key);
    return principal || generic ? [{ index, principal, name }] : [];
  });
  const columns = candidates.some(({ principal }) => principal) ? candidates.filter(({ principal }) => principal) : candidates;
  if (!columns.length) return { cids: [] as CidSelection[], columns: [] as string[], signature: '' };
  const counts = new Map<string, { count: number; sourceColumn: string }>();
  for (const row of rows) {
    const seen = new Set<string>();
    for (const { index, name } of columns) {
      for (const match of String(row[index] ?? '').matchAll(codePattern)) {
        const code = normalizeCidCode(match[0]);
        if (!code || seen.has(code)) continue;
        seen.add(code);
        const previous = counts.get(code);
        counts.set(code, { count: (previous?.count ?? 0) + 1, sourceColumn: name });
      }
    }
  }
  const cids: CidSelection[] = [...counts].sort(([a], [b]) => a.localeCompare(b)).map(([code, metadata]) => ({ code, label: describeCid(code), origin: 'table', ...metadata }));
  return { cids, columns: columns.map(({ name }) => name), signature: cids.map(({ code, count }) => `${code}:${count}`).join('|') };
}
