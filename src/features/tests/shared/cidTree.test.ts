import { describe, expect, it } from 'vitest';
import { buildCidTree, cidTreeId, cidTreeSelection } from './cidTree';

describe('adaptação dos CIDs à árvore do Mneuma', () => {
  it('une formatos equivalentes e conserva código específico e contagem da tabela', () => {
    const detected = [{ code: 'I21.9', label: 'Infarto', origin: 'table' as const, count: 19, sourceColumn: 'DIAG_PRINC' }];
    const { nodes, selections } = buildCidTree(detected, detected);
    expect(cidTreeId({ code: 'i219', label: 'Infarto' })).toBe(cidTreeId(detected[0]));
    expect(selections.get(cidTreeId(detected[0]))).toEqual(detected[0]);
    expect(nodes.find(({ id }) => id === 'cid-prefix:I')?.children?.find(({ id }) => id === cidTreeId(detected[0]))).toMatchObject({ count: 19, label: 'I21.9 · Infarto' });
  });

  it('marca um ramo inteiro e volta ao estado parcial ao desmarcar uma doença', () => {
    const { nodes, selections } = buildCidTree([], []);
    const branch = nodes.find(({ id }) => id === 'cid-prefix:I')!;
    const cids = branch.children!.map(({ id }) => selections.get(id)!);
    expect(cidTreeSelection(nodes, cids)).toContain(branch.id);
    expect(cidTreeSelection(nodes, cids.slice(1))).not.toContain(branch.id);
    expect(cidTreeSelection(nodes, cids.slice(1))).not.toContain(branch.children![0].id);
  });

  it('mantém escolhas já salvas fora do catálogo e CIDs desconhecidos detectados', () => {
    const manual = { code: '', label: 'Condição informada pelo pesquisador' };
    const unknown = { code: 'U99.9', label: 'U99.9', origin: 'table' as const, count: 2 };
    const { selections } = buildCidTree([manual], [unknown]);
    expect(selections.get(cidTreeId(manual))).toEqual(manual);
    expect(selections.get(cidTreeId(unknown))).toEqual(unknown);
  });
});
