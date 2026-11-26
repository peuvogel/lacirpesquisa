import { createContext, useContext, useEffect } from 'react';

/**
 * `hasResults` indica que há resultados calculados na tela: trocar de análise
 * mantém os dados importados, mas pode não manter esses resultados.
 */
export interface AnalysisActivity { rows: number; columns: number; bytes?: number; busy: boolean; hasResults?: boolean }
export function isLargeAnalysis(data?: { rows: number; columns: number; bytes?: number } | null) {
  return !!data && (data.rows >= 10_000 || data.rows * data.columns >= 150_000 || (data.bytes ?? 0) >= 10 * 1024 * 1024);
}
export const AnalysisActivityContext = createContext<((activity: AnalysisActivity | undefined) => void) | undefined>(undefined);
export function useReportAnalysisActivity({ rows, columns, bytes, busy, hasResults = false }: AnalysisActivity) {
  const report = useContext(AnalysisActivityContext);
  useEffect(() => { report?.({ rows, columns, bytes, busy, hasResults }); return () => report?.(undefined); }, [report, rows, columns, bytes, busy, hasResults]);
}
