import type ApexCharts from 'apexcharts';
import type { StatisticalFigure } from './statisticalFigures';

export interface PlotBounds { left: number; top: number; width: number; height: number }
export type PlotState = Pick<ApexCharts.ChartState, 'minX' | 'maxX' | 'minY' | 'maxY' | 'isXNumeric' | 'labels'>;
/** Visual axes, including the category axis of horizontal bars. */
export function axisCategories(figure: StatisticalFigure, axis: 'x' | 'y'): string[] | undefined {
  const horizontal = !!figure.horizontal && figure.tipo_apexcharts !== 'forest';
  if (axis !== (horizontal ? 'y' : 'x')) return undefined;
  const values = [...new Set(figure.series.flatMap(({ data }) => data.map(({ x }) => x)))];
  return ['bar', 'boxPlot', 'dumbbell', 'heatmap'].includes(figure.tipo_apexcharts) || values.length > 0 && values.every((value) => typeof value === 'string')
    ? values.map(String) : undefined;
}
export function plotValue(figure: StatisticalFigure, state: PlotState, bounds: PlotBounds, axis: 'x' | 'y', client: number): string {
  const fraction = Math.max(0, Math.min(1, (client - (axis === 'x' ? bounds.left : bounds.top)) / (axis === 'x' ? bounds.width : bounds.height)));
  const categories = axisCategories(figure, axis) ?? (axis === 'x' && !state.isXNumeric && !figure.horizontal ? state.labels.map(String) : undefined);
  if (categories) return categories[Math.min(categories.length - 1, Math.floor(fraction * categories.length))] ?? '';
  const value = axis === 'x' ? figure.horizontal ? state.minY + fraction * (state.maxY - state.minY) : state.minX + fraction * (state.maxX - state.minX)
    : state.maxY - fraction * (state.maxY - state.minY);
  const displayed = axis === 'x' && figure.exponentiateX ? Math.exp(value) : value;
  return Number.isFinite(displayed) ? Number(displayed.toPrecision(12)).toString() : '';
}

/** Renderer bounds are authoritative; formatted ticks are only a fallback. */
export function plotState(figure: StatisticalFigure, raw: ApexCharts.ChartState, xTicks: number[] = [], yTicks: number[] = []): ApexCharts.ChartState {
  const range = (low: number | undefined, high: number | undefined, ticks: number[], fallback: [number, number]): [number, number] => {
    if (Number.isFinite(low) && Number.isFinite(high) && high! > low!) return [low!, high!];
    if (ticks.length > 1) {
      const min = ticks.reduce((a, b) => Math.min(a, b), Infinity); const max = ticks.reduce((a, b) => Math.max(a, b), -Infinity);
      if (max > min) return [min, max];
    }
    return fallback;
  };
  const xScale = raw.xAxisScale; const yScale = raw.yAxisScale?.[0];
  const xFallbackTicks = figure.exponentiateX ? xTicks.filter((v) => v > 0).map(Math.log) : xTicks;
  const [minX, maxX] = range(xScale?.niceMin ?? raw.minX, xScale?.niceMax ?? raw.maxX, xFallbackTicks, [0, 1]);
  const [minY, maxY] = range(yScale?.niceMin ?? raw.minY, yScale?.niceMax ?? raw.maxY, figure.horizontal ? xTicks : yTicks, [0, Math.max(1, (figure.rowLabels?.length ?? 1) - 1)]);
  const categories = axisCategories(figure, 'x');
  return { ...raw, minX, maxX, minY, maxY, isXNumeric: categories === undefined, labels: categories ?? raw.labels };
}
export function plotFraction(figure: StatisticalFigure, state: PlotState, axis: 'x' | 'y', value: string): number {
  const categories = axisCategories(figure, axis) ?? (axis === 'x' && !state.isXNumeric && !figure.horizontal ? state.labels.map(String) : undefined);
  if (categories) { const index = categories.indexOf(value); return index < 0 ? NaN : (index + .5) / categories.length; }
  if (!value.trim()) return NaN;
  let numeric = Number(value.replace(',', '.'));
  if (axis === 'x' && figure.exponentiateX) numeric = numeric > 0 ? Math.log(numeric) : NaN;
  const min = axis === 'x' && !figure.horizontal ? state.minX : state.minY;
  const max = axis === 'x' && !figure.horizontal ? state.maxX : state.maxY;
  const fraction = (numeric - min) / (max - min || 1);
  return axis === 'y' ? 1 - fraction : fraction;
}
