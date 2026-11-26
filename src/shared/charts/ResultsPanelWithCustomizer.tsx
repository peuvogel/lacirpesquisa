import { RegressionCoefficients } from '@/features/tests/shared/RegressionCoefficients';
import {
  lazy,
  Suspense,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type MouseEvent as ReactMouseEvent,
  type ReactNode,
} from 'react';
import { ArrowLeftRightIcon, ArrowUpDownIcon, CheckIcon, Maximize2Icon } from 'lucide-react';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { ChartCanvas, DEFAULT_CHART_HEIGHT, clampChartHeight } from './ChartCanvas';
import { ChartCustomizer } from './ChartCustomizer';
import { ChartEditPanel } from './ChartEditPanel';
import { DownloadPngButton } from './DownloadPngButton';
import {
  ChartOverlayIconButton,
  PencilIcon,
} from './ChartOverlayIconButton';
import {
  applyChartOverrides,
  isAxisFlippableChart,
  isSortableChart,
  SORT_ORDER_OPTIONS,
  VALID_SORT_ORDERS,
  type ChartSortOrder,
  type ChartStyleOverrides,
} from './chartOverrides';
import { exportCanvasPng } from './useChartExport';
import {
  useChartCustomizer,
  type AnnotationDefinition,
  type ChartPreset,
} from './useChartCustomizer';
import { usePresenceList } from './usePresenceList';
import { capabilityDefaults } from './chartCapabilities';
import { InterpretationText } from '@/routes/estatistica/InterpretationText';
import { CopyResultsButton } from '@/routes/estatistica/CopyResultsButton';
import { GeneralResultsCopyBox } from '@/routes/estatistica/GeneralResultsCopyBox';
import { formatResultReport } from '@/routes/estatistica/resultReport';
import type { ResultMetric } from '@/routes/estatistica/ResultsPanel';
import { ResultMetricCard } from '@/routes/estatistica/ResultMetricCard';
import { RevealOnScroll } from '@/shared/flow/RevealOnScroll';
import { cn } from '@/lib/utils';
import { useStatisticsSession } from '@/shared/session/StatisticsSessionProvider';
import {
  formatStudyContextLines,
  formatStudyContextSubtitle,
  normalizeStudyContextKey,
  readStudyContext,
} from '@/features/tests/shared/studyContext';
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import './statisticalFigures.css';
import { basicStatisticalFigures } from './basicStatisticalFigures';
import { formatAiReport } from '@/routes/estatistica/resultReport';
import { AnalysisAuditContext, PreparedFiguresContext, PValue } from '@/features/tests/shared/significance';

const StatisticalFigureGallery = lazy(() => import('./StatisticalFigureGallery').then((module) => ({ default: module.StatisticalFigureGallery })));

export interface ResultsPanelWithCustomizerProps<T> {
  title: string;
  /** Encaixe ao lado do título — hoje o "i" de pressupostos. */
  titleInfo?: ReactNode;
  metrics: ResultMetric[];
  engineOutput: T;
  presets: ChartPreset<T>[];
  defaultPresetId: string;
  annotations?: AnnotationDefinition[];
  interpretation: string[];
  exportFilename?: string;
  actions?: ReactNode;
  /** Logo depois dos resultados gerais (ex.: a tabela de comparações par a par da ANOVA e do Kruskal-Wallis). */
  afterMetrics?: ReactNode;
  /** Stable statistical test id used to scope saved visual preferences. */
  preferenceScopeId?: string;
  alpha?: number;
}

function preferenceToken(value: string): string {
  return value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');
}

function readStoredOverrides(value: unknown): ChartStyleOverrides | undefined {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return undefined;
  const source = value as Record<string, unknown>;
  const next: ChartStyleOverrides = {};
  if (typeof source.height === 'number') next.height = clampChartHeight(source.height);
  if (typeof source.title === 'string') next.title = source.title;
  if (typeof source.subtitle === 'string') next.subtitle = source.subtitle;
  if (typeof source.axisX === 'string') next.axisX = source.axisX;
  if (typeof source.axisY === 'string') next.axisY = source.axisY;
  if (typeof source.barThickness === 'number') next.barThickness = source.barThickness;
  if (typeof source.flipAxes === 'boolean') next.flipAxes = source.flipAxes;
  if (typeof source.categoryPercentage === 'number') {
    next.categoryPercentage = source.categoryPercentage;
  }
  if (
    typeof source.sortOrder === 'string'
    && VALID_SORT_ORDERS.has(source.sortOrder as ChartSortOrder)
    && source.sortOrder !== 'original'
  ) {
    next.sortOrder = source.sortOrder as ChartSortOrder;
  }
  for (const key of ['categoryLabels', 'datasetLabels', 'hiddenCategories', 'hiddenSeries', 'colors'] as const) {
    const stored = source[key];
    if (Array.isArray(stored) && stored.every((item) => typeof item === 'string')) {
      next[key] = [...stored];
    }
  }
  if (
    source.annotationToggles
    && typeof source.annotationToggles === 'object'
    && !Array.isArray(source.annotationToggles)
  ) {
    next.annotationToggles = Object.fromEntries(
      Object.entries(source.annotationToggles as Record<string, unknown>)
        .filter((entry): entry is [string, boolean] => typeof entry[1] === 'boolean'),
    );
  }
  return Object.keys(next).length > 0 ? next : undefined;
}

function isInsideEditChrome(target: EventTarget | null): boolean {
  if (!(target instanceof Element)) return false;
  return Boolean(
    target.closest(
      '[data-lacir-chart-edit-panel], [data-slot="select-content"], [data-slot="select-item"], [data-slot="select-trigger"], [data-radix-popper-content-wrapper]',
    ),
  );
}

/**
 * Results panel with compact on-screen charts (high-res on PNG download).
 * Gallery: 2 per row; odd last chart spans full width.
 */
export function ResultsPanelWithCustomizer<T>({
  title,
  titleInfo,
  metrics,
  engineOutput,
  presets,
  defaultPresetId,
  annotations,
  interpretation,
  exportFilename = 'grafico-lacirstat.png',
  actions,
  afterMetrics,
  preferenceScopeId,
  alpha = 0.05,
}: ResultsPanelWithCustomizerProps<T>) {
  const { dataset, visualPreferences, setVisualPreferences } = useStatisticsSession();
  const audit = useContext(AnalysisAuditContext);
  const preparedFigures = useContext(PreparedFiguresContext);
  const canvasRefs = useRef<Map<string, HTMLCanvasElement>>(new Map());
  const expandedCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const expandButtonRefs = useRef<Map<string, HTMLButtonElement>>(new Map());
  const visualPreferencesRef = useRef(visualPreferences);
  const [overridesById, setOverridesById] = useState<Record<string, ChartStyleOverrides>>({});
  const statisticalFigures = useMemo(() => preparedFigures ?? (preferenceScopeId
    ? basicStatisticalFigures(preferenceScopeId, engineOutput, dataset?.sourceLabel, dataset ? String(dataset.confirmedAt) : undefined)
    : []), [preparedFigures, preferenceScopeId, engineOutput, dataset?.sourceLabel, dataset?.confirmedAt]);
  const displayMetrics = useMemo(() => metrics.map((metric) => ({ ...metric,
    pValue: metric.pValue ?? (/^(p\b|valor.?p)/i.test(metric.label) && engineOutput && typeof engineOutput === 'object' && 'result' in engineOutput
      ? (engineOutput as { result: { p?: number; pValue?: number } }).result.p ?? (engineOutput as { result: { pValue?: number } }).result.pValue : undefined),
  })), [metrics, engineOutput]);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [exportError, setExportError] = useState<string | null>(null);
  const editingIdRef = useRef<string | null>(null);
  editingIdRef.current = editingId;

  const datasetScope = dataset?.table?.id
    ?? (dataset ? `${preferenceToken(dataset.sourceLabel)}-${dataset.confirmedAt}` : 'sem-dados');
  const testScope = preferenceScopeId ?? (preferenceToken(title) || 'resultado');
  const studyContext = readStudyContext(visualPreferences, normalizeStudyContextKey(testScope));
  const contextSubtitle = formatStudyContextSubtitle(studyContext);
  const contextLines = formatStudyContextLines(studyContext);
  const reportInterpretation = useMemo(
    () => (contextLines.length ? [...contextLines, ...interpretation] : interpretation),
    [contextLines, interpretation],
  );
  const preferencePrefix = `charts:${datasetScope}:${testScope}`;
  const preferenceKey = useCallback(
    (presetId: string) => `${preferencePrefix}:${presetId}`,
    [preferencePrefix],
  );

  useEffect(() => {
    visualPreferencesRef.current = visualPreferences;
    const restored: Record<string, ChartStyleOverrides> = {};
    for (const preset of presets) {
      const stored = readStoredOverrides(visualPreferences[preferenceKey(preset.id)]);
      if (stored) restored[preset.id] = stored;
    }
    setOverridesById(restored);
  }, [preferenceKey, presets, visualPreferences]);

  const persistOverrides = useCallback((id: string, next: ChartStyleOverrides) => {
    setOverridesById((current) => ({ ...current, [id]: next }));
    const nextPreferences = {
      ...visualPreferencesRef.current,
      [preferenceKey(id)]: next,
    };
    visualPreferencesRef.current = nextPreferences;
    setVisualPreferences(nextPreferences);
  }, [preferenceKey, setVisualPreferences]);

  const removeStoredOverrides = useCallback((id: string) => {
    setOverridesById((current) => {
      const next = { ...current };
      delete next[id];
      return next;
    });
    const nextPreferences = { ...visualPreferencesRef.current };
    delete nextPreferences[preferenceKey(id)];
    visualPreferencesRef.current = nextPreferences;
    setVisualPreferences(nextPreferences);
  }, [preferenceKey, setVisualPreferences]);

  const customizer = useChartCustomizer({
    presets,
    enabled: statisticalFigures.length === 0,
    defaultPresetId,
    engineOutput,
    annotations,
  });

  const presenceCharts = usePresenceList(customizer.visibleCharts);
  const activeCount = presenceCharts.filter((item) => item.phase !== 'exit').length;
  const editingItem =
    editingId == null
      ? undefined
      : presenceCharts.find((item) => item.id === editingId) ??
        customizer.visibleCharts.find((item) => item.id === editingId);
  const effectiveToggles = useCallback(
    (item: (typeof customizer.charts)[number]) => ({
      ...capabilityDefaults(item.preset.capabilities),
      ...(overridesById[item.id]?.annotationToggles ?? {}),
    }),
    [overridesById],
  );

  const setChartTypePreset = customizer.setChartTypePreset;
  const beginEditing = useCallback(
    (id: string) => {
      setChartTypePreset(id);
      setEditingId(id);
    },
    [setChartTypePreset],
  );

  const handleCanvasReady = useCallback((id: string, canvas: HTMLCanvasElement | null) => {
    if (canvas) canvasRefs.current.set(id, canvas);
    else canvasRefs.current.delete(id);
  }, []);

  // Click outside edit menu closes it (edits already persisted live).
  // Click on another chart switches editing target.
  useEffect(() => {
    if (!editingId) return;

    const onPointerDown = (event: PointerEvent) => {
      const target = event.target;
      if (isInsideEditChrome(target)) return;

      const chartCard =
        target instanceof Element ? target.closest<HTMLElement>('[data-chart-id]') : null;
      if (chartCard) {
        const nextId = chartCard.dataset.chartId;
        if (nextId && nextId !== editingIdRef.current) {
          beginEditing(nextId);
        }
        return;
      }

      setEditingId(null);
    };

    document.addEventListener('pointerdown', onPointerDown, true);
    return () => document.removeEventListener('pointerdown', onPointerDown, true);
  }, [editingId, beginEditing]);

  const presetOptions = useMemo(
    () =>
      presets.map((preset) => ({
        id: preset.id,
        label: preset.label,
        visualType: preset.visualType,
      })),
    [presets],
  );

  const slugFilename = (label: string, id: string) => {
    const base = exportFilename.replace(/\.png$/i, '');
    const slug = label
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '');
    return `${base}-${slug || id}.png`;
  };

  const onFocusParallax = (event: ReactMouseEvent<HTMLDivElement>) => {
    const el = event.currentTarget;
    if (!el.classList.contains('lacir-chart-focus--editing')) return;
    const rect = el.getBoundingClientRect();
    const px = (event.clientX - rect.left) / rect.width - 0.5;
    const py = (event.clientY - rect.top) / rect.height - 0.5;
    el.style.setProperty('--parallax-x', `${px * 5.5}deg`);
    el.style.setProperty('--parallax-y', `${-py * 5.5}deg`);
  };

  const resetParallax = (event: ReactMouseEvent<HTMLDivElement>) => {
    event.currentTarget.style.setProperty('--parallax-x', '0deg');
    event.currentTarget.style.setProperty('--parallax-y', '0deg');
  };

  const reportExportFailure = useCallback(() => {
    setExportError('Não foi possível exportar o gráfico em PNG. Tente novamente ou use a visualização ampliada.');
  }, []);

  const exportChart = useCallback((canvas: HTMLCanvasElement, filename: string) => {
    setExportError(null);
    const exported = exportCanvasPng(canvas, filename, reportExportFailure);
    if (!exported) reportExportFailure();
    return exported;
  }, [reportExportFailure]);

  const expandedItem = expandedId == null
    ? undefined
    : customizer.charts.find((item) => item.id === expandedId);
  const expandedChart = expandedItem
    ? applyChartOverrides(
        expandedItem.chart,
        {
          ...(overridesById[expandedItem.id] ?? {}),
          subtitle: overridesById[expandedItem.id]?.subtitle ?? (contextSubtitle || undefined),
          annotationToggles: effectiveToggles(expandedItem),
        },
        expandedItem.preset.capabilities,
      )
    : undefined;
  const availableExpandedHeight = typeof window === 'undefined'
    ? 640
    : Math.max(280, window.innerHeight - 240);
  const expandedHeight = expandedItem
    ? clampChartHeight(Math.min(
        Math.max(overridesById[expandedItem.id]?.height ?? DEFAULT_CHART_HEIGHT, 640),
        availableExpandedHeight,
      ))
    : clampChartHeight(availableExpandedHeight);

  return (
    <div className="space-y-6">
      {/* Cada bloco entra quando a rolagem chega nele, uma vez só: o resultado
          inteiro aparecendo de uma vez era um muro de números. Nada é
          desmontado — só a opacidade muda. */}
      <RevealOnScroll className="flex items-center gap-2">
        <h2 className="text-[15px] font-semibold tracking-[-0.01em] text-white">
          {title.includes(': resultados') ? 'Resultados' : title}
        </h2>
        {titleInfo}
      </RevealOnScroll>

      <RegressionCoefficients output={engineOutput} scope={preferenceScopeId} alpha={alpha} />

      {contextSubtitle && (
        <p
          role="note"
          aria-label="Contexto clínico aplicado"
          className="-mt-3 text-[12px] text-white/40"
        >
          {contextSubtitle}
        </p>
      )}

      <RevealOnScroll>
        <GeneralResultsCopyBox
          title={title}
          subtitle={contextSubtitle || undefined}
          metrics={metrics}
          copyText={formatResultReport(title, metrics, reportInterpretation)}
        >
          <div className="grid gap-x-6 gap-y-4 sm:grid-cols-2 lg:grid-cols-3">
            {displayMetrics.map((metric) => (
              <ResultMetricCard key={metric.label} metric={metric} />
            ))}
          </div>
        </GeneralResultsCopyBox>
      </RevealOnScroll>

      {afterMetrics && <RevealOnScroll>{afterMetrics}</RevealOnScroll>}

      {statisticalFigures.length > 0 && <Suspense fallback={<p role="status">Carregando gráficos…</p>}>
        <StatisticalFigureGallery figures={statisticalFigures} contextSubtitle={contextSubtitle || undefined} />
      </Suspense>}

      {statisticalFigures.length === 0 && <div>
      <RevealOnScroll className="grid items-start gap-4 lg:grid-cols-[minmax(0,1fr)_300px]">
        <div>
          {customizer.visibleCharts.length === 0 && presenceCharts.length === 0 ? (
            <p className="rounded-lg border border-border bg-[var(--color-surface)] px-4 py-6 text-sm text-muted-foreground">
              Selecione ao menos um tipo de gráfico na lista ao lado.
            </p>
          ) : null}

          <div className="grid grid-cols-1 gap-5 xl:grid-cols-2">
            {presenceCharts.map((item) => {
              const activeIndex = presenceCharts
                .filter((row) => row.phase !== 'exit')
                .findIndex((row) => row.id === item.id);
              const isLastOdd =
                item.phase !== 'exit' && activeCount % 2 === 1 && activeIndex === activeCount - 1;
              const isEditing = editingId === item.id;
              const isDimmed = editingId != null && !isEditing;
              const displayChart = applyChartOverrides(
                item.chart,
                {
                  ...(overridesById[item.id] ?? {}),
                  subtitle: overridesById[item.id]?.subtitle ?? (contextSubtitle || undefined),
                  annotationToggles: effectiveToggles(item),
                },
                item.preset.capabilities,
              );
              const baseChartHeight = clampChartHeight(
                overridesById[item.id]?.height ?? DEFAULT_CHART_HEIGHT,
              );
              const isHorizontalBar = (displayChart.options as { indexAxis?: 'x' | 'y' } | undefined)?.indexAxis === 'y';
              const chartHeight = isHorizontalBar
                ? Math.max(baseChartHeight, 100 + (displayChart.data.labels?.length ?? 0) * 26)
                : baseChartHeight;

              return (
                <article
                  key={item.id}
                  aria-label={`Gráfico: ${displayChart.ariaLabel}`}
                  tabIndex={0}
                  data-phase={item.phase}
                  data-chart-id={item.id}
                  className={cn(
                    'lacir-chart-card min-w-0',
                    isLastOdd && 'xl:col-span-2',
                    isEditing && 'lacir-chart-card--editing',
                    isDimmed && 'lacir-chart-card--dimmed',
                  )}
                >
                  <div
                    className={cn('lacir-chart-focus relative', isEditing && 'lacir-chart-focus--editing')}
                    onMouseMove={onFocusParallax}
                    onMouseLeave={resetParallax}
                  >
                    <ChartCanvas
                      type={displayChart.type}
                      data={displayChart.data}
                      options={displayChart.options}
                      ariaLabel={displayChart.ariaLabel}
                      height={chartHeight}
                      onCanvasReady={(canvas) => handleCanvasReady(item.id, canvas)}
                    />
                    <div className="pointer-events-none absolute top-1.5 right-1.5 z-10 flex items-center gap-1">
                      {isSortableChart(item.chart) && (
                        <div className="pointer-events-auto">
                          <Popover>
                            <PopoverTrigger asChild>
                              <ChartOverlayIconButton
                                label={`Ordenar ${item.label}`}
                              >
                                <ArrowUpDownIcon className="lacir-dl-btn__svg lacir-dl-btn__svg--stroke" />
                              </ChartOverlayIconButton>
                            </PopoverTrigger>
                            <PopoverContent align="end" className="w-48 p-1.5 z-[60]">
                              <p className="px-2 py-1 text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">
                                Reordenar gráfico
                              </p>
                              {SORT_ORDER_OPTIONS.map((option) => {
                                const active = (overridesById[item.id]?.sortOrder ?? 'original') === option.value;
                                return (
                                  <button
                                    key={option.value}
                                    type="button"
                                    aria-pressed={active}
                                    onClick={() => {
                                      const current = overridesById[item.id] ?? {};
                                      if (option.value === 'original') {
                                        const next = { ...current };
                                        delete next.sortOrder;
                                        if (Object.keys(next).length === 0) removeStoredOverrides(item.id);
                                        else persistOverrides(item.id, next);
                                      } else {
                                        persistOverrides(item.id, { ...current, sortOrder: option.value });
                                      }
                                    }}
                                    className={cn(
                                      'flex w-full items-center justify-between rounded-md px-2 py-1.5 text-left text-xs transition-colors hover:bg-muted/60',
                                      active && 'bg-primary/15 font-medium text-primary',
                                    )}
                                  >
                                    <span>{option.label}</span>
                                    {active && <CheckIcon className="size-3.5" aria-hidden />}
                                  </button>
                                );
                              })}
                            </PopoverContent>
                          </Popover>
                        </div>
                      )}
                      {isAxisFlippableChart(item.chart) && (
                        <div className="pointer-events-auto">
                          <ChartOverlayIconButton
                            label={`Inverter eixos de ${item.label}`}
                            onClick={() => {
                              const current = overridesById[item.id] ?? {};
                              const nextFlip = !current.flipAxes;
                              if (!nextFlip) {
                                const next = { ...current };
                                delete next.flipAxes;
                                if (Object.keys(next).length === 0) removeStoredOverrides(item.id);
                                else persistOverrides(item.id, next);
                              } else {
                                persistOverrides(item.id, { ...current, flipAxes: true });
                              }
                            }}
                          >
                            <ArrowLeftRightIcon className="lacir-dl-btn__svg lacir-dl-btn__svg--stroke" />
                          </ChartOverlayIconButton>
                        </div>
                      )}
                      <div className="pointer-events-auto">
                        <ChartOverlayIconButton
                          label={`Editar ${item.label}`}
                          onClick={() => {
                            if (editingId === item.id) {
                              setEditingId(null);
                              return;
                            }
                            beginEditing(item.id);
                          }}
                        >
                          <PencilIcon />
                        </ChartOverlayIconButton>
                      </div>
                      <div className="pointer-events-auto">
                        <ChartOverlayIconButton
                          ref={(node) => {
                            if (node) expandButtonRefs.current.set(item.id, node);
                            else expandButtonRefs.current.delete(item.id);
                          }}
                          label={`Ampliar ${item.label}`}
                          onClick={() => {
                            setEditingId(null);
                            setExpandedId(item.id);
                          }}
                        >
                          <Maximize2Icon className="lacir-dl-btn__svg lacir-dl-btn__svg--stroke" />
                        </ChartOverlayIconButton>
                      </div>
                      <div className="pointer-events-auto">
                        <DownloadPngButton
                          label={`Baixar ${item.label}`}
                          onClick={() => {
                            const canvas = canvasRefs.current.get(item.id);
                            if (canvas) exportChart(canvas, slugFilename(item.label, item.id));
                          }}
                        />
                      </div>
                    </div>
                  </div>
                </article>
              );
            })}
          </div>
        </div>

        <div className="lg:sticky lg:top-4">
          <ChartCustomizer
            presets={presetOptions}
            state={customizer.state}
            onPresetVisibleChange={customizer.setPresetVisible}
          />
        </div>
      </RevealOnScroll>

      <div className="mt-4">
        <DownloadPngButton
          wide
          label="Baixar todos"
          onClick={() => {
            for (const item of customizer.visibleCharts) {
              const canvas = canvasRefs.current.get(item.id);
              if (canvas) exportChart(canvas, slugFilename(item.label, item.id));
            }
          }}
        />
      </div>
      </div>}

      {exportError ? (
        <p
          role="alert"
          className="rounded-lg border border-destructive/30 bg-destructive/5 px-4 py-3 text-sm text-destructive"
        >
          {exportError}
        </p>
      ) : null}

      <RevealOnScroll>
        <InterpretationText paragraphs={reportInterpretation} />
      </RevealOnScroll>

      <RevealOnScroll className="flex flex-wrap items-center gap-3">

        {actions}
        {/* Só "Copiar para IA": o relatório para IA já traz tudo o que o "Copiar tudo" levava. */}
        <CopyResultsButton title={title} metrics={metrics} interpretation={reportInterpretation} label="Copiar para IA"
          aiReport={() => formatAiReport(formatResultReport(title, metrics, reportInterpretation), {
            teste: preferenceScopeId, alpha, intervaloDeConfianca: 0.95, metodo: defaultPresetId,
            origem: dataset?.sourceLabel,
            resultadosCompletos: engineOutput, graficos: statisticalFigures,
            auditoria: audit,
          })} />
      </RevealOnScroll>

      <Dialog open={!!editingItem} onOpenChange={(open) => { if (!open) setEditingId(null); }}>
      {editingItem ? (
        <DialogContent className="lacir-figure-expanded lacir-figure-edit-dialog sm:max-w-[min(96vw,1440px)]">
          <DialogHeader className="pr-10">
            <DialogTitle>Editar gráfico · {editingItem.label}</DialogTitle>
            <DialogDescription>Ajuste a aparência e acompanhe o resultado na prévia.</DialogDescription>
          </DialogHeader>
          <div className="lacir-figure-editor-layout">
            <div className="lacir-figure-editor-preview">
              {(() => {
                const preview = applyChartOverrides(editingItem.chart, {
                  ...(overridesById[editingItem.id] ?? {}),
                  subtitle: overridesById[editingItem.id]?.subtitle ?? (contextSubtitle || undefined),
                  annotationToggles: effectiveToggles(editingItem),
                }, editingItem.preset.capabilities);
                return <ChartCanvas type={preview.type} data={preview.data} options={preview.options}
                  ariaLabel={preview.ariaLabel} height={Math.max(500, overridesById[editingItem.id]?.height ?? 500)} />;
              })()}
            </div>
        <ChartEditPanel embedded
          open={editingId != null}
          onOpenChange={(open) => {
            if (!open) setEditingId(null);
          }}
          chartLabel={editingItem.label}
          chart={editingItem.chart}
          overrides={overridesById[editingItem.id] ?? {}}
          onOverridesChange={(next) => persistOverrides(editingItem.id, next)}
          annotations={(annotations ?? []).filter((def) =>
            editingItem.preset.capabilities.some((capability) => capability.id === def.id),
          )}
          annotationToggles={effectiveToggles(editingItem)}
          onAnnotationToggle={(id, value) => {
            const current = overridesById[editingItem.id] ?? {};
            persistOverrides(editingItem.id, {
              ...current,
              annotationToggles: {
                ...(current.annotationToggles ?? {}),
                [id]: value,
              },
            });
          }}
          onReset={() => {
            customizer.resetToDefault();
            removeStoredOverrides(editingItem.id);
          }}
        />
          </div>
        </DialogContent>
      ) : null}
      </Dialog>

      <Dialog
        open={expandedItem != null}
        onOpenChange={(open) => {
          if (!open) setExpandedId(null);
        }}
      >
        {expandedItem && expandedChart ? (
          <DialogContent
            showCloseButton={false}
            aria-describedby={`expanded-chart-description-${expandedItem.id}`}
            className="max-h-[94vh] max-w-[min(96vw,1400px)] overflow-y-auto p-5 sm:max-w-[min(96vw,1400px)]"
            onCloseAutoFocus={(event) => {
              event.preventDefault();
              expandButtonRefs.current.get(expandedItem.id)?.focus();
            }}
          >
            <DialogHeader className="pr-10">
              <DialogTitle>{expandedItem.label}</DialogTitle>
              <DialogDescription id={`expanded-chart-description-${expandedItem.id}`}>
                Visualização ampliada com os mesmos ajustes do gráfico principal.
              </DialogDescription>
            </DialogHeader>
            <ChartCanvas
              type={expandedChart.type}
              data={expandedChart.data}
              options={expandedChart.options}
              ariaLabel={expandedChart.ariaLabel}
              height={expandedHeight}
              onCanvasReady={(canvas) => {
                expandedCanvasRef.current = canvas;
              }}
            />
            <DialogFooter className="sm:justify-between">
              <DialogClose asChild>
                <Button type="button" variant="outline">Fechar ampliação</Button>
              </DialogClose>
              <Button
                type="button"
                onClick={() => {
                  const canvas = expandedCanvasRef.current;
                  if (canvas) exportChart(canvas, slugFilename(expandedItem.label, expandedItem.id));
                }}
              >
                Baixar PNG
              </Button>
            </DialogFooter>
          </DialogContent>
        ) : null}
      </Dialog>
    </div>
  );
}
