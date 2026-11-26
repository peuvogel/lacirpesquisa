import { useEffect, useId, useMemo, useState } from 'react';
import { BRAZIL_UF_PATHS } from '@/routes/mapas/brazilUfPaths';
import { UF_LIST } from '@/routes/mapas/ufCodes';
import { fmtNumber } from '@/shared/format';
import {
  BRAZIL_CROP_OPTIONS,
  buildCssGradient,
  computeBrazilCropViewBox,
  isUfInBrazilCrop,
  parseHexRgb,
  resolveHeatmapScale,
  sampleGradientColor,
  ufCentroid,
  type HeatmapPaletteId,
  type HeatmapScaleMode,
} from './mapGeoCrops';
import type { StatisticalFigure } from './statisticalFigures';

import { SelectMenu } from '@/components/ui/select-menu';
const names = new Map(UF_LIST.map(({ sigla, name }) => [sigla, name]));
const number = (value: number) => fmtNumber(value, Number.isInteger(value) ? 0 : 2);

export function resolveScaleColors(
  color?: string,
  lowColor?: string,
  palette?: HeatmapPaletteId,
  gradientStops?: readonly string[],
  scaleMode?: HeatmapScaleMode,
): { high: string; low?: string; stops: string[]; mode: HeatmapScaleMode } {
  const resolved = resolveHeatmapScale({
    heatmapScaleMode: scaleMode,
    heatmapPalette: palette,
    heatmapGradientStops: gradientStops,
    heatmapLowColor: lowColor,
    heatmapHighColor: color,
    baseColor: color,
  });
  return {
    high: resolved.customActive ? resolved.high : (color || '#008FFB'),
    low: resolved.customActive ? resolved.low : undefined,
    stops: resolved.stops,
    mode: resolved.mode,
  };
}

export function ufMapScale(
  values: Array<number | number[] | null>,
  color = '#008FFB',
  lowColor?: string,
  stops?: readonly string[],
  mode: HeatmapScaleMode = 'gradient',
) {
  const finite = values.filter((value): value is number => typeof value === 'number' && Number.isFinite(value));
  const min = finite.length ? Math.min(...finite) : 0;
  const max = finite.length ? Math.max(...finite) : 0;
  const hasStops = Boolean(stops && stops.length >= 2);
  const highRgb = parseHexRgb(color, [0, 143, 251]);
  const lowRgb = lowColor ? parseHexRgb(lowColor, [239, 246, 255]) : null;

  const tint = (t: number) => {
    const clamped = Math.max(0, Math.min(1, t));
    if (hasStops) {
      return sampleGradientColor(stops!, clamped, mode);
    }
    if (lowRgb) {
      return `rgb(${highRgb.map((channel, i) => Math.round(lowRgb[i]! + (channel - lowRgb[i]!) * clamped)).join(',')})`;
    }
    return `rgb(${highRgb.map((channel) => Math.round(255 + (channel - 255) * (.15 + .85 * clamped))).join(',')})`;
  };

  const gradientCss = hasStops
    ? buildCssGradient(stops!, mode)
    : `linear-gradient(90deg,${tint(0)},${tint(1)})`;

  return {
    min,
    max,
    empty: !finite.length,
    tint,
    gradientCss,
    color: (value: number | number[] | null | undefined) =>
      typeof value !== 'number' || !Number.isFinite(value)
        ? '#e7eaf0'
        : tint(min === max ? .6 : Math.max(0, Math.min(1, (value - min) / (max - min)))),
  };
}

export interface BrazilUfFigureProps {
  figure: StatisticalFigure;
  color?: string;
  lowColor?: string;
  palette?: HeatmapPaletteId;
  gradientStops?: readonly string[];
  scaleMode?: HeatmapScaleMode;
  height: number;
  crop?: string;
  hideOutside?: boolean;
  showLabels?: boolean;
  hiddenCategories?: readonly string[];
  onCropChange?: (crop: string) => void;
}

export function BrazilUfFigure({
  figure,
  color,
  lowColor,
  palette,
  gradientStops,
  scaleMode,
  height,
  crop,
  hideOutside = false,
  showLabels = false,
  hiddenCategories,
  onCropChange,
}: BrazilUfFigureProps) {
  const id = useId().replace(/[^a-zA-Z0-9]/g, '');
  const [period, setPeriod] = useState(0);
  const [localCrop, setLocalCrop] = useState(crop ?? 'all');
  const [hovered, setHovered] = useState<string | null>(null);

  useEffect(() => {
    if (crop !== undefined) setLocalCrop(crop);
  }, [crop]);

  const activeCrop = crop ?? localCrop;
  const hiddenSet = useMemo(() => new Set(hiddenCategories ?? []), [hiddenCategories]);
  const series = figure.series[Math.min(period, figure.series.length - 1)];
  const values = useMemo(
    () => new Map(
      series.data
        .filter((point) => !hiddenSet.has(String(point.x)))
        .map((point) => [String(point.x), point]),
    ),
    [series, hiddenSet],
  );
  const activeSiglas = useMemo(
    () => new Set(
      [...values.entries()]
        .filter(([, point]) => typeof point.y === 'number' && Number.isFinite(point.y))
        .map(([sigla]) => sigla),
    ),
    [values],
  );

  const scaleColors = resolveScaleColors(color, lowColor, palette, gradientStops, scaleMode);
  const scale = useMemo(
    () => ufMapScale(
      [...values.values()].map(({ y }) => y),
      scaleColors.high,
      scaleColors.low,
      scaleColors.stops,
      scaleColors.mode,
    ),
    [values, scaleColors.high, scaleColors.low, scaleColors.stops, scaleColors.mode],
  );

  const viewBox = useMemo(
    () => computeBrazilCropViewBox(activeCrop, activeSiglas),
    [activeCrop, activeSiglas],
  );
  const viewBoxWidth = useMemo(() => Number(viewBox.split(/\s+/)[2] ?? 39), [viewBox]);
  const labelFontSize = Math.max(0.24, Math.min(1.05, viewBoxWidth * 0.022));

  const active = hovered ? values.get(hovered) : undefined;
  const valueLabel = (sigla: string) => {
    const value = values.get(sigla)?.y;
    return typeof value === 'number' ? number(value) : 'Sem dados';
  };

  function handleCropChange(next: string) {
    setLocalCrop(next);
    onCropChange?.(next);
  }

  return (
    <div className="lacir-uf-figure">
      <div className="lacir-world-controls">
        <label className="lacir-uf-period">
          Recorte
          <SelectMenu
            aria-label="Recorte do mapa do Brasil"
            value={activeCrop}
            onChange={(event) => handleCropChange(event.target.value)}
          >
            {BRAZIL_CROP_OPTIONS.map((option) => (
              <option key={option.id} value={option.id}>{option.label}</option>
            ))}
          </SelectMenu>
        </label>
        {figure.series.length > 1 && (
          <label className="lacir-uf-period">
            Período
            <SelectMenu
              aria-label="Período do mapa do Brasil"
              value={period}
              onChange={(event) => setPeriod(Number(event.target.value))}
            >
              {figure.series.map(({ name }, index) => <option key={index} value={index}>{name}</option>)}
            </SelectMenu>
          </label>
        )}
      </div>

      <svg
        viewBox={viewBox}
        width="100%"
        height={Math.max(170, height - 90)}
        role="img"
        aria-label={`${figure.titulo} · ${series.name}`}
        xmlns="http://www.w3.org/2000/svg"
      >
        <title>{figure.titulo} · {series.name}</title>
        <defs>
          <linearGradient id={`uf-scale-${id}`}>
            {[0, .25, .5, .75, 1].map((t) => <stop key={t} offset={`${t * 100}%`} stopColor={scale.tint(t)} />)}
          </linearGradient>
        </defs>
        <g transform="scale(0.0001,-0.0001)">
          {BRAZIL_UF_PATHS.map(({ sigla, d }) => {
            const inCrop = isUfInBrazilCrop(sigla, activeCrop, activeSiglas) && !hiddenSet.has(sigla);
            if (!inCrop && hideOutside) return null;
            const fillColor = inCrop ? scale.color(values.get(sigla)?.y) : '#f1f5f9';
            return (
              <path
                key={sigla}
                d={d}
                fill={fillColor}
                opacity={inCrop ? 1 : 0.35}
                stroke={hovered === sigla ? '#1e293b' : '#fff'}
                strokeWidth={hovered === sigla ? 1.2 : .55}
                vectorEffect="non-scaling-stroke"
                tabIndex={inCrop ? 0 : -1}
                role="button"
                aria-label={`${names.get(sigla)} (${sigla}): ${valueLabel(sigla)}`}
                onMouseEnter={() => setHovered(sigla)}
                onMouseLeave={() => setHovered(null)}
                onFocus={() => setHovered(sigla)}
                onBlur={() => setHovered(null)}
                onClick={() => setHovered(sigla)}
                onKeyDown={(event) => {
                  if (event.key === 'Enter' || event.key === ' ') {
                    event.preventDefault();
                    setHovered(sigla);
                  }
                }}
              >
                <title>{names.get(sigla)} ({sigla}): {valueLabel(sigla)} · {figure.yLabel}</title>
              </path>
            );
          })}
        </g>
        {showLabels && BRAZIL_UF_PATHS.map(({ sigla }) => {
          const inCrop = isUfInBrazilCrop(sigla, activeCrop, activeSiglas) && !hiddenSet.has(sigla);
          if (!inCrop) return null;
          const centroid = ufCentroid(sigla);
          if (!centroid) return null;
          return (
            <text
              key={`lbl-${sigla}`}
              x={centroid.x}
              y={centroid.y}
              fontSize={labelFontSize}
              fontWeight="600"
              fill="#0f172a"
              textAnchor="middle"
              dominantBaseline="central"
              pointerEvents="none"
            >
              {sigla}
            </text>
          );
        })}
      </svg>

      <div className="lacir-uf-readout" aria-live="polite">
        {hovered
          ? <><strong>{names.get(hovered)} · {hovered}</strong><span>{valueLabel(hovered)}{active?.n ? ` · N = ${active.n.toLocaleString('pt-BR')}` : ''}</span></>
          : <span>Passe o mouse ou selecione uma UF</span>}
      </div>
      <div className="lacir-uf-legend" aria-label={`Escala do mapa: ${scale.empty ? 'sem valores' : `${number(scale.min)} a ${number(scale.max)}`}`}>
        <span>{number(scale.min)}</span>
        <span className="lacir-uf-gradient" style={{ background: scale.gradientCss }} />
        <span>{number(scale.max)}</span>
        <span className="lacir-uf-missing"><i /> Sem dados</span>
      </div>
      <p className="lacir-uf-unit">{figure.yLabel}</p>
    </div>
  );
}
