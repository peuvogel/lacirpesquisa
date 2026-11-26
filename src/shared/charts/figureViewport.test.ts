import { describe, expect, it } from 'vitest';
import { figure, temporalFigures } from './statisticalFigures';
import { displayIndices, figureViewport, FIGURE_PAGE_ROWS, FIGURE_PAGE_COLUMNS, FIGURE_SERIES_POINTS } from './figureViewport';
const context = { statistic: 'stress', source: 'synthetic', version: '1' };
describe('gráficos grandes com orçamento de exibição', () => {
  it('pagina 20.000 categorias mantendo todos os valores e índices de edição originais', () => {
    const data = Array.from({ length: 20_000 }, (_, i) => ({ x: `Grupo ${i}`, y: i }));
    const source = figure(context, 'large', 'bar', 'Grande', data.length, { descricao: '', exemplo: '', xLabel: '', yLabel: '', series: [{ name: 'N', data }] });
    const view = figureViewport(source, 2);
    expect(view.figure.series[0].data).toEqual(data.slice(60, 90));
    expect(view.sourcePoints[0][0]).toBe(60);
    expect(view.figure.series[0].data.length).toBe(FIGURE_PAGE_ROWS);
    expect(source.series[0].data).toHaveLength(20_000);
  });
  it('limita as duas dimensões do heatmap e mantém a mesma escala entre páginas', () => {
    const series = Array.from({ length: 100 }, (_, r) => ({ name: `G${r}`, data: Array.from({ length: 200 }, (_, x) => ({ x, y: r * 200 + x })) }));
    const source = figure(context, 'heat', 'heatmap', 'Mapa', 20_000, { descricao: '', exemplo: '', xLabel: '', yLabel: '', series });
    const view = figureViewport(source, 1, 2);
    expect(view.figure.series).toHaveLength(FIGURE_PAGE_ROWS);
    expect(view.figure.series[0].data).toHaveLength(FIGURE_PAGE_COLUMNS);
    expect(view.figure.series[0].data[0]).toEqual({ x: 80, y: 6080 });
    expect(view.figure.colorDomain).toEqual([0, 19999]);
    expect(figureViewport(source, 0, 0).figure.colorDomain).toEqual(view.figure.colorDomain);
  });
  it('preserva picos, vales e extremos ao simplificar uma curva de 20.000 pontos', () => {
    const data = Array.from({ length: 20_000 }, (_, i) => ({ x: i, y: i === 12345 ? 10000 : i === 17891 ? -10000 : 0 }));
    const indices = displayIndices(data);
    expect(indices.length).toBeLessThanOrEqual(FIGURE_SERIES_POINTS);
    expect(indices).toEqual(expect.arrayContaining([0, 19999, 12345, 17891]));
  });
  it('não cria uma matriz de 400 milhões de células em dados temporais esparsos', () => {
    const rows = Array.from({ length: 20_000 }, (_, i) => ({ y: i, group: `G${i}`, time: String(100000 + i) }));
    const result = temporalFigures(context, rows, { outcome: 'valor', time: 'período', group: 'grupo' });
    const heat = result.find(({ figure_id }) => figure_id === 'temporal-heatmap')!;
    expect(heat.series.reduce((n, { data }) => n + data.length, 0)).toBe(20_000);
    expect(result.find(({ figure_id }) => figure_id === 'before-after')).toBeUndefined();
    expect(figureViewport(heat).figure.series.length).toBeLessThanOrEqual(FIGURE_PAGE_ROWS);
  }, 10_000);
});
