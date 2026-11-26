import { describe, expect, it } from 'vitest';
import { applyFigureAppearance, figurePreferenceKey, invertFigureAxes, isAxisFlippableFigure, readFigureAppearance, serializableFigureAppearance } from './figureAppearance';
import { descriptiveFigures } from './statisticalFigures';
import { apexOptions, niceCeil } from './ApexFigure';
import { isSerializableVisualPreferences } from '@/shared/session/sessionStorage';
import { ufMapScale } from './BrazilUfFigure';

const source = descriptiveFigures({ statistic: 'modelo', source: 'base.csv', version: 'original' },
  [{ y: 10, group: 'BA' }, { y: 20, group: 'SP' }], { outcome: 'valor', group: 'UF' })
  .find(({ figure_id }) => figure_id === 'group-outcome')!;

describe('edição visual independente dos resultados', () => {
  it('salva linhas com campos opcionais na sessão real, sem rejeitar valores undefined', () => {
    const style = serializableFigureAppearance({ title: 'Título', guides: [{ id: 'linha', label: 'Referência', kind: 'line', axis: 'y', from: '10', to: undefined, opacity: 1, color: '#775dd0', dashed: true }] });
    expect(isSerializableVisualPreferences({ [figurePreferenceKey(source)]: style })).toBe(true);
    expect(style.guides?.[0].from).toBe('10');
    expect(Object.hasOwn(style.guides![0], 'to')).toBe(false);
  });
  it('edita título, categorias, eixos, cores e barras sem alterar valores e dados originais', () => {
    const original = JSON.stringify(source);
    const style = readFigureAppearance({ title: 'Comparação', axisX: 'Indicador', axisY: 'Estado', colors: ['#123456'],
      categoryLabels: ['Bahia', 'São Paulo'], datasetLabels: ['Medida'], height: 9000, barThickness: 24 });
    const edited = applyFigureAppearance(source, style);
    expect(edited.titulo).toBe('Comparação');
    expect(edited.series[0].data.map(({ x, y }) => [x, y])).toEqual([['Bahia', 10], ['São Paulo', 20]]);
    expect(edited.series[0].name).toBe('Medida');
    expect(edited.xLabel).toBe('Estado');
    expect(style.height).toBe(900);
    const options = apexOptions(edited, 'teste', 400, style);
    expect(options.colors).toEqual(['#123456']);
    expect(options.plotOptions?.bar?.barHeight).toBe('24');
    expect(JSON.stringify(source)).toBe(original);
    expect(figurePreferenceKey(edited)).toBe(figurePreferenceKey(source));
    expect(figurePreferenceKey({ ...source, data_version: 'outra-base' })).not.toBe(figurePreferenceKey(source));
  });

  it('preserva e valida modo gradiente multicolorido e stops personalizados em readFigureAppearance', () => {
    const parsed = readFigureAppearance({
      heatmapScaleMode: 'gradient',
      heatmapPalette: 'thermal',
      heatmapGradientStops: ['#bbf7d0', '#fde047', '#fb923c', '#ef4444', '#7f1d1d', 'invalido'],
    });
    expect(parsed.heatmapScaleMode).toBe('gradient');
    expect(parsed.heatmapPalette).toBe('thermal');
    expect(parsed.heatmapGradientStops).toEqual(['#bbf7d0', '#fde047', '#fb923c', '#ef4444', '#7f1d1d']);
    expect(isSerializableVisualPreferences({ [figurePreferenceKey(source)]: parsed })).toBe(true);
  });
  it('a legenda do mapa de calor de p usa vírgula decimal', () => {
    const options = apexOptions({ ...source, tipo_apexcharts: 'heatmap', heatmapPValues: true } as typeof source, 'p', 320, {});
    const ranges = options.plotOptions?.heatmap?.colorScale?.ranges ?? [];
    expect(ranges.map((r) => r.name)).toEqual(['p < 0,001', '0,001–0,01', '0,01–0,05', '≥ 0,05']);
  });

  it('arredonda o limite do eixo para um número redondo', () => {
    expect([0.0123, 0.9, 1, 7.3, 28.06, 101, 1400, 0].map(niceCeil)).toEqual([0.015, 1, 1, 8, 30, 150, 1500, 0]);
  });

  it('persiste os valores acima das barras e reserva espaço para os rótulos externos', () => {
    const style = readFigureAppearance({ showDataLabels: true, dataLabelPosition: 'top' });
    expect(style.dataLabelPosition).toBe('top');
    const vertical = apexOptions({ ...source, horizontal: false }, 'labels', 320, style);
    expect(vertical.plotOptions?.bar?.dataLabels?.position).toBe('top');
    expect(vertical.dataLabels?.offsetY).toBeLessThan(0);
    expect(vertical.grid?.padding?.top).toBeGreaterThan(4);
    const horizontal = apexOptions({ ...source, horizontal: true }, 'labels', 320, style);
    expect(horizontal.dataLabels?.offsetX).toBeGreaterThan(0);
    // O Apex prende o rótulo dentro da área do gráfico: a folga no eixo de valores tira o número de cima da maior barra.
    for (const options of [vertical, horizontal]) {
      const axis = options.yaxis as { max?: (max: number) => number; min?: (min: number) => number };
      expect(axis.max?.(24.4)).toBe(30);
      expect(axis.min?.(0)).toBe(0);
    }
    const inside = apexOptions({ ...source, horizontal: true }, 'labels', 320, readFigureAppearance({ showDataLabels: true, dataLabelPosition: 'center' }));
    expect((inside.yaxis as { max?: unknown }).max).toBeUndefined();
    expect(readFigureAppearance({ dataLabelPosition: 'invalid' }).dataLabelPosition).toBeUndefined();
  });

  it('distingue zero de falta de dados no mapa e permite uma paleta personalizada', () => {
    const scale = ufMapScale([0, 10, null], '#123456');
    expect(scale.color(0)).not.toBe(scale.color(null));
    expect(scale.color(10)).not.toBe(scale.color(0));
    expect(scale.color(undefined)).toBe(scale.color(null));
    expect(scale.min).toBe(0);
    expect(scale.max).toBe(10);
    expect(ufMapScale([null]).empty).toBe(true);
  });

  it('permite inverter eixos X e Y em gráficos de barras sem alterar dados subjacentes', () => {
    expect(isAxisFlippableFigure(source)).toBe(true);
    const parsed = readFigureAppearance({ flipAxes: true });
    expect(parsed.flipAxes).toBe(true);
    const flipped = applyFigureAppearance(source, parsed);
    expect(flipped.horizontal).toBe(!source.horizontal);
    const options = apexOptions(flipped, 'flip-test', 320, parsed);
    expect(options.plotOptions?.bar?.horizontal).toBe(Boolean(flipped.horizontal));
    expect(options.xaxis?.title?.text).toBe(flipped.horizontal ? flipped.yLabel : 'Estado (UF)');
    expect(options.yaxis && !Array.isArray(options.yaxis) ? options.yaxis.title?.text : undefined).toBe(
      flipped.horizontal ? 'Estado (UF)' : flipped.yLabel,
    );
  });

  it('mantém uma linha no mesmo valor dos dados ao inverter os eixos e restaurar a orientação', () => {
    const style = { guides: [{ id: 'limit', label: 'Limite', kind: 'line' as const, axis: 'y' as const, from: '20', color: '#ffffff', dashed: true, opacity: 1 }] };
    const flipped = invertFigureAxes(style);
    expect(flipped.flipAxes).toBe(true);
    expect(flipped.guides?.[0]).toMatchObject({ axis: 'x', from: '20' });
    const restored = invertFigureAxes(flipped);
    expect(restored.flipAxes).toBe(false);
    expect(restored.guides).toEqual(style.guides);
    expect(style.guides[0].axis).toBe('y');
  });
});
