import { lazy, Suspense, useEffect, useMemo, useRef, useState } from 'react';
import { ChartNoAxesCombined, Maximize2 } from 'lucide-react';
import TopicTreeSelector from '@/components/ui/topicTree/TopicTreeSelector';
import { AnchoredFilterPopover } from '@/components/ui/topicTree/filters/AnchoredFilterPopover';
import { FilterTrigger } from '@/components/ui/topicTree/filters/FilterTrigger';
import type { TopicNode } from '@/components/ui/topicTree/types';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { ColorPicker } from '@/components/ui/ColorPicker';
import { ChartNumberControl } from './ChartNumberControl';
import { AnalysisInfo } from '@/shared/info/AnalysisInfo';
import { useStatisticsSession } from '@/shared/session/StatisticsSessionProvider';
import { FigureGuidesEditor } from './FigureGuidesEditor';
import type { FigureDrawingRequest } from './useFigureDirectEditing';
import { ChartEditPanel } from './ChartEditPanel';
import { figureEditorChart, figurePreferenceKey, invertFigureAxes, isAxisFlippableFigure, isSortableFigure, readFigureAppearance, serializableFigureAppearance, SORT_ORDER_OPTIONS, type BarSortOrder, type FigureAppearance } from './figureAppearance';
import {
  BRAZIL_CROP_OPTIONS,
  buildCssGradient,
  DEFAULT_THERMAL_STOPS,
  HEATMAP_PALETTES,
  resolveHeatmapScale,
  sampleGradientColor,
  type HeatmapPaletteId,
  type HeatmapScaleMode,
} from './mapGeoCrops';
import { CONTINENTS } from '@/geo/worldLocations';
import { ApexFigure } from './ApexFigure';
import { figure as makeFigure, type StatisticalFigure } from './statisticalFigures';
import { automaticDescriptiveSpec, defaultDescriptiveSpec, readDescriptiveCharts, type FigureDataset, type DescriptiveChartSpec, type SavedDescriptiveChart } from './descriptiveChart';
import { useFigureDataset } from './useFigureDataset';
import { useDescriptiveCharts } from './useDescriptiveCharts';
import { DescriptiveDataControls } from './DescriptiveDataControls';
import { geographicResultFigures } from './globe/geographicResults';
import './statisticalFigures.css';

import { SelectMenu } from '@/components/ui/select-menu';
const GeographicGlobe = lazy(() => import('./globe/GeographicGlobe').then((module) => ({ default: module.GeographicGlobe })));

export { figureCsv } from './figureExports';

export function StatisticalFigureGallery({ figures, title = 'Gráficos da análise', contextSubtitle, data }: {
  figures: StatisticalFigure[]; title?: string; contextSubtitle?: string; data?: FigureDataset | null;
}) {
  const { visualPreferences, setVisualPreferences } = useStatisticsSession();
  const preferences = useRef(visualPreferences);
  preferences.current = visualPreferences;
  const appearanceCache = useRef(new Map<string, { raw: unknown; style: FigureAppearance }>());
  const appearance = (figure: StatisticalFigure) => {
    const key = figurePreferenceKey(figure);
    const raw = visualPreferences[key];
    const previous = appearanceCache.current.get(key);
    if (previous && previous.raw === raw) return previous.style;
    const style = readFigureAppearance(raw);
    appearanceCache.current.set(key, { raw, style });
    return style;
  };
  const saveAppearance = (figure: StatisticalFigure, value: FigureAppearance) => {
    preferences.current = { ...preferences.current, [figurePreferenceKey(figure)]: serializableFigureAppearance(value) };
    setVisualPreferences(preferences.current);
  };
  const dataset = useFigureDataset(data);
  const geographicFigures = useMemo(() => geographicResultFigures(figures, dataset), [figures, dataset]);
  const context = useMemo(() => ({ statistic: figures[0]?.estatistica_id ?? 'descritiva', source: figures[0]?.fonte ?? dataset?.name ?? 'Tabela ativa', version: figures[0]?.data_version ?? dataset?.version ?? '' }), [dataset, figures]);
  const dataKey = `descriptive:${JSON.stringify([context.statistic, dataset?.name ?? context.source, dataset?.version ?? context.version])}`;
  const saved = useMemo(() => readDescriptiveCharts(visualPreferences[dataKey]), [visualPreferences, dataKey]);
  const rebuilt = useDescriptiveCharts(dataset, saved, context);
  const saveCharts = (next: SavedDescriptiveChart[]) => {
    preferences.current = { ...preferences.current, [dataKey]: JSON.parse(JSON.stringify(next)) };
    setVisualPreferences(preferences.current);
  };
  const base = figures.filter((figure, i) => figures.findIndex(({ figure_id }) => figure_id === figure.figure_id) === i);
  const custom = saved.filter(({ id }) => !base.some(({ figure_id }) => figure_id === id));
  const placeholders = custom.map(({ id, spec }) => makeFigure(context, id, spec.kind === 'histogram' ? 'bar' : spec.kind === 'ecdf' ? 'line' : spec.kind, 'Gráfico descritivo', 0, {
    descricao: 'Escolha variáveis para visualizar a tabela.', exemplo: '', xLabel: spec.x ?? '', yLabel: spec.y ?? '', series: [], descriptiveSpec: spec,
  }));
  const unique = [...base, ...placeholders].map((source) => rebuilt.figures.get(source.figure_id) ?? source);
  const updateSpec = (source: StatisticalFigure, spec: DescriptiveChartSpec) => {
    saveCharts([...saved.filter(({ id }) => id !== source.figure_id), { id: source.figure_id, spec }]);
    const style = { ...appearance(source) };
    for (const key of ['axisX', 'axisY', 'categoryLabels', 'datasetLabels', 'hiddenCategories', 'hiddenSeries', 'pointColors', 'guides'] as const) delete style[key];
    saveAppearance(source, style);
  };
  const [singleColumn, setSingleColumn] = useState(false);
  const [visible, setVisible] = useState(() => {
    const priority = [
      'model-coefficients',
      'calibration',
      'observed-fitted',
      'residual-fitted',
      'kaplan-meier',
      'series-observed-fitted',
      'paired-comparison',
      'summary-curve',
      'brazil-uf-heatmap',
      'world-country-heatmap',
      'temporal-observed',
      'group-outcome',
      'temporal-heatmap',
      'before-after',
      'world-country-comparison',
      'contingency-percent',
      'posthoc-heatmap',
      'exposure-outcome',
      'contingency-counts',
      'outcome-boxplot',
      'outcome-histogram',
      'group-size',
    ];
    const rank = (id: string) => { const index = priority.indexOf(id); return index < 0 ? priority.length : index; };
    return new Set([...unique].sort((a, b) => rank(a.figure_id) - rank(b.figure_id)).slice(0, 4).map(({ figure_id }) => figure_id).concat(geographicFigures.length ? ['geographic-globe'] : []));
  });
  const [pickerOpen, setPickerOpen] = useState(false);
  const hadGeography = useRef(geographicFigures.length > 0);
  useEffect(() => {
    if (geographicFigures.length && !hadGeography.current) setVisible((current) => new Set([...current, 'geographic-globe']));
    hadGeography.current = geographicFigures.length > 0;
  }, [geographicFigures.length]);
  const pickerNodes: TopicNode[] = [
    ...(geographicFigures.length ? [{ id: 'geographic-globe', label: 'Globo interativo', aliases: ['localização', 'mapa', 'geografia'], level: 'theme' as const }] : []),
    ...unique.map((figure) => ({ id: figure.figure_id, label: figure.titulo, aliases: [figure.descricao], level: 'theme' as const })),
  ];
  const selectedPickerNodes = pickerNodes.filter(({ id }) => visible.has(id));
  const [editingId, setEditingId] = useState<string | null>(null);
  const [drawingRequest, setDrawingRequest] = useState<(FigureDrawingRequest & { figureId: string }) | undefined>();
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const expandButton = useRef<HTMLElement | null>(null);
  const selected = unique.filter(({ figure_id }) => visible.has(figure_id));
  const editing = unique.find(({ figure_id }) => figure_id === editingId);
  const expanded = unique.find(({ figure_id }) => figure_id === expandedId);
  const activeFigure = editing ?? expanded;
  const editingSpec = editing && dataset ? saved.find(({ id }) => id === editing.figure_id)?.spec ?? automaticDescriptiveSpec(editing, dataset) : undefined;
  const pending = (id: string) => rebuilt.busy && saved.some((chart) => chart.id === id);
  if (!unique.length && !dataset) return null;

  return <section className="lacir-figure-dashboard" aria-label={title}>
    <header className="lacir-figure-dashboard__header">
      <div>
        <div className="lacir-figure-dashboard__title"><h2>{title}</h2>
          <AnalysisInfo title={title} detail="Escolha os gráficos que ajudam a entender sua análise. Use o botão de ampliar para examinar uma figura com mais espaço."
            example="Compare o histograma e o boxplot lado a lado para entender a distribuição dos valores." />
        </div>
      </div>
      <div className="flex flex-wrap items-center justify-end gap-2">
      {dataset && <button type="button" className="lacir-figure-button" disabled={saved.length >= 32} onClick={() => {
        const id = `descriptive-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
        saveCharts([...saved, { id, spec: defaultDescriptiveSpec(dataset) }]);
        setVisible((current) => new Set([...current, id])); setExpandedId(null); setEditingId(id);
      }}>+ Novo gráfico descritivo</button>}
      <button type="button" className="lacir-figure-button" aria-pressed={singleColumn} onClick={() => setSingleColumn((value) => !value)}>{singleColumn ? 'Duas colunas' : 'Uma coluna'}</button>
      <div className="w-full min-w-0 sm:w-64">
        <AnchoredFilterPopover open={pickerOpen} onOpenChange={setPickerOpen} ariaLabel="Gráficos disponíveis"
          contentClassName="w-[min(560px,calc(100vw-1.5rem))]"
          trigger={<FilterTrigger label="Gráficos" placeholder="Gráficos" aria-label="Escolher gráficos"
            selectedLabels={selectedPickerNodes.map(({ label }) => label)} open={pickerOpen} icon={ChartNoAxesCombined} compact />}>
          <TopicTreeSelector nodes={pickerNodes} selected={selectedPickerNodes.map(({ id }) => id)} onToggle={(ids) => setVisible(new Set(ids))}
            selectionMode="items" selectionSummary={`${selectedPickerNodes.length} de ${pickerNodes.length} gráficos`}
            searchPlaceholder="Pesquisar gráficos…" emptyLabel="Nenhum gráfico encontrado" />
        </AnchoredFilterPopover>
      </div>
      </div>
    </header>
    {!!geographicFigures.length && visible.has('geographic-globe') && <Suspense fallback={<p role="status">Carregando visualização geográfica…</p>}><GeographicGlobe figures={geographicFigures} /></Suspense>}
    {!selectedPickerNodes.length && <div className="lacir-figure-empty"><ChartNoAxesCombined size={28} aria-hidden /><p>Selecione os gráficos no menu acima para montar sua visualização.</p></div>}
    <div className={`lacir-figure-grid ${singleColumn ? 'lacir-figure-grid--single' : ''}`}>
      {selected.map((figure) => <article key={figure.figure_id} className="lacir-figure-card" aria-label={`Gráfico: ${figure.titulo}`}>
        {pending(figure.figure_id) && <p role="status" className="px-4 pt-3 text-sm text-muted-foreground">Atualizando gráfico…</p>}
        {rebuilt.errors[figure.figure_id] && <p role="alert" className="px-4 pt-3 text-sm text-destructive">{rebuilt.errors[figure.figure_id]}</p>}
        <ApexFigure figure={figure} contextSubtitle={contextSubtitle} appearance={appearance(figure)} onAppearanceChange={(style) => saveAppearance(figure, style)} onEdit={() => { expandButton.current = document.activeElement as HTMLElement; setExpandedId(null); setEditingId(figure.figure_id); }} onExpand={() => { expandButton.current = document.activeElement as HTMLElement; setExpandedId(figure.figure_id); }} />
      </article>)}
    </div>
    <Dialog open={!!activeFigure} onOpenChange={(open) => { if (!open) { setExpandedId(null); setEditingId(null); } }}>
      <DialogContent className={`lacir-figure-expanded ${editing ? 'lacir-figure-edit-dialog' : ''} sm:max-w-[min(96vw,1440px)]`}
        onCloseAutoFocus={(event) => { event.preventDefault(); expandButton.current?.focus(); }}>
        {activeFigure && <>
          <DialogHeader className="pr-10">
            <DialogTitle className="flex items-center gap-2"><Maximize2 size={17} aria-hidden />{editing ? `Editar gráfico · ${activeFigure.titulo}` : activeFigure.titulo}</DialogTitle>
            <DialogDescription>{editing ? 'Escolha os dados, ajuste a aparência e acompanhe a prévia.' : activeFigure.descricao}</DialogDescription>
          </DialogHeader>
          <div className={editing ? 'lacir-figure-editor-layout' : undefined}>
            <div className="lacir-figure-editor-preview">{pending(activeFigure.figure_id) && <p role="status">Atualizando gráfico…</p>}{rebuilt.errors[activeFigure.figure_id] && <p role="alert" className="text-destructive">{rebuilt.errors[activeFigure.figure_id]}</p>}<ApexFigure key={activeFigure.figure_id} figure={activeFigure} contextSubtitle={contextSubtitle} appearance={appearance(activeFigure)} drawingRequest={editing && drawingRequest?.figureId === editing.figure_id ? drawingRequest : undefined} onAppearanceChange={(style) => saveAppearance(activeFigure, style)} editing={!!editing} expanded /></div>
            {editing && <ChartEditPanel key={editing.figure_id} open embedded onOpenChange={(open) => { if (!open) setEditingId(null); }}
              chartLabel={editing.titulo} chart={figureEditorChart(editing)}
              overrides={appearance(editing)} onOverridesChange={(value) => saveAppearance(editing, { ...appearance(editing), ...value })}
              annotationToggles={{}} onAnnotationToggle={() => {}}
              onReset={() => saveAppearance(editing, {})}
              dataControls={dataset && editingSpec ? <>
                <DescriptiveDataControls dataset={dataset} value={editingSpec} busy={pending(editing.figure_id)} error={rebuilt.errors[editing.figure_id]}
                  onChange={(spec) => updateSpec(editing, spec)}
                  onRestore={base.some(({ figure_id }) => figure_id === editing.figure_id) ? () => { saveCharts(saved.filter(({ id }) => id !== editing.figure_id)); saveAppearance(editing, {}); } : undefined} />
                {custom.some(({ id }) => id === editing.figure_id) && <button type="button" className="lacir-figure-button text-destructive" onClick={() => { saveCharts(saved.filter(({ id }) => id !== editing.figure_id)); setEditingId(null); }}>Excluir este gráfico</button>}
              </> : undefined}
              referenceControls={!['brazilMap', 'worldMap', 'brazilTerritoryMap'].includes(editing.tipo_apexcharts) ? <FigureGuidesEditor figure={editing} value={appearance(editing)} onChange={(value) => saveAppearance(editing, value)} onDraw={(kind, axis) => setDrawingRequest({ id: crypto.randomUUID(), figureId: editing.figure_id, kind, axis })} /> : undefined}>
              <fieldset className="mn-chart-section space-y-2">
                <legend>Bordas e download</legend>
                <label className="mn-chart-toggle">
                  <input
                    type="checkbox"
                    checked={appearance(editing).exportRoundedCorners ?? true}
                    onChange={(e) => saveAppearance(editing, { ...appearance(editing), exportRoundedCorners: e.target.checked })}
                  />
                  Baixar com bordas arredondadas
                </label>
              </fieldset>
              {!['brazilMap', 'worldMap', 'brazilTerritoryMap'].includes(editing.tipo_apexcharts) && <fieldset className="mn-chart-section space-y-3">
                <legend>Texto e elementos</legend>
                <ChartNumberControl label="Tamanho do texto" min={9} max={20} step={1} unit="px" value={appearance(editing).fontSize ?? 11} onChange={(fontSize) => saveAppearance(editing, { ...appearance(editing), fontSize })} />
                {['line', 'scatter', 'rangeArea'].includes(editing.tipo_apexcharts) && <>
                  <ChartNumberControl label="Tamanho dos pontos" min={0} max={10} step={.5} unit="px" value={appearance(editing).markerSize ?? (editing.tipo_apexcharts === 'scatter' ? 4 : 0)} onChange={(markerSize) => saveAppearance(editing, { ...appearance(editing), markerSize })} />
                  {editing.tipo_apexcharts !== 'scatter' && <ChartNumberControl label="Espessura das linhas" min={.5} max={8} step={.5} unit="px" value={appearance(editing).lineWidth ?? 2.5} onChange={(lineWidth) => saveAppearance(editing, { ...appearance(editing), lineWidth })} />}
                </>}
                <label className="mn-chart-toggle"><input type="checkbox" checked={appearance(editing).showLegend ?? (editing.tipo_apexcharts !== 'forest' && editing.series.length > 1)} onChange={(e) => saveAppearance(editing, { ...appearance(editing), showLegend: e.target.checked })} />Exibir legenda</label>
                <label className="mn-chart-toggle"><input type="checkbox" checked={appearance(editing).showGrid ?? true} onChange={(e) => saveAppearance(editing, { ...appearance(editing), showGrid: e.target.checked })} />Exibir grade</label>
              </fieldset>}
              {editing.tipo_apexcharts === 'boxPlot' && (
                <fieldset className="lacir-guide-editor space-y-3">
                  <legend>Caixas e contornos</legend>
                  <ChartNumberControl
                    label="Largura horizontal das caixas"
                    min={10}
                    max={90}
                    step={2}
                   
                    unit="%"
                    value={appearance(editing).boxWidth ?? 58}
                    onChange={(boxWidth) => saveAppearance(editing, { ...appearance(editing), boxWidth })}
                  />
                  <ChartNumberControl
                    label="Espessura do contorno das caixas"
                    min={0}
                    max={8}
                    step={0.5}
                   
                    unit="px"
                    value={appearance(editing).boxBorderWidth ?? 1.5}
                    onChange={(boxBorderWidth) => saveAppearance(editing, { ...appearance(editing), boxBorderWidth })}
                  />
                </fieldset>
              )}

              {(isSortableFigure(editing) || ['bar', 'dumbbell', 'forest'].includes(editing.tipo_apexcharts)) && (
                <fieldset className="lacir-guide-editor space-y-2">
                  <legend>{isSortableFigure(editing) ? 'Ordenação e valores' : 'Valores nas barras'}</legend>
                  {isSortableFigure(editing) && (
                    <label>
                      Ordenação dos itens
                      <SelectMenu
                        aria-label="Ordenação das barras"
                        value={appearance(editing).sortOrder ?? 'original'}
                        onChange={(e) => saveAppearance(editing, { ...appearance(editing), sortOrder: e.target.value as BarSortOrder })}
                      >
                        {SORT_ORDER_OPTIONS.map((option) => (
                          <option key={option.value} value={option.value}>{option.label}</option>
                        ))}
                      </SelectMenu>
                    </label>
                  )}
                  {editing.tipo_apexcharts === 'bar' && <>
                    {/* Onde fica o número: um controle só (sem = desliga). */}
                    <div role="radiogroup" aria-label="Valores nas barras" className="mn-chart-segmented">
                      {([['', 'Sem'], ['top', 'Acima'], ['insideTop', 'Na ponta'], ['center', 'Centro'], ['bottom', 'Base']] as const).map(([pos, rotulo]) => {
                        const atual = appearance(editing).showDataLabels ? appearance(editing).dataLabelPosition ?? 'top' : '';
                        return <button key={rotulo} type="button" role="radio" aria-checked={atual === pos}
                          onClick={() => saveAppearance(editing, pos ? { ...appearance(editing), showDataLabels: true, dataLabelPosition: pos } : { ...appearance(editing), showDataLabels: false })}>{rotulo}</button>;
                      })}
                    </div>
                    <ChartNumberControl label="Opacidade das barras" min={20} max={100} step={5} unit="%"
                      value={Math.round((appearance(editing).barOpacity ?? 1) * 100)}
                      onChange={(pct) => saveAppearance(editing, { ...appearance(editing), barOpacity: pct / 100 })} />
                  </>}
                  {['dumbbell', 'forest'].includes(editing.tipo_apexcharts) && <label className="mn-chart-toggle">
                    <input type="checkbox" checked={appearance(editing).showDataLabels ?? false}
                      onChange={(e) => saveAppearance(editing, { ...appearance(editing), showDataLabels: e.target.checked })} />
                    <span>Exibir os valores</span>
                  </label>}
                  {isAxisFlippableFigure(editing) && (
                    <label className="mn-chart-toggle">
                      <input
                        type="checkbox"
                        checked={appearance(editing).flipAxes ?? false}
                        onChange={() => saveAppearance(editing, invertFigureAxes(appearance(editing)))}
                      />
                      <span>Inverter eixos X e Y (barras horizontais ↔ verticais)</span>
                    </label>
                  )}
                </fieldset>
              )}

              {['heatmap', 'brazilMap', 'worldMap', 'brazilTerritoryMap'].includes(editing.tipo_apexcharts) && (() => {
                const style = appearance(editing);
                const resolvedScale = resolveHeatmapScale(style);
                const editableStops = resolvedScale.stops.length >= 2
                  ? resolvedScale.stops
                  : [...DEFAULT_THERMAL_STOPS];
                const scaleMode: HeatmapScaleMode = style.heatmapScaleMode ?? 'gradient';
                const applyStops = (nextStops: string[], paletteId: HeatmapPaletteId = 'custom', mode: HeatmapScaleMode = scaleMode) => {
                  saveAppearance(editing, {
                    ...style,
                    heatmapScaleMode: mode,
                    heatmapPalette: paletteId,
                    heatmapGradientStops: nextStops,
                    heatmapLowColor: nextStops[0],
                    heatmapHighColor: nextStops[nextStops.length - 1],
                  });
                };

                return (
                  <fieldset className="lacir-guide-editor space-y-2.5">
                    <legend>Escala de calor e modo gradiente</legend>
                    <div className="grid grid-cols-2 gap-2">
                      <label>
                        Modo de escala
                        <SelectMenu
                          aria-label="Modo de escala do mapa de calor"
                          value={resolvedScale.customActive ? scaleMode : 'default'}
                          onChange={(e) => {
                            const nextVal = e.target.value;
                            if (nextVal === 'default') {
                              saveAppearance(editing, {
                                ...style,
                                heatmapScaleMode: undefined,
                                heatmapPalette: 'default',
                                heatmapGradientStops: undefined,
                                heatmapLowColor: undefined,
                                heatmapHighColor: undefined,
                              });
                              return;
                            }
                            const nextMode = nextVal as HeatmapScaleMode;
                            const nextStops = resolvedScale.stops.length >= 2
                              ? resolvedScale.stops
                              : [...HEATMAP_PALETTES.thermal.stops];
                            const nextPalette = style.heatmapPalette && style.heatmapPalette !== 'default'
                              ? style.heatmapPalette
                              : 'thermal';
                            applyStops(nextStops, nextPalette, nextMode);
                          }}
                        >
                          <option value="default">Padrão do gráfico</option>
                          <option value="gradient">Gradiente contínuo multicolor</option>
                          <option value="bands">Faixas discretas</option>
                        </SelectMenu>
                      </label>
                      <label>
                        Paleta de cores
                        <SelectMenu
                          aria-label="Paleta do mapa de calor"
                          value={style.heatmapPalette ?? 'default'}
                          onChange={(e) => {
                            const heatmapPalette = e.target.value as HeatmapPaletteId;
                            if (heatmapPalette === 'default') {
                              saveAppearance(editing, {
                                ...style,
                                heatmapScaleMode: undefined,
                                heatmapPalette: 'default',
                                heatmapGradientStops: undefined,
                                heatmapLowColor: undefined,
                                heatmapHighColor: undefined,
                              });
                              return;
                            }
                            const preset = HEATMAP_PALETTES[heatmapPalette];
                            const nextStops = preset.stops.length >= 2 ? [...preset.stops] : [...editableStops];
                            applyStops(nextStops, heatmapPalette, style.heatmapScaleMode ?? 'gradient');
                          }}
                        >
                          {(Object.entries(HEATMAP_PALETTES) as Array<[HeatmapPaletteId, { label: string }]>).map(([id, item]) => (
                            <option key={id} value={id}>{item.label}</option>
                          ))}
                        </SelectMenu>
                      </label>
                    </div>

                    <div className="space-y-2 rounded-lg border border-border/80 bg-background/70 p-2">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[11px] font-medium text-foreground">
                          Cores do gradiente ({editableStops.length} tons)
                        </span>
                        <div className="flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => applyStops([...editableStops].reverse())}
                            className="rounded border border-border bg-background px-1.5 py-0.5 text-[10px] font-medium text-foreground transition-colors hover:border-primary"
                          >
                            Inverter
                          </button>
                          <button
                            type="button"
                            disabled={editableStops.length >= 8}
                            onClick={() => {
                              const mid = sampleGradientColor(editableStops, 0.65, 'gradient');
                              const nextStops = [...editableStops];
                              nextStops.splice(nextStops.length - 1, 0, mid);
                              applyStops(nextStops);
                            }}
                            className="rounded border border-border bg-background px-1.5 py-0.5 text-[10px] font-medium text-foreground transition-colors hover:border-primary disabled:opacity-40"
                          >
                            + Adicionar tom
                          </button>
                        </div>
                      </div>
                      <div
                        className="lacir-heatmap-gradient-bar"
                        aria-label="Prévia do gradiente selecionado"
                        style={{ background: buildCssGradient(editableStops, resolvedScale.customActive ? scaleMode : 'gradient') }}
                      />
                      <div className="grid grid-cols-3 gap-1.5 sm:grid-cols-4">
                        {editableStops.map((stopColor, idx) => {
                          const roleLabel = idx === 0 ? 'Menor' : idx === editableStops.length - 1 ? 'Maior' : `Tom ${idx + 1}`;
                          return (
                            <div key={`${idx}-${editableStops.length}`} className="lacir-gradient-stop">
                              <div className="flex items-center justify-between gap-1">
                                <span className="text-[10px] text-muted-foreground">{roleLabel}</span>
                                {editableStops.length > 2 && (
                                  <button
                                    type="button"
                                    aria-label={`Remover cor ${idx + 1} do gradiente`}
                                    onClick={() => {
                                      const nextStops = editableStops.filter((_, i) => i !== idx);
                                      applyStops(nextStops);
                                    }}
                                    className="text-[11px] leading-none text-muted-foreground hover:text-destructive"
                                  >
                                    ×
                                  </button>
                                )}
                              </div>
                              <ColorPicker
                                triggerVariant="bar"
                                ariaLabel={
                                  idx === 0
                                    ? 'Cor 1 (menor valor) do gradiente'
                                    : idx === editableStops.length - 1
                                      ? `Cor ${idx + 1} (maior valor) do gradiente`
                                      : `Cor ${idx + 1} do gradiente`
                                }
                                color={stopColor}
                                onChange={(hex) => {
                                  const nextStops = editableStops.map((c, i) => (i === idx ? hex : c));
                                  applyStops(nextStops);
                                }}
                              />
                            </div>
                          );
                        })}
                      </div>
                    </div>

                    {editing.tipo_apexcharts === 'heatmap' && (
                      <label className="mn-chart-toggle">
                        <input
                          type="checkbox"
                          checked={style.showDataLabels ?? editing.series.reduce((n, row) => n + row.data.length, 0) <= 100}
                          onChange={(e) => saveAppearance(editing, { ...style, showDataLabels: e.target.checked })}
                        />
                        <span>Mostrar valores nas células</span>
                      </label>
                    )}
                  </fieldset>
                );
              })()}

              {editing.tipo_apexcharts === 'brazilMap' && (
                <fieldset className="lacir-guide-editor space-y-2">
                  <legend>Recorte do mapa do Brasil</legend>
                  <label>
                    Região em recorte
                    <SelectMenu
                      aria-label="Recorte padrão do mapa do Brasil"
                      value={appearance(editing).brazilCrop ?? 'all'}
                      onChange={(e) => saveAppearance(editing, { ...appearance(editing), brazilCrop: e.target.value })}
                    >
                      {BRAZIL_CROP_OPTIONS.map((opt) => <option key={opt.id} value={opt.id}>{opt.label}</option>)}
                    </SelectMenu>
                  </label>
                  <label className="mn-chart-toggle">
                    <input
                      type="checkbox"
                      checked={appearance(editing).brazilHideOutside ?? false}
                      onChange={(e) => saveAppearance(editing, { ...appearance(editing), brazilHideOutside: e.target.checked })}
                    />
                    <span>Ocultar UFs fora do recorte selecionado</span>
                  </label>
                  <label className="mn-chart-toggle">
                    <input
                      type="checkbox"
                      checked={appearance(editing).brazilShowLabels ?? false}
                      onChange={(e) => saveAppearance(editing, { ...appearance(editing), brazilShowLabels: e.target.checked })}
                    />
                    <span>Mostrar siglas das UFs no mapa</span>
                  </label>
                  {(editing.series[0]?.data?.length ?? 0) > 0 && (
                    <div className="space-y-1.5 pt-1">
                      <span className="text-[11px] font-medium text-foreground">Ocultar UFs específicas</span>
                      <div className="flex max-h-28 flex-wrap gap-1 overflow-y-auto">
                        {editing.series[0]!.data
                          .filter((pt) => typeof pt.y === 'number' && Number.isFinite(pt.y))
                          .map((pt) => {
                            const key = String(pt.x);
                            const hidden = (appearance(editing).hiddenCategories ?? []).includes(key);
                            return (
                              <button
                                key={key}
                                type="button"
                                aria-pressed={hidden}
                                onClick={() => {
                                  const next = new Set(appearance(editing).hiddenCategories ?? []);
                                  if (hidden) next.delete(key);
                                  else next.add(key);
                                  saveAppearance(editing, { ...appearance(editing), hiddenCategories: next.size ? [...next] : undefined });
                                }}
                                className={`rounded border px-1.5 py-0.5 text-[10px] font-medium transition-colors ${hidden ? 'border-destructive/50 bg-destructive/10 text-destructive line-through' : 'border-border bg-background text-foreground hover:border-primary'}`}
                              >
                                {key}
                              </button>
                            );
                          })}
                      </div>
                    </div>
                  )}
                </fieldset>
              )}

              {editing.tipo_apexcharts === 'worldMap' && (
                <fieldset className="lacir-guide-editor space-y-2">
                  <legend>Destaque e recorte mundial</legend>
                  <label>
                    Continente em destaque
                    <SelectMenu
                      aria-label="Continente padrão no editor"
                      value={appearance(editing).worldContinent ?? 'all'}
                      onChange={(e) => saveAppearance(editing, { ...appearance(editing), worldContinent: e.target.value })}
                    >
                      <option value="all">Mundo inteiro</option>
                      {Object.entries(CONTINENTS).filter(([k]) => k !== 'Antarctica').map(([k, label]) => (
                        <option key={k} value={k}>{label}</option>
                      ))}
                    </SelectMenu>
                  </label>
                  <label>
                    Modo de exibição do continente
                    <SelectMenu
                      aria-label="Modo de exibição do continente no editor"
                      value={appearance(editing).worldFocusMode ?? 'highlight'}
                      onChange={(e) => saveAppearance(editing, { ...appearance(editing), worldFocusMode: e.target.value as 'highlight' | 'crop' })}
                    >
                      <option value="highlight">Destacar somente esse continente</option>
                      <option value="crop">Recortar / dar zoom no continente</option>
                    </SelectMenu>
                  </label>
                  <label className="mn-chart-toggle">
                    <input
                      type="checkbox"
                      checked={appearance(editing).worldHighlightBrazil ?? false}
                      onChange={(e) => saveAppearance(editing, { ...appearance(editing), worldHighlightBrazil: e.target.checked })}
                    />
                    <span>Destacar contorno verde no Brasil</span>
                  </label>
                  {(editing.series[0]?.data?.length ?? 0) > 0 && (
                    <div className="space-y-1.5 pt-1">
                      <span className="text-[11px] font-medium text-foreground">Ocultar territórios específicos</span>
                      <div className="flex max-h-28 flex-wrap gap-1 overflow-y-auto">
                        {editing.series[0]!.data
                          .filter((pt) => typeof pt.y === 'number' && Number.isFinite(pt.y))
                          .map((pt) => {
                            const key = String(pt.x);
                            const label = String(pt.label ?? pt.x);
                            const hidden = (appearance(editing).hiddenCategories ?? []).includes(key);
                            return (
                              <button
                                key={key}
                                type="button"
                                aria-pressed={hidden}
                                onClick={() => {
                                  const next = new Set(appearance(editing).hiddenCategories ?? []);
                                  if (hidden) next.delete(key);
                                  else next.add(key);
                                  saveAppearance(editing, { ...appearance(editing), hiddenCategories: next.size ? [...next] : undefined });
                                }}
                                className={`rounded border px-1.5 py-0.5 text-[10px] font-medium transition-colors ${hidden ? 'border-destructive/50 bg-destructive/10 text-destructive line-through' : 'border-border bg-background text-foreground hover:border-primary'}`}
                              >
                                {label}
                              </button>
                            );
                          })}
                      </div>
                    </div>
                  )}
                </fieldset>
              )}
            </ChartEditPanel>}
          </div>
        </>}
      </DialogContent>
    </Dialog>
  </section>;
}
