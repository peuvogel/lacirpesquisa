import { Component, type ErrorInfo, type ReactNode } from 'react';
import { AlertCircle, Eraser, RotateCcw } from 'lucide-react';
import { useOptionalStatisticsSession } from '@/shared/session/StatisticsSessionProvider';

export interface AnalysisErrorBoundaryProps {
  resetKey: string;
  children: ReactNode;
  /** Saída quando tentar de novo não resolve (os mesmos dados quebram o mesmo cálculo): apaga os dados e recomeça. */
  onClearData?: () => void;
}

export interface AnalysisErrorStateProps {
  title?: string;
  description: string;
  onRetry?: () => void;
  retryLabel?: string;
  onClearData?: () => void;
}

export function AnalysisErrorState({
  title = 'Não foi possível concluir este cálculo',
  description,
  onRetry,
  retryLabel = 'Tentar novamente',
  onClearData,
}: AnalysisErrorStateProps) {
  return (
    <div className="lacir-field-enter flex w-full justify-center py-8 px-2">
      <div
        role="alert"
        className="flex w-full max-w-[420px] flex-col items-center rounded-[18px] border border-white/[0.08] bg-[#0c0c0f] px-7 py-9 text-center shadow-[0_20px_50px_-24px_rgba(0,0,0,0.75)]"
      >
        <div className="flex size-11 items-center justify-center rounded-2xl border border-red-500/20 bg-red-500/[0.07] text-red-400/90">
          <AlertCircle className="size-5" strokeWidth={1.75} aria-hidden />
        </div>
        <h3 className="mt-4 text-[16px] font-semibold leading-snug tracking-[-0.015em] text-zinc-100">
          {title}
        </h3>
        <p className="mt-2 max-w-[34ch] text-[13px] leading-[1.6] text-zinc-400">
          {description}
        </p>
        {onRetry ? (
          <button
            type="button"
            onClick={onRetry}
            className="mt-6 inline-flex h-9 items-center justify-center gap-2 rounded-[10px] border border-white/[0.12] bg-white/[0.05] px-4 text-[13px] font-medium text-zinc-100 transition-colors hover:border-white/[0.22] hover:bg-white/[0.1] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white/40"
          >
            <RotateCcw className="size-3.5 text-zinc-400" aria-hidden />
            <span>{retryLabel}</span>
          </button>
        ) : null}
        {onClearData ? (
          <button
            type="button"
            onClick={onClearData}
            className="mt-2 inline-flex h-9 items-center justify-center gap-2 rounded-[10px] px-4 text-[13px] font-medium text-zinc-400 transition-colors hover:text-zinc-100 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white/40"
          >
            <Eraser className="size-3.5" aria-hidden />
            <span>Limpar dados e recomeçar</span>
          </button>
        ) : null}
      </div>
    </div>
  );
}

export interface AnalysisResultContentProps {
  render: () => ReactNode;
}

/**
 * Runs the result renderer below the error boundary. Keeping the callback in a
 * child component is important: engines are called during this render, after
 * the data/configuration tree has already been committed outside the boundary.
 */
export function AnalysisResultContent({ render }: AnalysisResultContentProps) {
  return render();
}

export function AnalysisResultBoundary({
  resetKey,
  render,
}: Pick<AnalysisErrorBoundaryProps, 'resetKey'> & AnalysisResultContentProps) {
  // A chave inclui a tabela e o momento da confirmação: trocar ou limpar os dados, ou confirmar de novo, sempre
  // tenta o cálculo outra vez (antes, um erro ficava preso na tela até sair do teste).
  const session = useOptionalStatisticsSession();
  const dados = session?.dataset;
  return (
    <AnalysisErrorBoundary resetKey={`${resetKey}|${dados?.table?.id ?? 'sem-dados'}|${dados?.confirmedAt ?? ''}`}>
      <AnalysisResultContent render={render} />
    </AnalysisErrorBoundary>
  );
}

interface AnalysisErrorBoundaryState {
  error: Error | null;
}

/** Keeps an unexpected statistical-engine failure inside the active module. */
export class AnalysisErrorBoundary extends Component<
  AnalysisErrorBoundaryProps,
  AnalysisErrorBoundaryState
> {
  state: AnalysisErrorBoundaryState = { error: null };

  static getDerivedStateFromError(error: Error): AnalysisErrorBoundaryState {
    return { error };
  }

  componentDidCatch(_error: Error, _info: ErrorInfo) {
    // React requires this lifecycle for render-error boundaries. Reporting is
    // deliberately left to the application's telemetry layer when introduced.
  }

  componentDidUpdate(previous: AnalysisErrorBoundaryProps) {
    if (previous.resetKey !== this.props.resetKey && this.state.error) {
      this.setState({ error: null });
    }
  }

  private reset = () => {
    this.setState({ error: null });
  };

  render() {
    if (!this.state.error) return this.props.children;

    const { onClearData } = this.props;
    return (
      <AnalysisErrorState
        description={onClearData
          ? 'Os dados e as configurações foram preservados. Tente novamente; se o erro voltar, limpe os dados e recomece.'
          : 'Os dados e as configurações foram preservados. Tente novamente ou escolha outro teste.'}
        onRetry={this.reset}
        onClearData={onClearData ? () => { onClearData(); this.reset(); } : undefined}
      />
    );
  }
}
