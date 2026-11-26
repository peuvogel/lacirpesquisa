/**
 * Navegador das tabelas oficiais (CID-10, SIGTAP, ocupações, serviços e habilitações do CNES, causas da OMS) em
 * acordeão, com a mesma anatomia da árvore de "Variáveis do território": cada nível abre no lugar (capítulo → grupo →
 * categoria → subcategoria), sem páginas. Cada nível é marcado sozinho: um capítulo inteiro vira uma linha só, assim
 * como uma categoria. Um nível com algo marcado dentro acende a bolinha pela metade e mostra quantos estão marcados.
 * A busca (código ou nome) lista os achados com o caminho; cada parte do caminho leva até ela na árvore.
 */
import { useDeferredValue, useEffect, useMemo, useRef, useState } from 'react';
import { LimparTudo } from './LimparTudo';
import { ChevronRight, Search } from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import { TreeBranch } from '@/components/ui/topicTree/TreeBranch';
import { AnchoredFilterPopover } from '@/components/ui/topicTree/filters/AnchoredFilterPopover';
import { FilterCheck } from '@/components/ui/topicTree/filters/FilterCheck';
import { FilterTrigger } from '@/components/ui/topicTree/filters/FilterTrigger';
import { FILTER_PANEL_FONT } from '@/components/ui/topicTree/filters/filterChrome';
import { handleRowHoverMarquee } from '@/components/ui/topicTree/filters/hoverMarquee';
import '@/components/ui/topicTree/filters/topic-tree.css';
import '@/components/ui/topicTree/styles/scrollbar.css';
import '@/components/ui/topicTree/styles/shimmer-hover.css';
import { cn } from '@/lib/utils';
import { searchNodes, type TableNode } from '../datasus';

const ROW_H = 32;
const keyOf = (node: TableNode) => `${node.nivel}:${node.code}`;
const shownCode = (node: TableNode) => (node.rotuloCodigo ?? node.code).replace(/-/g, '–');

export interface TableBrowserProps {
  /** Nome do navegador (rótulo do campo e da caixa). */
  titulo: string;
  roots: readonly TableNode[];
  children?: ReadonlyMap<string, readonly TableNode[]>;
  /** Todos os nós pesquisáveis. */
  all: readonly TableNode[];
  selected: ReadonlySet<string>;
  onToggle: (code: string) => void;
  /** Aviso curto embaixo da busca (cobertura, regras). */
  nota?: string;
  placeholder?: string;
  /** Rótulo da lista inicial (ex.: "Capítulos da CID-10"). */
  rotuloRaiz: string;
  /** Sem borda e fundo próprios (quando fica dentro de outra caixa). */
  embutido?: boolean;
  /** Nós que só agrupam (sem caixa): clicar abre e fecha. Padrão: todos marcáveis. */
  selectable?: (node: TableNode) => boolean;
  /** Busca própria (ex.: causas da OMS, com "semelhantes"); o padrão é `searchNodes` em `all`. */
  search?: (query: string) => { nodes: readonly TableNode[]; rotulo: string };
  /** Mensagem quando a busca não acha nada. */
  vazio?: string;
  /** Com algo marcado: "Limpar" no canto da caixa, que tira tudo o que foi marcado nela. */
  onLimpar?: () => void;
  /** Nome acessível da busca (padrão: "Buscar em {titulo}"). */
  rotuloBusca?: string;
  /** Raízes que já começam abertas. */
  abertos?: (node: TableNode) => boolean;
  /** Leva até um código (abre os níveis de cima, rola e pisca): usado quando ele é marcado pela busca do topo. */
  revelar?: { code: string; n: number } | null;
  /** Texto que a busca já começa preenchida (ex.: vindo da busca do topo). */
  consultaInicial?: string;
}

/** Árvore navegável (sem o popover): útil dentro de outras caixas. */
export function TableBrowserPanel({ titulo, roots, children, all, selected, onToggle, nota, placeholder, rotuloRaiz, embutido = false, selectable, search, vazio = 'Nada encontrado', rotuloBusca, abertos, revelar = null, onLimpar, consultaInicial = '' }: TableBrowserProps) {
  const [query, setQuery] = useState(consultaInicial);
  const [expanded, setExpanded] = useState<ReadonlySet<string>>(() => new Set(abertos ? roots.filter(abertos).map(keyOf) : []));
  // Um galho já aberto continua montado (fechado com altura 0), senão o fechamento não teria o que animar.
  const [everExpanded, setEverExpanded] = useState<ReadonlySet<string>>(() => new Set(abertos ? roots.filter(abertos).map(keyOf) : []));
  const [revealKey, setRevealKey] = useState<string | null>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const deferred = useDeferredValue(query);
  const podeMarcar = (node: TableNode) => (selectable ? selectable(node) : true);

  /** Pai de cada nó (pelo mapa de filhos) e o código → nó dos marcáveis. */
  const { parentOf, byCode } = useMemo(() => {
    const parent = new Map<string, TableNode>();
    for (const list of [roots, ...(children ? [...children.values()] : [])]) {
      for (const node of list) {
        for (const child of children?.get(node.code) ?? []) if (!parent.has(keyOf(child))) parent.set(keyOf(child), node);
      }
    }
    const codes = new Map<string, TableNode[]>();
    for (const node of all) codes.set(node.code, [...(codes.get(node.code) ?? []), node]);
    return { parentOf: parent, byCode: codes };
  }, [roots, children, all]);
  const ancestorsOf = (node: TableNode): TableNode[] => {
    const out: TableNode[] = [];
    for (let p = parentOf.get(keyOf(node)); p && out.length < 12; p = parentOf.get(keyOf(p))) out.unshift(p);
    return out;
  };

  // Quantos marcados há dentro de cada nó (a bolinha e a contagem do pai).
  const inside = useMemo(() => {
    const count = new Map<string, number>();
    for (const code of selected) {
      for (const node of byCode.get(code) ?? []) {
        if (!podeMarcar(node)) continue;
        for (let p = parentOf.get(keyOf(node)); p; p = parentOf.get(keyOf(p))) count.set(keyOf(p), (count.get(keyOf(p)) ?? 0) + 1);
      }
    }
    return count;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selected, byCode, parentOf, selectable]);

  const found = useMemo(() => {
    if (!deferred.trim()) return null;
    if (search) return search(deferred);
    const nodes = searchNodes(all, deferred);
    return { nodes, rotulo: `Encontrados (${nodes.length}${nodes.length >= 400 ? '+' : ''})` };
  }, [all, deferred, search]);

  useEffect(() => { if (scrollRef.current) scrollRef.current.scrollTop = 0; }, [deferred]);

  const toggleExpand = (key: string) => {
    setExpanded((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key); else next.add(key);
      return next;
    });
    setEverExpanded((prev) => (prev.has(key) ? prev : new Set([...prev, key])));
  };

  // Clicar no caminho de um achado leva até ele na árvore: limpa a busca, abre os ancestrais e rola até a linha.
  const revealInTree = (node: TableNode) => {
    // O próprio nível também abre, para mostrar o que tem dentro (onde está o achado).
    const keys = [...ancestorsOf(node), node].map(keyOf);
    setQuery('');
    setExpanded((prev) => new Set([...prev, ...keys]));
    setEverExpanded((prev) => new Set([...prev, ...keys]));
    setRevealKey(keyOf(node));
  };
  useEffect(() => {
    if (!revelar) return;
    const nos = byCode.get(revelar.code) ?? [];
    const alvo = nos.find((n) => podeMarcar(n)) ?? nos[0];
    if (alvo) revealInTree(alvo);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [revelar?.n]);
  useEffect(() => {
    if (!revealKey) return;
    const frame = requestAnimationFrame(() => {
      const row = scrollRef.current?.querySelector<HTMLElement>(`[data-table-row="${CSS.escape(revealKey)}"]`);
      row?.scrollIntoView?.({ block: 'center', behavior: 'smooth' });
      row?.classList.add('mn-tree-row--reveal');
      window.setTimeout(() => row?.classList.remove('mn-tree-row--reveal'), 1600);
      setRevealKey(null);
    });
    return () => cancelAnimationFrame(frame);
  }, [revealKey]);

  const renderNode = (node: TableNode, depth: number, comCaminho = false) => {
    const key = keyOf(node);
    const filhos = node.temFilhos ? children?.get(node.code) ?? [] : [];
    const hasChildren = filhos.length > 0;
    const isExpanded = expanded.has(key);
    const marcavel = podeMarcar(node);
    const checked = marcavel && selected.has(node.code);
    const dentro = inside.get(key) ?? 0;
    const codigo = shownCode(node);
    // Nome acessível com o código como na tabela (hífen), para a busca e os leitores de tela.
    const codigoAria = node.rotuloCodigo ?? node.code;
    const caminho = comCaminho ? ancestorsOf(node) : [];
    const sticky = hasChildren && isExpanded;
    return <div key={key} className="select-none">
      <div data-table-row={key} onPointerEnter={handleRowHoverMarquee} onFocus={handleRowHoverMarquee}
        className={cn('mn-tree-row mn-marquee-host group/row relative flex h-8 shrink-0 items-center pr-1', depth === 0 ? 'pl-2.5' : 'pl-5', sticky && 'mn-tree-row--sticky')}
        style={sticky ? { position: 'sticky', top: depth * ROW_H, zIndex: 40 - depth } : undefined}>
        {depth > 0 && <>
          <span aria-hidden className="pointer-events-none absolute left-0 top-1/2 h-px w-2 -translate-y-1/2 bg-white/[0.09]" />
          <span aria-hidden className={cn('pointer-events-none absolute left-2 top-1/2 h-1.5 w-1.5 -translate-y-1/2 rounded-full transition-[background-color,box-shadow] duration-150',
            checked ? 'bg-white shadow-[0_0_12px_rgba(255,255,255,0.55)]' : dentro ? 'bg-white/50' : 'bg-white/[0.12] group-hover/row:bg-white/[0.25]')} />
        </>}
        <button type="button" role={marcavel ? 'checkbox' : undefined} aria-checked={marcavel ? checked : undefined}
          aria-expanded={!marcavel && hasChildren ? isExpanded : undefined}
          aria-label={codigoAria ? `${codigoAria} ${node.label}` : node.label}
          onClick={() => (marcavel ? onToggle(node.code) : hasChildren ? toggleExpand(key) : undefined)}
          className={cn('flex h-full min-w-0 flex-1 items-center gap-2.5 rounded-md text-left outline-none focus-visible:ring-1 focus-visible:ring-white/30', hasChildren && 'pr-7')}>
          {marcavel && <FilterCheck checked={checked} className="shrink-0" />}
          {codigo && <span className="shrink-0 font-mono text-[11.5px] text-white/45">{codigo}</span>}
          <span className={cn('mn-hover-marquee min-w-0 flex-1 truncate text-[13px] font-medium tracking-[-0.015em] transition-colors duration-150',
            checked ? 'text-white' : dentro ? 'text-white/80' : 'text-white/55 group-hover/row:text-white/80')}>{node.label}</span>
          {hasChildren && <span className="hidden shrink-0 text-[11px] font-medium tabular-nums tracking-[-0.195px] sm:block">
            {dentro ? <><span className="text-white">{dentro.toLocaleString('pt-BR')}</span><span className="text-white/35">/{filhos.length.toLocaleString('pt-BR')}</span></>
              : <span className="text-white/50">{filhos.length.toLocaleString('pt-BR')}</span>}
          </span>}
        </button>
        {hasChildren ? <button type="button" onClick={() => toggleExpand(key)} aria-expanded={isExpanded}
          aria-label={`${isExpanded ? 'Recolher' : 'Expandir'} ${codigoAria ? `${codigoAria} ` : ''}${node.label}`}
          className={cn('absolute inset-y-0 right-0 flex items-center justify-end rounded-md pr-1.5 text-white/35 outline-none transition-colors duration-150 hover:text-white/75 focus-visible:ring-1 focus-visible:ring-white/30', marcavel ? 'left-1/2' : 'w-10')}>
          <ChevronRight aria-hidden className={cn('h-3.5 w-3.5 transition-transform duration-200 ease-[cubic-bezier(0.22,1,0.36,1)]', isExpanded && 'rotate-90')} />
        </button> : <span aria-hidden className="ml-1 h-6 w-6 shrink-0" />}
      </div>
      {caminho.length > 0 && <p className="mn-tree-result-context">
        {caminho.map((p, i) => <span key={keyOf(p)}>
          <button type="button" onClick={() => revealInTree(p)} aria-label={`Ver ${p.label} na árvore`} className="mn-glow-hover mn-tree-crumb">{p.label}</button>
          {i < caminho.length - 1 && <span aria-hidden> / </span>}
        </span>)}
      </p>}
      {hasChildren && (isExpanded || everExpanded.has(key)) && <TreeBranch open={isExpanded}>
        <div role="group" className={cn('relative flex flex-col border-l border-white/[0.07]', depth === 0 ? 'ml-[17px]' : 'ml-[27px]')}>
          {filhos.map((child) => renderNode(child, depth + 1))}
        </div>
      </TreeBranch>}
    </div>;
  };

  const listLabel = found ? found.rotulo : rotuloRaiz;
  return <div className={cn('mn-topic-picker flex h-[min(480px,62vh)] w-full min-w-0 flex-col overflow-hidden', !embutido && 'rounded-2xl border border-white/[0.08] bg-[#0a0a0e] shadow-[0_28px_70px_-32px_rgba(0,0,0,0.95)]')}
    style={{ fontFamily: FILTER_PANEL_FONT }}>
    <div className="space-y-2 border-b border-white/[0.05] p-3">
      <div className="relative">
        <Search aria-hidden className="pointer-events-none absolute left-3.5 top-1/2 size-4 -translate-y-1/2 text-white/30" />
        <input type="search" value={query} onChange={(e) => setQuery(e.currentTarget.value)}
          aria-label={rotuloBusca ?? `Buscar em ${titulo}`} placeholder={placeholder ?? 'Buscar por código ou nome'}
          className="h-10 w-full rounded-xl border border-white/[0.06] bg-black/40 pl-10 pr-3 text-[13px] font-medium tracking-[-0.015em] text-white/90 outline-none placeholder:text-white/30 focus:border-white/15" />
      </div>
      {nota && <p className="text-[11.5px] leading-snug text-white/50">{nota}</p>}
    </div>
    <div className="flex items-center justify-between gap-2 px-4 pb-1 pt-2">
      <p className="truncate text-[11px] font-medium text-white/40">{listLabel}</p>
      {onLimpar && <LimparTudo ariaLabel={`Limpar ${titulo}`} onClick={onLimpar} className="-my-1 shrink-0" />}
    </div>
    <div ref={scrollRef} role="group" aria-label={listLabel} aria-busy={query !== deferred}
      className="custom-scrollbar relative flex min-h-0 flex-1 flex-col overflow-y-auto px-2 pb-2 outline-none">
      {found
        ? (found.nodes.length ? found.nodes.map((node) => renderNode(node, 0, true)) : <p className="px-2.5 py-4 text-[13px] text-white/50">{vazio}</p>)
        : roots.map((node) => renderNode(node, 0))}
    </div>
  </div>;
}

/** O navegador dentro de um campo que abre uma caixa (mesmo gatilho dos outros filtros). */
export function TableBrowser({ icon, selectedLabels, disabled, pedido = null, ...props }: TableBrowserProps & {
  icon: LucideIcon; selectedLabels: string[]; disabled?: boolean;
  /** Pedido da busca do topo: abre a caixa com a busca já preenchida (cada `n` novo abre de novo). */
  pedido?: { consulta: string; n: number } | null;
}) {
  const [open, setOpen] = useState(false);
  useEffect(() => { if (pedido && !disabled) setOpen(true); }, [pedido, disabled]);
  return <AnchoredFilterPopover open={open && !disabled} onOpenChange={(o) => setOpen(o && !disabled)} ariaLabel={props.titulo} contentClassName="w-[min(600px,calc(100vw-1.5rem))]"
    trigger={<FilterTrigger label={props.titulo} placeholder={disabled ? `${props.titulo} (carregando…)` : props.titulo} selectedLabels={selectedLabels}
      open={open} icon={icon} compact />}>
    <TableBrowserPanel key={pedido?.n ?? 0} {...props} consultaInicial={pedido?.consulta ?? ''} />
  </AnchoredFilterPopover>;
}
