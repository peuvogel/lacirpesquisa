import * as React from 'react';
import { Check, Copy } from 'lucide-react';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';

const ICON_SPRING = {
  type: 'spring' as const,
  duration: 0.3,
  bounce: 0,
};

function iconMotion(reduceMotion: boolean) {
  if (reduceMotion) {
    return {
      initial: { opacity: 1, scale: 1, filter: 'blur(0px)' },
      animate: { opacity: 1, scale: 1, filter: 'blur(0px)' },
      exit: { opacity: 1, scale: 1, filter: 'blur(0px)' },
      transition: { duration: 0 },
    };
  }
  return {
    initial: { opacity: 0, scale: 0.25, filter: 'blur(4px)' },
    animate: { opacity: 1, scale: 1, filter: 'blur(0px)' },
    exit: { opacity: 0, scale: 0.25, filter: 'blur(4px)' },
    transition: ICON_SPRING,
  };
}

function legacyCopyToClipboard(value: string): boolean {
  const previousActive =
    document.activeElement instanceof HTMLElement ? document.activeElement : null;
  const textArea = document.createElement('textarea');
  textArea.value = value;
  textArea.setAttribute('readonly', '');
  textArea.style.position = 'fixed';
  textArea.style.opacity = '0';
  textArea.style.pointerEvents = 'none';

  document.body.appendChild(textArea);
  textArea.focus();
  textArea.select();
  textArea.setSelectionRange(0, value.length);

  let hasCopied = false;
  try {
    hasCopied = document.execCommand('copy');
  } catch {
    hasCopied = false;
  }

  document.body.removeChild(textArea);
  if (previousActive && previousActive.isConnected) {
    previousActive.focus();
  }
  return hasCopied;
}

export async function copyToClipboardWithMeta(value: string): Promise<boolean> {
  if (typeof window === 'undefined' || !value) {
    return false;
  }

  if (navigator.clipboard?.writeText) {
    try {
      await navigator.clipboard.writeText(value);
      return true;
    } catch {
      return legacyCopyToClipboard(value);
    }
  }

  return legacyCopyToClipboard(value);
}

export interface CopyButtonProps extends Omit<React.ComponentProps<typeof Button>, 'value'> {
  value: string;
  src?: string;
  /** `overlay` = canto superior esquerdo; `inline` = fluxo lateral da caixa. */
  layout?: 'inline' | 'overlay';
  tooltip?: string;
  copyLabel?: string;
  copiedLabel?: string;
}

/**
 * Animated clipboard copy button (Cult UI style) with `navigator.clipboard`
 * and legacy `textarea` `execCommand('copy')` fallback.
 */
export function CopyButton({
  value,
  className,
  variant = 'ghost',
  layout = 'inline',
  size = 'icon',
  copyLabel = 'Copiar para a área de transferência',
  copiedLabel = 'Copiado para a área de transferência',
  onClick,
  ...props
}: CopyButtonProps) {
  const [hasCopied, setHasCopied] = React.useState(false);
  const reduceMotion = useReducedMotion();

  React.useEffect(() => {
    if (!hasCopied) return;
    const timer = window.setTimeout(() => setHasCopied(false), 2000);
    return () => window.clearTimeout(timer);
  }, [hasCopied]);

  const motionProps = iconMotion(!!reduceMotion);

  return (
    <Button
      type="button"
      aria-label={hasCopied ? copiedLabel : copyLabel}
      className={cn(
        "before:-inset-2 touch-manipulation before:absolute before:z-[-1] before:content-['']",
        'motion-safe:active:scale-[0.96]',
        layout === 'overlay' &&
          'absolute top-3 left-2 z-10 size-7 shrink-0 overflow-hidden bg-background/80 focus-visible:opacity-100 [@media(hover:hover)]:hover:opacity-100',
        layout === 'inline' && 'relative shrink-0 overflow-hidden rounded-xl',
        hasCopied && 'text-emerald-400',
        className,
      )}
      data-copied={hasCopied}
      data-slot="copy-button"
      onClick={async (event) => {
        onClick?.(event);
        const ok = await copyToClipboardWithMeta(value);
        if (ok) {
          setHasCopied(true);
        }
      }}
      size={size}
      variant={variant}
      {...props}
    >
      <span aria-atomic="true" aria-live="polite" className="sr-only">
        {hasCopied ? 'Copiado' : ''}
      </span>
      <span
        aria-hidden="true"
        className="relative inline-flex size-4 items-center justify-center"
      >
        <AnimatePresence initial={false} mode="sync">
          {hasCopied ? (
            <motion.span
              className="absolute inset-0 flex items-center justify-center"
              key="check"
              {...motionProps}
            >
              <Check className="size-4 text-emerald-400" strokeWidth={2} />
            </motion.span>
          ) : (
            <motion.span
              className="absolute inset-0 flex items-center justify-center"
              key="copy"
              {...motionProps}
            >
              <Copy className="size-4" strokeWidth={2} />
            </motion.span>
          )}
        </AnimatePresence>
      </span>
    </Button>
  );
}

export interface CopyableRowProps {
  value: string;
  children: React.ReactNode;
  copyLabel?: string;
  copiedLabel?: string;
  copySide?: 'left' | 'right';
  className?: string;
}

/**
 * Cult UI gradient box framing readable statistical summaries alongside a
 * dedicated copy rail.
 */
export function CopyableRow({
  value,
  children,
  copyLabel,
  copiedLabel,
  copySide = 'left',
  className,
}: CopyableRowProps) {
  // Painel no estilo do coletor de variáveis (borda clara, fundo quase transparente) e o copiar como um ícone
  // discreto no canto, sem a coluna lateral. `copySide` fica por compatibilidade: o ícone vai sempre no canto direito.
  void copySide;
  return (
    <div
      className={cn(
        'group relative w-full rounded-[20px] border border-white/[0.06] bg-white/[0.02] text-left',
        'transition-[border-color,background-color] duration-200 ease-out [@media(hover:hover)]:hover:border-white/[0.1]',
        className,
      )}
    >
      <div className="min-w-0 px-5 py-4 pr-12 leading-snug">{children}</div>
      <div className="absolute right-2 top-2">
        <CopyButton
          className="text-white/35 hover:bg-transparent [@media(hover:hover)]:hover:text-white"
          copyLabel={copyLabel}
          copiedLabel={copiedLabel}
          layout="inline"
          size="icon-sm"
          value={value}
          variant="ghost"
        />
      </div>
    </div>
  );
}

