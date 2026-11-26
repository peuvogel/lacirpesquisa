/** Fixed browser resource budgets. Never truncate an import to make it fit. */
export const IMPORT_LIMITS = Object.freeze({
  fileBytes: 48 * 1024 * 1024,
  textCharacters: 25_000_000,
  dataRows: 150_000,
  columns: 128,
  cells: 3_000_000,
  sheets: 32,
  zipEntries: 2_048,
  entryBytes: 64 * 1024 * 1024,
  totalBytes: 96 * 1024 * 1024,
});

export type ImportLimits = Readonly<Record<keyof typeof IMPORT_LIMITS, number>>;
type LimitKey = keyof ImportLimits;
const labels: Record<LimitKey, string> = {
  fileBytes: 'arquivo', textCharacters: 'texto colado', dataRows: 'linhas de dados',
  columns: 'colunas', cells: 'células (incluindo cabeçalho e preenchimento)',
  sheets: 'abas', zipEntries: 'entradas ZIP', entryBytes: 'entrada XLSX descompactada',
  totalBytes: 'total XLSX descompactado',
};

const limitMessages: Record<LimitKey, (maximum: string) => string> = {
  fileBytes: (maximum) => `O arquivo excede o limite de ${maximum}.`,
  textCharacters: (maximum) => `O texto colado excede o limite de ${maximum} caracteres.`,
  dataRows: (maximum) => `A tabela excede o limite de ${maximum} linhas de dados.`,
  columns: (maximum) => `A tabela excede o limite de ${maximum} colunas.`,
  cells: (maximum) => `A tabela excede o limite de ${maximum} células (incluindo cabeçalho e preenchimento).`,
  sheets: (maximum) => `A planilha excede o limite de ${maximum} abas.`,
  zipEntries: (maximum) => `O arquivo XLSX excede o limite de ${maximum} entradas ZIP.`,
  entryBytes: (maximum) => `Uma entrada XLSX descompactada excede o limite de ${maximum}.`,
  totalBytes: (maximum) => `O total XLSX descompactado excede o limite de ${maximum}.`,
};

/** A profile is injectable only into pure validators, never into import entrypoints. */
export function validateImportLimit(key: LimitKey, count: number, limits: ImportLimits = IMPORT_LIMITS): void {
  if (!Number.isSafeInteger(count) || count < 0) throw new Error(`Tamanho inválido para ${labels[key]}.`);
  if (count <= limits[key]) return;
  const byteLimit = key === 'fileBytes' || key === 'entryBytes' || key === 'totalBytes';
  const maximum = byteLimit ? `${limits[key] / (1024 * 1024)} MiB` : limits[key].toLocaleString('pt-BR');
  throw new Error(limitMessages[key](maximum));
}

/** Includes the header and rectangular padding, not just populated source cells. */
export function validateTableSize(dataRows: number, columns: number, limits: ImportLimits = IMPORT_LIMITS): void {
  validateImportLimit('dataRows', dataRows, limits);
  validateImportLimit('columns', columns, limits);
  validateImportLimit('cells', (dataRows + 1) * columns, limits);
}

/** XML cells may contain formulas and rich-text runs; bound all DOM elements from table budgets. */
export function validateXmlElementLimit(count: number, limits: ImportLimits = IMPORT_LIMITS): void {
  if (!Number.isSafeInteger(count) || count < 0) throw new Error('Tamanho inválido para a estrutura XML do XLSX.');
  const maximum = (limits.cells * 6) + limits.dataRows + limits.sheets;
  if (!Number.isSafeInteger(maximum) || maximum < 0) throw new Error('Limite inválido para a estrutura XML do XLSX.');
  if (count <= maximum) return;
  throw new Error(`A estrutura XML do XLSX excede o limite de ${maximum.toLocaleString('pt-BR')} elementos.`);
}
