import { describe, expect, it } from 'vitest';
import { profileTable } from './dataset';
import { parseRecipe, type AnalysisRecipe } from './recipe';
import { summarizeDataset } from './summary';
import { buildTable1 } from './table1';

const headers = ['fistula', 'idade', 'sexo_masculino', 'regiao', 'dias'];
const rows = [
  ['Com', '60', '1', 'Norte', '12'], ['Com', '70', '1', 'Sul', '20'], ['Com', '', '0', 'Sul', '15'], ['Com', '66', '1', 'Norte', '18'],
  ['Sem', '40', '0', 'Sul', '5'], ['Sem', '45', '1', 'Norte', '6'], ['Sem', '50', '0', 'Sul', '7'], ['Sem', '52', '0', 'Sul', '4'], ['', '30', '1', 'Sul', '3'],
];

function recipe(extra: Partial<AnalysisRecipe['summary']> = {}): AnalysisRecipe {
  return parseRecipe(JSON.stringify({
    version: 1, fingerprint: '', question: '', model: 'summary', outcome: 'idade', variance: 'model', predictors: [], interactions: [], filters: [],
    summary: { method: 'table1', group: 'fistula', variables: [
      { name: 'idade', kind: 'numeric' }, { name: 'sexo_masculino', kind: 'categorical' }, { name: 'regiao', kind: 'categorical' },
    ], ...extra },
  }));
}

describe('Tabela 1', () => {
  it('descreve numéricas e categóricas por grupo, com p, DMP e ausentes', () => {
    const built = buildTable1(recipe(), profileTable(headers, rows), '');
    expect(built.cohort.missing).toBe(1);
    expect(built.cohort.analyzed).toBe(8);
    expect(built.table.columns).toEqual(['Característica', 'Medida ou categoria', 'Total (n = 8)', 'Com (n = 4)', 'Sem (n = 4)', 'p', 'Teste', 'DMP']);
    const age = built.table.rows.find((row) => row[0] === 'idade')!;
    expect(age[1]).toBe('Média (DP)');
    expect(age[3]).toBe('65,3 (5,0)');
    expect(age[6]).toBe('Mann–Whitney');
    expect(typeof age[5]).toBe('number');
    expect(built.table.rows.some((row) => row[1] === 'Ausente, n (%)' && row[3] === '1 (25,0%)')).toBe(true);
    const sex = built.table.rows.find((row) => row[0] === 'sexo_masculino = 1')!;
    expect(sex[2]).toBe('4 (50,0%)');
    expect(sex[6]).toBe('Fisher exato');
    const region = built.table.rows.filter((row) => row[1] === 'Norte' || row[1] === 'Sul');
    expect(region).toHaveLength(2);
  });

  it('sem grupo mostra só a coluna total e passa pela receita e pelo resumo', () => {
    const plan = recipe({ group: undefined });
    const out = summarizeDataset(plan, profileTable(headers, rows), '');
    const table = 'tabulation' in out.result ? out.result.tabulation.tables[0]! : undefined;
    expect(table?.columns).toEqual(['Característica', 'Medida ou categoria', 'Total (n = 9)']);
    expect(out.figures).toEqual([]);
  });

  it('rejeita receitas sem variáveis', () => {
    expect(() => recipe({ variables: [] })).toThrow(/1 a 60 variáveis/);
  });
});
