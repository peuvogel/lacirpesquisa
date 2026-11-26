import type { FigurePoint, StatisticalFigure } from './statisticalFigures';

export const FIGURE_PAGE_ROWS = 30;
export const FIGURE_PAGE_COLUMNS = 40;
export const FIGURE_SERIES_POINTS = 1200;
export const FIGURE_TOTAL_POINTS = 6000;

/** A display budget only. The original figure remains intact for CSV/JSON.
 * Include local extrema and endpoints so a thin curve keeps visible peaks. */
export function displayIndices(data: FigurePoint[], limit = FIGURE_SERIES_POINTS): number[] {
  if (data.length <= limit) return data.map((_, i) => i);
  const indices = new Set([0, data.length - 1]);
  const buckets = Math.max(1, Math.floor((limit - 2) / 2));
  const value = (i: number) => { const y = data[i].y; return typeof y === 'number' ? y : Array.isArray(y) ? y[0] : NaN; };
  for (let b = 0; b < buckets; b += 1) {
    const start = 1 + Math.floor(b * (data.length - 2) / buckets);
    const end = 1 + Math.floor((b + 1) * (data.length - 2) / buckets);
    let low = start; let high = start;
    for (let i = start + 1; i < end; i += 1) {
      if (!Number.isFinite(value(low)) || value(i) < value(low)) low = i;
      if (!Number.isFinite(value(high)) || value(i) > value(high)) high = i;
    }
    indices.add(low); indices.add(high);
  }
  return [...indices].sort((a, b) => a - b);
}

export function figureViewport(figure: StatisticalFigure, rowPage = 0, columnPage = 0) {
  const kind = figure.tipo_apexcharts;
  const forest = kind === 'forest';
  const heatmap = kind === 'heatmap';
  const categorical = ['bar', 'boxPlot', 'dumbbell'].includes(kind);
  const categories = categorical || heatmap ? [...new Set(figure.series.flatMap(({ data }) => data.map(({ x }) => x)))] : [];
  const rowCount = forest ? figure.rowLabels?.length ?? figure.series.length : heatmap ? figure.series.length : categorical ? categories.length : 0;
  const columnCount = heatmap ? categories.length : 0;
  let minimum = Infinity; let maximum = -Infinity;
  if (heatmap) for (const series of figure.series) for (const { y } of series.data) {
    if (typeof y === 'number' && Number.isFinite(y)) { minimum = Math.min(minimum, y); maximum = Math.max(maximum, y); }
  }
  const pages = Math.max(1, Math.ceil(rowCount / FIGURE_PAGE_ROWS));
  const columnPages = Math.max(1, Math.ceil(columnCount / FIGURE_PAGE_COLUMNS));
  const page = Math.min(Math.max(rowPage, 0), pages - 1);
  const xPage = Math.min(Math.max(columnPage, 0), columnPages - 1);
  const start = page * FIGURE_PAGE_ROWS;
  const allowed = new Set(categories.slice(heatmap ? xPage * FIGURE_PAGE_COLUMNS : start, heatmap ? (xPage + 1) * FIGURE_PAGE_COLUMNS : start + FIGURE_PAGE_ROWS));
  const rowIndices = figure.series.flatMap((_, i) => !forest && !heatmap || i >= start && i < start + FIGURE_PAGE_ROWS ? [i] : []);
  const seriesBudget = Math.min(FIGURE_SERIES_POINTS, Math.max(2, Math.floor(FIGURE_TOTAL_POINTS / Math.max(1, rowIndices.length))));
  const sourcePoints: number[][] = [];
  let thinned = false;
  const series = rowIndices.map((originalSeries) => {
    const series = figure.series[originalSeries];
    const indices = categorical || heatmap
      ? series.data.flatMap((point, i) => allowed.has(point.x) ? [i] : [])
      : displayIndices(series.data, seriesBudget);
    if (!categorical && !heatmap && indices.length < series.data.length) thinned = true;
    // Outliers share the category window but can still contain many points.
    const display = series.type === 'scatter' && indices.length > seriesBudget
      ? displayIndices(indices.map((i) => series.data[i]), seriesBudget).map((i) => indices[i]) : indices;
    if (display.length < indices.length) thinned = true;
    sourcePoints.push(display);
    return { ...series, data: display.map((i) => forest ? { ...series.data[i], y: (series.data[i].y as number) - start } : series.data[i]) };
  });
  return {
    figure: { ...figure, series, ...(heatmap && Number.isFinite(minimum) ? { colorDomain: [minimum, maximum] as [number, number] } : {}), ...(forest ? { rowLabels: figure.rowLabels?.slice(start, start + FIGURE_PAGE_ROWS) } : {}) },
    rowIndices, sourcePoints, rowCount, columnCount, pages, columnPages, page, columnPage: xPage,
    start, end: Math.min(start + FIGURE_PAGE_ROWS, rowCount), thinned,
  };
}
