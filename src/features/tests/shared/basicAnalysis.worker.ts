import { calculateBasic, type BasicInput, type BasicOptions, type BasicTestId } from './basicAnalysis';
import { basicStatisticalFigures } from '@/shared/charts/basicStatisticalFigures';
self.addEventListener('message', (event: MessageEvent<{ id: BasicTestId; input: BasicInput; options: BasicOptions }>) => {
  try {
    self.postMessage({ type: 'progress', text: 'Validando observações e calculando as estatísticas com a base completa…' });
    const { id, input, options } = event.data;
    const value = calculateBasic(id, input, options);
    self.postMessage({ type: 'progress', text: 'Preparando gráficos e relatório…' });
    const scope = id === 'correlacao' ? `correlacao-${options.method ?? 'pearson'}`
      : id === 'prais-winsten' ? 'prais-winsten-trend' : id;
    const figures = basicStatisticalFigures(scope, value.engineOutput, 'Dados confirmados no teste', 'sessão atual', input);
    self.postMessage({ type: 'result', value: { ...value, figures } });
  } catch (reason) {
    self.postMessage({ type: 'error', text: reason instanceof Error ? reason.message : 'Falha no cálculo.' });
  }
});
