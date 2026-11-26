import { describe, expect, it } from 'vitest';
import { apexOptions } from './ApexFigure';
import { descriptiveFigures, regressionDiagnosticFigures, temporalFigures, type FigureContext } from './statisticalFigures';
import { figureCsv } from './StatisticalFigureGallery';
import { basicStatisticalFigures } from './basicStatisticalFigures';

const context: FigureContext = { statistic: 'teste', source: 'dados.csv', version: 'sha256-da-base' };

describe('figuras estatísticas rastreáveis', () => {
  it('usa todos os dados no histograma e calcula os quartis a partir dos valores individuais', () => {
    const figures = descriptiveFigures(context, [0, 1, 2, 3, 100].map((y) => ({ y })), { outcome: 'dias' });
    const histogram = figures.find(({ figure_id }) => figure_id === 'outcome-histogram')!;
    expect(histogram.series[0].data.reduce((sum, { y }) => sum + Number(y), 0)).toBe(5);
    const box = figures.find(({ figure_id }) => figure_id === 'outcome-boxplot')!;
    expect(box.series[0].data[0].y).toEqual([0, 1, 2, 3, 3]);
    expect(box.series[1].data[0].y).toBe(100);
    expect(box.data_version).toBe(context.version);
  });

  it('boxplot por grupo só com 3+ valores por grupo; uma taxa por UF vira uma caixa da coorte', () => {
    const umPorUf = descriptiveFigures(context, ['BA', 'PE', 'SP', 'RJ'].map((group, i) => ({ group, y: 10 + i })), { outcome: 'taxa', group: 'UF' });
    const coorte = umPorUf.find(({ figure_id }) => figure_id === 'outcome-boxplot')!;
    expect(coorte.series[0].data.map(({ x }) => x)).toEqual(['Total']);
    expect(coorte.xLabel).toBe('Coorte');
    const porGrupo = descriptiveFigures(context, [1, 2, 3, 4, 5, 6].map((y) => ({ group: y <= 3 ? 'A' : 'B', y })), { outcome: 'dias', group: 'grupo' });
    expect(porGrupo.find(({ figure_id }) => figure_id === 'outcome-boxplot')!.series[0].data.map(({ x }) => x)).toEqual(['A', 'B']);
  });

  it('sem série temporal quando há um período só', () => {
    expect(temporalFigures(context, ['BR', 'AR', 'CL'].map((group, i) => ({ group, time: '2021', y: 30 + i })), { outcome: 'mortalidade', group: 'País', time: 'ano' })).toEqual([]);
    expect(temporalFigures(context, [{ time: '2020', y: 1 }, { time: '2021', y: 2 }], { outcome: 'casos', time: 'ano' }).length).toBeGreaterThan(0);
  });

  it('calcula taxa agregada com eventos e denominadores completos', () => {
    const figures = descriptiveFigures(context, [{ group: 'BA', y: 10, denominator: 100 }, { group: 'BA', y: 20, denominator: 1000 },
      { group: 'SP', y: 30, denominator: 1000 }], { outcome: 'óbitos', group: 'UF', measure: 'rate', multiplier: 100000 });
    const rate = figures.find(({ figure_id }) => figure_id === 'group-outcome')!;
    expect(rate.series[0].data[0].y).toBeCloseTo(30 / 1100 * 100000, 10);
    expect(rate.series[0].data[0].n).toBe(2);
  });

  it('mantém ausência temporal e calcula comparações apenas para grupos com ambos os períodos', () => {
    const rows = [{ group: 'BA', time: '2020', y: 10 }, { group: 'BA', time: '2021', y: 0 }, { group: 'SP', time: '2021', y: 5 }];
    const figures = descriptiveFigures(context, rows, { outcome: 'casos', group: 'UF', time: 'ano', measure: 'sum' });
    const heatmap = figures.find(({ tipo_apexcharts }) => tipo_apexcharts === 'heatmap')!;
    expect(heatmap.series[1].data[0].y).toBeNull();
    expect(heatmap.series[0].data[1].y).toBe(0);
    const comparison = figures.find(({ tipo_apexcharts }) => tipo_apexcharts === 'dumbbell')!;
    expect(comparison.series[0].data).toEqual([{ x: 'BA', y: [10, 0] }]);
    expect(comparison.nota_metodologica).toMatch(/1 grupos sem ambos/);
  });

  it('identifica redução de pontos apenas na renderização de dispersão e conserva o N completo', () => {
    const figures = descriptiveFigures(context, Array.from({ length: 3000 }, (_, x) => ({ x, y: x % 17 })), { outcome: 'y', x: 'x' });
    const scatter = figures.find(({ tipo_apexcharts }) => tipo_apexcharts === 'scatter')!;
    expect(scatter.n).toBe(3000);
    expect(scatter.series[0].data).toHaveLength(2000);
    expect(scatter.nota_metodologica).toMatch(/2.000 de 3.000/);
  });

  it('exibe nomes de estados nos eixos, conserva seus códigos na base e formata ausências do tooltip', () => {
    const source = descriptiveFigures(context, [{ group: 'BA', y: 2 }, { group: 'SP', y: 3 }], { outcome: 'y', group: 'UF' });
    const options = apexOptions(source.find(({ figure_id }) => figure_id === 'group-outcome')!, 'id', 350);
    const axis = options.yaxis as unknown as { labels: { formatter: (value: string) => string } };
    expect(axis.labels.formatter('BA')).toBe('Bahia (BA)');
    expect(source.find(({ figure_id }) => figure_id === 'group-outcome')!.series[0].data[0].x).toBe('BA');
    const tooltip = options.tooltip?.y as { formatter: (value: number | null) => string };
    expect(tooltip.formatter(null)).toBe('—');
  });

  it('exporta retângulos de cinco números e pontos extremos no mesmo CSV com colunas alinhadas', () => {
    const figures = descriptiveFigures(context, [0, 1, 2, 3, 100].map((y) => ({ y })), { outcome: 'dias' });
    const csv = figureCsv(figures.find(({ tipo_apexcharts }) => tipo_apexcharts === 'boxPlot')!);
    const lines = csv.split('\r\n');
    expect(lines.every((line) => line.split(',').length === 9)).toBe(true);
  });

  it('oferece distribuições e comparações pareadas no teste t existente', () => {
    const figures = basicStatisticalFigures('t-student-paired', { mode: 'paired', g1: [1, 4, 5], g2: [2, 3, 6], labels: ['Antes', 'Depois'] });
    expect(figures[0].tipo_apexcharts).toBe('dumbbell');
    expect(figures.some(({ tipo_apexcharts }) => tipo_apexcharts === 'boxPlot')).toBe(true);
    expect(figures.every(({ descricao, exemplo }) => descricao && exemplo)).toBe(true);
  });

  it('produz diagnósticos somente quando há valores ajustados válidos', () => {
    expect(regressionDiagnosticFigures(context, [{ y: 1 }], 'y')).toEqual([]);
    expect(regressionDiagnosticFigures(context, [{ y: 1, fitted: .8, residual: .2 }, { y: 0, fitted: .2, residual: -.2 }], 'y'))
      .toHaveLength(3);
  });
});

// Geography must preserve denominators, zeroes and the cohort behind each map.
describe('mapa do Brasil nos resultados', () => {
  it('reconhece as UFs, calcula taxas ponderadas e separa zero de ausência', () => {
    const rows = [{ group: 'Bahia', y: 10, denominator: 100, time: '2020' },
      { group: '29', y: 20, denominator: 1000, time: '2021' },
      { group: 'SP', y: 0, denominator: 500, time: '2020' },
      { group: 'Total', y: 100, denominator: 200, time: '2020' }];
    const map = descriptiveFigures(context, rows, { outcome: 'óbitos', group: 'UF', time: 'Ano', measure: 'rate', multiplier: 100000 })
      .find(({ tipo_apexcharts }) => tipo_apexcharts === 'brazilMap')!;
    expect(map.n).toBe(3);
    expect(map.series[0].data).toHaveLength(27);
    expect(map.series[0].data.find(({ x }) => x === 'BA')?.y).toBeCloseTo(30 / 1100 * 100000);
    expect(map.series[0].data.find(({ x }) => x === 'SP')?.y).toBe(0);
    expect(map.series[0].data.find(({ x }) => x === 'AC')?.y).toBeNull();
    expect(map.series[1].name).toBe('2020');
    expect(map.series[1].data.find(({ x }) => x === 'BA')?.y).toBe(10000);
    expect(map.series[2].data.find(({ x }) => x === 'SP')?.y).toBeNull();
    expect(map.nota_metodologica).toContain('1 observações sem UF');
  });

  it('não transforma códigos numéricos de grupos arbitrários em estados', () => {
    expect(descriptiveFigures(context, [{ group: '29', y: 10 }, { group: '35', y: 20 }], { outcome: 'valor', group: 'Grupo' })
      .some(({ tipo_apexcharts }) => tipo_apexcharts === 'brazilMap')).toBe(false);
  });
});
