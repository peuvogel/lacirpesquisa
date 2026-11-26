import { describe, expect, it } from 'vitest';
import { buildDescriptiveChart, changeDescriptiveKind, defaultDescriptiveSpec, readDescriptiveCharts, type FigureDataset } from './descriptiveChart';
import { figureViewport, FIGURE_TOTAL_POINTS } from './figureViewport';

const context = { statistic: 'teste', source: 'base.csv', version: '1' };
const data: FigureDataset = { headers: ['grupo', 'idade', 'custo', 'evento', 'populacao'], rows: [
  ['A', '10', '5', '1', '100'], ['A', '30', '15', '0', '900'], ['B', '20', '40', '1', '200'], ['B', '', '80', '0', '300'],
] };
describe('gráficos descritivos recalculados', () => {
  it('troca realmente X e Y, exclui somente ausências nos campos escolhidos', () => {
    const one = buildDescriptiveChart(data, { kind: 'scatter', x: 'idade', y: 'custo', measure: 'mean' }, context, 'one');
    const two = buildDescriptiveChart(data, { kind: 'scatter', x: 'custo', y: 'idade', measure: 'mean' }, context, 'two');
    expect(one.series[0].data).toEqual([{ x: 10, y: 5 }, { x: 30, y: 15 }, { x: 20, y: 40 }]);
    expect(two.series[0].data[1]).toEqual({ x: 15, y: 30 });
    expect(two.n).toBe(3);
    expect(two.nota_metodologica).toContain('1 excluídas');
  });
  it.each([['count', [2, 2]], ['percent', [50, 50]], ['mean', [10, 60]], ['median', [10, 60]], ['sum', [20, 120]] ] as const)('calcula %s a partir das linhas', (measure, expected) => {
    const fig = buildDescriptiveChart(data, { kind: 'bar', x: 'grupo', y: 'custo', measure }, context, 'one');
    expect(fig.series[0].data.map(({ y }) => y)).toEqual(expected);
  });
  it('calcula taxas pelo total de numeradores e denominadores, nunca pela média de taxas', () => {
    const fig = buildDescriptiveChart(data, { kind: 'bar', x: 'grupo', y: 'custo', denominator: 'populacao', measure: 'rate', multiplier: 1000 }, context, 'one');
    expect(fig.series[0].data.map(({ y }) => y)).toEqual([20, 240]);
  });
  it('trata evento 0/1 explicitamente e rejeita colunas incompatíveis', () => {
    const fig = buildDescriptiveChart(data, { kind: 'bar', x: 'grupo', y: 'evento', measure: 'proportion' }, context, 'one');
    expect(fig.series[0].data.map(({ y }) => y)).toEqual([50, 50]);
    expect(() => buildDescriptiveChart(data, { kind: 'bar', x: 'grupo', y: 'custo', measure: 'proportion' }, context, 'one')).toThrow(/0 e 1/);
    expect(() => buildDescriptiveChart(data, { kind: 'scatter', x: 'idade', y: 'idade', measure: 'mean' }, context, 'one')).toThrow(/diferentes/);
  });
  it('usa a base inteira nos histogramas, boxplots e distribuições acumuladas', () => {
    const large: FigureDataset = { headers: ['x', 'y', 'grupo'], rows: Array.from({ length: 20_000 }, (_, i) => [String(i), String(i * 2), i % 2 ? 'A' : 'B']) };
    const hist = buildDescriptiveChart(large, { kind: 'histogram', x: 'x', group: 'grupo', measure: 'count', bins: 40 }, context, 'hist');
    expect(hist.n).toBe(20_000);
    expect(hist.series.flatMap(({ data }) => data).reduce((n, p) => n + Number(p.y), 0)).toBe(20_000);
    const box = buildDescriptiveChart(large, { kind: 'boxPlot', x: 'grupo', y: 'x', measure: 'mean' }, context, 'box');
    expect(box.series[0].data.map(({ n }) => n)).toEqual([10_000, 10_000]);
    const ecdf = buildDescriptiveChart(large, { kind: 'ecdf', x: 'x', measure: 'count' }, context, 'ecdf');
    expect(ecdf.series[0].data).toHaveLength(20_000);
    expect(ecdf.series[0].data.at(-1)).toEqual({ x: 19999, y: 100 });
    expect(figureViewport(ecdf).figure.series[0].data.length).toBeLessThanOrEqual(1200);
  });
  it('mantém heatmap esparso e limita os pontos de várias séries na tela', () => {
    const large = { headers: ['x', 'g'], rows: Array.from({ length: 20_000 }, (_, i) => [String(i), String(i)]) };
    const heat = buildDescriptiveChart(large, { kind: 'heatmap', x: 'x', group: 'g', measure: 'count' }, context, 'h');
    expect(heat.series.reduce((n, { data }) => n + data.length, 0)).toBe(20_000);
    const grouped = { headers: ['x', 'y', 'g'], rows: Array.from({ length: 20_000 }, (_, i) => [String(i), String(i % 100), String(i % 40)]) };
    const scatter = buildDescriptiveChart(grouped, { kind: 'scatter', x: 'x', y: 'y', group: 'g', measure: 'mean' }, context, 's');
    expect(figureViewport(scatter).figure.series.reduce((n, { data }) => n + data.length, 0)).toBeLessThanOrEqual(FIGURE_TOTAL_POINTS);
    expect(scatter.series.reduce((n, { data }) => n + data.length, 0)).toBe(20_000);
  });
  it('oferece escolhas coerentes e valida as preferências salvas', () => {
    expect(defaultDescriptiveSpec(data)).toMatchObject({ kind: 'bar', x: 'grupo', y: 'idade' });
    const next = changeDescriptiveKind(data, { kind: 'bar', x: 'grupo', measure: 'count' }, 'scatter');
    expect(next.x).toBe('idade'); expect(next.y).toBe('custo');
    expect(readDescriptiveCharts([{ id: 'a', spec: { kind: 'histogram', x: 'idade', bins: 10000, measure: 'count' } }, { id: 'b', spec: { kind: 'oops' } }])[0].spec.bins).toBe(80);
  });
});


it('distingue as faixas de histogramas com valores altos próximos', () => {
  const rows = Array.from({ length: 2000 }, (_, i) => [String(100000 + i / 1000)]);
  const fig = buildDescriptiveChart({ headers: ['valor'], rows }, { kind: 'histogram', x: 'valor', bins: 40, measure: 'count' }, context, 'hist');
  expect(new Set(fig.series[0].data.map(({ x }) => x)).size).toBe(40);
  expect(fig.series[0].data.reduce((n, { y }) => n + Number(y), 0)).toBe(2000);
});


it('informa somente as colunas efetivamente utilizadas e distingue mediana de média', () => {
  const count = buildDescriptiveChart(data, { kind: 'bar', x: 'grupo', y: 'idade', denominator: 'populacao', measure: 'count' }, context, 'count');
  expect(count.dados_origem).toEqual(['grupo']);
  expect(count.n).toBe(4);
  const skewed = { headers: ['g', 'y'], rows: [['A', '1'], ['A', '2'], ['A', '99']] };
  const median = buildDescriptiveChart(skewed, { kind: 'bar', x: 'g', y: 'y', measure: 'median' }, context, 'median');
  const mean = buildDescriptiveChart(skewed, { kind: 'bar', x: 'g', y: 'y', measure: 'mean' }, context, 'mean');
  expect(median.series[0].data[0].y).toBe(2);
  expect(mean.series[0].data[0].y).toBe(34);
});
