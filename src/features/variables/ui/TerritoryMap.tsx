/**
 * Globo do território em tempo real (mesma projeção do globo do projeto: globo de longe, plano ao aproximar).
 * Sem seleção, o globo gira devagar sobre o Brasil; parar de girar = arrastar, rolar ou escolher território.
 * Com seleção, a câmera voa até ela, na lógica do mapa do ranking do Mneuma: Brasil inclinado (pitch 36°), estado
 * focado a 40°, estados escolhidos "sobem" (extrusão animada por feature-state) e clique em estado mostra os
 * municípios clicáveis. Malhas locais (mundo 1:110m, estados e municípios), sem tiles externos.
 */
import { useEffect, useId, useMemo, useRef, useState, type ReactNode } from 'react';
import type { Feature, FeatureCollection, Geometry, Point, Position } from 'geojson';
import type { ExpressionSpecification, GeoJSONSource, Map as MlMap, MapMouseEvent } from 'maplibre-gl';
import { ArrowLeft, Compass, Map as MapIcon } from 'lucide-react';
import { Bandeira, BandeiraPais } from '@/components/icons/Bandeira';
import { SpinningGlobe } from '@/components/icons/SpinningGlobe';
import { feature as topoFeature } from 'topojson-client';
import type { GeometryCollection, Topology } from 'topojson-specification';
import { loadMuniTopo } from '@/geo/loadGeoAsset';
import { MACRORREGIOES, macrorregiaoDaUf, UF_CODIGO_IBGE, UF_NOMES, type ResolvedTerritory, type TerritoryModel } from '../territorySelection';
import { COUNTRY_BY_ISO3, ISO3_BY_ISO2 } from '../countries';
import type { MapVariableCoverage } from '../mapVariableCoverage';
import { loadSeats } from '../scriptGenerator';
import { loadTerritoryBoundaries } from '../territoryBoundaries';
import type { OutputLevel } from '../types';
import 'maplibre-gl/dist/maplibre-gl.css';

const ACCENT = '#209978';
const COVERAGE_COLOR = '#85dcc8';
const COUNTRY_ISO2 = [...ISO3_BY_ISO2.keys()];
// As mesmas 26 capitais e o DF do conector Vigitel, em códigos IBGE de 6 dígitos.
const CAPITAIS_IBGE = [
  '280030', '150140', '310620', '140010', '500270', '510340', '410690', '420540', '230440',
  '520870', '250750', '160030', '270430', '130260', '240810', '172100', '431490', '110020',
  '261160', '120040', '330455', '292740', '211130', '355030', '221100', '320530', '530010',
];
const BRAZIL_BOUNDS: [[number, number], [number, number]] = [[-74.2, -33.9], [-34.6, 5.4]];
const BRAZIL_PITCH = 36;
const STATE_PITCH = 40;
const FLY_MS = 1500;
const LIFT_MS = 520;
const LIFT_HEIGHT = 90_000;
const WORLD_VIEW = { center: [-50, -12] as [number, number], zoom: 1.65, pitch: 0, bearing: 0 };
/** Aproximação máxima: um município inteiro na tela. Mais do que isso só amplia a malha simplificada. */
const MAX_ZOOM = 10;
/** Globo (vertical-perspective) de longe e mapa plano (mercator) ao aproximar, como no globo dos resultados. */
const GLOBE_PROJECTION = { type: ['interpolate', ['linear'], ['zoom'], 1.9, 'vertical-perspective', 3.05, 'mercator'] };
/** Graus de longitude por segundo no giro automático (~1 volta a cada 6 min, bem devagar). */
const SPIN_DEG_PER_S = 1;
/** Depois de arrastar ou rolar, espera isto antes de voltar a girar (ms). */
const SPIN_RESUME_MS = 3500;
const easeOut = (t: number) => 1 - Math.pow(1 - t, 4);
const easeInOut = (t: number) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);

type Bounds = [[number, number], [number, number]];
/** Unidade sob o mouse, no nível de "Linhas da tabela por": município, Região de Saúde, Macro, UF, macrorregião ou território. */
type MapTip = { x: number; y: number; nome: string; tipo: 'mun' | 'rs' | 'ms' | 'uf' | 'mr' | 'br' | 'pais' | 'mundo'; codigo: string;
  /** Bandeira do país (ISO2), quando o mouse está num país. */
  iso2?: string;
  /** Município sob o mouse quando o nível é maior que o município. */
  sub?: string; municipios?: readonly string[]; ufs?: readonly string[] };
/** Níveis em que a dica precisa do município sob o mouse (camada invisível com os polígonos de todos os municípios). */
const NIVEIS_MUNICIPAIS = new Set<OutputLevel>(['municipio', 'registro', 'regiao-saude', 'macro-saude']);

function coverageStrength(count: number) {
  return count / (count + 4);
}

function setCoverageOutline(map: MlMap, layer: string, count: number, applies?: ExpressionSpecification) {
  const strength = coverageStrength(count);
  const opacity = count ? 0.28 + 0.65 * strength : 0;
  map.setPaintProperty(layer, 'line-opacity', applies && opacity ? ['case', applies, opacity, 0] : opacity);
  map.setPaintProperty(layer, 'line-width', 1 + 2 * strength);
}

function reducedMotion() {
  return typeof window !== 'undefined' && typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

export function webglAvailable() {
  if (typeof window === 'undefined' || typeof window.WebGLRenderingContext === 'undefined') return false;
  try {
    const canvas = document.createElement('canvas');
    const context = canvas.getContext('webgl2') || canvas.getContext('webgl');
    context?.getExtension('WEBGL_lose_context')?.loseContext();
    return Boolean(context);
  } catch { return false; }
}

function boundsOf(geometries: Geometry[]): Bounds | null {
  let minX = Infinity; let minY = Infinity; let maxX = -Infinity; let maxY = -Infinity;
  const visit = (coords: unknown): void => {
    if (Array.isArray(coords) && typeof coords[0] === 'number') {
      const [x, y] = coords as Position;
      if (x! < minX) minX = x!; if (x! > maxX) maxX = x!; if (y! < minY) minY = y!; if (y! > maxY) maxY = y!;
    } else if (Array.isArray(coords)) coords.forEach(visit);
  };
  for (const g of geometries) if ('coordinates' in g) visit(g.coordinates);
  return Number.isFinite(minX) ? [[minX, minY], [maxX, maxY]] : null;
}

let statesPromise: Promise<FeatureCollection<Geometry, { sigla: string; name: string }>> | undefined;
function loadStates() {
  statesPromise ??= fetch(`${import.meta.env.BASE_URL}geo/brazil-states.geojson`).then((r) => {
    if (!r.ok) throw new Error('malha dos estados indisponível');
    return r.json() as Promise<FeatureCollection<Geometry, { sigla: string; name: string }>>;
  }).catch((error) => { statesPromise = undefined; throw error; });
  return statesPromise;
}

type MaplibreModule = typeof import('maplibre-gl');

/**
 * O MapLibre vem de `vendor/` (dependência `file:`): no `vite` de desenvolvimento ele é servido como UMD sem
 * conversão, o import volta vazio e a biblioteca fica em `window.maplibregl`; no build, vem como `default`.
 * Aceita os três formatos (módulo ES, `default` e global).
 */
function resolveMaplibre(mod: unknown): MaplibreModule | null {
  const candidates = [mod, (mod as { default?: unknown } | null)?.default, (globalThis as { maplibregl?: unknown }).maplibregl];
  return (candidates.find((c) => typeof (c as { Map?: unknown } | null | undefined)?.Map === 'function') as MaplibreModule | undefined) ?? null;
}

let worldPromise: Promise<FeatureCollection> | undefined;
function loadWorld() {
  worldPromise ??= fetch(`${import.meta.env.BASE_URL}geo/world-countries-110m.geojson`).then((r) => {
    if (!r.ok) throw new Error('malha do mundo indisponível');
    return r.json() as Promise<FeatureCollection>;
  }).catch((error) => { worldPromise = undefined; throw error; });
  return worldPromise;
}

const muniCache = new Map<string, Feature<Geometry, { cod: string }>[]>();
async function loadMunicipios(uf: string): Promise<Feature<Geometry, { cod: string }>[]> {
  const cached = muniCache.get(uf);
  if (cached) return cached;
  const topo = await loadMuniTopo(UF_CODIGO_IBGE[uf]!) as Topology;
  const object = Object.values(topo.objects)[0] as GeometryCollection<{ codarea: string }>;
  const collection = topoFeature(topo, object) as unknown as FeatureCollection<Geometry, { codarea: string }>;
  const out = collection.features.map((f) => ({ type: 'Feature' as const, geometry: f.geometry, properties: { cod: String(f.properties.codarea).slice(0, 6) } }));
  muniCache.set(uf, out);
  return out;
}

/** Duração do esmaecer de cada unidade e quanto a onda leva para ir do centro do que mudou até a borda (ms). */
const FADE_MS = 720;
const SPREAD_MS = 560;
const easeOutCubic = (t: number) => 1 - Math.pow(1 - t, 3);
/** Mouse parado sobre o oceano por este tempo mostra "Mundo" (ms). */
const OCEANO_MS = 3000;

/**
 * Esmaece (feature-state numérico de 0 a 1) as unidades que entram ou saem da seleção, como uma onda que se espalha:
 * cada uma começa com um atraso proporcional à distância do centro do conjunto que mudou. Com movimento reduzido, muda
 * na hora.
 */
function createFade(map: MlMap, source: string, estado: string) {
  const atual = new Map<string, number>();
  const anims = new Map<string, { de: number; para: number; inicio: number }>();
  let raf = 0;
  const write = (id: string, v: number) => { try { map.setFeatureState({ source, id }, { [estado]: v }); } catch { /* fonte trocada */ } };
  const step = (agora: number) => {
    raf = 0;
    for (const [id, a] of anims) {
      if (agora < a.inicio) continue;
      const k = Math.min(1, (agora - a.inicio) / FADE_MS);
      const v = a.de + (a.para - a.de) * easeOutCubic(k);
      atual.set(id, v); write(id, v);
      if (k >= 1) anims.delete(id);
    }
    if (anims.size) raf = requestAnimationFrame(step);
  };
  return {
    set(alvos: ReadonlyMap<string, number>, centros: ReadonlyMap<string, [number, number]>) {
      const mudaram = [...alvos].filter(([id, v]) => (anims.get(id)?.para ?? atual.get(id) ?? 0) !== v);
      if (!mudaram.length) return;
      if (reducedMotion()) {
        for (const [id, v] of mudaram) { anims.delete(id); atual.set(id, v); write(id, v); }
        return;
      }
      const pontos = mudaram.map(([id]) => centros.get(id)).filter((p): p is [number, number] => Boolean(p));
      const origem = pontos.length ? [pontos.reduce((s, p) => s + p[0], 0) / pontos.length, pontos.reduce((s, p) => s + p[1], 0) / pontos.length] : null;
      const dist = (id: string) => { const c = centros.get(id); return c && origem ? Math.hypot(c[0] - origem[0], c[1] - origem[1]) : 0; };
      const maior = Math.max(1e-6, ...mudaram.map(([id]) => dist(id)));
      const agora = performance.now();
      for (const [id, v] of mudaram) anims.set(id, { de: atual.get(id) ?? 0, para: v, inicio: agora + (dist(id) / maior) * SPREAD_MS });
      if (!raf) raf = requestAnimationFrame(step);
    },
    dispose() { if (raf) cancelAnimationFrame(raf); },
  };
}

const centroDe = (b: Bounds): [number, number] => [(b[0][0] + b[1][0]) / 2, (b[0][1] + b[1][1]) / 2];

/** Anima o feature-state `lift` (0–1) de várias UFs ao mesmo tempo (mesma curva do mapRise do Mneuma). */
function createLift(map: MlMap, source: string) {
  const progress = new Map<string, number>();
  let goal = new Set<string>();
  let raf = 0; let last = 0;
  const write = (id: string, v: number) => { try { map.setFeatureState({ source, id }, { lift: easeInOut(v) }); } catch { /* fonte trocada */ } };
  const step = (now: number) => {
    raf = 0;
    const dt = last ? Math.min(64, now - last) : 16; last = now;
    let moving = false;
    for (const [id, p] of progress) {
      const target = goal.has(id) ? 1 : 0;
      const next = target > p ? Math.min(1, p + dt / LIFT_MS) : Math.max(0, p - dt / LIFT_MS);
      if (next !== p) { progress.set(id, next); write(id, next); }
      if (next === 0 && target === 0) progress.delete(id); else if (next !== target) moving = true;
    }
    if (moving) raf = requestAnimationFrame(step); else last = 0;
  };
  return {
    set(ids: Iterable<string>) {
      goal = new Set(ids);
      if (reducedMotion()) {
        for (const id of progress.keys()) write(id, 0);
        progress.clear();
        for (const id of goal) { progress.set(id, 1); write(id, 1); }
        return;
      }
      for (const id of goal) if (!progress.has(id)) progress.set(id, 0);
      if (!raf) raf = requestAnimationFrame(step);
    },
    dispose() { if (raf) cancelAnimationFrame(raf); },
  };
}

export interface TerritoryMapProps {
  model: TerritoryModel;
  resolved: ResolvedTerritory;
  nivel: OutputLevel;
  coverage: MapVariableCoverage;
  onToggleUf?: (uf: string) => void;
  onToggleMunicipio?: (code: string, selected: boolean) => void;
  /** Só mostra (ex.: estados e municípios presentes numa base na Estatística): clicar não inclui nem exclui. */
  readOnly?: boolean;
  /** Linhas extras do tooltip (ex.: registros e variáveis da base naquele lugar). */
  describe?: (tipo: 'uf' | 'mun' | 'pais', codigo: string) => ReactNode;
  /** Como chamar o que está destacado no tooltip ("escolhido", "na base"…). */
  selectedLabel?: string;
  /** Nome acessível da região do mapa. */
  label?: string;
  /** Países escolhidos (ISO3), destacados no globo; clicar num país o inclui ou tira. */
  paises?: string[];
  /**
   * Países com dado das variáveis do mundo no período (ex.: os que reportaram à OMS). null = sem tabela de cobertura
   * (todos contam). Só esses ganham o contorno de "tem variável aqui".
   */
  paisesComDado?: ReadonlySet<string> | null;
  onTogglePais?: (iso3: string) => void;
}

export function TerritoryMap({ model, resolved, nivel, coverage, onToggleUf, onToggleMunicipio, paises = [], paisesComDado = null, onTogglePais, readOnly = false, describe, selectedLabel = 'escolhido', label = 'Mapa do território selecionado' }: TerritoryMapProps) {
  const hintId = useId();
  const host = useRef<HTMLDivElement>(null);
  const mapRef = useRef<MlMap | null>(null);
  const liftRef = useRef<ReturnType<typeof createLift> | null>(null);
  /** Esmaecer suave (em onda) das UFs e dos municípios que entram ou saem da seleção. */
  const fadeUfRef = useRef<ReturnType<typeof createFade> | null>(null);
  const fadeMunRef = useRef<ReturnType<typeof createFade> | null>(null);
  const munCentros = useRef(new Map<string, [number, number]>());
  const ufBounds = useRef(new Map<string, Bounds>());
  /** Limites de cada país (ISO2), para a volta ao mundo quando entra uma variável internacional. */
  const countryCenters = useRef(new Map<string, [number, number]>());
  /** Volta ao mundo em andamento: pausa o giro automático. */
  const tourRef = useRef(false);
  /** Muda quando a volta ao mundo termina, para a câmera voltar ao território escolhido. */
  const [tourDone, setTourDone] = useState(0);
  const callbacks = useRef({ onToggleMunicipio, onTogglePais, selected: new Set<string>() });
  /** Nível atual para a dica do hover (o handler do mapa é criado uma vez só). */
  const nivelRef = useRef<OutputLevel>(nivel);
  nivelRef.current = nivel;
  // Municípios de cada Região de Saúde e de cada Macro (para destacar a unidade inteira no hover).
  const grupos = useMemo(() => {
    const rs = new Map<string, string[]>(); const ms = new Map<string, string[]>();
    for (const [code, m] of model.municipios) {
      rs.set(m.regiao, [...(rs.get(m.regiao) ?? []), code]);
      ms.set(m.macro, [...(ms.get(m.macro) ?? []), code]);
    }
    return { rs, ms };
  }, [model]);
  const gruposRef = useRef(grupos);
  gruposRef.current = grupos;
  const [ready, setReady] = useState(false);
  const [failed, setFailed] = useState(false);
  const [focusUf, setFocusUf] = useState<string | null>(null);
  const [tip, setTip] = useState<MapTip | null>(null);
  /** O globo gira só sem seleção e sem estado focado. */
  const spinRef = useRef({ enabled: true, kick: () => {} });
  /** Sem seleção: globo girando (false) ou Brasil enquadrado (true). */
  const [brasilView, setBrasilView] = useState(false);
  const hasSelection = resolved.ufs.length > 0;
  const showCapitais = coverage.capitais > 0;
  useEffect(() => { if (hasSelection) setBrasilView(false); }, [hasSelection]);
  const selected = useMemo(() => new Set(resolved.municipios), [resolved.municipios]);
  const paisesSet = useMemo(() => new Set(paises), [paises]);
  callbacks.current = { onToggleMunicipio, onTogglePais, selected };

  // Fração de municípios escolhidos por UF.
  const fractions = useMemo(() => {
    const total = new Map<string, number>(); const on = new Map<string, number>();
    for (const [code, m] of model.municipios) {
      total.set(m.uf, (total.get(m.uf) ?? 0) + 1);
      if (selected.has(code)) on.set(m.uf, (on.get(m.uf) ?? 0) + 1);
    }
    return new Map([...total].map(([uf, n]) => [uf, (on.get(uf) ?? 0) / n]));
  }, [model, selected]);

  useEffect(() => {
    if (!host.current || !webglAvailable()) { setFailed(true); return; }
    let disposed = false; let map: MlMap | null = null; let resize: ResizeObserver | null = null;
    let resumeTimer = 0;
    (async () => {
      try {
        const [mod, states, world] = await Promise.all([import('maplibre-gl'), loadStates(), loadWorld().catch(() => null)]);
        const maplibre = resolveMaplibre(mod);
        if (!maplibre) throw new Error('MapLibre não carregou');
        if (disposed || !host.current) return;
        for (const f of states.features) { const b = boundsOf([f.geometry]); if (b) ufBounds.current.set(f.properties.sigla, b); }
        for (const f of world?.features ?? []) {
          const b = boundsOf([f.geometry]);
          const iso = String((f.properties as { iso?: string } | null)?.iso ?? '');
          if (b && iso) countryCenters.current.set(iso, [(b[0][0] + b[1][0]) / 2, (b[0][1] + b[1][1]) / 2]);
        }
        map = new maplibre.Map({
          container: host.current, attributionControl: false, dragRotate: false, pitchWithRotate: false, maxPitch: 60, minZoom: 1.2, maxZoom: MAX_ZOOM,
          ...WORLD_VIEW,
          style: { version: 8, projection: GLOBE_PROJECTION as never, sources: {}, layers: [{ id: 'bg', type: 'background', paint: { 'background-color': '#060609' } }] },
        });
        map.on('error', (event) => { if (!disposed && /webgl/i.test(event.error?.message ?? '')) setFailed(true); });
        resize = new ResizeObserver(() => map?.resize());
        resize.observe(host.current);
        map.on('load', () => {
          if (!map) return;
          if (world) {
            map.addSource('world', { type: 'geojson', data: world, promoteId: 'iso' });
            map.addLayer({ id: 'world-fill', type: 'fill', source: 'world', paint: {
              'fill-color': ['case', ['boolean', ['feature-state', 'on'], false], '#1f6f5a', ['boolean', ['feature-state', 'hover'], false], '#1c1c26', '#121219'],
              'fill-opacity': 0.92 } });
            map.addLayer({ id: 'world-line', type: 'line', source: 'world', paint: { 'line-color': 'rgba(255,255,255,0.1)', 'line-width': 0.5 } });
          }
          map.addSource('uf', { type: 'geojson', data: states, promoteId: 'sigla' });
          map.addSource('mun', { type: 'geojson', data: { type: 'FeatureCollection', features: [] }, promoteId: 'cod' });
          map.addSource('brazil-boundaries', { type: 'geojson', data: { type: 'FeatureCollection', features: [] } });
          map.addLayer({ id: 'uf-fill', type: 'fill', source: 'uf', paint: {
            'fill-color': ['interpolate', ['linear'], ['coalesce', ['feature-state', 'fracv'], 0], 0, '#15151b', 0.0001, '#123a30', 1, ACCENT],
            'fill-opacity': ['case', ['boolean', ['feature-state', 'focus'], false], 0.35, 0.92] } });
          map.addLayer({ id: 'uf-extrude', type: 'fill-extrusion', source: 'uf', paint: {
            // Mesma cor da base: com altura 0 a extrusão ainda desenha o "teto" no chão, então só destaca quando sobe.
            'fill-extrusion-color': ['interpolate', ['linear'], ['coalesce', ['feature-state', 'fracv'], 0], 0, '#15151b', 0.0001, '#123a30', 1, ACCENT],
            'fill-extrusion-opacity': 0.9,
            'fill-extrusion-height': ['*', ['coalesce', ['feature-state', 'lift'], 0], LIFT_HEIGHT], 'fill-extrusion-base': 0 } });
          map.addLayer({ id: 'mun-fill', type: 'fill', source: 'mun', paint: {
            'fill-color': ['interpolate', ['linear'], ['coalesce', ['feature-state', 'onv'], 0], 0, '#1b1b22', 1, ACCENT],
            'fill-opacity': ['case', ['boolean', ['feature-state', 'hover'], false], 1, 0.88] } });
          // Todos os municípios, invisíveis: dizem que unidade está sob o mouse e acendem a Região/Macro inteira.
          map.addSource('units', { type: 'geojson', data: { type: 'FeatureCollection', features: [] }, promoteId: 'cod' });
          map.addLayer({ id: 'units-hit', type: 'fill', source: 'units', paint: {
            'fill-color': '#ffffff', 'fill-opacity': ['case', ['boolean', ['feature-state', 'hover'], false], 0.1, 0] } });
          map.addLayer({ id: 'uf-line', type: 'line', source: 'uf', paint: {
            'line-color': 'rgba(255,255,255,0.7)', 'line-opacity': ['case', ['boolean', ['feature-state', 'hover'], false], 1, 0],
            'line-width': 1.2 } });
          map.addLayer({ id: 'brazil-boundaries', type: 'line', source: 'brazil-boundaries',
            paint: { 'line-color': '#d1d8db', 'line-width': 0.85, 'line-opacity': 0.45 } });
          // O preenchimento continua mostrando o território escolhido. A abrangência é desenhada sobre ele.
          map.addLayer({ id: 'mun-variables', type: 'line', source: 'mun', minzoom: 4, paint: { 'line-color': COVERAGE_COLOR, 'line-opacity': 0 } });
          map.addLayer({ id: 'uf-variables', type: 'line', source: 'uf', paint: { 'line-color': COVERAGE_COLOR, 'line-opacity': 0 } });
          if (world) {
            map.addLayer({ id: 'country-variables', type: 'line', source: 'world', filter: ['in', ['get', 'iso'], ['literal', COUNTRY_ISO2]],
              paint: { 'line-color': COVERAGE_COLOR, 'line-opacity': 0 } });
            map.addLayer({ id: 'brazil-variables', type: 'line', source: 'world', filter: ['==', ['get', 'iso'], 'BR'],
              paint: { 'line-color': COVERAGE_COLOR, 'line-opacity': 0 } });
          }
          map.addSource('capitals', { type: 'geojson', data: { type: 'FeatureCollection', features: [] } });
          map.addLayer({ id: 'capital-variables', type: 'circle', source: 'capitals', paint: { 'circle-color': COVERAGE_COLOR, 'circle-opacity': 0 } });
          liftRef.current = createLift(map, 'uf');
          fadeUfRef.current = createFade(map, 'uf', 'fracv');
          fadeMunRef.current = createFade(map, 'mun', 'onv');
          let hoverUfs: string[] = []; let hoverMun: string | null = null; let hoverPais: string | null = null; let hoverUnits: string[] = [];
          const clearHover = () => {
            for (const uf of hoverUfs) map?.setFeatureState({ source: 'uf', id: uf }, { hover: false });
            if (hoverMun) map?.setFeatureState({ source: 'mun', id: hoverMun }, { hover: false });
            for (const cod of hoverUnits) map?.setFeatureState({ source: 'units', id: cod }, { hover: false });
            if (hoverPais && map?.getSource('world')) map.setFeatureState({ source: 'world', id: hoverPais }, { hover: false });
            hoverUfs = []; hoverMun = null; hoverPais = null; hoverUnits = [];
          };
          const acenderUfs = (ufs: string[]) => { hoverUfs = ufs; for (const uf of ufs) map?.setFeatureState({ source: 'uf', id: uf }, { hover: true }); };
          const acenderUnidades = (codes: readonly string[]) => { hoverUnits = [...codes]; for (const cod of codes) map?.setFeatureState({ source: 'units', id: cod }, { hover: true }); };
          /** Dica no nível escolhido a partir do município (ou da UF) sob o mouse. */
          const unidade = (point: MapMouseEvent['point'], cod: string | null, uf: string | null): Omit<MapTip, 'x' | 'y'> | null => {
            const nivelAtual = nivelRef.current === 'registro' ? 'municipio' : nivelRef.current;
            const m = cod ? model.municipios.get(cod) : undefined;
            const ufAqui = m?.uf ?? uf;
            const nomeMun = m ? `${m.nome} (${m.uf})` : cod ?? '';
            if (nivelAtual === 'municipio' && cod) return { nome: nomeMun, tipo: 'mun', codigo: cod, municipios: [cod] };
            if (nivelAtual === 'regiao-saude' && m) {
              return { nome: `Região de Saúde ${model.regioes.get(m.regiao)?.nome ?? m.regiao} (${m.uf})`, tipo: 'rs', codigo: m.regiao, sub: nomeMun, municipios: gruposRef.current.rs.get(m.regiao) ?? [cod!] };
            }
            if (nivelAtual === 'macro-saude' && m) {
              return { nome: `Macro de Saúde ${model.macros.get(m.macro)?.nome ?? m.macro} (${m.uf})`, tipo: 'ms', codigo: m.macro, sub: nomeMun, municipios: gruposRef.current.ms.get(m.macro) ?? [cod!] };
            }
            if (!ufAqui) return null;
            if (nivelAtual === 'macrorregiao') {
              const rotulo = macrorregiaoDaUf(ufAqui);
              return { nome: `Região ${rotulo}`, tipo: 'mr', codigo: rotulo, sub: m ? nomeMun : UF_NOMES[ufAqui], ufs: MACRORREGIOES.find((r) => r.rotulo === rotulo)?.ufs ?? [ufAqui] };
            }
            if (nivelAtual === 'brasil') return { nome: 'Total do território', tipo: 'br', codigo: 'BR', sub: m ? nomeMun : UF_NOMES[ufAqui], ufs: [ufAqui] };
            return { nome: UF_NOMES[ufAqui] ?? ufAqui, tipo: 'uf', codigo: ufAqui, sub: m && nivelAtual === 'uf' ? nomeMun : undefined, ufs: [ufAqui] };
          };
          /** País clicável do globo (fora do Brasil, com código ISO conhecido). */
          const paisEm = (point: MapMouseEvent['point']) => {
            if (!map?.getLayer('world-fill')) return null;
            const [f] = map.queryRenderedFeatures(point, { layers: ['world-fill'] });
            const iso2 = f ? String(f.properties?.iso ?? '') : '';
            const iso3 = ISO3_BY_ISO2.get(iso2);
            return iso3 && iso3 !== 'BRA' ? { iso2, iso3, nome: COUNTRY_BY_ISO3.get(iso3)?.nome ?? iso3 } : null;
          };
          // Mouse parado no oceano por um tempo: dica "Mundo" (o total mundial). Qualquer movimento cancela.
          let oceanoTimer = 0;
          const naSuperficie = (p: MapMouseEvent['point']) => {
            const t = (map as unknown as { transform?: { isPointOnMapSurface?: (pt: MapMouseEvent['point']) => boolean } }).transform;
            try { return t?.isPointOnMapSurface ? t.isPointOnMapSurface(p) : true; } catch { return true; }
          };
          map.on('mousemove', (event: MapMouseEvent) => {
            if (!map) return;
            window.clearTimeout(oceanoTimer);
            const [mun] = map.queryRenderedFeatures(event.point, { layers: ['mun-fill'] });
            const [unit] = mun ? [] : map.queryRenderedFeatures(event.point, { layers: ['units-hit'] });
            const [uf] = map.queryRenderedFeatures(event.point, { layers: ['uf-fill'] });
            clearHover();
            const cod = mun ? String(mun.properties?.cod) : unit ? String(unit.properties?.cod) : null;
            const info = cod || uf ? unidade(event.point, cod, uf ? String(uf.properties?.sigla) : null) : null;
            if (info) {
              if (mun) { hoverMun = cod; map.setFeatureState({ source: 'mun', id: cod! }, { hover: true }); }
              if (info.tipo === 'rs' || info.tipo === 'ms' || (info.tipo === 'mun' && !mun)) acenderUnidades(info.municipios ?? []);
              if (info.ufs) acenderUfs([...info.ufs]);
              setTip({ x: event.point.x, y: event.point.y, ...info });
            } else {
              const pais = paisEm(event.point);
              if (pais) {
                hoverPais = pais.iso2;
                map.setFeatureState({ source: 'world', id: hoverPais }, { hover: true });
                setTip({ x: event.point.x, y: event.point.y, nome: pais.nome, tipo: 'pais', codigo: pais.iso3, iso2: pais.iso2 });
              } else {
                setTip(null);
                const { x, y } = event.point;
                const sobreTerra = map.queryRenderedFeatures(event.point, { layers: map.getLayer('world-fill') ? ['world-fill'] : [] }).length > 0;
                if (!sobreTerra && naSuperficie(event.point)) {
                  oceanoTimer = window.setTimeout(() => setTip({ x, y, nome: 'Mundo', tipo: 'mundo', codigo: 'WLD' }), OCEANO_MS);
                }
              }
            }
            map.getCanvas().style.cursor = mun || unit || uf || hoverPais ? 'pointer' : '';
          });
          map.on('mouseout', () => { window.clearTimeout(oceanoTimer); clearHover(); setTip(null); });
          map.on('click', (event: MapMouseEvent) => {
            if (!map) return;
            const [mun] = map.queryRenderedFeatures(event.point, { layers: ['mun-fill'] });
            if (mun) {
              const code = String(mun.properties?.cod);
              callbacks.current.onToggleMunicipio?.(code, callbacks.current.selected.has(code));
              return;
            }
            const [uf] = map.queryRenderedFeatures(event.point, { layers: ['uf-fill'] });
            if (uf) { setFocusUf(String(uf.properties?.sigla)); return; }
            const pais = paisEm(event.point);
            if (pais) callbacks.current.onTogglePais?.(pais.iso3);
          });
          // Giro automático: cada passo é um easeTo linear de 1 s; o próximo começa no fim do anterior.
          let interacting = false;
          const spin = () => {
            if (!map || disposed || !spinRef.current.enabled || tourRef.current || interacting || reducedMotion() || map.getZoom() > 2.6) return;
            const c = map.getCenter();
            map.easeTo({ center: [c.lng - SPIN_DEG_PER_S, c.lat], duration: 1000, easing: (t) => t });
          };
          const pause = () => { interacting = true; window.clearTimeout(resumeTimer); };
          const resume = () => { window.clearTimeout(resumeTimer); resumeTimer = window.setTimeout(() => { interacting = false; spin(); }, SPIN_RESUME_MS); };
          map.on('mousedown', pause); map.on('touchstart', pause); map.on('mouseup', resume); map.on('touchend', resume);
          map.on('wheel', () => { pause(); resume(); });
          map.on('moveend', spin);
          spinRef.current.kick = spin;
          setReady(true);
          spin();
        });
        mapRef.current = map;
      } catch (error) {
        console.error('[TerritoryMap] o globo não iniciou:', error);
        if (!disposed) setFailed(true);
      }
    })();
    return () => { disposed = true; window.clearTimeout(resumeTimer); resize?.disconnect(); liftRef.current?.dispose(); fadeUfRef.current?.dispose(); fadeMunRef.current?.dispose(); map?.remove(); mapRef.current = null; };
  }, [model]);

  // Tempo real: cor das UFs, extrusão das UFs completas e municípios das UFs parciais/focada.
  useEffect(() => {
    const map = mapRef.current;
    if (!ready || !map) return;
    for (const [uf, frac] of fractions) map.setFeatureState({ source: 'uf', id: uf }, { frac, focus: uf === focusUf });
    // A cor acompanha a seleção esmaecendo, numa onda a partir do centro dos estados que mudaram.
    fadeUfRef.current?.set(fractions, new Map([...ufBounds.current].map(([uf, b]) => [uf, centroDe(b)])));
    liftRef.current?.set(nivel === 'uf' ? [...fractions].filter(([uf, frac]) => frac === 1 && uf !== focusUf).map(([uf]) => uf) : []);
    const ufsMun = [...new Set([...[...fractions].filter(([, f]) => f > 0 && f < 1).map(([uf]) => uf), ...(focusUf ? [focusUf] : [])])];
    let alive = true;
    Promise.all(ufsMun.map(loadMunicipios)).then((lists) => {
      if (!alive || !mapRef.current?.getSource('mun')) return;
      const features = lists.flat();
      (mapRef.current.getSource('mun') as GeoJSONSource).setData({ type: 'FeatureCollection', features });
      for (const f of features) {
        mapRef.current.setFeatureState({ source: 'mun', id: f.properties.cod }, { on: selected.has(f.properties.cod) });
        if (!munCentros.current.has(f.properties.cod)) { const b = boundsOf([f.geometry]); if (b) munCentros.current.set(f.properties.cod, centroDe(b)); }
      }
      // Região, Macro ou municípios marcados (ou desmarcados) acendem e apagam se espalhando a partir do centro.
      fadeMunRef.current?.set(new Map(features.map((f) => [f.properties.cod, selected.has(f.properties.cod) ? 1 : 0])), munCentros.current);
    }).catch(() => { /* malha municipal indisponível: fica só o nível UF */ });
    return () => { alive = false; };
  }, [ready, fractions, selected, focusUf, nivel]);

  useEffect(() => {
    const source = mapRef.current?.getSource<GeoJSONSource>('brazil-boundaries');
    if (!ready || !source) return;
    let active = true;
    void loadTerritoryBoundaries(model, nivel, selected).then((geometry) => {
      if (active) source.setData(geometry);
    }).catch(() => { /* o preenchimento e a seleção continuam disponíveis */ });
    return () => { active = false; };
  }, [ready, model, nivel, selected]);

  // Camada de unidades (todos os municípios) só nos níveis que precisam dela; nos outros, fica vazia.
  useEffect(() => {
    const source = mapRef.current?.getSource<GeoJSONSource>('units');
    if (!ready || !source) return;
    if (!NIVEIS_MUNICIPAIS.has(nivel)) { source.setData({ type: 'FeatureCollection', features: [] }); return; }
    let alive = true;
    Promise.all(model.ufs.map(loadMunicipios)).then((lists) => {
      if (alive) source.setData({ type: 'FeatureCollection', features: lists.flat() });
    }).catch(() => { /* sem a malha municipal, a dica fica no nível da UF */ });
    return () => { alive = false; };
  }, [ready, model, nivel]);

  // Países escolhidos acesos no globo.
  useEffect(() => {
    const map = mapRef.current;
    if (!ready || !map?.getSource('world')) return;
    for (const [iso2, iso3] of ISO3_BY_ISO2) map.setFeatureState({ source: 'world', id: iso2 }, { on: paisesSet.has(iso3), dado: paisesComDado ? paisesComDado.has(iso3) : true });
  }, [ready, paisesSet, paisesComDado]);

  useEffect(() => {
    const map = mapRef.current;
    if (!ready || !map) return;
    // O alcance dentro do Brasil acompanha o território, quando há seleção.
    setCoverageOutline(map, 'uf-variables', coverage.ufs, hasSelection ? ['>', ['number', ['feature-state', 'frac'], 0], 0] : undefined);
    setCoverageOutline(map, 'mun-variables', coverage.municipios, hasSelection ? ['boolean', ['feature-state', 'on'], false] : undefined);
    map.setLayoutProperty('uf-variables', 'visibility', nivel === 'uf' ? 'visible' : 'none');
    map.setLayoutProperty('mun-variables', 'visibility', nivel === 'municipio' || nivel === 'registro' ? 'visible' : 'none');
    const meshCoverage = nivel === 'uf' ? coverage.ufs
      : nivel === 'brasil' ? coverage.ufs + coverage.brasil : coverage.municipios;
    const strength = coverageStrength(meshCoverage);
    map.setPaintProperty('brazil-boundaries', 'line-color', strength ? COVERAGE_COLOR : '#d1d8db');
    map.setPaintProperty('brazil-boundaries', 'line-width', 0.55 + 1.35 * strength);
    map.setPaintProperty('brazil-boundaries', 'line-opacity', 0.38 + 0.45 * strength);
    if (map.getLayer('country-variables')) {
      // Contorno só onde há dado (ex.: país que reportou à OMS no período) e, com países escolhidos, só neles.
      const comDado: ExpressionSpecification = ['boolean', ['feature-state', 'dado'], true];
      setCoverageOutline(map, 'country-variables', coverage.paises, paisesSet.size ? ['all', comDado, ['boolean', ['feature-state', 'on'], false]] : comDado);
      setCoverageOutline(map, 'brazil-variables', nivel === 'brasil' && hasSelection ? 0 : coverage.brasil);
    }
    const capitalsStrength = coverageStrength(coverage.capitais);
    map.setPaintProperty('capital-variables', 'circle-opacity', showCapitais ? 0.65 + 0.3 * capitalsStrength : 0);
    map.setPaintProperty('capital-variables', 'circle-radius', 2.5 + 3 * capitalsStrength);

    // A atmosfera responde à seleção mesmo quando a escala consultada está fora da vista atual.
    const intensity = 0.1 * coverageStrength(coverage.total) + 0.12 * coverageStrength(coverage.mundo);
    map.setSky({ 'sky-color': '#060609', 'horizon-color': coverage.mundo ? '#398e83' : '#1d4a3e', 'fog-color': '#060609', 'sky-horizon-blend': 0.6,
      'horizon-fog-blend': 0.7, 'fog-ground-blend': 0.9, 'atmosphere-blend': ['interpolate', ['linear'], ['zoom'], 0, 0.35 + intensity, 2.5, 0.15 + intensity, 4, 0] });
  }, [ready, hasSelection, coverage, paisesSet.size, showCapitais, nivel]);

  useEffect(() => {
    const source = mapRef.current?.getSource<GeoJSONSource>('capitals');
    if (!ready || !source || !showCapitais) return;
    let active = true;
    void loadSeats().then((seats) => {
      if (!active) return;
      const features: Feature<Point>[] = CAPITAIS_IBGE.flatMap((code) => {
        const seat = seats[code];
        return seat ? [{ type: 'Feature', geometry: { type: 'Point', coordinates: [seat[1], seat[0]] }, properties: { code } }] : [];
      });
      source.setData({ type: 'FeatureCollection', features });
    }).catch(() => { /* pontos opcionais no mapa */ });
    return () => { active = false; };
  }, [ready, showCapitais]);

  // Câmera: segue a UF focada; senão, enquadra a seleção; sem nada escolhido, volta ao globo girando.
  useEffect(() => {
    const map = mapRef.current;
    if (!ready || !map) return;
    const duration = reducedMotion() ? 0 : FLY_MS;
    let target: Bounds | null = null;
    let pitch = BRAZIL_PITCH;
    if (focusUf) { target = ufBounds.current.get(focusUf) ?? null; pitch = STATE_PITCH; }
    else if (resolved.ufs.length) {
      const boxes = resolved.ufs.map((uf) => ufBounds.current.get(uf)).filter((b): b is Bounds => Boolean(b));
      if (boxes.length) target = [[Math.min(...boxes.map((b) => b[0][0])), Math.min(...boxes.map((b) => b[0][1]))], [Math.max(...boxes.map((b) => b[1][0])), Math.max(...boxes.map((b) => b[1][1]))]];
      if (resolved.ufs.length === 1) pitch = STATE_PITCH;
    }
    if (!target && brasilView) target = BRAZIL_BOUNDS;
    spinRef.current.enabled = !target;
    if (target) map.fitBounds(target, { padding: 36, pitch, duration, easing: easeOut, maxZoom: 8 });
    else if (map.getZoom() > 2.6 || map.getPitch() > 1) map.easeTo({ ...WORLD_VIEW, duration, easing: easeOut });
    else spinRef.current.kick();
  }, [ready, focusUf, resolved.ufs, brasilView, tourDone]);

  /*
   * Entrou variável internacional (ou país, havendo variável internacional): o globo se afasta e dá uma volta até os
   * países escolhidos (ou meia volta, quando são todos). Mexer no mapa interrompe; depois a câmera volta ao território.
   */
  const intl = coverage.paises + coverage.mundo;
  const previous = useRef({ intl, paises: paises.length });
  useEffect(() => {
    const antes = previous.current;
    previous.current = { intl, paises: paises.length };
    const map = mapRef.current;
    if (!ready || !map || !intl || (intl <= antes.intl && paises.length <= antes.paises) || reducedMotion()) return;
    const centros = paises.flatMap((iso3) => {
      const iso2 = [...ISO3_BY_ISO2].find(([, v]) => v === iso3)?.[0];
      const c = iso2 ? countryCenters.current.get(iso2) : undefined;
      return c ? [c] : [];
    });
    const alvo: [number, number] | null = centros.length
      ? [centros.reduce((s, c) => s + c[0], 0) / centros.length, centros.reduce((s, c) => s + c[1], 0) / centros.length] : null;
    const inicio = map.getCenter();
    const zoom0 = map.getZoom(); const pitch0 = map.getPitch(); const bearing0 = map.getBearing();
    // Sempre no sentido do giro automático (para oeste) e com pelo menos 120° de volta.
    let delta = alvo ? (((alvo[0] - inicio.lng) % 360) + 360) % 360 - 360 : -180;
    if (delta > -120) delta -= 360;
    const lat1 = alvo ? Math.max(-35, Math.min(45, alvo[1])) : 10;
    const zoom1 = Math.min(zoom0, 1.35);
    const DUR = 2800;
    let raf = 0; let start = 0; let cancelado = false;
    tourRef.current = true;
    const parar = () => { cancelado = true; };
    map.on('mousedown', parar); map.on('touchstart', parar); map.on('wheel', parar);
    const passo = (t: number) => {
      if (cancelado || !mapRef.current) { fim(); return; }
      if (!start) start = t;
      const k = Math.min(1, (t - start) / DUR);
      const e = easeInOut(k);
      // Afasta rápido no começo (primeiro terço) e gira o caminho todo.
      const z = zoom0 + (zoom1 - zoom0) * Math.min(1, k * 3);
      map.jumpTo({ center: [inicio.lng + delta * e, inicio.lat + (lat1 - inicio.lat) * e], zoom: z, pitch: pitch0 * (1 - Math.min(1, k * 3)), bearing: bearing0 * (1 - e) });
      if (k < 1) raf = requestAnimationFrame(passo); else fim();
    };
    let voltarTimer = 0;
    const fim = () => {
      map.off('mousedown', parar); map.off('touchstart', parar); map.off('wheel', parar);
      tourRef.current = false;
      // Mostra o mundo por um instante e só então devolve a câmera ao território (ou ao giro).
      voltarTimer = window.setTimeout(() => setTourDone((n) => n + 1), cancelado ? 0 : 2400);
    };
    raf = requestAnimationFrame(passo);
    return () => { cancelAnimationFrame(raf); window.clearTimeout(voltarTimer); map.off('mousedown', parar); map.off('touchstart', parar); map.off('wheel', parar); tourRef.current = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready, intl, paises.length]);

  const focusFrac = focusUf ? fractions.get(focusUf) ?? 0 : 0;
  let tipCoverage = 0;
  let tipSelected = false;
  if (tip?.tipo === 'uf' || tip?.tipo === 'mr' || tip?.tipo === 'br') {
    const fracs = (tip.ufs ?? [tip.codigo]).map((uf) => fractions.get(uf) ?? 0);
    tipSelected = tip.tipo !== 'br' && fracs.every((f) => f === 1);
    if (!hasSelection || fracs.some((f) => f > 0)) tipCoverage = tip.tipo === 'br' ? coverage.ufs + coverage.brasil : coverage.ufs;
  } else if (tip?.tipo === 'mun' || tip?.tipo === 'rs' || tip?.tipo === 'ms') {
    const codes = tip.municipios ?? [tip.codigo];
    tipSelected = codes.every((c) => selected.has(c));
    if (!hasSelection || codes.some((c) => selected.has(c))) tipCoverage = coverage.municipios;
  } else if (tip?.tipo === 'mundo') {
    tipCoverage = coverage.mundo;
  } else if (tip?.tipo === 'pais') {
    tipSelected = paisesSet.has(tip.codigo);
    if ((!paisesSet.size || tipSelected) && (!paisesComDado || paisesComDado.has(tip.codigo))) tipCoverage = coverage.paises;
  }
  return <div className="relative overflow-hidden rounded-2xl border border-white/[0.06] bg-[#07070a]" role="region" aria-label={label} aria-describedby={hintId}>
    <p id={hintId} className="sr-only">Os contornos em verde-claro indicam o recorte geográfico das variáveis selecionadas. Os pontos indicam as capitais do Vigitel.</p>
    <p className="sr-only" aria-live="polite">{resolved.municipios.length} municípios no mapa{resolved.ufs.length ? `, em ${resolved.ufs.map((uf) => UF_NOMES[uf]).join(', ')}` : ''}.</p>
    <div ref={host} className="h-[360px] w-full sm:h-[460px] lg:h-[560px]" aria-hidden="true" />
    {failed && <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 p-6 text-center text-[12.5px] text-white/55">
      <MapIcon aria-hidden className="size-5 text-white/35" />
      Globo 3D indisponível neste navegador (WebGL desligado). A seleção pelos campos ao lado continua funcionando.
    </div>}
    {!failed && <>
      {focusUf ? <div className="absolute right-3 top-3 flex max-w-[calc(100%_-_8rem)] flex-col items-end gap-2">
        <div className="flex flex-wrap justify-end gap-1.5">
          <button type="button" onClick={() => setFocusUf(null)} className="inline-flex items-center gap-1 rounded-full border border-white/[0.1] bg-black/70 px-3 py-1 text-[12px] text-white/80 backdrop-blur hover:text-white focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-white/40">
            <ArrowLeft aria-hidden className="size-3" /> Brasil
          </button>
          {!readOnly && onToggleUf && <button type="button" onClick={() => onToggleUf(focusUf)} className="rounded-full border border-white/[0.1] bg-black/70 px-3 py-1 text-[12px] text-white/90 backdrop-blur hover:border-white/30 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-white/40">
            {focusFrac === 1 ? `Remover ${UF_NOMES[focusUf]}` : `Incluir ${UF_NOMES[focusUf]} inteiro`}
          </button>}
        </div>
        <p className="rounded-xl bg-black/60 px-2.5 py-1 text-[11px] text-white/55 backdrop-blur">{readOnly ? `Em verde, os municípios ${selectedLabel}.` : 'Clique nos municípios para incluir ou excluir.'}</p>
      </div> : <>
        <p className="pointer-events-none absolute right-3 top-3 max-w-[50%] rounded-xl bg-black/60 px-2.5 py-1 text-right text-[11px] text-white/55 backdrop-blur">{readOnly ? 'Arraste para girar · clique num estado para ver os municípios' : 'Arraste para girar · clique num estado para aproximar ou num país para escolhê-lo'}</p>
        {!hasSelection && <button type="button" aria-label={brasilView ? 'Voltar ao globo' : 'Centralizar no Brasil'} onClick={() => setBrasilView((v) => !v)}
          className="absolute bottom-2 right-2 grid size-9 place-items-center rounded-full text-white/55 outline-none transition-colors hover:bg-white/[0.07] hover:text-white focus-visible:ring-1 focus-visible:ring-white/40">
          <Compass aria-hidden className="size-4" />
        </button>}
      </>}
      {tip && <div className="pointer-events-none absolute z-10 -translate-x-1/2 -translate-y-[130%] whitespace-nowrap rounded-lg border border-white/[0.1] bg-black/85 px-2.5 py-1 text-[12px] text-white shadow-xl" style={{ left: tip.x, top: tip.y }}>
        <span className="inline-flex items-center gap-1.5">
          {tip.tipo === 'mundo' ? <SpinningGlobe size={12} /> : tip.tipo === 'pais' ? <BandeiraPais iso2={tip.iso2 ?? ''} /> : <Bandeira sigla={tip.tipo === 'br' || tip.tipo === 'mr' ? 'BR' : tip.ufs?.length === 1 ? tip.ufs[0]! : (tip.municipios?.length ? model.municipios.get(tip.municipios[0]!)?.uf ?? '' : '')} />}
          {tip.nome}{tipSelected ? ` · ${selectedLabel}` : ''}
        </span>
        {tip.sub && <span className="block text-[11px] text-white/55">{tip.sub}</span>}
        {describe && (tip.tipo === 'uf' || tip.tipo === 'mun' || tip.tipo === 'pais') ? describe(tip.tipo, tip.codigo)
          : tipCoverage > 0 && <span className="block text-[11px] text-white/65">{tipCoverage} {tipCoverage === 1 ? 'variável selecionada' : 'variáveis selecionadas'} neste recorte</span>}
      </div>}
    </>}
  </div>;
}
