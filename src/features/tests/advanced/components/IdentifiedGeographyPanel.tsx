import { useEffect, useId, useMemo, useRef, useState, type MouseEvent } from 'react';
import { ArrowLeft, MapPin } from 'lucide-react';
import TopicTreeSelector from '@/components/ui/topicTree/TopicTreeSelector';
import { AnchoredFilterPopover } from '@/components/ui/topicTree/filters/AnchoredFilterPopover';
import { FilterTrigger } from '@/components/ui/topicTree/filters/FilterTrigger';
import type { TopicNode } from '@/components/ui/topicTree/types';
import type { DatasetProfile } from '@/features/advanced-analysis/dataset';
import { loadMuniTopo } from '@/geo/loadGeoAsset';
import {
  detectDatasetMunicipalities,
  municipioNome,
  type DetectedMunicipalityColumn,
} from '@/geo/municipioNames';
import { projectTopoToBrazilUfPaths, type ProjectedPath } from '@/geo/projectGeoToSvg';
import { REGION_PRESETS, type RegionPresetId } from '@/geo/territoryCatalog';
import { cn } from '@/lib/utils';
import { BRAZIL_UF_GROUP_TRANSFORM, BRAZIL_UF_PATHS, BRAZIL_UF_VIEWBOX } from '@/routes/mapas/brazilUfPaths';
import { UF_LIST } from '@/routes/mapas/ufCodes';
import { computeBrazilCropViewBox, computeUfZoomViewBox, ufCentroid } from '@/shared/charts/mapGeoCrops';
import { summarizeTerritoryVariables, type TerritoryVariableSummary } from './geoCoverage';
import { IdentifiedGeographyGlobe } from './IdentifiedGeographyGlobe';
import { webglAvailable } from '@/features/variables/ui/TerritoryMap';

export interface IdentifiedGeographyPanelProps {
  profile: DatasetProfile;
  /** Rows aligned with `profile.columns` (active columns/rows when edited). */
  rows: readonly (readonly string[])[];
  isParquet?: boolean;
}

type MapDivisionMode = 'uf' | 'region';

interface RegionMeta {
  id: RegionPresetId;
  label: string;
  shortLabel: string;
  macroDigit: '1' | '2' | '3' | '4' | '5';
  siglas: readonly string[];
  fillActive: string;
}

const BRAZIL_REGIONS: readonly RegionMeta[] = [
  { id: 'N', label: REGION_PRESETS.N.label, shortLabel: 'Norte', macroDigit: '1', siglas: REGION_PRESETS.N.siglas, fillActive: 'rgba(255, 255, 255, 0.14)' },
  { id: 'NE', label: REGION_PRESETS.NE.label, shortLabel: 'Nordeste', macroDigit: '2', siglas: REGION_PRESETS.NE.siglas, fillActive: 'rgba(255, 255, 255, 0.22)' },
  { id: 'CO', label: REGION_PRESETS.CO.label, shortLabel: 'Centro-Oeste', macroDigit: '5', siglas: REGION_PRESETS.CO.siglas, fillActive: 'rgba(255, 255, 255, 0.18)' },
  { id: 'SE', label: REGION_PRESETS.SE.label, shortLabel: 'Sudeste', macroDigit: '3', siglas: REGION_PRESETS.SE.siglas, fillActive: 'rgba(255, 255, 255, 0.26)' },
  { id: 'S', label: REGION_PRESETS.S.label, shortLabel: 'Sul', macroDigit: '4', siglas: REGION_PRESETS.S.siglas, fillActive: 'rgba(255, 255, 255, 0.16)' },
];

const REGION_BY_ID = new Map<RegionPresetId, RegionMeta>(BRAZIL_REGIONS.map((r) => [r.id, r]));
const REGION_BY_SIGLA = new Map<string, RegionMeta>(
  BRAZIL_REGIONS.flatMap((region) => region.siglas.map((sigla) => [sigla, region] as const)),
);

const REGION_CENTROIDS = new Map<RegionPresetId, { x: number; y: number }>(
  BRAZIL_REGIONS.map((region) => {
    const pts = region.siglas
      .map((sigla) => ufCentroid(sigla))
      .filter((pt): pt is { x: number; y: number } => pt !== null);
    if (!pts.length) return [region.id, { x: -52, y: -14 }];
    const x = pts.reduce((acc, p) => acc + p.x, 0) / pts.length;
    const y = pts.reduce((acc, p) => acc + p.y, 0) / pts.length;
    return [region.id, { x, y }];
  }),
);

const UF_BY_SIGLA = new Map(UF_LIST.map((uf) => [uf.sigla, uf]));
const MAX_MUNI_BADGES = 120;
const MAX_TOOLTIP_VARS = 8;

export function IdentifiedGeographyPanel({
  profile,
  rows,
  isParquet = false,
}: IdentifiedGeographyPanelProps) {
  const clipPrefix = useId().replace(/[^a-zA-Z0-9_-]/g, '');
  const mapContainerRef = useRef<HTMLDivElement>(null);

  const ufColumns = useMemo(
    () => profile.columns.filter((col): col is DatasetProfile['columns'][number] & { geography: NonNullable<DatasetProfile['columns'][number]['geography']> } => Boolean(col.geography)),
    [profile.columns],
  );

  const muniColumns: DetectedMunicipalityColumn[] = useMemo(
    () => detectDatasetMunicipalities(profile.columns, rows),
    [profile.columns, rows],
  );

  const coverage = useMemo(() => {
    const ufIndices = profile.columns
      .map((col, idx) => (col.geography ? idx : -1))
      .filter((idx) => idx >= 0);
    const muniColNameSet = new Set(muniColumns.map((col) => col.columnName));
    const muniIndices = profile.columns
      .map((col, idx) => (muniColNameSet.has(col.name) ? idx : -1))
      .filter((idx) => idx >= 0);
    if (ufIndices.length === 0 && muniIndices.length === 0) {
      return {
        byUf: new Map<string, TerritoryVariableSummary>(),
        byMuni: new Map<string, TerritoryVariableSummary>(),
        byRegion: new Map<RegionPresetId, TerritoryVariableSummary>(),
      };
    }
    return summarizeTerritoryVariables(profile.columns, rows, ufIndices, muniIndices);
  }, [muniColumns, profile.columns, rows]);

  const recognizedSiglas = useMemo(() => {
    const set = new Set<string>();
    for (const col of ufColumns) {
      for (const sigla of col.geography.states) set.add(sigla);
    }
    for (const col of muniColumns) {
      for (const muni of col.municipalities) {
        if (muni.ufSigla) set.add(muni.ufSigla);
      }
    }
    return set;
  }, [ufColumns, muniColumns]);

  const recognizedRegions = useMemo(() => {
    const map = new Map<RegionPresetId, string[]>();
    for (const region of BRAZIL_REGIONS) {
      const present = region.siglas.filter((sigla) => recognizedSiglas.has(sigla));
      if (present.length > 0) map.set(region.id, present);
    }
    return map;
  }, [recognizedSiglas]);

  const recognizedMuniById7 = useMemo(() => {
    const map = new Map<string, string>();
    for (const col of muniColumns) {
      for (const muni of col.municipalities) {
        map.set(muni.id7, muni.nome);
      }
    }
    return map;
  }, [muniColumns]);

  const [divisionMode, setDivisionMode] = useState<MapDivisionMode>('uf');
  // Globo como padrão quando o navegador tem WebGL; o mapa plano continua a um clique.
  const [mapView, setMapView] = useState<'globo' | 'plano'>(() => (webglAvailable() ? 'globo' : 'plano'));
  const [regionPickerOpen, setRegionPickerOpen] = useState(false);
  const [activeRegion, setActiveRegion] = useState<RegionPresetId | null>(null);
  const [activeUf, setActiveUf] = useState<string | null>(null);
  const [hoveredId, setHoveredId] = useState<string | null>(null);
  const [pointerPos, setPointerPos] = useState<{ x: number; y: number } | null>(null);
  const [focusedMuniId, setFocusedMuniId] = useState<string | null>(null);
  const [muniPaths, setMuniPaths] = useState<ProjectedPath[]>([]);
  const [muniLoading, setMuniLoading] = useState(false);
  const [muniError, setMuniError] = useState<string | null>(null);
  const muniCacheRef = useRef<Map<string, ProjectedPath[]>>(new Map());

  const geoTreeNodes = useMemo<TopicNode[]>(() => {
    const allNode: TopicNode = {
      id: 'all',
      label: 'Brasil inteiro',
      aliases: ['brasil', 'pais', 'nacional', 'todos'],
      level: 'specialty',
      count: recognizedSiglas.size || undefined,
    };
    const regionNodes: TopicNode[] = BRAZIL_REGIONS.map((region) => ({
      id: `region:${region.id}`,
      label: `Região ${region.label}`,
      aliases: [region.label, region.shortLabel, region.id],
      level: 'specialty',
      count: recognizedRegions.get(region.id)?.length || undefined,
      children: [...region.siglas]
        .sort((a, b) => Number(recognizedSiglas.has(b)) - Number(recognizedSiglas.has(a)) || a.localeCompare(b))
        .map((sigla) => {
          const uf = UF_BY_SIGLA.get(sigla);
          return {
            id: `uf:${sigla}`,
            label: `${sigla} · ${uf?.name ?? sigla}`,
            aliases: [sigla, uf?.name ?? '', uf?.ibgeCode ?? '', region.label].filter(Boolean),
            level: 'theme',
            count: coverage.byUf.get(sigla)?.rowCount,
          };
        }),
    }));
    return [allNode, ...regionNodes];
  }, [recognizedSiglas, recognizedRegions, coverage.byUf]);

  const selectedGeoTreeIds = useMemo<string[]>(() => {
    if (activeUf) return [`uf:${activeUf}`];
    if (activeRegion) {
      const region = REGION_BY_ID.get(activeRegion);
      return region ? [`region:${activeRegion}`, ...region.siglas.map((sigla) => `uf:${sigla}`)] : [];
    }
    return [];
  }, [activeUf, activeRegion]);

  const handleGeoTreeToggle = (nextIds: string[]) => {
    const prevSet = new Set(selectedGeoTreeIds);
    const nextSet = new Set(nextIds);
    const added = nextIds.filter((id) => !prevSet.has(id));
    const removed = selectedGeoTreeIds.filter((id) => !nextSet.has(id));

    setFocusedMuniId(null);
    setPointerPos(null);
    setHoveredId(null);

    if (added.includes('all')) {
      setActiveUf(null);
      setActiveRegion(null);
      setRegionPickerOpen(false);
      return;
    }

    const addedRegion = added.find((id) => id.startsWith('region:'));
    if (addedRegion) {
      setActiveUf(null);
      setActiveRegion(addedRegion.slice(7) as RegionPresetId);
      setRegionPickerOpen(false);
      return;
    }

    const addedUf = added.find((id) => id.startsWith('uf:'));
    if (addedUf) {
      setActiveUf(addedUf.slice(3));
      setRegionPickerOpen(false);
      return;
    }

    if (removed.length === 1 && removed[0].startsWith('uf:') && nextIds.some((id) => id.startsWith('region:'))) {
      setActiveUf(removed[0].slice(3));
      setRegionPickerOpen(false);
      return;
    }

    setActiveUf(null);
    setActiveRegion(null);
    setRegionPickerOpen(false);
  };

  const updatePointerPos = (event: MouseEvent<SVGElement>) => {
    const rect = mapContainerRef.current?.getBoundingClientRect();
    if (!rect || rect.width <= 0 || rect.height <= 0) {
      setPointerPos(null);
      return;
    }
    setPointerPos({
      x: Math.max(8, Math.min(rect.width - 8, event.clientX - rect.left)),
      y: Math.max(8, Math.min(rect.height - 8, event.clientY - rect.top)),
    });
  };

  useEffect(() => {
    if (activeUf && !UF_BY_SIGLA.has(activeUf)) {
      setActiveUf(null);
    }
  }, [activeUf]);

  useEffect(() => {
    setHoveredId(null);
    if (!activeUf) {
      setMuniPaths([]);
      setMuniError(null);
      setMuniLoading(false);
      return;
    }

    const ufEntry = UF_BY_SIGLA.get(activeUf);
    if (!ufEntry) return;
    const cached = muniCacheRef.current.get(ufEntry.ibgeCode);
    if (cached) {
      setMuniPaths(cached);
      setMuniError(null);
      setMuniLoading(false);
      return;
    }

    let cancelled = false;
    setMuniLoading(true);
    setMuniError(null);

    loadMuniTopo(ufEntry.ibgeCode)
      .then((topo) => {
        if (cancelled) return;
        const projected = projectTopoToBrazilUfPaths(topo);
        muniCacheRef.current.set(ufEntry.ibgeCode, projected);
        setMuniPaths(projected);
        setMuniLoading(false);
      })
      .catch((error: unknown) => {
        if (cancelled) return;
        setMuniPaths([]);
        setMuniLoading(false);
        setMuniError(error instanceof Error ? error.message : 'Malha municipal indisponível.');
      });

    return () => {
      cancelled = true;
    };
  }, [activeUf]);

  if (ufColumns.length === 0 && muniColumns.length === 0) return null;

  const activeUfEntry = activeUf ? UF_BY_SIGLA.get(activeUf) : undefined;
  const activeRegionMeta = activeRegion ? REGION_BY_ID.get(activeRegion) : undefined;
  const activeUfPath = activeUf
    ? BRAZIL_UF_PATHS.find((entry) => entry.sigla === activeUf)
    : undefined;

  const isRegionOverview = divisionMode === 'region' && !activeUf && !activeRegion;

  const viewBox = activeUf
    ? computeUfZoomViewBox(activeUf)
    : activeRegionMeta
      ? computeBrazilCropViewBox(activeRegionMeta.macroDigit)
      : BRAZIL_UF_VIEWBOX;

  const activeMuniReadoutId = hoveredId ?? focusedMuniId;
  const activeMuniName = activeUf && activeMuniReadoutId
    ? (() => {
      const fromPath = muniPaths.find((item) => item.id === activeMuniReadoutId)?.properties.nome;
      return String(fromPath ?? recognizedMuniById7.get(activeMuniReadoutId) ?? municipioNome(activeMuniReadoutId));
    })()
    : null;

  const hoveredRegionMeta = isRegionOverview && hoveredId
    ? REGION_BY_ID.get(hoveredId as RegionPresetId)
    : undefined;
  const activeUfReadoutEntry = !activeUf && !isRegionOverview && hoveredId
    ? UF_BY_SIGLA.get(hoveredId)
    : undefined;

  const selectedGeoLabel = activeUf
    ? (activeUfEntry ? `${activeUf} · ${activeUfEntry.name}` : activeUf)
    : activeRegionMeta
      ? `Região ${activeRegionMeta.label}`
      : undefined;

  return (
    <section
      aria-label="Estados identificados"
      className="border-t border-border/60 pt-4 text-sm"
    >
      <div className="grid gap-6 lg:grid-cols-2 lg:items-start">
        <div className="min-w-0 space-y-4">
          {ufColumns.length > 0 && (
            <div className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <MapPin className="size-4 shrink-0 text-muted-foreground" aria-hidden />
                  <h3 className="font-semibold text-foreground">
                    {divisionMode === 'region' ? 'Regiões e estados identificados' : 'Estados identificados'}
                  </h3>
                </div>
                {activeRegionMeta && (
                  <button
                    type="button"
                    onClick={() => setActiveRegion(null)}
                    className="text-xs font-medium text-muted-foreground transition-colors hover:text-foreground"
                  >
                    Mostrar todas as regiões
                  </button>
                )}
              </div>

              {ufColumns.map(({ name, geography }) => {
                const visibleStates = activeRegionMeta
                  ? geography.states.filter((sigla) => activeRegionMeta.siglas.includes(sigla))
                  : geography.states;

                return (
                  <div key={name} className="space-y-2.5">
                    <div>
                      <p className="font-medium text-foreground">{name}</p>
                      <p className="text-xs text-muted-foreground">
                        {geography.matched.toLocaleString('pt-BR')} reconhecidos ·{' '}
                        {geography.unknown.toLocaleString('pt-BR')} sem correspondência ·{' '}
                        {geography.ambiguous.toLocaleString('pt-BR')} ambíguos
                        {isParquet ? ' · identificação na amostra da prévia' : ''}
                      </p>
                    </div>

                    {divisionMode === 'region' ? (
                      <div className="space-y-3">
                        {BRAZIL_REGIONS.map((region) => {
                          if (activeRegion && activeRegion !== region.id) return null;
                          const statesInRegion = geography.states.filter((sigla) => region.siglas.includes(sigla));
                          if (statesInRegion.length === 0) return null;
                          const regionSelected = activeRegion === region.id;
                          return (
                            <div key={region.id} className="space-y-1.5">
                              <button
                                type="button"
                                aria-pressed={regionSelected}
                                onClick={() => {
                                  setActiveUf(null);
                                  setFocusedMuniId(null);
                                  setActiveRegion((cur) => (cur === region.id ? null : region.id));
                                }}
                                onMouseEnter={() => {
                                  if (isRegionOverview) setHoveredId(region.id);
                                }}
                                onMouseLeave={() => {
                                  if (isRegionOverview) setHoveredId(null);
                                }}
                                className={cn(
                                  'flex w-full items-center justify-between rounded-md border px-2.5 py-1.5 text-left text-xs transition-colors',
                                  regionSelected
                                    ? 'border-white/30 bg-white/[0.10] font-semibold text-foreground'
                                    : 'border-border/60 bg-white/[0.03] font-medium text-foreground hover:border-white/25 hover:bg-white/[0.06]',
                                )}
                              >
                                <span>{region.label}</span>
                                <span className="font-mono text-[11px] text-muted-foreground">
                                  {statesInRegion.length}/{region.siglas.length} UFs
                                </span>
                              </button>
                              <ul className="grid gap-1 text-xs sm:grid-cols-2">
                                {statesInRegion.map((sigla) => {
                                  const uf = UF_BY_SIGLA.get(sigla);
                                  const isFocused = activeUf === sigla;
                                  return (
                                    <li key={sigla}>
                                      <button
                                        type="button"
                                        aria-pressed={isFocused}
                                        onClick={() => {
                                          setFocusedMuniId(null);
                                          setActiveUf((current) => (current === sigla ? null : sigla));
                                        }}
                                        onMouseEnter={() => {
                                          if (!activeUf) setHoveredId(isRegionOverview ? region.id : sigla);
                                        }}
                                        onMouseLeave={() => {
                                          if (!activeUf) setHoveredId(null);
                                        }}
                                        className={cn(
                                          'w-full rounded-md border px-2.5 py-1.5 text-left transition-colors',
                                          'focus-visible:outline-2 focus-visible:outline-ring',
                                          isFocused
                                            ? 'border-white/30 bg-white/[0.10] text-foreground font-medium'
                                            : 'border-border/50 bg-background/40 text-foreground hover:border-white/25 hover:bg-white/[0.05]',
                                        )}
                                      >
                                        {sigla} · {uf?.name} · IBGE {uf?.ibgeCode}
                                      </button>
                                    </li>
                                  );
                                })}
                              </ul>
                            </div>
                          );
                        })}
                      </div>
                    ) : (
                      <ul className="grid gap-1 text-xs sm:grid-cols-2">
                        {visibleStates.map((sigla) => {
                          const uf = UF_BY_SIGLA.get(sigla);
                          const isFocused = activeUf === sigla;
                          return (
                            <li key={sigla}>
                              <button
                                type="button"
                                aria-pressed={isFocused}
                                onClick={() => {
                                  setFocusedMuniId(null);
                                  setActiveUf((current) => (current === sigla ? null : sigla));
                                }}
                                onMouseEnter={() => {
                                  if (!activeUf) setHoveredId(sigla);
                                }}
                                onMouseLeave={() => {
                                  if (!activeUf) setHoveredId(null);
                                }}
                                className={cn(
                                  'w-full rounded-md border px-2.5 py-1.5 text-left transition-colors',
                                  'focus-visible:outline-2 focus-visible:outline-ring',
                                  isFocused
                                    ? 'border-white/30 bg-white/[0.10] text-foreground font-medium'
                                    : 'border-border/50 bg-background/40 text-foreground hover:border-white/25 hover:bg-white/[0.05]',
                                )}
                              >
                                {sigla} · {uf?.name} · IBGE {uf?.ibgeCode}
                              </button>
                            </li>
                          );
                        })}
                      </ul>
                    )}
                  </div>
                );
              })}
            </div>
          )}

          {muniColumns.length > 0 && (
            <div className="space-y-2.5 border-t border-border/50 pt-3 first:border-t-0 first:pt-0">
              <div className="flex flex-wrap items-center gap-2">
                {ufColumns.length === 0 && (
                  <MapPin className="size-4 shrink-0 text-muted-foreground" aria-hidden />
                )}
                <h3 className="font-semibold text-foreground">Municípios identificados</h3>
              </div>

              {muniColumns.map((col) => {
                const filteredMunis = activeRegionMeta
                  ? col.municipalities.filter((m) => m.ufSigla && activeRegionMeta.siglas.includes(m.ufSigla))
                  : col.municipalities;
                const shown = filteredMunis.slice(0, MAX_MUNI_BADGES);
                const hiddenCount = filteredMunis.length - shown.length;
                return (
                  <div key={col.columnName} className="space-y-2">
                    <div>
                      <p className="font-medium text-foreground">{col.columnName}</p>
                      <p className="text-xs text-muted-foreground">
                        {col.matched.toLocaleString('pt-BR')} registros reconhecidos (
                        {col.municipalities.length.toLocaleString('pt-BR')} municípios distintos) ·{' '}
                        {col.unknown.toLocaleString('pt-BR')} sem correspondência
                        {isParquet ? ' · identificação na amostra da prévia' : ''}
                      </p>
                    </div>

                    <ul className="grid max-h-56 gap-1 overflow-y-auto pr-1 text-xs sm:grid-cols-2">
                      {shown.map((muni) => {
                        const isFocused = focusedMuniId === muni.id7;
                        return (
                          <li key={muni.id7}>
                            <button
                              type="button"
                              aria-pressed={isFocused}
                              onClick={() => {
                                setFocusedMuniId(muni.id7);
                                if (muni.ufSigla) setActiveUf(muni.ufSigla);
                              }}
                              onMouseEnter={() => {
                                if (activeUf === muni.ufSigla) setHoveredId(muni.id7);
                              }}
                              onMouseLeave={() => {
                                if (activeUf === muni.ufSigla) setHoveredId(null);
                              }}
                              className={cn(
                                'w-full truncate rounded-md border px-2.5 py-1.5 text-left transition-colors',
                                'focus-visible:outline-2 focus-visible:outline-ring',
                                isFocused
                                  ? 'border-white/30 bg-white/[0.10] text-foreground font-medium'
                                  : 'border-border/50 bg-background/40 text-foreground hover:border-white/25 hover:bg-white/[0.05]',
                              )}
                            >
                              {muni.nome} · {muni.ufSigla} · IBGE {muni.id7}
                            </button>
                          </li>
                        );
                      })}
                    </ul>
                    {hiddenCount > 0 && (
                      <p className="text-xs text-muted-foreground">
                        E mais {hiddenCount.toLocaleString('pt-BR')} municípios reconhecidos — clique em uma UF ao lado para explorar todos no mapa.
                      </p>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>

        <aside
          aria-label="Mapa do Brasil e municípios identificados"
          className="space-y-2.5"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex min-w-0 items-center gap-1.5 text-xs">
              {activeUf ? (
                <>
                  <button
                    type="button"
                    onClick={() => {
                      setActiveUf(null);
                      setFocusedMuniId(null);
                    }}
                    className="inline-flex items-center gap-1 rounded-md border border-border/70 bg-background/40 px-2 py-1 font-medium text-foreground transition-colors hover:border-white/30 hover:bg-white/[0.06]"
                  >
                    <ArrowLeft className="size-3" aria-hidden />
                    {activeRegionMeta ? activeRegionMeta.label : 'Brasil'}
                  </button>
                  <span className="truncate font-semibold text-foreground">
                    {activeUfEntry?.name} ({activeUf})
                  </span>
                </>
              ) : activeRegionMeta ? (
                <>
                  <button
                    type="button"
                    onClick={() => setActiveRegion(null)}
                    className="inline-flex items-center gap-1 rounded-md border border-border/70 bg-background/40 px-2 py-1 font-medium text-foreground transition-colors hover:border-white/30 hover:bg-white/[0.06]"
                  >
                    <ArrowLeft className="size-3" aria-hidden />
                    Brasil
                  </button>
                  <span className="truncate font-semibold text-foreground">
                    Região {activeRegionMeta.label} ({recognizedRegions.get(activeRegionMeta.id)?.length ?? 0}/{activeRegionMeta.siglas.length} UFs)
                  </span>
                </>
              ) : (
                <span className="font-semibold text-foreground">
                  {divisionMode === 'region'
                    ? `Mapa · Brasil (${recognizedRegions.size} ${recognizedRegions.size === 1 ? 'região na base' : 'regiões na base'})`
                    : `Mapa · Brasil (${recognizedSiglas.size} ${recognizedSiglas.size === 1 ? 'UF na base' : 'UFs na base'})`}
                </span>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-1.5">
              <div role="group" aria-label="Visualização do mapa" className="inline-flex items-center rounded-md border border-border bg-background/60 p-0.5 text-[11px]">
                {([['globo', 'Globo'], ['plano', 'Mapa plano']] as const).map(([value, text]) => (
                  <button key={value} type="button" aria-pressed={mapView === value}
                    onClick={() => { setMapView(value); setActiveUf(null); setActiveRegion(null); setHoveredId(null); }}
                    className={cn('rounded px-2 py-0.5 font-medium transition-colors', mapView === value ? 'bg-white/[0.12] text-foreground' : 'text-muted-foreground hover:text-foreground')}>
                    {text}
                  </button>
                ))}
              </div>
              {mapView === 'plano' && !activeUf && (
                <div
                  role="group"
                  aria-label="Divisão do mapa do Brasil"
                  className="inline-flex items-center rounded-md border border-border bg-background/60 p-0.5 text-[11px]"
                >
                  <button
                    type="button"
                    aria-pressed={divisionMode === 'uf'}
                    onClick={() => {
                      setDivisionMode('uf');
                      setHoveredId(null);
                    }}
                    className={cn(
                      'rounded px-2 py-0.5 font-medium transition-colors',
                      divisionMode === 'uf'
                        ? 'bg-white/[0.12] text-foreground'
                        : 'text-muted-foreground hover:text-foreground',
                    )}
                  >
                    Por UFs
                  </button>
                  <button
                    type="button"
                    aria-pressed={divisionMode === 'region'}
                    onClick={() => {
                      setDivisionMode('region');
                      setHoveredId(null);
                    }}
                    className={cn(
                      'rounded px-2 py-0.5 font-medium transition-colors',
                      divisionMode === 'region'
                        ? 'bg-white/[0.12] text-foreground'
                        : 'text-muted-foreground hover:text-foreground',
                    )}
                  >
                    Por regiões
                  </button>
                </div>
              )}

              {mapView === 'plano' && <AnchoredFilterPopover
                open={regionPickerOpen}
                onOpenChange={setRegionPickerOpen}
                ariaLabel="Visualizar Brasil, região ou municípios de uma UF"
                contentClassName="w-[min(420px,calc(100vw-1.5rem))]"
                trigger={(
                  <FilterTrigger
                    label="Visualizar Brasil, região ou municípios de uma UF"
                    placeholder="Brasil inteiro"
                    selectedLabels={selectedGeoLabel ? [selectedGeoLabel] : []}
                    open={regionPickerOpen}
                    icon={MapPin}
                    compact
                    className="max-w-[220px]"
                  />
                )}
              >
                <TopicTreeSelector
                  nodes={geoTreeNodes}
                  selected={selectedGeoTreeIds}
                  selectionCount={selectedGeoLabel ? 1 : 0}
                  selectionSummary={selectedGeoLabel}
                  searchPlaceholder="Pesquisar região ou UF (ex.: Nordeste, BA)…"
                  emptyLabel="Nenhuma região ou UF encontrada"
                  onToggle={handleGeoTreeToggle}
                />
              </AnchoredFilterPopover>}
            </div>
          </div>

          {mapView === 'globo' ? (
            <IdentifiedGeographyGlobe ufs={[...recognizedSiglas]} municipios7={[...recognizedMuniById7.keys()]} byUf={coverage.byUf} byMuni={coverage.byMuni} />
          ) : (<>
          {!activeUf && (
            <div
              role="group"
              aria-label="Filtrar mapa por região do Brasil"
              className="flex flex-wrap items-center gap-1"
            >
              <button
                type="button"
                aria-pressed={activeRegion === null}
                onClick={() => {
                  setActiveRegion(null);
                  setHoveredId(null);
                }}
                className={cn(
                  'rounded-md border px-2 py-0.5 text-[11px] font-medium transition-colors',
                  activeRegion === null
                    ? 'border-white/30 bg-white/[0.10] text-foreground'
                    : 'border-border/50 text-muted-foreground hover:border-white/25 hover:text-foreground',
                )}
              >
                Brasil
              </button>
              {BRAZIL_REGIONS.map((region) => {
                const count = recognizedRegions.get(region.id)?.length ?? 0;
                const selected = activeRegion === region.id;
                return (
                  <button
                    key={region.id}
                    type="button"
                    aria-pressed={selected}
                    onClick={() => {
                      setActiveRegion((cur) => (cur === region.id ? null : region.id));
                      setHoveredId(null);
                      setPointerPos(null);
                    }}
                    onMouseEnter={() => {
                      if (isRegionOverview) setHoveredId(region.id);
                    }}
                    onMouseLeave={() => {
                      if (isRegionOverview) setHoveredId(null);
                    }}
                    className={cn(
                      'inline-flex items-center gap-1 rounded-md border px-2 py-0.5 text-[11px] font-medium transition-colors',
                      selected
                        ? 'border-white/30 bg-white/[0.10] text-foreground'
                        : count > 0
                          ? 'border-border/60 text-foreground/85 hover:border-white/25 hover:bg-white/[0.05]'
                          : 'border-border/40 text-muted-foreground/70 hover:border-white/20 hover:text-muted-foreground',
                    )}
                  >
                    <span>{region.label}</span>
                    {count > 0 && (
                      <span className="font-mono text-[10px] text-muted-foreground">{count}</span>
                    )}
                  </button>
                );
              })}
            </div>
          )}

          <div
            ref={mapContainerRef}
            className="relative"
            onMouseLeave={() => {
              setHoveredId(null);
              setPointerPos(null);
            }}
          >
            <svg
              viewBox={viewBox}
              className="mx-auto block h-80 w-full sm:h-96 lg:h-[26rem]"
              role="img"
              aria-label={
                activeUfEntry
                  ? `Mapa de municípios de ${activeUfEntry.name} (${activeUfEntry.sigla})`
                  : activeRegionMeta
                    ? `Mapa da região ${activeRegionMeta.label} com estados identificados`
                    : divisionMode === 'region'
                      ? 'Mapa do Brasil dividido por regiões'
                      : 'Mapa do Brasil com estados identificados'
              }
            >
              <defs>
                <filter id={`${clipPrefix}-uf-glow`} x="-15%" y="-15%" width="130%" height="130%">
                  <feDropShadow dx="0" dy="0" stdDeviation="0.45" floodColor="#ffffff" floodOpacity="0.32" />
                </filter>
                {activeUf && activeUfPath && (
                  <clipPath id={`${clipPrefix}-uf-clip`}>
                    <path d={activeUfPath.d} />
                  </clipPath>
                )}
              </defs>

              <g transform={BRAZIL_UF_GROUP_TRANSFORM}>
                {BRAZIL_UF_PATHS.map(({ sigla, d }) => {
                  const isRecognized = recognizedSiglas.has(sigla);
                  const region = REGION_BY_SIGLA.get(sigla)!;
                  const regionHasData = recognizedRegions.has(region.id);
                  const isFocusedUf = activeUf === sigla;

                  if (activeUf) {
                    return (
                      <path
                        key={sigla}
                        d={d}
                        fill={isFocusedUf ? 'rgba(255, 255, 255, 0.08)' : '#121318'}
                        stroke={isFocusedUf ? 'rgba(255, 255, 255, 0.55)' : 'rgba(255, 255, 255, 0.08)'}
                        strokeWidth={isFocusedUf ? 1 : 0.45}
                        vectorEffect="non-scaling-stroke"
                        opacity={isFocusedUf ? 1 : 0.4}
                      />
                    );
                  }

                  // Overview grouped by IBGE macroregions
                  if (isRegionOverview) {
                    const isRegionHovered = hoveredId === region.id;
                    const fill = regionHasData
                      ? (isRegionHovered ? 'rgba(255, 255, 255, 0.34)' : region.fillActive)
                      : (isRegionHovered ? '#23262f' : '#16181e');
                    const stroke = isRegionHovered
                      ? 'rgba(255, 255, 255, 0.92)'
                      : regionHasData
                        ? 'rgba(255, 255, 255, 0.36)'
                        : 'rgba(255, 255, 255, 0.14)';

                    return (
                      <path
                        key={sigla}
                        d={d}
                        fill={fill}
                        stroke={stroke}
                        strokeWidth={isRegionHovered ? 0.95 : 0.5}
                        filter={regionHasData ? `url(#${clipPrefix}-uf-glow)` : undefined}
                        vectorEffect="non-scaling-stroke"
                        className="cursor-pointer transition-colors outline-none"
                        tabIndex={0}
                        role="button"
                        aria-label={`Região ${region.label} (${sigla})${regionHasData ? ' — na base' : ''}. Clique para ampliar região`}
                        onMouseEnter={(event) => {
                          setHoveredId(region.id);
                          updatePointerPos(event);
                        }}
                        onMouseMove={updatePointerPos}
                        onMouseLeave={() => setHoveredId((prev) => (prev === region.id ? null : prev))}
                        onFocus={() => {
                          setHoveredId(region.id);
                          setPointerPos(null);
                        }}
                        onBlur={() => setHoveredId((prev) => (prev === region.id ? null : prev))}
                        onClick={() => {
                          setPointerPos(null);
                          setActiveRegion(region.id);
                        }}
                        onKeyDown={(event) => {
                          if (event.key === 'Enter' || event.key === ' ') {
                            event.preventDefault();
                            setPointerPos(null);
                            setActiveRegion(region.id);
                          }
                        }}
                      />
                    );
                  }

                  // Individual UF view (either full Brazil or zoomed into an activeRegion)
                  const inActiveRegion = !activeRegionMeta || activeRegionMeta.siglas.includes(sigla);
                  const isHovered = hoveredId === sigla;
                  const ufMeta = UF_BY_SIGLA.get(sigla);
                  const fill = !inActiveRegion
                    ? '#111217'
                    : isRecognized
                      ? (isHovered ? 'rgba(255, 255, 255, 0.30)' : 'rgba(255, 255, 255, 0.16)')
                      : (isHovered ? '#23262f' : '#16181e');

                  return (
                    <path
                      key={sigla}
                      d={d}
                      fill={fill}
                      stroke={
                        !inActiveRegion
                          ? 'rgba(255, 255, 255, 0.08)'
                          : isHovered
                            ? 'rgba(255, 255, 255, 0.95)'
                            : isRecognized
                              ? 'rgba(255, 255, 255, 0.72)'
                              : 'rgba(255, 255, 255, 0.16)'
                      }
                      strokeWidth={!inActiveRegion ? 0.4 : isHovered ? 1.3 : isRecognized ? 0.85 : 0.45}
                      opacity={inActiveRegion ? 1 : 0.35}
                      filter={inActiveRegion && isRecognized ? `url(#${clipPrefix}-uf-glow)` : undefined}
                      vectorEffect="non-scaling-stroke"
                      className={cn(inActiveRegion ? 'cursor-pointer' : 'cursor-default', 'transition-colors outline-none')}
                      tabIndex={inActiveRegion ? 0 : -1}
                      role={inActiveRegion ? 'button' : undefined}
                      aria-label={
                        inActiveRegion
                          ? `${ufMeta?.name ?? sigla} (${sigla})${isRecognized ? ' — na base' : ''}. Clique para ver municípios`
                          : undefined
                      }
                      onMouseEnter={(event) => {
                        if (!inActiveRegion) return;
                        setHoveredId(sigla);
                        updatePointerPos(event);
                      }}
                      onMouseMove={(event) => {
                        if (inActiveRegion) updatePointerPos(event);
                      }}
                      onMouseLeave={() => setHoveredId((prev) => (prev === sigla ? null : prev))}
                      onFocus={() => {
                        if (!inActiveRegion) return;
                        setHoveredId(sigla);
                        setPointerPos(null);
                      }}
                      onBlur={() => setHoveredId((prev) => (prev === sigla ? null : prev))}
                      onClick={() => {
                        if (!inActiveRegion) return;
                        setFocusedMuniId(null);
                        setPointerPos(null);
                        setActiveUf(sigla);
                      }}
                      onKeyDown={(event) => {
                        if (!inActiveRegion) return;
                        if (event.key === 'Enter' || event.key === ' ') {
                          event.preventDefault();
                          setFocusedMuniId(null);
                          setPointerPos(null);
                          setActiveUf(sigla);
                        }
                      }}
                    />
                  );
                })}

                {activeUf && muniPaths.length > 0 && (
                  <g clipPath={`url(#${clipPrefix}-uf-clip)`}>
                    {muniPaths.map((muni) => {
                      const hasSpecificMunis = recognizedMuniById7.size > 0;
                      const isInDataset = recognizedMuniById7.has(muni.id);
                      const isFocused = focusedMuniId === muni.id;
                      const isHovered = hoveredId === muni.id;
                      const muniLabel = String(
                        muni.properties.nome ?? recognizedMuniById7.get(muni.id) ?? municipioNome(muni.id),
                      );
                      const fill = isFocused || isHovered
                        ? 'rgba(255, 255, 255, 0.30)'
                        : hasSpecificMunis
                          ? (isInDataset ? 'rgba(255, 255, 255, 0.17)' : '#181a20')
                          : 'rgba(255, 255, 255, 0.10)';

                      return (
                        <path
                          key={muni.id}
                          d={muni.d}
                          fill={fill}
                          stroke={
                            isFocused || isHovered || isInDataset
                              ? 'rgba(255, 255, 255, 0.78)'
                              : 'rgba(255, 255, 255, 0.20)'
                          }
                          strokeWidth={isFocused || isHovered ? 1.1 : 0.45}
                          filter={isInDataset ? `url(#${clipPrefix}-uf-glow)` : undefined}
                          vectorEffect="non-scaling-stroke"
                          className="cursor-pointer transition-colors outline-none"
                          tabIndex={0}
                          role="button"
                          aria-label={`${muniLabel} · IBGE ${muni.id}${isInDataset ? ' — na base' : ''}`}
                          onMouseEnter={(event) => {
                            setHoveredId(muni.id);
                            updatePointerPos(event);
                          }}
                          onMouseMove={updatePointerPos}
                          onMouseLeave={() => setHoveredId((prev) => (prev === muni.id ? null : prev))}
                          onFocus={() => {
                            setHoveredId(muni.id);
                            setPointerPos(null);
                          }}
                          onBlur={() => setHoveredId((prev) => (prev === muni.id ? null : prev))}
                          onClick={() => setFocusedMuniId((cur) => (cur === muni.id ? null : muni.id))}
                        />
                      );
                    })}
                  </g>
                )}
              </g>

              {isRegionOverview && BRAZIL_REGIONS.map((region) => {
                const center = REGION_CENTROIDS.get(region.id);
                if (!center) return null;
                const count = recognizedRegions.get(region.id)?.length ?? 0;
                const hasData = count > 0;
                return (
                  <g key={`reg-lbl-${region.id}`} pointerEvents="none">
                    <text
                      x={center.x}
                      y={center.y - 0.3}
                      fontSize={1.35}
                      fontWeight={hasData ? 700 : 500}
                      fill={hasData ? '#ffffff' : 'rgba(228, 228, 231, 0.42)'}
                      textAnchor="middle"
                      dominantBaseline="central"
                    >
                      {region.shortLabel}
                    </text>
                    <text
                      x={center.x}
                      y={center.y + 1.25}
                      fontSize={0.9}
                      fontWeight={500}
                      fill={hasData ? 'rgba(255, 255, 255, 0.72)' : 'rgba(228, 228, 231, 0.30)'}
                      textAnchor="middle"
                      dominantBaseline="central"
                    >
                      {count}/{region.siglas.length} UFs
                    </text>
                  </g>
                );
              })}

              {!activeUf && !isRegionOverview && BRAZIL_UF_PATHS.map(({ sigla }) => {
                if (activeRegionMeta && !activeRegionMeta.siglas.includes(sigla)) return null;
                const centroid = ufCentroid(sigla);
                if (!centroid) return null;
                const isRecognized = recognizedSiglas.has(sigla);
                const fontSize = activeRegionMeta ? 0.65 : 0.95;
                return (
                  <text
                    key={`lbl-${sigla}`}
                    x={centroid.x}
                    y={centroid.y}
                    fontSize={fontSize}
                    fontWeight={isRecognized ? 700 : 500}
                    fill={isRecognized ? '#ffffff' : 'rgba(228, 228, 231, 0.42)'}
                    textAnchor="middle"
                    dominantBaseline="central"
                    pointerEvents="none"
                  >
                    {sigla}
                  </text>
                );
              })}
            </svg>

            {(() => {
              const tooltipTargetId = hoveredId;
              if (!tooltipTargetId) return null;

              const isMuniTooltip = Boolean(activeUf);
              const isRegionTooltip = isRegionOverview;
              const regionInfo = isRegionTooltip ? REGION_BY_ID.get(tooltipTargetId as RegionPresetId) : undefined;
              const ufInfo = !isMuniTooltip && !isRegionTooltip ? UF_BY_SIGLA.get(tooltipTargetId) : undefined;
              const muniTitle = isMuniTooltip
                ? String(
                  muniPaths.find((item) => item.id === tooltipTargetId)?.properties.nome
                  ?? recognizedMuniById7.get(tooltipTargetId)
                  ?? municipioNome(tooltipTargetId),
                )
                : null;
              if (isRegionTooltip && !regionInfo) return null;
              if (!isMuniTooltip && !isRegionTooltip && !ufInfo) return null;

              const summary = isMuniTooltip
                ? coverage.byMuni.get(tooltipTargetId)
                : isRegionTooltip
                  ? coverage.byRegion.get(tooltipTargetId as RegionPresetId)
                  : coverage.byUf.get(tooltipTargetId);
              const vars = summary?.variables ?? [];
              const shownVars = vars.slice(0, MAX_TOOLTIP_VARS);
              const extraVars = vars.length - shownVars.length;
              const regionPresentUfs = regionInfo ? (recognizedRegions.get(regionInfo.id) ?? []) : [];

              const containerWidth = mapContainerRef.current?.clientWidth ?? 480;
              const containerHeight = mapContainerRef.current?.clientHeight ?? 416;
              const placeLeft = pointerPos ? pointerPos.x > containerWidth * 0.56 : false;
              const style = pointerPos
                ? {
                  top: `${Math.max(6, Math.min(pointerPos.y + 12, Math.max(6, containerHeight - 110)))}px`,
                  ...(placeLeft
                    ? { right: `${Math.max(6, containerWidth - pointerPos.x + 12)}px` }
                    : { left: `${Math.max(6, pointerPos.x + 12)}px` }),
                }
                : { top: '8px', left: '8px' };

              return (
                <div
                  role="tooltip"
                  style={style}
                  className="pointer-events-none absolute z-30 w-56 max-w-[calc(100%-12px)] rounded-lg border border-border bg-[#0d0f14]/95 px-3 py-2 text-xs shadow-xl backdrop-blur-sm"
                >
                  <div className="flex items-baseline justify-between gap-2 border-b border-border/60 pb-1">
                    <strong className="truncate font-semibold text-foreground">
                      {isRegionTooltip
                        ? `Região ${regionInfo!.label}`
                        : isMuniTooltip
                          ? `${muniTitle} · ${activeUf}`
                          : `${ufInfo!.sigla} · ${ufInfo!.name}`}
                    </strong>
                    <span className="shrink-0 font-mono text-[10px] text-muted-foreground">
                      {isRegionTooltip
                        ? `${regionPresentUfs.length}/${regionInfo!.siglas.length} UFs`
                        : `IBGE ${isMuniTooltip ? tooltipTargetId : ufInfo!.ibgeCode}`}
                    </span>
                  </div>

                  {summary ? (
                    <div className="mt-1.5 space-y-1">
                      {isRegionTooltip && regionPresentUfs.length > 0 && (
                        <p className="font-mono text-[10px] text-muted-foreground">
                          UFs: {regionPresentUfs.join(', ')}
                        </p>
                      )}
                      {shownVars.length > 0 ? (
                        <ul className="space-y-0.5">
                          {shownVars.map((item) => (
                            <li key={item.name} className="flex items-baseline justify-between gap-2 text-[11px]">
                              <span className="truncate font-mono text-foreground/90">{item.name}</span>
                              <span className="shrink-0 font-mono text-[10px] text-muted-foreground">
                                {item.periodRange
                                  ? `(${item.periodRange})`
                                  : item.sampleValue !== undefined
                                    ? item.sampleValue
                                    : `${item.count} obs.`}
                              </span>
                            </li>
                          ))}
                        </ul>
                      ) : (
                        <p className="text-[11px] text-muted-foreground">
                          {summary.rowCount.toLocaleString('pt-BR')}{' '}
                          {summary.rowCount === 1 ? 'registro na base' : 'registros na base'}
                          {summary.overallPeriod ? ` (${summary.overallPeriod})` : ''}
                        </p>
                      )}
                      {extraVars > 0 && (
                        <p className="text-[10px] text-muted-foreground">
                          + {extraVars} {extraVars === 1 ? 'outra variável' : 'outras variáveis'}
                        </p>
                      )}
                      <p className="border-t border-border/40 pt-1 text-[10px] text-muted-foreground">
                        {summary.rowCount.toLocaleString('pt-BR')}{' '}
                        {summary.rowCount === 1 ? 'registro' : 'registros'}
                        {isRegionTooltip
                          ? ' · clique para ampliar região'
                          : !isMuniTooltip
                            ? ' · clique para municípios'
                            : ''}
                      </p>
                    </div>
                  ) : (
                    <p className="mt-1.5 text-[11px] text-muted-foreground">
                      Sem registros nesta base
                      {isRegionTooltip
                        ? ' · clique para ampliar região'
                        : !isMuniTooltip
                          ? ' · clique para ver municípios'
                          : ''}
                    </p>
                  )}
                </div>
              );
            })()}

            {muniLoading && (
              <div className="pointer-events-none absolute inset-0 grid place-items-center bg-black/45 text-xs text-muted-foreground">
                Carregando municípios de {activeUf}…
              </div>
            )}
          </div>

          {muniError && (
            <p className="text-xs text-muted-foreground">{muniError}</p>
          )}

          <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground">
            <span className="truncate">
              {activeUf ? (
                activeMuniName && activeMuniReadoutId ? (
                  <>
                    <strong className="font-semibold text-foreground">{activeMuniName}</strong>
                    {' · '}IBGE {activeMuniReadoutId}
                    {recognizedMuniById7.has(activeMuniReadoutId) ? ' · na base' : ''}
                  </>
                ) : (
                  `Passe ou clique em um município de ${activeUf}`
                )
              ) : hoveredRegionMeta ? (
                <>
                  <strong className="font-semibold text-foreground">Região {hoveredRegionMeta.label}</strong>
                  {' · '}{recognizedRegions.get(hoveredRegionMeta.id)?.length ?? 0}/{hoveredRegionMeta.siglas.length} UFs na base
                </>
              ) : activeUfReadoutEntry ? (
                <>
                  <strong className="font-semibold text-foreground">
                    {activeUfReadoutEntry.sigla} · {activeUfReadoutEntry.name}
                  </strong>
                  {' · '}IBGE {activeUfReadoutEntry.ibgeCode}
                  {recognizedSiglas.has(activeUfReadoutEntry.sigla) ? ' · na base' : ''}
                </>
              ) : isRegionOverview ? (
                'Clique em uma região para ampliar os estados'
              ) : (
                'Clique em uma UF para abrir os municípios'
              )}
            </span>

            <span className="inline-flex shrink-0 items-center gap-2 text-[11px]">
              <span className="inline-flex items-center gap-1">
                <i className="inline-block size-2.5 rounded-xs border border-white/80 bg-white/25 shadow-[0_0_6px_rgba(255,255,255,0.4)]" aria-hidden />
                Na base
              </span>
              <span className="inline-flex items-center gap-1">
                <i className="inline-block size-2.5 rounded-xs border border-white/20 bg-[#16181e]" aria-hidden />
                Demais
              </span>
            </span>
          </div>
          </>)}
        </aside>
      </div>
    </section>
  );
}
