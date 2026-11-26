import type { ReactNode } from 'react';
import { SpecularButton } from '@/components/ui/specularButton/SpecularButton';
import { cn } from '@/lib/utils';

export interface AnalyzeDataActionProps {
  onClick: () => void;
  disabled?: boolean;
  busy?: boolean;
  label?: string;
  busyLabel?: string;
  blockedHint?: string | null;
  secondaryActions?: ReactNode;
  className?: string;
}

/**
 * Primary LACIR analysis CTA shared across basic tests and advanced models.
 * Wraps the signature teal SpecularButton with centered vertical hierarchy,
 * running state feedback, immediate disabled hint, and secondary actions.
 */
export function AnalyzeDataAction({
  onClick,
  disabled = false,
  busy = false,
  label = 'Analisar dados',
  busyLabel = 'Analisando dados…',
  blockedHint,
  secondaryActions,
  className,
}: AnalyzeDataActionProps) {
  const isDisabled = disabled || busy;

  return (
    <div className={cn('flex flex-col items-center gap-2.5 pt-2', className)}>
      <SpecularButton
        type="button"
        size="lg"
        tone="accent"
        disabled={isDisabled}
        onClick={onClick}
        aria-busy={busy || undefined}
      >
        {busy ? busyLabel : label}
      </SpecularButton>
      {blockedHint && isDisabled && !busy ? (
        <p className="lacir-field-enter text-center text-xs text-muted-foreground" role="status">
          {blockedHint}
        </p>
      ) : null}
      {secondaryActions ? (
        <div className="flex flex-wrap items-center justify-center gap-3">
          {secondaryActions}
        </div>
      ) : null}
    </div>
  );
}

