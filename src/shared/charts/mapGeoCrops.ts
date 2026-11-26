import { BRAZIL_UF_PATHS, BRAZIL_UF_VIEWBOX } from '@/routes/mapas/brazilUfPaths';
import { UF_LIST } from '@/routes/mapas/ufCodes';

export interface SvgBBox {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
}

export const BRAZIL_CROP_OPTIONS = [
  { id: 'all', label: 'Brasil inteiro' },
  { id: 'with-data', label: 'Somente UFs com dados' },
  { id: '1', label: 'Norte' },
  { id: '2', label: 'Nordeste' },
  { id: '3', label: 'Sudeste' },
  { id: '4', label: 'Sul' },
  { id: '5', label: 'Centro-Oeste' },
] as const;

export type BrazilCropId = (typeof BRAZIL_CROP_OPTIONS)[number]['id'];

export const UF_MACRO_BY_SIGLA: Record<string, string> = Object.fromEntries(
  UF_LIST.map((uf) => [uf.sigla, uf.ibgeCode[0]]),
);

export const DEFAULT_THERMAL_STOPS = ['#bbf7d0', '#fde047', '#fb923c', '#ef4444', '#7f1d1d'] as const;

export const HEATMAP_PALETTES = {
  default: { label: 'Padrão do gráfico', low: '', high: '', stops: [] as readonly string[] },
  thermal: {
    label: 'Térmico (Verde → Amarelo → Laranja → Vermelho escuro)',
    low: '#bbf7d0',
    high: '#7f1d1d',
    stops: ['#bbf7d0', '#fde047', '#fb923c', '#ef4444', '#7f1d1d'] as readonly string[],
  },
  spectrum: {
    label: 'Epidemiológico (Verde claro → Âmbar → Vermelho)',
    low: '#d1fae5',
    high: '#7f1d1d',
    stops: ['#d1fae5', '#bef264', '#facc15', '#f97316', '#dc2626', '#7f1d1d'] as readonly string[],
  },
  plasma: {
    label: 'Plasma científico (Azul → Magenta → Amarelo)',
    low: '#1e1b4b',
    high: '#fef08a',
    stops: ['#1e1b4b', '#6d28d9', '#db2777', '#f97316', '#fef08a'] as readonly string[],
  },
  teal: {
    label: 'LACIR Teal',
    low: '#e6f7f2',
    high: '#134e4a',
    stops: ['#e6f7f2', '#5eead4', '#0d9488', '#134e4a'] as readonly string[],
  },
  blue: {
    label: 'Azul oceano',
    low: '#eff6ff',
    high: '#1e3a8a',
    stops: ['#eff6ff', '#93c5fd', '#0284c7', '#1e3a8a'] as readonly string[],
  },
  amber: {
    label: 'Âmbar e coral',
    low: '#fff7ed',
    high: '#9a3412',
    stops: ['#fff7ed', '#fdba74', '#f97316', '#9a3412'] as readonly string[],
  },
  violet: {
    label: 'Violeta científico',
    low: '#f5f3ff',
    high: '#4c1d95',
    stops: ['#f5f3ff', '#ddd6fe', '#8b5cf6', '#4c1d95'] as readonly string[],
  },
  custom: {
    label: 'Gradiente personalizado',
    low: '#bbf7d0',
    high: '#7f1d1d',
    stops: ['#bbf7d0', '#fde047', '#fb923c', '#ef4444', '#7f1d1d'] as readonly string[],
  },
} as const;

export type HeatmapPaletteId = keyof typeof HEATMAP_PALETTES;
export type HeatmapScaleMode = 'gradient' | 'bands';

const HEX_COLOR_PATTERN = /^#[a-f\d]{6}$/i;

export function isValidHexColor(value: unknown): value is string {
  return typeof value === 'string' && HEX_COLOR_PATTERN.test(value);
}

export function parseHexRgb(hex: string | undefined, fallback: [number, number, number]): [number, number, number] {
  if (!isValidHexColor(hex)) return fallback;
  return [1, 3, 5].map((start) => parseInt(hex.slice(start, start + 2), 16)) as [number, number, number];
}

function rgbToHex(r: number, g: number, b: number): string {
  return `#${[r, g, b].map((channel) => Math.max(0, Math.min(255, Math.round(channel))).toString(16).padStart(2, '0')).join('')}`;
}

/**
 * Samples a color along an arbitrary ordered list of hex stops at position `t` in `[0, 1]`.
 * In `'bands'` mode `t` is quantized into discrete intervals matching the stop sequence.
 */
export function sampleGradientColor(
  stops: readonly string[],
  t: number,
  mode: HeatmapScaleMode = 'gradient',
): string {
  const validStops = stops.filter(isValidHexColor);
  if (!validStops.length) return '#0f766e';
  if (validStops.length === 1) return validStops[0]!;

  const clamped = Math.max(0, Math.min(1, t));
  let position = clamped;
  if (mode === 'bands') {
    const bandCount = Math.max(4, Math.min(8, validStops.length >= 4 ? validStops.length : 5));
    const bucket = Math.min(bandCount - 1, Math.floor(clamped * bandCount));
    position = bandCount === 1 ? 0 : bucket / (bandCount - 1);
  }

  const scaled = position * (validStops.length - 1);
  const index = Math.min(validStops.length - 2, Math.floor(scaled));
  const localT = scaled - index;
  const [r1, g1, b1] = parseHexRgb(validStops[index], [0, 143, 251]);
  const [r2, g2, b2] = parseHexRgb(validStops[index + 1], [15, 118, 110]);
  return rgbToHex(r1 + (r2 - r1) * localT, g1 + (g2 - g1) * localT, b1 + (b2 - b1) * localT);
}

/** Builds a CSS `linear-gradient(...)` string reflecting all active stops and scale mode. */
export function buildCssGradient(
  stops: readonly string[],
  mode: HeatmapScaleMode = 'gradient',
): string {
  const validStops = stops.filter(isValidHexColor);
  if (validStops.length === 0) return 'linear-gradient(90deg, #e6f7f2, #0f766e)';
  if (validStops.length === 1) return validStops[0]!;
  if (mode === 'bands') {
    const bandCount = Math.max(4, Math.min(8, validStops.length >= 4 ? validStops.length : 5));
    const parts = Array.from({ length: bandCount }, (_, idx) => {
      const start = ((idx / bandCount) * 100).toFixed(1);
      const end = (((idx + 1) / bandCount) * 100).toFixed(1);
      const hex = sampleGradientColor(validStops, bandCount === 1 ? 0 : idx / (bandCount - 1), 'gradient');
      return `${hex} ${start}%, ${hex} ${end}%`;
    });
    return `linear-gradient(90deg, ${parts.join(', ')})`;
  }
  return `linear-gradient(90deg, ${validStops.join(', ')})`;
}

export interface HeatmapScaleInput {
  heatmapScaleMode?: HeatmapScaleMode;
  heatmapPalette?: HeatmapPaletteId;
  heatmapGradientStops?: readonly string[];
  heatmapLowColor?: string;
  heatmapHighColor?: string;
  baseColor?: string;
}

export interface ResolvedHeatmapScale {
  mode: HeatmapScaleMode;
  stops: string[];
  low: string;
  high: string;
  customActive: boolean;
  cssGradient: string;
}

/** Resolves effective scale mode, color stops, and CSS legend gradient from style prefs. */
export function resolveHeatmapScale(input: HeatmapScaleInput): ResolvedHeatmapScale {
  const mode: HeatmapScaleMode = input.heatmapScaleMode ?? 'gradient';
  const preset = input.heatmapPalette && input.heatmapPalette !== 'default'
    ? HEATMAP_PALETTES[input.heatmapPalette]
    : undefined;
  const customStops = input.heatmapGradientStops?.filter(isValidHexColor) ?? [];

  let stops: string[] = [];
  if (customStops.length >= 2) {
    stops = [...customStops];
  } else if (isValidHexColor(input.heatmapLowColor) || isValidHexColor(input.heatmapHighColor)) {
    const fallbackLow = preset?.low || '#e6f7f2';
    const fallbackHigh = preset?.high || input.baseColor || '#0f766e';
    stops = [input.heatmapLowColor || fallbackLow, input.heatmapHighColor || fallbackHigh];
  } else if (preset && preset.stops.length >= 2) {
    stops = [...preset.stops];
  } else if (input.heatmapScaleMode === 'gradient') {
    stops = [...DEFAULT_THERMAL_STOPS];
  }

  const customActive = stops.length >= 2;
  const effectiveStops = customActive ? stops : [input.baseColor || '#008FFB'];

  return {
    mode,
    stops,
    low: stops[0] ?? '#e6f7f2',
    high: stops[stops.length - 1] ?? (input.baseColor || '#0f766e'),
    customActive,
    cssGradient: customActive
      ? buildCssGradient(effectiveStops, mode)
      : 'linear-gradient(90deg, #e0f2fe, #008ffb)',
  };
}

/** Builds fine-grained ApexCharts heatmap ranges across any multi-stop palette. */
/** Texto legível sobre um fundo hex: escuro nas cores claras (luminância relativa WCAG > 0,45), branco nas escuras. */
export function readableTextOn(hex: string): string {
  const m = /^#?([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(hex.trim());
  if (!m) return '#ffffff';
  const [r, g, b] = m.slice(1).map((c) => {
    const v = parseInt(c, 16) / 255;
    return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r! + 0.7152 * g! + 0.0722 * b! > 0.45 ? '#0f172a' : '#ffffff';
}

export function buildHeatmapColorRanges(
  values: readonly number[],
  stops: readonly string[],
  mode: HeatmapScaleMode = 'gradient',
): Array<{ from: number; to: number; color: string; name: string; foreColor: string }> {
  // A legenda do Apex usa `name`; sem ele escreve "0.0123 - 0.0456" (ponto decimal e casas demais).
  const num = (v: number) => v.toLocaleString('pt-BR', { maximumSignificantDigits: 3 });
  const finite = values.filter((v) => typeof v === 'number' && Number.isFinite(v));
  const validStops = stops.filter(isValidHexColor);
  if (!finite.length || validStops.length === 0) return [];

  const min = Math.min(...finite);
  const max = Math.max(...finite);
  if (min === max) {
    const color = sampleGradientColor(validStops, 0.5, mode);
    return [{ from: min, to: max, color, name: num(min), foreColor: readableTextOn(color) }];
  }

  const steps = mode === 'gradient'
    ? 24
    : Math.max(4, Math.min(8, validStops.length >= 4 ? validStops.length : 5));
  const span = max - min;

  return Array.from({ length: steps }, (_, i) => {
    const from = min + (span * i) / steps;
    const to = i === steps - 1 ? max + 1e-9 : min + (span * (i + 1)) / steps;
    const t = steps === 1 ? 0 : i / (steps - 1);
    const color = sampleGradientColor(validStops, t, 'gradient');
    return {
      from,
      to,
      color,
      name: `${num(from)}–${num(i === steps - 1 ? max : to)}`,
      foreColor: readableTextOn(color),
    };
  });
}

/**
 * Curated mainland continental frames inside the Natural Earth `0 0 960 470`
 * world projection, avoiding overseas territory / antimeridian stretch.
 */
export const WORLD_CONTINENT_VIEWBOXES: Record<string, string> = {
  all: '0 0 960 470',
  'South America': '192 222 204 224',
  'North America': '74 24 310 214',
  Europe: '422 44 198 130',
  Africa: '404 146 218 272',
  Asia: '536 70 326 238',
  Oceania: '724 220 226 220',
};

/** Parses SVG path commands (`M/m/L/l/H/h/V/v/Z`) and returns scaled coordinates bbox. */
export function parseSvgPathBBox(d: string, scaleX = 1, scaleY = 1): SvgBBox | null {
  const tokens = d.match(/[a-zA-Z]|[-+]?(?:\d+\.?\d*|\.\d+)(?:e[-+]?\d+)?/gi);
  if (!tokens?.length) return null;

  let index = 0;
  let cmd = '';
  let cx = 0;
  let cy = 0;
  let startX = 0;
  let startY = 0;
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;

  const recordPoint = (x: number, y: number) => {
    const px = x * scaleX;
    const py = y * scaleY;
    minX = Math.min(minX, px);
    maxX = Math.max(maxX, px);
    minY = Math.min(minY, py);
    maxY = Math.max(maxY, py);
  };

  const nextNum = () => Number(tokens[index++]);

  while (index < tokens.length) {
    if (/^[a-zA-Z]$/.test(tokens[index]!)) {
      cmd = tokens[index++]!;
    }
    if (cmd === 'Z' || cmd === 'z') {
      cx = startX;
      cy = startY;
      cmd = '';
      continue;
    }
    if (cmd === 'M') {
      cx = nextNum();
      cy = nextNum();
      startX = cx;
      startY = cy;
      recordPoint(cx, cy);
      cmd = 'L';
      continue;
    }
    if (cmd === 'm') {
      cx += nextNum();
      cy += nextNum();
      startX = cx;
      startY = cy;
      recordPoint(cx, cy);
      cmd = 'l';
      continue;
    }
    if (cmd === 'L') {
      cx = nextNum();
      cy = nextNum();
      recordPoint(cx, cy);
      continue;
    }
    if (cmd === 'l') {
      cx += nextNum();
      cy += nextNum();
      recordPoint(cx, cy);
      continue;
    }
    if (cmd === 'H') {
      cx = nextNum();
      recordPoint(cx, cy);
      continue;
    }
    if (cmd === 'h') {
      cx += nextNum();
      recordPoint(cx, cy);
      continue;
    }
    if (cmd === 'V') {
      cy = nextNum();
      recordPoint(cx, cy);
      continue;
    }
    if (cmd === 'v') {
      cy += nextNum();
      recordPoint(cx, cy);
      continue;
    }
    index++;
  }

  return Number.isFinite(minX) ? { minX, minY, maxX, maxY } : null;
}

const BRAZIL_UF_BBOXES = new Map<string, SvgBBox>(
  BRAZIL_UF_PATHS.flatMap(({ sigla, d }) => {
    const box = parseSvgPathBBox(d, 0.0001, -0.0001);
    return box ? [[sigla, box]] : [];
  }),
);

export function ufCentroid(sigla: string): { x: number; y: number } | null {
  const box = BRAZIL_UF_BBOXES.get(sigla);
  if (!box) return null;
  return { x: (box.minX + box.maxX) / 2, y: (box.minY + box.maxY) / 2 };
}

export function isUfInBrazilCrop(sigla: string, crop: string, activeSiglas?: ReadonlySet<string>): boolean {
  if (!crop || crop === 'all') return true;
  if (crop === 'with-data') return activeSiglas ? activeSiglas.has(sigla) : true;
  return UF_MACRO_BY_SIGLA[sigla] === crop;
}

export function computeBrazilCropViewBox(crop: string, activeSiglas?: ReadonlySet<string>): string {
  if (!crop || crop === 'all') return BRAZIL_UF_VIEWBOX;

  const targetSiglas = BRAZIL_UF_PATHS
    .map(({ sigla }) => sigla)
    .filter((sigla) => isUfInBrazilCrop(sigla, crop, activeSiglas));

  if (!targetSiglas.length) return BRAZIL_UF_VIEWBOX;

  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;

  for (const sigla of targetSiglas) {
    const box = BRAZIL_UF_BBOXES.get(sigla);
    if (!box) continue;
    minX = Math.min(minX, box.minX);
    minY = Math.min(minY, box.minY);
    maxX = Math.max(maxX, box.maxX);
    maxY = Math.max(maxY, box.maxY);
  }

  if (!Number.isFinite(minX)) return BRAZIL_UF_VIEWBOX;

  const width = Math.max(2, maxX - minX);
  const height = Math.max(2, maxY - minY);
  const padX = Math.max(0.8, width * 0.09);
  const padY = Math.max(0.8, height * 0.09);
  return `${(minX - padX).toFixed(3)} ${(minY - padY).toFixed(3)} ${(width + padX * 2).toFixed(3)} ${(height + padY * 2).toFixed(3)}`;
}

/**
 * Computes a tightly padded SVG viewBox around a single Brazilian state (`sigla`)
 * in the native `BRAZIL_UF_PATHS` coordinate space, falling back to `BRAZIL_UF_VIEWBOX`.
 */
export function computeUfZoomViewBox(sigla: string): string {
  const box = BRAZIL_UF_BBOXES.get(sigla.toUpperCase());
  if (!box) return BRAZIL_UF_VIEWBOX;
  const width = Math.max(0.8, box.maxX - box.minX);
  const height = Math.max(0.8, box.maxY - box.minY);
  const padX = Math.max(0.35, width * 0.14);
  const padY = Math.max(0.35, height * 0.14);
  return `${(box.minX - padX).toFixed(3)} ${(box.minY - padY).toFixed(3)} ${(width + padX * 2).toFixed(3)} ${(height + padY * 2).toFixed(3)}`;
}

export function computeWorldContinentViewBox(continent: string): string {
  return WORLD_CONTINENT_VIEWBOXES[continent] ?? WORLD_CONTINENT_VIEWBOXES.all;
}
