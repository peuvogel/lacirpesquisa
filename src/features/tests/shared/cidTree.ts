import type { TopicNode } from '@/components/ui/topicTree/types';
import { normalizeCidCode } from './cidDetection';
import { formatCidTag, searchCidCatalog, type CidSelection } from './studyContext';

export function cidTreeId(cid: CidSelection): string {
  const code = normalizeCidCode(cid.code) ?? cid.code.toUpperCase().replace(/\s+/g, '');
  return `cid:${code || cid.label.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()}`;
}

/** Structural CID prefixes keep the local catalog's labels and ranges intact. */
export function buildCidTree(value: readonly CidSelection[], detected: readonly CidSelection[]) {
  const selections = new Map<string, CidSelection>();
  for (const item of [...searchCidCatalog('', Number.MAX_SAFE_INTEGER), ...detected, ...value]) {
    selections.set(cidTreeId(item), item);
  }
  const grouped = new Map<string, TopicNode[]>();
  for (const [id, item] of selections) {
    const prefix = /^[A-Z]\d/.test(item.code.toUpperCase()) ? item.code[0].toUpperCase() : '';
    const nodes = grouped.get(prefix) ?? [];
    nodes.push({ id, label: formatCidTag(item), aliases: [item.code, item.label, item.code.replace(/[.\s]/g, '')], level: 'theme', count: item.count });
    grouped.set(prefix, nodes);
  }
  const nodes: TopicNode[] = [...grouped].sort(([a], [b]) => a.localeCompare(b)).map(([prefix, children]) => ({
    id: `cid-prefix:${prefix || 'other'}`,
    label: prefix ? `CID-10 ${prefix}00–${prefix}99` : 'Outras condições',
    level: 'specialty',
    count: children.some(({ count }) => count !== undefined) ? children.reduce((sum, { count }) => sum + (count ?? 0), 0) : undefined,
    children: children.sort((a, b) => a.label.localeCompare(b.label, 'pt-BR', { numeric: true })),
  }));
  return { nodes, selections };
}

/** A complete branch has its parent checked; dropping a child makes it mixed. */
export function cidTreeSelection(nodes: readonly TopicNode[], cids: readonly CidSelection[]): string[] {
  const selected = new Set(cids.map(cidTreeId));
  const visit = (node: TopicNode): boolean => {
    if (!node.children?.length) return selected.has(node.id);
    const states = node.children.map(visit);
    if (states.every(Boolean)) { selected.add(node.id); return true; }
    return false;
  };
  nodes.forEach(visit);
  return [...selected];
}
