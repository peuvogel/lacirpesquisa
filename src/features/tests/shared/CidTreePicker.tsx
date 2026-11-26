import { useMemo, useState } from 'react';
import { Stethoscope } from 'lucide-react';
import TopicTreeSelector from '@/components/ui/topicTree/TopicTreeSelector';
import { AnchoredFilterPopover } from '@/components/ui/topicTree/filters/AnchoredFilterPopover';
import { FilterTrigger } from '@/components/ui/topicTree/filters/FilterTrigger';
import { summarizeTopicSelection } from '@/components/ui/topicTree/filters/topicSelectionSummary';
import { buildCidTree, cidTreeId, cidTreeSelection } from './cidTree';
import type { CidSelection } from './studyContext';

export function CidTreePicker({ value, detected, onChange }: {
  value: readonly CidSelection[];
  detected: readonly CidSelection[];
  onChange: (next: CidSelection[]) => void;
}) {
  const [open, setOpen] = useState(false);
  const [justMarked, setJustMarked] = useState<{ label: string; id: number } | null>(null);
  const { nodes, selections } = useMemo(() => buildCidTree(value, detected), [value, detected]);
  const selected = useMemo(() => cidTreeSelection(nodes, value), [nodes, value]);
  const labels = summarizeTopicSelection(nodes, new Set(selected)).map(({ label }) => label);

  return <AnchoredFilterPopover open={open} onOpenChange={setOpen} ariaLabel="Doenças e CID-10"
    contentClassName="w-[min(560px,calc(100vw-1.5rem))]"
    trigger={<FilterTrigger label="Doenças e CID-10" placeholder="Doenças e CID-10" selectedLabels={labels} open={open} icon={Stethoscope} compact justMarked={justMarked} />}>
    <TopicTreeSelector nodes={nodes} selected={selected} selectionCount={value.length}
      searchPlaceholder="Pesquisar doença ou CID-10…" emptyLabel="Nenhuma doença encontrada"
      onToggle={(ids) => {
        const next = ids.flatMap((id) => selections.has(id) ? [selections.get(id)!] : []);
        const previousIds = new Set(value.map(cidTreeId));
        const added = next.find((item) => !previousIds.has(cidTreeId(item)));
        if (added) setJustMarked({ label: added.label, id: Date.now() });
        onChange(next);
      }} />
  </AnchoredFilterPopover>;
}
