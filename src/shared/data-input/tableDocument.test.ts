import { describe, expect, it } from 'vitest';
import {
  addTableColumn,
  addTableRow,
  createTableDocument,
  enabledRowEntries,
  enabledRows,
  isColumnActive,
  removeTableColumn,
  removeTableRow,
  setTableCell,
  setTableColumnEnabled,
  setTableRowEnabled,
  setTableColumnName,
  setTableColumnType,
  clearTableRoleBindings,
  setTableRoleBinding,
  resolveBindings,
} from './tableDocument';
import type { TabularImportSummary } from './importDiagnostics';

const importSummary: TabularImportSummary = {
  sourceType: 'paste', fileName: '', tableName: 'Dados', sheetNames: [], formatLabel: 'CSV', delimiter: ';',
  rowCount: 1, columnCount: 2, headerRowNumber: 1, recognitionMode: 'aliases', recognitionDetails: [],
  diagnostics: [], importWarnings: [],
};

describe('TableDocument', () => {
  it('gives duplicate headers distinct stable identities', () => {
    const document = createTableDocument(['Valor', 'Valor'], [['1', '2']], 'colado', () => 'doc-1');

    expect(document.id).toBe('doc-1');
    expect(document.columns.map((column) => column.id)).toEqual(['doc-1-col-1', 'doc-1-col-2']);
    expect(new Set(document.columns.map((column) => column.id)).size).toBe(2);
  });

  it('preserves optional import provenance through editable revisions', () => {
    const document = createTableDocument(['Valor'], [['1']], 'colado', () => 'doc-1', importSummary);
    const edited = setTableCell(document, 0, 0, '2');

    expect(edited.importSummary).toEqual(importSummary);
  });

  it('suggests numeric and temporal types at creation without marking them user-explicit', () => {
    const document = createTableDocument(
      ['Ano', 'Taxa', 'Região'],
      [['2020', '12,5', 'BA'], ['2021', '13,1', 'SP']],
      'colado',
      () => 'doc-1',
    );

    expect(document.columns.map(({ type, explicitType }) => ({ type, explicitType }))).toEqual([
      { type: 'tempo', explicitType: false },
      { type: 'numerica', explicitType: false },
      { type: 'categorica', explicitType: false },
    ]);
  });

  it('classifies semantic semester labels as temporal, not numeric', () => {
    const document = createTableDocument(
      ['Semestre', 'Valor'],
      [['2024-S1', '10'], ['2024-S2', '11']],
      'colado',
      () => 'doc-time',
    );

    expect(document.columns.map((column) => column.type)).toEqual(['tempo', 'numerica']);
  });

  it('automatically classifies ano_, data_, year_, and competencia headers as tempo while keeping idade_anos/dias_permanencia numeric', () => {
    const document = createTableDocument(
      ['ano_internacao', 'data_alta', 'year_study', 'competencia', 'idade_anos', 'dias_permanencia'],
      [
        ['2020', '20200115', '2020', '202001', '45', '5'],
        ['2021', '20210220', '2021', '202102', '60', '8'],
      ],
      'colado',
      () => 'doc-named-time',
    );

    expect(document.columns.map(({ name, type }) => [name, type])).toEqual([
      ['ano_internacao', 'tempo'],
      ['data_alta', 'tempo'],
      ['year_study', 'tempo'],
      ['competencia', 'tempo'],
      ['idade_anos', 'numerica'],
      ['dias_permanencia', 'numerica'],
    ]);
  });

  it('classifies DATASUS/administrative codes (n_aih, cnes, codigo_municipal, munic_res, cod_ibge, proc_rea, leading zeros) as categorica by default', () => {
    const document = createTableDocument(
      ['n_aih', 'cnes', 'codigo_municipal', 'munic_res', 'cod_ibge', 'proc_rea', 'lote', 'valor_aih'],
      [
        ['3520104823912', '2077485', '292740', '355030', '2927408', '301010072', '0012', '1250.4'],
        ['3520104823913', '2077486', '330455', '330455', '3304557', '301010080', '0013', '2410.8'],
      ],
      'colado',
      () => 'doc-codes',
    );

    expect(document.columns.map(({ name, type }) => [name, type])).toEqual([
      ['n_aih', 'categorica'],
      ['cnes', 'categorica'],
      ['codigo_municipal', 'categorica'],
      ['munic_res', 'categorica'],
      ['cod_ibge', 'categorica'],
      ['proc_rea', 'categorica'],
      ['lote', 'categorica'],
      ['valor_aih', 'numerica'],
    ]);
  });

  it('does not suggest numeric for malformed tokens that only look numeric after punctuation is removed', () => {
    const document = createTableDocument(
      ['Medida'],
      [['1.2.3'], ['2.3.4']],
      'colado',
      () => 'doc-1',
    );

    expect(document.columns[0]).toMatchObject({ type: 'categorica', explicitType: false });
  });

  it('classifies binary 0/1 columns as categorica by default while keeping multi-value numbers as numerica', () => {
    const document = createTableDocument(
      ['Obito', 'ForaMunicipio', 'Distancia'],
      [['0', '1', '12'], ['1', '0', '35'], ['0', '', '48']],
      'colado',
      () => 'doc-bin',
    );

    expect(document.columns.map(({ type, explicitType }) => ({ type, explicitType }))).toEqual([
      { type: 'categorica', explicitType: false },
      { type: 'categorica', explicitType: false },
      { type: 'numerica', explicitType: false },
    ]);
  });

  it('keeps a column identity and explicit type when its header or cell is edited', () => {
    const document = createTableDocument(['Região', 'Valor'], [['BA', '10']], 'colado', () => 'doc-1');
    const typed = setTableColumnType(document, document.columns[0]!.id, 'categorica');
    const renamed = setTableColumnName(typed, document.columns[0]!.id, 'UF');
    const edited = setTableCell(renamed, 0, 0, 'SP');

    expect(edited.columns[0]).toMatchObject({ id: document.columns[0]!.id, name: 'UF', type: 'categorica', explicitType: true });
    expect(edited.rows[0]![0]).toBe('SP');
    expect(edited.revision).toBe(3);
  });

  it('stores role bindings per test and resolves them to engine indexes', () => {
    const document = createTableDocument(['X', 'Y', 'Grupo'], [['1', '2', 'A']], 'colado', () => 'doc-1');
    const withCorrelation = setTableRoleBinding(
      setTableRoleBinding(document, 'correlacao', 'variavel_x', document.columns[0]!.id),
      'correlacao',
      'variavel_y',
      document.columns[1]!.id,
    );
    const withAnova = setTableRoleBinding(withCorrelation, 'anova-tukey', 'grupo', document.columns[2]!.id);

    expect(resolveBindings(withAnova, 'correlacao')).toEqual({ variavel_x: 0, variavel_y: 1 });
    expect(resolveBindings(withAnova, 'anova-tukey')).toEqual({ grupo: 2 });
  });

  it('stores an explicit unbound role so automatic suggestions do not override the user', () => {
    const document = createTableDocument(['Grupo A', 'Grupo B'], [['1', '2']], 'exemplo', () => 'doc-1');
    const unbound = setTableRoleBinding(document, 't-student', 'grupo_b', null);

    expect(unbound.bindings['t-student']).toEqual({ grupo_b: null });
    expect(resolveBindings(unbound, 't-student')).toEqual({});
  });

  it('removes bindings to a column when the column is explicitly ignored', () => {
    const document = createTableDocument(['X', 'Y'], [['1', '2']], 'colado', () => 'doc-1');
    const bound = setTableRoleBinding(document, 'correlacao', 'variavel_x', document.columns[0]!.id);
    const ignored = setTableColumnType(bound, document.columns[0]!.id, 'ignorar');

    expect(resolveBindings(ignored, 'correlacao')).toEqual({});
    expect(ignored.bindings.correlacao).toBeUndefined();
    expect(ignored.revision).toBe(bound.revision + 1);
  });

  it('clears every role of one test without touching the other tests', () => {
    const document = createTableDocument(['X', 'Y', 'Grupo'], [['1', '2', 'A']], 'colado', () => 'doc-1');
    const bound = setTableRoleBinding(
      setTableRoleBinding(document, 'correlacao', 'variavel_x', document.columns[0]!.id),
      'anova-tukey',
      'grupo',
      document.columns[2]!.id,
    );

    const cleared = clearTableRoleBindings(bound, 'correlacao');

    expect(cleared.bindings.correlacao).toBeUndefined();
    expect(resolveBindings(cleared, 'anova-tukey')).toEqual({ grupo: 2 });
    expect(cleared.revision).toBe(bound.revision + 1);
  });

  it('also forgets a deliberate rejection, which is what setTableRoleBinding cannot undo', () => {
    const document = createTableDocument(['Grupo A', 'Grupo B'], [['1', '2']], 'exemplo', () => 'doc-1');
    const rejected = setTableRoleBinding(document, 't-student', 'grupo_b', null);

    expect(clearTableRoleBindings(rejected, 't-student').bindings['t-student']).toBeUndefined();
  });

  it('keeps the document identity when there is nothing to restore', () => {
    const document = createTableDocument(['X', 'Y'], [['1', '2']], 'colado', () => 'doc-1');

    expect(clearTableRoleBindings(document, 'correlacao')).toBe(document);
  });

  it('does not let two roles in one test bind the same column', () => {
    const document = createTableDocument(['X', 'Y'], [['1', '2']], 'colado', () => 'doc-1');
    const first = setTableRoleBinding(document, 'correlacao', 'variavel_x', document.columns[0]!.id);
    const duplicate = setTableRoleBinding(first, 'correlacao', 'variavel_y', document.columns[0]!.id);

    expect(duplicate).toBe(first);
    expect(resolveBindings(duplicate, 'correlacao')).toEqual({ variavel_x: 0 });
  });
});
describe('structural editing', () => {
  const base = () => createTableDocument(
    ['Grupo', 'Valor'],
    [['A', '1'], ['B', '2'], ['C', '3']],
    'colado',
    () => 'doc-edit',
  );

  it('adds a row enabled by default and keeps the flags parallel', () => {
    const next = addTableRow(base());
    expect(next.rows).toHaveLength(4);
    expect(next.rows[3]).toEqual(['', '']);
    expect(next.rowsEnabled).toEqual([true, true, true, true]);
    expect(next.revision).toBe(1);
  });

  it('removes a row and realigns the enabled flags', () => {
    const disabled = setTableRowEnabled(base(), 2, false);
    expect(disabled.rowsEnabled).toEqual([true, true, false]);

    const next = removeTableRow(disabled, 0);
    expect(next.rows).toEqual([['B', '2'], ['C', '3']]);
    // A linha desligada continua sendo a última, não deslocou.
    expect(next.rowsEnabled).toEqual([true, false]);
    expect(enabledRows(next)).toEqual([['B', '2']]);
  });

  it('keeps original row indexes when listing enabled rows', () => {
    const next = setTableRowEnabled(base(), 1, false);
    expect(enabledRowEntries(next).map((entry) => entry.index)).toEqual([0, 2]);
  });

  it('never reuses a column id after a delete', () => {
    const withExtra = addTableColumn(base(), 'Extra');
    const ids = withExtra.columns.map((column) => column.id);
    expect(new Set(ids).size).toBe(3);

    const afterRemoval = removeTableColumn(withExtra, ids[1]!);
    const readded = addTableColumn(afterRemoval, 'Outra');
    const finalIds = readded.columns.map((column) => column.id);
    expect(new Set(finalIds).size).toBe(finalIds.length);
    expect(finalIds).not.toContain(ids[1]);
  });

  it('drops the cell of a removed column from every row', () => {
    const next = removeTableColumn(base(), `${base().columns[0]!.id}`);
    expect(next.columns.map((column) => column.name)).toEqual(['Valor']);
    expect(next.rows).toEqual([['1'], ['2'], ['3']]);
  });

  it('purges bindings when a column is removed or switched off', () => {
    const bound = setTableRoleBinding(base(), 'teste', 'desfecho', 'doc-edit-col-2');
    expect(bound.bindings.teste?.desfecho).toBe('doc-edit-col-2');

    expect(removeTableColumn(bound, 'doc-edit-col-2').bindings).toEqual({});
    expect(setTableColumnEnabled(bound, 'doc-edit-col-2', false).bindings).toEqual({});
  });

  it('keeps the column type when the column is switched off and back on', () => {
    const typed = setTableColumnType(base(), 'doc-edit-col-2', 'numerica');
    const off = setTableColumnEnabled(typed, 'doc-edit-col-2', false);
    expect(off.columns[1]!.type).toBe('numerica');
    expect(isColumnActive(off.columns[1]!)).toBe(false);

    const on = setTableColumnEnabled(off, 'doc-edit-col-2', true);
    expect(on.columns[1]!.type).toBe('numerica');
    expect(isColumnActive(on.columns[1]!)).toBe(true);
  });

  it('is a no-op for out-of-range rows and unchanged flags', () => {
    const document = base();
    expect(removeTableRow(document, 9)).toBe(document);
    expect(setTableRowEnabled(document, 9, false)).toBe(document);
    expect(setTableRowEnabled(document, 0, true)).toBe(document);
  });
});
