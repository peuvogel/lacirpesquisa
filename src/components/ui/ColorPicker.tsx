import * as React from 'react';
import { Check, ChevronDown } from 'lucide-react';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import { Button } from '@/components/ui/button';
import { Label } from '@/components/ui/label';
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from '@/components/ui/popover';
import { cn } from '@/lib/utils';

export type ColorPickerTriggerVariant = 'full' | 'swatch' | 'bar';

export interface ColorPickerProps {
  color: string;
  onChange: (hex: string) => void;
  ariaLabel?: string;
  triggerVariant?: ColorPickerTriggerVariant;
  presets?: readonly string[];
  className?: string;
}

export const DEFAULT_CHART_COLOR_PRESETS: readonly string[] = [
  '#008ffb',
  '#209978',
  '#00c99b',
  '#775dd0',
  '#bbf7d0',
  '#fde047',
  '#fb923c',
  '#ef4444',
  '#7f1d1d',
  '#0369a1',
  '#64748b',
  '#0f172a',
];

export function hslToHex(h: number, s: number, l: number): string {
  const clampedH = ((h % 360) + 360) % 360;
  const clampedS = Math.max(0, Math.min(100, s));
  const clampedL = Math.max(0, Math.min(100, l)) / 100;
  const a = (clampedS * Math.min(clampedL, 1 - clampedL)) / 100;
  const channel = (n: number) => {
    const k = (n + clampedH / 30) % 12;
    const val = clampedL - a * Math.max(Math.min(k - 3, 9 - k, 1), -1);
    return Math.round(255 * val)
      .toString(16)
      .padStart(2, '0');
  };
  return `#${channel(0)}${channel(8)}${channel(4)}`;
}

export function hexToHsl(hex: string): [number, number, number] {
  const expanded = /^#([a-f\d]{3})$/i.exec(hex);
  const fullHex = expanded
    ? `#${expanded[1]![0]}${expanded[1]![0]}${expanded[1]![1]}${expanded[1]![1]}${expanded[1]![2]}${expanded[1]![2]}`
    : hex;
  const match = /^#?([a-f\d]{2})([a-f\d]{2})([a-f\d]{2})$/i.exec(fullHex);
  if (!match) return [0, 0, 0];

  const r = parseInt(match[1]!, 16) / 255;
  const g = parseInt(match[2]!, 16) / 255;
  const b = parseInt(match[3]!, 16) / 255;

  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  let h = 0;
  let s = 0;
  const l = (max + min) / 2;

  if (max !== min) {
    const d = max - min;
    s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
    switch (max) {
      case r:
        h = (g - b) / d + (g < b ? 6 : 0);
        break;
      case g:
        h = (b - r) / d + 2;
        break;
      case b:
        h = (r - g) / d + 4;
        break;
    }
    h /= 6;
  }

  return [Math.round(h * 360), Math.round(s * 100), Math.round(l * 100)];
}

const HSL_PATTERN = /^hsl\(\s*(\d+(?:\.\d+)?)\s*,\s*(\d+(?:\.\d+)?)%\s*,\s*(\d+(?:\.\d+)?)%\s*\)$/i;
const HEX_FULL_PATTERN = /^#[0-9a-f]{6}$/i;
const HEX_SHORT_PATTERN = /^#[0-9a-f]{3}$/i;

export function normalizeToHex(input: string): string | null {
  const trimmed = input.trim();
  if (HEX_FULL_PATTERN.test(trimmed)) return trimmed.toLowerCase();
  if (HEX_SHORT_PATTERN.test(trimmed)) {
    const [r, g, b] = trimmed.slice(1).split('');
    return `#${r}${r}${g}${g}${b}${b}`.toLowerCase();
  }
  const hslMatch = HSL_PATTERN.exec(trimmed);
  if (hslMatch) {
    return hslToHex(Number(hslMatch[1]), Number(hslMatch[2]), Number(hslMatch[3]));
  }
  return null;
}

function contrastIconColor(hex: string): string {
  const [, , l] = hexToHsl(hex);
  return l > 62 ? '#0f172a' : '#ffffff';
}

/**
 * Adapted Cult UI `ColorPicker` for dark LACIR chart editors:
 * exposes a 2D saturation/lightness canvas, HSL sliders, hex/HSL input, and
 * scientific chart presets while always emitting clean `#rrggbb` hex values.
 */
export function ColorPicker({
  color,
  onChange,
  ariaLabel = 'Selecionar cor',
  triggerVariant = 'full',
  presets = DEFAULT_CHART_COLOR_PRESETS,
  className,
}: ColorPickerProps) {
  const safeHex = normalizeToHex(color) ?? '#008ffb';
  const [hsl, setHsl] = React.useState<[number, number, number]>(() => hexToHsl(safeHex));
  const [colorInput, setColorInput] = React.useState<string>(safeHex.toUpperCase());
  const [isOpen, setIsOpen] = React.useState(false);
  const [isDraggingCanvas, setIsDraggingCanvas] = React.useState(false);
  const inputId = React.useId();
  const reduceMotion = useReducedMotion();
  const lastCommittedRef = React.useRef<string>(safeHex);

  React.useEffect(() => {
    const normalized = normalizeToHex(color);
    if (!normalized) return;
    if (normalized === lastCommittedRef.current) return;
    lastCommittedRef.current = normalized;
    setHsl(hexToHsl(normalized));
    setColorInput(normalized.toUpperCase());
  }, [color]);

  const emitHex = React.useCallback(
    (hex: string) => {
      const normalized = hex.toLowerCase();
      lastCommittedRef.current = normalized;
      onChange(normalized);
    },
    [onChange],
  );

  const commitHsl = React.useCallback(
    (nextHsl: [number, number, number]) => {
      const clamped: [number, number, number] = [
        Math.round(Math.max(0, Math.min(360, nextHsl[0]))),
        Math.round(Math.max(0, Math.min(100, nextHsl[1]))),
        Math.round(Math.max(0, Math.min(100, nextHsl[2]))),
      ];
      const hex = hslToHex(clamped[0], clamped[1], clamped[2]);
      setHsl(clamped);
      setColorInput(hex.toUpperCase());
      emitHex(hex);
    },
    [emitHex],
  );

  const commitTextColor = React.useCallback(
    (raw: string, formatInput: boolean) => {
      const hex = normalizeToHex(raw);
      if (!hex) return;
      setHsl(hexToHsl(hex));
      if (formatInput) {
        setColorInput(hex.toUpperCase());
      }
      emitHex(hex);
    },
    [emitHex],
  );

  const updateFromCanvasPoint = (clientX: number, clientY: number, rect: DOMRect) => {
    const width = rect.width || 1;
    const height = rect.height || 1;
    const xRatio = Math.max(0, Math.min(1, (clientX - rect.left) / width));
    const yRatio = Math.max(0, Math.min(1, (clientY - rect.top) / height));
    const s = Math.round(xRatio * 100);
    const l = Math.round(100 - yRatio * 100);
    commitHsl([hsl[0], s, l]);
  };

  return (
    <Popover open={isOpen} onOpenChange={setIsOpen}>
      <PopoverTrigger asChild>
        {triggerVariant === 'swatch' ? (
          <button
            type="button"
            aria-label={ariaLabel}
            data-color={safeHex}
            title={ariaLabel}
            className={cn(
              'inline-flex size-8 shrink-0 cursor-pointer items-center justify-center rounded-full border border-input shadow-sm transition-transform hover:scale-105 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
              className,
            )}
            style={{ backgroundColor: safeHex }}
          />
        ) : triggerVariant === 'bar' ? (
          <button
            type="button"
            aria-label={ariaLabel}
            data-color={safeHex}
            title={`${ariaLabel} (${safeHex.toUpperCase()})`}
            className={cn(
              'flex h-6 w-full cursor-pointer items-center justify-center rounded border border-border shadow-inner transition-transform hover:brightness-105 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
              className,
            )}
            style={{ backgroundColor: safeHex }}
          >
            <span
              className="font-mono text-[9px] font-semibold tracking-tight opacity-85"
              style={{ color: contrastIconColor(safeHex) }}
            >
              {safeHex.toUpperCase()}
            </span>
          </button>
        ) : (
          <Button
            type="button"
            variant="outline"
            aria-label={ariaLabel}
            data-color={safeHex}
            className={cn('w-full max-w-[200px] justify-start text-left font-normal', className)}
          >
            <span
              className="mr-2 inline-block size-4 shrink-0 rounded-full border border-white/20 shadow-sm"
              style={{ backgroundColor: safeHex }}
            />
            <span className="flex-1 truncate font-mono text-xs">{safeHex.toUpperCase()}</span>
            <ChevronDown className="size-4 opacity-50" aria-hidden />
          </Button>
        )}
      </PopoverTrigger>
      <PopoverContent
        align="start"
        className="z-[60] w-[252px] border border-border bg-popover p-3 text-popover-foreground shadow-xl"
      >
        <motion.div
          initial={reduceMotion ? false : { opacity: 0, scale: 0.96 }}
          animate={{ opacity: 1, scale: 1 }}
          transition={reduceMotion ? { duration: 0 } : { duration: 0.16 }}
          className="space-y-3"
        >
          {/* 2D Saturation & Lightness canvas */}
          <div
            role="presentation"
            className="relative h-36 w-full cursor-crosshair overflow-hidden rounded-lg border border-border/80 select-none"
            style={{
              background: `
                linear-gradient(to top, rgba(0, 0, 0, 1), transparent),
                linear-gradient(to right, rgba(255, 255, 255, 1), rgba(255, 0, 0, 0)),
                hsl(${hsl[0]}, 100%, 50%)
              `,
            }}
            onPointerDown={(e) => {
              setIsDraggingCanvas(true);
              e.currentTarget.setPointerCapture?.(e.pointerId);
              updateFromCanvasPoint(e.clientX, e.clientY, e.currentTarget.getBoundingClientRect());
            }}
            onPointerMove={(e) => {
              if (!isDraggingCanvas) return;
              updateFromCanvasPoint(e.clientX, e.clientY, e.currentTarget.getBoundingClientRect());
            }}
            onPointerUp={() => setIsDraggingCanvas(false)}
            onPointerCancel={() => setIsDraggingCanvas(false)}
            onClick={(e) =>
              updateFromCanvasPoint(e.clientX, e.clientY, e.currentTarget.getBoundingClientRect())
            }
          >
            <div
              className="pointer-events-none absolute size-4 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-white shadow-md"
              style={{
                left: `${hsl[1]}%`,
                top: `${100 - hsl[2]}%`,
                backgroundColor: hslToHex(hsl[0], hsl[1], hsl[2]),
              }}
            />
          </div>

          {/* Hue, Saturation, Lightness sliders */}
          <div className="space-y-2">
            <div className="space-y-1">
              <div className="flex justify-between text-[10px] text-muted-foreground">
                <span>Matiz</span>
                <span className="font-mono tabular-nums">{hsl[0]}°</span>
              </div>
              <input
                type="range"
                aria-label="Matiz (Hue)"
                min={0}
                max={360}
                value={hsl[0]}
                onChange={(e) => commitHsl([Number(e.currentTarget.value), hsl[1], hsl[2]])}
                className="h-2.5 w-full cursor-pointer appearance-none rounded-full"
                style={{
                  background:
                    'linear-gradient(to right, hsl(0,100%,50%), hsl(60,100%,50%), hsl(120,100%,50%), hsl(180,100%,50%), hsl(240,100%,50%), hsl(300,100%,50%), hsl(360,100%,50%))',
                }}
              />
            </div>

            <div className="grid grid-cols-2 gap-2">
              <label className="space-y-1 text-[10px] text-muted-foreground">
                <div className="flex justify-between">
                  <span>Saturação</span>
                  <span className="font-mono tabular-nums">{hsl[1]}%</span>
                </div>
                <input
                  type="range"
                  aria-label="Saturação"
                  min={0}
                  max={100}
                  value={hsl[1]}
                  onChange={(e) => commitHsl([hsl[0], Number(e.currentTarget.value), hsl[2]])}
                  className="h-2 w-full cursor-pointer accent-primary"
                />
              </label>

              <label className="space-y-1 text-[10px] text-muted-foreground">
                <div className="flex justify-between">
                  <span>Luminosidade</span>
                  <span className="font-mono tabular-nums">{hsl[2]}%</span>
                </div>
                <input
                  type="range"
                  aria-label="Luminosidade"
                  min={0}
                  max={100}
                  value={hsl[2]}
                  onChange={(e) => commitHsl([hsl[0], hsl[1], Number(e.currentTarget.value)])}
                  className="h-2 w-full cursor-pointer accent-primary"
                />
              </label>
            </div>
          </div>

          {/* Hex or HSL text input */}
          <div className="flex items-center gap-2">
            <Label htmlFor={inputId} className="sr-only">
              Código da cor
            </Label>
            <input
              id={inputId}
              type="text"
              aria-label="Código da cor"
              value={colorInput}
              onChange={(e) => {
                const raw = e.currentTarget.value;
                setColorInput(raw);
                commitTextColor(raw, false);
              }}
              onBlur={() => {
                const hex = normalizeToHex(colorInput);
                if (hex) {
                  commitTextColor(hex, true);
                } else {
                  setColorInput(safeHex.toUpperCase());
                }
              }}
              placeholder="#RRGGBB ou hsl(h, s%, l%)"
              className="h-8 min-w-0 flex-1 rounded-md border border-border bg-background px-2 font-mono text-xs text-foreground outline-none focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring/40"
            />
            <span
              aria-hidden="true"
              className="inline-block size-8 shrink-0 rounded-md border border-border shadow-sm"
              style={{ backgroundColor: safeHex }}
            />
          </div>

          {/* Preset swatches */}
          <div className="grid grid-cols-6 gap-1.5" role="group" aria-label="Paleta rápida de cores">
            <AnimatePresence>
              {presets.map((preset) => {
                const isActive = safeHex.toLowerCase() === preset.toLowerCase();
                return (
                  <motion.button
                    key={preset}
                    type="button"
                    aria-label={`Cor predefinida ${preset.toUpperCase()}`}
                    aria-pressed={isActive}
                    className={cn(
                      'relative size-7 cursor-pointer rounded-full border transition-transform',
                      isActive ? 'border-foreground ring-2 ring-ring' : 'border-white/15',
                    )}
                    style={{ backgroundColor: preset }}
                    onClick={() => commitTextColor(preset, true)}
                    whileHover={reduceMotion ? undefined : { scale: 1.15, zIndex: 1 }}
                    whileTap={reduceMotion ? undefined : { scale: 0.92 }}
                  >
                    {isActive && (
                      <Check
                        className="absolute inset-0 m-auto size-3.5"
                        style={{ color: contrastIconColor(preset) }}
                        strokeWidth={2.5}
                      />
                    )}
                  </motion.button>
                );
              })}
            </AnimatePresence>
          </div>
        </motion.div>
      </PopoverContent>
    </Popover>
  );
}

export default ColorPicker;
