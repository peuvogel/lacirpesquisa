import { describe, expect, it } from 'vitest';
import { describeCid, detectTableCids, normalizeCidCode } from './cidDetection';
import { formatStudyContextLines, formatStudyContextSubtitle, sanitizeStudyContext } from './studyContext';

describe('CIDs na tabela', () => {
  it.each(['cid10_principal', 'CID-10 principal', 'codigo_cid10_principal', 'CID_PRINC', 'diagnostico_principal_cid10', 'DIAG_PRINC', 'diag_prin', 'diagnóstico principal', 'primary_diagnosis', 'CID', 'codigo_cid10', 'ICD10'])('reconhece %s e normaliza subcategorias sem perder especificidade', (header) => {
    const { cids, columns } = detectTableCids([header, 'observacao'], [['i219', 'C34'], ['I21.9', 'C34'], ['J18,9', 'C34'], ['NA', 'C34']]);
    expect(columns).toEqual([header]);
    expect(cids.map(({ code, count }) => [code, count])).toEqual([['I21.9', 2], ['J18.9', 1]]);
    expect(cids[0]).toMatchObject({ origin: 'table', sourceColumn: header });
  });
  it('prioriza diagnóstico principal e conta cada CID uma vez por linha', () => {
    const { cids } = detectTableCids(['cid10_principal', 'cid10'], [['I219; I21.9 / C349', 'E119'], ['C34.9', 'E119']]);
    expect(cids.map(({ code, count }) => [code, count])).toEqual([['C34.9', 2], ['I21.9', 1]]);
  });
  it('busca descrições nos grupos do catálogo e preserva códigos desconhecidos', () => {
    expect(describeCid('I21.9')).toMatch(/infarto/i);
    expect(describeCid('C349')).toMatch(/brônquios|pulmões/i);
    expect(describeCid('U99.9')).toBe('U99.9');
    expect(normalizeCidCode('1234')).toBeUndefined();
    expect(detectTableCids(['id', 'texto'], [['I219', 'C349']]).cids).toEqual([]);
  });
  it('percorre 20.000 linhas e preserva metadados ao salvar o contexto', () => {
    const rows = Array.from({ length: 20_000 }, (_, i) => [i === 19_999 ? 'C349' : 'I219']);
    const { cids } = detectTableCids(['cid10_principal'], rows);
    expect(cids.map(({ code, count }) => [code, count])).toEqual([['C34.9', 1], ['I21.9', 19999]]);
    expect(sanitizeStudyContext({ cids }).cids).toEqual(cids);
  });
  it('limita a legenda visual e mantém todos os CIDs no relatório', () => {
    const cids = ['I20', 'I21', 'I22', 'I23', 'I24'].map((code) => ({ code, label: code }));
    expect(formatStudyContextSubtitle({ cids })).toContain('+2 CIDs');
    expect(formatStudyContextLines({ cids })[0]).toContain('I24');
  });
});
