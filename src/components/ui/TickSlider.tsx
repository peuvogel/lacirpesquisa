import { useCallback, useId, useMemo, useRef, useState } from 'react';
import { Lock, Unlock } from 'lucide-react';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import { cn } from '@/lib/utils';
import { AnalysisInfo } from '@/shared/info/AnalysisInfo';

export interface TickSliderProps {
  value: number;
  onChange: (value: number) => void;
  min: number;
  max: number;
  step?: number;
  majorEvery?: number;
  unit?: string;
  label?: string;
  ariaLabel?: string;
  id?: string;
  showValue?: boolean;
  fixedPitch?: boolean;
  formatValue?: (value: number) => string;
  formatTick?: (value: number) => string;
  helpKey?: string;
  help?: string;
  error?: string;
  lockable?: boolean;
  defaultLocked?: boolean;
  disabled?: boolean;
  className?: string;
}

function countDecimals(num: number): number {
  if (!Number.isFinite(num)) return 0;
  const str = num.toString().toLowerCase();
  if (str.includes('e-')) {
    const exp = Number(str.split('e-')[1]);
    return Number.isFinite(exp) ? exp : 2;
  }
  const dot = str.indexOf('.');
  return dot === -1 ? 0 : str.length - dot - 1;
}

export function snapTickValue(raw: number, min: number, max: number, step: number): number {
  const safeStep = step > 0 ? step : 1;
  const decimals = Math.max(countDecimals(safeStep), countDecimals(min));
  const clamped = Math.max(min, Math.min(max, Number.isFinite(raw) ? raw : min));
  const steps = Math.round((clamped - min) / safeStep);
  const snapped = Math.max(min, Math.min(max, min + steps * safeStep));
  return Number(snapped.toFixed(decimals));
}

function formatLocaleDecimal(value: number, decimals: number): string {
  return value.toFixed(decimals).replace('.', ',');
}

/**
 * Dark graduated precision slider inspired by SpaceUI `TickSlider`:
 * supports small decimal steps, major/minor ticks, pointer scrub, keyboard
 * arrows, native `role="slider"` semantics, and optional lock/help controls.
 */
export function TickSlider({
  value,
  onChange,
  min,
  max,
  step = 1,
  majorEvery,
  unit = '',
  label,
  ariaLabel,
  id,
  showValue = true,
  fixedPitch = true,
  formatValue,
  formatTick,
  helpKey,
  help,
  error,
  lockable = false,
  defaultLocked = false,
  disabled = false,
  className,
}: TickSliderProps) {
  const autoId = useId();
  const inputId = id ?? autoId;
  const errorId = `${inputId}-error`;
  const [isLocked, setIsLocked] = useState(lockable && defaultLocked);
  const [shaking, setShaking] = useState(false);
  const [dragging, setDragging] = useState(false);
  const shakeTimerRef = useRef<number | null>(null);
  const reduceMotion = useReducedMotion();

  const decimals = Math.max(countDecimals(step), countDecimals(min));
  const safeValue = snapTickValue(value, min, max, step);
  const span = max - min > 0 ? max - min : 1;
  const percent = Math.max(0, Math.min(100, ((safeValue - min) / span) * 100));
  const effectiveDisabled = disabled || isLocked;

  const triggerLockShake = useCallback(() => {
    if (!isLocked) return;
    setShaking(true);
    if (shakeTimerRef.current !== null) window.clearTimeout(shakeTimerRef.current);
    shakeTimerRef.current = window.setTimeout(() => setShaking(false), 400);
  }, [isLocked]);

  const ticks = useMemo(() => {
    const safeStep = step > 0 ? step : 1;
    const totalSteps = Math.max(1, Math.round(span / safeStep));
    const maxRendered = fixedPitch ? 64 : 44;
    const stride = totalSteps <= maxRendered ? 1 : Math.ceil(totalSteps / maxRendered);
    const majorInterval = majorEvery && majorEvery > 0
      ? majorEvery
      : span / 4;

    const list: Array<{ ratio: number; major: boolean; labelText?: string }> = [];
    for (let i = 0; i <= totalSteps; i += stride) {
      const tickVal = snapTickValue(min + i * safeStep, min, max, safeStep);
      const ratio = ((tickVal - min) / span) * 100;
      const offsetSteps = Math.round((tickVal - min) / majorInterval);
      const isMajor =
        i === 0
        || i === totalSteps
        || Math.abs(tickVal - (min + offsetSteps * majorInterval)) < safeStep * 0.25;
      list.push({
        ratio,
        major: isMajor,
        labelText: isMajor
          ? formatTick
            ? formatTick(tickVal)
            : formatLocaleDecimal(tickVal, decimals)
          : undefined,
      });
    }
    if (list[list.length - 1]?.ratio !== 100) {
      list.push({
        ratio: 100,
        major: true,
        labelText: formatTick ? formatTick(max) : formatLocaleDecimal(max, decimals),
      });
    }
    return list;
  }, [decimals, fixedPitch, formatTick, majorEvery, max, min, span, step]);

  const displayReadout = formatValue
    ? formatValue(safeValue)
    : `${formatLocaleDecimal(safeValue, decimals)}${unit ? (unit === '%' ? '%' : ` ${unit}`) : ''}`;

  return (
    <div className={cn('space-y-1.5', className)}>
      {(label || showValue || lockable) && (
        <div className="flex items-center justify-between gap-2">
          <div className="flex min-w-0 items-center gap-1">
            {label ? (
              <label
                htmlFor={inputId}
                className="truncate text-xs font-medium text-foreground"
              >
                {label}
              </label>
            ) : null}
            {label && (help || helpKey) ? (
              <AnalysisInfo title={label} helpKey={helpKey} detail={help} />
            ) : null}
          </div>
          <div className="flex shrink-0 items-center gap-1.5">
            {showValue && (
              <output
                htmlFor={inputId}
                className={cn(
                  'rounded-md border px-2 py-0.5 font-mono text-[11px] font-semibold tabular-nums transition-colors',
                  isLocked
                    ? 'border-border/70 bg-muted/30 text-muted-foreground'
                    : 'border-teal-500/35 bg-teal-500/10 text-teal-300',
                )}
              >
                {displayReadout}
              </output>
            )}
            {lockable && (
              <button
                type="button"
                onClick={() => {
                  setIsLocked((prev) => !prev);
                  setShaking(false);
                }}
                aria-pressed={isLocked}
                aria-label={isLocked ? `Desbloquear ${label ?? 'controle'}` : `Bloquear ${label ?? 'controle'}`}
                title={isLocked ? 'Clique para desbloquear ajuste' : 'Clique para travar ajuste'}
                className={cn(
                  'inline-flex size-6 shrink-0 items-center justify-center rounded-full transition-colors',
                  'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
                  shaking
                    ? 'animate-shake-lock text-destructive'
                    : isLocked
                      ? 'text-muted-foreground hover:text-foreground'
                      : 'text-foreground/85 hover:text-foreground',
                )}
              >
                <AnimatePresence mode="wait" initial={false}>
                  <motion.span
                    key={isLocked ? 'locked' : 'unlocked'}
                    initial={reduceMotion ? false : { opacity: 0, y: isLocked ? -3 : 3 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={reduceMotion ? { opacity: 0 } : { opacity: 0, y: isLocked ? 3 : -3 }}
                    transition={reduceMotion ? { duration: 0 } : { duration: 0.14 }}
                    className="inline-flex"
                  >
                    {isLocked ? <Lock className="size-3.5" aria-hidden /> : <Unlock className="size-3.5" aria-hidden />}
                  </motion.span>
                </AnimatePresence>
              </button>
            )}
          </div>
        </div>
      )}

      <div
        onClick={isLocked ? triggerLockShake : undefined}
        className={cn(
          'relative rounded-xl border bg-zinc-950/95 px-3 pt-2.5 pb-2 shadow-inner transition-colors',
          error
            ? 'border-destructive/75'
            : dragging
              ? 'border-teal-400/70'
              : 'border-white/10 hover:border-white/20',
          'focus-within:ring-2 focus-within:ring-ring',
          effectiveDisabled && 'opacity-70',
        )}
      >
        <div className="relative h-7 select-none">
          {/* Active progress fill baseline */}
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-x-0 top-1/2 h-px -translate-y-1/2 bg-white/10"
          />
          <div
            aria-hidden="true"
            className="pointer-events-none absolute top-1/2 left-0 h-[2px] -translate-y-1/2 rounded-full bg-teal-400/55"
            style={{ width: `${percent}%` }}
          />

          {/* Graduated major and minor tick marks */}
          <div aria-hidden="true" className="pointer-events-none relative h-full w-full">
            {ticks.map((tick, idx) => {
              const active = tick.ratio <= percent + 0.25;
              const nearThumb = Math.abs(tick.ratio - percent) < 3.5;
              return (
                <span
                  key={idx}
                  className={cn(
                    'absolute top-1/2 -translate-x-1/2 -translate-y-1/2 rounded-full transition-colors',
                    tick.major ? 'h-4 w-[1.5px]' : 'h-2 w-px',
                    nearThumb
                      ? 'bg-teal-300'
                      : active
                        ? tick.major
                          ? 'bg-teal-400/80'
                          : 'bg-teal-400/45'
                        : tick.major
                          ? 'bg-zinc-500'
                          : 'bg-zinc-700',
                  )}
                  style={{ left: `${tick.ratio}%` }}
                />
              );
            })}
          </div>

          {/* Active ruler indicator cursor */}
          <div
            aria-hidden="true"
            className={cn(
              'pointer-events-none absolute top-0 bottom-0 -translate-x-1/2',
              !dragging && !reduceMotion && 'transition-[left] duration-100 ease-out',
            )}
            style={{ left: `${percent}%` }}
          >
            <div className="mx-auto h-full w-[2px] rounded-full bg-teal-300 shadow-[0_0_8px_rgba(45,212,191,0.75)]" />
            <div className="mx-auto -mt-1.5 size-2 rounded-full border border-zinc-950 bg-teal-300 shadow-sm" />
          </div>

          <input
            id={inputId}
            type="range"
            aria-label={ariaLabel ?? label}
            aria-invalid={error ? 'true' : undefined}
            aria-describedby={error ? errorId : undefined}
            min={min}
            max={max}
            step={step}
            value={safeValue}
            disabled={effectiveDisabled}
            onPointerDown={() => {
              if (isLocked) {
                triggerLockShake();
                return;
              }
              setDragging(true);
            }}
            onPointerUp={() => setDragging(false)}
            onPointerCancel={() => setDragging(false)}
            onBlur={() => setDragging(false)}
            onChange={(event) => {
              if (isLocked) {
                triggerLockShake();
                return;
              }
              const next = snapTickValue(Number(event.currentTarget.value), min, max, step);
              onChange(next);
            }}
            className={cn(
              'absolute inset-0 z-10 m-0 h-full w-full opacity-0',
              effectiveDisabled ? 'cursor-not-allowed' : 'cursor-ew-resize',
            )}
          />
        </div>

        {/* Major tick numeric landmarks */}
        <div aria-hidden="true" className="pointer-events-none relative mt-1 h-3.5 select-none">
          {ticks
            .filter((tick) => tick.major && tick.labelText)
            .map((tick, idx, arr) => (
              <span
                key={idx}
                className={cn(
                  'absolute top-0 font-mono text-[9px] text-zinc-500 tabular-nums',
                  idx === 0
                    ? 'translate-x-0 text-left'
                    : idx === arr.length - 1
                      ? '-translate-x-full text-right'
                      : '-translate-x-1/2 text-center',
                )}
                style={{ left: `${tick.ratio}%` }}
              >
                {tick.labelText}
              </span>
            ))}
        </div>
      </div>

      {error ? (
        <p id={errorId} role="alert" className="lacir-field-enter text-xs text-destructive">
          {error}
        </p>
      ) : null}
    </div>
  );
}

