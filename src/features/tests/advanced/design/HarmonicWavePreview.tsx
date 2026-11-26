import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Pause, Play } from 'lucide-react';
import type { TimeUnit } from '@/features/advanced-analysis/timeSeries';
import { cn } from '@/lib/utils';

const MAX_HARMONICS = 8;
const SAMPLES = 140;
const SVG_WIDTH = 640;
const SVG_HEIGHT = 168;
const PAD_X = 16;
const WAVE_WIDTH = SVG_WIDTH - PAD_X * 2;
const MID_Y = 84;
const AMP_Y = 52;
const CYCLES_SHOWN = 2;

const HARMONIC_PHASE_OFFSETS = [0, 0.55, 0.2, -0.45, 0.7, -0.25, 0.4, -0.6] as const;
const HARMONIC_COLORS = [
  '#2dd4bf',
  '#38bdf8',
  '#60a5fa',
  '#818cf8',
  '#a78bfa',
  '#c084fc',
  '#f472b6',
  '#fb7185',
] as const;

const UNIT_PLURAL: Record<TimeUnit, string> = {
  year: 'anos',
  month: 'meses',
  day: 'dias',
};

const UNIT_SINGULAR: Record<TimeUnit, string> = {
  year: 'ano',
  month: 'mês',
  day: 'dia',
};

function harmonicBaseGain(k: number): number {
  return 1 / Math.pow(k, 0.65);
}

function normalizeHarmonics(harmonics: number): number {
  if (!Number.isFinite(harmonics)) return 1;
  return Math.max(1, Math.min(MAX_HARMONICS, Math.round(harmonics)));
}

export interface WaveSnapshot {
  compositePath: string;
  areaPath: string;
  componentPaths: string[];
  markers: Array<{ x: number; y: number }>;
}

/**
 * Computes SVG paths for the active Fourier sum and each individual harmonic component
 * at a given traveling wave phase and continuous harmonic weight vector.
 */
export function buildHarmonicWaveSnapshot(
  weights: readonly number[],
  phaseCycles: number,
): WaveSnapshot {
  const compositeValues = new Array<number>(SAMPLES + 1).fill(0);
  const componentMatrix: number[][] = Array.from({ length: MAX_HARMONICS }, () =>
    new Array<number>(SAMPLES + 1).fill(0),
  );

  for (let s = 0; s <= SAMPLES; s += 1) {
    const u = (s / SAMPLES) * CYCLES_SHOWN;
    let sum = 0;
    for (let kIndex = 0; kIndex < MAX_HARMONICS; kIndex += 1) {
      const weight = weights[kIndex] ?? 0;
      if (weight <= 0.002) continue;
      const k = kIndex + 1;
      const angle = 2 * Math.PI * k * (u - phaseCycles) + (HARMONIC_PHASE_OFFSETS[kIndex] ?? 0);
      const val = weight * harmonicBaseGain(k) * Math.sin(angle);
      componentMatrix[kIndex]![s] = val;
      sum += val;
    }
    compositeValues[s] = sum;
  }

  let peak = 0;
  for (let s = 0; s <= SAMPLES; s += 1) {
    const absComposite = Math.abs(compositeValues[s]!);
    if (absComposite > peak) peak = absComposite;
    for (let kIndex = 0; kIndex < MAX_HARMONICS; kIndex += 1) {
      const absComp = Math.abs(componentMatrix[kIndex]![s]!);
      if (absComp > peak) peak = absComp;
    }
  }
  const scale = peak > 0.001 ? AMP_Y / Math.max(peak, 1) : AMP_Y;

  let compositePath = '';
  let areaPath = '';
  const markers: Array<{ x: number; y: number }> = [];

  for (let s = 0; s <= SAMPLES; s += 1) {
    const x = PAD_X + (s / SAMPLES) * WAVE_WIDTH;
    const y = MID_Y - compositeValues[s]! * scale;
    const cmd = s === 0 ? 'M' : 'L';
    compositePath += `${cmd}${x.toFixed(1)},${y.toFixed(1)}`;
    if (s === 0) {
      areaPath = `M${x.toFixed(1)},${MID_Y} L${x.toFixed(1)},${y.toFixed(1)}`;
    } else {
      areaPath += ` L${x.toFixed(1)},${y.toFixed(1)}`;
    }
    if (s > 0 && s < SAMPLES && s % 14 === 0) {
      markers.push({ x: Number(x.toFixed(1)), y: Number(y.toFixed(1)) });
    }
  }
  areaPath += ` L${(PAD_X + WAVE_WIDTH).toFixed(1)},${MID_Y} Z`;

  const componentPaths = componentMatrix.map((row, kIndex) => {
    if ((weights[kIndex] ?? 0) <= 0.002) return '';
    let path = '';
    for (let s = 0; s <= SAMPLES; s += 1) {
      const x = PAD_X + (s / SAMPLES) * WAVE_WIDTH;
      const y = MID_Y - row[s]! * scale;
      path += `${s === 0 ? 'M' : 'L'}${x.toFixed(1)},${y.toFixed(1)}`;
    }
    return path;
  });

  return { compositePath, areaPath, componentPaths, markers };
}

export interface HarmonicWavePreviewProps {
  harmonics: number;
  period: number;
  unit: TimeUnit;
  compact?: boolean;
  className?: string;
}

/**
 * Real-time animated Fourier wave oscilloscope synchronized with the seasonal
 * harmonics selector, morphing smoothly as harmonic count changes.
 */
export function HarmonicWavePreview({
  harmonics,
  period,
  unit,
  compact = false,
  className,
}: HarmonicWavePreviewProps) {
  const safeHarmonics = normalizeHarmonics(harmonics);
  const gradientId = useId().replace(/[^a-zA-Z0-9_-]/g, '');
  const targetWeights = useMemo(
    () => Array.from({ length: MAX_HARMONICS }, (_, i) => (i < safeHarmonics ? 1 : 0)),
    [safeHarmonics],
  );
  // Only supply mount-time geometry in JSX so React diffs never overwrite live rAF path mutations.
  // eslint-disable-next-line react-hooks/exhaustive-deps -- intentionally frozen after mount; DOM refs own live updates
  const mountSnapshot = useMemo(() => buildHarmonicWaveSnapshot(targetWeights, 0), []);

  const [paused, setPaused] = useState(false);
  const [reducedMotion, setReducedMotion] = useState(() =>
    typeof window !== 'undefined' && Boolean(window.matchMedia?.('(prefers-reduced-motion: reduce)').matches),
  );

  const compositeHaloRef = useRef<SVGPathElement>(null);
  const compositePathRef = useRef<SVGPathElement>(null);
  const areaPathRef = useRef<SVGPathElement>(null);
  const componentRefs = useRef<Array<SVGPathElement | null>>([]);
  const markerRefs = useRef<Array<SVGCircleElement | null>>([]);

  const weightsRef = useRef<number[]>([...targetWeights]);
  const harmonicsRef = useRef(safeHarmonics);
  const phaseRef = useRef(0);
  harmonicsRef.current = safeHarmonics;

  const applySnapshotToDom = (snap: WaveSnapshot, weights: readonly number[]) => {
    compositeHaloRef.current?.setAttribute('d', snap.compositePath);
    compositePathRef.current?.setAttribute('d', snap.compositePath);
    areaPathRef.current?.setAttribute('d', snap.areaPath);

    snap.componentPaths.forEach((d, idx) => {
      const el = componentRefs.current[idx];
      if (!el) return;
      const w = weights[idx] ?? 0;
      if (w <= 0.002 || !d) {
        el.setAttribute('opacity', '0');
        el.removeAttribute('d');
      } else {
        el.setAttribute('d', d);
        el.setAttribute('opacity', (0.36 * w).toFixed(3));
      }
    });

    snap.markers.forEach((pt, idx) => {
      const dot = markerRefs.current[idx];
      if (!dot) return;
      dot.setAttribute('cx', String(pt.x));
      dot.setAttribute('cy', String(pt.y));
    });
  };

  useEffect(() => {
    const mq = window.matchMedia?.('(prefers-reduced-motion: reduce)');
    if (!mq) return;
    const sync = () => setReducedMotion(mq.matches);
    sync();
    mq.addEventListener?.('change', sync);
    return () => mq.removeEventListener?.('change', sync);
  }, []);

  useLayoutEffect(() => {
    if (!reducedMotion && !paused) return;
    weightsRef.current = targetWeights.slice();
    applySnapshotToDom(buildHarmonicWaveSnapshot(weightsRef.current, phaseRef.current), weightsRef.current);
  }, [paused, reducedMotion, targetWeights]);

  useEffect(() => {
    if (reducedMotion || paused) return;

    let rafId = 0;
    let lastTime: number | null = null;

    const tick = (now: number) => {
      const dt = lastTime === null ? 0.016 : Math.min(0.05, Math.max(0.001, (now - lastTime) / 1000));
      lastTime = now;

      // Gentle steady wave drift (~0.24 cycles/sec) keeps oscillation legible at every harmonic count.
      phaseRef.current = (phaseRef.current + dt * 0.24) % 1;
      const activeCount = harmonicsRef.current;
      const blend = 1 - Math.exp(-dt * 12);
      const weights = weightsRef.current;

      for (let i = 0; i < MAX_HARMONICS; i += 1) {
        const goal = i < activeCount ? 1 : 0;
        weights[i] = weights[i]! + (goal - weights[i]!) * blend;
        if (Math.abs(goal - weights[i]!) < 0.002) weights[i] = goal;
      }

      applySnapshotToDom(buildHarmonicWaveSnapshot(weights, phaseRef.current), weights);
      rafId = window.requestAnimationFrame(tick);
    };

    rafId = window.requestAnimationFrame(tick);
    return () => {
      if (rafId) window.cancelAnimationFrame(rafId);
    };
  }, [paused, reducedMotion]);

  const validPeriod = Number.isFinite(period) && period > 0;
  const nyquistViolation = validPeriod && period <= 2 * safeHarmonics;
  const periodLabel = validPeriod
    ? `${period} ${period === 1 ? UNIT_SINGULAR[unit] : UNIT_PLURAL[unit]}`
    : 'ciclo indefinido';

  return (
    <div
      data-harmonics={safeHarmonics}
      data-nyquist-invalid={nyquistViolation ? 'true' : 'false'}
      data-compact={compact ? 'true' : 'false'}
      className={cn(
        'space-y-1.5',
        compact ? 'w-full max-w-xl' : 'w-full',
        className,
      )}
    >
      <div
        className={cn(
          'relative overflow-hidden rounded-lg border bg-slate-950/75 px-1 py-1 transition-colors duration-200',
          nyquistViolation ? 'border-amber-500/60' : 'border-border/70',
        )}
      >
        {!reducedMotion && (
          <button
            type="button"
            onClick={() => setPaused((prev) => !prev)}
            aria-pressed={paused}
            aria-label={paused ? 'Retomar animação da onda' : 'Pausar animação da onda'}
            className="absolute right-2 top-2 z-10 inline-flex size-6 items-center justify-center rounded-md border border-border/60 bg-background/70 text-muted-foreground backdrop-blur-xs transition-colors hover:bg-background hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            title={paused ? 'Retomar animação' : 'Pausar animação'}
          >
            {paused ? <Play className="size-3" aria-hidden /> : <Pause className="size-3" aria-hidden />}
          </button>
        )}
        <svg
          role="img"
          aria-label={`Simulação em tempo real da onda senoidal com ${safeHarmonics} ${safeHarmonics === 1 ? 'harmônico' : 'harmônicos'} e período de ${periodLabel}`}
          viewBox={`0 0 ${SVG_WIDTH} ${SVG_HEIGHT}`}
          className={cn('block w-full', compact ? 'h-28 sm:h-32' : 'h-44 sm:h-48')}
          preserveAspectRatio="none"
        >
          <defs>
            <linearGradient id={gradientId} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor={nyquistViolation ? '#f59e0b' : '#2dd4bf'} stopOpacity="0.24" />
              <stop offset="100%" stopColor={nyquistViolation ? '#f59e0b' : '#2dd4bf'} stopOpacity="0.02" />
            </linearGradient>
          </defs>

          {/* Horizontal baseline and amplitude bounds */}
          <line x1={PAD_X} y1={MID_Y} x2={PAD_X + WAVE_WIDTH} y2={MID_Y} stroke="rgba(148,163,184,0.22)" strokeDasharray="4 4" strokeWidth="1" />
          <line x1={PAD_X} y1={MID_Y - AMP_Y} x2={PAD_X + WAVE_WIDTH} y2={MID_Y - AMP_Y} stroke="rgba(148,163,184,0.08)" strokeWidth="1" />
          <line x1={PAD_X} y1={MID_Y + AMP_Y} x2={PAD_X + WAVE_WIDTH} y2={MID_Y + AMP_Y} stroke="rgba(148,163,184,0.08)" strokeWidth="1" />

          {/* Seasonal cycle vertical guides (0, 1×P, 2×P) */}
          <line x1={PAD_X} y1={14} x2={PAD_X} y2={SVG_HEIGHT - 14} stroke="rgba(148,163,184,0.16)" strokeWidth="1" />
          <line x1={PAD_X + WAVE_WIDTH / 2} y1={14} x2={PAD_X + WAVE_WIDTH / 2} y2={SVG_HEIGHT - 14} stroke="rgba(45,212,191,0.28)" strokeDasharray="3 4" strokeWidth="1" />
          <line x1={PAD_X + WAVE_WIDTH} y1={14} x2={PAD_X + WAVE_WIDTH} y2={SVG_HEIGHT - 14} stroke="rgba(148,163,184,0.16)" strokeWidth="1" />

          <text x={PAD_X + 6} y={22} fill="rgba(148,163,184,0.72)" fontSize="10" fontFamily="var(--font-mono)">0</text>
          <text x={PAD_X + WAVE_WIDTH / 2 + 6} y={22} fill="rgba(94,234,212,0.85)" fontSize="10" fontFamily="var(--font-mono)">
            1º ciclo ({validPeriod ? period : 'P'})
          </text>
          <text x={PAD_X + WAVE_WIDTH - 48} y={22} fill="rgba(148,163,184,0.72)" fontSize="10" fontFamily="var(--font-mono)">
            2º ciclo
          </text>

          {/* Composite area gradient */}
          <path ref={areaPathRef} d={mountSnapshot.areaPath} fill={`url(#${gradientId})`} />

          {/* Individual Fourier harmonic waves (k = 1..8) */}
          {Array.from({ length: MAX_HARMONICS }, (_, idx) => {
            const d = mountSnapshot.componentPaths[idx] ?? '';
            const active = idx < safeHarmonics;
            return (
              <path
                key={idx + 1}
                ref={(el) => {
                  componentRefs.current[idx] = el;
                }}
                data-harmonic-layer={idx + 1}
                d={d || undefined}
                fill="none"
                stroke={HARMONIC_COLORS[idx]}
                strokeWidth="1.25"
                opacity={active ? '0.36' : '0'}
              />
            );
          })}

          {/* Composite wave halo + crisp main signal */}
          <path
            ref={compositeHaloRef}
            d={mountSnapshot.compositePath}
            fill="none"
            stroke={nyquistViolation ? 'rgba(245,158,11,0.22)' : 'rgba(45,212,191,0.22)'}
            strokeWidth="6"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          <path
            ref={compositePathRef}
            data-testid="harmonic-composite-wave"
            d={mountSnapshot.compositePath}
            fill="none"
            stroke={nyquistViolation ? '#fbbf24' : '#5eead4'}
            strokeWidth="2.4"
            strokeLinecap="round"
            strokeLinejoin="round"
          />

          {/* Discrete observation points sampled along the curve */}
          {mountSnapshot.markers.map((pt, idx) => (
            <circle
              key={idx}
              ref={(el) => {
                markerRefs.current[idx] = el;
              }}
              cx={pt.x}
              cy={pt.y}
              r="2.4"
              fill="#f8fafc"
              stroke={nyquistViolation ? '#f59e0b' : '#14b8a6'}
              strokeWidth="1.4"
              opacity="0.88"
            />
          ))}
        </svg>
      </div>

      {nyquistViolation && (
        <p className="text-[11px] font-medium text-amber-400">
          Ciclo curto: precisa ser maior que {safeHarmonics * 2} para {safeHarmonics} harmônicos.
        </p>
      )}
    </div>
  );
}
