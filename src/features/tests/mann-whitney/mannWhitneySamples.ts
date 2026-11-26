/**
 * Amostras do Mann–Whitney a partir da tabela. No formato "uma coluna por grupo", uma coluna de contexto
 * (Ano, Mês, Data, Período) não é grupo, e as linhas de total e o rodapé "Fonte:"/"Nota:" do DATASUS não são
 * observações. Usado pela prévia dos grupos e pelo cálculo (worker), para os dois contarem as mesmas linhas.
 */
import { prepareGroupedSamples, type GroupedSampleFormat } from '@/shared/data-input/groupedSamples';
import { isRowEnabled, type TableDocument } from '@/shared/data-input/tableDocument';

export function isContextHeader(header: string): boolean {
  const normalized = header.normalize('NFD').replace(/[̀-ͯ]/g, '').toLocaleLowerCase('pt-BR').trim();
  return /^(?:ano|mes|data|periodo)(?:\b|_)/.test(normalized);
}

export function isTotalLabel(label: string): boolean {
  return /^total(?: geral)?$/i.test(label.trim());
}

export function prepareMannWhitneySamples(
  document: TableDocument,
  format: GroupedSampleFormat,
  recognizedColumns: Record<string, number>,
) {
  const contextIndex = format === 'wide'
    ? document.columns.findIndex((column) => isContextHeader(column.name)) : -1;
  if (contextIndex < 0) return prepareGroupedSamples(document, 'mann-whitney', format, recognizedColumns);
  const footerIndex = document.rows.findIndex((row) => /^(?:fonte\s*:|notas?\s*:)/i.test(row[contextIndex]?.trim() ?? '')
    && row.every((cell, index) => index === contextIndex || !cell.trim()));
  const samplesOnly = {
    ...document,
    rowsEnabled: document.rows.map((row, index) => isRowEnabled(document, index)
      && !isTotalLabel(row[contextIndex] ?? '') && (footerIndex < 0 || index < footerIndex)),
  };
  return prepareGroupedSamples(samplesOnly, 'mann-whitney', format, recognizedColumns);
}
