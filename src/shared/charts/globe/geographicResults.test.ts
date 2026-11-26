import { describe, expect, it } from 'vitest';
import type { FeatureCollection, Geometry } from 'geojson';
import { brazilMapFigure } from '../statisticalFigures';
import { colorGeographicFeatures, geographicBounds, geographicResultFigures, geographicValues } from './geographicResults';

describe('geografia dos resultados no globo', () => {
  it('usa a taxa já calculada pelo teste e mantém os períodos e denominadores', () => {
    const figure = brazilMapFigure({ statistic: 'teste', source: 'base', version: '1' }, [
      { uf: 'BA', y: 2, denominator: 100, time: '2020' },
      { uf: 'BA', y: 4, denominator: 300, time: '2021' },
      { uf: 'SP', y: 0, denominator: 100, time: '2020' },
    ], { outcome: 'casos', group: 'uf', time: 'ano', measure: 'rate', multiplier: 100000 })!;
    const result = geographicResultFigures([figure], { headers: ['uf', 'valor'], rows: [['BA', '999']], name: 'base' });
    expect(result).toEqual([figure]);
    expect(geographicValues(result[0], 'Todos os períodos').find(({ key }) => key === 'BA')?.value).toBe(1500);
    expect(geographicValues(result[0], '2020').find(({ key }) => key === 'BA')?.value).toBe(2000);
    expect(geographicValues(result[0], '2020').find(({ key }) => key === 'SP')?.value).toBe(0);
  });

  it('conta a amostra por local quando não existe indicador geográfico e não soma outra variável', () => {
    const [figure] = geographicResultFigures([], { headers: ['uf', 'ano', 'custo'], rows: [['BA', '2020', '1000'], ['29', '2021', '5000'], ['SP', '2020', '9000']], scope: 'Observações incluídas no modelo.' });
    expect(figure.yLabel).toBe('Observações');
    expect(figure.nota_metodologica).toContain('Observações incluídas no modelo.');
    expect(geographicValues(figure, 'Todos os períodos').find(({ key }) => key === 'BA')).toMatchObject({ value: 2, n: 2 });
    expect(geographicValues(figure, '2021').find(({ key }) => key === 'BA')?.value).toBe(1);
  });

  it('não interpreta identificadores numéricos comuns como localizações', () => {
    expect(geographicResultFigures([], { headers: ['id', 'idade'], rows: [['29', '35'], ['35', '45']] })).toEqual([]);
  });

  it('preserva zero, ausência e correspondência entre ISO e malha do Mneuma', () => {
    const base: FeatureCollection<Geometry> = { type: 'FeatureCollection', features: ['BR', 'AR', 'PT'].map((iso) => ({
      type: 'Feature', properties: { iso, name: iso, label: [-40, -10] }, geometry: { type: 'Polygon', coordinates: [[[0, 0], [1, 0], [0, 1], [0, 0]]] },
    })) };
    const result = colorGeographicFeatures(base, [{ key: 'BRA', label: 'Brasil', value: 0, n: 4 }, { key: 'ARG', label: 'Argentina', value: 10, n: 2 }], 'country');
    expect(result.features[0].properties).toMatchObject({ key: 'BRA', value: 0, hasData: true, n: 4, anchor: [-40, -10] });
    expect(result.features[2].properties).toMatchObject({ value: null, hasData: false });
    expect(result.features[0].properties?.color).not.toBe(result.features[2].properties?.color);
    expect(base.features[0].properties).not.toHaveProperty('hasData');
  });

  it('usa a regra original para limites de países que cruzam o antimeridiano', () => {
    expect(geographicBounds({ type: 'Polygon', coordinates: [[[-40, -20], [-30, 0], [-40, -20]]] })).toEqual([-40, -20, -30, 0]);
    expect(geographicBounds({ type: 'MultiPolygon', coordinates: [[[[-179, 0], [179, 1], [-179, 0]]]] })).toBeUndefined();
  });
});
