import { describe, expect, it } from 'vitest';
import type ApexCharts from 'apexcharts';
import { plotState, plotValue } from './directEditing';
import { figure } from './statisticalFigures';
const base = figure({ statistic: 'teste', source: 'base', version: '1' }, 'teste', 'scatter', 'Dispersão', 2, {
  descricao: '', exemplo: '', xLabel: 'x', yLabel: 'y', series: [{ name: 'Série', data: [{ x: 10, y: 0 }, { x: 30, y: 100 }] }],
});
const state = { minX: 10, maxX: 30, minY: 0, maxY: 100, isXNumeric: true, labels: [] };
const bounds = { left: 100, top: 50, width: 200, height: 100 };
describe('marcação direta nas coordenadas do gráfico', () => {
  it('converte posições do mouse em valores dos eixos, respeitando os limites', () => {
    expect(plotValue(base, state, bounds, 'x', 200)).toBe('20');
    expect(plotValue(base, state, bounds, 'y', 75)).toBe('75');
    expect(plotValue(base, state, bounds, 'y', 200)).toBe('0');
    expect(plotValue({ ...base, horizontal: true }, state, bounds, 'x', 200)).toBe('50');
  });
  it('conserva categorias mesmo quando o renderer informa índices numéricos internos', () => {
    const categorical = { ...base, tipo_apexcharts: 'boxPlot' as const, series: [{ name: 'Caixas', data: [{ x: 'BA', y: [1, 2, 3, 4, 5] }, { x: 'SP', y: [2, 3, 4, 5, 6] }] }] };
    const actual = plotState(categorical, { ...state, minY: undefined, maxY: undefined, labels: [1, 2] } as unknown as ApexCharts.ChartState, [], [0, 2, 4, 6]);
    expect(plotValue(categorical, actual, bounds, 'x', 250)).toBe('SP');
    expect(plotValue(categorical, actual, bounds, 'y', 100)).toBe('3');
  });
  it('usa categorias reais no boxplot e converte razões da escala logarítmica', () => {
    expect(plotValue(base, { ...state, isXNumeric: false, labels: ['BA', 'SP'] }, bounds, 'x', 250)).toBe('SP');
    expect(Number(plotValue({ ...base, exponentiateX: true }, { ...state, minX: 0, maxX: Math.log(4) }, bounds, 'x', 200))).toBeCloseTo(2);
  });
});


it('prefere a escala exata do renderer aos rótulos arredondados dos eixos', () => {
  const exact = plotState(base, { ...state, minX: 9.75, maxX: 30.25, minY: -1.2, maxY: 101.2 } as unknown as ApexCharts.ChartState, [10, 20, 30], [0, 50, 100]);
  expect(exact.minX).toBe(9.75); expect(exact.maxY).toBe(101.2);
});

it('mapeia a página visível e o eixo de categorias das barras horizontais', () => {
  const bar = { ...base, tipo_apexcharts: 'bar' as const, horizontal: true, series: [{ name: 'S', data: [{ x: 'BA', y: 5 }, { x: 'SP', y: 10 }] }] };
  expect(plotValue(bar, state, bounds, 'y', 75)).toBe('BA');
  expect(plotValue(bar, state, bounds, 'y', 125)).toBe('SP');
});
