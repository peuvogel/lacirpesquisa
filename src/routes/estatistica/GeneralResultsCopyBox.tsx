import type { ReactNode } from 'react';
import { CopyableRow } from '@/components/ui/CopyButton';
import type { ResultMetric } from './ResultMetricCard';

export interface GeneralResultsCopyBoxProps {
  title: string;
  subtitle?: string;
  metrics: readonly ResultMetric[];
  copyText?: string;
  heading?: string;
  children?: ReactNode;
}

/**
 * Formats general result metrics cleanly for 1-click clipboard copying without
 * duplicating text nodes in the DOM.
 */
export function formatGeneralResultsText(
  title: string,
  metrics: readonly ResultMetric[],
  subtitle?: string,
): string {
  const metricLines = metrics.map((m) =>
    m.hint ? `${m.label}: ${m.value} (${m.hint})` : `${m.label}: ${m.value}`,
  );
  return [title, subtitle, ...metricLines].filter(Boolean).join('\n');
}

/**
 * Wraps the general results block in a Cult UI `CopyableRow` so users can copy
 * all headline metrics in one click with the animated left-hand copy rail.
 */
export function GeneralResultsCopyBox({
  title,
  subtitle,
  metrics,
  copyText,
  heading = 'Resultados gerais',
  children,
}: GeneralResultsCopyBoxProps) {
  if (metrics.length === 0 && !children) return null;

  const valueToCopy = copyText || formatGeneralResultsText(title, metrics, subtitle);

  return (
    <div className="space-y-2">
      <h3 className="text-[11px] font-medium text-white/40">
        {heading}
      </h3>
      <CopyableRow value={valueToCopy} copyLabel={`Copiar ${heading.toLowerCase()}`}>
        {children}
      </CopyableRow>
    </div>
  );
}
