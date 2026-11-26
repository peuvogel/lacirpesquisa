import { createContext, useContext } from 'react';
import { fmtP } from '@/shared/format';
import { parseAlpha } from './alpha';
import type { StatisticalFigure } from '@/shared/charts/statisticalFigures';

export const SignificanceContext = createContext(0.05);
export const AnalysisAuditContext = createContext<unknown>(undefined);
export const PreparedFiguresContext = createContext<StatisticalFigure[] | undefined>(undefined);
export function isSignificant(p: unknown, alpha: number): boolean {
  return typeof p === 'number' && Number.isFinite(p) && p >= 0 && p <= 1 && p < parseAlpha(alpha);
}
export function isPColumn(header: string): boolean {
  return /^(p(?:$|\b|[_-])|pr\s*\(|pvalue|pvalor)/i.test(header.trim());
}
export function PValue({ value, alpha: supplied }: { value: number | null | undefined; alpha?: number }) {
  const inherited = useContext(SignificanceContext);
  const alpha = supplied ?? inherited;
  const significant = isSignificant(value, alpha);
  return <span className={significant ? 'font-bold text-emerald-700 dark:text-emerald-400' : undefined}
    data-significant={significant ? 'true' : undefined}
    title={typeof value === 'number' && Number.isFinite(value) ? `p = ${value}; α = ${alpha}${significant ? ' · significativo' : ''}` : undefined}>
    {value == null ? '—' : fmtP(value)}
  </span>;
}
