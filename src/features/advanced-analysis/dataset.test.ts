import { describe, expect, it } from 'vitest';
import { categoricalCell, profileTable, readDelimitedDataset } from './dataset';
import { passesFilter } from './rowFilter';

async function* blocks(...chunks: string[]) {
  yield* chunks;
}

describe('importação para análise ajustada', () => {
  it('preserva CNES, decimais e células ausentes em registros que cruzam blocos', async () => {
    const input = blocks('\ufeffcnes;valor;nota\r', '\n00123;1,5;"primeira\nseg', 'unda "', '"linha"""\r\n00124;;x');
    const { columns, rows, emptyRows } = await readDelimitedDataset(input);
    expect(columns.map(({ name, kind }) => [name, kind])).toEqual([
      ['cnes', 'identifier'], ['valor', 'numeric'], ['nota', 'categorical'],
    ]);
    expect(rows).toEqual([['00123', '1,5', 'primeira\nsegunda "linha"'], ['00124', '', 'x']]);
    expect(emptyRows).toBe(0);
  });

  it('preserva todas as observações acima do limite da prévia e conta linhas vazias', async () => {
    const input = blocks('x\ty\n', ...Array.from({ length: 10_001 }, (_, i) => `${i}\t1\n`), '\t\n');
    const dataset = await readDelimitedDataset(input);
    expect(dataset.rows).toHaveLength(10_001);
    expect(dataset.rows.at(-1)).toEqual(['10000', '1']);
    expect(dataset.emptyRows).toBe(1);
  });

  it('recusa linhas desalinhadas e cabeçalhos ambíguos', async () => {
    await expect(readDelimitedDataset(blocks('x,y\n1,2,3'))).rejects.toThrow(/linha 2/i);
    await expect(readDelimitedDataset(blocks('x;x\n1;2'))).rejects.toThrow(/duplicado/i);
  });

  it('reconhece a UF em planilhas com sigla, nome ou código e preserva as células importadas', async () => {
    const { columns, rows } = await readDelimitedDataset(blocks(
      'UF de residência;idade\n29 Bahia;29\nba;26\nBahia;21\nBA/SP;35\n99;31\n;15',
    ));
    expect(columns[0]).toEqual({
      name: 'UF de residência', kind: 'categorical', missing: 1,
      geography: { kind: 'uf', evidence: 'header', matched: 3, unknown: 1, ambiguous: 1, states: ['BA'] },
    });
    expect(columns[1]).toEqual({ name: 'idade', kind: 'numeric', missing: 0 });
    expect(rows.map(([raw]) => raw)).toEqual(['29 Bahia', 'ba', 'Bahia', 'BA/SP', '99', '']);
    expect(rows.map(([raw]) => categoricalCell(raw, columns[0]))).toEqual(['BA', 'BA', 'BA', 'BA/SP', '99', '']);
  });

  it('reconhece colunas com nomes de UF mesmo quando o cabeçalho é genérico', () => {
    const rows = [['Bahia', '29', '11'], ['São Paulo', '35', '12'], ['29', '29', '13']];
    const { columns } = profileTable(['origem', 'idade', 'codmun6'], rows);
    expect(columns[0].geography).toMatchObject({ evidence: 'values', matched: 3, states: ['BA', 'SP'] });
    expect(columns[1]).toEqual({ name: 'idade', kind: 'numeric', missing: 0 });
    expect(columns[2]).toEqual({ name: 'codmun6', kind: 'identifier', missing: 0 });
  });

  it('trata códigos de UF explícitos como categorias e conserva números iguais fora do contexto geográfico', () => {
    const { columns } = profileTable(['uf_cod', 'estado_civil', 'idade'], [
      ['29', 'Casada', '29'], ['26', 'Solteira', '26'], ['35', 'Viúva', '35'],
    ]);
    expect(columns[0]).toMatchObject({ kind: 'categorical', geography: { states: ['BA', 'PE', 'SP'] } });
    expect(columns[1].geography).toBeUndefined();
    expect(categoricalCell('29', columns[2])).toBe('29');
    expect(passesFilter('29', { column: 'idade', equals: 'Bahia' }, columns[2])).toBe(false);
    expect(passesFilter('29', { column: 'idade', atLeast: 29 }, columns[2])).toBe(true);
  });

  it('aceita equivalência de UF só em filtros textuais de colunas geográficas', () => {
    const { columns } = profileTable(['uf', 'texto'], [['Bahia', 'Bahia'], ['sp', 'sp'], ['?', '?']]);
    expect(passesFilter('Bahia', { column: 'uf', equals: '29' }, columns[0])).toBe(true);
    expect(passesFilter('29 Bahia', { column: 'uf', oneOf: ['ba', '35'] }, columns[0])).toBe(true);
    expect(passesFilter('sp', { column: 'uf', oneOf: ['Bahia', '35'] }, columns[0])).toBe(true);
    expect(passesFilter('BA/SP', { column: 'uf', oneOf: ['Bahia', '35'] }, columns[0])).toBe(false);
    expect(passesFilter('?', { column: 'uf', equals: '?' }, columns[0])).toBe(true);
    expect(passesFilter('Bahia', { column: 'texto', oneOf: ['BA'] }, columns[1])).toBe(false);
    expect(passesFilter('Bahia', { column: 'uf', atLeast: 29 }, columns[0])).toBe(false);
    expect(passesFilter('29', { column: 'uf', atLeast: 29 }, columns[0])).toBe(true);
  });

  it('classifica automaticamente colunas com ano_, data_, year_ e competencia como tempo (date), preservando idade/duração como numérica', () => {
    const { columns } = profileTable(
      ['ano_internacao', 'data_obito', 'year_admission', 'ano_cmpt', 'idade_anos', 'dias_permanencia'],
      [
        ['2020', '15/01/2020', '2020', '202001', '65', '4'],
        ['2021', '22/03/2021', '2021', '202103', '72', '9'],
        ['2022', '10/08/2022', '2022', '202208', '54', '2'],
      ],
    );

    expect(columns.map(({ name, kind }) => [name, kind])).toEqual([
      ['ano_internacao', 'date'],
      ['data_obito', 'date'],
      ['year_admission', 'date'],
      ['ano_cmpt', 'date'],
      ['idade_anos', 'numeric'],
      ['dias_permanencia', 'numeric'],
    ]);
  });

  it('classifica códigos administrativos/municipais (n_aih, cnes, munic_res, codigo_municipal, proc_rea, cep) como não numéricos por padrão', () => {
    const { columns } = profileTable(
      ['n_aih', 'cnes', 'munic_res', 'munic_mov', 'codigo_municipal', 'cod_ibge', 'proc_rea', 'cep', 'cgc_hosp', 'valor_total'],
      [
        ['3520104823912', '2077485', '355030', '355030', '292740', '2927408', '301010072', '40110060', '15126437000143', '1450.5'],
        ['3520104823913', '2077486', '330455', '330455', '330455', '3304557', '301010080', '20040020', '15126437000224', '2890.0'],
      ],
    );

    expect(columns.map(({ name, kind }) => [name, kind])).toEqual([
      ['n_aih', 'identifier'],
      ['cnes', 'identifier'],
      ['munic_res', 'identifier'],
      ['munic_mov', 'identifier'],
      ['codigo_municipal', 'identifier'],
      ['cod_ibge', 'identifier'],
      ['proc_rea', 'identifier'],
      ['cep', 'identifier'],
      ['cgc_hosp', 'identifier'],
      ['valor_total', 'numeric'],
    ]);
  });
});
