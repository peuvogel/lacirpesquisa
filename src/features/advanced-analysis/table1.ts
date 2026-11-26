/**
 * Tabela 1 automática: características da amostra por grupo de comparação.
 *
 * - Numéricas: média (DP) e mediana [P25–P75]; Mann–Whitney (2 grupos, aproximação normal com
 *   correção para empates) ou Kruskal–Wallis (3+ grupos).
 * - Categóricas: n (%) por coluna; qui-quadrado de Pearson, ou Fisher exato em tabelas 2 × 2 com
 *   frequência esperada < 5.
 * - Com dois grupos: diferença média padronizada (DMP), |DMP| < 0,1 costuma indicar equilíbrio.
 * - Ausentes são contados por variável (cada variável usa as observações disponíveis).
 */
import { runMannWhitney } from '@/features/tests/mann-whitney/mannWhitneyEngine';
import { kruskalWallis, runChiSquareIndependence } from '@/shared/stats/statsEngine';
import { categoricalCell, isMissing, numericCell, type DatasetTable } from './dataset';
import type { AnalysisRecipe, CohortSummary } from './recipe';
import { passesFilter } from './rowFilter';
import { fisherExact2x2 } from './fisherExact';

export interface Table1Variable { name: string; kind: 'numeric' | 'categorical' }
type Cell = string | number | null;

const MAX_LEVELS = 30;
const fmt = (value: number, digits = 1) => value.toLocaleString('pt-BR', { minimumFractionDigits: digits, maximumFractionDigits: digits });
const count = (value: number) => value.toLocaleString('pt-BR');
const pct = (n: number, d: number) => d ? `${count(n)} (${fmt(100 * n / d)}%)` : '—';

function quantile(sorted: number[], p: number) {
  const index = (sorted.length - 1) * p;
  const low = Math.floor(index);
  return sorted[low]! + (sorted[Math.ceil(index)]! - sorted[low]!) * (index - low);
}
function moments(values: number[]) {
  const mean = values.reduce((a, b) => a + b, 0) / values.length;
  const variance = values.length > 1 ? values.reduce((a, b) => a + (b - mean) ** 2, 0) / (values.length - 1) : 0;
  return { mean, sd: Math.sqrt(variance) };
}
function digitsFor(values: number[]) {
  return values.every(Number.isInteger) && values.some((value) => Math.abs(value) >= 10) ? 1 : 2;
}
function smdContinuous(a: number[], b: number[]) {
  if (a.length < 2 || b.length < 2) return null;
  const ma = moments(a);
  const mb = moments(b);
  const pooled = Math.sqrt((ma.sd ** 2 + mb.sd ** 2) / 2);
  return pooled > 0 ? (ma.mean - mb.mean) / pooled : null;
}
function smdProportion(p1: number, p2: number) {
  const pooled = Math.sqrt((p1 * (1 - p1) + p2 * (1 - p2)) / 2);
  return pooled > 0 ? (p1 - p2) / pooled : null;
}
const smdText = (value: number | null) => value === null || !Number.isFinite(value) ? '—' : fmt(value, 2);

export function buildTable1(recipe: AnalysisRecipe, data: DatasetTable, fingerprint: string) {
  if (recipe.fingerprint !== fingerprint) throw new Error('Confirme o vínculo da receita com a base atual.');
  const plan = recipe.summary!;
  const variables = plan.variables ?? [];
  if (!variables.length) throw new Error('Escolha ao menos uma variável para a Tabela 1.');
  const position = (name: string) => {
    const i = data.columns.findIndex((column) => column.name === name);
    if (i < 0) throw new Error(`A coluna “${name}” não foi encontrada na base.`);
    return i;
  };
  const groupIndex = plan.group ? position(plan.group) : undefined;
  const filters = recipe.filters.map((filter) => ({ i: position(filter.column), filter }));
  const terms = variables.map((variable) => ({ ...variable, i: position(variable.name) }));
  const cohort: CohortSummary = {
    imported: data.rows.length + (data.prefiltered ?? 0), empty: data.emptyRows, filtered: data.prefiltered ?? 0,
    missing: 0, analyzed: 0, events: null,
  };
  const groups = new Map<string, string[][]>();
  const accepted: string[][] = [];
  const filterCounts = filters.map(() => 0);
  let missingGroup = 0;
  for (const row of data.rows) {
    const failed = filters.findIndex(({ i, filter }) => !passesFilter(row[i], filter, data.columns[i]));
    if (failed >= 0) { cohort.filtered += 1; filterCounts[failed] += 1; continue; }
    if (groupIndex !== undefined && isMissing(row[groupIndex])) { cohort.missing += 1; missingGroup += 1; continue; }
    const key = groupIndex === undefined ? 'Total' : categoricalCell(row[groupIndex], data.columns[groupIndex]);
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key)!.push(row);
    accepted.push(row);
    cohort.analyzed += 1;
  }
  cohort.attrition = { filters: filterCounts, missing: missingGroup && plan.group ? [{ column: plan.group, excluded: missingGroup }] : [] };
  if (!cohort.analyzed) throw new Error('Não há observações após aplicar os filtros.');
  const sorted = [...groups].sort(([a], [b]) => a.localeCompare(b, 'pt-BR', { numeric: true }));
  if (groupIndex !== undefined && sorted.length > 12) throw new Error('A Tabela 1 aceita até 12 grupos de comparação. Agrupe as categorias ou escolha outra coluna.');
  const compare = groupIndex !== undefined && sorted.length >= 2;
  const two = compare && sorted.length === 2;
  const total = accepted.length;
  const columns = ['Característica', 'Medida ou categoria', `Total (n = ${count(total)})`,
    ...(compare ? sorted.map(([name, rows]) => `${name} (n = ${count(rows.length)})`) : []),
    ...(compare ? ['p', 'Teste'] : []), ...(two ? ['DMP'] : [])];
  const pad = (cells: Cell[]) => [...cells, ...(compare ? [null, ''] : []), ...(two ? [''] : [])].slice(0, columns.length);
  const rows: Cell[][] = [];
  const warnings: string[] = [];
  rows.push(['Observações', 'n (%)', pct(total, total), ...(compare ? sorted.map(([, r]) => pct(r.length, total)) : []),
    ...(compare ? [null, ''] : []), ...(two ? [''] : [])]);

  for (const term of terms) {
    const column = data.columns[term.i];
    if (term.kind === 'numeric') {
      const all: number[] = [];
      const perGroup = sorted.map(([, groupRows]) => {
        const values: number[] = [];
        let missing = 0;
        for (const row of groupRows) {
          const value = isMissing(row[term.i]) ? null : numericCell(row[term.i]);
          if (value === null) missing += 1; else values.push(value);
        }
        all.push(...values);
        return { values, missing };
      });
      if (!all.length) { warnings.push(`“${term.name}” não tem valores numéricos válidos.`); continue; }
      const digits = digitsFor(all);
      const describeMean = (values: number[]) => { if (!values.length) return '—'; const m = moments(values); return `${fmt(m.mean, digits)} (${fmt(m.sd, digits)})`; };
      const describeMedian = (values: number[]) => {
        if (!values.length) return '—';
        const s = [...values].sort((a, b) => a - b);
        return `${fmt(quantile(s, 0.5), digits)} [${fmt(quantile(s, 0.25), digits)}–${fmt(quantile(s, 0.75), digits)}]`;
      };
      let p: number | null = null;
      let test = '';
      if (compare && perGroup.filter(({ values }) => values.length).length >= 2) {
        try {
          if (two) {
            p = runMannWhitney(perGroup[0]!.values, perGroup[1]!.values, { method: 'asymptotic', continuityCorrection: true }).pValue;
            test = 'Mann–Whitney';
          } else {
            p = kruskalWallis(Object.fromEntries(sorted.map(([name], i) => [name, perGroup[i]!.values]))).p;
            test = 'Kruskal–Wallis';
          }
          if (!Number.isFinite(p)) p = null;
        } catch { p = null; test = 'Sem variação'; }
      }
      const missingTotal = perGroup.reduce((sum, { missing }) => sum + missing, 0);
      rows.push([term.name, 'Média (DP)', describeMean(all), ...(compare ? perGroup.map(({ values }) => describeMean(values)) : []),
        ...(compare ? [p, test] : []), ...(two ? [smdText(smdContinuous(perGroup[0]!.values, perGroup[1]!.values))] : [])]);
      rows.push(pad(['', 'Mediana [P25–P75]', describeMedian(all), ...(compare ? perGroup.map(({ values }) => describeMedian(values)) : [])]));
      if (missingTotal) rows.push(pad(['', 'Ausente, n (%)', pct(missingTotal, total), ...(compare ? perGroup.map(({ missing }, i) => pct(missing, sorted[i]![1].length)) : [])]));
      continue;
    }
    const perGroup = sorted.map(([, groupRows]) => {
      const counts = new Map<string, number>();
      let missing = 0;
      for (const row of groupRows) {
        if (isMissing(row[term.i])) { missing += 1; continue; }
        const level = categoricalCell(row[term.i], column);
        counts.set(level, (counts.get(level) ?? 0) + 1);
      }
      return { counts, missing, valid: groupRows.length - missing };
    });
    const levels = [...new Set(perGroup.flatMap(({ counts }) => [...counts.keys()]))].sort((a, b) => a.localeCompare(b, 'pt-BR', { numeric: true }));
    if (!levels.length) { warnings.push(`“${term.name}” não tem valores válidos.`); continue; }
    if (levels.length > MAX_LEVELS) { warnings.push(`“${term.name}” tem ${levels.length} categorias; a Tabela 1 mostra variáveis com até ${MAX_LEVELS}.`); continue; }
    const binary01 = levels.length <= 2 && levels.every((level) => level === '0' || level === '1');
    const shown = binary01 ? ['1'] : levels;
    const totalValid = perGroup.reduce((sum, { valid }) => sum + valid, 0);
    const totalCount = (level: string) => perGroup.reduce((sum, { counts }) => sum + (counts.get(level) ?? 0), 0);
    let p: number | null = null;
    let test = '';
    if (compare && levels.length >= 2) {
      const matrix = perGroup.map(({ counts }) => levels.map((level) => counts.get(level) ?? 0));
      const usable = matrix.filter((row) => row.some((value) => value > 0));
      if (usable.length >= 2) {
        try {
          const chi = runChiSquareIndependence(usable);
          if (usable.length === 2 && levels.length === 2 && chi.expected.some((row) => row.some((value) => value < 5))) {
            p = fisherExact2x2(usable[0]![0]!, usable[0]![1]!, usable[1]![0]!, usable[1]![1]!);
            test = 'Fisher exato';
          } else {
            p = chi.p;
            test = 'Qui-quadrado';
            if (chi.expected.some((row) => row.some((value) => value < 5))) test = 'Qui-quadrado (esperadas < 5)';
          }
          if (!Number.isFinite(p)) p = null;
        } catch { p = null; test = 'Sem variação'; }
      }
    }
    const header = binary01 ? `${term.name} = 1` : term.name;
    shown.forEach((level, index) => {
      const groupCells = compare ? perGroup.map(({ counts, valid }) => pct(counts.get(level) ?? 0, valid)) : [];
      const smd = two ? smdText(smdProportion(
        perGroup[0]!.valid ? (perGroup[0]!.counts.get(level) ?? 0) / perGroup[0]!.valid : 0,
        perGroup[1]!.valid ? (perGroup[1]!.counts.get(level) ?? 0) / perGroup[1]!.valid : 0,
      )) : '';
      rows.push([index === 0 ? header : '', binary01 ? 'n (%)' : level, pct(totalCount(level), totalValid), ...groupCells,
        ...(compare ? [index === 0 ? p : null, index === 0 ? test : ''] : []), ...(two ? [smd] : [])]);
    });
    const missingTotal = perGroup.reduce((sum, { missing }) => sum + missing, 0);
    if (missingTotal) rows.push(pad(['', 'Ausente, n (%)', pct(missingTotal, total), ...(compare ? perGroup.map(({ missing }, i) => pct(missing, sorted[i]![1].length)) : [])]));
  }
  const title = compare ? `Tabela 1 — Características segundo ${plan.group}` : 'Tabela 1 — Características da amostra';
  const notes = 'Numéricas: média (DP) e mediana [P25–P75]. Categóricas: n (% da coluna, entre os valores preenchidos). '
    + (compare ? 'p: Mann–Whitney ou Kruskal–Wallis para numéricas; qui-quadrado ou Fisher exato (2 × 2 com esperadas < 5) para categóricas. ' : '')
    + (two ? 'DMP: diferença média padronizada do primeiro grupo em relação ao segundo; |DMP| < 0,1 sugere equilíbrio. ' : '')
    + 'Cada variável usa as observações com valor preenchido.';
  return { table: { title, columns, rows }, notes, warnings, cohort, accepted };
}
