import {
  compareNullableNumbers,
  SORT_ORDER_OPTIONS,
  VALID_SORT_ORDERS,
  type ChartSortOrder,
  type ChartStyleOverrides,
} from './chartOverrides';
import {
  BRAZIL_CROP_OPTIONS,
  HEATMAP_PALETTES,
  isValidHexColor,
  type HeatmapPaletteId,
  type HeatmapScaleMode,
} from './mapGeoCrops';
import type { ChartProps, ThemeVariant } from './useChartCustomizer';
import type { FigureSeries, StatisticalFigure } from './statisticalFigures';

/** Paleta das figuras: a mesma família de cores do site (tons 400 do Tailwind), legível no fundo escuro e no papel. */
export const APEX_COLORS = ['#38BDF8', '#34D399', '#A78BFA', '#FBBF24', '#F472B6', '#FB923C'];
export interface FigureGuide {
  id: string;
  label: string;
  kind: 'line' | 'band';
  axis: 'x' | 'y';
  from: string;
  to?: string;
  color: string;
  opacity: number;
  dashed: boolean;
}

export type BarSortOrder = ChartSortOrder;
export { SORT_ORDER_OPTIONS };

export interface FigureAppearance extends ChartStyleOverrides {
  themeVariant?: ThemeVariant;
  guides?: FigureGuide[];
  boxWidth?: number;
  boxBorderWidth?: number;
  pointColors?: Record<string, string>;
  sortOrder?: BarSortOrder;
  heatmapScaleMode?: HeatmapScaleMode;
  heatmapPalette?: HeatmapPaletteId;
  heatmapGradientStops?: string[];
  heatmapLowColor?: string;
  heatmapHighColor?: string;
  showDataLabels?: boolean;
  /** Onde o número fica: acima (fora da barra), na ponta (dentro, no fim da barra), no centro ou na base. */
  dataLabelPosition?: 'top' | 'insideTop' | 'center' | 'bottom';
  /** Opacidade do preenchimento das barras e caixas (0,2 a 1). */
  barOpacity?: number;
  brazilCrop?: string;
  brazilHideOutside?: boolean;
  brazilShowLabels?: boolean;
  worldContinent?: string;
  worldFocusMode?: 'highlight' | 'crop';
  worldHighlightBrazil?: boolean;
  flipAxes?: boolean;
  fontSize?: number;
  markerSize?: number;
  lineWidth?: number;
  showLegend?: boolean;
  showGrid?: boolean;
  exportRoundedCorners?: boolean;
}

const VALID_CROPS = new Set<string>(BRAZIL_CROP_OPTIONS.map((o) => o.id));
const VALID_PALETTES = new Set<string>(Object.keys(HEATMAP_PALETTES));

export function readFigureAppearance(raw: unknown): FigureAppearance {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
  const value = raw as FigureAppearance;
  const result: FigureAppearance = {};
  for (const key of ['title', 'subtitle', 'axisX', 'axisY'] as const) {
    if (typeof value[key] === 'string') result[key] = value[key];
  }
  for (const key of ['categoryLabels', 'datasetLabels', 'colors', 'hiddenCategories', 'hiddenSeries'] as const) {
    if (Array.isArray(value[key]) && value[key]!.every((item) => typeof item === 'string')) {
      result[key] = value[key];
    }
  }
  for (const [key, low, high] of [['fontSize', 9, 20], ['markerSize', 0, 10], ['lineWidth', .5, 8]] as const) {
    if (Number.isFinite(value[key])) result[key] = Math.max(low, Math.min(high, value[key]!));
  }
  for (const key of ['showLegend', 'showGrid', 'exportRoundedCorners'] as const) if (typeof value[key] === 'boolean') result[key] = value[key];
  if (Number.isFinite(value.boxWidth)) result.boxWidth = Math.max(10, Math.min(90, value.boxWidth!));
  if (Number.isFinite(value.boxBorderWidth)) result.boxBorderWidth = Math.max(0, Math.min(8, value.boxBorderWidth!));
  if (Number.isFinite(value.height)) result.height = Math.max(250, Math.min(900, value.height!));
  if (Number.isFinite(value.barThickness)) result.barThickness = value.barThickness;
  if (Number.isFinite(value.categoryPercentage)) result.categoryPercentage = value.categoryPercentage;
  if (['lacir', 'neutral', 'publication'].includes(value.themeVariant ?? '')) result.themeVariant = value.themeVariant;
  if (typeof value.sortOrder === 'string' && VALID_SORT_ORDERS.has(value.sortOrder as BarSortOrder)) {
    result.sortOrder = value.sortOrder as BarSortOrder;
  }
  if (value.heatmapScaleMode === 'gradient' || value.heatmapScaleMode === 'bands') {
    result.heatmapScaleMode = value.heatmapScaleMode;
  }
  if (VALID_PALETTES.has(value.heatmapPalette ?? '')) result.heatmapPalette = value.heatmapPalette;
  if (Array.isArray(value.heatmapGradientStops)) {
    const validStops = value.heatmapGradientStops.filter(isValidHexColor).slice(0, 8);
    if (validStops.length >= 2) result.heatmapGradientStops = validStops;
  }
  if (isValidHexColor(value.heatmapLowColor)) {
    result.heatmapLowColor = value.heatmapLowColor;
  }
  if (isValidHexColor(value.heatmapHighColor)) {
    result.heatmapHighColor = value.heatmapHighColor;
  }
  if (typeof value.showDataLabels === 'boolean') result.showDataLabels = value.showDataLabels;
  if (value.dataLabelPosition === 'top' || value.dataLabelPosition === 'insideTop' || value.dataLabelPosition === 'center' || value.dataLabelPosition === 'bottom') result.dataLabelPosition = value.dataLabelPosition;
  if (Number.isFinite(value.barOpacity)) result.barOpacity = Math.max(.2, Math.min(1, value.barOpacity!));
  if (typeof value.brazilCrop === 'string' && VALID_CROPS.has(value.brazilCrop)) {
    result.brazilCrop = value.brazilCrop;
  }
  if (typeof value.brazilHideOutside === 'boolean') result.brazilHideOutside = value.brazilHideOutside;
  if (typeof value.brazilShowLabels === 'boolean') result.brazilShowLabels = value.brazilShowLabels;
  if (typeof value.worldContinent === 'string' && value.worldContinent.length > 0 && value.worldContinent.length < 40) {
    result.worldContinent = value.worldContinent;
  }
  if (value.worldFocusMode === 'highlight' || value.worldFocusMode === 'crop') {
    result.worldFocusMode = value.worldFocusMode;
  }
  if (typeof value.worldHighlightBrazil === 'boolean') result.worldHighlightBrazil = value.worldHighlightBrazil;
  if (typeof value.flipAxes === 'boolean') result.flipAxes = value.flipAxes;

  if (value.pointColors && typeof value.pointColors === 'object' && !Array.isArray(value.pointColors)) {
    result.pointColors = Object.fromEntries(
      Object.entries(value.pointColors).filter(
        ([key, color]) => /^\d+:\d+$/.test(key) && typeof color === 'string' && /^#[a-f\d]{6}$/i.test(color),
      ),
    );
  }
  if (Array.isArray(value.guides)) {
    result.guides = value.guides
      .filter(
        (guide) =>
          guide
          && typeof guide.id === 'string'
          && typeof guide.label === 'string'
          && (guide.kind === 'line' || guide.kind === 'band')
          && (guide.axis === 'x' || guide.axis === 'y')
          && typeof guide.from === 'string'
          && (guide.to === undefined || typeof guide.to === 'string')
          && /^#[a-f\d]{6}$/i.test(guide.color)
          && Number.isFinite(guide.opacity),
      )
      .map((guide) => ({ ...guide, opacity: Math.max(0, Math.min(1, guide.opacity)) }));
  }
  return result;
}

export function figurePreferenceKey(figure: StatisticalFigure): string {
  return `apex:${JSON.stringify([figure.fonte, figure.data_version, figure.estatistica_id, figure.figure_id])}`;
}

export function figureCategories(figure: StatisticalFigure): string[] {
  if (figure.tipo_apexcharts === 'brazilMap' || figure.tipo_apexcharts === 'worldMap' || figure.tipo_apexcharts === 'brazilTerritoryMap') return [];
  return figure.rowLabels ?? [...new Set(figure.series.flatMap(({ data }) => data.flatMap(({ x }) => typeof x === 'string' ? [x] : [])))];
}

const NON_SORTABLE_FIGURE_IDS = new Set([
  'outcome-histogram',
  'residual-histogram',
  'series-acf',
  'world-brazil-global',
]);

/** Returns true when reordering categories, groups, or rows of the figure is helpful. */
export function isSortableFigure(figure: StatisticalFigure): boolean {
  if (NON_SORTABLE_FIGURE_IDS.has(figure.figure_id) || figure.figure_id.endsWith('-histogram')) {
    return false;
  }
  if (figure.tipo_apexcharts === 'forest') {
    return (figure.rowLabels?.length ?? 0) >= 2;
  }
  if (figure.tipo_apexcharts === 'heatmap') {
    return !figure.heatmapPValues && figure.series.length >= 2;
  }
  if (
    figure.tipo_apexcharts === 'bar'
    || figure.tipo_apexcharts === 'dumbbell'
    || figure.tipo_apexcharts === 'boxPlot'
  ) {
    return (figure.series[0]?.data?.length ?? 0) >= 2;
  }
  return false;
}

/** Returns true when a figure supports toggling between horizontal and vertical axes. */
export function isAxisFlippableFigure(figure: StatisticalFigure): boolean {
  return figure.tipo_apexcharts === 'bar' && (figure.series[0]?.data?.length ?? 0) >= 1;
}

function pointSortMagnitude(
  y: number | number[] | null | undefined,
  kind: StatisticalFigure['tipo_apexcharts'],
): number | null {
  if (typeof y === 'number' && Number.isFinite(y)) return y;
  if (!Array.isArray(y) || y.length === 0) return null;
  if (kind === 'boxPlot') {
    const median = y[2] ?? y[0];
    return typeof median === 'number' && Number.isFinite(median) ? median : null;
  }
  const preferred = y.length >= 2 && Number.isFinite(y[1]) ? y[1] : y[0];
  return typeof preferred === 'number' && Number.isFinite(preferred) ? preferred : null;
}

function rowMeanMagnitude(series: FigureSeries): number | null {
  let sum = 0;
  let count = 0;
  for (const pt of series.data) {
    if (typeof pt.y === 'number' && Number.isFinite(pt.y)) {
      sum += pt.y;
      count += 1;
    }
  }
  return count > 0 ? sum / count : null;
}

export function applyFigureAppearance(figure: StatisticalFigure, style: FigureAppearance): StatisticalFigure {
  const categories = figureCategories(figure);
  const labels = new Map(categories.map((label, i) => [label, style.categoryLabels?.[i] ?? label]));
  const hiddenCategories = new Set(style.hiddenCategories ?? []);
  const hiddenSeries = new Set(style.hiddenSeries ?? []);

  // Reindex forest intervals if rows are hidden or sorted
  if (figure.tipo_apexcharts === 'forest' && figure.rowLabels) {
    const keptRows = figure.rowLabels
      .map((rowLabel, idx) => ({
        originalIndex: idx,
        originalLabel: rowLabel,
        displayLabel: labels.get(rowLabel) ?? rowLabel,
        series: figure.series[idx],
        estimate: figure.series[idx]?.data[1]?.x,
      }))
      .filter((entry) => !hiddenCategories.has(entry.originalLabel) && !hiddenSeries.has(entry.originalLabel));

    if (style.sortOrder && style.sortOrder !== 'original') {
      if (style.sortOrder === 'alpha_asc' || style.sortOrder === 'alpha_desc') {
        const sign = style.sortOrder === 'alpha_asc' ? 1 : -1;
        keptRows.sort((a, b) => sign * a.displayLabel.localeCompare(b.displayLabel, 'pt-BR', { numeric: true }));
      } else {
        const ascending = style.sortOrder === 'asc';
        keptRows.sort((a, b) =>
          compareNullableNumbers(
            Number.isFinite(Number(a.estimate)) ? Number(a.estimate) : null,
            Number.isFinite(Number(b.estimate)) ? Number(b.estimate) : null,
            ascending,
          ),
        );
      }
    }

    return {
      ...figure,
      titulo: style.title ?? figure.titulo,
      xLabel: style.axisY ?? figure.xLabel,
      yLabel: style.axisX ?? figure.yLabel,
      rowLabels: keptRows.map((entry) => entry.displayLabel),
      series: keptRows.map((entry, newIdx) => ({
        ...(entry.series ?? { name: entry.displayLabel, data: [] }),
        name: style.datasetLabels?.[entry.originalIndex] ?? entry.series?.name ?? entry.displayLabel,
        data: (entry.series?.data ?? []).map((pt) => ({ ...pt, y: newIdx })),
      })),
    };
  }

  let nextSeries = figure.series
    .map((series, originalIndex) => ({ series, originalIndex }))
    .filter(({ series }) => !hiddenSeries.has(series.name))
    .map(({ series, originalIndex }) => {
      const filteredData = hiddenCategories.size > 0
        ? series.data.filter((pt) => typeof pt.x !== 'string' || !hiddenCategories.has(pt.x))
        : series.data;
      return {
        ...series,
        name: style.datasetLabels?.[originalIndex] ?? series.name,
        data: filteredData.map((point) => ({
          ...point,
          x: typeof point.x === 'string' ? labels.get(point.x) ?? point.x : point.x,
        })),
      };
    });

  if (style.sortOrder && style.sortOrder !== 'original' && isSortableFigure(figure)) {
    if (figure.tipo_apexcharts === 'heatmap' && nextSeries.length >= 2) {
      if (style.sortOrder === 'alpha_asc' || style.sortOrder === 'alpha_desc') {
        const sign = style.sortOrder === 'alpha_asc' ? 1 : -1;
        nextSeries = [...nextSeries].sort((a, b) => sign * a.name.localeCompare(b.name, 'pt-BR', { numeric: true }));
      } else {
        const ascending = style.sortOrder === 'asc';
        nextSeries = [...nextSeries].sort((a, b) =>
          compareNullableNumbers(rowMeanMagnitude(a), rowMeanMagnitude(b), ascending),
        );
      }
    } else if (nextSeries.length > 0 && nextSeries[0]!.data.length >= 2) {
      let primaryOrder: string[];
      if (style.sortOrder === 'alpha_asc' || style.sortOrder === 'alpha_desc') {
        const sign = style.sortOrder === 'alpha_asc' ? 1 : -1;
        primaryOrder = [...nextSeries[0]!.data]
          .sort((a, b) => sign * String(a.x).localeCompare(String(b.x), 'pt-BR', { numeric: true }))
          .map((pt) => String(pt.x));
      } else {
        const ascending = style.sortOrder === 'asc';
        const categorySumByKey = new Map<string, number>();
        if (figure.tipo_apexcharts === 'bar' && nextSeries.length > 1) {
          for (const seriesRow of nextSeries) {
            for (const pt of seriesRow.data) {
              const mag = pointSortMagnitude(pt.y, 'bar');
              if (mag !== null) {
                const key = String(pt.x);
                categorySumByKey.set(key, (categorySumByKey.get(key) ?? 0) + mag);
              }
            }
          }
        }
        const sumValues = [...categorySumByKey.values()];
        const usePrimaryOnly =
          figure.tipo_apexcharts !== 'bar'
          || nextSeries.length <= 1
          || (sumValues.length >= 2 && Math.max(...sumValues) - Math.min(...sumValues) <= 1e-4);

        primaryOrder = [...nextSeries[0]!.data]
          .sort((a, b) => {
            const aVal = usePrimaryOnly
              ? pointSortMagnitude(a.y, figure.tipo_apexcharts)
              : (categorySumByKey.get(String(a.x)) ?? null);
            const bVal = usePrimaryOnly
              ? pointSortMagnitude(b.y, figure.tipo_apexcharts)
              : (categorySumByKey.get(String(b.x)) ?? null);
            return compareNullableNumbers(aVal, bVal, ascending);
          })
          .map((pt) => String(pt.x));
      }

      const orderRank = new Map(primaryOrder.map((key, idx) => [key, idx]));
      nextSeries = nextSeries.map((series) => ({
        ...series,
        data: [...series.data].sort(
          (a, b) => (orderRank.get(String(a.x)) ?? 0) - (orderRank.get(String(b.x)) ?? 0),
        ),
      }));
    }
  }

  const effectiveHorizontal = isAxisFlippableFigure(figure) && style.flipAxes
    ? !figure.horizontal
    : figure.horizontal;

  return {
    ...figure,
    horizontal: effectiveHorizontal,
    titulo: style.title ?? figure.titulo,
    xLabel: (effectiveHorizontal ? style.axisY : style.axisX) ?? figure.xLabel,
    yLabel: (effectiveHorizontal ? style.axisX : style.axisY) ?? figure.yLabel,
    rowLabels: figure.rowLabels?.map((label, i) => style.categoryLabels?.[i] ?? label),
    series: nextSeries,
  };
}

/** Reference marks follow their data when the visual axes are exchanged. */
export function invertFigureAxes(style: FigureAppearance): FigureAppearance {
  return {
    ...style,
    flipAxes: !style.flipAxes,
    ...(style.guides ? { guides: style.guides.map((guide) => ({ ...guide, axis: guide.axis === 'x' ? 'y' as const : 'x' as const })) } : {}),
  };
}

/** Feeds the existing editor's fields; rendering stays with ApexCharts / maps. */
export function figureEditorChart(figure: StatisticalFigure): ChartProps {
  return {
    type: figure.tipo_apexcharts === 'bar' ? 'bar' : 'scatter',
    ariaLabel: figure.titulo,
    data: {
      labels: figureCategories(figure),
      datasets: figure.series.map(({ name }, i) => ({
        label: name,
        data: [],
        backgroundColor: APEX_COLORS[i % APEX_COLORS.length],
      })),
    },
    options: {
      plugins: { title: { text: figure.titulo }, legend: { display: true } },
      scales: {
        x: { title: { text: figure.horizontal ? figure.yLabel : figure.xLabel } },
        y: { title: { text: figure.horizontal ? figure.xLabel : figure.yLabel } },
      },
    },
  };
}

/** The shared session accepts JSON values only, including nested optional guide fields. */
export function serializableFigureAppearance(style: FigureAppearance): FigureAppearance {
  return readFigureAppearance(JSON.parse(JSON.stringify(style)));
}
