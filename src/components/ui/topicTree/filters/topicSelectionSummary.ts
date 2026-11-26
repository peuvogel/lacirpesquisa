import type { TopicNode } from '../types';

function allIds(node: TopicNode, out: string[] = []): string[] {
    out.push(node.id);
    node.children?.forEach(child => allIds(child, out));
    return out;
}

export function topicSelectionState(node: TopicNode, selected: ReadonlySet<string>): 'none' | 'partial' | 'all' {
    const ids = allIds(node);
    const hit = ids.filter(id => selected.has(id)).length;
    return hit === 0 ? 'none' : hit === ids.length ? 'all' : 'partial';
}

/**
 * O que está marcado, do jeito mais curto: um galho inteiro marcado aparece
 * como ELE só (não os milhares de filhos); galho parcial desce até achar o
 * que está marcado.
 */
export function summarizeTopicSelection(nodes: readonly TopicNode[], selected: ReadonlySet<string>): TopicNode[] {
    const out: TopicNode[] = [];
    for (const node of nodes) {
        const state = topicSelectionState(node, selected);
        if (state === 'all') out.push(node);
        else if (state === 'partial') out.push(...summarizeTopicSelection(node.children ?? [], selected));
    }
    return out;
}

/**
 * O que mostrar ao repousar num tópico com algo marcado: inteiro marcado =
 * só os filhos imediatos; parcial = o resumo do que está marcado dentro dele.
 */
export function topicPeekItems(node: TopicNode, selected: ReadonlySet<string>): TopicNode[] {
    const state = topicSelectionState(node, selected);
    if (state === 'all') return [...(node.children ?? [])];
    if (state === 'partial') return summarizeTopicSelection(node.children ?? [], selected);
    return [];
}
