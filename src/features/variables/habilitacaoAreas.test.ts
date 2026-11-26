import { describe, expect, it } from 'vitest';
import sigtap from './data/sigtap.json';
import { habilitacaoTree, hbSoOrganiza } from './habilitacaoAreas';
import type { TableNode } from './datasus';

describe('habilitacaoTree', () => {
  it('agrupa todas as habilitações do SIGTAP exatamente uma vez preservando códigos e nomes originais', () => {
    const raw = sigtap.habilitacoes as Array<[string, string]>;
    const tree = habilitacaoTree(raw);

    expect(tree.roots.length).toBeGreaterThanOrEqual(15);
    expect(tree.roots.every(hbSoOrganiza)).toBe(true);

    const leaves: TableNode[] = [];
    const visit = (nodes: readonly TableNode[]) => {
      for (const n of nodes) {
        if (n.temFilhos) {
          expect(hbSoOrganiza(n)).toBe(true);
          visit(tree.children.get(n.code) ?? []);
        } else {
          expect(hbSoOrganiza(n)).toBe(false);
          expect(n.nivel).toBe('habilitacao');
          leaves.push(n);
        }
      }
    };
    visit(tree.roots);

    expect(leaves).toHaveLength(raw.length);
    expect(tree.all).toHaveLength(raw.length);

    const byCode = new Map(leaves.map((n) => [n.code, n.label]));
    for (const [code, label] of raw) {
      expect(byCode.get(code)).toBe(label);
    }
  });

  it('encaminha códigos novos desconhecidos para a categoria de fallback sem perder itens', () => {
    const tree = habilitacaoTree([['9999', 'Habilitação futura de teste']]);
    expect(tree.all).toHaveLength(1);
    expect(tree.all[0]?.code).toBe('9999');
    expect(tree.all[0]?.label).toBe('Habilitação futura de teste');
  });
});

