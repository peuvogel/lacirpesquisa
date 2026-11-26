import { describe, expect, it } from 'vitest';
import { detectTableStudyContext } from './studyContextCatalog';
import { createStudyContextProjection } from './studyContextProjection';

describe('detecção automática de grupos e período', () => {
  it('identifica categorias comparadas e as amostras de uma tabela em formato largo', () => {
    expect(detectTableStudyContext({ headers: ['grupo', 'valor'], rows: [['Tratamento', '10'], ['Controle', '15'], ['Tratamento', '12']] }).groupsLabel).toBe('Controle, Tratamento');
    expect(detectTableStudyContext({ headers: ['Grupo A', 'Grupo B'], rows: [['4,8', '6,1'], ['5,1', '5,8']] }).groupsLabel).toBe('Grupo A, Grupo B');
    expect(detectTableStudyContext({ headers: ['id', 'contagem'], rows: [['1', '2018'], ['2', '2025']] })).toMatchObject({ groupsLabel: undefined, studyNote: undefined });
  });

  it('considera o fim do arquivo e oferece todos os anos observados em séries longas', () => {
    const projection = createStudyContextProjection([
      { name: 'uf', kind: 'categorical', missing: 0 },
      { name: 'data', kind: 'date', missing: 0 },
      { name: 'contagem', kind: 'numeric', missing: 0 },
    ]);
    expect(projection.columns.map(({ name }) => name)).toEqual(['uf', 'data']);
    projection.add(Array.from({ length: 800 }, (_, i) => ['BA', `2018-${String(Math.floor(i / 28) % 12 + 1).padStart(2, '0')}-${String(i % 28 + 1).padStart(2, '0')}`]));
    projection.add(Array.from({ length: 8 }, (_, i) => ['SP', `${2019 + i}-12-31`]));
    const rows = projection.rows();
    expect(rows.length).toBeLessThan(300);
    const result = detectTableStudyContext({ headers: projection.columns.map(({ name }) => name), rows });
    expect(result.groupsLabel).toBe('Bahia, São Paulo');
    expect(result.studyNote).toBe('2018–2026');
    expect(result.periodOptions.filter(({ label }) => /^\d{4}$/.test(label))).toHaveLength(9);
    expect(result.periodOptions.some(({ label }) => label.includes('2026-12-31'))).toBe(true);
  });
});
