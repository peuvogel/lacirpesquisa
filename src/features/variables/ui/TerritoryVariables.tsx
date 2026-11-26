/**
 * Variáveis do território (passo 2, coluna da esquerda): uma caixa só, no mesmo estilo de "Área e patologia" do
 * passo 1. Abre a árvore tema → grupo → variável, com busca em tudo e marcar/desmarcar um tema ou grupo inteiro.
 * Abaixo, o que foi escolhido aparece organizado por tema.
 */
import { useId, useMemo, useRef, useState } from 'react';
import { LimparTudo } from './LimparTudo';
import { Layers } from 'lucide-react';
import TopicTreeSelector from '@/components/ui/topicTree/TopicTreeSelector';
import type { TopicNode } from '@/components/ui/topicTree/types';
import { AnchoredFilterPopover } from '@/components/ui/topicTree/filters/AnchoredFilterPopover';
import { FilterTrigger } from '@/components/ui/topicTree/filters/FilterTrigger';
import { ChipOverflowList } from '@/components/ui/topicTree/filters/ChipOverflowList';
import { relatedSearchAliases, type CatalogIndex } from '../catalog';
import { buildTerritoryTree, shortTerritoryLabel, SOURCE_SHORT_LABELS, type TerritoryTheme, territoryLabelWithUnit } from '../territoryVariables';
import { withParents } from './treeSelection';
import { espera, rolarAte, TEMPOS, useDonoDeChegada } from './chegada';

export interface TerritoryVariablesProps {
  index: CatalogIndex;
  selected: string[];
  onSelectedChange: (ids: string[]) => void;
}

const themeId = (t: string) => `tt:${t}`;
const groupId = (t: string, g: string) => `tg:${t}:${g}`;

function treeNodes(themes: readonly TerritoryTheme[], index: CatalogIndex): TopicNode[] {
  return themes.map((t) => {
    const leaves = (vars: TerritoryTheme['groups'][number]['variables']) => vars.map((v): TopicNode => ({
      id: v.id, label: territoryLabelWithUnit(v), level: 'subfocus',
      aliases: [v.rotulo_pt, v.coluna, SOURCE_SHORT_LABELS[v.fonte] ?? index.sourceById.get(v.fonte)?.rotulo ?? v.fonte, ...relatedSearchAliases(index, v.id)],
    }));
    const total = t.groups.reduce((n, g) => n + g.variables.length, 0);
    // Tema com um grupo só não precisa do nível do meio.
    const children = t.groups.length === 1 ? leaves(t.groups[0]!.variables)
      : t.groups.map((g): TopicNode => ({ id: groupId(t.id, g.id), label: g.label, level: 'theme', count: g.variables.length, children: leaves(g.variables) }));
    return { id: themeId(t.id), label: t.label, level: 'specialty', count: total, children };
  });
}

export function TerritoryVariables({ index, selected, onSelectedChange }: TerritoryVariablesProps) {
  const id = useId();
  const [open, setOpen] = useState(false);
  const themes = useMemo(() => buildTerritoryTree(index), [index]);
  const nodes = useMemo(() => treeNodes(themes, index), [themes, index]);
  const territorial = useMemo(() => new Set(themes.flatMap((t) => t.groups.flatMap((g) => g.variables.map((v) => v.id)))), [themes]);
  const chosen = selected.filter((vid) => territorial.has(vid));
  const chosenSet = new Set(chosen);
  // Chegada pela busca do topo: rola até a caixa, abre a árvore no tema da variável, marca à vista e fecha.
  const campoRef = useRef<HTMLDivElement>(null);
  const [revelar, setRevelar] = useState<{ id: string; n: number } | null>(null);
  const [justMarked, setJustMarked] = useState<{ label: string; id: number } | null>(null);
  useDonoDeChegada(1, {
    cuida: (vid) => territorial.has(vid),
    mostrar: async (vid, marcar) => {
      await rolarAte(campoRef.current);
      setOpen(true);
      await espera(TEMPOS.abrir);
      setRevelar({ id: vid, n: Date.now() });
      await espera(TEMPOS.revelar);
      marcar();
      await espera(TEMPOS.marcar);
      setOpen(false);
      setRevelar(null);
      const v = index.byId.get(vid);
      if (v) setJustMarked({ label: shortTerritoryLabel(v), id: Date.now() });
    },
  });
  if (!themes.length) return null;

  const onToggle = (ids: string[]) => {
    const next = ids.filter((x) => territorial.has(x));
    onSelectedChange([...selected.filter((x) => !territorial.has(x)), ...next]);
  };
  const remove = (vid: string) => onSelectedChange(selected.filter((x) => x !== vid));

  return <div className="space-y-3" role="group" aria-labelledby={`${id}-t`}>
    <div className="flex flex-wrap items-baseline justify-between gap-2">
      <h3 id={`${id}-t`} className="text-[13.5px] font-semibold text-white">Variáveis do território <span className="font-normal text-white/40">(opcional)</span></h3>
      {chosen.length > 0 && <span className="flex items-center gap-1">
        <span className="rounded-full border border-white/15 bg-white/[0.07] px-2 py-0.5 text-[10.5px] font-medium tabular-nums text-white/90">{chosen.length} {chosen.length === 1 ? 'selecionada' : 'selecionadas'}</span>
        <LimparTudo ariaLabel="Limpar as variáveis do território" onClick={() => onSelectedChange(selected.filter((x) => !chosenSet.has(x)))} />
      </span>}
    </div>
    <p className="text-[12px] leading-relaxed text-white/45">Clima e ambiente, Atenção Primária, oferta hospitalar, população e renda, violência (Atlas da Violência), trabalho e mineração, tabagismo e identificação do município. Calendário fica no passo 3; taxas e defasagens, no Formato da saída do passo 1.</p>
    <div ref={campoRef}>
      <AnchoredFilterPopover open={open} onOpenChange={setOpen} ariaLabel="Variáveis do território" contentClassName="w-[min(600px,calc(100vw-1.5rem))]"
        trigger={<FilterTrigger label="Variáveis do território" placeholder="Escolher variáveis do território" selectedLabels={chosen.map((vid) => shortTerritoryLabel(index.byId.get(vid)!))} open={open} icon={Layers} compact justMarked={justMarked} />}>
        <TopicTreeSelector nodes={nodes} selected={withParents(nodes, chosenSet)} onToggle={onToggle} selectionMode="items" revelar={revelar}
          searchPlaceholder="Buscar: temperatura, leitos de UTI, renda, homicídios…" emptyLabel="Nada encontrado" />
      </AnchoredFilterPopover>
    </div>
    {chosen.length > 0 && <div className="space-y-2" aria-label="Variáveis do território escolhidas">
      {themes.map((t) => {
        const doTema = t.groups.flatMap((g) => g.variables).filter((v) => chosenSet.has(v.id));
        if (!doTema.length) return null;
        return <ChipOverflowList key={t.id} title={`Outras de ${t.label}`} leading={<span className="mr-1 text-[11px] font-medium text-white/40">{t.label}</span>}
          items={doTema.map((v) => ({ id: v.id, label: territoryLabelWithUnit(v), onRemove: () => remove(v.id) }))} />;
      })}
    </div>}
  </div>;
}
