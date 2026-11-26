/**
 * Países e mundo (passo 2): os países e as variáveis internacionais de contexto de cada um (população, desenvolvimento,
 * tabagismo, violência, amianto), como as variáveis do território, mas país × ano. Os desfechos de doença no mundo
 * (óbitos e taxas da OMS) ficam no passo 1, na própria doença.
 */
import { useId, useMemo, useRef, useState } from 'react';
import { Globe2, Layers } from 'lucide-react';
import { SpinningGlobe } from '@/components/icons/SpinningGlobe';
import TopicTreeSelector from '@/components/ui/topicTree/TopicTreeSelector';
import type { TopicNode } from '@/components/ui/topicTree/types';
import { AnchoredFilterPopover } from '@/components/ui/topicTree/filters/AnchoredFilterPopover';
import { FilterTrigger } from '@/components/ui/topicTree/filters/FilterTrigger';
import { ChipOverflowList } from '@/components/ui/topicTree/filters/ChipOverflowList';
import { relatedSearchAliases, type CatalogIndex } from '../catalog';
import { CONTINENT_LABEL, COUNTRIES, countryName, describeCountries, WORLD } from '../countries';
import { buildInternationalGroups } from '../territoryVariables';
import { withParents } from './treeSelection';
import { espera, rolarAte, TEMPOS, useDonoDeChegada } from './chegada';

export interface CountryPickerProps {
  paises: string[];
  onChange: (paises: string[]) => void;
  index: CatalogIndex;
  selected: string[];
  onSelectedChange: (ids: string[]) => void;
}

/** Mundo no topo e os países por continente (busca por nome em português, inglês e ISO). */
function countryNodes(): TopicNode[] {
  const continents = Object.entries(CONTINENT_LABEL).map(([key, label]): TopicNode => {
    const countries = COUNTRIES.filter((c) => c.continente === key);
    return { id: `ct:${key}`, label, level: 'specialty', count: countries.length,
      children: countries.map((c) => ({ id: c.iso3, label: c.nome, level: 'theme' as const, aliases: [c.iso3, c.iso2, ...c.aliases] })) };
  });
  return [{ id: WORLD, label: 'Mundo (total mundial)', level: 'specialty', aliases: ['mundo', 'world', 'global', 'WLD'] }, ...continents];
}

export function CountryPicker({ paises, onChange, index, selected, onSelectedChange }: CountryPickerProps) {
  const id = useId();
  const [paisesOpen, setPaisesOpen] = useState(false);
  const [varsOpen, setVarsOpen] = useState(false);
  const nodes = useMemo(countryNodes, []);
  const validos = useMemo(() => new Set([WORLD, ...COUNTRIES.map((c) => c.iso3)]), []);
  const grupos = useMemo(() => buildInternationalGroups(index), [index]);
  const varNodes = useMemo<TopicNode[]>(() => grupos.map((g) => ({
    id: `ig:${g.id}`, label: g.label, level: 'specialty', count: g.variables.length,
    children: g.variables.map((v) => ({ id: v.id, label: v.rotulo_pt, level: 'theme' as const, aliases: [v.coluna, ...relatedSearchAliases(index, v.id)] })),
  })), [grupos, index]);
  const internacionais = useMemo(() => new Set(grupos.flatMap((g) => g.variables.map((v) => v.id))), [grupos]);
  const varsEscolhidas = selected.filter((vid) => internacionais.has(vid));
  // Chegada pela busca do topo: rola até a caixa, abre a árvore no grupo da variável, marca à vista e fecha.
  const varsRef = useRef<HTMLDivElement>(null);
  const [revelar, setRevelar] = useState<{ id: string; n: number } | null>(null);
  const [justMarked, setJustMarked] = useState<{ label: string; id: number } | null>(null);
  useDonoDeChegada(1, {
    cuida: (vid) => internacionais.has(vid),
    mostrar: async (vid, marcar) => {
      await rolarAte(varsRef.current);
      setVarsOpen(true);
      await espera(TEMPOS.abrir);
      setRevelar({ id: vid, n: Date.now() });
      await espera(TEMPOS.revelar);
      marcar();
      await espera(TEMPOS.marcar);
      setVarsOpen(false);
      setRevelar(null);
      setJustMarked({ label: index.byId.get(vid)?.rotulo_pt ?? vid, id: Date.now() });
    },
  });

  return <div className="space-y-3 rounded-2xl" role="group" aria-labelledby={`${id}-t`} data-campo="paises">
    <div className="flex flex-wrap items-baseline justify-between gap-2">
      <h3 id={`${id}-t`} className="flex items-center gap-1.5 text-[13.5px] font-semibold text-white"><SpinningGlobe size={15} className="shrink-0" /> Países e mundo</h3>
      <span className="text-[12px] text-white/55" aria-live="polite">{describeCountries(paises)}</span>
    </div>
    <p className="text-[12px] leading-relaxed text-white/45">Para comparar o Brasil com outros países: uma linha por país × ano. Aqui ficam os países e o contexto de cada um (OMS, Banco Mundial, PNUD e IBAS); os óbitos por doença no mundo ficam no passo 1, na doença. Sem país marcado, entram todos.</p>
    <div className="grid gap-2 sm:grid-cols-2">
      <AnchoredFilterPopover open={paisesOpen} onOpenChange={setPaisesOpen} ariaLabel="Países" contentClassName="w-[min(460px,calc(100vw-1.5rem))]"
        trigger={<FilterTrigger label="Países" placeholder="Todos os países" selectedLabels={paises.map(countryName)} open={paisesOpen} icon={Globe2} compact />}>
        <TopicTreeSelector nodes={nodes} selected={withParents(nodes, new Set(paises))} selectionMode="filter" showSelectionPeek={false}
          onToggle={(ids) => onChange(ids.filter((x) => validos.has(x)))} searchPlaceholder="Buscar país (português, inglês ou ISO)…" emptyLabel="Nenhum país encontrado" />
      </AnchoredFilterPopover>
      <div ref={varsRef} className="min-w-0">
      <AnchoredFilterPopover open={varsOpen} onOpenChange={setVarsOpen} ariaLabel="Variáveis internacionais" contentClassName="w-[min(520px,calc(100vw-1.5rem))]"
        trigger={<FilterTrigger label="Variáveis internacionais" placeholder="Contexto do país: população, IDH, tabagismo…" selectedLabels={varsEscolhidas.map((vid) => index.byId.get(vid)?.rotulo_pt ?? vid)} open={varsOpen} icon={Layers} compact justMarked={justMarked} />}>
        <TopicTreeSelector nodes={varNodes} selected={withParents(varNodes, new Set(varsEscolhidas))} selectionMode="items" showSelectionPeek={false} revelar={revelar}
          onToggle={(ids) => onSelectedChange([...selected.filter((x) => !internacionais.has(x)), ...ids.filter((x) => internacionais.has(x))])}
          searchPlaceholder="Buscar: população, IDH, tabagismo, homicídios…" emptyLabel="Nada encontrado" />
      </AnchoredFilterPopover>
      </div>
    </div>
    {paises.length > 0 && <ChipOverflowList aria-label="Países escolhidos" title="Outros países escolhidos"
      leading={<span className="mr-1 text-[11px] font-medium text-white/40">Países</span>}
      items={paises.map((iso) => ({ id: iso, label: countryName(iso), onRemove: () => onChange(paises.filter((p) => p !== iso)) }))}
      trailing={<button type="button" onClick={() => onChange([])} className="rounded-lg px-2 py-1 text-[11.5px] text-white/45 hover:text-white/80">Todos os países</button>} />}
    {varsEscolhidas.length > 0 && <div className="space-y-1.5" aria-label="Variáveis internacionais escolhidas">
      {grupos.map((g) => {
        const doGrupo = g.variables.filter((v) => varsEscolhidas.includes(v.id));
        if (!doGrupo.length) return null;
        return <ChipOverflowList key={g.id} title={`Outras de ${g.label}`} leading={<span className="mr-1 text-[11px] font-medium text-white/40">{g.label}</span>}
          items={doGrupo.map((v) => ({ id: v.id, label: v.rotulo_pt, onRemove: () => onSelectedChange(selected.filter((x) => x !== v.id)) }))} />;
      })}
    </div>}
  </div>;
}
