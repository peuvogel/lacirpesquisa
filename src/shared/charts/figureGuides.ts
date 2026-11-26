import type ApexCharts from 'apexcharts';
import { axisCategories, plotState } from './directEditing';
import { bandRectangles } from './guideGeometry';
import type { ApexOptions } from 'apexcharts';
import type { FigureAppearance, FigureGuide } from './figureAppearance';
import type { StatisticalFigure } from './statisticalFigures';

export function guideCoordinate(figure: StatisticalFigure, guide: FigureGuide, raw: string): number | string | undefined {
  if (!raw.trim()) return undefined;
  const categories = axisCategories(figure, guide.axis);
  if (categories) return categories.includes(raw) ? raw : undefined;
  const value = Number(raw.trim().replace(',', '.'));
  if (!Number.isFinite(value)) return undefined;
  if (guide.axis === 'x' && figure.exponentiateX) return value > 0 ? Math.log(value) : undefined;
  return value;
}

export function validFigureGuides(figure: StatisticalFigure, style: FigureAppearance): FigureGuide[] {
  return (style.guides ?? []).filter((guide) => guideCoordinate(figure, guide, guide.from) !== undefined
    && (guide.kind === 'line' || guideCoordinate(figure, guide, guide.to ?? '') !== undefined));
}

export function figureAnnotations(figure: StatisticalFigure, style: FigureAppearance): NonNullable<ApexOptions['annotations']> {
  const xaxis: NonNullable<NonNullable<ApexOptions['annotations']>['xaxis']> = [];
  const yaxis: NonNullable<NonNullable<ApexOptions['annotations']>['yaxis']> = [];
  if (figure.reference !== undefined) {
    if (figure.tipo_apexcharts === 'forest' || figure.horizontal) xaxis.push({ x: figure.reference, borderColor: '#64748B', strokeDashArray: 4 });
    else yaxis.push({ y: figure.reference, borderColor: '#64748B', strokeDashArray: 4 });
  }
  for (const guide of validFigureGuides(figure, style)) {
    let start = guideCoordinate(figure, guide, guide.from)!;
    let end = guide.kind === 'band' ? guideCoordinate(figure, guide, guide.to ?? '') : undefined;
    if (typeof start === 'number' && typeof end === 'number' && start > end) [start, end] = [end, start];
    const fields = { id: guide.id, borderColor: guide.color, borderWidth: guide.kind === 'band' ? 0 : 2,
      strokeDashArray: guide.kind === 'line' && guide.dashed ? 6 : 0, fillColor: guide.color, opacity: guide.kind === 'band' ? guide.opacity : 1 };
    if (guide.axis === 'x') xaxis.push({ ...fields, x: start, ...(end === undefined ? {} : { x2: end }) });
    else yaxis.push({ ...fields, y: start, ...(end === undefined ? {} : { y2: end }) });
  }
  return { xaxis, yaxis };
}

/** Paint in one layer below data, subtracting older paint even across axes.
 * Reading the renderer's actual bounds keeps interaction, export and drawing aligned. */
export function placeFigureBandsBehindData(host: Element, style: FigureAppearance, figure?: StatisticalFigure, state?: ApexCharts.ChartState): void {
  const ids = new Set((style.guides ?? []).filter(({ kind }) => kind === 'band').map(({ id }) => id));
  const inner = host.querySelector('.apexcharts-inner');
  if (!inner) return;
  const rectangles = [...inner.querySelectorAll('.apexcharts-annotation-rect')].filter((node) => [...node.classList].some((name) => ids.has(name)));
  inner.querySelectorAll('.lacir-reference-background').forEach((node) => node.remove());
  if (!ids.size) return;
  const background = document.createElementNS('http://www.w3.org/2000/svg', 'g');
  background.setAttribute('class', 'lacir-reference-background');
  background.setAttribute('pointer-events', 'none');
  inner.insertBefore(background, inner.firstChild);
  if (figure && state && state.gridWidth > 0 && state.gridHeight > 0) {
    rectangles.forEach((rectangle) => rectangle.remove());
    const guides = new Map((style.guides ?? []).map((guide) => [guide.id, guide]));
    for (const part of bandRectangles(figure, plotState(figure, state), style.guides ?? [])) {
      const guide = guides.get(part.guideId)!;
      const rect = document.createElementNS('http://www.w3.org/2000/svg', 'rect');
      rect.setAttribute('class', 'apexcharts-annotation-rect');
      rect.setAttribute('data-guide-id', guide.id);
      rect.setAttribute('x', String(part.left * state.gridWidth)); rect.setAttribute('y', String(part.top * state.gridHeight));
      rect.setAttribute('width', String(part.width * state.gridWidth)); rect.setAttribute('height', String(part.height * state.gridHeight));
      rect.setAttribute('fill', guide.color); rect.setAttribute('fill-opacity', String(guide.opacity));
      rect.setAttribute('stroke', 'none');
      background.append(rect);
    }
  } else rectangles.forEach((rectangle) => background.append(rectangle));
}
