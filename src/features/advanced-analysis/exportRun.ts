import type { AnalysisRun } from './recipe';

export function csvCell(value: string | number): string {
  if (typeof value === 'number') return String(value);
  const safe = /^\s*[=+@\-\t\r\n]/.test(value) ? `'${value}` : value;
  return `"${safe.replace(/"/g, '""')}"`;
}

export function buildResultsCsv(run: AnalysisRun): string {
  const native = run.recipe.model === 'linear' && !run.recipe.outcomeLog;
  const header = ['Termo', 'Beta', 'Erro-padrão', 'IC95% inferior (beta)', 'IC95% superior (beta)', ...(native ? [] : ['Exp(beta)', 'IC95% inferior (razão)', 'IC95% superior (razão)']), 'p'];
  const basisTerms = new Set([...(run.splines?.flatMap(({ terms }) => terms) ?? []), ...(run.distributedLag?.terms ?? [])]);
  const rows = run.result.coefficients.map(({ term, beta, se, ci95, p }) => [
    term, beta, se, ...ci95, ...(native ? [] : basisTerms.has(term) ? ['', '', ''] : [Math.exp(beta), ...ci95.map((limit) => Math.exp(limit))]), p,
  ]);
  return [header, ...rows].map((row) => row.map(csvCell).join(',')).join('\r\n');
}

export function downloadText(filename: string, text: string, mime: string) {
  const url = URL.createObjectURL(new Blob([text], { type: mime }));
  const link = document.createElement('a');
  link.download = filename;
  link.href = url;
  link.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 1_000);
}
