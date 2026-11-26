import { useEffect, useMemo, useState } from 'react';
import paths from '@/geo/worldCountryPaths.json';
import { CONTINENTS, WORLD_COUNTRIES } from '@/geo/worldLocations';
import { resolveScaleColors, ufMapScale } from './BrazilUfFigure';
import { computeWorldContinentViewBox, type HeatmapPaletteId, type HeatmapScaleMode } from './mapGeoCrops';
import { fmtNumber } from '@/shared/format';
import type { StatisticalFigure } from './statisticalFigures';

import { SelectMenu } from '@/components/ui/select-menu';
const countries = new Map(WORLD_COUNTRIES.map((country) => [country.iso3, country]));
const number = (value: number) => fmtNumber(value, Number.isInteger(value) ? 0 : 2);

export interface WorldCountryFigureProps {
  figure: StatisticalFigure;
  color?: string;
  lowColor?: string;
  palette?: HeatmapPaletteId;
  gradientStops?: readonly string[];
  scaleMode?: HeatmapScaleMode;
  height: number;
  continent?: string;
  focusMode?: 'highlight' | 'crop';
  highlightBrazil?: boolean;
  hiddenCategories?: readonly string[];
  onContinentChange?: (continent: string) => void;
  onFocusModeChange?: (mode: 'highlight' | 'crop') => void;
}

export function WorldCountryFigure({
  figure,
  color,
  lowColor,
  palette,
  gradientStops,
  scaleMode,
  height,
  continent,
  focusMode,
  highlightBrazil = false,
  hiddenCategories,
  onContinentChange,
  onFocusModeChange,
}: WorldCountryFigureProps) {
  const [period, setPeriod] = useState(0);
  const [localContinent, setLocalContinent] = useState(continent ?? 'all');
  const [localFocusMode, setLocalFocusMode] = useState<'highlight' | 'crop'>(focusMode ?? 'highlight');
  const [hovered, setHovered] = useState<string | null>(null);

  useEffect(() => {
    if (continent !== undefined) setLocalContinent(continent);
  }, [continent]);

  useEffect(() => {
    if (focusMode !== undefined) setLocalFocusMode(focusMode);
  }, [focusMode]);

  const activeContinent = continent ?? localContinent;
  const activeFocusMode = focusMode ?? localFocusMode;
  const hiddenSet = useMemo(() => new Set(hiddenCategories ?? []), [hiddenCategories]);
  const series = figure.series[Math.min(period, figure.series.length - 1)];

  const values = useMemo(
    () => new Map(
      series.data
        .filter((point) => !hiddenSet.has(String(point.x)) && !hiddenSet.has(String(point.label ?? '')))
        .map((point) => [String(point.x), point]),
    ),
    [series, hiddenSet],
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

  function point(iso3: string) {
    const country = countries.get(iso3);
    if (!country) return undefined;
    if (activeContinent !== 'all' && country.continent !== activeContinent) return undefined;
    if (hiddenSet.has(iso3) || hiddenSet.has(country.name)) return undefined;
    return figure.mapLevel === 'continent'
      ? values.get(country.continent) ?? (/America/.test(country.continent) ? values.get('Americas') : undefined)
      : values.get(iso3);
  }

  const valueLabel = (iso3: string) => {
    const value = point(iso3)?.y;
    return typeof value === 'number' ? number(value) : 'Sem dados';
  };
  const active = hovered ? countries.get(hovered) : undefined;
  const viewBox = activeContinent !== 'all' && activeFocusMode === 'crop'
    ? computeWorldContinentViewBox(activeContinent)
    : '0 0 960 470';

  function handleContinentChange(next: string) {
    setLocalContinent(next);
    onContinentChange?.(next);
  }

  function handleFocusModeChange(next: 'highlight' | 'crop') {
    setLocalFocusMode(next);
    onFocusModeChange?.(next);
  }

  return (
    <div className="lacir-uf-figure">
      <div className="lacir-world-controls">
        <label className="lacir-uf-period">
          Região
          <SelectMenu
            aria-label="Região do mapa mundial"
            value={activeContinent}
            onChange={(e) => handleContinentChange(e.target.value)}
          >
            <option value="all">Mundo</option>
            {Object.entries(CONTINENTS)
              .filter(([key]) => key !== 'Antarctica')
              .map(([key, label]) => <option key={key} value={key}>{label}</option>)}
          </SelectMenu>
        </label>

        {activeContinent !== 'all' && (
          <label className="lacir-uf-period">
            Modo
            <SelectMenu
              aria-label="Modo de exibição do continente"
              value={activeFocusMode}
              onChange={(e) => handleFocusModeChange(e.target.value as 'highlight' | 'crop')}
            >
              <option value="highlight">Destacar continente</option>
              <option value="crop">Recortar região</option>
            </SelectMenu>
          </label>
        )}

        {figure.series.length > 1 && (
          <label className="lacir-uf-period">
            Período
            <SelectMenu
              aria-label="Período do mapa mundial"
              value={period}
              onChange={(e) => setPeriod(Number(e.target.value))}
            >
              {figure.series.map(({ name }, i) => <option key={i} value={i}>{name}</option>)}
            </SelectMenu>
          </label>
        )}
      </div>

      <svg
        viewBox={viewBox}
        width="100%"
        height={Math.max(145, height - 90)}
        role="img"
        aria-label={`${figure.titulo} · ${series.name}`}
        xmlns="http://www.w3.org/2000/svg"
      >
        <title>{figure.titulo} · {series.name}</title>
        {paths.map(({ iso3, d }) => {
          const country = countries.get(iso3);
          const inContinent = activeContinent === 'all' || country?.continent === activeContinent;
          const isBrazil = iso3 === 'BRA' && figure.mapLevel !== 'continent' && highlightBrazil && inContinent;
          const fill = inContinent ? scale.color(point(iso3)?.y) : '#f1f5f9';
          const opacity = inContinent ? 1 : activeFocusMode === 'crop' ? 0.2 : 0.3;
          return (
            <path
              key={iso3}
              d={d}
              fill={fill}
              opacity={opacity}
              stroke={hovered === iso3 ? '#202136' : isBrazil ? '#00a984' : inContinent ? '#fff' : '#e2e8f0'}
              strokeWidth={hovered === iso3 || isBrazil ? 1.5 : .45}
              vectorEffect="non-scaling-stroke"
              tabIndex={inContinent ? 0 : -1}
              role="button"
              aria-label={`${country?.name} (${iso3}): ${valueLabel(iso3)}`}
              onMouseEnter={() => setHovered(iso3)}
              onMouseLeave={() => setHovered(null)}
              onFocus={() => setHovered(iso3)}
              onBlur={() => setHovered(null)}
              onClick={() => setHovered(iso3)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault();
                  setHovered(iso3);
                }
              }}
            >
              <title>
                {country?.name} ({iso3}): {valueLabel(iso3)} · {figure.mapLevel === 'continent'
                  ? `Valor de ${CONTINENTS[country!.continent] ?? 'Américas'}`
                  : figure.yLabel}
              </title>
            </path>
          );
        })}
      </svg>

      <div className="lacir-uf-readout" aria-live="polite">
        {active
          ? <><strong>{active.name}{figure.mapLevel === 'continent' ? ` · ${CONTINENTS[active.continent]}` : ''}</strong><span>{valueLabel(active.iso3)}</span></>
          : <span>{activeContinent !== 'all'
            ? `${CONTINENTS[activeContinent] ?? activeContinent} em destaque`
            : figure.mapLevel === 'continent'
              ? 'Cores por continente · consulte os territórios'
              : highlightBrazil
                ? 'Brasil destacado em verde · consulte cada país'
                : 'Consulte cada país no mapa'}</span>}
      </div>
      <div className="lacir-uf-legend">
        <span>{number(scale.min)}</span>
        <span className="lacir-uf-gradient" style={{ background: scale.gradientCss }} />
        <span>{number(scale.max)}</span>
        <span className="lacir-uf-missing"><i /> Sem dados</span>
      </div>
      <p className="lacir-uf-unit">{figure.yLabel}</p>
    </div>
  );
}
