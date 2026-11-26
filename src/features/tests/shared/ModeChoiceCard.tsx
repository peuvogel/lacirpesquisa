import { useId, useRef, type KeyboardEvent, type ReactNode } from 'react';
import { LayoutGroup, motion, useReducedMotion } from 'motion/react';
import { Info } from 'lucide-react';

import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { cn } from '@/lib/utils';

export interface ModeChoiceDetailSection {
  label: string;
  text: string;
}

export interface ModeChoiceOption {
  id: string;
  title: string;
  description: string;
  example?: string;
  badge?: string;
  sections?: readonly ModeChoiceDetailSection[];
}

export interface ModeChoiceCardProps {
  options: ModeChoiceOption[];
  value: string;
  onChange: (id: string) => void;
  groupLabel: string;
  className?: string;
  disabled?: boolean;
  headerAction?: ReactNode;
  hideDefaultInfo?: boolean;
}

const PILL_SPRING = { type: 'spring' as const, bounce: 0, duration: 0.34 };
const MODE_EXAMPLES: Record<string, string> = {
  independent: 'Compare a permanência de pacientes internados no Hospital A com a de outros pacientes no Hospital B.',
  paired: 'Na mesma linha, informe a pressão de uma pessoa antes e depois do tratamento. Repita para cada pessoa.',
  wide: 'Use a coluna hospital_a com 2, 4 e 7 dias e a coluna hospital_b com 3 e 6 dias. Cada coluna forma um grupo.',
  long: 'Uma linha contém 2 dias e Hospital A. A próxima pode conter 3 dias e Hospital B. A coluna de hospital indica o grupo.',
  pearson: 'Se x vale 1, 2, 3 e y vale 2, 4, 6, os pontos seguem uma reta. Use Pearson para medir esse padrão.',
  spearman: 'Se x vale 1, 2, 3 e y vale 2, 5, 6, y sempre aumenta, mas em ritmos diferentes. Use Spearman para comparar a ordem.',
};

/**
 * Segmented control (pílula deslizante) para escolher entre modos mutuamente
 * exclusivos de um mesmo teste. Mantém a semântica de radiogroup exigida pelo
 * UI-SPEC; as descrições de cada modo vivem no popover de info.
 */
export function ModeChoiceCard({
  options,
  value,
  onChange,
  groupLabel,
  className,
  disabled = false,
  headerAction,
  hideDefaultInfo = false,
}: ModeChoiceCardProps) {
  const pillId = `mode-choice-pill-${useId()}`;
  const reduceMotion = useReducedMotion();
  const buttonRefs = useRef<Array<HTMLButtonElement | null>>([]);

  // Roving tabindex: o modo ativo é o único ponto de entrada por Tab. Se `value`
  // não casar com nenhuma opção, o primeiro botão assume o foco para o grupo não
  // ficar inalcançável pelo teclado.
  const selectedIndex = options.findIndex((option) => option.id === value);
  const focusableIndex = selectedIndex >= 0 ? selectedIndex : 0;

  const selectAt = (index: number) => {
    const option = options[index];
    if (!option) return;
    onChange(option.id);
    buttonRefs.current[index]?.focus();
  };

  const handleKeyDown = (event: KeyboardEvent<HTMLButtonElement>, index: number) => {
    const last = options.length - 1;
    switch (event.key) {
      case 'ArrowRight':
      case 'ArrowDown':
        event.preventDefault();
        selectAt(index === last ? 0 : index + 1);
        break;
      case 'ArrowLeft':
      case 'ArrowUp':
        event.preventDefault();
        selectAt(index === 0 ? last : index - 1);
        break;
      case 'Home':
        event.preventDefault();
        selectAt(0);
        break;
      case 'End':
        event.preventDefault();
        selectAt(last);
        break;
      default:
        break;
    }
  };

  return (
    <div className={cn('space-y-2', className)}>
      <div className="flex items-center justify-between gap-2">
        <h3 className="text-lg font-bold text-foreground">{groupLabel}</h3>
        <div className="flex items-center gap-1">{!hideDefaultInfo && <ModeInfoPopover options={options} value={value} groupLabel={groupLabel} />}{headerAction}</div>
      </div>

      <LayoutGroup id={pillId}>
        <div
          role="radiogroup"
          aria-label={groupLabel}
          className="flex flex-col gap-0.5 rounded-lg border border-border bg-[var(--color-surface)] p-1 sm:flex-row"
        >
          {options.map((option, index) => {
            const selected = value === option.id;
            return (
              <button
                key={option.id}
                ref={(node) => {
                  buttonRefs.current[index] = node;
                }}
                type="button"
                role="radio"
                disabled={disabled}
                aria-checked={selected}
                tabIndex={index === focusableIndex ? 0 : -1}
                onClick={() => onChange(option.id)}
                onKeyDown={(event) => handleKeyDown(event, index)}
                className={cn(
                  'relative flex min-h-[44px] flex-1 items-center justify-center rounded-md px-4 py-2.5 text-center text-sm font-bold transition-colors',
                  'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-[var(--color-bg)]',
                  selected
                    ? 'text-foreground'
                    : 'text-muted-foreground hover:bg-white/[0.04] hover:text-foreground',
                )}
              >
                {selected ? (
                  <motion.span
                    layoutId={pillId}
                    aria-hidden
                    className="absolute inset-0 rounded-md border border-white/[0.10] bg-white/[0.08]"
                    transition={reduceMotion ? { duration: 0 } : PILL_SPRING}
                  />
                ) : null}
                <span className="relative">{option.title}</span>
              </button>
            );
          })}
        </div>
      </LayoutGroup>
    </div>
  );
}

function ModeInfoPopover({
  options,
  value,
  groupLabel,
}: {
  options: ModeChoiceOption[];
  value: string;
  groupLabel: string;
}) {
  const hasDetailedSections = options.some((option) => (option.sections?.length ?? 0) > 0);
  return (
    <Popover>
      <PopoverTrigger asChild>
        <button
          type="button"
          aria-label={`Sobre as opções de ${groupLabel.toLowerCase()}`}
          className="inline-flex size-7 shrink-0 items-center justify-center rounded-full bg-transparent text-white transition-opacity hover:opacity-70 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          <Info className="size-3.5" aria-hidden />
        </button>
      </PopoverTrigger>
      <PopoverContent
        align="end"
        aria-label={`Opções de ${groupLabel.toLowerCase()}`}
        className={cn(
          'max-h-[75vh] max-w-[calc(100vw-2rem)] overflow-y-auto bg-[var(--color-elevated)]',
          hasDetailedSections ? 'w-[min(92vw,36rem)]' : 'w-80',
        )}
      >
        <dl className="space-y-3">
          {options.map((option) => {
            const selected = value === option.id;
            const example = option.example ?? MODE_EXAMPLES[option.id];
            const description = example ? option.description.split(/\s+Ex(?:emplo)?\.?[:]\s/)[0] : option.description;
            return (
              <div
                key={option.id}
                aria-current={selected ? 'true' : undefined}
                className={cn(
                  '-mx-2 rounded-md px-2.5 py-2',
                  selected && 'border border-accent/35 bg-white/[0.06]',
                )}
              >
                <dt className="flex flex-wrap items-center gap-1.5 text-sm font-bold text-foreground">
                  <span>{option.title}</span>
                  {option.badge ? (
                    <span className="rounded bg-accent/15 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-accent">
                      {option.badge}
                    </span>
                  ) : null}
                </dt>
                <dd className="mt-1 space-y-1.5 text-xs leading-relaxed text-muted-foreground">
                  <p>{description}</p>
                  {option.sections?.map((sec) => (
                    <div key={sec.label} className="rounded border border-border/60 bg-background/40 px-2 py-1.5">
                      <p className="font-semibold text-foreground">{sec.label}</p>
                      <p className="mt-0.5 leading-relaxed text-muted-foreground">{sec.text}</p>
                    </div>
                  ))}
                  {example && (
                    <p className="mt-1 text-foreground">
                      <span className="font-semibold">Exemplo: </span>
                      {example}
                    </p>
                  )}
                </dd>
              </div>
            );
          })}
        </dl>
      </PopoverContent>
    </Popover>
  );
}
