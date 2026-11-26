import { expect, it } from 'vitest';
import { loadTerritoryBoundaries } from './territoryBoundaries';
import { loadTerritoryModel } from './territorySelection';

it('desenha as divisões geográficas e delimita o total do território escolhido', async () => {
  const model = await loadTerritoryModel();
  const levels = ['municipio', 'regiao-saude', 'macro-saude', 'uf', 'macrorregiao', 'brasil'] as const;
  const national = await Promise.all(levels.map((level) => loadTerritoryBoundaries(model, level, new Set())));
  const points = (data: (typeof national)[number]) => data.features.flatMap((feature) => feature.geometry.coordinates.flat());
  const lengths = national.map((layer) => points(layer).length);
  expect(lengths).toEqual([...new Set(lengths)].sort((a, b) => b - a));
  expect(lengths.at(-1)).toBeGreaterThan(0);
  const aracaju = points(await loadTerritoryBoundaries(model, 'brasil', new Set(['280030'])));
  expect(aracaju.length).toBeGreaterThan(2);
  expect(aracaju.every(([lon, lat]) => lon! > -38 && lon! < -36 && lat! > -12 && lat! < -10)).toBe(true);
});
