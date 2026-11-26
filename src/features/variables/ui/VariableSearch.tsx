/**
 * Busca de qualquer variável no canto superior direito, no estilo do BetaSearch do Mneuma: barra em pílula de vidro
 * (atalho "/"), painel de vidro com os resultados separados por tipo (doenças e desfechos, campos dos registros,
 * território, calendário, colunas calculadas, países, causas de morte da OMS), setas para navegar, Enter para marcar
 * e Esc para fechar. Um filtro discreto (fonte, tipo, nível geográfico, granularidade e ano) fica dentro da barra.
 * Com `locais`, o nome de um lugar mostra no topo os principais lugares dele (estado, capital, Macros, município e a
 * Região de Saúde dele), que entram no território do passo 2.
 */
import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import { BookOpen, Check, MapPin, Search, SlidersHorizontal, X } from 'lucide-react';
import { cn } from '@/lib/utils';
import { AnchoredFilterPopover } from '@/components/ui/topicTree/filters/AnchoredFilterPopover';
import { FILTER_CHIP_ACTIVE, FILTER_CHIP_BASE, FILTER_CHIP_IDLE, FILTER_PANEL_FONT } from '@/components/ui/topicTree/filters/filterChrome';
import '@/components/ui/topicTree/styles/scrollbar.css';
import { searchVariables, type CatalogIndex } from '../catalog';
import { measureOf } from '../diseases';
import { buildTerritoryTree, isLegacyCalendarVariable, isWorldDiseaseVariable, SOURCE_SHORT_LABELS } from '../territoryVariables';
import type { GeoLevel, TerritoryPick, TimeGrain, VariableDefinition } from '../types';
import type { TerritoryModel } from '../territorySelection';
import { searchLocations } from './TerritoryPanel';

/** Lugares na busca: o modelo do território, as escolhas atuais e o que fazer ao clicar (incluir ou tirar). */
export interface SearchLocations { model: TerritoryModel; picks: readonly TerritoryPick[]; onToggle: (pick: TerritoryPick) => void }
const mesmoLugar = (a: TerritoryPick, b: TerritoryPick) => a.tipo === b.tipo && a.codigo === b.codigo && !a.excluir;

function isEditable(el: EventTarget | null): boolean {
  const node = el as HTMLElement | null;
  const tag = node?.tagName?.toLowerCase();
  return tag === 'input' || tag === 'textarea' || tag === 'select' || node?.isContentEditable === true;
}

/** Tipos de variável, na ordem em que aparecem nos resultados (e no filtro "Tipo"). */
export const SEARCH_CATEGORIES = [
  { id: 'doencas', label: 'Doenças e desfechos' },
  { id: 'campos', label: 'Campos dos registros' },
  { id: 'territorio', label: 'Território' },
  { id: 'calendario', label: 'Calendário' },
  { id: 'calculadas', label: 'Colunas calculadas' },
  { id: 'paises', label: 'Países e mundo' },
  { id: 'oms', label: 'Doenças no mundo (OMS)' },
  { id: 'outras', label: 'Outras' },
] as const;
export type SearchCategory = (typeof SEARCH_CATEGORIES)[number]['id'];

export function categoryOf(v: VariableDefinition, territorio: ReadonlySet<string>): SearchCategory {
  if (v.fonte === 'internacional') return isWorldDiseaseVariable(v) ? 'oms' : 'paises';
  if (measureOf(v)) return 'doencas';
  if (territorio.has(v.id)) return 'territorio';
  if (v.coleta.conector === 'calendario') return 'calendario';
  if (v.coleta.conector === 'derivacao') return 'calculadas';
  if (v.coleta.tipo === 'campo') return 'campos';
  return 'outras';
}

const GEO_LABELS: Partial<Record<GeoLevel, string>> = {
  registro: 'Registro', municipio: 'Município', 'regiao-saude': 'Região de Saúde', 'macro-saude': 'Macro de Saúde', uf: 'UF', brasil: 'Brasil', pais: 'País',
};
const GRAIN_LABELS: Record<TimeGrain, string> = { dia: 'Diária', mes: 'Mensal', ano: 'Anual', estatico: 'Estática' };

export interface SearchFilters { fontes: string[]; tipos: SearchCategory[]; niveis: GeoLevel[]; graos: TimeGrain[]; ano: number | null }
const EMPTY: SearchFilters = { fontes: [], tipos: [], niveis: [], graos: [], ano: null };
const activeCount = (f: SearchFilters) => f.fontes.length + f.tipos.length + f.niveis.length + f.graos.length + (f.ano ? 1 : 0);

export function passesFilters(v: VariableDefinition, f: SearchFilters, territorio: ReadonlySet<string>): boolean {
  if (f.fontes.length && !f.fontes.includes(v.fonte)) return false;
  if (f.tipos.length && !f.tipos.includes(categoryOf(v, territorio))) return false;
  if (f.niveis.length && !v.niveis_geograficos.some((n) => f.niveis.includes(n))) return false;
  if (f.graos.length && !v.granularidade_temporal.some((g) => f.graos.includes(g))) return false;
  if (f.ano && !v.granularidade_temporal.includes('estatico')) {
    const [a, b] = [Number(v.periodo_disponivel.inicio.slice(0, 4)), Number(v.periodo_disponivel.fim.slice(0, 4))];
    if (f.ano < a || f.ano > b) return false;
  }
  return true;
}

const POR_GRUPO = 6;

function FilterPanel({ index, filters, onChange }: { index: CatalogIndex; filters: SearchFilters; onChange: (f: SearchFilters) => void }) {
  const chip = (on: boolean) => cn(FILTER_CHIP_BASE, 'px-2.5 py-1 text-[11.5px] outline-none focus-visible:ring-1 focus-visible:ring-white/40', on ? FILTER_CHIP_ACTIVE : FILTER_CHIP_IDLE);
  const toggle = <K extends 'fontes' | 'tipos' | 'niveis' | 'graos'>(key: K, value: SearchFilters[K][number]) => {
    const list = filters[key] as string[];
    onChange({ ...filters, [key]: list.includes(value as string) ? list.filter((x) => x !== value) : [...list, value] });
  };
  const secao = (label: string, children: React.ReactNode) => <div className="space-y-1.5" role="group" aria-label={label}>
    <p className="text-[11px] font-medium text-white/40">{label}</p>
    <div className="flex flex-wrap gap-1.5">{children}</div>
  </div>;
  return <div className="space-y-3 rounded-2xl border border-white/[0.08] bg-[#0a0a0e]/95 p-3.5 shadow-[0_24px_60px_-28px_rgba(0,0,0,0.95)] backdrop-blur-xl" style={{ fontFamily: FILTER_PANEL_FONT }}>
    <div className="flex items-center justify-between">
      <p className="text-[12.5px] font-semibold text-white">Filtrar a busca</p>
      {activeCount(filters) > 0 && <button type="button" onClick={() => onChange(EMPTY)} className="text-[11.5px] text-white/45 hover:text-white/80">Limpar filtros</button>}
    </div>
    {secao('Tipo', SEARCH_CATEGORIES.filter((c) => c.id !== 'outras').map((c) => <button key={c.id} type="button" aria-pressed={filters.tipos.includes(c.id)} onClick={() => toggle('tipos', c.id)} className={chip(filters.tipos.includes(c.id))}>{c.label}</button>))}
    {secao('Fonte', index.catalog.fontes.map((s) => <button key={s.id} type="button" aria-pressed={filters.fontes.includes(s.id)} onClick={() => toggle('fontes', s.id)} className={chip(filters.fontes.includes(s.id))}>{SOURCE_SHORT_LABELS[s.id] ?? s.rotulo}</button>))}
    {secao('Nível geográfico', (Object.keys(GEO_LABELS) as GeoLevel[]).map((n) => <button key={n} type="button" aria-pressed={filters.niveis.includes(n)} onClick={() => toggle('niveis', n)} className={chip(filters.niveis.includes(n))}>{GEO_LABELS[n]}</button>))}
    {secao('Granularidade', (Object.keys(GRAIN_LABELS) as TimeGrain[]).map((g) => <button key={g} type="button" aria-pressed={filters.graos.includes(g)} onClick={() => toggle('graos', g)} className={chip(filters.graos.includes(g))}>{GRAIN_LABELS[g]}</button>))}
    <div className="space-y-1.5">
      <label htmlFor="busca-ano" className="block text-[11px] font-medium text-white/40">Disponível no ano</label>
      <input id="busca-ano" type="number" min={1988} max={2026} placeholder="Ex.: 2023" value={filters.ano ?? ''}
        onChange={(e) => onChange({ ...filters, ano: e.currentTarget.value ? Number(e.currentTarget.value) : null })}
        className="h-8 w-28 rounded-lg border border-white/[0.08] bg-black/40 px-2.5 text-[12.5px] text-white/90 outline-none focus-visible:border-white/30" />
    </div>
  </div>;
}

export function VariableSearch({ index, selected, onSelectedChange, locais, onBuscarNaCid }: {
  index: CatalogIndex; selected: string[]; onSelectedChange: (ids: string[]) => void; locais?: SearchLocations;
  /** O catálogo não tem cada código da CID-10 do Brasil (SIH, SIM): a última linha leva a busca para a CID-10 completa. */
  onBuscarNaCid?: (consulta: string) => void;
}) {
  const id = useId();
  const reduce = useReducedMotion();
  const inputRef = useRef<HTMLInputElement>(null);
  const boxRef = useRef<HTMLDivElement>(null);
  const [query, setQuery] = useState('');
  const [aberto, setAberto] = useState(false);
  const [ativo, setAtivo] = useState(0);
  const [filtros, setFiltros] = useState<SearchFilters>(EMPTY);
  const [filtroAberto, setFiltroAberto] = useState(false);
  const [expandidos, setExpandidos] = useState<SearchCategory[]>([]);
  const [caixa, setCaixa] = useState<{ top: number; left: number; width: number } | null>(null);
  const marcadas = new Set(selected);
  const nFiltros = activeCount(filtros);

  const territorio = useMemo(() => new Set(buildTerritoryTree(index).flatMap((t) => t.groups.flatMap((g) => g.variables.map((v) => v.id)))), [index]);
  const grupos = useMemo(() => {
    const q = query.trim();
    if (q.length < 2 && !nFiltros) return [];
    const base = q.length >= 2 ? searchVariables(index, q) : index.catalog.variaveis;
    const porTipo = new Map<SearchCategory, VariableDefinition[]>();
    for (const v of base) {
      if (isLegacyCalendarVariable(v.id) || !passesFilters(v, filtros, territorio)) continue;
      const c = categoryOf(v, territorio);
      porTipo.set(c, [...(porTipo.get(c) ?? []), v]);
    }
    return SEARCH_CATEGORIES.flatMap((c) => {
      const all = porTipo.get(c.id) ?? [];
      return all.length ? [{ ...c, all, shown: expandidos.includes(c.id) ? all : all.slice(0, POR_GRUPO) }] : [];
    });
  }, [index, query, filtros, nFiltros, territorio, expandidos]);
  const lugares = useMemo(() => (locais && query.trim().length >= 2 && !nFiltros ? searchLocations(query, locais.model) : []), [locais, query, nFiltros]);
  // Ordem das setas e do Enter: lugares primeiro, depois as variáveis.
  const resultados = useMemo(() => [
    ...lugares.map((l) => ({ chave: `local:${l.pick.tipo}:${l.pick.codigo}`, lugar: l.pick as TerritoryPick | null })),
    ...grupos.flatMap((g) => g.shown).map((v) => ({ chave: v.id, lugar: null as TerritoryPick | null })),
  ], [lugares, grupos]);
  const total = grupos.reduce((n, g) => n + g.all.length, 0);
  const visivel = aberto && !filtroAberto && (query.trim().length >= 2 || nFiltros > 0);

  // "/" foca a busca (como no Mneuma), fora de campos de texto.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === '/' && !isEditable(e.target)) { e.preventDefault(); inputRef.current?.focus(); }
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, []);

  // Fecha ao clicar fora (barra e painel contam como dentro).
  useEffect(() => {
    const onDown = (e: MouseEvent) => {
      const alvo = e.target as HTMLElement;
      if (!boxRef.current?.contains(alvo) && !alvo.closest?.(`[data-variable-search="${id}"]`)) setAberto(false);
    };
    document.addEventListener('mousedown', onDown);
    return () => document.removeEventListener('mousedown', onDown);
  }, [id]);

  // Painel fixo ancorado na barra (escapa de cabeçalhos e cartões com overflow).
  useLayoutEffect(() => {
    if (!visivel) return;
    const medir = () => {
      const r = boxRef.current?.getBoundingClientRect();
      if (!r) return;
      const width = Math.min(Math.max(r.width, 400), window.innerWidth - 16);
      setCaixa({ top: r.bottom + 10, left: Math.max(8, Math.min(r.right - width, window.innerWidth - width - 8)), width });
    };
    medir();
    window.addEventListener('resize', medir);
    window.addEventListener('scroll', medir, true);
    return () => { window.removeEventListener('resize', medir); window.removeEventListener('scroll', medir, true); };
  }, [visivel, query]);

  useEffect(() => setAtivo(0), [query, filtros]);

  const alternar = (vid: string) => {
    if (marcadas.has(vid)) { onSelectedChange(selected.filter((x) => x !== vid)); return; }
    // Adicionar: os resultados fecham para a tela ficar livre; a página rola até o painel da variável e marca ali.
    setAberto(false);
    inputRef.current?.blur();
    boxRef.current?.dispatchEvent(new CustomEvent('lacir-busca-adicionou', { bubbles: true }));
    onSelectedChange([...selected, vid]);
  };
  const alternarLugar = (pick: TerritoryPick) => {
    if (!locais) return;
    if (!locais.picks.some((p) => mesmoLugar(p, pick))) {
      setAberto(false);
      inputRef.current?.blur();
      boxRef.current?.dispatchEvent(new CustomEvent('lacir-busca-adicionou', { bubbles: true }));
    }
    locais.onToggle(pick);
  };
  const escolher = (i: number) => {
    const r = resultados[i];
    if (!r) return;
    if (r.lugar) alternarLugar(r.lugar);
    else alternar(r.chave);
  };
  const limpar = () => { setQuery(''); inputRef.current?.focus(); };
  const mover = (passo: number) => {
    const proximo = Math.max(0, Math.min(resultados.length - 1, ativo + passo));
    setAtivo(proximo);
    document.getElementById(`${id}-o${proximo}`)?.scrollIntoView?.({ block: 'nearest' });
  };

  let posicao = -1;
  const painel = <AnimatePresence>
    {visivel && caixa && <motion.div key="painel" data-variable-search={id} id={`${id}-r`} role="listbox" aria-label="Variáveis encontradas"
      initial={reduce ? false : { opacity: 0, y: -6, scale: 0.985 }} animate={{ opacity: 1, y: 0, scale: 1 }} exit={reduce ? undefined : { opacity: 0, y: -4, scale: 0.99 }}
      transition={{ type: 'spring', bounce: 0, duration: 0.28 }} style={{ top: caixa.top, left: caixa.left, width: caixa.width, fontFamily: FILTER_PANEL_FONT }}
      className="custom-scrollbar fixed z-[200] max-h-[min(520px,70vh)] origin-top overflow-y-auto rounded-2xl border border-white/[0.1] bg-[#0e0e14]/96 p-2 shadow-[0_28px_80px_-28px_rgba(0,0,0,0.9)] backdrop-blur-xl">
      {nFiltros > 0 && <p className="px-3 pb-1 pt-1 text-[11px] text-white/40">{total.toLocaleString('pt-BR')} com {nFiltros} filtro{nFiltros > 1 ? 's' : ''} · <button type="button" onClick={() => setFiltros(EMPTY)} className="text-white/60 underline decoration-white/20 underline-offset-2 hover:text-white">limpar</button></p>}
      {lugares.length > 0 && <div role="group" aria-label="Localização" className="pb-1">
        <p className="sticky top-0 z-[1] flex items-center justify-between bg-[#0e0e14]/96 px-3 pb-1 pt-2 text-[11px] font-medium text-white/40">
          <span>Localização</span><span className="text-white/30">entra no território</span>
        </p>
        {lugares.map((l) => {
          posicao += 1;
          const i = posicao;
          const on = Boolean(locais?.picks.some((p) => mesmoLugar(p, l.pick)));
          return <button key={`${l.pick.tipo}:${l.pick.codigo}`} type="button" role="option" aria-selected={on} id={`${id}-o${i}`}
            onMouseEnter={() => setAtivo(i)} onClick={() => alternarLugar(l.pick)}
            className={cn('flex w-full items-start gap-3 rounded-xl px-3 py-2 text-left outline-none transition-colors', i === ativo ? 'bg-white/[0.06]' : 'hover:bg-white/[0.04]')}>
            <span className={cn('mt-0.5 flex size-4 shrink-0 items-center justify-center rounded-[5px] border', on ? 'border-white/70 bg-white text-black' : 'border-white/25 text-white/45')}>
              {on ? <Check aria-hidden className="size-3" strokeWidth={3} /> : <MapPin aria-hidden className="size-2.5" />}
            </span>
            <span className="min-w-0 flex-1">
              <span className={cn('block truncate text-[13px] font-medium', on ? 'text-white' : 'text-white/85')}>{l.pick.rotulo}</span>
              <span className="block truncate text-[11px] text-white/40">{l.detalhe}</span>
            </span>
          </button>;
        })}
      </div>}
      {grupos.length === 0 ? (lugares.length ? null : <p className="px-3 py-6 text-center text-[12.5px] text-white/45">Nenhuma variável{query.trim() ? ` para “${query.trim()}”` : ''}{nFiltros ? ' com esses filtros' : ''}.</p>)
        : grupos.map((g) => <div key={g.id} role="group" aria-label={g.label} className="pb-1">
          <p className="sticky top-0 z-[1] flex items-center justify-between bg-[#0e0e14]/96 px-3 pb-1 pt-2 text-[11px] font-medium text-white/40">
            <span>{g.label}</span><span className="tabular-nums text-white/30">{g.all.length.toLocaleString('pt-BR')}</span>
          </p>
          {g.shown.map((v) => {
            posicao += 1;
            const i = posicao;
            const on = marcadas.has(v.id);
            return <button key={v.id} type="button" role="option" aria-selected={on} id={`${id}-o${i}`}
              onMouseEnter={() => setAtivo(i)} onClick={() => alternar(v.id)}
              className={cn('flex w-full items-start gap-3 rounded-xl px-3 py-2 text-left outline-none transition-colors', i === ativo ? 'bg-white/[0.06]' : 'hover:bg-white/[0.04]')}>
              <span className={cn('mt-0.5 flex size-4 shrink-0 items-center justify-center rounded-[5px] border', on ? 'border-white/70 bg-white text-black' : 'border-white/25')}>
                {on && <Check aria-hidden className="size-3" strokeWidth={3} />}
              </span>
              <span className="min-w-0 flex-1">
                <span className={cn('block truncate text-[13px] font-medium', on ? 'text-white' : 'text-white/85')}>{v.rotulo_pt}</span>
                <span className="block truncate text-[11px] text-white/40">{SOURCE_SHORT_LABELS[v.fonte] ?? index.sourceById.get(v.fonte)?.rotulo ?? v.fonte} · <span className="font-mono">{v.coluna}</span></span>
              </span>
            </button>;
          })}
          {g.all.length > g.shown.length && <button type="button" onClick={() => setExpandidos((e) => [...e, g.id])}
            className="ml-10 rounded-lg px-2 py-1 text-[11.5px] text-white/45 outline-none hover:text-white/80 focus-visible:ring-1 focus-visible:ring-white/40">
            Mostrar mais {(g.all.length - g.shown.length).toLocaleString('pt-BR')}
          </button>}
        </div>)}
      {onBuscarNaCid && query.trim().length >= 3 && !nFiltros && <button type="button"
        title="Abre a CID-10 completa com esta busca: internações (SIH) e óbitos (SIM) no Brasil, por capítulo, grupo ou código"
        onClick={() => { const q = query.trim(); setAberto(false); inputRef.current?.blur(); onBuscarNaCid(q); }}
        className="mt-1 flex w-full items-center gap-3 rounded-xl border-t border-white/[0.06] px-3 py-2.5 text-left outline-none transition-colors hover:bg-white/[0.04] focus-visible:bg-white/[0.06]">
        <BookOpen aria-hidden className="size-4 shrink-0 text-white/45" />
        <span className="min-w-0 flex-1 truncate text-[13px] text-white/75">Procurar “{query.trim()}” na CID-10 completa</span>
      </button>}
    </motion.div>}
  </AnimatePresence>;

  return <div ref={boxRef} className="relative w-full" style={{ fontFamily: FILTER_PANEL_FONT }}>
    <div className="group relative flex h-11 min-h-11 w-full items-center rounded-full border border-white/15 bg-black/45 shadow-[0_8px_32px_rgba(0,0,0,0.45)] backdrop-blur-xl transition-[border-color,background-color] duration-200 hover:bg-black/55 focus-within:border-white/30 focus-within:bg-black/60">
      <Search aria-hidden className="pointer-events-none absolute left-4 size-4 text-white/40 transition-colors group-focus-within:text-white/70" />
      <input ref={inputRef} type="search" role="combobox" value={query} autoComplete="off" placeholder={locais ? 'Buscar variável ou lugar…' : 'Buscar qualquer variável…'} aria-label="Buscar qualquer variável"
        aria-expanded={visivel} aria-controls={visivel ? `${id}-r` : undefined} aria-activedescendant={visivel && resultados.length ? `${id}-o${ativo}` : undefined}
        onFocus={() => setAberto(true)} onChange={(e) => { setQuery(e.currentTarget.value); setAberto(true); setExpandidos([]); }}
        onKeyDown={(e) => {
          if (e.key === 'Escape') { e.preventDefault(); if (query) limpar(); else { setAberto(false); inputRef.current?.blur(); } return; }
          if (!visivel || !resultados.length) return;
          if (e.key === 'ArrowDown') { e.preventDefault(); mover(1); }
          if (e.key === 'ArrowUp') { e.preventDefault(); mover(-1); }
          if (e.key === 'Enter') { e.preventDefault(); escolher(ativo); }
        }}
        className="h-full w-full bg-transparent pl-11 pr-20 text-[13.5px] tracking-[-0.01em] text-white/90 outline-none placeholder:text-white/35 [&::-webkit-search-cancel-button]:appearance-none" />
      <div className="absolute right-2 top-1/2 flex -translate-y-1/2 items-center gap-0.5">
        {query ? <button type="button" aria-label="Limpar busca" onClick={limpar}
          className="flex size-7 items-center justify-center rounded-full text-white/40 transition-colors hover:bg-white/[0.08] hover:text-white active:scale-[0.95]">
          <X aria-hidden className="size-3.5" />
        </button> : <kbd className="pointer-events-none mr-1 rounded-md border border-white/[0.1] bg-white/[0.06] px-1.5 py-0.5 text-[10px] font-semibold text-white/40">/</kbd>}
        <AnchoredFilterPopover open={filtroAberto} ariaLabel="Filtrar a busca" contentClassName="w-[min(420px,calc(100vw-1.5rem))]"
          onOpenChange={(open) => { setFiltroAberto(open); if (!open) { setAberto(true); inputRef.current?.focus(); } }}
          trigger={<button type="button" aria-label={nFiltros ? `Filtrar a busca (${nFiltros} ativos)` : 'Filtrar a busca'} title="Filtrar por fonte, tipo, nível ou ano"
            className={cn('relative flex size-7 items-center justify-center rounded-full outline-none transition-colors hover:bg-white/[0.08] hover:text-white focus-visible:ring-1 focus-visible:ring-white/40',
              nFiltros ? 'text-white/85' : 'text-white/40')}>
            <SlidersHorizontal aria-hidden className="size-3.5" />
            {nFiltros > 0 && <span aria-hidden className="absolute -right-0.5 -top-0.5 flex size-3.5 items-center justify-center rounded-full bg-white text-[9px] font-bold text-black">{nFiltros}</span>}
          </button>}>
          <FilterPanel index={index} filters={filtros} onChange={setFiltros} />
        </AnchoredFilterPopover>
      </div>
    </div>
    {typeof document !== 'undefined' ? createPortal(painel, document.body) : null}
  </div>;
}
