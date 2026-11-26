import { forwardRef, useEffect, useRef, useState, type ButtonHTMLAttributes, type PointerEvent } from 'react';
import { ChevronDown, X, type LucideIcon } from 'lucide-react';
import { cn } from '@/lib/utils';
import { FilterCheck } from './FilterCheck';
import { TopicSelectionPeek } from './TopicSelectionPeek';
import {
    CHIP_ICON_HOVER,
    FILTER_TRIGGER_BASE,
    FILTER_TRIGGER_IDLE,
    FILTER_TRIGGER_OPEN,
} from './filterChrome';
import { useSpecularPointer } from './useSpecularPointer';
import './filterChip.css';
import './filter-surface.css';
import '../styles/glare-text.css';

export interface FilterTriggerProps extends Omit<ButtonHTMLAttributes<HTMLButtonElement>, 'children'> {
    label: string;
    placeholder: string;
    selectedLabels: string[];
    open: boolean;
    icon?: LucideIcon;
    compact?: boolean;
    hasClearAction?: boolean;
    showMoreTooltip?: boolean;
    /**
     * Tópico que ACABOU de ser marcado (pela busca): o gatilho mostra a
     * caixinha com o nome dele, marca, sai por baixo e entrega a pílula. O `id`
     * muda a cada marcação — é ele que dispara a sequência (e não o valor
     * sumir, que cancelava a animação no meio).
     */
    justMarked?: { label: string; id: number } | null;
    /** Nome que continua visível antes da pílula quando há seleção (gatilhos pequenos lado a lado, ex.: "Leitos"). */
    fixedLabel?: string;
}
export const FilterTrigger = forwardRef<HTMLButtonElement, FilterTriggerProps>(function FilterTrigger(
    {
        label,
        placeholder,
        selectedLabels,
        open,
        icon: Icon,
        compact = false,
        hasClearAction = false,
        showMoreTooltip = true,
        justMarked = null,
        fixedLabel,
        className,
        ...buttonProps
    },
    ref,
) {
    const hasSelection = selectedLabels.length > 0;
    const accessibleValue = hasSelection ? selectedLabels.join(', ') : placeholder;
    const followPointer = useSpecularPointer<HTMLButtonElement>();

    // Fases da marcação: entra (caixa vazia) → marca → recolhe → pílula.
    // 'enter' existe por um quadro só: montar já em 'in' não daria de onde
    // interpolar e a caixinha apareceria pronta, sem descer.
    const [markPhase, setMarkPhase] = useState<'idle' | 'enter' | 'in' | 'checked' | 'out'>('idle');
    const [markLabel, setMarkLabel] = useState<string | null>(null);
    const markRef = useRef<HTMLSpanElement>(null);
    // "+3": o que não coube aparece numa dica rolável que aceita o cursor (a mesma das etiquetas "+N").
    const moreRef = useRef<HTMLSpanElement>(null);
    const [moreAnchor, setMoreAnchor] = useState<DOMRect | null>(null);
    const moreClose = useRef<number | undefined>(undefined);
    const openMore = () => {
        window.clearTimeout(moreClose.current);
        if (moreRef.current) setMoreAnchor(moreRef.current.getBoundingClientRect());
    };
    const closeMoreSoon = () => {
        window.clearTimeout(moreClose.current);
        moreClose.current = window.setTimeout(() => setMoreAnchor(null), 160);
    };
    useEffect(() => () => window.clearTimeout(moreClose.current), []);

    // A sequência corre até o fim por conta própria: é disparada por um `id`
    // novo e NÃO é cancelada quando o aviso do pai expira. Cancelar ali deixava
    // a caixinha parada no meio do caminho — e o nome do tópico continuava na
    // caixa depois de "Limpar tudo".
    const markTimers = useRef<number[]>([]);
    const lastMarkId = useRef<number | null>(null);

    useEffect(() => {
        const id = justMarked?.id;
        if (!id || id === lastMarkId.current) return;
        lastMarkId.current = id;
        markTimers.current.forEach(window.clearTimeout);
        setMarkLabel(justMarked!.label);
        setMarkPhase('enter');
        // Respiro entre as fases: a caixa desliza para dentro, a marca é
        // desenhada com calma e só então a troca vertical acontece.
        markTimers.current = [
            window.setTimeout(() => setMarkPhase('checked'), 380),
            window.setTimeout(() => setMarkPhase('out'), 2040),
            window.setTimeout(() => {
                setMarkPhase('idle');
                setMarkLabel(null);
            }, 2420),
        ];
    }, [justMarked]);

    useEffect(() => () => markTimers.current.forEach(window.clearTimeout), []);

    // Sai de 'enter' para 'in' só depois de o navegador ter PINTADO o estado
    // inicial — daí os dois quadros. Forçar reflow (offsetHeight) no mesmo
    // commit não bastou: o Chrome calcula o estilo uma vez por quadro, via
    // layout effect ele só via o estado final e a caixinha nascia pronta, sem
    // descer (medido quadro a quadro: y=0 desde os 33ms).
    useEffect(() => {
        if (markPhase !== 'enter') return;
        let second = 0;
        const first = requestAnimationFrame(() => {
            second = requestAnimationFrame(() => setMarkPhase('in'));
        });
        return () => {
            cancelAnimationFrame(first);
            cancelAnimationFrame(second);
        };
    }, [markPhase]);

    // Sem seleção não há pílula para entregar: se o recorte for limpo no meio
    // da animação, a caixinha sai de cena na hora e o gatilho volta ao normal.
    const marking = markPhase !== 'idle' && markLabel !== null && hasSelection;

    const selectedPill = (
        <span className="flex min-w-0 items-center gap-1">
            {fixedLabel && <span className="mr-1 shrink-0 text-white/60">{fixedLabel}</span>}
            {/* A pílula responde ao ponteiro: contorno e texto acendem. */}
            <span
                data-text={selectedLabels[0]}
                className="mn-glare-text mn-trigger-pill truncate rounded-full border border-white/[0.07] bg-black/55 px-2 py-0.5 text-[11px] font-medium tracking-[-0.01em] text-white/85 shadow-[inset_0_1px_0_rgba(255,255,255,0.045)]"
            >
                {selectedLabels[0]}
            </span>
            {selectedLabels.length > 1 && (
                <span
                    ref={moreRef}
                    data-testid="filter-trigger-more"
                    onPointerEnter={showMoreTooltip ? openMore : undefined}
                    onPointerLeave={showMoreTooltip ? closeMoreSoon : undefined}
                    className="mn-trigger-pill shrink-0 rounded-full border border-white/[0.07] bg-black/55 px-2 py-0.5 text-[11px] font-medium tabular-nums tracking-[-0.01em] text-white/60 shadow-[inset_0_1px_0_rgba(255,255,255,0.045)]"
                >
                    +{selectedLabels.length - 1}
                </span>
            )}
        </span>
    );

    return (
        <button
            ref={ref}
            type="button"
            aria-label={`${label}: ${accessibleValue}`}
            data-selected={hasSelection ? 'true' : 'false'}
            onPointerMove={(event: PointerEvent<HTMLButtonElement>) => {
                buttonProps.onPointerMove?.(event);
                followPointer(event);
            }}
            className={cn(
                FILTER_TRIGGER_BASE,
                'mn-topic-trigger',
                // Varredura de luz no rótulo (filter-surface.css) + o mesmo arco
                // de borda dos chips seguindo o ponteiro (filterChip.css).
                'mn-glare-host mn-spec-arc',
                compact ? 'px-3.5' : 'px-4',
                // Com algo escolhido, a borda fica roxa (a mesma linguagem do
                // chip selecionado) — dá para ver de longe onde há filtro.
                hasSelection
                    ? 'mn-specular-select text-white/90'
                    : FILTER_TRIGGER_IDLE,
                // Abrir só troca a borda; fundo, texto e tamanho continuam os mesmos.
                open && FILTER_TRIGGER_OPEN,
                className,
            )}
            {...buttonProps}
        >
            {/* Com o "×" de limpar, quem abre espaço é o texto (mr-9), não a seta:
                antes o pr-16 empurrava a seta 50px para a esquerda assim que a
                primeira opção era marcada. A seta fica sempre no mesmo lugar. */}
            {/* flex-1: a área do rótulo precisa de largura PRÓPRIA. Sem ela, as duas
                camadas da troca (absolutas) não tinham em que crescer, o span
                encolhia para o tamanho do ícone e a animação inteira ficava
                invisível — só a pílula reaparecia no fim. */}
            <span className={cn('flex min-w-0 flex-1 items-center gap-2.5 overflow-hidden', hasClearAction ? 'mr-9' : 'mr-2')}>
                {Icon && (
                    <Icon
                        className={cn(
                            'hidden h-4 w-4 shrink-0 sm:block',
                            CHIP_ICON_HOVER,
                            hasSelection ? 'text-white/65' : 'text-white/28 group-hover:text-white/55',
                        )}
                    />
                )}
                {marking ? (
                    // Troca vertical: a caixinha do tópico desce e sai pela borda
                    // de baixo no MESMO instante em que a pílula desce da borda de
                    // cima para o centro.
                    <span
                        ref={markRef}
                        data-testid="filter-trigger-mark"
                        data-phase={markPhase}
                        className="mn-trigger-swap"
                    >
                        <span className="mn-trigger-swap__mark">
                            <FilterCheck checked={markPhase === 'checked' || markPhase === 'out'} />
                            <span className="truncate text-[12px] font-medium tracking-[-0.01em] text-white/85">
                                {markLabel}
                            </span>
                        </span>
                        <span className="mn-trigger-swap__pill">{selectedPill}</span>
                    </span>
                ) : hasSelection ? (
                    selectedPill
                ) : (
                    <span data-text={placeholder} className="mn-glare-text truncate">{placeholder}</span>
                )}
            </span>
            {/* Vira sem transição: animar o rotate criava uma camada da GPU e o
                Chrome promovia junto os gatilhos vizinhos — ao abrir/fechar, eles
                piscavam e a borda de baixo saía recortada. */}
            <ChevronDown
                aria-hidden="true"
                className={cn('h-4 w-4 shrink-0', open && 'rotate-180')}
            />
            {showMoreTooltip && moreAnchor && selectedLabels.length > 1 && (
                <TopicSelectionPeek
                    anchor={moreAnchor}
                    placement="below"
                    testId="filter-trigger-more-tooltip"
                    title="Também escolhidos"
                    items={selectedLabels.slice(1).map((item, i) => ({ id: `${i}:${item}`, label: item }))}
                    limit={Infinity}
                    visibleRows={8}
                    onPointerEnter={() => window.clearTimeout(moreClose.current)}
                    onPointerLeave={closeMoreSoon}
                />
            )}
        </button>
    );
});

export function FilterClearButton({
    label,
    onClear,
    clearLabelPrefix = 'Limpar',
}: {
    label: string;
    onClear: () => void;
    clearLabelPrefix?: string;
}) {
    return (
        <button
            type="button"
            aria-label={`${clearLabelPrefix} ${label}`}
            onClick={onClear}
            // À esquerda da seta (que fica a 14–16px da borda), no espaço que o
            // gatilho reserva ao texto com `hasClearAction`.
            className="absolute right-9 top-1/2 z-10 flex h-6 w-6 -translate-y-1/2 items-center justify-center rounded-full text-white/35 transition-[background-color,color] duration-150 hover:bg-white/10 hover:text-white"
        >
            <X aria-hidden="true" className="h-3 w-3" />
        </button>
    );
}
