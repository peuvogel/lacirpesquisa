import { useEffect, useMemo, useState } from 'react';
import { buildDescriptiveChart, type FigureDataset, type SavedDescriptiveChart } from './descriptiveChart';
import type { FigureContext, StatisticalFigure } from './statisticalFigures';

export function useDescriptiveCharts(dataset: FigureDataset | undefined, charts: SavedDescriptiveChart[], context: FigureContext) {
  const key = JSON.stringify([charts, context]);
  const [state, setState] = useState<{ dataset?: FigureDataset; key: string; figures: StatisticalFigure[]; errors: Record<string, string> }>({ key: '', figures: [], errors: {} });
  useEffect(() => {
    if (!dataset || !charts.length) return;
    let disposed = false; let worker: Worker | undefined;
    const timer = window.setTimeout(() => {
      const publish = (figures: StatisticalFigure[], errors: Record<string, string>) => {
        if (!disposed) setState({ dataset, key, figures, errors });
      };
      if (dataset.rows.length <= 1000) {
        const figures: StatisticalFigure[] = []; const errors: Record<string, string> = {};
        for (const { id, spec } of charts) {
          try { figures.push(buildDescriptiveChart(dataset, spec, context, id)); }
          catch (error) { errors[id] = error instanceof Error ? error.message : 'Não foi possível preparar o gráfico.'; }
        }
        publish(figures, errors); return;
      }
      try {
        if (typeof Worker === 'undefined') throw new Error('Atualize o navegador para personalizar gráficos desta base em segundo plano.');
        worker = new Worker(new URL('./descriptiveChart.worker.ts', import.meta.url), { type: 'module' });
        worker.onmessage = ({ data }) => { publish(data.figures, data.errors); worker?.terminate(); };
        worker.onerror = () => { publish([], Object.fromEntries(charts.map(({ id }) => [id, 'O navegador não conseguiu preparar o gráfico. Troque as variáveis e tente novamente.']))); worker?.terminate(); };
        worker.onmessageerror = () => { publish([], Object.fromEntries(charts.map(({ id }) => [id, 'Não foi possível receber os dados do gráfico.']))); worker?.terminate(); };
        worker.postMessage({ dataset, charts, context });
      } catch (error) { publish([], Object.fromEntries(charts.map(({ id }) => [id, error instanceof Error ? error.message : 'Falha ao iniciar a preparação.']))); }
    }, 160);
    return () => { disposed = true; window.clearTimeout(timer); worker?.terminate(); };
  // The small serialized key tracks actual changes, not new object references.
  }, [dataset, key]);
  const current = state.dataset === dataset && state.key === key;
  const figures = useMemo(() => {
    const active = new Set(charts.map(({ id }) => id));
    return state.dataset === dataset ? new Map(state.figures.filter(({ figure_id }) => active.has(figure_id)).map((figure) => [figure.figure_id, figure])) : new Map<string, StatisticalFigure>();
  }, [dataset, state, key]);
  return { figures, errors: current ? state.errors : {}, busy: !!dataset && charts.length > 0 && !current };
}
