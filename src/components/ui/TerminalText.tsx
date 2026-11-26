import { memo, useEffect, useRef, useState } from 'react';
import { Terminal, X } from 'lucide-react';
import type { AnalysisTerminalEntry } from '@/features/advanced-analysis/workerProtocol';
import { cn } from '@/lib/utils';

export interface TerminalTextProps {
  open: boolean;
  entries: readonly AnalysisTerminalEntry[];
  status: 'running' | 'done' | 'error' | 'cancelled';
  title?: string;
  elapsedMs?: number;
  onDismiss?: () => void;
  className?: string;
}

function formatElapsed(ms: number | undefined): string {
  if (ms === undefined || !Number.isFinite(ms)) return '';
  if (ms < 1000) return `${Math.max(0, Math.round(ms))} ms`;
  return `${(ms / 1000).toFixed(2).replace('.', ',')} s`;
}

/**
 * Minimalist shadcn.io-inspired live terminal stream that glides open smoothly
 * beneath the run action during multi-step / large native browser analyses and
 * collapses gracefully once execution finishes.
 */
export const TerminalText = memo(function TerminalText({
  open,
  entries,
  status,
  title = 'lacir-worker · execução nativa',
  elapsedMs,
  onDismiss,
  className,
}: TerminalTextProps) {
  const scrollRef = useRef<HTMLDivElement>(null);
  const [clock, setClock] = useState(0);
  useEffect(() => {
    if (!open || status !== 'running') return;
    const start = performance.now();
    setClock(0);
    const timer = window.setInterval(() => setClock(performance.now() - start), 500);
    return () => window.clearInterval(timer);
  }, [open, status]);
  const displayElapsed = status === 'running' ? Math.max(elapsedMs ?? 0, clock) : elapsedMs;

  useEffect(() => {
    const el = scrollRef.current;
    if (!el || !open) return;
    el.scrollTop = el.scrollHeight;
  }, [entries.length, open]);

  const statusLabel =
    status === 'running'
      ? 'executando'
      : status === 'done'
        ? 'concluído'
        : status === 'cancelled'
          ? 'cancelado'
          : 'erro';

  return (
    <div
      data-slot="terminal-text"
      data-state={open ? 'open' : 'closed'}
      aria-hidden={!open}
      className={cn(
        'grid transition-[grid-template-rows,opacity,transform] duration-300 ease-[cubic-bezier(0.22,1,0.36,1)]',
        open
          ? 'grid-rows-[1fr] translate-y-0 opacity-100'
          : 'pointer-events-none grid-rows-[0fr] -translate-y-1.5 opacity-0',
        className,
      )}
    >
      <div className="overflow-hidden">
        <section
          aria-label="Terminal de execução da análise"
          aria-live="polite"
          className="mt-1 rounded-xl border border-border/80 bg-[#090b0e] shadow-md"
        >
          <header className="flex items-center justify-between gap-2 border-b border-white/[0.07] px-3 py-1.5">
            <div className="flex min-w-0 items-center gap-2">
              <span className="flex items-center gap-1" aria-hidden="true">
                <span className="size-2 rounded-full bg-white/15" />
                <span className="size-2 rounded-full bg-white/15" />
                <span className="size-2 rounded-full bg-white/15" />
              </span>
              <Terminal className="size-3 shrink-0 text-muted-foreground" aria-hidden="true" />
              <span className="truncate font-mono text-[11px] text-muted-foreground">
                {title}
              </span>
            </div>

            <div className="flex shrink-0 items-center gap-2 font-mono text-[10.5px] text-muted-foreground">
              {elapsedMs !== undefined && (
                <span className="tabular-nums text-muted-foreground/80">
                  {formatElapsed(displayElapsed)}
                </span>
              )}
              <span className="inline-flex items-center gap-1.5">
                {status === 'running' ? (
                  <span className="size-1.5 animate-pulse rounded-full bg-foreground/85" aria-hidden="true" />
                ) : null}
                <span className={status === 'error' ? 'text-destructive' : 'text-muted-foreground'}>
                  {statusLabel}
                </span>
              </span>
              {onDismiss && status !== 'running' ? (
                <button
                  type="button"
                  onClick={onDismiss}
                  aria-label="Fechar terminal de execução"
                  className="inline-flex size-5 items-center justify-center rounded text-muted-foreground transition-colors hover:bg-white/[0.08] hover:text-foreground"
                >
                  <X className="size-3" aria-hidden="true" />
                </button>
              ) : null}
            </div>
          </header>

          <div
            ref={scrollRef}
            className="max-h-52 overflow-y-auto px-3.5 py-2.5 font-mono text-[11.5px] leading-relaxed"
          >
            {entries.map((entry, idx) => {
              const isLast = idx === entries.length - 1;
              return (
                <div
                  key={entry.id}
                  className="lacir-term-line flex items-baseline gap-1.5 break-words"
                >
                  {entry.kind === 'command' && (
                    <>
                      <span className="select-none text-muted-foreground" aria-hidden="true">$</span>
                      <span className="lacir-term-type font-medium text-foreground">
                        {entry.text}
                        {isLast && status === 'running' ? (
                          <span className="lacir-term-caret ml-1 inline-block h-3.5 w-1.5 align-middle bg-foreground/85" aria-hidden="true" />
                        ) : null}
                      </span>
                    </>
                  )}
                  {entry.kind === 'step' && (
                    <>
                      <span className="select-none text-muted-foreground/70" aria-hidden="true">›</span>
                      <span className="min-w-0 flex-1 text-foreground/90">
                        {entry.text}
                        {entry.detail ? (
                          <span className="ml-2 text-muted-foreground">{entry.detail}</span>
                        ) : null}
                        {isLast && status === 'running' ? (
                          <span className="lacir-term-caret ml-1 inline-block h-3.5 w-1.5 align-middle bg-foreground/85" aria-hidden="true" />
                        ) : null}
                      </span>
                    </>
                  )}
                  {entry.kind === 'iter' && (
                    <>
                      <span className="select-none pl-2.5 text-muted-foreground/50" aria-hidden="true">·</span>
                      <span className="min-w-0 flex-1 tabular-nums text-muted-foreground">
                        {entry.text}
                        {isLast && status === 'running' ? (
                          <span className="lacir-term-caret ml-1 inline-block h-3.5 w-1.5 align-middle bg-foreground/85" aria-hidden="true" />
                        ) : null}
                      </span>
                    </>
                  )}
                  {entry.kind === 'ok' && (
                    <>
                      <span className="select-none font-bold text-foreground" aria-hidden="true">✓</span>
                      <span className="font-medium text-foreground">
                        {entry.text}
                        {entry.detail ? (
                          <span className="ml-2 font-normal text-muted-foreground">{entry.detail}</span>
                        ) : null}
                      </span>
                    </>
                  )}
                  {entry.kind === 'warn' && (
                    <>
                      <span className="select-none text-foreground/75" aria-hidden="true">!</span>
                      <span className="text-foreground/80">{entry.text}</span>
                    </>
                  )}
                  {entry.kind === 'error' && (
                    <>
                      <span className="select-none text-destructive" aria-hidden="true">×</span>
                      <span className="text-destructive">{entry.text}</span>
                    </>
                  )}
                </div>
              );
            })}
            {entries.length === 0 && status === 'running' && (
              <div className="lacir-term-line flex items-center gap-1.5 text-muted-foreground">
                <span className="select-none" aria-hidden="true">$</span>
                <span>inicializando worker…</span>
                <span className="lacir-term-caret inline-block h-3.5 w-1.5 bg-foreground/85" aria-hidden="true" />
              </div>
            )}
            {status === 'running' && clock > 2000 && <p role="status" className="mt-2 text-muted-foreground">
              Processamento em andamento. Algumas etapas podem levar mais tempo; você pode cancelar a análise.
            </p>}
          </div>
        </section>
      </div>
    </div>
  );
});

