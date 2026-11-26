import { useEffect, useId, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { cn } from '@/lib/utils';
import { ActiveChip } from './filterChrome';
import { TopicSelectionPeek } from './TopicSelectionPeek';
import './filterChip.css';

/** Uma etiqueta da lista. */
export interface ChipItem {
    id: string;
    label: string;
    onRemove?: () => void;
    icon?: ReactNode;
    color?: string;
    className?: string;
}

/** Quantas etiquetas aparecem antes do "+N". */
export const CHIP_LIMIT = 6;
const OPEN_DELAY = 120;
const CLOSE_DELAY = 160;

/**
 * Etiquetas escolhidas com limite: até `max` aparecem e o resto vira uma etiqueta "+N" (mesma pele, sem o "×"). Repousar
 * o cursor no "+N" (ou focá-lo) abre a dica rolável com o restante, que aceita o cursor e deixa tirar um item ali mesmo.
 */
export function ChipOverflowList({
    items,
    max = CHIP_LIMIT,
    title = 'Também escolhidos',
    leading,
    trailing,
    className,
    'aria-label': ariaLabel,
    renderChip,
    priorizar = null,
}: {
    items: readonly ChipItem[];
    max?: number;
    /** Título da dica do "+N". */
    title?: string;
    /** Algo antes das etiquetas (ex.: o rótulo do tema). */
    leading?: ReactNode;
    /** Algo depois das etiquetas (ex.: um botão de limpar). */
    trailing?: ReactNode;
    className?: string;
    'aria-label'?: string;
    /** Etiqueta própria (ex.: com animação de layout); o padrão é `ActiveChip`. */
    renderChip?: (item: ChipItem) => ReactNode;
    /** Item que vem primeiro (ex.: o que acabou de chegar), para nunca ficar escondido no "+N". */
    priorizar?: string | null;
}) {
    const ordem = priorizar && items.some(item => item.id === priorizar)
        ? [items.find(item => item.id === priorizar)!, ...items.filter(item => item.id !== priorizar)] : items;
    const visible = ordem.length > max ? ordem.slice(0, max) : ordem;
    const rest = ordem.slice(visible.length);
    return (
        <div className={cn('flex flex-wrap items-center gap-1.5', className)} aria-label={ariaLabel}>
            {leading}
            {visible.map(item => renderChip ? renderChip(item) : (
                <ActiveChip key={item.id} label={item.label} onRemove={item.onRemove} icon={item.icon} color={item.color} className={item.className} />
            ))}
            {rest.length > 0 && <MoreChip items={rest} title={title} />}
            {trailing}
        </div>
    );
}

function MoreChip({ items, title }: { items: readonly ChipItem[]; title: string }) {
    const ref = useRef<HTMLButtonElement>(null);
    const tipId = useId();
    const [anchor, setAnchor] = useState<DOMRect | null>(null);
    const timers = useRef<{ open?: number; close?: number }>({});
    const clear = () => {
        window.clearTimeout(timers.current.open);
        window.clearTimeout(timers.current.close);
    };
    const open = (delay: number) => {
        clear();
        timers.current.open = window.setTimeout(() => {
            if (ref.current) setAnchor(ref.current.getBoundingClientRect());
        }, delay);
    };
    const closeSoon = () => {
        clear();
        timers.current.close = window.setTimeout(() => setAnchor(null), CLOSE_DELAY);
    };
    useEffect(() => () => clear(), []);
    // Rolar a página tiraria a dica da âncora: fecha.
    useEffect(() => {
        if (!anchor) return;
        const onScroll = (event: Event) => {
            if ((event.target as HTMLElement | null)?.closest?.(`[id="${tipId}"]`)) return;
            setAnchor(null);
        };
        window.addEventListener('scroll', onScroll, true);
        return () => window.removeEventListener('scroll', onScroll, true);
    }, [anchor, tipId]);

    return (
        <>
            <button
                ref={ref}
                type="button"
                data-testid="chip-overflow-more"
                aria-describedby={anchor ? tipId : undefined}
                aria-label={`Mais ${items.length.toLocaleString('pt-BR')}: ${items.slice(0, 3).map(item => item.label).join(', ')}${items.length > 3 ? '…' : ''}`}
                onPointerEnter={() => open(OPEN_DELAY)}
                onPointerLeave={closeSoon}
                onFocus={() => open(0)}
                // Foco indo para o "×" de dentro da dica não a fecha.
                onBlur={event => { if (!document.getElementById(tipId)?.contains(event.relatedTarget as Node | null)) closeSoon(); }}
                onKeyDown={event => { if (event.key === 'Escape') { clear(); setAnchor(null); } }}
                className="mn-active-tag inline-flex h-7 shrink-0 items-center whitespace-nowrap rounded-full border px-2.5 text-[12px] font-medium tabular-nums leading-none tracking-[-0.01em] text-white/65 outline-none focus-visible:ring-1 focus-visible:ring-white/40"
                style={{ '--tag-accent': 'rgba(255, 255, 255, 0.55)' } as CSSProperties}
            >
                +{items.length.toLocaleString('pt-BR')}
            </button>
            {anchor && (
                <TopicSelectionPeek
                    id={tipId}
                    testId="chip-overflow-peek"
                    anchor={anchor}
                    placement="below"
                    title={title}
                    items={items}
                    limit={Infinity}
                    visibleRows={8}
                    onPointerEnter={clear}
                    onPointerLeave={closeSoon}
                />
            )}
        </>
    );
}
