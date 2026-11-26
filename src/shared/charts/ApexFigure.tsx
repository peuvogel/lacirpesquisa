import { compactFigureLabel, figureDisplayLabels, readableAxisTitle } from './figureLabels';
import { figureViewport, FIGURE_PAGE_COLUMNS } from './figureViewport';
import { lazy, Suspense, useEffect, useId, useMemo, useRef, useState } from 'react';
import type ApexCharts from 'apexcharts';
import type { ApexOptions } from 'apexcharts';
import { ArrowLeftRight, ArrowUpDown, Check, ChevronDown, ChevronLeft, ChevronRight, Download, Image, LoaderCircle, Maximize2, Palette, Pencil } from 'lucide-react';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { AnalysisInfo } from '@/shared/info/AnalysisInfo';
import { downloadText } from '@/features/advanced-analysis/exportRun';
import { useFigureDirectEditing, type FigureDrawingRequest } from './useFigureDirectEditing';
import { figureAnnotations, placeFigureBandsBehindData, validFigureGuides } from './figureGuides';
import { FigureAppearance, APEX_COLORS, applyFigureAppearance, invertFigureAxes, isAxisFlippableFigure, isSortableFigure, SORT_ORDER_OPTIONS } from './figureAppearance';
import { BrazilUfFigure } from './BrazilUfFigure';
import { buildHeatmapColorRanges, HEATMAP_PALETTES, resolveHeatmapScale } from './mapGeoCrops';
import { downloadFigureJpeg, downloadFigurePng, figureSvg } from './figureExports';
import { fmtNumber, fmtP } from '@/shared/format';
import type { StatisticalFigure } from './statisticalFigures';

const WorldCountryFigure = lazy(() => import('./WorldCountryFigure').then((module) => ({ default: module.WorldCountryFigure })));
const BrazilTerritoryFigure = lazy(() => import('./BrazilTerritoryFigure').then((module) => ({ default: module.BrazilTerritoryFigure })));
const colors = APEX_COLORS;
const format = (value: number | string | null) => typeof value === 'string' ? value
  : value !== null && Number.isFinite(value) ? fmtNumber(value, Number.isInteger(value) ? 0 : Math.abs(value) < .01 && value !== 0 ? 4 : 2) : '—';

async function renderer(kind: StatisticalFigure['tipo_apexcharts']) {
  const core = await import('apexcharts/core');
  await Promise.all([import('apexcharts/features/annotations'), import('apexcharts/features/legend')]);
  if (kind === 'bar' || kind === 'dumbbell') await import('apexcharts/bar');
  else if (kind === 'boxPlot') await Promise.all([import('apexcharts/boxPlot'), import('apexcharts/line')]);
  else if (kind === 'heatmap') await import('apexcharts/heatmap');
  else await import('apexcharts/line');
  if (kind === 'dumbbell') await import('apexcharts/features/dumbbell');
  return core.default;
}

/** Faixas de p do mapa de calor; o nome é o que a legenda mostra (sem ele o Apex escreve "0.001 - 0.01"). */
// `foreColor`: o texto da célula; nas faixas claras ele precisa ser escuro (branco sobre #edf2f8 não se lê).
const P_VALUE_RANGES = [
  { from: 0, to: .001, color: '#0064b8', name: 'p < 0,001', foreColor: '#ffffff' },
  { from: .001, to: .01, color: '#008ffb', name: '0,001–0,01', foreColor: '#ffffff' },
  { from: .01, to: .05, color: '#83c9ff', name: '0,01–0,05', foreColor: '#0f172a' },
  { from: .05, to: 1, color: '#edf2f8', name: '≥ 0,05', foreColor: '#0f172a' },
];

/** Menor número "redondo" (1, 1,5, 2, 2,5, 3, 4, 5, 6, 8 × 10ⁿ) que não fica abaixo de `value`: limites do eixo sem 28,06. */
export function niceCeil(value: number): number {
  if (!(value > 0) || !Number.isFinite(value)) return value;
  const magnitude = 10 ** Math.floor(Math.log10(value));
  const step = [1, 1.5, 2, 2.5, 3, 4, 5, 6, 8, 10].find((s) => s * magnitude >= value - 1e-9) ?? 10;
  return Number((step * magnitude).toPrecision(12));
}

/**
 * Eixo numérico com marcas redondas: passo 1, 2, 2,5 ou 5 × 10ⁿ (~7 intervalos) e limites múltiplos dele. Sem isso o Apex
 * divide o intervalo em partes iguais e escreve "11,67 · 22,33" dias. null quando não há intervalo.
 */
export function niceAxis(values: readonly number[]): { min: number; max: number; step: number } | null {
  const finite = values.filter((v) => Number.isFinite(v));
  if (finite.length < 2) return null;
  const lo = Math.min(...finite);
  const hi = Math.max(...finite);
  if (!(hi > lo)) return null;
  const raw = (hi - lo) / 7;
  const magnitude = 10 ** Math.floor(Math.log10(raw));
  const step = Number(([1, 2, 2.5, 5, 10].find((s) => s * magnitude >= raw - 1e-12) ?? 10) * magnitude);
  const round = (v: number) => Number(v.toPrecision(12));
  const min = round(Math.floor(lo / step + 1e-9) * step);
  const max = round(Math.ceil(hi / step - 1e-9) * step);
  return { min, max, step: round(step) };
}

export function apexOptions(figure: StatisticalFigure, id: string, height: number, style: FigureAppearance = {}, onPoint?: (series: number, point: number) => void, onLayout?: (chart: ApexCharts) => void): ApexOptions {
  const kind = figure.tipo_apexcharts;
  const labels = figureDisplayLabels(figure);
  const manualLabels = new Set(style.categoryLabels ?? []);
  const categoryLabel = (value: string | number) => manualLabels.has(String(value)) ? String(value) : labels.category(value);
  const fontSize = `${style.fontSize ?? 11}px`;
  const horizontalBar = kind === 'bar' && figure.horizontal;
  const numericX = figure.series.every(({ data }) => data.every(({ x }) => typeof x === 'number'));
  const coordinateX = kind === 'forest' || kind === 'scatter' || kind === 'line' || kind === 'rangeArea';
  // Série com datas como categoria (ex.: 60 meses): menos marcas no eixo, para as datas caberem inteiras.
  // Forest fica de fora: o eixo dele é log (exponentiateX), e marcas redondas no log não são redondas na razão.
  const niceX = coordinateX && numericX && kind !== 'forest' && !figure.exponentiateX
    ? niceAxis(figure.series.flatMap(({ data }) => data.map(({ x }) => Number(x)))) : null;
  // Forest: o eixo inclui a referência (razão 1) e uma folga, para a linha tracejada aparecer e os IC não tocarem a borda.
  const forestRange = kind === 'forest' && figure.reference !== undefined ? (() => {
    const xs = figure.series.flatMap(({ data }) => data.map(({ x }) => Number(x))).filter(Number.isFinite);
    if (!xs.length) return null;
    const lo = Math.min(...xs, figure.reference!);
    const hi = Math.max(...xs, figure.reference!);
    const pad = (hi - lo || 1) * 0.08;
    return { min: lo - pad, max: hi + pad };
  })() : null;
  // Largura estimada do maior rótulo de categoria das barras deitadas (≈0,6 da fonte por caractere), até 240 px.
  const horizontalLabelWidth = horizontalBar ? Math.min(240, Math.ceil(Math.max(0, ...figure.series.flatMap(({ data }) =>
    data.map(({ x }) => compactFigureLabel(categoryLabel(x as string | number)).length))) * (style.fontSize ?? 11) * 0.6) + 8) : 0;
  const lineCategoryCount = (kind === 'line' || kind === 'rangeArea') && !numericX
    ? new Set(figure.series.flatMap(({ data }) => data.map(({ x }) => String(x)))).size : 0;
  const type = kind === 'forest' ? 'line' : kind === 'dumbbell' ? 'rangeBar' : kind === 'brazilMap' || kind === 'worldMap' || kind === 'brazilTerritoryMap' ? 'bar' : kind;
  const visibleIndexes = figure.series.flatMap(({ data }, index) => data.length ? [index] : []);
  const series = visibleIndexes.map((originalIndex) => { const series = figure.series[originalIndex]; return ({
    name: series.name, ...(series.type ? { type: series.type } : {}),
    data: series.data.map(({ x, y, color }, index) => ({ x, y, ...((style.pointColors?.[`${originalIndex}:${index}`] ?? color) ? { fillColor: style.pointColors?.[`${originalIndex}:${index}`] ?? color } : {}) })),
  }); });
  const pointMarkers = visibleIndexes.flatMap((originalIndex, index) => figure.series[originalIndex].data.flatMap((_, point) => {
    const color = style.pointColors?.[`${originalIndex}:${point}`];
    return color ? [{ seriesIndex: index, dataPointIndex: point, fillColor: color, strokeColor: '#ffffff', size: kind === 'forest' ? 5 : 4 }] : [];
  }));
  const xFormat = (raw: string | number) => {
    const value = typeof raw === 'number' ? raw : Number(raw);
    if (figure.exponentiateX && Number.isFinite(value)) return format(Math.exp(value));
    return typeof raw === 'number' ? format(raw) : raw;
  };
  const heatmapScale = resolveHeatmapScale({
    heatmapScaleMode: style.heatmapScaleMode,
    heatmapPalette: style.heatmapPalette,
    heatmapGradientStops: style.heatmapGradientStops,
    heatmapLowColor: style.heatmapLowColor,
    heatmapHighColor: style.heatmapHighColor,
    baseColor: style.colors?.[0],
  });
  const heatmapValues = kind === 'heatmap' && heatmapScale.customActive
    ? series.flatMap((row) => row.data.map((pt) => pt.y)).filter((v): v is number => typeof v === 'number' && Number.isFinite(v))
    : [];
  const customHeatmapRanges = kind === 'heatmap' && heatmapScale.customActive
    ? buildHeatmapColorRanges(figure.colorDomain ?? heatmapValues, heatmapScale.stops, heatmapScale.mode)
    : null;
  const defaultDataLabels = kind === 'heatmap' && series.reduce((n, row) => n + row.data.length, 0) <= 100;
  const showDataLabels = style.showDataLabels ?? defaultDataLabels;
  const barLabels = kind === 'bar';
  // 'insideTop' = na ponta, por dentro: a posição "top" do Apex sem o deslocamento que leva o número para fora.
  const labelPosition = style.dataLabelPosition ?? 'top';
  const apexLabelPosition = labelPosition === 'insideTop' ? 'top' : labelPosition;
  const outsideLabels = barLabels && showDataLabels && labelPosition === 'top';
  const insideLabels = barLabels && showDataLabels && labelPosition !== 'top';
  const verticalBarCategories = !horizontalBar && kind === 'bar' ? (series[0]?.data.length ?? 0) : 0;

  return {
    chart: {
      id, type, height, width: '100%', background: 'transparent', foreColor: '#A1A1AA',
      fontFamily: '-apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif',
      animations: { enabled: false }, stacked: figure.stacked,
      events: { mounted: (chart) => onLayout?.(chart), updated: (chart) => onLayout?.(chart), click: (_event, _chart, options) => { if (options && options.seriesIndex >= 0 && options.dataPointIndex >= 0) onPoint?.(visibleIndexes[options.seriesIndex], options.dataPointIndex); } },
      parentHeightOffset: 0, toolbar: { show: false }, zoom: { enabled: false },
    },
    theme: { mode: 'dark' },
    series,
    colors: style.colors?.length ? style.colors : kind === 'forest' ? series.map(() => colors[0]) : colors,
    // The card owns the visible title; the export wrapper includes it in downloaded figures.
    title: { text: undefined },
    dataLabels: { enabled: showDataLabels,
      ...(barLabels ? {
        formatter: (value) => typeof value === 'number' ? format(value) : String(value ?? ''),
        offsetX: outsideLabels && horizontalBar ? 8 : labelPosition === 'insideTop' && horizontalBar ? -6 : 0,
        offsetY: outsideLabels && !horizontalBar ? -(style.fontSize ?? 11) * 1.5 - 6 : labelPosition === 'insideTop' && !horizontalBar ? 6 : 0,
        textAnchor: horizontalBar ? (labelPosition === 'center' ? 'middle' : labelPosition === 'insideTop' ? 'end' : 'start') : 'middle',
        // Dentro da barra: branco com sombra leve (lê em qualquer cor e opacidade); fora: o cinza dos eixos.
        style: { fontSize, fontWeight: 600, colors: [insideLabels ? '#ffffff' : '#CBD5E1'] },
        background: { enabled: false }, dropShadow: { enabled: insideLabels, top: 0, left: 0, blur: 2, color: '#000000', opacity: .35 },
      } : {}),
      // Células do mapa de calor no formato brasileiro (sem ele o Apex escreve "120.4").
      ...(kind === 'heatmap' && !figure.heatmapPValues ? { formatter: (value) => typeof value === 'number' ? format(value) : '' } : {}),
      ...(figure.heatmapPValues ? { formatter: (value) => typeof value === 'number' ? fmtP(value) : '—' } : {}) },
    grid: { show: style.showGrid ?? true, borderColor: 'rgba(255,255,255,0.08)', strokeDashArray: 0, padding: { top: outsideLabels ? 28 : 4, right: outsideLabels && horizontalBar ? 48 : 12, bottom: outsideLabels ? 20 : 0, left: 4 },
      xaxis: { lines: { show: Boolean(horizontalBar) } }, yaxis: { lines: { show: !horizontalBar } } },
    legend: { formatter: (name) => compactFigureLabel(labels.seriesName(name)), show: style.showLegend ?? (kind !== 'forest' && series.length > 1), position: 'bottom', fontSize,
      labels: { colors: '#A1A1AA' }, itemMargin: { horizontal: 10, vertical: 4 } },
    stroke: {
      curve: figure.step ? 'stepline' : 'straight',
      lineCap: 'round',
      width: kind === 'scatter' ? 0 : series.map((row) => row.type === 'scatter' ? 0 : row.type === 'rangeArea' ? 0 : kind === 'bar' ? 0 : kind === 'boxPlot' ? style.boxBorderWidth ?? 1.5 : style.lineWidth ?? 2.5),
    },
    // Heatmap: opacidade em número (uma lista deixava a cor das células em "rgba(…, NaN)", ou seja, preta).
    fill: { opacity: kind === 'heatmap' ? 1 : series.map((row) => row.type === 'rangeArea' ? .18 : kind === 'bar' || kind === 'boxPlot' ? style.barOpacity ?? 1 : 1) },
    markers: {
      size: kind === 'forest' ? 2 : kind === 'scatter' ? style.markerSize ?? 4 : series.map((row) => row.type === 'scatter' ? style.markerSize ?? 4 : style.markerSize ?? 0),
      strokeColors: '#FFFFFF', strokeWidth: 1.5, hover: { sizeOffset: 3 },
      discrete: [...(kind === 'forest' ? series.flatMap((_, index) => style.pointColors?.[`${visibleIndexes[index]}:1`] ? [] : [{ seriesIndex: index, dataPointIndex: 1, size: 5, fillColor: style.colors?.[0] ?? colors[0], strokeColor: style.colors?.[0] ?? colors[0] }]) : []), ...pointMarkers],
    },
    plotOptions: {
      bar: { horizontal: !!figure.horizontal || kind === 'dumbbell', borderRadius: 4, borderRadiusApplication: 'end',
        dataLabels: { position: apexLabelPosition, hideOverflowingLabels: !outsideLabels },
        columnWidth: kind === 'boxPlot' ? `${style.boxWidth ?? 58}%` : style.barThickness ? String(style.barThickness) : `${(style.categoryPercentage ?? .58) * 100}%`,
        barHeight: style.barThickness ? String(style.barThickness) : `${(style.categoryPercentage ?? .58) * 100}%`,

        ...(kind === 'dumbbell' ? { isDumbbell: true, dumbbellColors: [[colors[0], colors[1]]] } : {}) },
      boxPlot: { colors: { upper: style.colors?.[0] ?? APEX_COLORS[0], lower: style.colors?.[1] ?? '#BAE6FD' } },
      heatmap: { colorScale: figure.colorDomain ? { min: figure.colorDomain[0], max: figure.colorDomain[1] } : undefined, radius: 4, shadeIntensity: customHeatmapRanges?.length || figure.heatmapPValues ? 0 : .6, distributed: false,
        ...(customHeatmapRanges?.length
          ? { colorScale: { ranges: customHeatmapRanges } }
          : figure.heatmapPValues
            ? { colorScale: { ranges: P_VALUE_RANGES } }
            : {}) },
    },
    xaxis: {
      type: coordinateX && numericX ? 'numeric' : 'category',
      ...(niceX ? { min: niceX.min, max: niceX.max, stepSize: niceX.step }
        : { ...(forestRange ?? {}), tickAmount: coordinateX && numericX ? 6 : lineCategoryCount > 12 ? 6 : 10 }),
      axisBorder: { show: false }, axisTicks: { show: false },
      title: { text: style.axisX !== undefined ? (horizontalBar ? figure.yLabel : figure.xLabel) : readableAxisTitle(horizontalBar ? figure.yLabel : figure.xLabel), style: { fontSize, fontWeight: 400, color: '#A1A1AA' } },
      labels: {
        rotate: verticalBarCategories > 6 ? -35 : 0,
        rotateAlways: verticalBarCategories > 10,
        // Série com datas como categoria (60 meses): cortar vira "2…" em todas; sem corte, o Apex esconde as que se sobrepõem.
        // Valores das barras deitadas também não se cortam ("20" virava ".20" com o eixo estreito).
        trim: kind === 'line' || kind === 'rangeArea' || horizontalBar ? false : verticalBarCategories <= 6,
        hideOverlappingLabels: true,
        ...(verticalBarCategories > 6 ? { maxHeight: 96 } : {}),
        style: { fontSize, colors: '#A1A1AA' },
        formatter: (value) => (coordinateX && numericX) || horizontalBar ? xFormat(value) : compactFigureLabel(categoryLabel(value)),
      },
    },
    yaxis: {
      title: { text: style.axisY !== undefined ? (horizontalBar ? figure.xLabel : figure.yLabel) : readableAxisTitle(horizontalBar ? figure.xLabel : figure.yLabel), style: { fontSize, fontWeight: 400, color: '#A1A1AA' } },
      ...(kind === 'forest' && figure.rowLabels ? {
        min: figure.rowLabels.length === 1 ? -.5 : 0,
        max: figure.rowLabels.length === 1 ? .5 : figure.rowLabels.length - 1,
        tickAmount: Math.max(figure.rowLabels.length - 1, 2),
        labels: { style: { fontSize, colors: '#A1A1AA' }, formatter: (value) => Number.isInteger(value) ? figure.rowLabels![value] ?? '' : '' },
      } : {
        // "Acima": o Apex prende o número dentro da área do gráfico, então a maior barra precisa de folga no eixo de
        // valores; sem ela o número cai em cima da própria barra.
        ...(outsideLabels && !figure.stacked ? { max: (max: number) => (max > 0 ? niceCeil(max * 1.15) : max), min: (min: number) => (min < 0 ? -niceCeil(-min * 1.15) : min) } : {}),
        ...(figure.valueMax !== undefined ? { max: figure.valueMax } : {}),
        // Barras deitadas: o eixo de valores (embaixo) usa o tickAmount do yaxis; 5 marcas cabem na metade da tela.
        ...(horizontalBar ? { tickAmount: 5 } : {}),
        labels: {
          style: { fontSize, colors: '#A1A1AA' },
          ...(horizontalBar ? { minWidth: horizontalLabelWidth, maxWidth: 260 } : {}),
          formatter: (value) => horizontalBar ? compactFigureLabel(categoryLabel(value)) : kind === 'heatmap' && typeof value === 'string' ? compactFigureLabel(labels.seriesName(value)) : format(value),
        },
      }),
    },
    tooltip: { theme: 'dark', shared: false, intersect: kind === 'scatter', style: { fontSize: '12px' },
 y: { formatter: figure.heatmapPValues ? (value) => value == null ? '—' : fmtP(value) : format },
      x: { formatter: (value) => figure.exponentiateX ? format(Math.exp(Number(value))) : labels.categories.size ? categoryLabel(value) : typeof value === 'number' ? format(value) : value } },
    annotations: figureAnnotations(figure, style),
    noData: { text: 'Sem valores disponíveis para esta figura' },
  };
}

const EMPTY_APPEARANCE: FigureAppearance = {};

export function ApexFigure({ figure: sourceFigure, expanded = false, editing = false, contextSubtitle, onExpand, onEdit, onAppearanceChange, appearance = EMPTY_APPEARANCE, drawingRequest }: {
  figure: StatisticalFigure; expanded?: boolean; editing?: boolean; contextSubtitle?: string; onExpand?: () => void; onEdit?: () => void; onAppearanceChange?: (style: FigureAppearance) => void; appearance?: FigureAppearance;
  drawingRequest?: FigureDrawingRequest;
}) {
  const figure = useMemo(() => applyFigureAppearance(sourceFigure, appearance), [sourceFigure, appearance]);
  const resolvedSubtitle = appearance.subtitle?.trim() || contextSubtitle?.trim() || undefined;
  const id = useId().replace(/[^a-zA-Z0-9]/g, '');
  const element = useRef<HTMLDivElement | null>(null);
  const root = useRef<HTMLDivElement | null>(null);
  const chart = useRef<ApexCharts | null>(null);
  const [error, setError] = useState('');
  const [ready, setReady] = useState(false);
  const [page, setPage] = useState(0);
  const [sortOpen, setSortOpen] = useState(false);
  const [exportOpen, setExportOpen] = useState(false);
  const [exporting, setExporting] = useState<'png' | 'jpeg' | null>(null);
  const [exportError, setExportError] = useState('');
  const horizontal = figure.horizontal && figure.tipo_apexcharts !== 'forest';
  const [columnPage, setColumnPage] = useState(0);
  const view = useMemo(() => figureViewport(figure, page, columnPage), [figure, page, columnPage]);
  const direct = useFigureDirectEditing({ figure, source: sourceFigure, plotFigure: view.figure,
    seriesIndices: view.rowIndices.filter((_, i) => view.figure.series[i].data.length > 0), appearance, onChange: editing ? onAppearanceChange : undefined, root, chart, ready, drawingRequest });
  const directRef = useRef(direct); directRef.current = direct;
  const paginated = view.pages > 1;
  const pages = view.pages;
  const [nearViewport, setNearViewport] = useState(false);
  useEffect(() => {
    if (!root.current || typeof IntersectionObserver === 'undefined' || expanded) { setNearViewport(true); return; }
    const observer = new IntersectionObserver((entries) => {
      if (entries.some(({ isIntersecting }) => isIntersecting)) { setNearViewport(true); observer.disconnect(); }
    }, { rootMargin: '300px' });
    observer.observe(root.current);
    return () => observer.disconnect();
  }, [expanded]);

  useEffect(() => {
    if (!element.current || !nearViewport) return;
    if (figure.tipo_apexcharts === 'brazilMap' || figure.tipo_apexcharts === 'worldMap' || figure.tipo_apexcharts === 'brazilTerritoryMap') { setReady(true); setError(''); return; }
    let disposed = false;
    let instance: ApexCharts | undefined;
    setReady(false);
    setError('');
    const selected = view.figure;
    const rows = figure.tipo_apexcharts === 'forest' ? selected.rowLabels?.length ?? 1
      : horizontal ? selected.series[0]?.data.length ?? 1 : figure.tipo_apexcharts === 'heatmap' ? selected.series.length : 0;
    const baseHeight = expanded ? Math.max(500, appearance.height ?? 320) : appearance.height ?? 320;
    const height = rows ? Math.min(1000, Math.max(baseHeight, 100 + rows * 26)) : baseHeight;
    void renderer(figure.tipo_apexcharts).then(async (Apex) => {
      if (disposed || !element.current) return;
      const renderedAppearance = { ...appearance, pointColors: Object.fromEntries(
        view.rowIndices.flatMap((originalSeries, renderedSeries) => view.sourcePoints[renderedSeries].flatMap((originalPoint, renderedPoint) => {
          const color = appearance.pointColors?.[`${originalSeries}:${originalPoint}`];
          return color ? [[`${renderedSeries}:${renderedPoint}`, color]] : [];
        })),
      ) };
      instance = new Apex(element.current, apexOptions(selected, `lacir-${id}`, height, renderedAppearance, (series, point) => {
        directRef.current.pickPointColor(view.rowIndices[series], view.sourcePoints[series]?.[point]);
      }, (current) => { if (!disposed && element.current) placeFigureBandsBehindData(element.current, appearance, selected, current.getState()); }));
      chart.current = instance;
      await instance.render();
      if (!disposed && element.current) placeFigureBandsBehindData(element.current, appearance, selected, instance.getState());
      if (!disposed) setReady(true);
    }).catch((reason: unknown) => {
      if (!disposed) setError(reason instanceof Error ? reason.message : 'Não foi possível desenhar o gráfico.');
    });
    return () => {
      disposed = true;
      instance?.destroy();
      if (chart.current === instance) chart.current = null;
    };
  }, [figure, id, view, horizontal, expanded, appearance, nearViewport]);

  const guides = validFigureGuides(figure, appearance);
  const activePage = Math.min(page, Math.max(0, pages - 1));
  const kindLabels: Record<StatisticalFigure['tipo_apexcharts'], string> = {
    bar: 'Barras', line: 'Série', scatter: 'Dispersão', boxPlot: 'Boxplot', heatmap: 'Mapa de calor',
    worldMap: 'Mundo · países e continentes', brazilMap: 'Brasil · UFs', brazilTerritoryMap: 'Brasil · municípios e Regiões de Saúde', dumbbell: 'Comparação', forest: 'Estimativas e IC95%', rangeArea: 'Curva e IC95%',
  };

  const isHeatmapLike = figure.tipo_apexcharts === 'heatmap' || figure.tipo_apexcharts === 'brazilMap' || figure.tipo_apexcharts === 'worldMap' || figure.tipo_apexcharts === 'brazilTerritoryMap';
  const isSortable = isSortableFigure(sourceFigure);
  const isFlippable = isAxisFlippableFigure(sourceFigure);
  const flipAxesActive = Boolean(appearance.flipAxes);
  const currentSort = appearance.sortOrder ?? 'original';
  const activeSortOption = SORT_ORDER_OPTIONS.find((option) => option.value === currentSort);
  const cardHeatmapScale = useMemo(() => resolveHeatmapScale({
    heatmapScaleMode: appearance.heatmapScaleMode,
    heatmapPalette: appearance.heatmapPalette,
    heatmapGradientStops: appearance.heatmapGradientStops,
    heatmapLowColor: appearance.heatmapLowColor,
    heatmapHighColor: appearance.heatmapHighColor,
    baseColor: appearance.colors?.[0],
  }), [appearance]);
  const gradientToggleActive = cardHeatmapScale.customActive && cardHeatmapScale.mode === 'gradient';

  const roundedCorners = appearance.exportRoundedCorners ?? true;

  const exportRaster = async (format: 'png' | 'jpeg') => {
    const svg = element.current?.querySelector('svg');
    if (!svg || !ready || exporting) return;
    setExporting(format);
    setExportError('');
    try {
      if (format === 'jpeg') await downloadFigureJpeg(svg, figure, guides, resolvedSubtitle, roundedCorners);
      else await downloadFigurePng(svg, figure, guides, resolvedSubtitle, roundedCorners);
      setExportOpen(false);
    } catch {
      const label = format === 'jpeg' ? 'JPEG' : 'PNG';
      setExportError(`Não foi possível baixar o ${label}. Tente novamente ou escolha SVG.`);
    } finally {
      setExporting(null);
    }
  };

  return <div ref={root} data-guide-tool={editing ? direct.tool : undefined} className={`lacir-figure${editing ? ' lacir-figure--editing' : ''}`} onClickCapture={direct.click} onPointerDownCapture={direct.pointerDown} onPointerMove={direct.pointerMove} onPointerLeave={direct.pointerLeave} onPointerUp={direct.pointerUp} onPointerCancel={direct.pointerCancel} onLostPointerCapture={direct.pointerCancel}>
    <header className="lacir-figure__header">
      <div className="lacir-figure__heading">
        {/* O tipo (barras, boxplot…) fica para leitores de tela: na tela ele repetia o que o gráfico já mostra. */}
        <span className="lacir-figure__kind sr-only">{kindLabels[figure.tipo_apexcharts]}</span>
        <div className="lacir-figure__title"><h3>{figure.titulo}</h3>
          <AnalysisInfo title={figure.titulo} detail={figure.descricao} example={figure.exemplo} note={figure.nota_metodologica} />
        </div>
        {/* Na tela, só o subtítulo escrito pela pessoa; o contexto (grupos, território) vai no arquivo baixado. */}
        {appearance.subtitle?.trim() && <p className="lacir-figure__subtitle">{appearance.subtitle.trim()}</p>}
      </div>
      <div className="lacir-figure__actions">
        {isSortable && onAppearanceChange && (
          <Popover open={sortOpen} onOpenChange={setSortOpen}>
            <PopoverTrigger asChild>
              <button
                type="button"
                className={`lacir-figure-sort-toggle${currentSort !== 'original' ? ' lacir-figure-sort-toggle--active' : ''}`}
                aria-label={`Ordenar ${figure.titulo}`}
                title={currentSort === 'original' ? 'Reordenar gráfico (maior→menor, menor→maior, A–Z)' : `Ordenação: ${activeSortOption?.label ?? 'Ordenar'}`}
              >
                <ArrowUpDown size={13} aria-hidden />
                <span>{currentSort !== 'original' ? (activeSortOption?.shortLabel ?? 'Ordenar') : 'Ordenar'}</span>
              </button>
            </PopoverTrigger>
            <PopoverContent align="end" className="lacir-figure-sort-menu z-[60]">
              <p>Reordenar gráfico</p>
              {SORT_ORDER_OPTIONS.map((option) => {
                const isActive = currentSort === option.value;
                return (
                  <button
                    key={option.value}
                    type="button"
                    aria-pressed={isActive}
                    onClick={() => {
                      onAppearanceChange({ ...appearance, sortOrder: option.value });
                      setSortOpen(false);
                    }}
                  >
                    <span>{option.label}</span>
                    {isActive && <Check size={13} aria-hidden />}
                  </button>
                );
              })}
            </PopoverContent>
          </Popover>
        )}
        {isFlippable && onAppearanceChange && (
          <button
            type="button"
            className={`lacir-figure-action lacir-figure-axis-toggle${flipAxesActive ? ' lacir-figure-action--active' : ''}`}
            aria-pressed={flipAxesActive}
            aria-label={`Inverter eixos X e Y em ${figure.titulo}`}
            title={horizontal ? 'Inverter eixos (exibir barras na vertical)' : 'Inverter eixos (exibir barras na horizontal)'}
            onClick={() => onAppearanceChange(invertFigureAxes(appearance))}
          >
            <ArrowLeftRight size={15} aria-hidden className={horizontal ? 'rotate-90' : undefined} />
            <span>Inverter eixos</span>
          </button>
        )}
        {isHeatmapLike && onAppearanceChange && (
          <button
            type="button"
            className={`lacir-figure-gradient-toggle${gradientToggleActive ? ' lacir-figure-gradient-toggle--active' : ''}`}
            aria-pressed={gradientToggleActive}
            aria-label={gradientToggleActive ? `Desativar modo gradiente em ${figure.titulo}` : `Ativar modo gradiente em ${figure.titulo}`}
            title={gradientToggleActive ? 'Modo gradiente ativo (clique para voltar ao padrão)' : 'Ativar gradiente multicolorido'}
            onClick={() => {
              if (gradientToggleActive) {
                onAppearanceChange({
                  ...appearance,
                  heatmapScaleMode: undefined,
                  heatmapPalette: 'default',
                  heatmapGradientStops: undefined,
                  heatmapLowColor: undefined,
                  heatmapHighColor: undefined,
                });
              } else {
                const stops = cardHeatmapScale.stops.length >= 2
                  ? cardHeatmapScale.stops
                  : [...HEATMAP_PALETTES.thermal.stops];
                onAppearanceChange({
                  ...appearance,
                  heatmapScaleMode: 'gradient',
                  heatmapPalette: appearance.heatmapPalette && appearance.heatmapPalette !== 'default'
                    ? appearance.heatmapPalette
                    : 'thermal',
                  heatmapGradientStops: stops,
                  heatmapLowColor: stops[0],
                  heatmapHighColor: stops[stops.length - 1],
                });
              }
            }}
          >
            <Palette size={13} aria-hidden />
            <span>Gradiente</span>
          </button>
        )}
        {onEdit && <button type="button" className="lacir-figure-icon" aria-label={`Editar ${figure.titulo}`} title="Editar gráfico" onClick={onEdit}><Pencil size={15} aria-hidden /></button>}
        {onExpand && <button type="button" className="lacir-figure-icon" aria-label={`Ampliar ${figure.titulo}`} title="Ampliar gráfico" onClick={onExpand}><Maximize2 size={15} aria-hidden /></button>}
        <Popover open={exportOpen} onOpenChange={(open) => { setExportOpen(open); if (open) setExportError(''); }}>
          <PopoverTrigger asChild><button type="button" className="lacir-figure-action" aria-label={`Exportar ${figure.titulo}`} title="Baixar gráfico em PNG, SVG ou JPEG" aria-busy={Boolean(exporting)}><Download size={15} aria-hidden /><span>Baixar</span><ChevronDown size={12} aria-hidden /></button></PopoverTrigger>
          <PopoverContent align="end" className="lacir-figure-export z-[60]">
            <p>Baixar gráfico</p>
            <button type="button" disabled={!ready || Boolean(exporting)} onClick={() => { void exportRaster('png'); }}>
              {exporting === 'png' ? <LoaderCircle className="animate-spin" size={17} aria-hidden /> : <Image size={17} aria-hidden />}
              <span>{exporting === 'png' ? 'Preparando PNG…' : 'Imagem PNG'}<small>Alta resolução · fundo branco</small></span>
            </button>
            <button type="button" disabled={!ready || Boolean(exporting)} onClick={() => {
              const svg = element.current?.querySelector('svg');
              if (svg) { downloadText(`${figure.figure_id}.svg`, figureSvg(svg, figure.titulo, guides, resolvedSubtitle, roundedCorners), 'image/svg+xml;charset=utf-8'); setExportOpen(false); }
            }}>
              <Image size={17} aria-hidden />
              <span>Vetor SVG<small>Editável · amplia sem perder qualidade</small></span>
            </button>
            <button type="button" disabled={!ready || Boolean(exporting)} onClick={() => { void exportRaster('jpeg'); }}>
              {exporting === 'jpeg' ? <LoaderCircle className="animate-spin" size={17} aria-hidden /> : <Image size={17} aria-hidden />}
              <span>{exporting === 'jpeg' ? 'Preparando JPEG…' : 'Imagem JPEG'}<small>Alta resolução · fundo branco</small></span>
            </button>
            {exportError && <div className="lacir-figure-export__error" role="alert">{exportError}</div>}
          </PopoverContent>
        </Popover>
      </div>
    </header>
    <div className="lacir-figure__canvas">
      <div className={`lacir-figure__viewport${expanded ? ' lacir-figure__viewport--expanded' : ''}`} style={!expanded && appearance.height ? { minHeight: appearance.height } : undefined}>
        <div ref={element} role="img" aria-label={figure.titulo} className={`lacir-figure__plot${roundedCorners ? '' : ' lacir-figure__plot--square'}`}>
          {figure.tipo_apexcharts === 'worldMap' && <Suspense fallback={<p role="status" className="lacir-figure__loading">Preparando mapa mundial…</p>}><WorldCountryFigure figure={figure} color={appearance.colors?.[0] ?? appearance.heatmapHighColor} lowColor={appearance.heatmapLowColor} palette={appearance.heatmapPalette} gradientStops={appearance.heatmapGradientStops} scaleMode={appearance.heatmapScaleMode} continent={appearance.worldContinent} focusMode={appearance.worldFocusMode} highlightBrazil={appearance.worldHighlightBrazil ?? false} hiddenCategories={appearance.hiddenCategories} height={expanded ? Math.max(500, appearance.height ?? 320) : appearance.height ?? 320} onContinentChange={(worldContinent) => onAppearanceChange?.({ ...appearance, worldContinent })} onFocusModeChange={(worldFocusMode) => onAppearanceChange?.({ ...appearance, worldFocusMode })} /></Suspense>}
          {figure.tipo_apexcharts === 'brazilTerritoryMap' && <Suspense fallback={<p role="status" className="lacir-figure__loading">Preparando mapa municipal…</p>}><BrazilTerritoryFigure figure={figure} color={appearance.colors?.[0] ?? appearance.heatmapHighColor} lowColor={appearance.heatmapLowColor} palette={appearance.heatmapPalette} gradientStops={appearance.heatmapGradientStops} scaleMode={appearance.heatmapScaleMode} height={expanded ? Math.max(560, appearance.height ?? 420) : Math.max(420, appearance.height ?? 420)} /></Suspense>}
          {figure.tipo_apexcharts === 'brazilMap' && <BrazilUfFigure figure={figure} color={appearance.colors?.[0] ?? appearance.heatmapHighColor} lowColor={appearance.heatmapLowColor} palette={appearance.heatmapPalette} gradientStops={appearance.heatmapGradientStops} scaleMode={appearance.heatmapScaleMode} crop={appearance.brazilCrop} hideOutside={appearance.brazilHideOutside} showLabels={appearance.brazilShowLabels} hiddenCategories={appearance.hiddenCategories} height={expanded ? Math.max(500, appearance.height ?? 320) : appearance.height ?? 320} onCropChange={(brazilCrop) => onAppearanceChange?.({ ...appearance, brazilCrop })} />}
        </div>
        {!ready && !error && <div role="status" className="lacir-figure__loading">Preparando gráfico…</div>}
      </div>
      {figure.tipo_apexcharts === 'heatmap' && cardHeatmapScale.customActive && (() => {
        const finite = figure.series
          .flatMap((row) => row.data.map((pt) => pt.y))
          .filter((v): v is number => typeof v === 'number' && Number.isFinite(v));
        if (!finite.length) return null;
        const min = finite.reduce((a, b) => Math.min(a, b), Infinity);
        const max = finite.reduce((a, b) => Math.max(a, b), -Infinity);
        return (
          <div
            className="lacir-uf-legend py-1"
            aria-label={`Escala do mapa de calor: ${format(min)} a ${format(max)}`}
          >
            <span>{format(min)}</span>
            <span className="lacir-uf-gradient" style={{ background: cardHeatmapScale.cssGradient }} />
            <span>{format(max)}</span>
          </div>
        );
      })()}
      {!!guides.length && <ul className="lacir-guide-legend" aria-label="Legenda das marcações">{guides.map((guide) => <li key={guide.id}>
        <i style={guide.kind === 'band' ? { background: guide.color, opacity: guide.opacity } : { borderTop: `2px ${guide.dashed ? 'dashed' : 'solid'} ${guide.color}`, height: 0 }} />
  <span data-guide-index={(appearance.guides ?? []).findIndex(({ id }) => id === guide.id)}>{guide.label}</span>
      </li>)}</ul>}
      {direct.hint}
      {direct.overlay}
    </div>
    {error && <p role="alert" className="lacir-figure__error">{error}</p>}
    {paginated && <div className="lacir-figure__pagination">
      <button className="lacir-figure-icon" type="button" disabled={activePage === 0} aria-label="Grupos anteriores" onClick={() => setPage(activePage - 1)}><ChevronLeft size={16} aria-hidden /></button>
      <span>Grupos {view.start + 1}–{view.end} · {activePage + 1}/{pages}</span>
      <button className="lacir-figure-icon" type="button" disabled={activePage + 1 >= pages} aria-label="Próximos grupos" onClick={() => setPage(activePage + 1)}><ChevronRight size={16} aria-hidden /></button>
    </div>}
    {view.columnPages > 1 && <div className="lacir-figure__pagination">
      <button className="lacir-figure-icon" type="button" disabled={view.columnPage === 0} aria-label="Períodos anteriores" onClick={() => setColumnPage(view.columnPage - 1)}><ChevronLeft size={16} aria-hidden /></button>
      <span>Períodos {view.columnPage * FIGURE_PAGE_COLUMNS + 1}–{Math.min((view.columnPage + 1) * FIGURE_PAGE_COLUMNS, view.columnCount)} de {view.columnCount}</span>
      <button className="lacir-figure-icon" type="button" disabled={view.columnPage + 1 >= view.columnPages} aria-label="Próximos períodos" onClick={() => setColumnPage(view.columnPage + 1)}><ChevronRight size={16} aria-hidden /></button>
    </div>}
    {view.thinned && <p className="lacir-figure__note">Curva simplificada para exibição, preservando extremos e limites. Os dados completos estão no CSV e JSON.</p>}
    <footer className="lacir-figure__footer">
      <span className="lacir-figure__sample">n = {figure.n.toLocaleString('pt-BR')}</span>
      {figure.fonte && <span className="lacir-figure__source" title={figure.fonte}>· {figure.fonte}</span>}
    </footer>
  </div>;
}
