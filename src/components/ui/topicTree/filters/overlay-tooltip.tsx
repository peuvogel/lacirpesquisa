import React from 'react';
import { createPortal } from 'react-dom';

export const OVERLAY_TOOLTIP_CLASS =
    'fixed z-[10050] -translate-x-1/2 rounded-md border border-white/10 bg-[#141417]/95 px-2 py-1 text-[10px] font-sf font-medium leading-snug text-white/80 shadow-[0_12px_32px_rgba(0,0,0,0.55)] backdrop-blur-sm';

type OverlayTooltipProps = {
    open: boolean;
    anchorEl: HTMLElement | null;
    children: React.ReactNode;
    testId?: string;
    wrap?: boolean;
    maxWidth?: number;
    interactive?: boolean;
    className?: string;
    estimatedHeight?: number;
};

export function OverlayTooltip({
    open,
    anchorEl,
    children,
    testId = 'overlay-tooltip',
    wrap = false,
    maxWidth = 240,
    interactive = false,
    className = '',
    estimatedHeight,
}: OverlayTooltipProps) {
    const [pos, setPos] = React.useState<{ top: number; left: number } | null>(null);

    const place = React.useCallback(() => {
        if (!anchorEl) return;
        const rect = anchorEl.getBoundingClientRect();
        const width = Math.min(maxWidth, window.innerWidth - 24);
        const left = Math.min(
            Math.max(12 + width / 2, rect.left + rect.width / 2),
            window.innerWidth - 12 - width / 2,
        );
        const height = estimatedHeight ?? (wrap ? 132 : 28);
        const below = rect.bottom + 8;
        const top = below + height > window.innerHeight - 8
            ? Math.max(8, rect.top - 8 - height)
            : below;
        setPos({ top, left });
    }, [anchorEl, estimatedHeight, maxWidth, wrap]);

    React.useLayoutEffect(() => {
        if (!open) {
            setPos(null);
            return;
        }
        place();
    }, [open, place]);

    React.useEffect(() => {
        if (!open) return;
        const onMove = () => place();
        window.addEventListener('scroll', onMove, true);
        window.addEventListener('resize', onMove);
        return () => {
            window.removeEventListener('scroll', onMove, true);
            window.removeEventListener('resize', onMove);
        };
    }, [open, place]);

    if (!open || !pos || typeof document === 'undefined') return null;

    return createPortal(
        <span
            data-testid={testId}
            role="tooltip"
            className={`${OVERLAY_TOOLTIP_CLASS} ${interactive ? 'pointer-events-auto' : 'pointer-events-none'} ${
                wrap ? 'whitespace-normal' : 'whitespace-nowrap'
            } ${className}`.trim()}
            style={{
                top: pos.top,
                left: pos.left,
                maxWidth: `min(${maxWidth}px, calc(100vw - 24px))`,
            }}
        >
            {children}
        </span>,
        document.body,
    );
}
