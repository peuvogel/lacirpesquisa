import { axisCategories, plotFraction, plotValue, type PlotState } from './directEditing';
import type { FigureGuide } from './figureAppearance';
import type { StatisticalFigure } from './statisticalFigures';

export interface GuideRect { left: number; top: number; width: number; height: number; guideId: string }
export type GuideSpan = [number, number];
const EPSILON = 1e-9;
export function guideSpan(figure: StatisticalFigure, state: PlotState, guide: FigureGuide): GuideSpan | undefined {
  const a = plotFraction(figure, state, guide.axis, guide.from); const b = plotFraction(figure, state, guide.axis, guide.to ?? '');
  if (!Number.isFinite(a) || !Number.isFinite(b)) return undefined;
  const categories = axisCategories(figure, guide.axis);
  const halfCell = categories?.length ? .5 / categories.length : 0;
  const low = Math.max(0, Math.min(a, b) - halfCell); const high = Math.min(1, Math.max(a, b) + halfCell);
  return high - low > EPSILON ? [low, high] : undefined;
}
export function spanRect(axis: 'x' | 'y', span: GuideSpan, guideId: string): GuideRect {
  return axis === 'x' ? { left: span[0], top: 0, width: span[1] - span[0], height: 1, guideId }
    : { left: 0, top: span[0], width: 1, height: span[1] - span[0], guideId };
}
/** Rectangle subtraction also handles perpendicular bands. Existing paint owns
 * the intersection; no alpha blending or darker overlap is introduced. */
export function subtractGuideRect(rect: GuideRect, obstacle: GuideRect): GuideRect[] {
  const x = Math.max(rect.left, obstacle.left); const y = Math.max(rect.top, obstacle.top);
  const right = Math.min(rect.left + rect.width, obstacle.left + obstacle.width); const bottom = Math.min(rect.top + rect.height, obstacle.top + obstacle.height);
  if (right - x <= EPSILON || bottom - y <= EPSILON) return [rect];
  const parts = [
    { ...rect, height: y - rect.top },
    { ...rect, top: bottom, height: rect.top + rect.height - bottom },
    { ...rect, top: y, width: x - rect.left, height: bottom - y },
    { ...rect, left: right, top: y, width: rect.left + rect.width - right, height: bottom - y },
  ];
  return parts.filter(({ width, height }) => width > EPSILON && height > EPSILON);
}
export function bandRectangles(figure: StatisticalFigure, state: PlotState, guides: FigureGuide[]): GuideRect[] {
  const painted: GuideRect[] = [];
  for (const guide of guides) {
    if (guide.kind !== 'band' || guide.opacity <= 0) continue;
    const span = guideSpan(figure, state, guide); if (!span) continue;
    let parts = [spanRect(guide.axis, span, guide.id)];
    for (const previous of painted) parts = parts.flatMap((part) => subtractGuideRect(part, previous));
    painted.push(...parts);
  }
  return painted;
}
export function bandAt(rectangles: GuideRect[], x: number, y: number): string | undefined {
  return rectangles.find((rect) => x >= rect.left && x <= rect.left + rect.width && y >= rect.top && y <= rect.top + rect.height)?.guideId;
}
/** Stop a new stroke at the first occupied interval, in either direction. */
export function constrainBandStroke(figure: StatisticalFigure, state: PlotState, guides: FigureGuide[], axis: 'x' | 'y', start: number, end: number): GuideSpan | undefined {
  start = Math.max(0, Math.min(1, start)); end = Math.max(0, Math.min(1, end));
  const spans = guides.filter((g) => g.kind === 'band' && g.axis === axis && g.opacity > 0).flatMap((g) => { const span = guideSpan(figure, state, g); return span ? [span] : []; });
  for (const [low, high] of spans) {
    if (start > low + EPSILON && start < high - EPSILON) return undefined;
    if (end >= start && low >= start - EPSILON && end > low) end = Math.max(start, low);
    if (end < start && high <= start + EPSILON && end < high) end = Math.min(start, high);
  }
  return Math.abs(end - start) > EPSILON ? [Math.min(start, end), Math.max(start, end)] : undefined;
}
export function constrainBandMove(figure: StatisticalFigure, state: PlotState, guides: FigureGuide[], guide: FigureGuide, delta: number, part: 'body' | 'start' | 'end'): GuideSpan | undefined {
  const span = guideSpan(figure, state, guide); if (!span) return undefined;
  let low = 0; let high = 1;
  for (const other of guides) {
    if (other.id === guide.id || other.kind !== 'band' || other.axis !== guide.axis || other.opacity <= 0) continue;
    const obstacle = guideSpan(figure, state, other); if (!obstacle) continue;
    if (obstacle[1] <= span[0] + EPSILON) low = Math.max(low, obstacle[1]);
    if (obstacle[0] >= span[1] - EPSILON) high = Math.min(high, obstacle[0]);
  }
  const cell = axisCategories(figure, guide.axis)?.length;
  const step = cell ? 1 / cell : EPSILON;
  if (cell) delta = Math.round(delta * cell) / cell;
  if (part === 'start') return [Math.max(low, Math.min(span[1] - step, span[0] + delta)), span[1]];
  if (part === 'end') return [span[0], Math.min(high, Math.max(span[0] + step, span[1] + delta))];
  delta = Math.max(low - span[0], Math.min(high - span[1], delta));
  return [span[0] + delta, span[1] + delta];
}
export function guideFromSpan(figure: StatisticalFigure, state: PlotState, guide: FigureGuide, span: GuideSpan): FigureGuide {
  const categorical = axisCategories(figure, guide.axis) !== undefined;
  const bounds = { left: 0, top: 0, width: 1, height: 1 };
  const from = plotValue(figure, state, bounds, guide.axis, span[0] + (categorical ? EPSILON : 0));
  const to = plotValue(figure, state, bounds, guide.axis, span[1] - (categorical ? EPSILON : 0));
  return { ...guide, from, to };
}

/** Panel buttons start inside the data domain, rather than at an invisible 0..10. */
export function suggestFigureGuide(figure: StatisticalFigure, guides: FigureGuide[], seed: FigureGuide, preferredAxis?: 'x' | 'y'): FigureGuide | undefined {
  let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
  for (const series of figure.series) for (const point of series.data) {
    if (typeof point.x === 'number' && Number.isFinite(point.x)) { minX = Math.min(minX, point.x); maxX = Math.max(maxX, point.x); }
    for (const y of Array.isArray(point.y) ? point.y : [point.y]) if (typeof y === 'number' && Number.isFinite(y)) { minY = Math.min(minY, y); maxY = Math.max(maxY, y); }
  }
  const range = (min: number, max: number): [number, number] => !Number.isFinite(min) ? [0, 1] : max > min ? [min, max] : [min - Math.max(1, Math.abs(min) * .1), max + Math.max(1, Math.abs(min) * .1)];
  [minX, maxX] = range(minX, maxX); [minY, maxY] = range(minY, maxY);
  if (figure.tipo_apexcharts === 'bar') minY = Math.min(0, minY);
  const axis = preferredAxis ?? (figure.horizontal || figure.tipo_apexcharts === 'forest' || figure.tipo_apexcharts === 'heatmap' ? 'x' : 'y');
  const state: PlotState = { minX, maxX, minY, maxY, isXNumeric: !axisCategories(figure, 'x'), labels: axisCategories(figure, 'x') ?? [] };
  if (seed.kind === 'line') {
    const used = new Set(guides.filter((guide) => guide.kind === 'line' && guide.axis === axis).map(({ from }) => from.trim().replace(',', '.')));
    for (const fraction of [.5, .25, .75, .125, .875, .375, .625]) {
      const from = plotValue(figure, state, { left: 0, top: 0, width: 1, height: 1 }, axis, fraction);
      if (from && !used.has(from)) return { ...seed, axis, from };
    }
    // The draft stays editable even when all suggested positions are occupied.
    return { ...seed, axis, from: '' };
  }
  const occupied = guides.filter((g) => g.kind === 'band' && g.axis === axis && g.opacity > 0).flatMap((g) => { const span = guideSpan(figure, state, g); return span ? [span] : []; }).sort((a, b) => a[0] - b[0]);
  const gaps: GuideSpan[] = []; let end = 0;
  for (const span of occupied) { if (span[0] > end) gaps.push([end, span[0]]); end = Math.max(end, span[1]); }
  if (end < 1) gaps.push([end, 1]);
  const gap = gaps.sort((a, b) => b[1] - b[0] - (a[1] - a[0]))[0];
  if (!gap || gap[1] - gap[0] < EPSILON) return undefined;
  const width = gap[1] - gap[0];
  return guideFromSpan(figure, state, { ...seed, axis }, [gap[0] + width * .15, gap[0] + width * .65]);
}
