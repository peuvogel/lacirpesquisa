import { Popover } from 'radix-ui';
import type { ReactElement, ReactNode } from 'react';
import { cn } from '@/lib/utils';

export interface AnchoredFilterPopoverProps {
    open: boolean;
    onOpenChange: (open: boolean) => void;
    trigger: ReactElement;
    children: ReactNode;
    contentClassName?: string;
    ariaLabel?: string;
}

/**
 * Popover comum aos filtros. O Radix posiciona a superfície antes de exibi-la,
 * evitando o salto de alinhamento que ocorria com medições após o primeiro paint.
 *
 * A caixa nunca passa da janela: a altura para no espaço que o Radix mede do
 * lado em que ela abriu (`--radix-popover-content-available-height`) e o
 * conteúdo rola por dentro — os filhos diretos podem encolher (min-h-0). Numa
 * janela baixa (notebook), "Especialidade & Tópicos" saía cortada embaixo.
 *
 * Abre e fecha sem animação. O fade com deslize de 4px fazia a caixa nascer
 * acima do lugar e descer (a "altura mudando" + o piscar no clique), e trocar
 * de um dropdown para outro deixava duas caixas se cruzando no fade.
 */
export function AnchoredFilterPopover({
    open,
    onOpenChange,
    trigger,
    children,
    contentClassName,
    ariaLabel,
}: AnchoredFilterPopoverProps) {
    return (
        <Popover.Root open={open} onOpenChange={onOpenChange}>
            <Popover.Trigger asChild>{trigger}</Popover.Trigger>
            <Popover.Portal>
                <Popover.Content
                    role="dialog"
                    aria-label={ariaLabel}
                    data-anchored-popover="true"
                    side="bottom"
                    align="start"
                    sideOffset={8}
                    collisionPadding={12}
                    className={cn(
                        'z-[140] flex max-h-[var(--radix-popover-content-available-height)] flex-col outline-none [&>*]:min-h-0',
                        contentClassName,
                    )}
                >
                    {children}
                </Popover.Content>
            </Popover.Portal>
        </Popover.Root>
    );
}

export default AnchoredFilterPopover;
