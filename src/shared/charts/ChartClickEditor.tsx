import { useEffect, useState } from 'react';
import { FilterCheck } from '@/components/ui/topicTree/filters/FilterCheck';
import { Label } from '@/components/ui/label';
import { Button } from '@/components/ui/button';
import { ColorPicker } from '@/components/ui/ColorPicker';
import { ChartNumberControl } from './ChartNumberControl';
import { cn } from '@/lib/utils';
import {
  extractEditableFields,
  isSortableChart,
  SORT_ORDER_OPTIONS,
  type ChartClickTarget,
  type ChartSortOrder,
  type ChartStyleOverrides,
} from './chartOverrides';
import type { ChartProps } from './useChartCustomizer';
import './chartEditor.css';

import { SelectMenu } from '@/components/ui/select-menu';
const fieldClassName = cn(
  'h-11 min-w-0 w-full rounded-2xl border border-white/10 bg-black/40 px-3 py-2 text-[13px] text-foreground shadow-none outline-none transition-colors',
  'placeholder:text-muted-foreground',
  'focus-visible:border-white/30 focus-visible:ring-2 focus-visible:ring-white/10',
);

function ColorSwatch({
  value,
  ariaLabel,
  onChange,
}: {
  value: string;
  ariaLabel: string;
  onChange: (hex: string) => void;
}) {
  return (
    <ColorPicker
      triggerVariant="swatch"
      color={value}
      ariaLabel={ariaLabel}
      onChange={onChange}
    />
  );
}

export interface ChartClickEditorProps {
  chart: ChartProps;
  overrides: ChartStyleOverrides;
  focus?: ChartClickTarget;
  onChange: (next: ChartStyleOverrides) => void;
  /** When true, omit outer chrome (used inside Sheet). */
  embedded?: boolean;
  onClose?: () => void;
}

function focusHint(focus?: ChartClickTarget): string {
  if (!focus) return 'Edite título, rótulos, cores e barras.';
  if (focus.kind === 'category') return `Editando categoria #${focus.index + 1}`;
  if (focus.kind === 'element')
    return `Editando elemento (série ${focus.datasetIndex + 1}, item ${focus.index + 1})`;
  if (focus.kind === 'dataset') return `Editando série #${focus.datasetIndex + 1}`;
  if (focus.kind === 'title') return 'Editando título';
  return 'Editando gráfico';
}

const EDITOR_PAGE_SIZE = 32;
const searchKey = (value: string) => value.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLocaleLowerCase('pt-BR');
function labelPage(labels: string[], query: string, requested: number) {
  const key = searchKey(query.trim());
  const matches = labels.flatMap((label, index) => !key || searchKey(label).includes(key) ? [{ label, index }] : []);
  const pages = Math.max(1, Math.ceil(matches.length / EDITOR_PAGE_SIZE));
  const page = Math.max(0, Math.min(requested, pages - 1));
  return { items: matches.slice(page * EDITOR_PAGE_SIZE, (page + 1) * EDITOR_PAGE_SIZE), page, pages, count: matches.length };
}
function LabelListControls({ kind, total, query, onQuery, view, onPage }: {
  kind: 'categorias' | 'séries'; total: number; query: string; onQuery: (value: string) => void;
  view: ReturnType<typeof labelPage>; onPage: (page: number) => void;
}) {
  if (total <= EDITOR_PAGE_SIZE) return null;
  return <div className="space-y-2">
    <input type="search" aria-label={`Buscar ${kind}`} placeholder={`Buscar ${kind}…`} value={query} onChange={(event) => onQuery(event.target.value)} className={fieldClassName} />
    <div className="flex items-center justify-between gap-2 text-xs">
      <button type="button" aria-label={`Página anterior de ${kind}`} disabled={view.page === 0} onClick={() => onPage(view.page - 1)}>Anterior</button>
      <span>{view.count.toLocaleString('pt-BR')} {kind} · {view.page + 1}/{view.pages}</span>
      <button type="button" aria-label={`Próxima página de ${kind}`} disabled={view.page + 1 >= view.pages} onClick={() => onPage(view.page + 1)}>Próxima</button>
    </div>
  </div>;
}

export function ChartClickEditor({
  chart,
  overrides,
  focus,
  onChange,
  embedded = false,
  onClose,
}: ChartClickEditorProps) {
  const base = extractEditableFields(chart);
  const title = overrides.title ?? base.title;
  const subtitle = overrides.subtitle ?? '';
  const categoryLabels = overrides.categoryLabels ?? base.categoryLabels;
  const datasetLabels = overrides.datasetLabels ?? base.datasetLabels;
  const hiddenCategories = new Set(overrides.hiddenCategories ?? []);
  const hiddenSeries = new Set(overrides.hiddenSeries ?? []);
  const colors = overrides.colors ?? base.colors;
  const barThickness = overrides.barThickness ?? base.barThickness;
  const categoryPercentage = overrides.categoryPercentage ?? base.categoryPercentage;
  const axisX = overrides.axisX ?? base.axisX;
  const axisY = overrides.axisY ?? base.axisY;
  const sortable = isSortableChart(chart);
  const sortOrder = overrides.sortOrder ?? 'original';

  const patch = (partial: ChartStyleOverrides) => onChange({ ...overrides, ...partial });

  const toggleHiddenCategory = (originalLabel: string) => {
    const next = new Set(hiddenCategories);
    if (next.has(originalLabel)) next.delete(originalLabel);
    else next.add(originalLabel);
    patch({ hiddenCategories: next.size ? [...next] : undefined });
  };

  const toggleHiddenSeries = (originalLabel: string) => {
    const next = new Set(hiddenSeries);
    if (next.has(originalLabel)) next.delete(originalLabel);
    else next.add(originalLabel);
    patch({ hiddenSeries: next.size ? [...next] : undefined });
  };

  const highlightCategory =
    focus?.kind === 'category' ? focus.index : focus?.kind === 'element' ? focus.index : null;
  const highlightDataset =
    focus?.kind === 'dataset'
      ? focus.datasetIndex
      : focus?.kind === 'element'
        ? focus.datasetIndex
        : null;

  const [categoryQuery, setCategoryQuery] = useState('');
  const [seriesQuery, setSeriesQuery] = useState('');
  const [categoryPage, setCategoryPage] = useState(0);
  const [seriesPage, setSeriesPage] = useState(0);
  useEffect(() => { if (highlightCategory !== null) { setCategoryQuery(''); setCategoryPage(Math.floor(highlightCategory / EDITOR_PAGE_SIZE)); } }, [highlightCategory]);
  useEffect(() => { if (highlightDataset !== null) { setSeriesQuery(''); setSeriesPage(Math.floor(highlightDataset / EDITOR_PAGE_SIZE)); } }, [highlightDataset]);
  const categoryView = labelPage(categoryLabels, categoryQuery, categoryPage);
  const seriesView = labelPage(datasetLabels, seriesQuery, seriesPage);

  const fields = (
    <div className="grid gap-3 sm:grid-cols-2">
      <div className="space-y-1.5 sm:col-span-2">
        <Label htmlFor="chart-edit-title" className="text-xs font-medium">
          Título
        </Label>
        <input
          id="chart-edit-title"
          type="text"
          value={title}
          autoFocus={focus?.kind === 'title' || focus?.kind === 'chart'}
          onChange={(e) => patch({ title: e.target.value })}
          className={fieldClassName}
        />
      </div>

      <div className="space-y-1.5 sm:col-span-2">
        <Label htmlFor="chart-edit-subtitle" className="text-xs font-medium">
          Subtítulo / doença (CID-10)
        </Label>
        <input
          id="chart-edit-subtitle"
          type="text"
          value={subtitle}
          placeholder="Opcional · ex.: CID-10 I21 · Municípios SUS"
          onChange={(e) => patch({ subtitle: e.target.value })}
          className={fieldClassName}
        />
      </div>

      <div className="space-y-1.5">
        <Label htmlFor="chart-edit-x" className="text-xs font-medium">
          Eixo X
        </Label>
        <input
          id="chart-edit-x"
          type="text"
          value={axisX}
          onChange={(e) => patch({ axisX: e.target.value })}
          className={fieldClassName}
        />
      </div>

      <div className="space-y-1.5">
        <Label htmlFor="chart-edit-y" className="text-xs font-medium">
          Eixo Y
        </Label>
        <input
          id="chart-edit-y"
          type="text"
          value={axisY}
          onChange={(e) => patch({ axisY: e.target.value })}
          className={fieldClassName}
        />
      </div>

      {sortable ? (
        <div className="space-y-1.5 sm:col-span-2">
          <Label htmlFor="chart-edit-sort" className="text-xs font-medium">
            Ordenação das categorias
          </Label>
          <SelectMenu
            id="chart-edit-sort"
            aria-label="Ordenação das categorias"
            value={sortOrder}
            onChange={(e) => {
              const nextOrder = e.target.value as ChartSortOrder;
              patch({ sortOrder: nextOrder === 'original' ? undefined : nextOrder });
            }}
            className={cn(fieldClassName, 'bg-background')}
          >
            {SORT_ORDER_OPTIONS.map((option) => (
              <option key={option.value} value={option.value}>
                {option.label}
              </option>
            ))}
          </SelectMenu>
        </div>
      ) : null}

      {categoryLabels.length > 0 ? (
        <div className="space-y-2 sm:col-span-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-xs font-medium text-foreground">
              Categorias / barras ({categoryLabels.length - hiddenCategories.size} de {categoryLabels.length})
            </p>
            {hiddenCategories.size > 0 && (
              <button
                type="button"
                onClick={() => patch({ hiddenCategories: undefined })}
                className="text-[11px] font-medium text-primary hover:underline"
              >
                Mostrar todas
              </button>
            )}
          </div>
          <LabelListControls kind="categorias" total={categoryLabels.length} query={categoryQuery} onQuery={(value) => { setCategoryQuery(value); setCategoryPage(0); }} view={categoryView} onPage={setCategoryPage} />
          <div className="mn-chart-editor-list grid max-h-64 gap-1 overflow-y-auto pr-1">
            {categoryView.items.map(({ label, index }) => {
              const originalKey = base.categoryLabels[index] ?? label;
              const isHidden = hiddenCategories.has(originalKey);
              return (
                <div key={`cat-${index}`} className="mn-chart-editor-list-row flex items-center gap-2">
                  {base.categoryColorsEditable ? (
                    <ColorSwatch
                      ariaLabel={`Cor de ${label}`}
                      value={normalizeHex(colors[index] ?? colors[0] ?? '#0D9488')}
                      onChange={(hex) => {
                        const next = [...colors];
                        next[index] = hex;
                        patch({ colors: next });
                      }}
                    />
                  ) : null}
                  <input
                    type="text"
                    value={label}
                    autoFocus={highlightCategory === index}
                    onChange={(e) => {
                      const next = [...categoryLabels];
                      next[index] = e.target.value;
                      patch({ categoryLabels: next });
                    }}
                    className={cn(fieldClassName, isHidden && 'opacity-50 line-through')}
                  />
                  <button
                    type="button"
                    role="checkbox"
                    aria-checked={!isHidden}
                    aria-label={`Exibir barra ${label}`}
                    title={isHidden ? `Exibir “${label}”` : `Ocultar “${label}”`}
                    onClick={() => toggleHiddenCategory(originalKey)}
                    className="mn-chart-editor-check order-first inline-flex size-8 shrink-0 items-center justify-center rounded-lg hover:bg-white/5 focus-visible:outline-2 focus-visible:outline-white/40"
                  >
                    <FilterCheck checked={!isHidden} />
                  </button>
                </div>
              );
            })}
          </div>
        </div>
      ) : null}

      {datasetLabels.length > 0 && (base.datasetLabelsEditable || base.seriesColorsEditable || datasetLabels.length > 1) ? (
        <div className="space-y-2 sm:col-span-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-xs font-medium text-foreground">Séries / linhas</p>
            {hiddenSeries.size > 0 && (
              <button
                type="button"
                onClick={() => patch({ hiddenSeries: undefined })}
                className="text-[11px] font-medium text-primary hover:underline"
              >
                Mostrar todas
              </button>
            )}
          </div>
          <LabelListControls kind="séries" total={datasetLabels.length} query={seriesQuery} onQuery={(value) => { setSeriesQuery(value); setSeriesPage(0); }} view={seriesView} onPage={setSeriesPage} />
          <div className="mn-chart-editor-list grid max-h-64 gap-1 overflow-y-auto pr-1">
            {seriesView.items.map(({ label, index }) => {
              const originalKey = base.datasetLabels[index] ?? label;
              const isHidden = hiddenSeries.has(originalKey);
              return (
                <div key={`ds-${index}`} className="mn-chart-editor-list-row flex items-center gap-2">
                  {base.seriesColorsEditable ? (
                    <ColorSwatch
                      ariaLabel={`Cor da série ${label}`}
                      value={normalizeHex(colors[index] ?? colors[0] ?? '#0D9488')}
                      onChange={(hex) => {
                        const next = [...colors];
                        next[index] = hex;
                        patch({ colors: next });
                      }}
                    />
                  ) : null}
                  {base.datasetLabelsEditable ? (
                    <input
                      type="text"
                      value={label}
                      autoFocus={highlightDataset === index && highlightCategory == null}
                      onChange={(e) => {
                        const next = [...datasetLabels];
                        next[index] = e.target.value;
                        patch({ datasetLabels: next });
                      }}
                      className={cn(fieldClassName, isHidden && 'opacity-50 line-through')}
                    />
                  ) : (
                    <span className={cn('min-w-0 flex-1 truncate text-sm text-foreground', isHidden && 'opacity-50 line-through')}>
                      {label}
                    </span>
                  )}
                  {datasetLabels.length > 1 && (
                    <button
                      type="button"
                      role="checkbox"
                      aria-checked={!isHidden}
                      aria-label={`Exibir série ${label}`}
                      title={isHidden ? `Exibir série “${label}”` : `Ocultar série “${label}”`}
                      onClick={() => toggleHiddenSeries(originalKey)}
                      className="mn-chart-editor-check order-first inline-flex size-8 shrink-0 items-center justify-center rounded-lg hover:bg-white/5 focus-visible:outline-2 focus-visible:outline-white/40"
                    >
                      <FilterCheck checked={!isHidden} />
                    </button>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      ) : null}

      {base.isBar ? (
        <div className="mn-chart-number-group sm:col-span-2">
          <ChartNumberControl
            label="Largura das barras"
            min={12}
            max={96}
            step={2}
            unit="px"
            value={barThickness}
            onChange={(next) => patch({ barThickness: next })}
          />
          <ChartNumberControl
            label="Espaçamento"
            min={10}
            max={70}
            step={5}
            unit="%"
            value={Math.round((1 - categoryPercentage) * 100)}
            onChange={(next) => patch({ categoryPercentage: Number((1 - next / 100).toFixed(2)) })}
          />
        </div>
      ) : null}
    </div>
  );

  if (embedded) {
    return (
      <div className="mn-chart-editor-fields space-y-3">
        <p className="text-xs text-muted-foreground">{focusHint(focus)}</p>
        {fields}
      </div>
    );
  }

  return (
    <div className="mn-chart-editor mt-3 rounded-2xl border border-border bg-card p-4 text-card-foreground shadow-sm">
      <div className="mb-3 flex items-start justify-between gap-2">
        <div>
          <p className="text-sm font-medium text-foreground">Editar gráfico</p>
          <p className="text-xs text-muted-foreground">{focusHint(focus)}</p>
        </div>
        {onClose ? (
          <Button type="button" variant="ghost" size="sm" onClick={onClose}>
            Fechar
          </Button>
        ) : null}
      </div>
      {fields}
    </div>
  );
}

function normalizeHex(color: string): string {
  if (/^#[0-9a-fA-F]{6}$/.test(color)) return color;
  if (/^#[0-9a-fA-F]{3}$/.test(color)) {
    const [, r, g, b] = color;
    return `#${r}${r}${g}${g}${b}${b}`;
  }
  return '#0D9488';
}
