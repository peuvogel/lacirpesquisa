import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ComponentProps,
  type KeyboardEvent,
  type MouseEvent,
} from 'react';
import { cva } from 'class-variance-authority';
import { Check } from 'lucide-react';
import { cn } from '@/lib/utils';

function useControllableState<T>({
  prop,
  defaultProp,
  onChange,
}: {
  prop: T | undefined;
  defaultProp: T;
  onChange?: (next: T) => void;
}): [T, (updater: T | ((prev: T) => T)) => void] {
  const [uncontrolled, setUncontrolled] = useState<T>(defaultProp);
  const isControlled = prop !== undefined;
  const value = isControlled ? prop : uncontrolled;
  const onChangeRef = useRef(onChange);
  onChangeRef.current = onChange;

  const setValue = useCallback(
    (updater: T | ((prev: T) => T)) => {
      const next =
        typeof updater === 'function'
          ? (updater as (prev: T) => T)(value)
          : updater;
      if (!isControlled) {
        setUncontrolled(next);
      }
      if (!Object.is(next, value)) {
        onChangeRef.current?.(next);
      }
    },
    [isControlled, value],
  );

  return [value, setValue];
}

/* -----------------------------------------------------------------------------
 * Types
 * -------------------------------------------------------------------------- */

export interface ChoicePollRootProps
  extends Omit<ComponentProps<'div'>, 'defaultValue'> {
  /** Currently selected option(s) - controlled */
  value?: string | string[];
  /** Default selected option(s) - uncontrolled */
  defaultValue?: string | string[];
  /** Callback when selection changes */
  onValueChange?: (value: string | string[]) => void;
  /** Whether multiple selections are allowed */
  multiple?: boolean;
  /** Whether the poll is disabled */
  disabled?: boolean;
  /** Whether poll results should be visible after voting */
  showResults?: boolean;
  /** Vote counts per option (for showing results) */
  votes?: Record<string, number>;
  /** Whether user has submitted their vote */
  hasVoted?: boolean;
}

export interface ChoicePollOptionProps extends ComponentProps<'button'> {
  /** Unique identifier for this option */
  value: string;
  /** Whether this specific option is disabled */
  disabled?: boolean;
}

export type ChoicePollHeaderProps = ComponentProps<'div'>;
export type ChoicePollTitleProps = ComponentProps<'h3'>;
export type ChoicePollDescriptionProps = ComponentProps<'p'>;
export type ChoicePollOptionsProps = ComponentProps<'div'>;
export type ChoicePollLabelProps = ComponentProps<'span'>;
export type ChoicePollIndicatorProps = ComponentProps<'span'>;
export type ChoicePollProgressProps = ComponentProps<'div'>;
export type ChoicePollPercentageProps = ComponentProps<'span'>;

export interface ChoicePollFooterProps extends ComponentProps<'div'> {
  /** Total number of votes */
  totalVotes?: number;
}

/* -----------------------------------------------------------------------------
 * Context
 * -------------------------------------------------------------------------- */

interface ChoicePollContextValue {
  selected: string[];
  multiple: boolean;
  disabled: boolean;
  showResults: boolean;
  votes: Record<string, number>;
  totalVotes: number;
  hasVoted: boolean;
  select: (optionId: string) => void;
  isSelected: (optionId: string) => boolean;
  getPercentage: (optionId: string) => number;
}

const ChoicePollContext = createContext<ChoicePollContextValue | null>(null);

function useChoicePollContext() {
  const context = useContext(ChoicePollContext);
  if (!context) {
    throw new Error('ChoicePoll components must be used within ChoicePoll.Root');
  }
  return context;
}

interface ChoicePollOptionContextValue {
  optionId: string;
  disabled: boolean;
  isSelected: boolean;
  percentage: number;
}

const ChoicePollOptionContext =
  createContext<ChoicePollOptionContextValue | null>(null);

function useChoicePollOptionContext() {
  const context = useContext(ChoicePollOptionContext);
  if (!context) {
    throw new Error(
      'ChoicePoll.Option sub-components must be used within ChoicePoll.Option',
    );
  }
  return context;
}

function useAnimatedPercentage(percentage: number, shouldShowResults: boolean) {
  const [animatedPercentage, setAnimatedPercentage] = useState(
    shouldShowResults ? percentage : 0,
  );

  useEffect(() => {
    if (!shouldShowResults) {
      setAnimatedPercentage(0);
      return;
    }

    const frame = requestAnimationFrame(() => {
      setAnimatedPercentage(percentage);
    });

    return () => cancelAnimationFrame(frame);
  }, [percentage, shouldShowResults]);

  return animatedPercentage;
}

/* -----------------------------------------------------------------------------
 * Variants
 * -------------------------------------------------------------------------- */

const optionVariants = cva(
  [
    'group relative flex min-w-0 w-full cursor-pointer items-center gap-3 overflow-hidden rounded-lg border p-3 text-left',
    'transition-colors duration-150 ease-out',
    'focus-visible:ring-ring focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:outline-none',
    'disabled:cursor-not-allowed disabled:opacity-50',
  ],
  {
    variants: {
      state: {
        idle: [
          'border-border bg-background/50 hover:border-white/20 hover:bg-white/[0.03]',
        ],
        selected: [
          'border-white/25 bg-white/[0.07]',
          'hover:border-white/35 hover:bg-white/[0.09]',
        ],
        voted: ['border-border bg-muted/30 cursor-default'],
      },
    },
    defaultVariants: {
      state: 'idle',
    },
  },
);

const indicatorVariants = cva(
  [
    'flex h-4 w-4 shrink-0 items-center justify-center border',
    'transition-colors duration-150 ease-out',
  ],
  {
    variants: {
      state: {
        idle: 'border-muted-foreground/40 bg-transparent',
        selected: 'border-foreground bg-foreground text-background',
        voted: 'border-muted-foreground/30 bg-muted',
      },
      multiple: {
        true: 'rounded-[4px]',
        false: 'rounded-full',
      },
    },
    defaultVariants: {
      state: 'idle',
      multiple: false,
    },
  },
);

const progressVariants = cva(
  [
    'pointer-events-none absolute inset-y-0 left-0 rounded-l-lg',
    'transition-all duration-500 ease-out',
  ],
  {
    variants: {
      state: {
        idle: 'bg-transparent',
        selected: 'bg-white/10',
        voted: 'bg-white/5',
      },
    },
    defaultVariants: {
      state: 'idle',
    },
  },
);

/* -----------------------------------------------------------------------------
 * Root
 * -------------------------------------------------------------------------- */

function ChoicePollRoot({
  value: controlledValue,
  defaultValue,
  onValueChange,
  multiple = false,
  disabled = false,
  showResults = false,
  votes = {},
  hasVoted = false,
  children,
  className,
  ...props
}: ChoicePollRootProps) {
  const normalizeValue = (val: string | string[] | undefined): string[] => {
    if (!val) return [];
    return Array.isArray(val) ? val : [val];
  };

  const [selectedArray, setSelectedArray] = useControllableState<string[]>({
    prop: controlledValue !== undefined ? normalizeValue(controlledValue) : undefined,
    defaultProp: normalizeValue(defaultValue),
    onChange: (arr) => {
      if (onValueChange) {
        onValueChange(multiple ? arr : (arr[0] ?? ''));
      }
    },
  });

  const selected = selectedArray ?? [];

  const totalVotes = useMemo(
    () => Object.values(votes).reduce((sum, count) => sum + count, 0),
    [votes],
  );

  const select = useCallback(
    (optionId: string) => {
      if (disabled || hasVoted) return;

      setSelectedArray((prev) => {
        const current = prev ?? [];
        const isCurrentlySelected = current.includes(optionId);

        if (multiple) {
          return isCurrentlySelected
            ? current.filter((id) => id !== optionId)
            : [...current, optionId];
        }
        return isCurrentlySelected ? [] : [optionId];
      });
    },
    [disabled, hasVoted, multiple, setSelectedArray],
  );

  const isSelected = useCallback(
    (optionId: string) => selected.includes(optionId),
    [selected],
  );

  const getPercentage = useCallback(
    (optionId: string) => {
      if (totalVotes === 0) return 0;
      return Math.round(((votes[optionId] ?? 0) / totalVotes) * 100);
    },
    [votes, totalVotes],
  );

  const contextValue = useMemo(
    () => ({
      selected,
      multiple,
      disabled,
      showResults: showResults && hasVoted,
      votes,
      totalVotes,
      hasVoted,
      select,
      isSelected,
      getPercentage,
    }),
    [
      selected,
      multiple,
      disabled,
      showResults,
      hasVoted,
      votes,
      totalVotes,
      select,
      isSelected,
      getPercentage,
    ],
  );

  return (
    <ChoicePollContext.Provider value={contextValue}>
      <div
        className={cn('flex flex-col gap-3', className)}
        data-disabled={disabled ? true : undefined}
        data-has-voted={hasVoted ? true : undefined}
        data-multiple={multiple ? true : undefined}
        data-slot="choice-poll"
        {...props}
      >
        {children}
      </div>
    </ChoicePollContext.Provider>
  );
}

function ChoicePollHeader({
  children,
  className,
  ...props
}: ChoicePollHeaderProps) {
  return (
    <div
      className={cn('flex flex-col gap-1', className)}
      data-slot="choice-poll-header"
      {...props}
    >
      {children}
    </div>
  );
}

function ChoicePollTitle({
  children,
  className,
  ...props
}: ChoicePollTitleProps) {
  return (
    <h3
      className={cn('text-sm font-semibold tracking-tight text-foreground', className)}
      data-slot="choice-poll-title"
      {...props}
    >
      {children}
    </h3>
  );
}

function ChoicePollDescription({
  children,
  className,
  ...props
}: ChoicePollDescriptionProps) {
  return (
    <p
      className={cn('text-xs text-muted-foreground', className)}
      data-slot="choice-poll-description"
      {...props}
    >
      {children}
    </p>
  );
}

function ChoicePollOptions({
  children,
  className,
  ...props
}: ChoicePollOptionsProps) {
  const containerRef = useRef<HTMLDivElement>(null);

  const handleKeyDown = useCallback((event: KeyboardEvent<HTMLDivElement>) => {
    const container = containerRef.current;
    if (!container) return;

    const options = Array.from(
      container.querySelectorAll<HTMLButtonElement>(
        '[data-slot="choice-poll-option"]:not([disabled])',
      ),
    );
    const currentIndex = options.indexOf(
      document.activeElement as HTMLButtonElement,
    );

    let nextIndex = currentIndex;

    switch (event.key) {
      case 'ArrowDown':
      case 'ArrowRight':
        event.preventDefault();
        nextIndex = currentIndex < options.length - 1 ? currentIndex + 1 : 0;
        break;
      case 'ArrowUp':
      case 'ArrowLeft':
        event.preventDefault();
        nextIndex = currentIndex > 0 ? currentIndex - 1 : options.length - 1;
        break;
      case 'Home':
        event.preventDefault();
        nextIndex = 0;
        break;
      case 'End':
        event.preventDefault();
        nextIndex = options.length - 1;
        break;
      default:
        break;
    }

    options[nextIndex]?.focus();
  }, []);

  return (
    <div
      className={cn('flex flex-col gap-2', className)}
      data-slot="choice-poll-options"
      onKeyDown={handleKeyDown}
      ref={containerRef}
      role="listbox"
      {...props}
    >
      {children}
    </div>
  );
}

function ChoicePollOption({
  value,
  disabled: optionDisabled = false,
  children,
  className,
  onClick,
  ...props
}: ChoicePollOptionProps) {
  const {
    disabled: rootDisabled,
    hasVoted,
    showResults,
    isSelected,
    select,
    getPercentage,
  } = useChoicePollContext();

  const disabled = rootDisabled || optionDisabled;
  const selected = isSelected(value);
  const percentage = getPercentage(value);
  const animatedPercentage = useAnimatedPercentage(percentage, showResults);

  const state: 'idle' | 'selected' | 'voted' = hasVoted
    ? 'voted'
    : selected
      ? 'selected'
      : 'idle';

  const handleClick = useCallback(
    (event: MouseEvent<HTMLButtonElement>) => {
      onClick?.(event);
      if (!(event.defaultPrevented || disabled)) {
        select(value);
      }
    },
    [onClick, disabled, select, value],
  );

  const optionContextValue = useMemo(
    () => ({
      optionId: value,
      disabled,
      isSelected: selected,
      percentage,
    }),
    [value, disabled, selected, percentage],
  );

  return (
    <ChoicePollOptionContext.Provider value={optionContextValue}>
      <button
        aria-disabled={disabled || hasVoted}
        aria-selected={selected}
        className={cn(optionVariants({ state }), className)}
        data-disabled={disabled ? true : undefined}
        data-percentage={percentage}
        data-selected={selected ? true : undefined}
        data-slot="choice-poll-option"
        data-state={state}
        data-value={value}
        disabled={disabled || hasVoted}
        onClick={handleClick}
        role="option"
        type="button"
        {...props}
      >
        {showResults && (
          <span
            aria-hidden="true"
            className={cn(
              progressVariants({ state: selected ? 'selected' : 'voted' }),
            )}
            style={{ width: `${animatedPercentage}%` }}
          />
        )}
        <span className="relative z-10 flex min-w-0 w-full items-start gap-2.5">
          {children}
        </span>
      </button>
    </ChoicePollOptionContext.Provider>
  );
}

function ChoicePollIndicator({
  children,
  className,
  ...props
}: ChoicePollIndicatorProps) {
  const { multiple, hasVoted } = useChoicePollContext();
  const { isSelected } = useChoicePollOptionContext();

  const state: 'idle' | 'selected' | 'voted' = hasVoted
    ? 'voted'
    : isSelected
      ? 'selected'
      : 'idle';

  return (
    <span
      aria-hidden="true"
      className={cn(indicatorVariants({ state, multiple }), className)}
      data-slot="choice-poll-indicator"
      data-state={state}
      {...props}
    >
      {isSelected && (
        <Check
          className="h-3 w-3 transition-transform duration-200 scale-100"
          strokeWidth={3}
        />
      )}
      {children}
    </span>
  );
}

function ChoicePollLabel({
  children,
  className,
  ...props
}: ChoicePollLabelProps) {
  return (
    <span
      className={cn('min-w-0 flex-1 font-medium text-foreground', className)}
      data-slot="choice-poll-label"
      {...props}
    >
      {children}
    </span>
  );
}

function ChoicePollProgress({ className, ...props }: ChoicePollProgressProps) {
  const { showResults } = useChoicePollContext();
  const { percentage, isSelected } = useChoicePollOptionContext();
  const animatedPercentage = useAnimatedPercentage(percentage, showResults);

  if (!showResults) return null;

  return (
    <span
      aria-hidden="true"
      className={cn(
        'bg-muted h-1.5 w-16 overflow-hidden rounded-full',
        className,
      )}
      data-slot="choice-poll-progress"
      {...props}
    >
      <span
        className={cn(
          'block h-full rounded-full transition-all duration-500 ease-out',
          isSelected ? 'bg-foreground' : 'bg-muted-foreground/30',
        )}
        style={{ width: `${animatedPercentage}%` }}
      />
    </span>
  );
}

function ChoicePollPercentage({
  children,
  className,
  ...props
}: ChoicePollPercentageProps) {
  const { showResults } = useChoicePollContext();
  const { percentage } = useChoicePollOptionContext();
  const animatedPercentage = useAnimatedPercentage(percentage, showResults);

  if (!showResults) return null;

  return (
    <span
      className={cn(
        'text-muted-foreground min-w-[3ch] text-right text-xs font-medium tabular-nums',
        className,
      )}
      data-slot="choice-poll-percentage"
      {...props}
    >
      {children ?? `${Math.round(animatedPercentage)}%`}
    </span>
  );
}

function ChoicePollFooter({
  children,
  className,
  totalVotes,
  ...props
}: ChoicePollFooterProps) {
  const {
    totalVotes: contextTotalVotes,
    hasVoted,
    showResults,
  } = useChoicePollContext();
  const votes = totalVotes ?? contextTotalVotes;

  if (!showResults && !children) return null;

  return (
    <div
      className={cn(
        'text-muted-foreground flex items-center justify-between text-xs',
        className,
      )}
      data-slot="choice-poll-footer"
      {...props}
    >
      {children ?? (
        <>
          <span>
            {votes.toLocaleString('pt-BR')} {votes === 1 ? 'voto' : 'votos'}
          </span>
          {hasVoted && (
            <span className="text-foreground flex items-center gap-1.5">
              <Check className="h-3.5 w-3.5" />
              <span>Selecionado</span>
            </span>
          )}
        </>
      )}
    </div>
  );
}

export function useChoicePoll() {
  return useChoicePollContext();
}

export const ChoicePoll = {
  Root: ChoicePollRoot,
  Header: ChoicePollHeader,
  Title: ChoicePollTitle,
  Description: ChoicePollDescription,
  Options: ChoicePollOptions,
  Option: ChoicePollOption,
  Indicator: ChoicePollIndicator,
  Label: ChoicePollLabel,
  Progress: ChoicePollProgress,
  Percentage: ChoicePollPercentage,
  Footer: ChoicePollFooter,
};

export {
  ChoicePollRoot,
  ChoicePollHeader,
  ChoicePollTitle,
  ChoicePollDescription,
  ChoicePollOptions,
  ChoicePollOption,
  ChoicePollIndicator,
  ChoicePollLabel,
  ChoicePollProgress,
  ChoicePollPercentage,
  ChoicePollFooter,
};

