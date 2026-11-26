import { csvCell, downloadText } from '@/features/advanced-analysis/exportRun';

export interface ExportableTable {
  title: string;
  subtitle?: string;
  filename: string;
  headers: string[];
  rows: string[][];
}

function sanitizeCell(value: string): string {
  return value.replace(/[\r\n\t]+/g, ' ').trim();
}

function escapeXml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function truncateText(value: string, maxChars: number): string {
  if (value.length <= maxChars) return value;
  return `${value.slice(0, Math.max(1, maxChars - 1)).trimEnd()}…`;
}

function isNumericColumn(rows: string[][], columnIndex: number): boolean {
  if (columnIndex === 0) return false;
  const nonEmpty = rows
    .map((row) => sanitizeCell(row[columnIndex] ?? ''))
    .filter((cell) => cell.length > 0 && cell !== '—' && cell !== 'n/d');
  if (!nonEmpty.length) return false;
  const numericLike = nonEmpty.filter((cell) =>
    /^[<>≤≥+\-−]?[0-9]+([.,][0-9]+)?(\s*(a|–|-|±)\s*[+\-−]?[0-9]+([.,][0-9]+)?)?%?$/i.test(cell),
  );
  return numericLike.length / nonEmpty.length >= 0.7;
}

export function tableToCsv(table: ExportableTable): string {
  const header = table.headers.map(sanitizeCell);
  const rows = table.rows.map((row) =>
    table.headers.map((_, index) => sanitizeCell(row[index] ?? '')),
  );
  return [header, ...rows].map((row) => row.map(csvCell).join(',')).join('\r\n');
}

/** Tab-separated text that pastes cleanly into Excel, Google Sheets, Word, and plain editors. */
export function tableToClipboardText(table: ExportableTable): string {
  const header = table.headers.map(sanitizeCell).join('\t');
  const body = table.rows.map((row) =>
    table.headers.map((_, index) => sanitizeCell(row[index] ?? '')).join('\t'),
  );
  return [header, ...body].join('\n');
}

/** Readable aligned plain text for .txt downloads. */
export function tableToPlainText(table: ExportableTable): string {
  const headers = table.headers.map(sanitizeCell);
  const rows = table.rows.map((row) =>
    headers.map((_, index) => sanitizeCell(row[index] ?? '')),
  );
  const rightAligned = headers.map((_, index) => isNumericColumn(rows, index));
  const widths = headers.map((header, index) =>
    Math.max(header.length, ...rows.map((row) => row[index].length)),
  );
  const formatRow = (cells: string[]) =>
    cells
      .map((cell, index) =>
        rightAligned[index] ? cell.padStart(widths[index]) : cell.padEnd(widths[index]),
      )
      .join('  ');

  const lines: string[] = [table.title.trim()];
  if (table.subtitle?.trim()) lines.push(table.subtitle.trim());
  lines.push('');
  lines.push(formatRow(headers));
  lines.push(widths.map((width) => '─'.repeat(Math.max(1, width))).join('  '));
  for (const row of rows) lines.push(formatRow(row));
  return lines.join('\n');
}

/** Pure SVG vector table (no foreignObject) so both SVG export and Canvas PNG rasterization stay crisp and untainted. */
export function tableToSvg(table: ExportableTable): string {
  const headers = table.headers.map(sanitizeCell);
  const rows = table.rows.map((row) =>
    headers.map((_, index) => sanitizeCell(row[index] ?? '')),
  );
  const rightAligned = headers.map((_, index) => isNumericColumn(rows, index));

  const padX = 20;
  const padY = 18;
  const cellPadX = 12;
  const headerRowHeight = 34;
  const bodyRowHeight = 30;
  const fontFamily = 'Arial, Helvetica, sans-serif';
  const charWidth = 7.1;
  const headerCharWidth = 7.5;
  const maxColWidth = 320;
  const minColWidth = 68;

  const colWidths = headers.map((header, index) => {
    const maxBodyChars = rows.reduce((best, row) => Math.max(best, row[index].length), 0);
    const needed = Math.max(
      header.length * headerCharWidth + cellPadX * 2,
      maxBodyChars * charWidth + cellPadX * 2,
    );
    return Math.round(Math.min(maxColWidth, Math.max(minColWidth, needed)));
  });

  const tableWidth = Math.max(360, colWidths.reduce((sum, w) => sum + w, 0));
  const totalColsWidth = colWidths.reduce((sum, w) => sum + w, 0);
  if (totalColsWidth < tableWidth && colWidths.length > 0) {
    colWidths[0] += tableWidth - totalColsWidth;
  }

  const titleText = sanitizeCell(table.title);
  const subtitleText = table.subtitle ? sanitizeCell(table.subtitle) : '';
  const hasSubtitle = subtitleText.length > 0;
  const titleBlockHeight = hasSubtitle ? 44 : 26;
  const width = tableWidth + padX * 2;
  const tableTop = padY + titleBlockHeight + 10;
  const tableHeight = headerRowHeight + rows.length * bodyRowHeight;
  const height = tableTop + tableHeight + padY;
  const radius = 12;

  const parts: string[] = [
    `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">`,
    `<rect x="0.5" y="0.5" width="${width - 1}" height="${height - 1}" rx="${radius}" ry="${radius}" fill="#ffffff" stroke="#e2e8f0" stroke-width="1"/>`,
    `<text x="${padX}" y="${padY + 15}" fill="#0f172a" font-family="${fontFamily}" font-size="14" font-weight="600">${escapeXml(truncateText(titleText, Math.floor(tableWidth / 8)))}</text>`,
  ];

  if (hasSubtitle) {
    parts.push(
      `<text x="${padX}" y="${padY + 33}" fill="#64748b" font-family="${fontFamily}" font-size="11">${escapeXml(truncateText(subtitleText, Math.floor(tableWidth / 6.2)))}</text>`,
    );
  }

  // Header band
  parts.push(
    `<rect x="${padX}" y="${tableTop}" width="${tableWidth}" height="${headerRowHeight}" rx="6" ry="6" fill="#f8fafc"/>`,
    `<line x1="${padX}" y1="${tableTop + headerRowHeight}" x2="${padX + tableWidth}" y2="${tableTop + headerRowHeight}" stroke="#cbd5e1" stroke-width="1.25"/>`,
  );

  let cursorX = padX;
  headers.forEach((header, index) => {
    const colW = colWidths[index];
    const alignRight = rightAligned[index];
    const maxChars = Math.max(4, Math.floor((colW - cellPadX * 2) / headerCharWidth));
    const x = alignRight ? cursorX + colW - cellPadX : cursorX + cellPadX;
    const anchor = alignRight ? 'end' : 'start';
    parts.push(
      `<text x="${x}" y="${tableTop + 21}" text-anchor="${anchor}" fill="#334155" font-family="${fontFamily}" font-size="11.5" font-weight="600">${escapeXml(truncateText(header, maxChars))}</text>`,
    );
    cursorX += colW;
  });

  // Body rows
  rows.forEach((row, rowIndex) => {
    const rowY = tableTop + headerRowHeight + rowIndex * bodyRowHeight;
    if (rowIndex % 2 === 1) {
      parts.push(
        `<rect x="${padX}" y="${rowY}" width="${tableWidth}" height="${bodyRowHeight}" fill="#f8fafc" fill-opacity="0.55"/>`,
      );
    }
    let cellX = padX;
    row.forEach((cell, colIndex) => {
      const colW = colWidths[colIndex];
      const alignRight = rightAligned[colIndex];
      const maxChars = Math.max(4, Math.floor((colW - cellPadX * 2) / charWidth));
      const x = alignRight ? cellX + colW - cellPadX : cellX + cellPadX;
      const anchor = alignRight ? 'end' : 'start';
      const weight = colIndex === 0 ? ' font-weight="500"' : '';
      parts.push(
        `<text x="${x}" y="${rowY + 19}" text-anchor="${anchor}" fill="#1e293b" font-family="${fontFamily}" font-size="12"${weight}>${escapeXml(truncateText(cell || '—', maxChars))}</text>`,
      );
      cellX += colW;
    });
    const lineY = rowY + bodyRowHeight;
    parts.push(
      `<line x1="${padX}" y1="${lineY}" x2="${padX + tableWidth}" y2="${lineY}" stroke="#e2e8f0" stroke-width="1"/>`,
    );
  });

  parts.push('</svg>');
  return parts.join('');
}

export function downloadTableSvg(table: ExportableTable): void {
  downloadText(`${table.filename}.svg`, tableToSvg(table), 'image/svg+xml;charset=utf-8');
}

export function downloadTableCsv(table: ExportableTable): void {
  downloadText(`${table.filename}.csv`, tableToCsv(table), 'text/csv;charset=utf-8');
}

export function downloadTableText(table: ExportableTable): void {
  downloadText(`${table.filename}.txt`, tableToPlainText(table), 'text/plain;charset=utf-8');
}

export async function downloadTablePng(table: ExportableTable): Promise<void> {
  const xml = tableToSvg(table);
  const source = URL.createObjectURL(new Blob([xml], { type: 'image/svg+xml;charset=utf-8' }));
  try {
    const image = new Image();
    await new Promise<void>((resolve, reject) => {
      const timeout = setTimeout(() => reject(new Error('A imagem demorou a ser preparada.')), 10_000);
      image.onload = () => { clearTimeout(timeout); resolve(); };
      image.onerror = () => { clearTimeout(timeout); reject(new Error('Não foi possível preparar a imagem.')); };
      image.src = source;
    });
    const maxCanvasDim = 12_000;
    const rawScale = 3;
    const safeScale = Math.min(
      rawScale,
      maxCanvasDim / Math.max(1, image.naturalWidth),
      maxCanvasDim / Math.max(1, image.naturalHeight),
    );
    const scale = Math.max(1, safeScale);
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(image.naturalWidth * scale);
    canvas.height = Math.round(image.naturalHeight * scale);
    const context = canvas.getContext('2d');
    if (!context) throw new Error('O navegador não disponibilizou a exportação da imagem.');
    context.drawImage(image, 0, 0, canvas.width, canvas.height);
    const blob = await new Promise<Blob>((resolve, reject) =>
      canvas.toBlob(
        (result) => (result ? resolve(result) : reject(new Error('Falha ao criar o PNG.'))),
        'image/png',
      ),
    );
    const uri = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.download = `${table.filename}.png`;
    link.href = uri;
    link.click();
    window.setTimeout(() => URL.revokeObjectURL(uri), 1_000);
  } finally {
    URL.revokeObjectURL(source);
  }
}

export async function copyTableText(table: ExportableTable): Promise<void> {
  const text = tableToClipboardText(table);
  if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
    await navigator.clipboard.writeText(text);
    return;
  }
  const textarea = document.createElement('textarea');
  textarea.value = text;
  textarea.setAttribute('readonly', '');
  textarea.style.position = 'fixed';
  textarea.style.opacity = '0';
  document.body.appendChild(textarea);
  textarea.select();
  const ok = document.execCommand('copy');
  document.body.removeChild(textarea);
  if (!ok) throw new Error('Não foi possível copiar a tabela.');
}

