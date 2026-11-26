import {
  Children,
  cloneElement,
  isValidElement,
  useId,
  useRef,
  useState,
  type ChangeEvent,
  type DragEvent,
  type SelectHTMLAttributes,
  type ReactElement,
  type ReactNode,
} from 'react';
import { CheckCircle2, Lock, Unlock, Upload } from 'lucide-react';
import { ModeChoiceCard } from '@/features/tests/shared/ModeChoiceCard';
import { cn } from '@/lib/utils';
import { analysisHelp } from '@/shared/info/fieldHelp';
import { AnalysisInfo } from '@/shared/info/AnalysisInfo';
import type { DatasetColumn } from '@/features/advanced-analysis/dataset';
import { ColumnChoicePoll } from './ColumnChoicePoll';

import { SelectMenu } from '@/components/ui/select-menu';
export const inputStyle = 'min-w-0 w-full rounded-md border border-border bg-background px-3 py-2 text-sm text-foreground focus-visible:outline-2 focus-visible:outline-ring';
export const inputErrorStyle = 'border-destructive/80 ring-1 ring-destructive/30 focus-visible:outline-destructive';
export const panelStyle = 'space-y-4 border-t border-border/60 pt-5';

export function ColumnSelect({
  label,
  value,
  columns,
  onChange,
  help,
  helpKey,
  error,
  className,
  poll = false,
  disabledColumns,
  disabledReason,
  recommendedColumn,
}: {
  label: string;
  value?: string;
  columns: DatasetColumn[];
  onChange: (value: string) => void;
  help?: string;
  helpKey?: string;
  error?: string;
  className?: string;
  poll?: boolean;
  disabledColumns?: ReadonlySet<string>;
  disabledReason?: string;
  recommendedColumn?: string;
}) {
  const id = useId();
  const errorId = `${id}-error`;
  const usePollOnly = poll && columns.length > 0;
  return <div className={cn('grid gap-1.5 text-sm', className)}>
    <div className="flex items-center gap-1">
      <label htmlFor={id} className="font-medium text-foreground">{label}</label>
      <AnalysisInfo title={label} helpKey={helpKey} detail={help} />
    </div>
    <SelectMenu
      id={id}
      tabIndex={usePollOnly ? -1 : undefined}
      aria-invalid={error ? 'true' : undefined}
      aria-describedby={error ? errorId : undefined}
      className={usePollOnly ? 'sr-only' : cn(inputStyle, error && inputErrorStyle)}
      value={value ?? ''}
      onChange={(event) => onChange(event.currentTarget.value)}
    >
      <option value="">Selecione</option>
      {value && !columns.some((column) => column.name === value) && <option value={value}>{value} (indisponível)</option>}
      {columns.map((column) => (
        <option key={column.name} value={column.name} disabled={disabledColumns?.has(column.name)}>
          {column.name}
        </option>
      ))}
    </SelectMenu>
    {usePollOnly && (
      <ColumnChoicePoll
        compact
        columns={columns}
        value={value ?? ''}
        disabledColumns={disabledColumns}
        disabledReason={disabledReason}
        recommendedColumn={recommendedColumn}
        ariaLabel={`Seleção visual de ${label}`}
        onChange={(next) => onChange(Array.isArray(next) ? (next[0] ?? '') : next)}
      />
    )}
    {error && <p id={errorId} className="lacir-field-enter text-xs text-destructive">{error}</p>}
  </div>;
}

type ControlProps = {
  id?: string;
  className?: string;
  disabled?: boolean;
  defaultValue?: string | number | readonly string[];
  children?: ReactNode;
  value?: string | number | readonly string[];
  'aria-invalid'?: 'true' | 'false' | boolean;
  'aria-describedby'?: string;
};

function optionValues(children: ReactNode): string[] {
  return Children.toArray(children).flatMap((child) => {
    if (!isValidElement<ControlProps>(child)) return [];
    if (child.type !== 'option') return optionValues(child.props.children);
    const value = child.props.value ?? child.props.children;
    return typeof value === 'string' || typeof value === 'number' ? [String(value)] : [];
  });
}

export function AnalysisField({ label, children, className, helpKey, segmented = false, lockable = false, locked: controlledLocked, onLockedChange, error }: {
  label: string;
  children: ReactElement<ControlProps>;
  className?: string;
  helpKey?: string;
  segmented?: boolean;
  lockable?: boolean;
  locked?: boolean;
  onLockedChange?: (locked: boolean) => void;
  error?: string;
}) {
  const id = useId();
  const errorId = `${id}-error`;
  const configured = children.props.value ?? children.props.defaultValue;
  const [internalLocked, setInternalLocked] = useState(lockable && configured !== undefined && configured !== '');
  const locked = controlledLocked !== undefined ? controlledLocked : internalLocked;
  const setLocked = (next: boolean) => {
    setInternalLocked(next);
    onLockedChange?.(next);
  };
  const Icon = locked ? Lock : Unlock;
  const toggle = lockable ? <button type="button" className="inline-flex size-7 shrink-0 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-white/5 hover:text-foreground focus-visible:outline-2 focus-visible:outline-ring" aria-pressed={locked}
    aria-label={`${locked ? 'Desbloquear' : 'Bloquear'} ${label}`} title={locked ? `Desbloqueie para alterar ${label.toLowerCase()}` : 'Clique para manter esta configuração'} onClick={() => setLocked(!locked)}><Icon size={14} aria-hidden /></button> : null;
  // O controle de lista é o SelectMenu (painel padronizado); `select` cobre algum nativo remanescente.
  const isSelectControl = children.type === SelectMenu || children.type === 'select';
  const availableValues = isSelectControl ? optionValues(children.props.children) : undefined;
  if (segmented && isSelectControl) {
    const control = children as ReactElement<SelectHTMLAttributes<HTMLSelectElement>>;
    const help = analysisHelp(helpKey ?? label);
    const options = Children.toArray(control.props.children).flatMap((child) => {
      if (!isValidElement<ControlProps>(child) || child.type !== 'option') return [];
      const value = String(child.props.value ?? child.props.children);
      const choice = help?.choices?.find((choice) => choice.value === value);
      return [{ id: value, title: String(child.props.children), description: choice?.detail ?? help?.detail ?? label, example: choice?.example ?? help?.example }];
    });
    return <div className={cn('space-y-1', className)}>
      <ModeChoiceCard className="[&_h3]:text-sm [&_h3]:font-medium" groupLabel={label} value={String(control.props.value ?? '')} options={options}
        disabled={locked || control.props.disabled} headerAction={toggle}
        onChange={(value) => control.props.onChange?.({ currentTarget: { value }, target: { value } } as ChangeEvent<HTMLSelectElement>)} />
      {error && <p id={errorId} className="text-xs text-destructive">{error}</p>}
    </div>;
  }
  return <div className={`grid gap-1 text-sm ${className ?? ''}`}>
    <div className="flex items-center gap-1">
      <label htmlFor={id} className="font-medium text-foreground">{label}</label>
      {toggle}
      <AnalysisInfo title={label} helpKey={helpKey} availableValues={availableValues}
        selectedValue={typeof children.props.value === 'string' ? children.props.value : undefined} />
    </div>
    {cloneElement(children, {
      id,
      disabled: children.props.disabled || locked,
      className: cn(children.props.className, error && inputErrorStyle),
      'aria-invalid': error ? 'true' : children.props['aria-invalid'],
      'aria-describedby': error ? errorId : children.props['aria-describedby'],
    })}
    {error && <p id={errorId} className="lacir-field-enter text-xs text-destructive">{error}</p>}
  </div>;
}

export interface FileDropInputProps {
  label: string;
  accept: string;
  disabled?: boolean;
  fileName?: string;
  summary?: string;
  emptyPrompt?: string;
  error?: string;
  help?: string;
  helpKey?: string;
  className?: string;
  onFileSelect: (file: File) => void;
}

/**
 * Refined drag-and-drop file selector matching LACIR's dashed TabularInputPanel
 * dropzone aesthetic, replacing native browser `<input type="file">` controls.
 */
export function FileDropInput({
  label,
  accept,
  disabled = false,
  fileName,
  summary,
  emptyPrompt = 'Arraste o arquivo aqui ou clique para selecionar',
  error,
  help,
  helpKey,
  className,
  onFileSelect,
}: FileDropInputProps) {
  const id = useId();
  const errorId = `${id}-error`;
  const inputRef = useRef<HTMLInputElement>(null);
  const [isDragOver, setIsDragOver] = useState(false);

  function handleDrop(event: DragEvent<HTMLButtonElement>) {
    event.preventDefault();
    setIsDragOver(false);
    if (disabled) return;
    const file = event.dataTransfer.files?.[0];
    if (file) onFileSelect(file);
  }

  return (
    <div className={cn('grid gap-1.5 text-sm', className)}>
      <div className="flex items-center gap-1">
        <label htmlFor={id} className="font-medium text-foreground">{label}</label>
        <AnalysisInfo title={label} helpKey={helpKey} detail={help} />
      </div>
      <input
        ref={inputRef}
        id={id}
        type="file"
        accept={accept}
        disabled={disabled}
        aria-invalid={error ? 'true' : undefined}
        aria-describedby={error ? errorId : undefined}
        className="sr-only"
        onChange={(event) => {
          const file = event.currentTarget.files?.[0];
          event.currentTarget.value = '';
          if (file) onFileSelect(file);
        }}
      />
      <button
        type="button"
        disabled={disabled}
        data-dropzone="true"
        data-drag-over={isDragOver ? 'true' : undefined}
        onClick={() => inputRef.current?.click()}
        onDragOver={(event) => {
          event.preventDefault();
          if (!disabled && !isDragOver) setIsDragOver(true);
        }}
        onDragLeave={() => setIsDragOver(false)}
        onDrop={handleDrop}
        className={cn(
          'group/drop flex w-full cursor-pointer items-center justify-between gap-3 rounded-lg border-2 border-dashed px-4 py-3 text-left transition-colors duration-200',
          'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-50',
          error
            ? 'border-destructive/70 bg-destructive/[0.04]'
            : fileName
            ? 'border-emerald-500/45 bg-emerald-500/[0.03] hover:border-emerald-500/70'
            : 'border-border bg-background/40 hover:border-white/40 hover:bg-white/[0.02]',
          isDragOver && 'border-primary bg-primary/10',
        )}
      >
        <div className="flex min-w-0 items-center gap-3">
          <span
            aria-hidden="true"
            className={cn(
              'flex size-8 shrink-0 items-center justify-center rounded-md border transition-colors',
              error
                ? 'border-destructive/40 text-destructive'
                : fileName
                ? 'border-emerald-500/40 text-emerald-400'
                : 'border-border/80 text-muted-foreground group-hover/drop:text-foreground',
            )}
          >
            {fileName ? <CheckCircle2 className="size-4" /> : <Upload className="size-4" />}
          </span>
          <div className="min-w-0">
            <p className="truncate text-sm font-medium text-foreground">
              {fileName ?? emptyPrompt}
            </p>
            <p className="truncate text-xs text-muted-foreground">
              {summary ?? `Formatos aceitos: ${accept.replace(/\./g, '').toUpperCase().replace(/,/g, ', ')}`}
            </p>
          </div>
        </div>
        <span className="shrink-0 text-xs font-semibold text-muted-foreground transition-colors group-hover/drop:text-foreground">
          {fileName ? 'Trocar' : 'Selecionar'}
        </span>
      </button>
      {error && (
        <p id={errorId} role="alert" className="lacir-field-enter text-xs text-destructive">
          {error}
        </p>
      )}
    </div>
  );
}
