import { useEffect, useId, useMemo, useState } from 'react';
import { geoMercator, geoPath } from 'd3-geo';
import { feature, mesh } from 'topojson-client';
import type { Feature, FeatureCollection, Geometry, MultiLineString } from 'geojson';
import type { GeometryCollection, Topology } from 'topojson-specification';
import { loadMuniTopo } from '@/geo/loadGeoAsset';
import municipioNomeById from '@/geo/municipioNomeById.json';
import {
  aggregateTerritoryPoints,
  loadHealthRegionCatalog,
  territoryKeyForMunicipio,
  territoryLevelLabel,
  UF_SIGLA_BY_PREFIX,
  type HealthRegionCatalog,
  type TerritoryDisplayLevel,
} from '@/geo/territory/territory';
import { fmtNumber } from '@/shared/format';
import { resolveScaleColors, ufMapScale } from './BrazilUfFigure';
import type { HeatmapPaletteId, HeatmapScaleMode } from './mapGeoCrops';
import type { StatisticalFigure } from './statisticalFigures';

import { SelectMenu } from '@/components/ui/select-menu';
const UF_PREFIXES = Object.keys(UF_SIGLA_BY_PREFIX);
const NAMES = municipioNomeById as Record<string, string>;
const NAME_BY_CODE6 = new Map(Object.entries(NAMES).map(([code7, name]) => [code7.slice(0, 6), name]));
const WIDTH = 800;
const HEIGHT = 760;
const MISSING = '#e7eaf0';
const number = (value: number) => fmtNumber(value, Number.isInteger(value) ? 0 : 2);

interface UfLayer { prefix: string; topo: Topology; object: GeometryCollection; features: Feature<Geometry>[] }

let layersPromise: Promise<UfLayer[]> | undefined;
function loadAllLayers(): Promise<UfLayer[]> {
  layersPromise ??= Promise.all(UF_PREFIXES.map(async (prefix) => {
    const topo = await loadMuniTopo(prefix);
    const object = Object.values(topo.objects)[0] as GeometryCollection;
    const collection = feature(topo, object) as FeatureCollection;
    return { prefix, topo, object, features: collection.features };
  }));
  return layersPromise;
}

const code6Of = (feat: { properties?: unknown }) => String((feat.properties as { codarea?: string } | null)?.codarea ?? '').slice(0, 6);

/** Limites de quintis sem repetição (muitos zeros colapsam classes) e abaixo do máximo. */
export function quantileBreaks(values: number[], classes = 5): number[] {
  const sorted = [...values].sort((a, b) => a - b);
  const max = sorted.at(-1)!;
  const raw = Array.from({ length: classes - 1 }, (_, i) => {
    const position = (sorted.length - 1) * (i + 1) / classes;
    const low = Math.floor(position);
    return sorted[low]! + (sorted[Math.ceil(position)]! - sorted[low]!) * (position - low);
  });
  return [...new Set(raw)].filter((edge) => edge < max);
}

/** Rótulos das classes: a primeira inclui o limite (≤), as demais são intervalos abertos à esquerda. */
export function quantileLabels(min: number, breaks: number[], max: number, format: (value: number) => string): string[] {
  const edges = [min, ...breaks, max];
  return edges.slice(0, -1).map((low, i) => {
    const high = edges[i + 1]!;
    if (i === 0) return low === high ? format(low) : `${format(low)} a ${format(high)}`;
    return `> ${format(low)} a ${format(high)}`;
  });
}

export interface BrazilTerritoryFigureProps {
  figure: StatisticalFigure;
  color?: string;
  lowColor?: string;
  palette?: HeatmapPaletteId;
  gradientStops?: readonly string[];
  scaleMode?: HeatmapScaleMode;
  height: number;
}

export function BrazilTerritoryFigure({ figure, color, lowColor, palette, gradientStops, scaleMode, height }: BrazilTerritoryFigureProps) {
  const id = useId().replace(/[^a-zA-Z0-9]/g, '');
  const dataLevel = figure.territoryLevel ?? 'municipio';
  const categorical = Boolean(figure.categoricalLegend?.length);
  const levels: TerritoryDisplayLevel[] = categorical ? [dataLevel]
    : dataLevel === 'municipio' ? ['municipio', 'regiao-saude', 'macro-saude', 'uf'] : ['regiao-saude', 'macro-saude', 'uf'];
  const [level, setLevel] = useState<TerritoryDisplayLevel>(dataLevel);
  const [focus, setFocus] = useState('BR');
  const [period, setPeriod] = useState(0);
  const [classes, setClasses] = useState<'quintis' | 'continua'>('quintis');
  const [hovered, setHovered] = useState<{ key: string; code6: string } | null>(null);
  const [layers, setLayers] = useState<UfLayer[] | null>(null);
  const [catalog, setCatalog] = useState<HealthRegionCatalog | null>(null);
  const [error, setError] = useState('');

  useEffect(() => {
    let alive = true;
    Promise.all([loadAllLayers(), loadHealthRegionCatalog()])
      .then(([loaded, cat]) => { if (alive) { setLayers(loaded); setCatalog(cat); } })
      .catch((reason: unknown) => { if (alive) setError(reason instanceof Error ? reason.message : 'Malha municipal indisponível.'); });
    return () => { alive = false; };
  }, []);

  const series = figure.series[Math.min(period, figure.series.length - 1)]!;
  const values = useMemo(() => {
    const result = new Map<string, { value: number | null; n: number; color?: string; label?: string }>();
    if (!catalog) return result;
    if (categorical || level === dataLevel) {
      for (const point of series.data) {
        result.set(String(point.x), { value: typeof point.y === 'number' ? point.y : null, n: point.n ?? 0, color: point.color, label: point.label });
      }
      return result;
    }
    const aggregated = aggregateTerritoryPoints(
      series.data.map((point) => ({ code: String(point.x), sum: point.sum ?? (typeof point.y === 'number' ? point.y : 0), weight: point.weight ?? 1, n: point.n })),
      dataLevel, level, catalog, figure.territoryAggregate ?? { mode: 'ratio', scale: 1 },
    );
    for (const [key, entry] of aggregated) result.set(key, { value: entry.value, n: entry.n });
    return result;
  }, [catalog, categorical, dataLevel, figure.territoryAggregate, level, series]);

  const scaleColors = resolveScaleColors(color, lowColor, palette, gradientStops, scaleMode);
  const scale = useMemo(() => ufMapScale([...values.values()].map(({ value }) => value), scaleColors.high, scaleColors.low, scaleColors.stops, scaleColors.mode),
    [values, scaleColors.high, scaleColors.low, scaleColors.stops, scaleColors.mode]);
  const breaks = useMemo(() => {
    const finite = [...values.values()].map(({ value }) => value).filter((value): value is number => typeof value === 'number' && Number.isFinite(value));
    return finite.length >= 5 ? quantileBreaks(finite) : [];
  }, [values]);
  const colorFor = (value: number | null | undefined) => {
    if (typeof value !== 'number' || !Number.isFinite(value)) return MISSING;
    if (classes === 'quintis' && breaks.length) {
      const bucket = breaks.filter((edge) => value > edge).length;
      return scale.tint(breaks.length ? bucket / breaks.length : 0.6);
    }
    return scale.color(value);
  };

  const keyFor = (code6: string) => {
    if (!catalog) return undefined;
    if (dataLevel === 'regiao-saude' && (categorical || level === 'regiao-saude')) return catalog.municipios[code6];
    return territoryKeyForMunicipio(code6, level, catalog);
  };

  const geometry = useMemo(() => {
    if (!layers || !catalog) return null;
    const visible = focus === 'BR' ? layers : layers.filter(({ prefix }) => prefix === focus);
    const projection = geoMercator().fitExtent([[10, 10], [WIDTH - 10, HEIGHT - 10]],
      { type: 'FeatureCollection', features: visible.flatMap(({ features }) => features) } as FeatureCollection);
    const path = geoPath(projection);
    const borderKey = (feat: unknown) => {
      const code6 = code6Of(feat as { properties?: unknown });
      return level === 'municipio' ? code6 : territoryKeyForMunicipio(code6, level === 'uf' ? 'uf' : level, catalog);
    };
    return {
      municipalities: visible.flatMap(({ features }) => features.map((feat) => ({ code6: code6Of(feat), d: path(feat) ?? '' }))),
      inner: level === 'municipio' || level === 'uf' ? [] : visible.map(({ topo, object }) =>
        path(mesh(topo, object, (a, b) => a !== b && borderKey(a) !== borderKey(b)) as MultiLineString) ?? ''),
      outer: visible.map(({ topo, object }) => path(mesh(topo, object, (a, b) => a === b) as MultiLineString) ?? ''),
    };
  }, [catalog, focus, layers, level]);

  const describe = (key: string, code6: string) => {
    if (!catalog) return key;
    const displayLevel = categorical ? dataLevel : level;
    if (displayLevel === 'municipio') return `${NAME_BY_CODE6.get(code6) ?? code6} · ${UF_SIGLA_BY_PREFIX[code6.slice(0, 2)] ?? ''}`;
    if (displayLevel === 'regiao-saude') return `${catalog.regions[key]?.[0] ?? key} · Região de Saúde ${key}`;
    if (displayLevel === 'macro-saude') return `${catalog.macros[key] ?? key} · Macrorregião ${key}`;
    return key;
  };
  const active = hovered ? values.get(hovered.key) : undefined;
  const coverage = useMemo(() => [...values.values()].filter(({ value }) => typeof value === 'number').length, [values]);

  if (error) return <p role="alert" className="lacir-figure__error">{error}</p>;
  if (!geometry) return <p role="status" className="lacir-figure__loading">Carregando malha municipal…</p>;

  return <div className="lacir-uf-figure">
    <div className="lacir-world-controls">
      {levels.length > 1 && <label className="lacir-uf-period">Nível
        <SelectMenu aria-label="Nível territorial do mapa" value={level} onChange={(event) => { setLevel(event.target.value as TerritoryDisplayLevel); setHovered(null); }}>
          {levels.map((option) => <option key={option} value={option}>{territoryLevelLabel(option)}</option>)}
        </SelectMenu>
      </label>}
      <label className="lacir-uf-period">Recorte
        <SelectMenu aria-label="Recorte do mapa por estado" value={focus} onChange={(event) => { setFocus(event.target.value); setHovered(null); }}>
          <option value="BR">Brasil</option>
          {UF_PREFIXES.map((prefix) => <option key={prefix} value={prefix}>{UF_SIGLA_BY_PREFIX[prefix]}</option>)}
        </SelectMenu>
      </label>
      {!categorical && <label className="lacir-uf-period">Escala
        <SelectMenu aria-label="Escala de cores do mapa" value={classes} onChange={(event) => setClasses(event.target.value as 'quintis' | 'continua')}>
          <option value="quintis">Quintis</option><option value="continua">Contínua</option>
        </SelectMenu>
      </label>}
      {figure.series.length > 1 && <label className="lacir-uf-period">Período
        <SelectMenu aria-label="Período do mapa territorial" value={period} onChange={(event) => setPeriod(Number(event.target.value))}>
          {figure.series.map(({ name }, index) => <option key={index} value={index}>{name}</option>)}
        </SelectMenu>
      </label>}
    </div>
    <svg viewBox={`0 0 ${WIDTH} ${HEIGHT}`} width="100%" height={Math.max(220, height - 90)} role="img"
      aria-label={`${figure.titulo} · ${series.name} · ${territoryLevelLabel(categorical ? dataLevel : level)}`} xmlns="http://www.w3.org/2000/svg">
      <title>{figure.titulo} · {series.name}</title>
      <g onMouseLeave={() => setHovered(null)}>
        {geometry.municipalities.map(({ code6, d }) => {
          const key = keyFor(code6);
          const entry = key ? values.get(key) : undefined;
          const fill = categorical ? entry?.color ?? MISSING : colorFor(entry?.value);
          return <path key={code6} d={d} fill={fill} stroke={level === 'municipio' || categorical ? '#ffffff' : fill} strokeWidth={level === 'municipio' ? 0.25 : 0.4}
            onMouseEnter={() => key && setHovered({ key, code6 })} />;
        })}
      </g>
      <g fill="none" pointerEvents="none">
        {geometry.inner.map((d, i) => <path key={`in-${i}`} d={d} stroke="#ffffff" strokeWidth={0.9} />)}
        {geometry.outer.map((d, i) => <path key={`out-${i}`} d={d} stroke="#475569" strokeWidth={0.7} />)}
        {hovered && geometry.municipalities.filter(({ code6 }) => keyFor(code6) === hovered.key).map(({ code6, d }) =>
          <path key={`hl-${code6}`} d={d} stroke="#0f172a" strokeWidth={level === 'municipio' ? 1.2 : 0.5} />)}
      </g>
      <defs><linearGradient id={`terr-${id}`}>{[0, .25, .5, .75, 1].map((t) => <stop key={t} offset={`${t * 100}%`} stopColor={scale.tint(t)} />)}</linearGradient></defs>
    </svg>
    <div className="lacir-uf-readout" aria-live="polite">
      {hovered
        ? <><strong>{describe(hovered.key, hovered.code6)}</strong><span>{categorical ? active?.label ?? 'Sem dados'
          : typeof active?.value === 'number' ? number(active.value) : 'Sem dados'}{active?.n ? ` · N = ${active.n.toLocaleString('pt-BR')}` : ''}</span></>
        : <span>{coverage.toLocaleString('pt-BR')} unidades com dados · passe o mouse sobre o mapa</span>}
    </div>
    {categorical
      ? <ul className="lacir-territory-legend" aria-label="Legenda do mapa">
        {figure.categoricalLegend!.map(({ label, color: swatch }) => <li key={label}><i style={{ background: swatch }} />{label}</li>)}
      </ul>
      : classes === 'quintis' && breaks.length
        ? <ul className="lacir-territory-legend" aria-label="Classes do mapa por quintis">
          {quantileLabels(scale.min, breaks, scale.max, number).map((label, i) => <li key={i}><i style={{ background: scale.tint(i / breaks.length) }} />{label}</li>)}
          <li><i style={{ background: MISSING }} />Sem dados</li>
        </ul>
        : <div className="lacir-uf-legend" aria-label={`Escala do mapa: ${scale.empty ? 'sem valores' : `${number(scale.min)} a ${number(scale.max)}`}`}>
          <span>{number(scale.min)}</span><span className="lacir-uf-gradient" style={{ background: scale.gradientCss }} /><span>{number(scale.max)}</span>
          <span className="lacir-uf-missing"><i /> Sem dados</span>
        </div>}
    <p className="lacir-uf-unit">{figure.yLabel} · {territoryLevelLabel(categorical ? dataLevel : level)}</p>
  </div>;
}
