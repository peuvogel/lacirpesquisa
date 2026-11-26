import { findWorldLocationColumn } from '@/geo/worldLocations';
import { detectTerritoryColumn, normalizeHealthRegionCode, normalizeMunicipioCode } from '@/geo/territory/territory';
import {
  detectFigureGroupColumn,
  detectFigureTimeColumn,
  normalizeFigureTimeLabel,
} from '@/shared/charts/figureAutoDetect';
import { descriptiveFigures, figure, regressionDiagnosticFigures, type FigureContext, type FigureObservation, type StatisticalFigure } from '@/shared/charts/statisticalFigures';
import { categoricalCell, isMissing, numericCell, type DatasetTable } from './dataset';
import { isBinaryLogistic, usesTrials } from './models';
import { predictorCategory, type AnalysisRecipe, type AnalysisRun } from './recipe';

export interface FigurePlan {
  group?: string;
  x?: string;
  time?: string;
}

export function figureContext(recipe: AnalysisRecipe, source: string): FigureContext {
  return { statistic: recipe.studyId ?? recipe.model, source, version: recipe.fingerprint };
}

export function coefficientFigure(run: AnalysisRun): StatisticalFigure | undefined {
  const basis = new Set([...(run.splines?.flatMap(({ terms }) => terms) ?? []), ...run.distributedLag?.terms ?? []]);
  const coefficients = run.result.coefficients.filter(({ term }) => term !== '(Intercept)' && !basis.has(term));
  if (!coefficients.length) return undefined;
  const ratio = !(run.recipe.model === 'linear' && !run.recipe.outcomeLog);
  const label = run.recipe.model === 'cox' ? 'Hazard ratio' : isBinaryLogistic(run.recipe.model) || usesTrials(run.recipe.model)
    ? 'Odds ratio' : run.recipe.model === 'linear' && !ratio ? 'Diferença ajustada' : 'Razão ajustada';
  return figure(figureContext(run.recipe, run.dataName), 'model-coefficients', 'forest', 'Associações ajustadas e IC95%', run.cohort.analyzed, {
    descricao: 'Cada ponto é uma associação estimada. O segmento mostra o intervalo de confiança de 95%.',
    exemplo: ratio ? 'Um ponto em 1,5 representa uma razão de 1,5. Um intervalo que cruza 1 inclui a ausência de associação.'
      : 'Um ponto em 2 representa duas unidades a mais no desfecho. Um intervalo que cruza 0 inclui a ausência de diferença.',
    xLabel: ratio ? `${label} (escala log)` : label, yLabel: 'Termos do modelo',
    rowLabels: coefficients.map(({ term }) => term), exponentiateX: ratio, reference: 0,
    series: coefficients.map(({ term, beta, ci95 }, index) => ({
      name: term, data: [{ x: ci95[0], y: index }, { x: beta, y: index }, { x: ci95[1], y: index }],
    })),
    dados_origem: run.recipe.predictors.map(({ column }) => column), nota_metodologica: 'Estimativas e intervalos obtidos do modelo ajustado. As unidades e referências constam na receita.',
  });
}

function curveFigure(run: AnalysisRun, id: string, title: string, xLabel: string,
  points: Array<{ x: number; logRatio: number; lower: number; upper: number }>, note: string) {
  return figure(figureContext(run.recipe, run.dataName), id, 'rangeArea', title, run.cohort.analyzed, {
    descricao: 'A linha mostra a associação ajustada ao longo da exposição. A faixa mostra o IC95% pontual.',
    exemplo: 'Onde a linha está acima de zero, a razão estimada é maior que 1 em relação à referência.',
    xLabel, yLabel: 'Log da razão ajustada', reference: 0,
    series: [
      { name: 'IC95%', type: 'rangeArea', data: points.map(({ x, lower, upper }) => ({ x, y: [lower, upper] })) },
      { name: 'Associação', type: 'line', data: points.map(({ x, logRatio }) => ({ x, y: logRatio })) },
    ],
    dados_origem: run.recipe.predictors.map(({ column }) => column), nota_metodologica: note,
  });
}

export function modelFigures(run: AnalysisRun, table: DatasetTable, rows: string[][], y: number[]): StatisticalFigure[] {
  const { recipe } = run;
  const context = figureContext(recipe, run.dataName);
  const role = new Map(table.columns.map(({ name }, index) => [name, index]));
  function value(row: string[], column?: string) {
    return column === undefined ? undefined : row[role.get(column)!];
  }
  const countryIndex = findWorldLocationColumn(table.columns, rows);
  const ufColumn = table.columns.find(({ geography }) => geography?.kind === 'uf')?.name;
  const territoryColumn = detectTerritoryColumn(table.columns, rows);
  const normalizeTerritory = territoryColumn?.level === 'regiao-saude' ? normalizeHealthRegionCode : normalizeMunicipioCode;
  const detectedTime = detectFigureTimeColumn(table.columns, rows, new Set([recipe.outcome]));
  const time = recipe.figures?.time ?? recipe.series?.column ?? detectedTime?.name;
  const group =
    recipe.figures?.group
    ?? recipe.predictors.find(({ kind }) => kind === 'categorical')?.column
    ?? recipe.cluster
    ?? recipe.fixedEffects?.find((col) => col && col !== time)
    ?? recipe.survival?.group
    ?? ufColumn
    ?? (countryIndex >= 0 ? table.columns[countryIndex]?.name : undefined)
    ?? detectFigureGroupColumn(
      table.columns,
      rows,
      new Set([recipe.outcome, time].filter((col): col is string => Boolean(col))),
    )?.name;
  const x =
    recipe.figures?.x
    ?? recipe.predictors.find(({ kind, column }) => kind === 'numeric' && column !== time)?.column
    ?? recipe.predictors.find(({ kind }) => kind === 'numeric')?.column;
  const groupPredictor = recipe.predictors.find(({ column }) => column === group);
  const output = 'predictions' in run.result ? run.result.predictions : undefined;
  const indexes = 'usedRows' in run.result && run.result.usedRows ? run.result.usedRows : rows.map((_, i) => i);
  const observations: FigureObservation[] = indexes.map((i, j) => {
    const row = rows[i];
    const rawGroup = value(row, group);
    const rawTime = value(row, time);
    const rawY = recipe.eventValue === undefined ? numericCell(value(row, recipe.outcome) ?? '') : y[i];
    const exposure = recipe.offset ? numericCell(value(row, recipe.offset) ?? '') : undefined;
    return {
      y: rawY ?? y[i], country: countryIndex < 0 ? undefined : row[countryIndex], uf: ufColumn ? value(row, ufColumn) : undefined,
      territory: territoryColumn ? normalizeTerritory(row[territoryColumn.index]) ?? undefined : undefined,
      territoryLevel: territoryColumn?.level,
      x: x ? numericCell(value(row, x) ?? '') ?? undefined : undefined,
      group: group ? rawGroup !== undefined && !isMissing(rawGroup)
        ? groupPredictor ? predictorCategory(groupPredictor, rawGroup, table.columns[role.get(group!)!]) : categoricalCell(rawGroup, table.columns[role.get(group!)!]) : 'Sem informação' : undefined,
      time: normalizeFigureTimeLabel(rawTime),
      denominator: exposure ?? undefined,
      fitted: output?.[j]?.fitted,
      residual: output?.[j]?.pearsonResidual,
    };
  });
  const binary = isBinaryLogistic(recipe.model) || recipe.model === 'cox';
  if (recipe.model === 'cox') observations.forEach((row, j) => { row.y = y[indexes[j]]; });
  const result = descriptiveFigures(context, observations, {
    outcome: recipe.outcome, x, group, time,
    measure: recipe.offset ? 'rate' : binary ? 'percent' : recipe.model === 'linear' ? 'mean' : 'sum',
  });
  const effect = coefficientFigure(run);
  if (effect) result.unshift(effect);
  const diagnostics = observations.map((row, j) => ({ ...row, y: y[indexes[j]] }));
  result.push(...regressionDiagnosticFigures(context, diagnostics, recipe.outcomeLog ? `log(${recipe.outcome})` : recipe.outcome));
  for (const [index, curve] of (run.splines ?? []).entries()) result.push(curveFigure(run, `spline-${index}`, `Curva ajustada de ${curve.column}`, curve.column,
    curve.points, `Referência ${curve.reference}. Nós ${curve.knots.join(', ')}.`));
  if (run.distributedLag) {
    result.push(curveFigure(run, 'dlnm-lag', 'Associação por defasagem', 'Defasagem (dias)', run.distributedLag.byLag,
      `Exposição ${run.distributedLag.contrast} comparada com ${run.distributedLag.reference}.`));
    result.push(curveFigure(run, 'dlnm-cumulative', 'Associação acumulada na janela', 'Exposição', run.distributedLag.cumulative,
      `Janela de 0 a ${run.distributedLag.columns.length - 1} dias. Referência ${run.distributedLag.reference}.`));
  }
  if (run.series) {
    const series = run.series;
    if (series.points) result.push(figure(context, 'series-observed-fitted', 'line', 'Série observada e ajustada', observations.length, {
      descricao: 'Compara a série observada com a série ajustada pelo modelo ao longo do tempo.',
      exemplo: 'Uma distância grande entre as linhas indica um período em que o modelo acompanhou menos o observado.',
      xLabel: 'Período', yLabel: series.ratePer100000 ? 'Taxa por 100 mil' : 'Contagem',
      series: [
        { name: 'Observado', data: series.points.map(({ label, observed }) => ({ x: label, y: observed })) },
        { name: 'Ajustado', data: series.points.map(({ label, fitted }) => ({ x: label, y: fitted })) },
      ], dados_origem: [recipe.outcome, recipe.series!.column],
      nota_metodologica: `Intervenções ${series.interventions.join(', ') || 'sem ponto de intervenção'}. Períodos ausentes mantidos na auditoria da série.`,
    }));
    result.push(figure(context, 'series-acf', 'bar', 'Autocorrelação dos resíduos', observations.length, {
      descricao: 'Mostra quanto os resíduos se parecem quando separados por cada distância no tempo.',
      exemplo: 'Uma barra alta na defasagem 1 sugere que o erro de um mês se relaciona ao erro do mês anterior.',
      xLabel: 'Defasagem', yLabel: 'ACF', reference: 0,
      series: [{ name: 'ACF', data: series.acf.map(({ lag, correlation, pairs }) => ({ x: String(lag), y: correlation, n: pairs })) }],
      dados_origem: [recipe.outcome, recipe.series!.column], nota_metodologica: 'Diagnóstico descritivo com os pares disponíveis em cada defasagem.',
    }));
  }
  if ('survival' in run.result) {
    const curves = run.result.survival.curves;
    result.unshift(figure(context, 'kaplan-meier', 'line', 'Curvas de Kaplan–Meier', observations.length, {
      descricao: 'Estima a probabilidade de seguir sem o evento até cada instante do acompanhamento.',
      exemplo: 'Uma curva em 0,8 aos 30 dias estima que 80% seguem sem o evento até esse momento.',
      xLabel: recipe.survival?.unit ?? 'Tempo', yLabel: 'Probabilidade de seguir sem evento', step: true,
      series: curves.map((curve) => ({ name: curve.label, data: curve.points.map(({ time, survival, atRisk }) => ({ x: time, y: survival, n: atRisk })) })),
      dados_origem: [recipe.outcome, recipe.survival!.time], nota_metodologica: `Origem do acompanhamento ${recipe.survival!.origin}. As censuras e os intervalos estão na tabela de sobrevivência.`,
    }));
    result.push(figure(context, 'survival-risk', 'line', 'Pessoas em risco ao longo do tempo', observations.length, {
      descricao: 'Conta quantas pessoas ainda estavam acompanhadas e sem o evento antes de cada instante.',
      exemplo: 'Uma curva baseada em cinco pessoas no final tem menos informação disponível naquele trecho.',
      xLabel: recipe.survival?.unit ?? 'Tempo', yLabel: 'Pessoas em risco', step: true,
      series: curves.map((curve) => ({ name: curve.label, data: curve.points.map(({ time, atRisk }) => ({ x: time, y: atRisk })) })),
      dados_origem: [recipe.outcome, recipe.survival!.time],
    }));
  }
  return result;
}
