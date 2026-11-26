import type { FeatureCollection, Geometry } from 'geojson';
import { profileUfColumn, resolveBrazilianUf } from '@/geo/brazilianUf';
import { CONTINENTS, findWorldLocationColumn, resolveWorldLocation } from '@/geo/worldLocations';
import type { FigureDataset } from '../descriptiveChart';
import { detectFigureTimeColumn, normalizeFigureTimeLabel } from '../figureAutoDetect';
import { brazilMapFigure, worldFigures, type FigureContext, type StatisticalFigure } from '../statisticalFigures';

export function geographicResultFigures(figures: StatisticalFigure[], dataset?: FigureDataset): StatisticalFigure[] {
  const existing = figures.filter(({ tipo_apexcharts }) => tipo_apexcharts === 'brazilMap' || tipo_apexcharts === 'worldMap');
  if (!dataset?.rows.length) return existing;
  const columns = dataset.headers.map((name) => ({ name }));
  const uf = columns.findIndex(({ name }, index) => !!profileUfColumn(name, dataset.rows, index));
  const country = findWorldLocationColumn(columns, dataset.rows);
  const time = detectFigureTimeColumn(columns, dataset.rows);
  const context: FigureContext = { statistic: figures[0]?.estatistica_id ?? 'descritiva', source: dataset.name ?? 'Tabela da análise', version: dataset.version ?? '' };
  const result = [...existing];
  // If the test has no geographic indicator, show its actual sample by place.
  // Never choose an arbitrary numeric column or relabel a sample count as an outcome.
  if (uf >= 0 && !existing.some(({ tipo_apexcharts }) => tipo_apexcharts === 'brazilMap')) {
    const figure = brazilMapFigure(context, dataset.rows.map((row) => ({ y: 1, uf: row[uf], time: time ? normalizeFigureTimeLabel(row[time.index]) : undefined })),
      { outcome: 'observações', group: columns[uf].name, time: time?.name, measure: 'sum' });
    if (figure) result.push({ ...figure, titulo: 'Observações por estado', yLabel: 'Observações', unidade: 'Observações',
      nota_metodologica: `${dataset.scope ?? 'Linhas da tabela confirmada.'} Contagem das observações com UF reconhecida; não representa soma do desfecho.` });
  }
  if (country >= 0 && !existing.some(({ tipo_apexcharts }) => tipo_apexcharts === 'worldMap')) {
    const maps = worldFigures(context, dataset.rows.map((row) => ({ y: 1, country: row[country], time: time ? normalizeFigureTimeLabel(row[time.index]) : undefined })),
      { outcome: 'observações', group: columns[country].name, time: time?.name, measure: 'sum' });
    result.push(...maps.filter(({ tipo_apexcharts }) => tipo_apexcharts === 'worldMap').map((figure) => ({ ...figure,
      titulo: 'Observações por local', yLabel: 'Observações', unidade: 'Observações',
      nota_metodologica: `${dataset.scope ?? 'Linhas da tabela confirmada.'} Contagem das observações com país ou continente reconhecido; não representa soma do desfecho.` })));
  }
  return result;
}

export interface GeographicValue { key: string; label: string; value: number | null; n?: number }

export function geographicValues(figure: StatisticalFigure, period: string): GeographicValue[] {
  const series = figure.series.find(({ name }) => name === period) ?? figure.series[0];
  return (series?.data ?? []).flatMap((point) => {
    const value = typeof point.y === 'number' && Number.isFinite(point.y) ? point.y : null;
    if (figure.tipo_apexcharts === 'brazilMap') {
      const resolved = resolveBrazilianUf(String(point.x));
      return resolved.status === 'matched' ? [{ key: resolved.uf.sigla, label: resolved.uf.name, value, n: point.n }] : [];
    }
    const resolved = resolveWorldLocation(String(point.x));
    if (resolved.kind === 'country') return [{ key: resolved.country.iso3, label: resolved.country.name, value, n: point.n }];
    if (resolved.kind === 'continent') return [{ key: resolved.continent, label: CONTINENTS[resolved.continent] ?? String(point.x), value, n: point.n }];
    return [];
  });
}

/** Match the original Mneuma polygons to values already computed by the test. */
export function colorGeographicFeatures(base: FeatureCollection<Geometry>, values: GeographicValue[], level: 'uf' | 'country' | 'continent'): FeatureCollection<Geometry> {
  const index = new Map(values.map((value) => [value.key, value]));
  const observed = values.flatMap(({ value }) => value === null ? [] : [value]);
  const min = observed.reduce((a, b) => Math.min(a, b), Infinity);
  const max = observed.reduce((a, b) => Math.max(a, b), -Infinity);
  return { ...base, features: base.features.map((feature, id) => {
    const props = feature.properties ?? {};
    const location = level === 'uf' ? undefined : [props.iso, props.name_en, props.name].filter(Boolean).map((label) => resolveWorldLocation(String(label))).find((location) => location.kind === 'country');
    const key = level === 'uf' ? props.sigla : location?.kind === 'country' ? (level === 'continent' ? location.country.continent : location.country.iso3) : '';
    const entry = index.get(key);
    const hasData = entry?.value !== undefined && entry.value !== null;
    const t = hasData && max > min ? (entry!.value! - min) / (max - min) : .5;
    const color = hasData ? `rgb(${Math.round(70 + t * 97)},${Math.round(49 + t * 90)},${Math.round(118 + t * 132)})` : '#16151f';
    return { ...feature, id, properties: { ...props, key, anchor: props.label ?? null, label: entry?.label ?? props.name ?? '', value: entry?.value ?? null,
      n: entry?.n ?? null, hasData, color } };
  }) };
}

/** Same antimeridian rule as Mneuma's countryCamera. */
export function geographicBounds(geometry: Geometry): [number, number, number, number] | undefined {
  let west = Infinity, south = Infinity, east = -Infinity, north = -Infinity;
  const walk = (coordinates: unknown): void => {
    if (!Array.isArray(coordinates)) return;
    if (typeof coordinates[0] === 'number' && typeof coordinates[1] === 'number') {
      west = Math.min(west, coordinates[0]); east = Math.max(east, coordinates[0]);
      south = Math.min(south, coordinates[1]); north = Math.max(north, coordinates[1]);
    } else coordinates.forEach(walk);
  };
  if ('coordinates' in geometry) walk(geometry.coordinates);
  if (!Number.isFinite(west) || east - west > 180) return undefined;
  return [west, south, east, north];
}
