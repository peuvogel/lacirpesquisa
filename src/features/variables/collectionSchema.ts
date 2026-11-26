/**
 * Esquema das abas que o script Python grava ao lado da aba `dados` e que o site lê na reimportação.
 * O script tem uma cópia literal destas listas (`ABAS_METADADOS` em lacir_coleta.py); o teste
 * `collectionSchema.test.ts` confere que as duas cópias continuam iguais.
 */
import type {
  CollectionContext, CollectionMetadata, ColumnMetadata, DownloadProvenance, ExtractionFlowStep,
} from './types';

export const COLLECTION_FORMAT = 'lacir-coleta' as const;
export const COLLECTION_VERSION = 1;

export const SHEET_COLUMNS = {
  metadados: ['variavel', 'rotulo', 'fonte_primaria', 'ferramenta_extracao', 'sistema', 'tabela_codigo_filtro', 'periodo', 'unidade',
    'transformacao', 'url_caminho', 'data_acesso', 'versao_competencia', 'sha256', 'documentacao'],
  proveniencia: ['url', 'arquivo', 'fonte', 'timestamp', 'bytes', 'sha256', 'linhas_lidas', 'status'],
  fluxo: ['etapa', 'n_antes', 'excluidos', 'motivo', 'n_depois', 'fonte'],
  contexto: ['chave', 'valor', 'valor_json'],
  parametros: ['parte', 'json'],
} as const;

export type MetadataSheet = keyof typeof SHEET_COLUMNS;
export const METADATA_SHEETS = Object.keys(SHEET_COLUMNS) as MetadataSheet[];

interface SheetLike { name: string; rows: string[][] }

const norm = (value: string) => value.normalize('NFD').replace(/[̀-ͯ]/g, '').trim().toLowerCase();

function records(sheet: SheetLike | undefined, columns: readonly string[]): Array<Record<string, string>> {
  if (!sheet?.rows.length) return [];
  const header = sheet.rows[0]!.map(norm);
  const index = columns.map((column) => header.indexOf(column));
  return sheet.rows.slice(1)
    .filter((row) => row.some((cell) => String(cell ?? '').trim()))
    .map((row) => Object.fromEntries(columns.map((column, i) => [column, index[i]! >= 0 ? String(row[index[i]!] ?? '').trim() : ''])));
}

const num = (value: string): number | null => {
  if (!value.trim()) return null;
  const parsed = Number(value.replace(',', '.'));
  return Number.isFinite(parsed) ? parsed : null;
};

function parseJson<T>(text: string, fallback: T): T {
  try { return JSON.parse(text) as T; } catch { return fallback; }
}

const EMPTY_CONTEXT: CollectionContext = {
  periodo_inicio: '', periodo_fim: '', granularidade: '', cids: [], procedimentos: [], territorio_rotulo: '', macrorregioes: [], ufs: [],
  regioes_saude: [], municipios_n: 0, referencia: '', estratos: [], denominadores: [], fontes: [], unidade_analise: '',
};

/** Reconhece se as abas de uma planilha vieram do coletor (precisa de `metadados` e `contexto`). */
export function isCollectionWorkbook(sheetNames: readonly string[]): boolean {
  const names = new Set(sheetNames.map(norm));
  return names.has('metadados') && names.has('contexto');
}

/**
 * Abas que os testes devem enxergar: numa planilha do coletor, só os dados (as abas de metadados ficam para a
 * reimportação e o relatório). Em outras planilhas, todas as abas.
 */
export function analysisSheets<T extends { name: string }>(sheets: readonly T[]): T[] {
  if (!isCollectionWorkbook(sheets.map(({ name }) => name))) return [...sheets];
  const metadata = new Set<string>(METADATA_SHEETS);
  return sheets.filter(({ name }) => !metadata.has(norm(name)));
}

/** Lê as abas de metadados de uma planilha do coletor. Devolve `null` se não for uma coleta LACIR. */
export function parseCollectionWorkbook(sheets: readonly SheetLike[]): CollectionMetadata | null {
  if (!isCollectionWorkbook(sheets.map(({ name }) => name))) return null;
  const sheet = (name: MetadataSheet) => sheets.find((candidate) => norm(candidate.name) === name);
  const contextRows = records(sheet('contexto'), SHEET_COLUMNS.contexto);
  const kv = new Map(contextRows.map((row) => [row.chave, row]));
  const value = (key: string) => kv.get(key)?.valor ?? '';
  const json = <T,>(key: string, fallback: T) => {
    const row = kv.get(key);
    return row?.valor_json ? parseJson<T>(row.valor_json, fallback) : fallback;
  };
  if (value('formato') && value('formato') !== COLLECTION_FORMAT) return null;
  const contexto: CollectionContext = {
    ...EMPTY_CONTEXT,
    periodo_inicio: value('periodo_inicio'),
    periodo_fim: value('periodo_fim'),
    granularidade: value('granularidade'),
    cids: json('cids', []),
    procedimentos: json('procedimentos', []),
    territorio_rotulo: value('territorio_rotulo'),
    macrorregioes: json('macrorregioes', []),
    ufs: json('ufs', []),
    regioes_saude: json('regioes_saude', []),
    municipios_n: num(value('municipios_n')) ?? 0,
    referencia: value('referencia'),
    estratos: json('estratos', []),
    denominadores: json('denominadores', []),
    fontes: json('fontes', []),
    unidade_analise: value('unidade_analise'),
    comparacoes: json('comparacoes', []),
    ...(kv.has('mundo') ? { mundo: json<NonNullable<CollectionContext['mundo']>>('mundo', []) } : {}),
  };
  const parametersText = records(sheet('parametros'), SHEET_COLUMNS.parametros)
    .sort((a, b) => (num(a.parte) ?? 0) - (num(b.parte) ?? 0))
    .map(({ json: fragment }) => fragment)
    .join('');
  return {
    formato: COLLECTION_FORMAT,
    versao: num(value('versao')) ?? COLLECTION_VERSION,
    gerado_em: value('gerado_em'),
    script_versao: value('script_versao'),
    linhas: num(value('linhas')) ?? 0,
    metadados: records(sheet('metadados'), SHEET_COLUMNS.metadados) as unknown as ColumnMetadata[],
    proveniencia: records(sheet('proveniencia'), SHEET_COLUMNS.proveniencia).map((row) => ({
      ...row, bytes: num(row.bytes) ?? 0, linhas_lidas: num(row.linhas_lidas) ?? 0,
    })) as unknown as DownloadProvenance[],
    fluxo: records(sheet('fluxo'), SHEET_COLUMNS.fluxo).map((row) => ({
      etapa: row.etapa, motivo: row.motivo, fonte: row.fonte,
      n_antes: num(row.n_antes), excluidos: num(row.excluidos), n_depois: num(row.n_depois),
    })) as ExtractionFlowStep[],
    contexto,
    parametros: parametersText ? parseJson<Record<string, unknown>>(parametersText, {}) : {},
  };
}

/** Lê o `lacir-coleta.json` gravado pelo script (mesmo conteúdo das abas). */
export function parseCollectionJson(text: string): CollectionMetadata | null {
  const raw = parseJson<Partial<CollectionMetadata> | null>(text, null);
  if (!raw || raw.formato !== COLLECTION_FORMAT) return null;
  return {
    formato: COLLECTION_FORMAT,
    versao: raw.versao ?? COLLECTION_VERSION,
    gerado_em: raw.gerado_em ?? '',
    script_versao: raw.script_versao ?? '',
    linhas: raw.linhas ?? 0,
    metadados: raw.metadados ?? [],
    proveniencia: raw.proveniencia ?? [],
    fluxo: raw.fluxo ?? [],
    contexto: { ...EMPTY_CONTEXT, ...(raw.contexto ?? {}) },
    parametros: raw.parametros ?? {},
  };
}

/** Índice coluna → metadado (para tooltips e relatório). */
export function metadataByColumn(collection: CollectionMetadata | null | undefined): Map<string, ColumnMetadata> {
  return new Map((collection?.metadados ?? []).map((row) => [row.variavel, row]));
}
