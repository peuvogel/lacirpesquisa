import type ApexCharts from 'apexcharts';
import { describe, expect, it, vi } from 'vitest';
import { figureAnnotations, placeFigureBandsBehindData, validFigureGuides } from './figureGuides';
import { figure } from './statisticalFigures';
import { apexOptions } from './ApexFigure';
import type { FigureAppearance } from './figureAppearance';
const source = figure({ statistic: 'modelo', source: 'base', version: 'v1' }, 'id', 'scatter', 'Teste', 2, {
  descricao: 'Descrição', exemplo: 'Exemplo', xLabel: 'x', yLabel: 'y', series: [{ name: 'Série', data: [{ x: 1, y: 2 }, { x: 3, y: 4 }] }],
});
const style: FigureAppearance = { guides: [
  { id: 'cutoff', label: 'Limite da literatura', axis: 'y', kind: 'line', from: '3,5', color: '#775dd0', opacity: 1, dashed: true },
  { id: 'period', label: 'Intervalo', axis: 'x', kind: 'band', from: '3', to: '1', color: '#feb019', opacity: .25, dashed: false },
] };
describe('linhas e faixas de referência', () => {
  it('mantém traçado, direção, limites e transparência das marcações', () => {
    const result = figureAnnotations(source, style);
    expect(result.yaxis?.[0]).toMatchObject({ y: 3.5, strokeDashArray: 6, borderColor: '#775dd0' });
    expect(result.xaxis?.[0]).toMatchObject({ x: 1, x2: 3, opacity: .25, fillColor: '#feb019' });
    expect(validFigureGuides(source, { guides: [{ ...style.guides![0], from: 'inválido' }] })).toEqual([]);
    expect(figureAnnotations({ ...source, exponentiateX: true }, { guides: [{ ...style.guides![0], axis: 'x', from: '2' }] }).xaxis?.[0].x).toBeCloseTo(Math.log(2));
  });
  it('coloca a faixa sob os dados, mantendo as linhas e as cores dos pontos', () => {
    const host = document.createElement('div');
    host.innerHTML = '<svg><g class="apexcharts-inner"><g class="apexcharts-plot-series"><path fill="#008ffb" /></g><g class="apexcharts-xaxis-annotations"><rect class="apexcharts-annotation-rect period" /><line /></g></g></svg>';
    placeFigureBandsBehindData(host, style);
    expect(host.querySelector('.apexcharts-inner')?.firstElementChild).toHaveClass('lacir-reference-background');
    expect(host.querySelector('.lacir-reference-background rect')).not.toBeNull();
    expect(host.querySelector('.apexcharts-plot-series path')).toHaveAttribute('fill', '#008ffb');
    expect(host.querySelector('.apexcharts-xaxis-annotations line')).not.toBeNull();
  });
  it('modula largura e contorno do boxplot de forma independente', () => {
    const result = apexOptions({ ...source, tipo_apexcharts: 'boxPlot' }, 'id', 400, { boxWidth: 36, boxBorderWidth: 4 });
    expect(result.plotOptions?.bar?.columnWidth).toBe('36%');
    expect(result.stroke?.width).toEqual([4]);
  });
});


it('refaz o recorte das áreas ao redimensionar e sem acumular camadas SVG', () => {
  const host = document.createElement('div');
  host.innerHTML = '<svg><g class="apexcharts-inner"><g class="apexcharts-plot-series" /></g></svg>';
  const state = { minX: 1, maxX: 3, minY: 2, maxY: 4, labels: [], isXNumeric: true, gridWidth: 300, gridHeight: 200 } as unknown as ApexCharts.ChartState;
  placeFigureBandsBehindData(host, style, source, state);
  expect(host.querySelector('.lacir-reference-background rect')).toHaveAttribute('width', '300');
  placeFigureBandsBehindData(host, style, source, { ...state, gridWidth: 600 });
  expect(host.querySelectorAll('.lacir-reference-background')).toHaveLength(1);
  expect(host.querySelector('.lacir-reference-background rect')).toHaveAttribute('width', '600');
  const onLayout = vi.fn(); const options = apexOptions(source, 'layout', 300, style, undefined, onLayout);
  options.chart?.events?.updated?.({ getState: () => state } as unknown as ApexCharts);
  expect(onLayout).toHaveBeenCalledOnce();
});
