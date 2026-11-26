import { expect, it } from 'vitest';
import { joinTables } from './join';

async function* blocks(...tables: string[][][]) { yield* tables; }

const plan = {
  keys: [{ left: 'codmun6', right: 'code_muni', format: 'ibge6' as const }, { left: 'dia', right: 'date', format: 'exact' as const }],
  columns: ['pm25'],
};
const left = { headers: ['codmun6', 'dia', 'casos'], rows: [['110001', '2024-01-01', '2'], ['110002', '2024-01-02', '5']] };

it('cruza chaves compostas e conserva ausências sem transformá-las em zero', async () => {
  const result = await joinTables(left, ['code_muni', 'date', 'pm25'], blocks(
    [['1100015', '2024-01-02', '88']], [['1100015', '2024-01-01', '8'], ['1100023', '2024-01-01', '9']],
  ), plan);
  expect(result.rows).toEqual([['110001', '2024-01-01', '2', '8'], ['110002', '2024-01-02', '5', '']]);
  expect(result.audit).toEqual({ leftRows: 2, rightRows: 3, matched: 1, unmatched: 1 });
});

it('rejeita uma chave ambígua na auxiliar em vez de duplicar as observações', async () => {
  const rows = [['1100015', '2024-01-01', '8'], ['1100015', '2024-01-01', '7']];
  await expect(joinTables(left, ['code_muni', 'date', 'pm25'], blocks(rows), plan)).rejects.toThrow(/duplicada/);
});

it('alinha datas na granularidade selecionada, independentemente do formato', async () => {
  const other = { headers: ['date', 'value'], rows: [['2024-01-31', '8']] };
  const base = { headers: ['dia'], rows: [['01/01/2024'], ['31/01/2024']] };
  for (const [format, expected] of [['day', 1], ['month', 2]] as const) {
    const result = await joinTables(base, other.headers, blocks(other.rows), {
      keys: [{ left: 'dia', right: 'date', format }], columns: ['value'],
    });
    expect(result.audit.matched).toBe(expected);
  }
});

const ufYearPlan = {
  keys: [{ left: 'uf', right: 'estado', format: 'uf' as const }, { left: 'ano', right: 'ano', format: 'exact' as const }],
  columns: ['valor'],
};

it('cruza sigla, nome e código de UF por ano e mantém as etiquetas originais', async () => {
  const base = {
    headers: ['uf', 'ano'],
    rows: [['29 Bahia', '2022'], ['ba', '2023'], ['sao paulo', '2022'], ['SP/BA', '2022'], ['99', '2022'], ['', '2022']],
  };
  const result = await joinTables(base, ['estado', 'ano', 'valor'], blocks(
    [['Bahia', '2022', '4'], ['29', '2023', '8'], ['SP', '2022', '9']],
    [['BA - 35', '2022', '91'], ['99', '2022', '92']],
  ), ufYearPlan);
  expect(result.rows).toEqual(base.rows.map((row, i) => [...row, ['4', '8', '9', '', '', ''][i]]));
  expect(result.audit).toEqual({
    leftRows: 6, rightRows: 5, matched: 3, unmatched: 3,
    ufKeys: { left: { unknown: 1, ambiguous: 1 }, right: { unknown: 1, ambiguous: 1 } },
  });
});

it('rejeita mais de uma chave correspondente após normalizar o código de UF', async () => {
  const base = { headers: ['uf', 'ano'], rows: [['BA', '2022']] };
  await expect(joinTables(base, ['estado', 'ano', 'valor'], blocks(
    [['29', '2022', '4']], [['Bahia', '2022', '5']],
  ), ufYearPlan)).rejects.toThrow(/chave duplicada na base auxiliar/);
});
