import { useMemo, useState } from 'react';
import { CalendarDays, MapPin } from 'lucide-react';
import TopicTreeSelector from '@/components/ui/topicTree/TopicTreeSelector';
import type { TopicNode } from '@/components/ui/topicTree/types';
import { AnchoredFilterPopover } from '@/components/ui/topicTree/filters/AnchoredFilterPopover';
import { FilterTrigger } from '@/components/ui/topicTree/filters/FilterTrigger';
import { getLocationSections, getPeriodSections, type LocationOption, type PeriodOption } from './studyContextCatalog';

const normalize = (value: string) => value.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();
const descendants = (node: TopicNode): string[] => [node.id, ...(node.children ?? []).flatMap(descendants)];

function buildContextTree(kind: 'groups' | 'period', detected: readonly (LocationOption | PeriodOption)[], autoValue: string | undefined, value: string) {
  const entries = new Map<string, string>();
  const makeLeaf = (option: { label: string; normalized?: string; count?: number }): TopicNode => {
    const id = `${kind}:${normalize(option.label)}`;
    entries.set(id, option.label);
    return { id, label: option.label, aliases: option.normalized ? [option.normalized] : [], level: 'theme', count: option.count };
  };
  if (kind === 'period') {
    const years = detected.length ? detected.filter(({ label }) => /^\d{4}$/.test(label)) : getPeriodSections('').find(({ id }) => id === 'years')!.options;
    const nodes = years.map(makeLeaf);
    const ranges = value.split(/[,;]+/).map((token) => /^(\d{4})(?:\s*[–—-]\s*(\d{4}))?$/.exec(token.trim())).filter((range): range is RegExpExecArray => !!range);
    const selected = nodes.filter(({ label }) => ranges.some((range) => Number(label) >= Number(range[1]) && Number(label) <= Number(range[2] ?? range[1]))).map(({ id }) => id);
    const labelsFor = (ids: readonly string[]) => nodes.filter(({ id }) => ids.includes(id)).map(({ label }) => label).sort();
    return { nodes, selected, labelsFor };
  }
  let nodes: TopicNode[];
  if (detected.length) {
    const primary = detected.find((option) => option.label === autoValue);
    const children = detected.filter((option) => option !== primary && (kind === 'groups' ? !('isSummary' in option && option.isSummary) : /^\d{4}$/.test(option.label)));
    if (primary && children.length) {
      const id = `${kind}:detected-range`;
      entries.set(id, primary.label);
      nodes = [{ id, label: primary.label, level: 'specialty', children: children.map(makeLeaf) }];
      const used = new Set([primary.label, ...children.map(({ label }) => label)]);
      nodes.push(...detected.filter(({ label }) => !used.has(label)).map(makeLeaf));
    } else nodes = detected.map(makeLeaf);
  } else {
    const sections = kind === 'groups' ? getLocationSections('').filter(({ id }) => id !== 'popular') : getPeriodSections('');
    nodes = sections.map((section): TopicNode => {
      const id = `${kind}:section:${section.id}`;
      if (section.id === 'brazil-ufs') entries.set(id, 'Brasil (27 UFs)');
      if (section.id === 'world-countries') entries.set(id, 'Mundo');
      return { id, label: section.title, level: 'specialty', children: section.options.map(makeLeaf) };
    });
  }
  const exact = [...entries.values()].some((label) => normalize(label) === normalize(value));
  const tokens = (exact ? [value] : value.split(/[,;]+/)).map((value) => value.trim()).filter(Boolean);
  for (const token of tokens) if (![...entries.values()].some((label) => normalize(label) === normalize(token))) nodes.push(makeLeaf({ label: token }));
  const keys = new Set(tokens.map(normalize));
  const selected = new Set<string>();
  const visit = (node: TopicNode): boolean => {
    if (keys.has(normalize(entries.get(node.id) ?? ''))) { descendants(node).forEach((id) => selected.add(id)); return true; }
    if (!node.children?.length) return false;
    const childStates = node.children.map(visit);
    if (childStates.every(Boolean)) { selected.add(node.id); return true; }
    return false;
  };
  nodes.forEach(visit);
  const labelsFor = (ids: readonly string[]) => {
    const chosen = new Set(ids); const labels: string[] = [];
    const collect = (node: TopicNode) => {
      const label = entries.get(node.id);
      if (label && descendants(node).every((id) => chosen.has(id))) { labels.push(label); return; }
      if (node.children?.length) node.children.forEach(collect);
      else if (chosen.has(node.id) && label) labels.push(label);
    };
    nodes.forEach(collect);
    return [...new Set(labels)];
  };
  return { nodes, selected: [...selected], labelsFor };
}

export function ContextTreePicker({ kind, label, value, autoValue, detectedOptions, onChange }: {
  kind: 'groups' | 'period'; label: string; value: string; autoValue?: string;
  detectedOptions: readonly (LocationOption | PeriodOption)[];
  onChange: (value: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const [justMarked, setJustMarked] = useState<{ label: string; id: number } | null>(null);
  const tree = useMemo(() => buildContextTree(kind, detectedOptions, autoValue, value), [kind, detectedOptions, autoValue, value]);
  const labels = tree.labelsFor(tree.selected);
  return <AnchoredFilterPopover open={open} onOpenChange={setOpen} ariaLabel={label}
    contentClassName="w-[min(560px,calc(100vw-1.5rem))]"
    trigger={<FilterTrigger label={label} placeholder={label} selectedLabels={labels} open={open} icon={kind === 'groups' ? MapPin : CalendarDays} compact justMarked={justMarked} />}>
    <TopicTreeSelector nodes={tree.nodes} selected={tree.selected} selectionCount={labels.length}
      searchPlaceholder={kind === 'groups' ? 'Pesquisar grupos ou locais…' : 'Pesquisar ano…'}
      emptyLabel={kind === 'groups' ? 'Nenhum grupo encontrado' : 'Nenhum ano encontrado'}
      onToggle={(ids) => {
        const next = tree.labelsFor(ids);
        const added = next.find((label) => !labels.includes(label));
        if (added) setJustMarked({ label: added, id: Date.now() });
        const years = next.map(Number);
        const consecutive = kind === 'period' && years.length > 1 && years.every((year, index) => index === 0 || year === years[index - 1] + 1);
        onChange(consecutive ? `${next[0]}–${next[next.length - 1]}` : next.join(kind === 'groups' ? ', ' : '; '));
      }} />
  </AnchoredFilterPopover>;
}
