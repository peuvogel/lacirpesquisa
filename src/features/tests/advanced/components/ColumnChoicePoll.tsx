import { useMemo, useState } from 'react';
import { Search, X } from 'lucide-react';
import { ChoicePoll } from '@/components/ui/ChoicePoll';
import type { DatasetColumn } from '@/features/advanced-analysis/dataset';
import { cn } from '@/lib/utils';

export interface ColumnChoicePollProps {
  columns: readonly DatasetColumn[];
  value: string | string[];
  onChange: (next: string | string[]) => void;
  multiple?: boolean;
  ariaLabel: string;
  roleByColumn?: Readonly<Record<string, 'exposure' | 'adjustment'>>;
  disabledColumns?: ReadonlySet<string>;
  disabledReason?: string;
  recommendedColumn?: string;
  compact?: boolean;
}

const KIND_LABELS: Record<DatasetColumn['kind'], string> = {
  numeric: 'Numérica',
  categorical: 'Categórica',
  identifier: 'Categórica',
  date: 'Tempo',
};

const SEARCH_THRESHOLD = 6;

/**
 * Composable Cult UI `ChoicePoll` adapter for selecting dataset table columns
 * (outcome, exposure, adjustments, baseline covariates) with clean type metadata,
 * adaptive grid sizing, built-in search for wide tables, disabled incompatible
 * options, and keyboard arrow navigation.
 */
export function ColumnChoicePoll({
  columns,
  value,
  onChange,
  multiple = false,
  ariaLabel,
  roleByColumn,
  disabledColumns,
  disabledReason,
  recommendedColumn,
  compact = false,
}: ColumnChoicePollProps) {
  const [query, setQuery] = useState('');
  const showSearch = columns.length > SEARCH_THRESHOLD;

  const selectedNames = useMemo(() => {
    if (Array.isArray(value)) return new Set(value.filter(Boolean));
    return value ? new Set([value]) : new Set<string>();
  }, [value]);

  const filteredColumns = useMemo(() => {
    const trimmed = query.trim().toLocaleLowerCase('pt-BR');
    if (!trimmed) return columns;
    return columns.filter((column) => {
      const kindLabel = (KIND_LABELS[column.kind] ?? column.kind).toLocaleLowerCase('pt-BR');
      return (
        column.name.toLocaleLowerCase('pt-BR').includes(trimmed)
        || kindLabel.includes(trimmed)
      );
    });
  }, [columns, query]);

  if (columns.length === 0) return null;

  const hiddenSelected = [...selectedNames].filter(
    (name) => !filteredColumns.some((col) => col.name === name),
  );

  return (
    <ChoicePoll.Root
      multiple={multiple}
      value={value}
      onValueChange={onChange}
      className="gap-2"
    >
      {showSearch && (
        <div className="flex flex-wrap items-center gap-2">
          <div className="relative min-w-0 flex-1">
            <Search
              className="pointer-events-none absolute left-2.5 top-1/2 size-3.5 -translate-y-1/2 text-muted-foreground"
              aria-hidden="true"
            />
            <input
              type="search"
              value={query}
              onChange={(event) => setQuery(event.currentTarget.value)}
              placeholder={`Filtrar entre ${columns.length} variáveis…`}
              aria-label={`Filtrar opções em ${ariaLabel}`}
              className="w-full rounded-md border border-border bg-background/80 py-1.5 pl-8 pr-7 text-xs text-foreground placeholder:text-muted-foreground focus-visible:outline-2 focus-visible:outline-ring"
            />
            {query ? (
              <button
                type="button"
                aria-label="Limpar filtro de variáveis"
                onClick={() => setQuery('')}
                className="absolute right-1.5 top-1/2 inline-flex size-5 -translate-y-1/2 items-center justify-center rounded text-muted-foreground transition-colors hover:text-foreground"
              >
                <X className="size-3" aria-hidden="true" />
              </button>
            ) : null}
          </div>
          <span className="shrink-0 text-[11px] tabular-nums text-muted-foreground">
            {filteredColumns.length} de {columns.length}
          </span>
        </div>
      )}

      {hiddenSelected.length > 0 && (
        <p className="text-[11px] text-muted-foreground">
          Selecionada: <span className="font-mono text-foreground">{hiddenSelected.join(', ')}</span>
        </p>
      )}

      {filteredColumns.length === 0 ? (
        <div className="rounded-lg border border-dashed border-border/70 px-3 py-4 text-center text-xs text-muted-foreground">
          Nenhuma variável corresponde a “{query.trim()}”.
        </div>
      ) : (
        <ChoicePoll.Options
          aria-label={ariaLabel}
          aria-multiselectable={multiple ? 'true' : undefined}
          className={cn(
            'grid content-start gap-2 grid-cols-[repeat(auto-fill,minmax(min(100%,14.5rem),1fr))]',
            compact && columns.length > SEARCH_THRESHOLD && 'max-h-72 overflow-y-auto pr-1',
          )}
        >
          {filteredColumns.map((column) => {
            const role = roleByColumn?.[column.name];
            const isDisabled = Boolean(disabledColumns?.has(column.name));
            const isRecommended = recommendedColumn === column.name && !isDisabled;
            return (
              <ChoicePoll.Option
                key={column.name}
                value={column.name}
                disabled={isDisabled}
                title={column.name}
                className={cn(
                  'min-w-0 items-start gap-2.5 rounded-xl px-3 py-2.5',
                  isDisabled && 'opacity-35 grayscale cursor-not-allowed bg-background/20 border-border/40 hover:border-border/40 hover:bg-background/20',
                )}
              >
                <ChoicePoll.Indicator className="mt-0.5 h-4 w-4 shrink-0" />
                <div className="min-w-0 flex-1 space-y-0.5">
                  <ChoicePoll.Label className="block break-words line-clamp-2 font-mono text-xs font-semibold leading-snug text-foreground">
                    {column.name}
                  </ChoicePoll.Label>
                  <div className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-[11px] leading-tight text-muted-foreground">
                    <span>{KIND_LABELS[column.kind] ?? column.kind}</span>
                    {isRecommended ? (
                      <span className="text-foreground/75">· recomendado</span>
                    ) : null}
                    {role ? (
                      <span className="font-medium text-foreground/80">
                        · {role === 'exposure' ? 'Exposição' : 'Ajuste'}
                      </span>
                    ) : null}
                    {isDisabled && disabledReason ? (
                      <span>· {disabledReason}</span>
                    ) : null}
                    {(column.missing ?? 0) > 0 ? (
                      <span>· {column.missing} ausente(s)</span>
                    ) : null}
                  </div>
                </div>
              </ChoicePoll.Option>
            );
          })}
        </ChoicePoll.Options>
      )}
    </ChoicePoll.Root>
  );
}
