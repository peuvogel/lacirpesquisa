import * as React from 'react';

import { cn } from '@/lib/utils';
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectLabel,
  SelectSeparator,
  SelectTrigger,
  SelectValue,
} from './select';

/**
 * O Radix reserva `''` para "nenhum valor"; um `<option value="">` (o clássico
 * "Selecione" ou "Nenhum") vira este valor interno e volta a ser `''` para quem
 * usa o componente.
 */
const EMPTY_VALUE = '__lacir-select-empty__';

interface OptionEntry {
  kind: 'option';
  key: string;
  value: string;
  label: React.ReactNode;
  disabled: boolean;
}

interface GroupEntry {
  kind: 'group';
  key: string;
  label: string;
  options: OptionEntry[];
}

type Entry = OptionEntry | GroupEntry;

type OptionProps = React.OptionHTMLAttributes<HTMLOptionElement>;
type OptgroupProps = React.OptgroupHTMLAttributes<HTMLOptGroupElement>;

function textOf(node: React.ReactNode): string {
  if (node === null || node === undefined || typeof node === 'boolean') return '';
  if (typeof node === 'string' || typeof node === 'number') return String(node);
  if (Array.isArray(node)) return node.map(textOf).join('');
  if (React.isValidElement<{ children?: React.ReactNode }>(node)) return textOf(node.props.children);
  return '';
}

function toOption(element: React.ReactElement<OptionProps>, key: string): OptionEntry | undefined {
  if (element.props.hidden) return undefined;
  const raw = element.props.value ?? textOf(element.props.children);
  const value = Array.isArray(raw) ? String(raw[0] ?? '') : String(raw);
  return {
    kind: 'option',
    key,
    value,
    label: element.props.label ?? element.props.children,
    disabled: !!element.props.disabled,
  };
}

/** Lê `<option>` e `<optgroup>` (inclusive dentro de fragmentos e `.map`). */
function collectEntries(children: React.ReactNode, keyPrefix = ''): Entry[] {
  const entries: Entry[] = [];
  React.Children.toArray(children).forEach((child, index) => {
    if (!React.isValidElement(child)) return;
    const key = `${keyPrefix}${child.key ?? index}`;
    if (child.type === 'option') {
      const option = toOption(child as React.ReactElement<OptionProps>, key);
      if (option) entries.push(option);
      return;
    }
    if (child.type === 'optgroup') {
      const group = child as React.ReactElement<OptgroupProps>;
      const options = collectEntries(group.props.children, `${key}/`)
        .flatMap((entry) => (entry.kind === 'option' ? [entry] : entry.options));
      entries.push({ kind: 'group', key, label: String(group.props.label ?? ''), options });
      return;
    }
    const nested = (child.props as { children?: React.ReactNode }).children;
    if (nested !== undefined) entries.push(...collectEntries(nested, `${key}/`));
  });
  return entries;
}

/** Agrupa opções soltas consecutivas numa seção sem título; cada `<optgroup>` é uma seção. */
function sections(entries: Entry[]): Array<{ key: string; label?: string; options: OptionEntry[] }> {
  const result: Array<{ key: string; label?: string; options: OptionEntry[] }> = [];
  entries.forEach((entry) => {
    if (entry.kind === 'group') {
      result.push({ key: entry.key, label: entry.label, options: entry.options });
      return;
    }
    const last = result[result.length - 1];
    if (last && last.label === undefined) last.options.push(entry);
    else result.push({ key: `loose-${entry.key}`, options: [entry] });
  });
  return result;
}

const toRadix = (value: string) => (value === '' ? EMPTY_VALUE : value);
const fromRadix = (value: string) => (value === EMPTY_VALUE ? '' : value);

function normalize(value: SelectMenuProps['value']): string | undefined {
  if (value === undefined || value === null) return undefined;
  if (Array.isArray(value)) return String(value[0] ?? '');
  return String(value);
}

export interface SelectMenuProps
  extends Omit<React.SelectHTMLAttributes<HTMLSelectElement>, 'onChange' | 'size' | 'multiple' | 'value' | 'defaultValue'> {
  value?: string | number | readonly string[] | null;
  defaultValue?: string | number | readonly string[];
  /** Mesmo contrato do `<select>`: lê-se `event.target.value` (ou `currentTarget`). */
  onChange?: (event: React.ChangeEvent<HTMLSelectElement>) => void;
  onValueChange?: (value: string) => void;
  /** Texto exibido quando nenhuma opção corresponde ao valor. */
  placeholder?: string;
  size?: 'sm' | 'default';
  contentClassName?: string;
}

/**
 * Substituto direto do `<select>` nativo: aceita os mesmos `<option>`,
 * `<optgroup>`, `value` e `onChange`, mas abre o painel padronizado do
 * design system (shadcn/Radix) em vez da lista do navegador.
 */
export function SelectMenu({
  value,
  defaultValue,
  onChange,
  onValueChange,
  placeholder,
  size = 'default',
  contentClassName,
  children,
  className,
  disabled,
  required,
  name,
  id,
  form: _form,
  autoComplete: _autoComplete,
  ...triggerProps
}: SelectMenuProps) {
  const entries = React.useMemo(() => collectEntries(children), [children]);
  const options = React.useMemo(
    () => entries.flatMap((entry) => (entry.kind === 'option' ? [entry] : entry.options)),
    [entries],
  );
  const firstEnabled = options.find((option) => !option.disabled)?.value;

  const controlled = normalize(value);
  const [uncontrolled, setUncontrolled] = React.useState(() => normalize(defaultValue));
  const requested = controlled ?? uncontrolled;
  // Como o <select> nativo: sem correspondência, aparece a primeira opção válida.
  const current = requested !== undefined && options.some((option) => option.value === requested)
    ? requested
    : placeholder !== undefined ? undefined : firstEnabled;

  const handleValueChange = (radixValue: string) => {
    const next = fromRadix(radixValue);
    if (controlled === undefined) setUncontrolled(next);
    onValueChange?.(next);
    if (onChange) {
      const target = { value: next, name: name ?? '', id: id ?? '' } as unknown as HTMLSelectElement;
      onChange({
        target,
        currentTarget: target,
        type: 'change',
        bubbles: true,
        defaultPrevented: false,
        isDefaultPrevented: () => false,
        isPropagationStopped: () => false,
        preventDefault: () => {},
        stopPropagation: () => {},
        persist: () => {},
      } as unknown as React.ChangeEvent<HTMLSelectElement>);
    }
  };

  const renderOption = (option: OptionEntry) => (
    <SelectItem key={option.key} value={toRadix(option.value)} disabled={option.disabled} data-value={option.value}>
      {option.label}
    </SelectItem>
  );

  return (
    <Select
      value={current === undefined ? '' : toRadix(current)}
      onValueChange={handleValueChange}
      disabled={disabled}
      required={required}
      name={name}
    >
      <SelectTrigger
        id={id}
        size={size}
        data-value={current ?? ''}
        // Como no <select>: `.value` do gatilho é o valor atual (o botão é
        // type="button", então o atributo não submete nada).
        value={current ?? ''}
        // Altura acompanha o padding do contexto (alinha com os campos vizinhos),
        // com o mínimo do design system.
        className={cn(
          'min-h-8 w-full min-w-0 justify-between text-left data-[size=default]:h-auto data-[size=sm]:h-auto data-[size=sm]:min-h-7',
          className,
        )}
        {...(triggerProps as React.ComponentProps<typeof SelectTrigger>)}
      >
        <SelectValue placeholder={placeholder} />
      </SelectTrigger>
      {/* z acima dos painéis flutuantes do app (filtros em z-[140]/z-[160]). */}
      <SelectContent className={cn('z-[200]', contentClassName)}>
        {sections(entries).map((section, index) => (
          <React.Fragment key={section.key}>
            {index > 0 && section.label !== undefined && <SelectSeparator />}
            <SelectGroup>
              {section.label && <SelectLabel>{section.label}</SelectLabel>}
              {section.options.map(renderOption)}
            </SelectGroup>
          </React.Fragment>
        ))}
      </SelectContent>
    </Select>
  );
}
