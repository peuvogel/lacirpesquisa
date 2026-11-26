/** Ajuda para o TopicTreeSelector: um nó aparece "todo marcado" quando ele e todos os filhos estão na seleção. */
import type { TopicNode } from '@/components/ui/topicTree/types';

/** Folhas escolhidas + os grupos (pais) completos, no formato que o seletor espera. */
export function withParents(nodes: readonly TopicNode[], leaves: ReadonlySet<string>): string[] {
  const out: string[] = [];
  const visit = (node: TopicNode): boolean => {
    if (!node.children?.length) { if (leaves.has(node.id)) out.push(node.id); return leaves.has(node.id); }
    const all = node.children.map(visit).every(Boolean);
    if (all) out.push(node.id);
    return all;
  };
  nodes.forEach(visit);
  return out;
}
