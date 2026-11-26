import type { FigureGuide } from './figureAppearance';
import { csvCell } from '@/features/advanced-analysis/exportRun';
import type { StatisticalFigure } from './statisticalFigures';

export function figureCsv(figure: StatisticalFigure): string {
  const width = figure.series.reduce((maximum, { data }) => data.reduce((current, { y }) => Math.max(current, Array.isArray(y) ? y.length : 1), maximum), 1);
  const rows = figure.series.flatMap((series) => series.data.map((point) => {
    const values = Array.isArray(point.y) ? point.y : [point.y];
    return [series.name, point.x, ...Array.from({ length: width }, (_, i) => values[i] ?? ''), point.n ?? '', point.label ?? ''];
  }));
  const header = ['Série', figure.xLabel, ...Array.from({ length: width }, (_, i) => width === 1 ? figure.yLabel : `Valor ${i + 1}`), 'N', 'Identificador'];
  return [header, ...rows].map((row) => row.map(csvCell).join(',')).join('\r\n');
}

/** A standalone SVG includes the card title, optional clinical context subtitle, and white background. */
export function figureSvg(
  svg: SVGSVGElement,
  title: string,
  guides: FigureGuide[] = [],
  subtitle?: string,
  roundedCorners = false,
): string {
  const bounds = svg.getBoundingClientRect();
  const width = Math.max(1, Math.round(bounds.width));
  const height = Math.max(1, Math.round(bounds.height));
  const hasSubtitle = Boolean(subtitle?.trim());
  const topHeader = hasSubtitle ? 54 : 38;
  const totalHeight = height + topHeader + guides.length * 20;
  const radius = roundedCorners ? 14 : 0;
  const namespace = 'http://www.w3.org/2000/svg';
  const root = document.createElementNS(namespace, 'svg');
  // Sem setAttribute('xmlns'): o XMLSerializer já escreve o namespace, e repetir gerava xmlns duplicado (XML inválido).
  root.setAttribute('width', String(width));
  root.setAttribute('height', String(totalHeight));
  root.setAttribute('viewBox', `0 0 ${width} ${totalHeight}`);

  const container = roundedCorners ? document.createElementNS(namespace, 'g') : root;
  if (roundedCorners) {
    const defs = document.createElementNS(namespace, 'defs');
    const clipPath = document.createElementNS(namespace, 'clipPath');
    clipPath.setAttribute('id', 'lacir-export-clip');
    const clipRect = document.createElementNS(namespace, 'rect');
    clipRect.setAttribute('x', '0');
    clipRect.setAttribute('y', '0');
    clipRect.setAttribute('width', String(width));
    clipRect.setAttribute('height', String(totalHeight));
    clipRect.setAttribute('rx', String(radius));
    clipRect.setAttribute('ry', String(radius));
    clipPath.append(clipRect);
    defs.append(clipPath);
    root.append(defs);
    container.setAttribute('clip-path', 'url(#lacir-export-clip)');
  }

  const background = document.createElementNS(namespace, 'rect');
  background.setAttribute('width', '100%');
  background.setAttribute('height', '100%');
  background.setAttribute('fill', '#ffffff');
  if (roundedCorners) {
    background.setAttribute('rx', String(radius));
    background.setAttribute('ry', String(radius));
  }
  container.append(background);
  const text = document.createElementNS(namespace, 'text');
  text.setAttribute('x', '12'); text.setAttribute('y', '23'); text.setAttribute('fill', '#1e293b');
  text.setAttribute('font-family', 'Arial, sans-serif'); text.setAttribute('font-size', '14'); text.setAttribute('font-weight', '600');
  text.textContent = title;
  container.append(text);
  if (hasSubtitle) {
    const sub = document.createElementNS(namespace, 'text');
    sub.setAttribute('x', '12'); sub.setAttribute('y', '40'); sub.setAttribute('fill', '#64748b');
    sub.setAttribute('font-family', 'Arial, sans-serif'); sub.setAttribute('font-size', '11');
    sub.textContent = subtitle!.trim();
    container.append(sub);
  }
  const clone = svg.cloneNode(true) as SVGSVGElement;
  // The screen is transparent on a dark page; exports use paper and readable ink.
  clone.style.background = 'transparent';
  clone.querySelectorAll<SVGElement>('text, tspan, .apexcharts-legend-text').forEach((element) => {
    const ink = (element.style.fill || element.getAttribute('fill') || '').toLowerCase().replace(/\s+/g, '');
    if (['#a1a1aa', '#cbd5e1', 'rgb(161,161,170)', 'rgb(203,213,225)'].includes(ink)) {
      element.setAttribute('fill', '#475569'); element.style.fill = '#475569';
    }
    if (element.classList.contains('apexcharts-legend-text')) element.style.color = '#475569';
  });
  clone.querySelectorAll<SVGElement>('.apexcharts-gridline').forEach((line) => { line.setAttribute('stroke', '#e8ebf0'); });
  // Célula sem valor no mapa de calor: cinza-claro no papel (na tela ela fica neutra pelo CSS).
  clone.querySelectorAll<SVGElement>('.apexcharts-heatmap-rect:not([val])').forEach((cell) => { cell.setAttribute('fill', '#f1f5f9'); });
  // SVG images containing foreignObject taint canvas export. Apex embeds only
  // its stylesheet there; keep those rules as SVG style and preserve other content.
  clone.querySelectorAll('foreignObject').forEach((foreign) => {
    if (![...foreign.children].every((child) => child.tagName.toLowerCase() === 'style')) return;
    const style = document.createElementNS(namespace, 'style');
    style.textContent = foreign.textContent;
    foreign.replaceWith(style);
  });
  clone.setAttribute('x', '0'); clone.setAttribute('y', String(topHeader)); clone.setAttribute('width', String(width)); clone.setAttribute('height', String(height));
  container.append(clone);
  guides.forEach((guide, index) => {
    const y = height + topHeader + 10 + index * 20;
    const mark = document.createElementNS(namespace, guide.kind === 'band' ? 'rect' : 'line');
    if (guide.kind === 'band') { mark.setAttribute('x', '12'); mark.setAttribute('y', String(y - 7)); mark.setAttribute('width', '20'); mark.setAttribute('height', '9'); mark.setAttribute('fill', guide.color); mark.setAttribute('opacity', String(guide.opacity)); }
    else { mark.setAttribute('x1', '12'); mark.setAttribute('x2', '32'); mark.setAttribute('y1', String(y - 2)); mark.setAttribute('y2', String(y - 2)); mark.setAttribute('stroke', guide.color); mark.setAttribute('stroke-width', '2'); if (guide.dashed) mark.setAttribute('stroke-dasharray', '5 3'); }
    container.append(mark);
    const label = document.createElementNS(namespace, 'text'); label.setAttribute('x', '40'); label.setAttribute('y', String(y + 2)); label.setAttribute('font-family', 'Arial, sans-serif'); label.setAttribute('font-size', '11'); label.setAttribute('fill', '#64748b'); label.textContent = guide.label; container.append(label);
  });
  if (roundedCorners) {
    root.append(container);
    const border = document.createElementNS(namespace, 'rect');
    border.setAttribute('x', '0.5');
    border.setAttribute('y', '0.5');
    border.setAttribute('width', String(Math.max(0, width - 1)));
    border.setAttribute('height', String(Math.max(0, totalHeight - 1)));
    border.setAttribute('rx', String(radius - 0.5));
    border.setAttribute('ry', String(radius - 0.5));
    border.setAttribute('fill', 'none');
    border.setAttribute('stroke', '#e2e8f0');
    border.setAttribute('stroke-width', '1');
    root.append(border);
  }
  return new XMLSerializer().serializeToString(root);
}

function traceRoundedRectPath(ctx: CanvasRenderingContext2D, w: number, h: number, r: number) {
  const radius = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(radius, 0);
  ctx.lineTo(w - radius, 0);
  ctx.quadraticCurveTo(w, 0, w, radius);
  ctx.lineTo(w, h - radius);
  ctx.quadraticCurveTo(w, h, w - radius, h);
  ctx.lineTo(radius, h);
  ctx.quadraticCurveTo(0, h, 0, h - radius);
  ctx.lineTo(0, radius);
  ctx.quadraticCurveTo(0, 0, radius, 0);
  ctx.closePath();
}

async function downloadFigureRaster(
  svg: SVGSVGElement,
  figure: StatisticalFigure,
  format: 'png' | 'jpeg',
  guides: FigureGuide[] = [],
  subtitle?: string,
  roundedCorners = false,
): Promise<void> {
  const xml = figureSvg(svg, figure.titulo, guides, subtitle, roundedCorners);
  const source = URL.createObjectURL(new Blob([xml], { type: 'image/svg+xml;charset=utf-8' }));
  const mime = format === 'jpeg' ? 'image/jpeg' : 'image/png';
  const ext = format === 'jpeg' ? 'jpg' : 'png';
  const label = format === 'jpeg' ? 'JPEG' : 'PNG';
  try {
    const image = new Image();
    await new Promise<void>((resolve, reject) => {
      const timeout = setTimeout(() => reject(new Error('A imagem demorou a ser preparada.')), 10000);
      image.onload = () => { clearTimeout(timeout); resolve(); };
      image.onerror = () => { clearTimeout(timeout); reject(new Error('Não foi possível preparar a imagem.')); };
      image.src = source;
    });
    const scale = 3;
    const canvas = document.createElement('canvas');
    canvas.width = image.naturalWidth * scale;
    canvas.height = image.naturalHeight * scale;
    const context = canvas.getContext('2d');
    if (!context) throw new Error('O navegador não disponibilizou a exportação da imagem.');
    if (format === 'jpeg') {
      // Paint solid white background first so JPEG (no alpha channel) never renders black corners.
      context.fillStyle = '#ffffff';
      context.fillRect(0, 0, canvas.width, canvas.height);
    } else if (roundedCorners) {
      traceRoundedRectPath(context, canvas.width, canvas.height, 14 * scale);
      context.clip();
    }
    context.drawImage(image, 0, 0, canvas.width, canvas.height);
    const blob = await new Promise<Blob>((resolve, reject) =>
      canvas.toBlob(
        (result) => (result ? resolve(result) : reject(new Error(`Falha ao criar o ${label}.`))),
        mime,
        format === 'jpeg' ? 0.98 : undefined,
      ),
    );
    const uri = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.download = `${figure.figure_id}.${ext}`;
    link.href = uri;
    link.click();
    setTimeout(() => URL.revokeObjectURL(uri), 1000);
  } finally {
    URL.revokeObjectURL(source);
  }
}

export async function downloadFigurePng(
  svg: SVGSVGElement,
  figure: StatisticalFigure,
  guides: FigureGuide[] = [],
  subtitle?: string,
  roundedCorners = false,
): Promise<void> {
  return downloadFigureRaster(svg, figure, 'png', guides, subtitle, roundedCorners);
}

export async function downloadFigureJpeg(
  svg: SVGSVGElement,
  figure: StatisticalFigure,
  guides: FigureGuide[] = [],
  subtitle?: string,
  roundedCorners = false,
): Promise<void> {
  return downloadFigureRaster(svg, figure, 'jpeg', guides, subtitle, roundedCorners);
}
