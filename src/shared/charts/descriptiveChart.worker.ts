import { buildDescriptiveChart, type FigureDataset, type SavedDescriptiveChart } from './descriptiveChart';
import type { FigureContext } from './statisticalFigures';
self.addEventListener('message', (event: MessageEvent<{ dataset: FigureDataset; charts: SavedDescriptiveChart[]; context: FigureContext }>) => {
  const { dataset, charts, context } = event.data;
  const figures = []; const errors: Record<string, string> = {};
  for (const { id, spec } of charts) {
    try { figures.push(buildDescriptiveChart(dataset, spec, context, id)); }
    catch (error) { errors[id] = error instanceof Error ? error.message : 'Não foi possível preparar este gráfico.'; }
  }
  self.postMessage({ figures, errors });
});
