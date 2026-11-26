/**
 * Primitivas visuais compartilhadas pelos painéis de filtro (banco de questões e
 * catálogo de simulados). Extraídas de `BancoFilterHeader.tsx`, que era o único
 * dono desta linguagem — replicá-la em outro filtro sem extrair criaria um fork
 * imediato das mesmas ~60 linhas de motion + strings de classe.
 *
 * Nada aqui muda de comportamento em relação ao original: os spans, springs e
 * classes são os mesmos byte a byte.
 */
import { useState, type CSSProperties, type ReactNode } from 'react';
import { X } from 'lucide-react';
import { cn } from '@/lib/utils';
import { AnchoredFilterPopover } from './AnchoredFilterPopover';
import './filterChip.css';

/** Stack SF Pro usada pelo painel e por todo popover que escapa dele. */
export const FILTER_PANEL_FONT =
    '-apple-system, BlinkMacSystemFont, "SF Pro Text", "SF Pro Display", system-ui, sans-serif';

// O parallax de ponteiro que os chips já tiveram foi removido de vez (o hook e
// o botão que o carregavam não tinham mais uso). Os controles não se movem sob
// o ponteiro, e o hover muda cor/opacidade — nada de `filter` (brightness): ligar
// e desligar um filtro no hover joga o elemento numa camada de GPU e de volta,
// e o texto piscava de peso nessa troca.
export const CHIP_ICON_HOVER =
    'transition-[opacity,color] duration-150 ease-[cubic-bezier(0.23,1,0.32,1)] group-hover:opacity-100';

export const CHIP_TEXT_HOVER =
    'transition-[color,opacity] duration-150 ease-[cubic-bezier(0.23,1,0.32,1)]';

/**
 * O "×" de remover de TODA etiqueta do filtro — as da barra de palavras-chave e
 * as da faixa de filtros ativos. Uma receita só: antes cada uma tinha o seu (um
 * com fundo suave no hover, o outro com contorno branco) e dava para ver a
 * diferença lado a lado. A cor em repouso fica com quem usa (55% do texto da
 * etiqueta); o hover acende para branco sobre um fundo bem leve.
 */
export const TAG_REMOVE_BUTTON =
    'flex h-5 w-5 items-center justify-center rounded-full transition-[background-color,color] duration-150 hover:bg-white/10 hover:text-white';

/** Forma base de todo chip de filtro (pílula ~40px). */
export const FILTER_CHIP_BASE =
    'flex items-center gap-2 rounded-full border px-3.5 py-2 text-[13px] font-medium tracking-[-0.015em] ' +
    'transition-[border-color,background-color,color,transform] duration-150 ease-[cubic-bezier(0.23,1,0.32,1)] active:scale-[0.98]';

/** Estado ocioso: só contorno, sem preenchimento — o chip "aparece" ao toque. */
export const FILTER_CHIP_IDLE =
    'border-white/[0.08] bg-transparent text-white/38 hover:border-white/20 hover:text-white/72';

/** Estado ativo neutro (sem accent de categoria). */
export const FILTER_CHIP_ACTIVE = 'border-white/25 bg-white/10 text-white';

/** Receita do gatilho de dropdown: h-11, três estados (aberto / com seleção / ocioso). */
export const FILTER_TRIGGER_BASE =
    'group flex h-11 w-full items-center justify-between rounded-2xl border px-4 text-[13px] font-medium tracking-[-0.015em] ' +
    'transition-[border-color,background-color,color] duration-150 ease-[cubic-bezier(0.23,1,0.32,1)]';

/**
 * Aberto muda SÓ a borda. O anel de 1px (box-shadow) e o fundo mais claro que
 * entravam aqui faziam o gatilho "crescer" e piscar no clique.
 */
export const FILTER_TRIGGER_OPEN = 'border-white/35 hover:border-white/35';

export const FILTER_TRIGGER_SELECTED = 'border-violet-400/30 bg-violet-500/[0.12] text-violet-100';

/* Hover NÃO pinta o fundo: quem responde é a borda (arco especular, como nos
   chips) e o texto. O cinza que entrava aqui pesava a linha inteira. */
export const FILTER_TRIGGER_IDLE =
    'border-white/[0.08] bg-black/40 text-white/42 hover:text-white/75';

/**
 * Linha de chips com calha de rótulo fixa (4.75rem — cabe "Dificuldade" numa
 * linha só), para que as colunas de chips
 * de linhas diferentes se alinhem. `align="start"` mantém o rótulo no topo em
 * linhas que quebram muito (ex.: a faixa de bancas).
 */
export function FilterChipRow({
    label,
    children,
    labelPt = 'pt-2.5',
    className,
    menu = false,
    menuContent,
    ...rest
}: {
    label: string;
    children: ReactNode;
    /** Padding-top do rótulo no mobile — algumas linhas pedem pt-2 em vez de pt-2.5. */
    labelPt?: string;
    className?: string;
    /** O rótulo vira botão e abre a caixinha da linha (mesma caixa dos dropdowns). */
    menu?: boolean;
    /** Conteúdo da caixinha. Vazio por enquanto — o espaço já fica reservado. */
    menuContent?: ReactNode;
} & Omit<React.HTMLAttributes<HTMLDivElement>, 'children' | 'className'>) {
    const labelClass = cn(
        'w-[4.75rem] shrink-0 text-left text-[11px] font-medium tracking-[-0.01em] text-white/30 transition-colors duration-200 hover:text-white/50 sm:pt-0',
        labelPt,
    );
    return (
        <div className={cn('flex items-start gap-2 sm:items-center', className)} {...rest}>
            {menu ? (
                <FilterRowMenu label={label} labelClass={labelClass}>
                    {menuContent}
                </FilterRowMenu>
            ) : (
                <span className={labelClass}>{label}</span>
            )}
            {children}
        </div>
    );
}

/**
 * Rótulo de linha que abre uma caixinha. Mesma caixa dos dropdowns do painel
 * (portal z-[140], borda fina, fundo translúcido), só que estreita: é o lugar
 * das opções finas de cada linha — por enquanto vazia, de propósito.
 */
function FilterRowMenu({
    label,
    labelClass,
    children,
}: {
    label: string;
    labelClass: string;
    children?: ReactNode;
}) {
    const [open, setOpen] = useState(false);
    return (
        <AnchoredFilterPopover
            open={open}
            onOpenChange={setOpen}
            ariaLabel={`Opções de ${label}`}
            contentClassName="w-[min(240px,calc(100vw-1.5rem))]"
            trigger={
                <button
                    type="button"
                    aria-haspopup="dialog"
                    aria-expanded={open}
                    data-testid={`filter-row-menu-${label.toLowerCase()}`}
                    className={cn(
                        labelClass,
                        'rounded-md outline-none focus-visible:ring-1 focus-visible:ring-white/30',
                        open && 'text-white/60',
                    )}
                >
                    {label}
                </button>
            }
        >
            <div
                style={{ fontFamily: FILTER_PANEL_FONT }}
                className="overflow-hidden rounded-2xl border border-white/[0.08] bg-[#0a0a0c]/95 shadow-[0_24px_60px_-28px_rgba(0,0,0,0.95)] backdrop-blur-xl"
            >
                <div className="border-b border-white/[0.06] px-3.5 py-2">
                    <span className="text-[10.5px] font-semibold uppercase tracking-[0.08em] text-white/30">
                        {label}
                    </span>
                </div>
                <div data-testid="filter-row-menu-body" className="min-h-[72px] px-3.5 py-3">
                    {children}
                </div>
            </div>
        </AnchoredFilterPopover>
    );
}

// Phase 54-01 (D-07): exportada para o step Revisar do wizard de presets
// renderizar chips de resumo somente-leitura (sem X) fora deste arquivo.
// `onRemove` opcional — quando ausente, o botão de remover não é renderizado.
export function ActiveChip({
    label,
    onRemove,
    color,
    className,
    icon,
}: {
    label: string;
    onRemove?: () => void;
    color?: string;
    className?: string;
    /** Ícone decorativo antes do texto (ex.: bandeira do estado). */
    icon?: ReactNode;
}) {
    return (
        // Só contorno e texto: sem pontinho, sem preenchimento. A cor do filtro
        // fica no próprio contorno, fraquinha, e o hover a acende (`.mn-active-tag`
        // em filterChip.css). A opacidade vem de `--tag-alpha`, que a linha de
        // filtros ativos anima no main thread (entrada/saída); animar `opacity`
        // direto iria para o compositor e criaria camada temporária da GPU — o
        // texto em volta "pulava".
        <span
            className={cn(
                'mn-active-tag mn-removable-tag inline-flex h-7 shrink-0 items-center gap-1 whitespace-nowrap rounded-full border pl-2.5 text-[12px] font-medium leading-none tracking-[-0.01em] text-white/65',
                onRemove ? 'pr-1.5' : 'pr-2.5',
                className,
            )}
            style={{
                opacity: 'var(--tag-alpha, 1)',
                '--tag-accent': color ?? 'rgba(255, 255, 255, 0.55)',
            } as CSSProperties}
        >
            {icon}
            {/* Num espaço estreito (ex.: a coluna das doenças de um grupo) o nome corta com "…" em vez de vazar. */}
            <span className="min-w-0 truncate" title={label}>{label}</span>
            {onRemove && (
                // O mesmo "×" das etiquetas da barra de palavras-chave.
                <button
                    type="button"
                    onClick={onRemove}
                    aria-label={`Remover ${label}`}
                    className={cn(TAG_REMOVE_BUTTON, 'text-white/55')}
                >
                    <X aria-hidden="true" className="h-3 w-3" />
                </button>
            )}
        </span>
    );
}
