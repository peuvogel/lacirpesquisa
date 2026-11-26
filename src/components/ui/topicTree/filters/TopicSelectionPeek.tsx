import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { X } from 'lucide-react';
import { cn } from '@/lib/utils';
import { handleRowHoverMarquee } from './hoverMarquee';
import { TAG_REMOVE_BUTTON } from './filterChrome';
import '../styles/scrollbar.css';

export const PEEK_DELAY = 1000;
const PEEK_MAX = 20;
const ROW = 26;

/** Uma linha da dica: o nome e, quando dá para tirar dali mesmo, o "×" das etiquetas. */
export interface PeekItem {
    id: string;
    label: string;
    onRemove?: () => void;
}

/**
 * Dica que dá para alcançar com o mouse: mesma pele da tooltip padrão
 * (WarmTooltip: #141418, cantos 10, tinta branca), mas aceita o cursor e rola.
 * Na árvore mostra 5 de cada vez, até 20; no "+N" das etiquetas, todas.
 */
export function TopicSelectionPeek({
    anchor,
    title,
    items,
    onPointerEnter,
    onPointerLeave,
    limit = PEEK_MAX,
    visibleRows = 5,
    placement = 'side',
    id,
    testId = 'topic-selection-peek',
}: {
    anchor: DOMRect;
    title: string;
    items: readonly PeekItem[];
    onPointerEnter: () => void;
    onPointerLeave: () => void;
    /** Quantas linhas listar (o resto vira "+N outros"). */
    limit?: number;
    /** Linhas visíveis antes de rolar. */
    visibleRows?: number;
    /** Ao lado da âncora (linha da árvore) ou embaixo dela (etiqueta "+N"). */
    placement?: 'side' | 'below';
    id?: string;
    testId?: string;
}) {
    const ref = useRef<HTMLDivElement>(null);
    const [pos, setPos] = useState<{ left: number; top: number } | null>(null);
    const [shown, setShown] = useState(false);

    // Ao lado: à direita da linha; sem espaço, à esquerda. Embaixo: alinhada à âncora; sem espaço, em cima. Nunca sai da tela.
    useLayoutEffect(() => {
        const card = ref.current;
        if (!card) return;
        const w = card.offsetWidth;
        const h = card.offsetHeight;
        const gap = placement === 'side' ? 10 : 6;
        let left: number;
        let top: number;
        if (placement === 'side') {
            left = anchor.right + gap;
            if (left + w > window.innerWidth - 8) left = Math.max(8, anchor.left - gap - w);
            top = anchor.top + anchor.height / 2 - 18;
        } else {
            left = Math.min(anchor.left, window.innerWidth - w - 8);
            top = anchor.bottom + gap;
            if (top + h > window.innerHeight - 8 && anchor.top - gap - h >= 8) top = anchor.top - gap - h;
        }
        setPos({ left: Math.max(8, left), top: Math.min(Math.max(8, top), window.innerHeight - h - 8) });
    }, [anchor, placement]);

    useEffect(() => {
        const frame = requestAnimationFrame(() => setShown(true));
        return () => cancelAnimationFrame(frame);
    }, []);

    const visible = items.slice(0, limit);
    const rest = items.length - visible.length;

    return createPortal(
        <div
            ref={ref}
            id={id}
            role="tooltip"
            data-testid={testId}
            onPointerEnter={onPointerEnter}
            onPointerLeave={onPointerLeave}
            // A dica sai num portal, mas os eventos sobem pela árvore do React: um clique nela não deve abrir o gatilho.
            onClick={event => event.stopPropagation()}
            className="fixed z-[160] w-max min-w-[140px] max-w-[min(280px,calc(100vw-32px))] rounded-[10px] bg-[#141418] px-2.5 py-2 text-[11.5px] leading-snug text-white/90 shadow-[0_12px_32px_-12px_rgba(0,0,0,0.9)] ring-1 ring-white/[0.06] transition-[opacity,transform] duration-150 ease-out"
            style={{
                left: pos?.left ?? -9999,
                top: pos?.top ?? -9999,
                opacity: shown && pos ? 1 : 0,
                transform: shown && pos ? 'scale(1)' : 'scale(0.96)',
                transformOrigin: placement === 'side' ? 'left center' : 'left top',
            }}
        >
            <p className="mb-1 text-white/45">{title}</p>
            <ul className="custom-scrollbar overflow-y-auto overscroll-contain pr-1" style={{ maxHeight: ROW * visibleRows }}>
                {visible.map(item => (
                    <li
                        key={item.id}
                        onPointerEnter={handleRowHoverMarquee}
                        className={cn('mn-marquee-host flex items-center gap-1', item.onRemove && 'group/peek')}
                        style={{ height: ROW, lineHeight: `${ROW}px` }}
                    >
                        <span className="mn-hover-marquee min-w-0 flex-1 truncate">{item.label}</span>
                        {item.onRemove && (
                            <button
                                type="button"
                                onClick={item.onRemove}
                                aria-label={`Remover ${item.label}`}
                                className={cn(TAG_REMOVE_BUTTON, 'shrink-0 text-white/40')}
                            >
                                <X aria-hidden="true" className="h-3 w-3" />
                            </button>
                        )}
                    </li>
                ))}
            </ul>
            {rest > 0 && <p className="mt-1 text-white/40">+{rest.toLocaleString('pt-BR')} outros</p>}
        </div>,
        document.body,
    );
}
