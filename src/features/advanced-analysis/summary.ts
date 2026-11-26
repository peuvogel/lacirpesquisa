import type { FigureDataset } from '@/shared/charts/descriptiveChart';
import { findWorldLocationColumn } from '@/geo/worldLocations';
import {
  detectFigureTimeColumn,
  normalizeFigureTimeLabel,
} from '@/shared/charts/figureAutoDetect';
import { contingencyFigures, descriptiveFigures, figure, type FigureObservation, type StatisticalFigure } from '@/shared/charts/statisticalFigures';
import { figureContext } from './figures';
import { runMannWhitney, type MannWhitneyOptions } from '@/features/tests/mann-whitney/mannWhitneyEngine';
import { dunnPostHoc, kruskalWallis, runChiSquareIndependence, statsEngine } from '@/shared/stats/statsEngine';
import { encodeBinaryOutcome } from './binaryOutcome';
import { categoricalCell, isMissing, numericCell, type DatasetTable } from './dataset';
import { runLoess } from './loess';
import type { CoefficientResult } from './models';
import { estimateMatchedATT, fitPropensity, type HospitalOutcome, type PropensityCovariate, type PropensityHospital } from './propensity';
import type { AnalysisRecipe, CohortSummary } from './recipe';
import { passesFilter } from './rowFilter';
import { computeMoranGlobalZScore, fitConcentration, fitMoran, type MoranGlobalInference, type SpatialAdjacency } from './spatial';
import { fisherExact2x2 } from './fisherExact';
import { buildTable1, type Table1Variable } from './table1';
import { detectTerritoryColumn, detectTerritoryFromValues, normalizeHealthRegionCode, normalizeMunicipioCode, type TerritoryLevel } from '@/geo/territory/territory';

export { fisherExact2x2 } from './fisherExact';

export const SUMMARY_METHODS = {
  describe: 'Resumo por grupo',
  prais: 'Tendência Prais–Winsten',
  spearman: 'Correlação de Spearman',
  concentration: 'Concentração e curva de Lorenz',
  moran: 'Moran global e local',
  propensity: 'Pareamento por escore de propensão',
  loess: 'LOESS e bootstrap por unidade',
  fisher: 'Teste exato de Fisher (2 × 2)',
  'chi-square': 'Qui-quadrado de independência',
  kruskal: 'Kruskal–Wallis',
  'mann-whitney': 'Mann–Whitney',
  table1: 'Tabela 1 por grupo',
};

export interface SummaryPlan {
  method: keyof typeof SUMMARY_METHODS;
  group?: string;
  x?: string;
  denominator?: string;
  multiplier?: number;
  scale?: 'original';
  time?: string;
  target?: string;
  anchorYear?: number;
  span?: number;
  replicates?: number;
  seed?: number;
  adjacency?: SpatialAdjacency;
  permutations?: number;
  baseline?: PropensityCovariate[];
  mannWhitney?: MannWhitneyOptions;
  /** Variáveis descritas na Tabela 1 (método `table1`). */
  variables?: Table1Variable[];
}

export interface MoranDiagnosticsData {
  outcomeLabel: string;
  grain: string;
  version: string;
  unitCount: number;
  permutations: number;
  globalI: number | null;
  expectedI: number | null;
  pPermutation: number | null;
  zScore: number | null;
  variance: number | null;
  regime: MoranGlobalInference['regime'] | null;
  meanZ: number | null;
  sdZ: number | null;
  meanLag: number | null;
  sdLag: number | null;
  points: Array<{
    id: string;
    value: number;
    z: number;
    lag: number;
    localI: number | null;
    quadrant: 'HH' | 'LL' | 'HL' | 'LH' | null;
    pValue: number | null;
    pAdjustedBh: number | null;
  }>;
}

type TableCell = string | number | null;
export interface SummaryResult extends CoefficientResult {
  tabulation: {
    tables: Array<{ title: string; columns: string[]; rows: TableCell[][] }>;
    /** Nota de rodapé metodológica (ex.: Tabela 1). */
    notes?: string;
    curve?: { xLabel: string; yLabel: string; points: Array<{ x: number; y: number | null }> };
    moran?: MoranDiagnosticsData;
  };
}

interface Observation {
  y: number;
  x?: number;
  group: string;
  denominator?: number;
  time?: number;
  visual?: { x?: number; group?: string; time?: string; uf?: string; country?: string; territory?: string; territoryLevel?: TerritoryLevel };
}

function quantile(values: number[], p: number) {
  const index = (values.length - 1) * p;
  const low = Math.floor(index);
  return values[low] + (values[Math.ceil(index)] - values[low]) * (index - low);
}

function prepareSummaryData(recipe: AnalysisRecipe, data: DatasetTable, fingerprint: string) {
  if (recipe.fingerprint !== fingerprint) throw new Error('Confirme o vínculo da receita com a base atual.');
  const plan = recipe.summary!;
  const { method } = plan;
  function index(name: string) {
    const i = data.columns.findIndex((column) => column.name === name);
    if (i < 0) throw new Error(`A coluna “${name}” não foi encontrada na base.`);
    return i;
  }
  const visualColumns = Object.fromEntries(Object.entries(recipe.figures ?? {}).filter(([, value]) => !!value).map(([role, name]) => [role, index(name)]));
  const detectedTime =
    visualColumns.time === undefined && !plan.time && method !== 'prais'
      ? detectFigureTimeColumn(data.columns, data.rows, new Set([recipe.outcome]))
      : undefined;
  if (detectedTime && visualColumns.time === undefined) {
    visualColumns.time = detectedTime.index;
  }
  const autoTimeName = detectedTime?.name;
  const countryIndex = findWorldLocationColumn(data.columns, data.rows);
  const ufIndex = data.columns.findIndex(({ geography }) => geography?.kind === 'uf');
  const territoryColumn = detectTerritoryColumn(data.columns, data.rows);
  const normalizeTerritory = territoryColumn?.level === 'regiao-saude' ? normalizeHealthRegionCode : normalizeMunicipioCode;
  const yIndex = index(recipe.outcome);
  const xIndex = plan.x ? index(plan.x) : undefined;
  const groupIndex = plan.group ? index(plan.group) : undefined;
  const denominatorIndex = plan.denominator ? index(plan.denominator) : undefined;
  const timeIndex = plan.time ? index(plan.time) : undefined;
  const filters = recipe.filters.map((filter) => ({ i: index(filter.column), filter }));
  const acceptedRows: string[][] = [];
  const groups = new Map<string, Observation[]>();
  const binaryRows: Array<{ observation: Observation; raw: string }> = [];
  const binary = method === 'fisher' || method === 'chi-square';
  const spatial: Array<{ id: string; value: number | null }> = [];
  const hospitals: PropensityHospital[] = [];
  const outcomes: HospitalOutcome[] = [];
  const baseline = plan.baseline?.map((covariate) => ({ covariate, i: index(covariate.name) })) ?? [];
  const cohort: CohortSummary = {
    imported: data.rows.length + (data.prefiltered ?? 0), empty: data.emptyRows, filtered: data.prefiltered ?? 0,
    missing: 0, analyzed: 0, events: null,
  };
  const required = [method === 'propensity' ? undefined : yIndex, xIndex, groupIndex, denominatorIndex, timeIndex, ...baseline.map(({ i }) => i)]
    .filter((value) => value !== undefined);
  function numeric(row: string[], i: number) {
    const value = numericCell(row[i]);
    if (value === null) throw new Error(`A coluna “${data.columns[i].name}” requer valores numéricos.`);
    return value;
  }
  const filterCounts = filters.map(() => 0);
  const missingCounts = new Map<number, number>();
  cohort.attrition = { filters: filterCounts, missing: [] };
  for (const row of data.rows) {
    const failed = filters.findIndex(({ i, filter }) => !passesFilter(row[i], filter, data.columns[i]));
    if (failed >= 0) {
      cohort.filtered += 1;
      filterCounts[failed] += 1;
      continue;
    }
    const absent = required.find((i) => isMissing(row[i]));
    if (absent !== undefined) missingCounts.set(absent, (missingCounts.get(absent) ?? 0) + 1);
    if (absent !== undefined) {
      if (method === 'moran' && !isMissing(row[groupIndex!])) spatial.push({ id: row[groupIndex!].trim(), value: null });
      cohort.missing += 1;
      continue;
    }
    acceptedRows.push(row);
    const group = groupIndex === undefined ? 'Total' : categoricalCell(row[groupIndex], data.columns[groupIndex]);
    if (method === 'propensity') {
      const treated = numeric(row, xIndex!);
      if (treated !== 0 && treated !== 1) throw new Error('A exposição hospitalar deve ser 0 ou 1.');
      hospitals.push({ id: group, treated, baseline: Object.fromEntries(baseline.map(({ covariate, i }) => [covariate.name, numeric(row, i)])) });
      outcomes.push({ id: group, value: isMissing(row[yIndex]) ? null : numeric(row, yIndex) });
      cohort.analyzed += 1;
      continue;
    }
    const y = binary ? 0 : numeric(row, yIndex);
    if (method === 'moran') spatial.push({ id: group, value: y });
    const denominator = denominatorIndex === undefined ? undefined : numeric(row, denominatorIndex);
    if (denominator !== undefined && (denominator <= 0 || y < 0)) throw new Error('A taxa requer denominador positivo e numerador não negativo.');
    const observation = { y, denominator, group, x: xIndex === undefined ? undefined : numeric(row, xIndex),
      time: timeIndex === undefined ? undefined : numeric(row, timeIndex),
      visual: {
        uf: ufIndex < 0 ? undefined : row[ufIndex], country: countryIndex < 0 ? undefined : row[countryIndex],
        territory: territoryColumn ? normalizeTerritory(row[territoryColumn.index]) ?? undefined : undefined,
        territoryLevel: territoryColumn?.level,
        group: visualColumns.group === undefined ? undefined : isMissing(row[visualColumns.group]) ? 'Sem informação' : categoricalCell(row[visualColumns.group], data.columns[visualColumns.group]),
        x: visualColumns.x === undefined ? undefined : numericCell(row[visualColumns.x]) ?? undefined,
        time: visualColumns.time === undefined ? undefined : normalizeFigureTimeLabel(row[visualColumns.time]),
      },
    };
    if (binary) binaryRows.push({ observation, raw: row[yIndex] });
    if (!groups.has(group)) groups.set(group, []);
    groups.get(group)!.push(observation);
    cohort.analyzed += 1;
  }
  cohort.attrition.missing = [...missingCounts].map(([i, excluded]) => ({ column: data.columns[i].name, excluded }));
  if (binary) encodeBinaryOutcome(binaryRows.map(({ raw }) => raw), recipe.eventValue).forEach((value, i) => { binaryRows[i].observation.y = value; });
  if (!cohort.analyzed) throw new Error('Não há observações completas após aplicar os filtros.');
  const sorted = [...groups].sort(([a], [b]) => a.localeCompare(b, 'pt-BR', { numeric: true }));
  return {
    plan, method, groups, sorted, binary, spatial, hospitals, outcomes, cohort, denominatorIndex, autoTimeName, acceptedRows,
  };
}

/**
 * Validates summary preconditions against the filtered dataset without running
 * expensive bootstrap replicates or spatial permutations.
 */
export function preflightSummary(recipe: AnalysisRecipe, data: DatasetTable, fingerprint: string): void {
  if (recipe.summary?.method === 'table1') { buildTable1(recipe, data, fingerprint); return; }
  const { plan, method, groups, sorted, spatial, hospitals, outcomes } = prepareSummaryData(recipe, data, fingerprint);
  if (method === 'kruskal') {
    const test = kruskalWallis(Object.fromEntries(sorted.map(([key, rows]) => [key, rows.map(({ y }) => y)])));
    if (!Number.isFinite(test.p)) throw new Error('Kruskal–Wallis requer pelo menos dois grupos e variação no desfecho.');
    return;
  }
  if (method === 'mann-whitney') {
    if (sorted.length !== 2) throw new Error('Mann–Whitney requer dois grupos.');
    runMannWhitney(sorted[0][1].map(({ y }) => y), sorted[1][1].map(({ y }) => y), plan.mannWhitney);
    return;
  }
  if (method === 'fisher' || method === 'chi-square') {
    if (method === 'fisher' && sorted.length !== 2) throw new Error('Fisher 2 × 2 requer dois grupos.');
    const counts = sorted.map(([, rows]) => {
      if (rows.some(({ y }) => y !== 0 && y !== 1)) throw new Error('Informe um desfecho binário 0/1.');
      const events = rows.reduce((sum, { y }) => sum + y, 0);
      return [events, rows.length - events];
    });
    if (method === 'fisher') fisherExact2x2(counts[0][0], counts[0][1], counts[1][0], counts[1][1]);
    else runChiSquareIndependence(counts);
    return;
  }
  if (method === 'concentration') {
    const rows = [...groups.values()].flat();
    if (plan.group && groups.size !== rows.length) throw new Error('Use uma linha por unidade geográfica ou institucional.');
    fitConcentration(rows.map(({ y }) => y));
    return;
  }
  if (method === 'moran') {
    fitMoran(spatial, plan.adjacency!, { seed: plan.seed, permutations: 0 });
    return;
  }
  if (method === 'propensity') {
    const design = fitPropensity({ covariates: plan.baseline!, hospitals });
    estimateMatchedATT(design, outcomes);
    return;
  }
  if (method === 'loess') {
    const snapshot = sorted.map(([key, rows]) => {
      if (new Set(rows.map(({ time }) => time)).size !== rows.length) throw new Error('O LOESS requer uma linha por unidade e ano.');
      const ordered = [...rows].sort((a, b) => Math.abs(a.time! - plan.anchorYear!) - Math.abs(b.time! - plan.anchorYear!) || b.time! - a.time!);
      return { key, year: ordered[0].time!, x: ordered[0].x!, y: ordered[0].y };
    });
    if (snapshot.length < 10 || snapshot.length > 300) throw new Error('O LOESS com bootstrap requer de 10 a 300 unidades independentes.');
    const target = snapshot.find(({ key }) => key === plan.target);
    if (!target) throw new Error('A entidade usada para o contraste está ausente da amostra.');
    if (new Set(snapshot.map(({ x }) => x)).size < 2) throw new Error('Variedade de exposições insuficiente para ajustar o LOESS.');
  }
}

function summarizeMoments(values: readonly number[]): { mean: number; sd: number } | null {
  if (!values.length) return null;
  const mean = values.reduce((sum, v) => sum + v, 0) / values.length;
  const variance = values.reduce((sum, v) => sum + (v - mean) * (v - mean), 0) / values.length;
  return { mean, sd: Math.sqrt(variance) };
}

export function summarizeDataset(recipe: AnalysisRecipe, data: DatasetTable, fingerprint: string, sourceName = 'Base local') {
  if (recipe.summary?.method === 'table1') {
    const built = buildTable1(recipe, data, fingerprint);
    const result: SummaryResult = { coefficients: [], covariance: [], confidenceCritical: 0, warnings: built.warnings,
      tabulation: { tables: [built.table], notes: built.notes } };
    const figureData: FigureDataset = {
      headers: data.columns.map(({ name }) => name), rows: built.accepted, name: sourceName, version: fingerprint,
      kinds: data.columns.map(({ kind }) => kind === 'numeric' ? 'numeric' : kind === 'date' ? 'time' : 'category'),
      scope: 'Base após filtros e exclusão de observações sem grupo.',
    };
    return { result, cohort: built.cohort, figures: [] as StatisticalFigure[], figureData };
  }
  const { plan, method, groups, sorted, binary, spatial, hospitals, outcomes, cohort, denominatorIndex, autoTimeName, acceptedRows } =
    prepareSummaryData(recipe, data, fingerprint);
  const context = figureContext(recipe, sourceName);
  const all = () => [...groups.values()].flat();
  const tables: SummaryResult['tabulation']['tables'] = [];
  let curve: SummaryResult['tabulation']['curve'];
  let moran: MoranDiagnosticsData | undefined;
  const warnings: string[] = [];
  const extraFigures: StatisticalFigure[] = [];
  let selectedFigureRows: FigureObservation[] | undefined;
  const measure = ({ denominator, y }: Observation) => denominator === undefined ? y : y / denominator * (plan.multiplier ?? 1);
  if (method === 'describe' || method === 'kruskal' || method === 'mann-whitney') {
    tables.push({ title: 'Distribuição por grupo', columns: ['Grupo', 'N', 'Soma', 'Mediana', 'P25', 'P75',
      ...(denominatorIndex === undefined ? [] : ['Denominador total', `Taxa por ${plan.multiplier ?? 1}`])],
    rows: sorted.map(([key, rows]) => {
      const values = rows.map(({ y }) => y).sort((a, b) => a - b);
      const sum = values.reduce((total, y) => total + y, 0);
      const totalDenominator = rows.reduce((total, { denominator }) => total + (denominator ?? 0), 0);
      return [key, values.length, sum, quantile(values, 0.5), quantile(values, 0.25), quantile(values, 0.75),
        ...(totalDenominator ? [totalDenominator, sum / totalDenominator * (plan.multiplier ?? 1)] : [])];
    }) });
    if (method === 'kruskal') {
      const test = kruskalWallis(Object.fromEntries(sorted.map(([key, rows]) => [key, rows.map(({ y }) => y)])));
      if (!Number.isFinite(test.p)) throw new Error('Kruskal–Wallis requer pelo menos dois grupos e variação no desfecho.');
      tables.push({ title: 'Kruskal–Wallis', columns: ['H', 'GL', 'p'], rows: [[test.h, test.df, test.p]] });
      const comparisons = dunnPostHoc(Object.fromEntries(sorted.map(([key, rows]) => [key, rows.map(({ y }) => y)])));
      tables.push({ title: 'Dunn com ajuste de Holm', columns: ['Primeiro grupo', 'Segundo grupo', 'z', 'p ajustado'],
        rows: comparisons.sort((a, b) => a.pAdj - b.pAdj).map((test) => [test.groupA, test.groupB, test.statistic, test.pAdj]) });
    }
    if (method === 'mann-whitney') {
      if (sorted.length !== 2) throw new Error('Mann–Whitney requer dois grupos.');
      const test = runMannWhitney(sorted[0][1].map(({ y }) => y), sorted[1][1].map(({ y }) => y), plan.mannWhitney);
      tables.push({ title: 'Mann–Whitney', columns: ['U (primeiro grupo)', 'p', 'Método', 'Correlação bisserial por postos'],
        rows: [[test.u1, test.pValue, test.method === 'exact' ? 'Exato' : 'Normal com correção para empates', test.rankBiserial]] });
      tables.push({ title: 'Diagnóstico dos postos', columns: ['Empates', 'Correção para empates', 'Correção de continuidade', 'Probabilidade de superioridade'],
        rows: [[test.tieDiagnostics.hasTies ? 'Sim' : 'Não', test.tieDiagnostics.tieCorrection,
          test.tieDiagnostics.continuityCorrectionApplied ? 'Aplicada' : 'Não aplicada', test.probabilityOfSuperiority]] });
      if (test.fallbackReason) warnings.push(test.fallbackReason === 'ties'
        ? 'A aproximação normal foi usada porque a amostra contém empates.'
        : 'A aproximação normal foi usada porque o tamanho da amostra excede o limite do cálculo exato.');
    }
  } else if (method === 'fisher' || method === 'chi-square') {
    if (method === 'fisher' && sorted.length !== 2) throw new Error('Fisher 2 × 2 requer dois grupos.');
    const counts = sorted.map(([, rows]) => {
      if (rows.some(({ y }) => y !== 0 && y !== 1)) throw new Error('Informe um desfecho binário 0/1.');
      const events = rows.reduce((sum, { y }) => sum + y, 0);
      return [events, rows.length - events];
    });
    cohort.events = counts.reduce((sum, [event]) => sum + event, 0);
    extraFigures.push(...contingencyFigures(context, counts, sorted.map(([name]) => name),
      [recipe.eventValue ?? 'Evento', 'Sem evento'], [plan.group!, recipe.outcome]));
    tables.push({ title: 'Contingência', columns: ['Grupo', 'Evento', 'Sem evento', 'Evento (%)'],
      rows: counts.map(([events, nonevents], i) => [sorted[i][0], events, nonevents, 100 * events / (events + nonevents)]) });
    if (method === 'fisher') {
      tables.push({ title: 'Fisher bilateral', columns: ['p exato'],
        rows: [[fisherExact2x2(counts[0][0], counts[0][1], counts[1][0], counts[1][1])]] });
    } else {
      const test = runChiSquareIndependence(counts);
      if (test.expected.some((row) => row.some((value) => value < 5))) warnings.push('Há células com frequência esperada menor que 5. Verifique a aproximação do teste.');
      tables.push({ title: 'Qui-quadrado de Pearson', columns: ['Qui-quadrado', 'GL', 'p'], rows: [[test.chi2, test.df, test.p]] });
      tables.push({ title: 'Diagnóstico da contingência', columns: ['V de Cramér', 'Células esperadas abaixo de 5', 'Células abaixo de 5 (%)'],
        rows: [[test.cramersV, test.cellsBelow5, test.pctBelow5]] });
    }
  } else if (method === 'spearman') {
    tables.push({ title: 'Spearman', columns: ['Grupo', 'N', 'ρ', 'p aproximado'], rows: sorted.map(([key, rows]) => {
      const test = statsEngine.spearman(rows.map(({ x }) => x!), rows.map(measure));
      return [key, rows.length, Number.isFinite(test.coef) ? test.coef : null, Number.isFinite(test.p) ? test.p : null];
    }) });
  } else if (method === 'prais') {
    tables.push({ title: 'Prais–Winsten', columns: ['Grupo', 'Períodos', 'Início', 'Fim', 'ρ',
      plan.scale === 'original' ? 'Mudança por período' : 'Variação por período (%)', 'IC95% inferior', 'IC95% superior', 'p', 'Situação'],
    rows: sorted.map(([key, rows]) => {
      rows.sort((a, b) => a.x! - b.x!);
      const time = rows.map(({ x }) => x!);
      const values = rows.map(measure);
      const base = [key, rows.length, time[0], time.at(-1)!];
      const unsuitable = time.length < 3 || time.some((value, i) => !Number.isInteger(value) || (i > 0 && value - time[i - 1] !== 1))
        || (plan.scale !== 'original' && values.some((value) => value <= 0));
      if (unsuitable) return [...base, null, null, null, null, null, 'Requer períodos anuais consecutivos e valores positivos na escala log'];
      const fit = statsEngine.praisWinsten(time.map((value) => value - time[0]), values, plan.scale ?? 'log');
      const [low, high] = plan.scale === 'original' ? fit.ciAbsoluteChange : fit.ciApc;
      const effect = plan.scale === 'original' ? fit.absoluteChange : fit.apc;
      if (![fit.rho, effect, low, high, fit.p].every(Number.isFinite)) return [...base, null, null, null, null, null, 'Variação residual insuficiente'];
      return [...base, fit.rho, effect, low, high, fit.p, fit.p < (recipe.alpha ?? 0.05) ? (fit.beta > 0 ? 'crescente' : 'decrescente') : 'estacionária'];
    }) });
    const notEstimated = tables[0].rows.filter((row) => row[4] === null).length;
    if (notEstimated) warnings.push(`${notEstimated} série(s) sem estimativa de tendência. A tabela indica o motivo por grupo.`);
  } else if (method === 'concentration') {
    const rows = all();
    if (plan.group && groups.size !== rows.length) throw new Error('Use uma linha por unidade geográfica ou institucional.');
    const result = fitConcentration(rows.map(({ y }) => y));
    tables.push({ title: 'Concentração entre unidades', columns: ['Unidades', 'Total', 'Gini', 'HHI (0–1)'],
      rows: [[result.unitCount, result.total, result.gini, result.hhi]] });
    curve = { xLabel: 'Fração acumulada das unidades', yLabel: 'Fração acumulada da oferta',
      points: result.lorenz.map(({ unitShare, valueShare }) => ({ x: unitShare, y: valueShare })) };
  } else if (method === 'moran') {
    const fit = fitMoran(spatial, plan.adjacency!, { seed: plan.seed, permutations: plan.permutations });
    cohort.analyzed = fit.local.length;
    cohort.excludedSpatial = spatial.filter(({ value }) => value !== null).length - cohort.analyzed;
    selectedFigureRows = fit.local.map(({ id, value }) => ({ group: id, y: value }));
    warnings.push(...fit.warnings);
    tables.push({ title: `Moran global · ${fit.grain} · ${fit.version}`, columns: ['Unidades', 'I de Moran', 'I esperado', 'p por permutação', 'Permutações'],
      rows: [[fit.local.length, fit.global.statistic, fit.global.expected, fit.global.pValue, fit.permutations]] });
    tables.push({ title: 'Moran local', columns: ['Unidade', 'Valor', 'Vizinhos', 'I local', 'p', 'p ajustado (BH)', 'Quadrante'],
      rows: fit.local.map((row) => [row.id, row.value, row.neighborCount, row.statistic, row.pValue, row.pAdjustedBh, row.quadrant]) });
    tables.push({ title: 'Cobertura geográfica', columns: ['Unidade', 'Situação'], rows: [
      ...fit.isolates.map((id) => [id, 'Sem vizinhos na amostra']),
      ...fit.missingGeometry.map((id) => [id, 'Código ausente da vizinhança']),
      ...fit.missingValues.map((id) => [id, 'Valor ausente']),
      ...fit.geometryWithoutObservations.map((id) => [id, 'Geometria sem observação']),
    ] });
    curve = { xLabel: 'Valor padronizado', yLabel: 'Valor médio dos vizinhos', points: fit.local.flatMap((row) =>
      row.standardizedValue === null ? [] : [{ x: row.standardizedValue, y: row.spatialLag }]) };
    const globalZ = computeMoranGlobalZScore(fit);
    const points = fit.local.flatMap((row) =>
      row.standardizedValue === null || row.spatialLag === null
        ? []
        : [{
            id: row.id,
            value: row.value,
            z: row.standardizedValue,
            lag: row.spatialLag,
            localI: row.statistic,
            quadrant: row.quadrant,
            pValue: row.pValue,
            pAdjustedBh: row.pAdjustedBh,
          }],
    );
    const lisaLevel = detectTerritoryFromValues(plan.group, fit.local.map(({ id }) => id));
    if (lisaLevel) {
      const alpha = recipe.alpha ?? 0.05;
      const legend = [
        { label: 'Alto-alto (agrupamento de valores altos)', color: '#c2410c' },
        { label: 'Baixo-baixo (agrupamento de valores baixos)', color: '#1d4ed8' },
        { label: 'Alto-baixo (valor alto entre vizinhos baixos)', color: '#fb923c' },
        { label: 'Baixo-alto (valor baixo entre vizinhos altos)', color: '#60a5fa' },
        { label: `Não significativo (p ajustado ≥ ${alpha.toLocaleString('pt-BR')})`, color: '#e2e8f0' },
      ];
      const quadrantIndex = { HH: 0, LL: 1, HL: 2, LH: 3 } as const;
      const normalize = lisaLevel === 'municipio' ? normalizeMunicipioCode : normalizeHealthRegionCode;
      extraFigures.push(figure(context, 'moran-lisa-map', 'brazilTerritoryMap', 'Mapa de agrupamentos locais (LISA)', fit.local.length, {
        descricao: 'Cada unidade recebe a cor do seu quadrante no Moran local quando o p ajustado por Benjamini–Hochberg fica abaixo de α.',
        exemplo: 'Uma mancha laranja-escura indica unidades com valores altos cercadas por vizinhas também altas.',
        xLabel: lisaLevel === 'municipio' ? 'Município (IBGE)' : 'Região de Saúde', yLabel: 'Quadrante do Moran local',
        territoryLevel: lisaLevel, categoricalLegend: legend,
        series: [{ name: 'Quadrantes', data: fit.local.flatMap((row) => {
          const code = normalize(row.id);
          if (!code) return [];
          const significant = row.pAdjustedBh !== null && row.pAdjustedBh < alpha && row.quadrant;
          const entry = significant ? legend[quadrantIndex[row.quadrant as keyof typeof quadrantIndex]] : legend[4];
          return [{ x: code, y: row.value, label: entry.label, color: entry.color }];
        }) }],
        dados_origem: [recipe.outcome, plan.group].filter((value): value is string => !!value),
        nota_metodologica: `${fit.grain} · ${fit.version}. ${fit.permutations} permutações condicionais; p ajustado por Benjamini–Hochberg. Unidades em cinza-claro não formam agrupamento significativo ou não têm vizinhos na amostra.`,
      }));
    }
    const zMoments = summarizeMoments(points.map((pt) => pt.z));
    const lagMoments = summarizeMoments(points.map((pt) => pt.lag));
    moran = {
      outcomeLabel: recipe.outcome,
      grain: fit.grain,
      version: fit.version,
      unitCount: fit.local.length,
      permutations: fit.permutations,
      globalI: fit.global.statistic,
      expectedI: fit.global.expected,
      pPermutation: fit.global.pValue,
      zScore: globalZ?.zScore ?? null,
      variance: globalZ?.variance ?? null,
      regime: globalZ?.regime ?? null,
      meanZ: zMoments?.mean ?? null,
      sdZ: zMoments?.sd ?? null,
      meanLag: lagMoments?.mean ?? null,
      sdLag: lagMoments?.sd ?? null,
      points,
    };
  } else if (method === 'propensity') {
    const design = fitPropensity({ covariates: plan.baseline!, hospitals });
    const att = estimateMatchedATT(design, outcomes);
    warnings.push(...att.warnings);
    cohort.excludedMatching = cohort.analyzed - 2 * att.pairs.length;
    cohort.analyzed = 2 * att.pairs.length;
    selectedFigureRows = att.pairs.flatMap((pair) => [
      { group: 'Exposto', y: pair.treatedOutcome }, { group: 'Controle', y: pair.controlOutcome },
    ]);
    extraFigures.push(figure(context, 'propensity-balance', 'dumbbell', 'Balanceamento antes e depois', hospitals.length, {
      descricao: 'Liga a diferença padronizada antes do pareamento à diferença depois do pareamento.',
      exemplo: 'Um par que vai de 0,5 para 0,1 indica que os grupos ficaram mais parecidos naquela característica.',
      xLabel: 'Diferença padronizada', yLabel: 'Covariável', horizontal: true, reference: 0,
      series: [{ name: 'Antes → depois', data: design.balance.filter(({ before, after }) => before !== null && after !== null)
        .map(({ name, before, after }) => ({ x: name, y: [before!, after!] })) }],
      dados_origem: plan.baseline!.map(({ name }) => name), nota_metodologica: 'Diferenças padronizadas com o denominador pré-pareamento fixo.',
    }));
    extraFigures.push(figure(context, 'propensity-overlap', 'scatter', 'Sobreposição dos escores', hospitals.length, {
      descricao: 'Mostra os escores dos hospitais expostos e controles antes do pareamento.',
      exemplo: 'Uma faixa com pontos dos dois grupos indica hospitais com escores semelhantes disponíveis para comparação.',
      xLabel: 'Escore de propensão', yLabel: 'Exposição (0 ou 1)',
      series: [0, 1].map((treated) => ({ name: treated ? 'Exposto' : 'Controle',
        data: design.hospitals.filter((row) => row.treated === treated).map((row) => ({ x: row.score, y: row.treated, label: row.id })) })),
      dados_origem: [plan.x!, ...plan.baseline!.map(({ name }) => name)],
    }));
    tables.push({ title: 'Diferença média entre hospitais pareados', columns: ['Pares', 'Média nos expostos', 'Média nos controles', 'Diferença (ATT)', 'IC95% inferior', 'IC95% superior', 'p'],
      rows: [[att.pairs.length, att.treatedMean, att.controlMean, att.estimate, att.ci95?.[0] ?? null, att.ci95?.[1] ?? null, att.p]] });
    tables.push({ title: 'Balanceamento de covariáveis', columns: ['Covariável', 'Diferença padronizada antes', 'Diferença padronizada depois'],
      rows: design.balance.map(({ name, before, after }) => [name, before, after]) });
    tables.push({ title: 'Cobertura do pareamento', columns: ['Hospitais expostos', 'Hospitais controle', 'Fora do suporte', 'Sem par no suporte', 'Caliper (logit)'],
      rows: [[design.diagnostics.treated, design.diagnostics.controls, design.diagnostics.outsideSupport.length,
        design.diagnostics.unmatchedInSupport.length, design.caliper]] });
    tables.push({ title: 'Pares hospitalares', columns: ['Exposto', 'Controle', 'Distância (logit)', 'Desfecho no exposto', 'Desfecho no controle', 'Diferença'],
      rows: att.pairs.map((pair) => [pair.treatedId, pair.controlId, pair.distance, pair.treatedOutcome, pair.controlOutcome, pair.difference]) });
  } else {
    let discarded = 0;
    const snapshot = sorted.map(([key, rows]) => {
      if (new Set(rows.map(({ time }) => time)).size !== rows.length) throw new Error('O LOESS requer uma linha por unidade e ano.');
      rows.sort((a, b) => Math.abs(a.time! - plan.anchorYear!) - Math.abs(b.time! - plan.anchorYear!) || b.time! - a.time!);
      discarded += rows.length - 1;
      return { key, year: rows[0].time!, x: rows[0].x!, y: rows[0].y };
    });
    cohort.filtered += discarded;
    cohort.analyzed = snapshot.length;
    const target = snapshot.find(({ key }) => key === plan.target);
    if (!target) throw new Error('A entidade usada para o contraste está ausente da amostra.');
    const loess = runLoess(snapshot, target, plan.span!, plan.replicates!, plan.seed!);
    selectedFigureRows = snapshot.map(({ x, y, key, year }) => ({ x, y, group: key, time: String(year) }));
    tables.push({ title: 'Resíduo do LOESS linear local', columns: ['Unidade', 'Ano', 'Observado', 'Ajustado', 'Resíduo', 'Resíduo / RMSE', 'IC95% inferior', 'IC95% superior', 'Bootstrap válido'],
      rows: [[target.key, target.year, target.y, loess.fitted, loess.residual, loess.standardized, ...loess.interval, loess.successful]] });
    tables.push({ title: 'Amostra por unidade', columns: ['Unidade', 'Ano', plan.x!, recipe.outcome], rows: snapshot.map(({ key, year, x, y }) => [key, year, x, y]) });
    curve = { xLabel: plan.x!, yLabel: recipe.outcome, points: loess.fittedCurve };
  }
  const observedRows = selectedFigureRows ?? all().map((row) => ({
    y: row.y, uf: row.visual?.uf, country: row.visual?.country, x: row.visual?.x ?? row.x, group: row.visual?.group ?? (plan.group ? row.group : undefined),
    territory: row.visual?.territory, territoryLevel: row.visual?.territory ? row.visual.territoryLevel : undefined,
    time: row.visual?.time ?? (method === 'prais' ? String(row.x) : row.time === undefined ? undefined : String(row.time)),
    denominator: row.denominator,
  }));
  if (curve && method !== 'moran') {
    extraFigures.push(figure(context, 'summary-curve', 'line',
      method === 'concentration' ? 'Curva de Lorenz' : 'Curva LOESS e observações', cohort.analyzed, {
        descricao: method === 'concentration'
          ? 'Mostra quanto da oferta está acumulado ao ordenar as unidades da menor para a maior.'
          : 'Mostra a curva ajustada e os valores observados nas unidades selecionadas.',
        exemplo: method === 'concentration'
          ? 'O ponto 0,8 e 0,4 indica que 80% das unidades acumulam 40% da oferta.'
          : 'Um país acima da linha tem valor observado maior que o ajustado para sua exposição.',
        xLabel: curve.xLabel, yLabel: curve.yLabel,
        series: [
          { name: 'Curva', data: curve.points },
          ...(method === 'concentration' ? [{ name: 'Distribuição igual', data: [{ x: 0, y: 0 }, { x: 1, y: 1 }] }] : []),
          ...(method === 'loess' ? [{ name: 'Unidades observadas', type: 'scatter' as const, data: observedRows.map(({ x, y, group }) => ({ x: x!, y, label: group })) }] : []),
        ], dados_origem: [recipe.outcome, plan.group, plan.x].filter((value): value is string => !!value),
      }));
  }
  const figures = [...extraFigures, ...descriptiveFigures(context, observedRows, {
    outcome: recipe.outcome, x: recipe.figures?.x ?? (method === 'prais' ? undefined : plan.x), group: recipe.figures?.group ?? (method === 'propensity' ? plan.x : plan.group),
    time: recipe.figures?.time ?? (method === 'prais' ? plan.x : plan.time ?? autoTimeName),
    measure: plan.denominator ? 'rate' : binary ? 'percent' : 'mean', multiplier: plan.multiplier,
  })];
  const result: SummaryResult = { coefficients: [], covariance: [], confidenceCritical: 0, warnings, tabulation: { tables, curve, ...(moran ? { moran } : {}) } };
  const figureData: FigureDataset = {
    headers: data.columns.map(({ name }) => name), rows: acceptedRows, name: sourceName, version: fingerprint,
    kinds: data.columns.map(({ kind }) => kind === 'numeric' ? 'numeric' : kind === 'date' ? 'time' : 'category'),
    scope: 'Base após filtros e exclusão inicial de dados ausentes. Procedimentos de pareamento ou seleção espacial podem usar uma subamostra adicional.',
  };
  return { result, cohort, figures, figureData };
}
