import { lazy, Suspense, useEffect, useMemo, useRef, useState } from 'react';
import type { FeatureCollection, Geometry } from 'geojson';
import type { GeoJSONSource, Map as MlMap } from 'maplibre-gl';
import { Download, Globe2, Minus, Plus, RotateCcw, Search } from 'lucide-react';
import { AnalysisInfo } from '@/shared/info/AnalysisInfo';
import { fmtNumber } from '@/shared/format';
import { BrazilUfFigure } from '../BrazilUfFigure';
import type { StatisticalFigure } from '../statisticalFigures';
import { colorGeographicFeatures, geographicBounds, geographicValues, type GeographicValue } from './geographicResults';
import { createFeatureLift, type FeatureLift } from './mapRise';
import { easeOut, MAP_MS } from './mapMotion';
import 'maplibre-gl/dist/maplibre-gl.css';
import './geographicGlobe.css';

import { SelectMenu } from '@/components/ui/select-menu';
const WorldCountryFigure = lazy(() => import('../WorldCountryFigure').then((module) => ({ default: module.WorldCountryFigure })));
// The camera, globe-to-plane transition, atmosphere and hover come from Mneuma's map.
const WORLD_CAMERA = { center: [-30, 6] as [number, number], zoom: 1.75, pitch: 0, bearing: 0 };
const globeProjection = { type: ['interpolate', ['linear'], ['zoom'], 1.9, 'vertical-perspective', 3.05, 'mercator'] };
const showValue = (value: number | null | undefined) => value == null ? 'Sem dados' : fmtNumber(value, Number.isInteger(value) ? 0 : 2);
let geography: Promise<{ countries: FeatureCollection<Geometry>; states: FeatureCollection<Geometry> }> | undefined;
function loadGeography() {
  return geography ??= Promise.all(['world-countries-110m.geojson', 'brazil-states.geojson'].map(async (file) => {
    const response = await fetch(`${import.meta.env.BASE_URL}geo/${file}`);
    if (!response.ok) throw new Error('Não foi possível carregar a malha do globo.');
    return await response.json() as FeatureCollection<Geometry>;
  })).then(([countries, states]) => ({ countries, states })).catch((error) => { geography = undefined; throw error; });
}

export function GeographicGlobe({ figures }: { figures: StatisticalFigure[] }) {
  const [figureId, setFigureId] = useState(figures[0]?.figure_id);
  const figure = figures.find(({ figure_id }) => figure_id === figureId) ?? figures[0];
  const [period, setPeriod] = useState('');
  const activePeriod = figure.series.some(({ name }) => name === period) ? period : figure.series[0]?.name ?? '';
  const [query, setQuery] = useState('');
  const [selectedKey, setSelectedKey] = useState<string>();
  const [tip, setTip] = useState<{ x: number; y: number; label: string; value: number | null }>();
  const [ready, setReady] = useState(false);
  const [failed, setFailed] = useState(false);
  const [fullscreen, setFullscreen] = useState(false);
  const host = useRef<HTMLDivElement>(null);
  const card = useRef<HTMLElement>(null);
  const mapRef = useRef<MlMap | undefined>(undefined);
  const polygons = useRef<{ countries: FeatureCollection<Geometry>; states: FeatureCollection<Geometry> } | undefined>(undefined);
  const lifts = useRef<Record<string, FeatureLift>>({});
  const values = useMemo(() => geographicValues(figure, activePeriod), [figure, activePeriod]);
  const current = useRef({ figure, values });
  current.current = { figure, values };
  const selected = values.find(({ key }) => key === selectedKey);
  const filtered = values.filter(({ label, key }) => `${label} ${key}`.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().includes(query.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()))
    .sort((a, b) => (b.value ?? -Infinity) - (a.value ?? -Infinity) || a.label.localeCompare(b.label, 'pt-BR'));

  const updateData = () => {
    const map = mapRef.current; const base = polygons.current;
    if (!map || !base || !map.getSource('result-world')) return;
    const { figure, values } = current.current;
    const uf = figure.tipo_apexcharts === 'brazilMap';
    (map.getSource('result-world') as GeoJSONSource).setData(colorGeographicFeatures(base.countries, uf ? [] : values, figure.mapLevel === 'continent' ? 'continent' : 'country'));
    (map.getSource('result-uf') as GeoJSONSource).setData(colorGeographicFeatures(base.states, uf ? values : [], 'uf'));
    for (const layer of ['result-uf-fill', 'result-uf-line', 'result-uf-hover']) map.setLayoutProperty(layer, 'visibility', uf ? 'visible' : 'none');
    Object.values(lifts.current).forEach((lift) => lift.reset());
    setTip(undefined);
  };
  const updateDataRef = useRef(updateData); updateDataRef.current = updateData;

  const focusValue = (value: GeographicValue) => {
    setSelectedKey(value.key);
    const map = mapRef.current; const base = polygons.current;
    if (!map || !base) return;
    const uf = current.current.figure.tipo_apexcharts === 'brazilMap';
    const collection = colorGeographicFeatures(uf ? base.states : base.countries, current.current.values, uf ? 'uf' : figure.mapLevel === 'continent' ? 'continent' : 'country');
    const shape = collection.features.find((feature) => feature.properties?.key === value.key);
    if (!shape) return;
    const bounds = geographicBounds(shape.geometry);
    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (bounds) map.fitBounds(bounds, { padding: 60, maxZoom: uf ? 6 : 5, duration: reduced ? 0 : 900, easing: easeOut, pitch: 0, bearing: 0 });
    else if (Array.isArray(shape.properties?.anchor)) map.flyTo({ center: shape.properties.anchor as [number, number], zoom: 2.3, duration: reduced ? 0 : 900 });
  };
  const focusRef = useRef(focusValue); focusRef.current = focusValue;

  useEffect(() => {
    let disposed = false; let resize: ResizeObserver | undefined;
    let map: MlMap | undefined;
    if (typeof WebGLRenderingContext === 'undefined' && typeof WebGL2RenderingContext === 'undefined') { setFailed(true); return; }
    void (async () => {
      try {
        const [{ default: maplibre }, base] = await Promise.all([import('maplibre-gl'), loadGeography()]);
        if (disposed || !host.current) return;
        polygons.current = base;
        map = new maplibre.Map({ container: host.current, style: { version: 8, projection: globeProjection as never,
          sources: {}, layers: [{ id: 'background', type: 'background', paint: { 'background-color': '#060609' } }] },
          ...WORLD_CAMERA, minZoom: .6, maxZoom: 8, attributionControl: false, renderWorldCopies: false,
          canvasContextAttributes: { preserveDrawingBuffer: true },
        });
        mapRef.current = map;
        map.getCanvas().setAttribute('aria-label', 'Globo interativo dos resultados');
        map.on('error', (event) => { if (!disposed && /webgl/i.test(event.error?.message ?? '')) setFailed(true); });
        map.on('load', () => {
          if (disposed || !map) return;
          try { map.setSky({ 'sky-color': '#060609', 'horizon-color': '#3a2a70', 'fog-color': '#060609', 'sky-horizon-blend': .6,
            'horizon-fog-blend': .7, 'fog-ground-blend': .9, 'atmosphere-blend': ['interpolate', ['linear'], ['zoom'], 0, .35, 2.5, .15, 4, 0] } as never); } catch { /* optional atmosphere */ }
          for (const [source, data] of [['result-world', base.countries], ['result-uf', base.states]] as const) {
            map.addSource(source, { type: 'geojson', data });
            map.addLayer({ id: `${source}-fill`, type: 'fill', source, paint: { 'fill-color': ['coalesce', ['get', 'color'], '#16151f'], 'fill-opacity': .88 } });
            map.addLayer({ id: `${source}-line`, type: 'line', source, paint: { 'line-color': '#7a708e', 'line-width': .6, 'line-opacity': .55 } });
            map.addLayer({ id: `${source}-hover`, type: 'line', source, paint: { 'line-color': '#fafafa', 'line-width': 1.5,
              'line-blur': .3, 'line-opacity': ['number', ['feature-state', 'rise'], 0] } });
            lifts.current[source] = createFeatureLift(map, source, { key: 'rise', ms: MAP_MS.rise, reduce: () => window.matchMedia('(prefers-reduced-motion: reduce)').matches });
          }
          updateDataRef.current(); setReady(true);
          const locate = (point: { x: number; y: number }) => {
            if (!map) return;
            const layers = current.current.figure.tipo_apexcharts === 'brazilMap' ? ['result-uf-fill', 'result-world-fill'] : ['result-world-fill'];
            return map.queryRenderedFeatures([point.x, point.y], { layers })[0];
          };
          map.on('mousemove', (event) => {
            const feature = locate(event.point);
            const source = feature?.source;
            for (const [id, lift] of Object.entries(lifts.current)) lift.set(id === source && feature?.id !== undefined ? feature.id : null);
            if (!feature || !map) { setTip(undefined); if (map) map.getCanvas().style.cursor = ''; return; }
            const props = feature.properties ?? {};
            map.getCanvas().style.cursor = props.hasData ? 'pointer' : 'grab';
            setTip({ x: event.point.x, y: event.point.y, label: props.label, value: props.hasData ? Number(props.value) : null });
          });
          map.on('mouseout', () => { setTip(undefined); Object.values(lifts.current).forEach((lift) => lift.set(null)); });
          map.on('click', (event) => {
            const key = locate(event.point)?.properties?.key;
            const value = current.current.values.find((value) => value.key === key);
            if (value) focusRef.current(value);
          });
        });
        resize = new ResizeObserver(() => map?.resize()); resize.observe(host.current);
      } catch { if (!disposed) setFailed(true); }
    })();
    return () => { disposed = true; resize?.disconnect(); Object.values(lifts.current).forEach((lift) => lift.dispose()); lifts.current = {}; map?.remove(); mapRef.current = undefined; };
  }, []);

  useEffect(() => { if (ready) updateData(); setSelectedKey(undefined); }, [figure, activePeriod, ready]);
  useEffect(() => {
    const onFullscreen = () => { setFullscreen(document.fullscreenElement === card.current); mapRef.current?.resize(); };
    document.addEventListener('fullscreenchange', onFullscreen);
    return () => document.removeEventListener('fullscreenchange', onFullscreen);
  }, []);

  return <section ref={card} className="lacir-geographic-globe" aria-label="Explorar resultados por localização">
    <header className="lacir-globe-header">
      <div><span className="lacir-globe-eyebrow"><Globe2 size={13} aria-hidden /> Explorar por localização</span>
        <div className="lacir-globe-title"><h3>{figure.titulo}</h3><AnalysisInfo title="Globo dos resultados" detail="Explore os locais da análise. A cor representa o indicador selecionado; locais sem dados permanecem escuros."
          note={figure.nota_metodologica} /></div></div>
      <div className="lacir-globe-tools">
        {figures.length > 1 && <SelectMenu aria-label="Indicador geográfico" value={figure.figure_id} onChange={(event) => { setFigureId(event.target.value); setPeriod(''); }}>
          {figures.map((item) => <option key={item.figure_id} value={item.figure_id}>{item.titulo}</option>)}
        </SelectMenu>}
        {figure.series.length > 1 && <SelectMenu aria-label="Período do globo" value={activePeriod} onChange={(event) => setPeriod(event.target.value)}>
          {figure.series.map(({ name }) => <option key={name}>{name}</option>)}
        </SelectMenu>}
        <button type="button" disabled={!ready || failed} aria-label="Baixar imagem do globo" onClick={() => {
          const map = mapRef.current; if (!map) return;
          const link = document.createElement('a'); link.download = 'lacir-globo-resultados.png'; link.href = map.getCanvas().toDataURL('image/png'); link.click();
        }}><Download size={15} aria-hidden /></button>
        <button type="button" onClick={() => { if (fullscreen) void document.exitFullscreen?.(); else void card.current?.requestFullscreen?.(); }}>{fullscreen ? 'Reduzir' : 'Ampliar'}</button>
      </div>
    </header>
    <div className="lacir-globe-layout">
      <div className="lacir-globe-view">
        <div ref={host} className="lacir-globe-canvas" />
        {!ready && !failed && <p className="lacir-globe-loading" role="status">Preparando globo…</p>}
        {failed && <div className="lacir-globe-fallback"><p>Visualização em mapa</p>
          {figure.tipo_apexcharts === 'brazilMap' ? <BrazilUfFigure figure={figure} height={420} /> : <Suspense fallback={<p>Carregando mapa…</p>}><WorldCountryFigure figure={figure} height={420} /></Suspense>}
        </div>}
        {!failed && <>
          <div className="lacir-globe-camera">
            <button type="button" aria-label="Ver globo completo" disabled={!ready} onClick={() => { mapRef.current?.flyTo({ ...WORLD_CAMERA, duration: 900, easing: easeOut }); setSelectedKey(undefined); }}><Globe2 size={14} aria-hidden /> Mundo</button>
            <button type="button" disabled={!ready} onClick={() => mapRef.current?.fitBounds([-74, -34, -34, 6], { padding: 42, duration: 900, easing: easeOut, pitch: 0, bearing: 0 })}>Brasil</button>
          </div>
          <div className="lacir-globe-zoom">
            <button type="button" aria-label="Aproximar globo" disabled={!ready} onClick={() => mapRef.current?.zoomIn()}><Plus size={17} aria-hidden /></button>
            <button type="button" aria-label="Afastar globo" disabled={!ready} onClick={() => mapRef.current?.zoomOut()}><Minus size={17} aria-hidden /></button>
            <button type="button" aria-label="Restaurar câmera do globo" disabled={!ready} onClick={() => mapRef.current?.flyTo({ ...WORLD_CAMERA, duration: 700, easing: easeOut })}><RotateCcw size={15} aria-hidden /></button>
          </div>
          {tip && <div className="lacir-globe-tooltip" style={{ left: Math.max(8, Math.min(tip.x + 14, (host.current?.clientWidth ?? 600) - 180)), top: Math.max(12, tip.y - 65) }}><strong>{tip.label}</strong><span>{showValue(tip.value)}</span></div>}
          <p className="lacir-globe-gesture">Arraste para girar · Role para aproximar · Clique em um território</p>
          <div className="lacir-globe-legend"><span>Menor</span><span aria-hidden /><span>Maior</span><small>Escuro: sem dados</small></div>
        </>}
      </div>
      <aside className="lacir-globe-locations" aria-label="Locais dos resultados">
        <div className="lacir-globe-selection" aria-live="polite"><span>{selected?.label ?? figure.yLabel}</span>
          <strong>{selected ? showValue(selected.value) : `${values.filter(({ value }) => value !== null).length} locais`}</strong>
          <small>{selected ? `${figure.yLabel}${selected.n !== undefined ? ` · ${selected.n.toLocaleString('pt-BR')} observações` : ''}` : activePeriod}</small>
        </div>
        <label className="lacir-globe-search"><Search size={14} aria-hidden /><input aria-label="Buscar local no globo" placeholder="Buscar local…" value={query} onChange={(event) => setQuery(event.target.value)} /></label>
        <div className="lacir-globe-location-list">
          {filtered.map((item) => <button type="button" key={item.key} aria-pressed={selectedKey === item.key} onClick={() => focusValue(item)}><span>{item.label}</span><strong>{showValue(item.value)}</strong></button>)}
          {!filtered.length && <p>Nenhum local encontrado.</p>}
        </div>
      </aside>
    </div>
    <footer className="lacir-globe-footer"><span>{figure.yLabel} · {activePeriod}</span><span>{figure.fonte} · Natural Earth</span></footer>
  </section>;
}
