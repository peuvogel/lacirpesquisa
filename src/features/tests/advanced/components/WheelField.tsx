import { useCallback, useRef, useState, type ReactNode } from 'react';
import { Lock, Unlock } from 'lucide-react';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import WheelPicker, { type WheelOption } from '@/components/ui/wheelPicker/WheelPicker';
import { cn } from '@/lib/utils';
import { AnalysisInfo } from '@/shared/info/AnalysisInfo';

export interface WheelFieldProps {
  label: string;
  options: WheelOption[];
  value: string;
  onChange: (value: string) => void;
  readout?: string;
  helpKey?: string;
  help?: string;
  error?: string;
  disabled?: boolean;
  width?: number;
  lockable?: boolean;
  defaultLocked?: boolean;
  className?: string;
  aside?: ReactNode;
}

/**
 * 3D drum wheel ("roleta") parameter selector mirroring `AlphaSelector`:
 * ideal for curated discrete dials (harmonics, bootstrap replicates, lag windows,
 * smoothing span, permutations, and rate multipliers).
 */
export function WheelField({
  label,
  options,
  value,
  onChange,
  readout,
  helpKey,
  help,
  error,
  disabled = false,
  width = 132,
  lockable = false,
  defaultLocked = false,
  className,
  aside,
}: WheelFieldProps) {
  const [isLocked, setIsLocked] = useState(lockable && defaultLocked);
  const [shaking, setShaking] = useState(false);
  const shakeTimerRef = useRef<number | null>(null);
  const reduceMotion = useReducedMotion();

  const triggerLockShake = useCallback(() => {
    if (!isLocked) return;
    setShaking(true);
    if (shakeTimerRef.current !== null) window.clearTimeout(shakeTimerRef.current);
    shakeTimerRef.current = window.setTimeout(() => setShaking(false), 400);
  }, [isLocked]);

  const effectiveDisabled = disabled || isLocked;

  return (
    <div className={cn('space-y-2', className)}>
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-1">
          <span className="text-sm font-medium text-foreground">{label}</span>
          <AnalysisInfo title={label} helpKey={helpKey} detail={help} />
        </div>
        {lockable ? (
          <button
            type="button"
            onClick={() => {
              setIsLocked((prev) => !prev);
              setShaking(false);
            }}
            aria-pressed={isLocked}
            aria-label={isLocked ? `Desbloquear ${label}` : `Bloquear ${label}`}
            title={isLocked ? `Clique para desbloquear ${label.toLowerCase()}` : `Clique para bloquear ${label.toLowerCase()}`}
            className={cn(
              'inline-flex size-7 shrink-0 items-center justify-center rounded-full transition-colors duration-300',
              'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
              shaking
                ? 'animate-shake-lock text-destructive'
                : isLocked
                ? 'text-muted-foreground hover:text-white'
                : 'text-white hover:text-white/70',
            )}
          >
            <AnimatePresence mode="wait" initial={false}>
              <motion.span
                key={isLocked ? 'locked' : 'unlocked'}
                initial={reduceMotion ? false : { opacity: 0, y: isLocked ? -4 : 4 }}
                animate={{ opacity: 1, y: 0 }}
                exit={reduceMotion ? { opacity: 0 } : { opacity: 0, y: isLocked ? 4 : -4 }}
                transition={reduceMotion ? { duration: 0 } : { duration: 0.16, ease: 'easeOut' }}
                className="inline-flex"
              >
                {isLocked ? <Lock className="size-3.5" aria-hidden /> : <Unlock className="size-3.5" aria-hidden />}
              </motion.span>
            </AnimatePresence>
          </button>
        ) : null}
      </div>

      <div className={cn(aside ? 'flex flex-col items-stretch gap-3 sm:flex-row sm:items-center' : undefined)}>
        <div
          onClick={isLocked ? triggerLockShake : undefined}
          className={cn(
            'flex flex-col items-center gap-1 py-1',
            aside && 'shrink-0 sm:items-start',
            isLocked && 'cursor-not-allowed',
          )}
        >
          <WheelPicker
            ariaLabel={label}
            options={options}
            value={value}
            onChange={(next) => {
              if (isLocked) {
                triggerLockShake();
                return;
              }
              onChange(next);
            }}
            disabled={effectiveDisabled}
            width={width}
            className="lacir-wheel-compact"
          />
          {readout ? (
            <p
              className={cn(
                'text-center font-mono text-xs transition-colors duration-300',
                aside && 'w-full',
                isLocked ? 'text-muted-foreground' : 'text-foreground',
              )}
            >
              {readout}
            </p>
          ) : null}
        </div>
        {aside ? <div className="min-w-0 flex-1">{aside}</div> : null}
      </div>

      {error ? (
        <p role="alert" className="lacir-field-enter text-xs text-destructive">
          {error}
        </p>
      ) : null}
    </div>
  );
}

