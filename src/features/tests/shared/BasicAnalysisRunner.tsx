import { useReportAnalysisActivity } from '@/shared/session/analysisActivity';
import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { Button } from '@/components/ui/button';
import { TerminalText } from '@/components/ui/TerminalText';
import { AnalysisErrorState } from '@/routes/estatistica/AnalysisErrorBoundary';
import { calculateBasic, type BasicInput, type BasicOptions, type BasicOutput, type BasicTestId } from './basicAnalysis';
import { AnalysisAuditContext, PreparedFiguresContext, SignificanceContext } from './significance';
import type { StatisticalFigure } from '@/shared/charts/statisticalFigures';

export function BasicAnalysisRunner<K extends BasicTestId>({ testId, input, options = {}, alpha, children }: {
  testId: K; input: BasicInput; options?: BasicOptions; alpha: number;
  children: (value: BasicOutput<K>) => ReactNode;
}) {
  // Small calculations stay synchronous and memoized. Larger jobs always run
  // outside the UI thread; never fall back to a blocking 20,000-row fit.
  const large = input.rows.length > 1000;
  const [retry, setRetry] = useState(0);
  const { mode, method, format, temporalMode, inputFormat } = options;
  const task = useMemo(() => ({ id: testId, input, options: { mode, method, format, temporalMode, inputFormat } }), [testId, input, mode, method, format, temporalMode, inputFormat, retry]);
  const small = useMemo(() => {
    if (large) return undefined;
    try { return { value: calculateBasic(testId, input, task.options) }; }
    catch (error) { return { error: error instanceof Error ? error.message : 'Falha no cálculo.' }; }
  }, [task, large]);
  const [state, setState] = useState<{ task?: typeof task; value?: BasicOutput<K>; error?: string; cancelled?: boolean }>({});
  const [worker, setWorker] = useState<Worker>();
  const [stage, setStage] = useState('Validando observações e calculando estatísticas…');
  useEffect(() => {
    if (!large) return;
    let instance: Worker;
    try {
      if (typeof Worker === 'undefined') throw new Error('Atualize o navegador para analisar bases grandes com processamento em segundo plano.');
      instance = new Worker(new URL('./basicAnalysis.worker.ts', import.meta.url), { type: 'module' });
      setWorker(instance);
      instance.onmessage = ({ data }) => {
        if (data.type === 'progress') { setStage(data.text); return; }
        if (data.type === 'result' || data.type === 'error') {
          instance.terminate();
          setState({ task, value: data.value, error: data.text });
        }
      };
      instance.onerror = () => { instance.terminate(); setState({ task, error: 'O navegador não conseguiu completar o cálculo. Tente novamente.' }); };
      instance.onmessageerror = () => { instance.terminate(); setState({ task, error: 'Não foi possível receber os resultados.' }); };
      instance.postMessage(task);
    } catch (error) {
      setState({ task, error: error instanceof Error ? error.message : 'Falha ao iniciar o cálculo.' });
    }
    return () => instance?.terminate();
  }, [task, large]);
  const current = large ? state.task === task ? state : undefined : small;
  useReportAnalysisActivity({ rows: input.rows.length, columns: input.headers.length, busy: large && !current?.value && !current?.error && !(current && 'cancelled' in current && current.cancelled), hasResults: !!current?.value });
  if (current?.error) {
    return (
      <AnalysisErrorState
        description={current.error}
        onRetry={() => setRetry((n) => n + 1)}
      />
    );
  }
  if (current?.value) return <SignificanceContext.Provider value={alpha}><AnalysisAuditContext.Provider value={{ teste: testId, entrada: input, configuracao: task.options, alpha }}>
    <PreparedFiguresContext.Provider value={(current.value as { figures?: StatisticalFigure[] }).figures}>{children(current.value)}</PreparedFiguresContext.Provider>
  </AnalysisAuditContext.Provider></SignificanceContext.Provider>;
  const cancelled = !!(current && 'cancelled' in current && current.cancelled);
  return <div className="space-y-3">
    <TerminalText open status={cancelled ? 'cancelled' : 'running'} entries={[
      { id: 1, kind: 'step', text: `Analisando ${input.rows.length.toLocaleString('pt-BR')} observações em segundo plano…` },
      { id: 2, kind: 'step', text: stage },
    ]} />
    {!cancelled ? <Button variant="outline" onClick={() => { worker?.terminate(); setState({ task, cancelled: true }); }}>Cancelar análise</Button>
      : <Button variant="outline" onClick={() => setRetry((n) => n + 1)}>Tentar novamente</Button>}
  </div>;
}
