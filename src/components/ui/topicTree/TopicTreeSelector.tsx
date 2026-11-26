import { useState, useMemo, useRef, useEffect } from 'react';
import { ChevronRight, Search } from 'lucide-react';
import { cn } from '@/lib/utils';
import './styles/shimmer-hover.css';
import './filters/keycap.css';
import './styles/scrollbar.css';
import { FilterCheck } from './filters/FilterCheck';
import { TopicNode } from './types';
import { TreeBranch } from './TreeBranch';
import { taxonomySearchScore } from './services/taxonomySearch';
import { findNearbyTopics, nearbyIndexFor, NEARBY_MAX_DIRECT, type NearbyDoc } from './services/taxonomyNearby';
import './filters/topic-tree.css';
import { handleRowHoverMarquee } from './filters/hoverMarquee';
import { TopicSelectionPeek, PEEK_DELAY } from './filters/TopicSelectionPeek';
import { topicPeekItems } from './filters/topicSelectionSummary';

interface TopicTreeSelectorProps {
    nodes: TopicNode[];
    selected: string[];
    onToggle: (ids: string[]) => void;
    /** Relatório: a mesma árvore, sem busca, sem checkbox e sem roubar o foco. */
    browse?: boolean;
    locale?: 'pt' | 'en';
    searchPlaceholder?: string;
    emptyLabel?: string;
    selectionCount?: number;
    selectionMode?: 'filter' | 'items';
    selectionSummary?: string;
    showSelectionPeek?: boolean;
    /** Leva até um tópico (abre os ancestrais, rola e pisca): usado quando ele é marcado de fora, pela busca. */
    revelar?: { id: string; n: number } | null;
}

/**
 * Árvore de especialidades → temas → subfocos. A hierarquia é desenhada como a
 * "Classificação" da QuestionView: um trilho vertical desce do checkbox do pai
 * e cada filho sai dele por um traço até uma bolinha. Selecionar não pinta a
 * linha — só clareia o nome, marca o checkbox e acende a bolinha. Abrir e
 * fechar desliza a altura do galho (grid-template-rows, em topic-tree.css).
 */
interface TreeRow { node: TopicNode; context: string; ancestors: string[] }

/** A árvore em lista, uma vez por árvore (a busca por aproximação só acontece às vezes). */
const treeRows = new WeakMap<TopicNode[], { docs: NearbyDoc[]; byId: Map<string, TreeRow> }>();
function rowsOfTree(nodes: TopicNode[]) {
    let rows = treeRows.get(nodes);
    if (!rows) {
        const docs: NearbyDoc[] = [];
        const byId = new Map<string, TreeRow>();
        const visit = (list: TopicNode[], trail: string[], ids: string[], parentId: string | null) => {
            for (const node of list) {
                docs.push({ id: node.id, label: node.label, aliases: node.aliases, parentId });
                byId.set(node.id, { node, context: trail.join(' / '), ancestors: ids });
                visit(node.children ?? [], [...trail, node.label], [...ids, node.id], node.id);
            }
        };
        visit(nodes, [], [], null);
        rows = { docs, byId };
        treeRows.set(nodes, rows);
    }
    return rows;
}

export default function TopicTreeSelector({ nodes, selected, onToggle, browse = false, locale = 'pt', searchPlaceholder, emptyLabel, selectionCount = selected.length, selectionMode = 'filter', selectionSummary, showSelectionPeek = true, revelar = null }: TopicTreeSelectorProps) {
    const isEn = locale === 'en';
    const [search, setSearch] = useState('');
    const [expanded, setExpanded] = useState<string[]>([]);
    // Um galho já aberto continua montado (fechado com altura 0), senão o
    // fechamento não teria o que animar. Nunca aberto = nunca montado: a árvore
    // inteira de uma vez custaria caro.
    const [everExpanded, setEverExpanded] = useState<string[]>([]);
    // Cursor em "Limpar": as caixas marcadas ficam vermelhas antes do clique.
    const [clearHover, setClearHover] = useState(false);
    const searchInputRef = useRef<HTMLInputElement>(null);
    const selectedIds = useMemo(() => new Set(selected), [selected]);

    useEffect(() => {
        if (browse) return;
        requestAnimationFrame(() => {
            searchInputRef.current?.focus({ preventScroll: true });
        });
    }, [browse]);

    const toggleExpand = (id: string) => {
        setExpanded(prev => {
            const next = prev.includes(id) ? prev.filter(i => i !== id) : [...prev, id];
            if (!prev.includes(id)) {
                setEverExpanded(e => e.includes(id) ? e : [...e, id]);
            }
            return next;
        });
    };

    const getAllChildIds = (node: TopicNode, out: string[] = []): string[] => {
        out.push(node.id);
        node.children?.forEach(child => getAllChildIds(child, out));
        return out;
    };

    // Estado de cada tópico numa passada só (tamanho do galho e quantos dele
    // estão marcados). Antes cada linha recolhia o galho inteiro a cada
    // render: com Clínica Médica (3.903 tópicos) isso travava o clique.
    const subtreeSize = useMemo(() => {
        const size = new Map<string, number>();
        const visit = (node: TopicNode): number => {
            let total = 1;
            node.children?.forEach(child => { total += visit(child); });
            size.set(node.id, total);
            return total;
        };
        nodes.forEach(visit);
        return size;
    }, [nodes]);
    const selectedInside = useMemo(() => {
        const count = new Map<string, number>();
        if (selectedIds.size === 0) return count;
        const visit = (node: TopicNode): number => {
            let total = selectedIds.has(node.id) ? 1 : 0;
            node.children?.forEach(child => { total += visit(child); });
            if (total) count.set(node.id, total);
            return total;
        };
        nodes.forEach(visit);
        return count;
    }, [nodes, selectedIds]);

    const getSelectionState = (node: TopicNode): 'none' | 'partial' | 'all' => {
        const hit = selectedInside.get(node.id) ?? 0;
        if (hit === 0) return 'none';
        return hit === (subtreeSize.get(node.id) ?? 1) ? 'all' : 'partial';
    };

    const handleNodeToggle = (node: TopicNode) => {
        const allChildren = getAllChildIds(node);
        if (getSelectionState(node) === 'all') {
            const remove = new Set(allChildren);
            onToggle(selected.filter(id => !remove.has(id)));
        } else {
            onToggle(Array.from(new Set([...selected, ...allChildren])));
        }
    };

    const searchResults = useMemo(() => {
        if (!search.trim()) return [];
        const results: {node: TopicNode; context: string; ancestors: string[]; score: number}[]=[];
        const visit=(list: TopicNode[], trail: string[], ids: string[]) => {
            for (const node of list) {
                const score=taxonomySearchScore(node.label,node.aliases,search);
                if (score) results.push({node,context:trail.join(' / '),ancestors:ids,score});
                visit(node.children??[],[...trail,node.label],[...ids,node.id]);
            }
        };
        visit(nodes,[],[]);
        const collator=new Intl.Collator(isEn ? 'en-US' : 'pt-BR',{sensitivity:'base'});
        return results.sort((a,b)=>b.score-a.score || collator.compare(a.node.label,b.node.label) || a.context.localeCompare(b.context)).slice(0,100);
    }, [nodes, search]);
    // Pouco ou nada casou com o texto: o que parece ter sido o pretendido e os vizinhos.
    const nearby = useMemo(() => {
        if (!search.trim() || searchResults.length > NEARBY_MAX_DIRECT) return { typos: [], related: [] };
        const rows = rowsOfTree(nodes);
        const found = findNearbyTopics(nearbyIndexFor(rows.docs, docs => docs), search, searchResults.map(result => result.node.id));
        const toRows = (ids: string[]) => ids.flatMap((id) => {
            const row = rows.byId.get(id);
            return row ? [row] : [];
        });
        return { typos: toRows(found.typos), related: toRows(found.related) };
    }, [nodes, search, searchResults]);
    const isSearching=Boolean(search.trim());
    const nothingFound=isSearching && searchResults.length===0 && nearby.typos.length===0 && nearby.related.length===0;

    // Clicar no caminho do resultado leva até ele na árvore: limpa a busca,
    // abre os ancestrais e rola até a linha (com uma piscada para achar).
    const scrollRef=useRef<HTMLDivElement>(null);
    const [revealId,setRevealId]=useState<string|null>(null);
    const revealInTree=(id: string, ancestors: string[]) => {
        setSearch('');
        setExpanded(prev=>Array.from(new Set([...prev,...ancestors])));
        setEverExpanded(prev=>Array.from(new Set([...prev,...ancestors])));
        setRevealId(id);
    };
    // Pedido de fora (busca do topo): o mesmo caminho do clique num resultado, até o tópico.
    useEffect(()=>{
        if (!revelar) return;
        const row=rowsOfTree(nodes).byId.get(revelar.id);
        if (row) revealInTree(revelar.id,row.ancestors);
        // eslint-disable-next-line react-hooks/exhaustive-deps
    },[revelar?.n]);
    useEffect(()=>{
        if (!revealId) return;
        const frame=requestAnimationFrame(()=>{
            const row=scrollRef.current?.querySelector<HTMLElement>(`[data-topic-row="${CSS.escape(revealId)}"]`);
            row?.scrollIntoView?.({block:'center',behavior:'smooth'});
            row?.classList.add('mn-tree-row--reveal');
            window.setTimeout(()=>row?.classList.remove('mn-tree-row--reveal'),1600);
            // Chegou: depois da rolagem, o próprio tópico abre (com a animação
            // do galho) para mostrar o que tem dentro.
            const id=revealId;
            window.setTimeout(()=>{
                setEverExpanded(prev=>prev.includes(id)?prev:[...prev,id]);
                setExpanded(prev=>prev.includes(id)?prev:[...prev,id]);
            },350);
            setRevealId(null);
        });
        return ()=>cancelAnimationFrame(frame);
    },[revealId]);

    // Sticky: o cabeçalho grudado mais fundo (o assunto que se está olhando)
    // brilha discretamente; troca com fade quando outro gruda no lugar.
    useEffect(()=>{
        const list=scrollRef.current;
        if (!list || browse) return;
        let frame=0;
        const mark=()=>{
            frame=0;
            const top=list.getBoundingClientRect().top;
            let current: HTMLElement|null=null;
            list.querySelectorAll<HTMLElement>('.mn-tree-row--sticky').forEach(row=>{
                const wrap=row.parentElement;
                if (!wrap) return;
                // Grudou = a linha já desceu além do topo natural do seu bloco.
                const stuck=row.getBoundingClientRect().top-wrap.getBoundingClientRect().top>0.5
                    && row.getBoundingClientRect().top>=top-1;
                if (stuck) current=row;
            });
            list.querySelectorAll('.mn-tree-row--stuck-last').forEach(el=>{ if (el!==current) el.classList.remove('mn-tree-row--stuck-last'); });
            (current as HTMLElement|null)?.classList.add('mn-tree-row--stuck-last');
        };
        const onScroll=()=>{ if (!frame) frame=requestAnimationFrame(mark); };
        list.addEventListener('scroll',onScroll,{passive:true});
        onScroll();
        return ()=>{ list.removeEventListener('scroll',onScroll); if (frame) cancelAnimationFrame(frame); };
    },[browse,expanded,search]);

    // Repousar num tópico com algo marcado mostra O QUE está marcado nele
    // (galho inteiro = só os filhos imediatos). Dá para levar o mouse até a
    // dica e rolar. Clicar na linha some com ela até o cursor sair.
    const [peek,setPeek]=useState<{node: TopicNode; rect: DOMRect}|null>(null);
    const peekTimer=useRef<{open?: number; close?: number; muted?: string}>({});
    const selectionPeekEnabled = !browse && showSelectionPeek;
    const clearPeekTimers=()=>{ window.clearTimeout(peekTimer.current.open); window.clearTimeout(peekTimer.current.close); };
    const closePeekSoon=()=>{
        window.clearTimeout(peekTimer.current.open);
        window.clearTimeout(peekTimer.current.close);
        peekTimer.current.close=window.setTimeout(()=>setPeek(null),160);
    };
    const armPeek=(node: TopicNode, row: HTMLElement)=>{
        if (peekTimer.current.muted===node.id) return;
        // Nada marcado dentro, ou folha inteira marcada: não há o que listar.
        const state=getSelectionState(node);
        if (state==='none' || (state==='all' && !node.children?.length)) return;
        clearPeekTimers();
        // Âncora = o fim do NOME (não a linha toda, que vai até a borda).
        const anchorOf=()=>{
            const label=row.querySelector<HTMLElement>('button > span.truncate');
            const text=label?.firstChild;
            if (text && typeof document.createRange==='function') {
                const range=document.createRange();
                range.selectNodeContents(text);
                const r=range.getBoundingClientRect?.();
                // Nome cortado com "…": não passa da caixa do rótulo.
                if (r && r.width>0) {
                    const box=label!.getBoundingClientRect();
                    return new DOMRect(r.left,r.top,Math.min(r.right,box.right)-r.left,r.height);
                }
            }
            return label?.getBoundingClientRect() ?? row.getBoundingClientRect();
        };
        peekTimer.current.open=window.setTimeout(()=>setPeek({node,rect:anchorOf()}),PEEK_DELAY);
    };
    const mutePeek=(node: TopicNode)=>{
        clearPeekTimers();
        peekTimer.current.muted=node.id;
        setPeek(null);
    };
    useEffect(()=>()=>clearPeekTimers(),[]);
    // Rolou a lista: a dica perderia a âncora.
    useEffect(()=>{
        const list=scrollRef.current;
        if (!list) return;
        const onScroll=()=>{ clearPeekTimers(); setPeek(null); };
        list.addEventListener('scroll',onScroll,{passive:true});
        return ()=>list.removeEventListener('scroll',onScroll);
    },[]);

    const renderNode = (node: TopicNode, depth = 0, searchContext?: string, ancestors: string[] = []) => {
        const isResult=searchContext!==undefined;
        // Resultado da busca também abre e destrincha os subtópicos.
        const hasChildren = Boolean(node.children && node.children.length > 0);
        const isExpanded = expanded.includes(node.id);
        const state = getSelectionState(node);

        return (
            <div key={node.id} className="select-none">
                {/* Linha de 32px. Nível 0 começa no checkbox; os filhos começam
                    20px depois do trilho do pai (traço + bolinha no meio). */}
                <div
                    data-topic-row={node.id}
                    onPointerEnter={(e) => {
                        handleRowHoverMarquee(e);
                        if (selectionPeekEnabled) armPeek(node, e.currentTarget);
                    }}
                    onFocus={handleRowHoverMarquee}
                    onPointerLeave={selectionPeekEnabled ? ()=>{ if (peekTimer.current.muted===node.id) peekTimer.current.muted=undefined; closePeekSoon(); } : undefined}
                    onPointerDownCapture={selectionPeekEnabled ? ()=>mutePeek(node) : undefined}
                    className={cn('mn-tree-row mn-marquee-host group/row relative flex h-8 shrink-0 items-center pr-1', depth === 0 ? 'pl-2.5' : 'pl-5', hasChildren && isExpanded && !browse && 'mn-tree-row--sticky')}
                    style={hasChildren && isExpanded && !browse ? {position:'sticky',top:depth*32,zIndex:40-depth}:undefined}
                >
                    {depth > 0 && (
                        <>
                            <span
                                aria-hidden="true"
                                className="pointer-events-none absolute left-0 top-1/2 h-px w-2 -translate-y-1/2 bg-white/[0.09]"
                            />
                            <span
                                aria-hidden="true"
                                className={cn(
                                    'pointer-events-none absolute left-2 top-1/2 h-1.5 w-1.5 -translate-y-1/2 rounded-full transition-[background-color,box-shadow] duration-150',
                                    state === 'all'
                                        ? 'bg-white shadow-[0_0_12px_rgba(255,255,255,0.55)]'
                                        : state === 'partial'
                                            ? 'bg-white/50'
                                            : 'bg-white/[0.12] group-hover/row:bg-white/[0.25]',
                                )}
                            />
                        </>
                    )}

                    <button
                        type="button"
                        role={browse ? undefined : 'checkbox'}
                        aria-checked={browse ? undefined : state === 'all' ? true : state === 'partial' ? 'mixed' : false}
                        aria-expanded={browse && hasChildren ? isExpanded : undefined}
                        onClick={() => (browse ? (hasChildren ? toggleExpand(node.id) : undefined) : handleNodeToggle(node))}
                        /* pr-7 guarda o canto direito para a seta, que é um
                           overlay por cima desta metade da linha. */
                        className={cn(
                            'flex h-full min-w-0 flex-1 items-center gap-2.5 rounded-md text-left outline-none focus-visible:ring-1 focus-visible:ring-white/30',
                            hasChildren && 'pr-7',
                        )}
                    >
                        {!browse && <FilterCheck checked={state === 'all' ? true : state === 'partial' ? 'mixed' : false} />}
                        <span
                            className={cn(
                                'mn-hover-marquee min-w-0 flex-1 truncate text-[13px] font-medium tracking-[-0.015em] transition-colors duration-150',
                                state === 'all'
                                    ? 'text-white'
                                    : state === 'partial'
                                        ? 'text-white/80'
                                        : 'text-white/55 group-hover/row:text-white/80',
                            )}
                        >
                            {node.label}
                        </span>
                        {/* O contador some em telas estreitas: com nome longo ele
                            e a seta disputavam o mesmo canto. Mesma letra do contador
                            de Banca / Instituição (OptionListPanel), medida no navegador:
                            lá o `text-white/28` não existe no CSS e o número herda o
                            branco, o peso 500 e o espaçamento da linha de 13px. */}
                        {/* Sem contagem (ex.: a lista de gráficos), nada: o "—" solto em toda linha era ruído. */}
                        {node.count !== undefined && <span className="hidden shrink-0 text-[11px] font-medium tabular-nums tracking-[-0.195px] text-white sm:block">
                            {node.count.toLocaleString()}
                        </span>}
                    </button>

                    {/* Expandir pega da METADE da linha até a ponta direita (por
                        cima do contador), não só o quadradinho da seta: mirar 24px
                        era difícil. A esquerda continua sendo trilho → bolinha →
                        checkbox. Sem fundo no hover — só a seta clareia. */}
                    {hasChildren ? (
                        <button
                            type="button"
                            onClick={() => toggleExpand(node.id)}
                            aria-expanded={isExpanded}
                            aria-label={isEn ? `${isExpanded ? 'Collapse' : 'Expand'} ${node.label}` : `${isExpanded ? 'Recolher' : 'Expandir'} ${node.label}`}
                            className="absolute inset-y-0 left-1/2 right-0 flex items-center justify-end rounded-md pr-1.5 text-white/35 outline-none transition-colors duration-150 hover:text-white/75 focus-visible:ring-1 focus-visible:ring-white/30"
                        >
                            <ChevronRight
                                aria-hidden="true"
                                className={cn(
                                    'h-3.5 w-3.5 transition-transform duration-200 ease-[cubic-bezier(0.22,1,0.36,1)]',
                                    isExpanded && 'rotate-90',
                                )}
                            />
                        </button>
                    ) : (
                        <span aria-hidden="true" className="ml-1 h-6 w-6 shrink-0" />
                    )}
                </div>
                {isResult && searchContext && (
                    // Cada nível do caminho leva até ELE na árvore.
                    <p className="mn-tree-result-context">
                        {searchContext.split(' / ').map((label, i, all) => (
                            <span key={ancestors[i] ?? i}>
                                <button
                                    type="button"
                                    onClick={() => ancestors[i] && revealInTree(ancestors[i], ancestors.slice(0, i))}
                                    aria-label={isEn ? `View ${label} in tree` : `Ver ${label} na árvore`}
                                    className="mn-glow-hover mn-tree-crumb"
                                >
                                    {label}
                                </button>
                                {i < all.length - 1 && <span aria-hidden="true"> / </span>}
                            </span>
                        ))}
                    </p>
                )}

                {/* Trilho: desce do centro do checkbox desta linha (pl-2.5 → 18px,
                    pl-5 → 28px) e liga as bolinhas dos filhos. A altura desliza de
                    0fr a 1fr (topic-tree.css), sem número mágico de altura. */}
                {hasChildren && (isExpanded || everExpanded.includes(node.id)) && (
                    <TreeBranch open={isExpanded}>
                        <div
                            role="group"
                            className={cn(
                                'relative flex flex-col border-l border-white/[0.07]',
                                depth === 0 ? 'ml-[17px]' : 'ml-[27px]',
                            )}
                        >
                            {node.children!.map(child => renderNode(child, depth + 1))}
                        </div>
                    </TreeBranch>
                )}
            </div>
        );
    };

    const allIds = selectionMode === 'items' ? nodes.flatMap((node) => getAllChildIds(node)) : [];
    const allChecked = selectionMode === 'items' ? allIds.length > 0 && allIds.every((id) => selectedIds.has(id)) : selected.length === 0;
    const toggleAll = () => onToggle(selectionMode === 'items' && !allChecked ? allIds : []);
    const tree = (
        <>
            {!browse && !search && (
                <button
                    type="button"
                    role="checkbox"
                    aria-checked={allChecked}
                    onClick={toggleAll}
                    className="mn-tree-row group/row flex h-8 shrink-0 items-center gap-2.5 rounded-md pl-2.5 pr-1 text-left outline-none focus-visible:ring-1 focus-visible:ring-white/30"
                >
                    <FilterCheck checked={allChecked} />
                    <span
                        className={cn(
                            'truncate text-[13px] font-medium tracking-[-0.015em] transition-colors duration-150',
                            allChecked ? 'text-white' : 'text-white/55 group-hover/row:text-white/80',
                        )}
                    >
                        {isEn ? 'All' : 'Todos'}
                    </span>
                </button>
            )}
            {nodes.map(node => renderNode(node))}
        </>
    );

    if (browse) {
        return (
            <div data-testid="topic-tree" className="mn-topic-picker min-w-0">
                {nodes.length === 0 ? null : tree}
            </div>
        );
    }

    return (
        <div
            data-tree-clearing={clearHover && selected.length > 0 ? 'true' : undefined}
            className="mn-topic-picker flex h-[min(420px,55vh)] w-full min-w-0 flex-col overflow-hidden rounded-2xl border border-white/[0.08] bg-[#0a0a0e] shadow-[0_28px_70px_-32px_rgba(0,0,0,0.95)]"
            style={{
                fontFamily:
                    '-apple-system, BlinkMacSystemFont, "SF Pro Text", "SF Pro Display", system-ui, sans-serif',
            }}
        >
            <div className="border-b border-white/[0.05] p-3">
                <div className="relative flex items-center">
                    <Search className="absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-white/30" />
                    <input
                        ref={searchInputRef}
                        value={search}
                        onChange={e => setSearch(e.target.value)}
                        aria-label={searchPlaceholder ?? (isEn ? 'Search organ systems, topics…' : 'Pesquisar especialidades, temas…')}
                        placeholder={searchPlaceholder ?? (isEn ? 'Search organ systems, topics…' : 'Pesquisar especialidades, temas…')}
                        className="h-11 w-full rounded-2xl border border-white/[0.06] bg-black/40 pl-11 pr-12 text-[13px] font-medium tracking-[-0.015em] text-white/90 outline-none placeholder:text-white/25 focus:border-white/15"
                    />
                    <span className="mn-key-push absolute right-2.5 top-1/2 -translate-y-1/2 shrink-0">
                        <span className="mn-key-push__face !h-6 !min-w-0 !px-1.5">
                            <kbd className="mn-keycap font-sans text-[10px] font-bold" aria-label={isEn ? 'Enter key' : 'Tecla Enter'}>↵</kbd>
                        </span>
                    </span>
                </div>
            </div>

            <div ref={scrollRef} data-testid="topic-tree-scroll" className="custom-scrollbar relative flex min-h-0 flex-1 flex-col overflow-y-auto px-2 pb-2">
                {(isSearching ? nothingFound : nodes.length===0) ? (
                    <div className="flex h-full flex-col items-center justify-center gap-2 py-10 text-white/25">
                        <Search className="h-8 w-8" />
                        <p className="text-[13px] font-medium tracking-[-0.015em]">{emptyLabel ?? (isEn ? 'No topics found' : 'Nenhum tópico encontrado')}</p>
                    </div>
                ) : (
                    <>
                    <div className="pt-2">
                        {/* Padrão da caixa: nada marcado = todas as especialidades
                            entram na sessão. Marcar uma desmarca esta sozinha. */}
                        {!isSearching && (
                            <button
                                type="button"
                                role="checkbox"
                                aria-checked={allChecked}
                                onClick={toggleAll}
                                className="mn-tree-row group/row flex h-8 shrink-0 items-center gap-2.5 rounded-md pl-2.5 pr-1 text-left outline-none focus-visible:ring-1 focus-visible:ring-white/30"
                            >
                                <FilterCheck checked={allChecked} />
                                <span
                                    className={cn(
                                        'truncate text-[13px] font-medium tracking-[-0.015em] transition-colors duration-150',
                                        allChecked ? 'text-white' : 'text-white/55 group-hover/row:text-white/80',
                                    )}
                                >
                                    {isEn ? 'All' : 'Todos'}
                                </span>
                            </button>
                        )}
                        {isSearching ? searchResults.map(({node,context,ancestors})=>renderNode(node,0,context,ancestors)) : nodes.map(node => renderNode(node))}
                        {isSearching && nearby.typos.length>0 && (
                            <>
                                <p className="px-2.5 pb-1 pt-3 text-[11px] font-semibold tracking-[-0.005em] text-white/30">{isEn ? 'Did you mean' : 'Você quis dizer'}</p>
                                {nearby.typos.map(({node,context,ancestors})=>renderNode(node,0,context,ancestors))}
                            </>
                        )}
                        {isSearching && nearby.related.length>0 && (
                            <>
                                <p className="px-2.5 pb-1 pt-3 text-[11px] font-semibold tracking-[-0.005em] text-white/30">{isEn ? 'Related' : 'Relacionados'}</p>
                                {nearby.related.map(({node,context,ancestors})=>renderNode(node,0,context,ancestors))}
                            </>
                        )}
                    </div>
                    </>
                )}
            </div>

            <div className="flex items-center justify-between border-t border-white/[0.05] px-3.5 py-3">
                <span className="text-[12px] font-medium tracking-[-0.01em] text-white/30">
                    {selectionSummary ?? (isEn ? `${selectionCount} selected` : `${selectionCount} selecionado${selectionCount === 1 ? '' : 's'}`)}
                </span>
                {selected.length > 0 && (
                    <button
                        type="button"
                        onClick={() => onToggle([])}
                        onPointerEnter={() => setClearHover(true)}
                        onPointerLeave={() => setClearHover(false)}
                        onFocus={() => setClearHover(true)}
                        onBlur={() => setClearHover(false)}
                        data-testid="topic-tree-clear"
                        className="text-[12px] font-medium tracking-[-0.01em] text-rose-300/90 transition-colors hover:text-rose-200"
                    >
                        {isEn ? 'Clear' : 'Limpar'}
                    </button>
                )}
            </div>
            {selectionPeekEnabled && peek && (
                <TopicSelectionPeek
                    anchor={peek.rect}
                    title={isEn
                        ? (getSelectionState(peek.node)==='all' ? `All of ${peek.node.label}, including:` : `Selected in ${peek.node.label}:`)
                        : (getSelectionState(peek.node)==='all' ? `${peek.node.label} inteiro, incluindo:` : `Marcados em ${peek.node.label}:`)}
                    items={topicPeekItems(peek.node,selectedIds)}
                    onPointerEnter={()=>window.clearTimeout(peekTimer.current.close)}
                    onPointerLeave={closePeekSoon}
                />
            )}
        </div>
    );
}
