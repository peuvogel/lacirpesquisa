import { Button } from '@/components/ui/button';
import type { DatasetColumn } from '@/features/advanced-analysis/dataset';
import type { RowFilter } from '@/features/advanced-analysis/rowFilter';
import { cn } from '@/lib/utils';
import { AnalysisField, ColumnSelect, inputErrorStyle, inputStyle } from '../components/formControls';

import { SelectMenu } from '@/components/ui/select-menu';
const labels = { equals: 'Igual a', oneOf: 'Um destes valores', greaterThan: 'Maior que', atLeast: 'Maior ou igual a', atMost: 'Menor ou igual a' };
type Operator = keyof typeof labels;

function operator(filter: RowFilter): Operator {
  if ('equals' in filter) return 'equals';
  if ('oneOf' in filter) return 'oneOf';
  if ('greaterThan' in filter) return 'greaterThan';
  if ('atLeast' in filter) return 'atLeast';
  return 'atMost';
}

function operand(filter: RowFilter) {
  if ('equals' in filter) return filter.equals;
  if ('oneOf' in filter) return filter.oneOf.join('; ');
  if ('greaterThan' in filter) return filter.greaterThan;
  if ('atLeast' in filter) return filter.atLeast;
  return filter.atMost;
}

function makeFilter(column: string, operation: Operator, value: string): RowFilter {
  if (operation === 'equals') return { column, equals: value };
  if (operation === 'oneOf') return { column, oneOf: value.split(';').map((item) => item.trim()).filter(Boolean) };
  const limit = value.trim() ? Number(value) : NaN;
  if (operation === 'greaterThan') return { column, greaterThan: limit };
  if (operation === 'atLeast') return { column, atLeast: limit };
  return { column, atMost: limit };
}

export function RecipeFilters({ columns, filters, errors = {}, onChange }: {
  columns: DatasetColumn[];
  filters: RowFilter[];
  errors?: Readonly<Record<string, string>>;
  onChange: (filters: RowFilter[]) => void;
}) {
  return <div className="space-y-3 border-t border-border pt-4">
    {filters.map((filter, index) => {
      const operation = operator(filter);
      const value = operand(filter);
      const text = operation === 'equals' || operation === 'oneOf';
      const filterError = errors[`filter.${index}`];
      const update = (entry: RowFilter) => onChange(filters.map((previous, i) => i === index ? entry : previous));
      return <div key={index} className="lacir-field-enter space-y-1">
        <div className="grid gap-2 sm:grid-cols-[1fr_1fr_1fr_auto] sm:items-end">
          <ColumnSelect label={`Coluna do filtro ${index + 1}`} columns={columns} value={filter.column} error={!filter.column ? filterError : undefined} onChange={(column) => update({ ...filter, column })} />
          <AnalysisField label="Condição"><SelectMenu className={inputStyle} value={operation} onChange={(event) => update(makeFilter(filter.column, event.currentTarget.value as Operator, ''))}>
              {Object.entries(labels).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
            </SelectMenu>
          </AnalysisField>
          <label className="grid gap-1 text-sm">{labels[operation]}
            <input className={cn(inputStyle, filter.column && filterError && inputErrorStyle)} type={text ? 'text' : 'number'} step={text ? undefined : 'any'}
              aria-invalid={filter.column && filterError ? 'true' : undefined}
              placeholder={operation === 'oneOf' ? 'Ex. 0; 1' : undefined}
              value={typeof value === 'number' && !Number.isFinite(value) ? '' : value}
              onChange={(event) => update(makeFilter(filter.column, operation, event.currentTarget.value))} />
          </label>
          <Button type="button" variant="ghost" onClick={() => onChange(filters.filter((_, i) => i !== index))}>Remover filtro</Button>
        </div>
        {filter.column && filterError && <p className="lacir-field-enter text-xs text-destructive">{filterError}</p>}
      </div>;
    })}
    <Button type="button" variant="outline" onClick={() => onChange([...filters, { column: '', equals: '' }])}>Adicionar filtro</Button>
  </div>;
}
