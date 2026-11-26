import { describe, expect, it } from 'vitest';
import { analysisSheets, parseCollectionWorkbook } from './collectionSchema';
import { collectionProvenanceLines } from './collectionReport';

describe('abas que os testes enxergam', () => {
  it('na planilha do coletor, só a aba de dados; nas outras, todas', () => {
    const coleta = ['dados', 'metadados', 'proveniencia', 'fluxo', 'contexto', 'parametros'].map((name) => ({ name, rows: [] }));
    expect(analysisSheets(coleta).map(({ name }) => name)).toEqual(['dados']);
    const comum = [{ name: 'Planilha1', rows: [] }, { name: 'metadados', rows: [] }];
    expect(analysisSheets(comum).map(({ name }) => name)).toEqual(['Planilha1', 'metadados']);
  });

  it('a aba mundo (país × ano) é de dados e volta no contexto da reimportação', () => {
    const mundo = [{ aba: 'mundo', csv: 'mundo.csv', linhas: 12, unidade: 'país × ano' }];
    const sheets = [
      { name: 'dados', rows: [['codmun6'], ['280030']] },
      { name: 'mundo', rows: [['iso3', 'pais', 'ano'], ['BRA', 'Brasil', '2024']] },
      { name: 'metadados', rows: [['variavel']] }, { name: 'proveniencia', rows: [['url']] }, { name: 'fluxo', rows: [['etapa']] },
      { name: 'contexto', rows: [['chave', 'valor', 'valor_json'], ['formato', 'lacir-coleta', ''], ['unidade_analise', 'municipio × ano', ''],
        ['mundo', 'aba mundo (mundo.csv): 12 linhas, país × ano', JSON.stringify(mundo)]] },
      { name: 'parametros', rows: [['parte', 'json']] },
    ];
    expect(analysisSheets(sheets).map(({ name }) => name)).toEqual(['dados', 'mundo']);
    const meta = parseCollectionWorkbook(sheets)!;
    expect(meta.contexto.mundo).toEqual(mundo);
    expect(collectionProvenanceLines(meta).join('\n')).toMatch(/sheet "mundo" \(also mundo\.csv\): one row per country × year, 12 rows/);
    // Coletas antigas (sem a linha "mundo") continuam sem o campo.
    expect(parseCollectionWorkbook(sheets.map((s) => (s.name === 'contexto' ? { ...s, rows: s.rows.slice(0, 3) } : s)))!.contexto.mundo).toBeUndefined();
  });
});
