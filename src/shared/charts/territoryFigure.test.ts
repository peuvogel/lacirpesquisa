import { describe, expect, it } from 'vitest';
import { brazilTerritoryFigure, descriptiveFigures } from './statisticalFigures';

const context = { statistic: 'teste', source: 'Base', version: 'v1' };

describe('mapa territorial', () => {
  it('cria mapa municipal com numerador e denominador para reagregação', () => {
    const rows = [
      { y: 10, denominator: 1000, territory: '292740', territoryLevel: 'municipio' as const, time: '2023' },
      { y: 5, denominator: 1000, territory: '292740', territoryLevel: 'municipio' as const, time: '2024' },
      { y: 2, denominator: 500, territory: '280030', territoryLevel: 'municipio' as const, time: '2023' },
      { y: 1, denominator: 100, territory: '110001', territoryLevel: 'municipio' as const, time: '2023' },
    ];
    const map = brazilTerritoryFigure(context, rows, { outcome: 'casos', measure: 'rate', multiplier: 100000 })!;
    expect(map.tipo_apexcharts).toBe('brazilTerritoryMap');
    expect(map.territoryLevel).toBe('municipio');
    expect(map.territoryAggregate).toEqual({ mode: 'ratio', scale: 100000 });
    const all = map.series[0]!.data.find(({ x }) => x === '292740')!;
    expect(all).toMatchObject({ sum: 15, weight: 2000, y: 750 });
    expect(map.series.map(({ name })=> name)).toEqual(['Todos os períodos', '2023', '2024']);
  });

  it('reconhece Regiões de Saúde pelo grupo e entra nas figuras descritivas', () => {
    const rows = ['29001', '29002', '11005'].map((group, i) => ({ y: i + 1, group }));
    const figures = descriptiveFigures(context, rows, { outcome: 'cirurgias', group: 'cod_regiao_saude', measure: 'mean' });
    const map = figures.find(({ tipo_apexcharts }) => tipo_apexcharts === 'brazilTerritoryMap');
    expect(map?.territoryLevel).toBe('regiao-saude');
    expect(brazilTerritoryFigure(context, rows, { outcome: 'x', group: 'grupo' })).toBeUndefined();
  });
});

describe('classes por quintis do mapa', () => {
  it('não repete classes quando há muitos zeros e rotula sem ambiguidade', async () => {
    const { quantileBreaks, quantileLabels } = await import('./BrazilTerritoryFigure');
    const values = [0, 0, 0, 0, 0, 0, 0, 1, 2, 5, 9, 20];
    const breaks = quantileBreaks(values);
    expect(new Set(breaks).size).toBe(breaks.length);
    expect(breaks.every((edge) => edge < 20)).toBe(true);
    const labels = quantileLabels(0, breaks, 20, String);
    expect(labels[0]).toBe('0');
    expect(labels.at(-1)).toMatch(/^> .* a 20$/);
  });
});
