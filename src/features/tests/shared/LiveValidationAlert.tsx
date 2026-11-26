import { AlertCircle, AlertTriangle } from 'lucide-react';
import type { AnalysisIssue } from '@/shared/data-input/analysisIssues';

export interface LiveValidationItem {
  code?: string;
  severity: 'error' | 'warning';
  message: string;
  hint?: string;
}

export interface LiveValidationAlertProps {
  issues: readonly (AnalysisIssue | LiveValidationItem)[];
  errorTitle?: string;
  warningTitle?: string;
  className?: string;
}

/**
 * Immediate pre-execution validation feedback so users learn right away
 * when a data edit or configuration change prevents running an analysis.
 */
export function LiveValidationAlert({
  issues,
  errorTitle = 'Corrija antes de analisar',
  warningTitle = 'Revise antes de interpretar',
  className,
}: LiveValidationAlertProps) {
  const errors = issues.filter((issue) => issue.severity === 'error');
  const warnings = issues.filter((issue) => issue.severity === 'warning');

  if (!errors.length && !warnings.length) return null;

  return (
    <div
      aria-label="Pendências da análise"
      className={className ? `lacir-field-enter space-y-2.5 ${className}` : 'lacir-field-enter space-y-2.5'}
    >
      {errors.length > 0 ? (
        <div
          role="alert"
          className="rounded-[14px] border border-red-500/20 bg-[#0c0c0f] px-4 py-3.5 shadow-[0_12px_32px_-16px_rgba(0,0,0,0.65)]"
        >
          <div className="flex items-start gap-3">
            <div className="mt-0.5 flex size-7 shrink-0 items-center justify-center rounded-[8px] border border-red-500/20 bg-red-500/[0.08] text-red-400">
              <AlertCircle className="size-3.5" aria-hidden />
            </div>
            <div className="min-w-0 flex-1 space-y-1">
              <p className="text-[13px] font-semibold leading-snug text-zinc-100">
                {errorTitle}
              </p>
              {errors.length === 1 ? (
                <div className="text-[13px] leading-[1.55] text-zinc-300/90">
                  <p>{errors[0]!.message}</p>
                  {'hint' in errors[0]! && errors[0]!.hint ? (
                    <p className="mt-1 text-[12px] text-zinc-500">{errors[0]!.hint}</p>
                  ) : null}
                </div>
              ) : (
                <ul className="space-y-1.5 pt-0.5 text-[13px] leading-[1.55] text-zinc-300/90">
                  {errors.map((issue, index) => (
                    <li key={`${issue.code ?? 'error'}-${index}`} className="flex items-start gap-2">
                      <span
                        aria-hidden
                        className="mt-[0.55em] size-1 shrink-0 rounded-full bg-red-400/70"
                      />
                      <span className="min-w-0 flex-1">
                        <span>{issue.message}</span>
                        {'hint' in issue && issue.hint ? (
                          <span className="mt-0.5 block text-[12px] text-zinc-500">{issue.hint}</span>
                        ) : null}
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </div>
        </div>
      ) : null}

      {warnings.length > 0 ? (
        <div
          role="status"
          className="rounded-[14px] border border-amber-500/20 bg-[#0c0c0f] px-4 py-3.5 shadow-[0_12px_32px_-16px_rgba(0,0,0,0.65)]"
        >
          <div className="flex items-start gap-3">
            <div className="mt-0.5 flex size-7 shrink-0 items-center justify-center rounded-[8px] border border-amber-500/20 bg-amber-500/[0.08] text-amber-400">
              <AlertTriangle className="size-3.5" aria-hidden />
            </div>
            <div className="min-w-0 flex-1 space-y-1">
              <p className="text-[13px] font-semibold leading-snug text-zinc-100">
                {warningTitle}
              </p>
              {warnings.length === 1 ? (
                <div className="text-[13px] leading-[1.55] text-zinc-300/90">
                  <p>{warnings[0]!.message}</p>
                  {'hint' in warnings[0]! && warnings[0]!.hint ? (
                    <p className="mt-1 text-[12px] text-zinc-500">{warnings[0]!.hint}</p>
                  ) : null}
                </div>
              ) : (
                <ul className="space-y-1.5 pt-0.5 text-[13px] leading-[1.55] text-zinc-300/90">
                  {warnings.map((issue, index) => (
                    <li key={`${issue.code ?? 'warning'}-${index}`} className="flex items-start gap-2">
                      <span
                        aria-hidden
                        className="mt-[0.55em] size-1 shrink-0 rounded-full bg-amber-400/70"
                      />
                      <span className="min-w-0 flex-1">
                        <span>{issue.message}</span>
                        {'hint' in issue && issue.hint ? (
                          <span className="mt-0.5 block text-[12px] text-zinc-500">{issue.hint}</span>
                        ) : null}
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}
