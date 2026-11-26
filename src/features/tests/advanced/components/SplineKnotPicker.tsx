import {
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
  type MouseEvent,
  type PointerEvent,
} from 'react';
import { RotateCcw } from 'lucide-react';
import { restrictedCubic } from '@/features/advanced-analysis/spline';
import { cn } from '@/lib/utils';

export interface SplineKnotPickerProps {
  columnName: string;
  values: readonly number[];
  pairs?: ReadonlyArray<{ x: number; y: number }>;
  isBinaryOutcome?: boolean;
  min?: number;
  max?: number;
  knots: readonly number[];
  reference: number;
  onChange: (next: { knots: number[]; reference: number }) => void;
}

const HARRELL_QUANTILES: Readonly<Record<number, readonly number[]>> = {
  3: [0.1, 0.5, 0.9],
  4: [0.05, 0.35, 0.65, 0.95],
  5: [0.05, 0.275, 0.5, 0.725, 0.95],
  6: [0.05, 0.23, 0.41, 0.59, 0.77, 0.95],
  7: [0.025, 0.1833, 0.3417, 0.5, 0.6583, 0.8167, 0.975],
};

const KNOT_COUNTS = [3, 4, 5, 6, 7] as const;

function roundForSpan(value: number, span: number): number {
  if (!Number.isFinite(value)) return 0;
  if (span >= 100) return Math.round(value);
  if (span >= 10) return Math.round(value * 10) / 10;
  if (span >= 1) return Math.round(value * 100) / 100;
  return Math.round(value * 1000) / 1000;
}

function formatAxisNumber(value: number, span: number): string {
  if (!Number.isFinite(value)) return '';
  const digits = span >= 100 ? 0 : span >= 10 ? 1 : 2;
  return value.toLocaleString('pt-BR', { maximumFractionDigits: digits });
}

function quantile(sorted: readonly number[], q: number): number {
  if (sorted.length === 0) return 0;
  if (sorted.length === 1) return sorted[0]!;
  const pos = q * (sorted.length - 1);
  const lo = Math.floor(pos);
  const hi = Math.ceil(pos);
  if (lo === hi) return sorted[lo]!;
  return sorted[lo]! + (sorted[hi]! - sorted[lo]!) * (pos - lo);
}

/**
 * Computes strictly increasing Harrell quantile knots within `[min, max]` and
 * a median reference value so the spline preview is immediately valid.
 */
export function suggestHarrellKnots(
  values: readonly number[],
  count: number,
  fallbackMin?: number,
  fallbackMax?: number,
): { knots: number[]; reference: number } {
  const clampedCount = Math.max(3, Math.min(7, Math.round(count)));
  const sorted = values.filter(Number.isFinite).sort((a, b) => a - b);
  const minVal = sorted.length > 0 ? sorted[0]! : (fallbackMin ?? 0);
  const maxVal = sorted.length > 0 ? sorted[sorted.length - 1]! : (fallbackMax ?? 100);
  const span = maxVal - minVal;

  if (!Number.isFinite(span) || span <= 0) {
    return { knots: [], reference: Number.isFinite(minVal) ? minVal : NaN };
  }

  const probs = HARRELL_QUANTILES[clampedCount] ?? HARRELL_QUANTILES[3]!;
  const rawKnots = probs.map((p) =>
    sorted.length >= clampedCount
      ? quantile(sorted, p)
      : minVal + p * span,
  );

  // Deduplicate & enforce strictly increasing values inside [minVal, maxVal].
  const rounded = rawKnots.map((k) => Math.max(minVal, Math.min(maxVal, roundForSpan(k, span))));
  const strictlyIncreasing = rounded.every((k, i) => i === 0 || k > rounded[i - 1]!);
  const knots = strictlyIncreasing
    ? rounded
    : probs.map((p) => roundForSpan(minVal + p * span, span));

  const median = sorted.length > 0 ? quantile(sorted, 0.5) : minVal + 0.5 * span;
  const reference = Math.max(minVal, Math.min(maxVal, roundForSpan(median, span)));
  return { knots, reference };
}

function solveLinearSystem(A: number[][], b: number[]): number[] | null {
  const d = b.length;
  const M = A.map((row, i) => [...row, b[i]!]);

  for (let col = 0; col < d; col += 1) {
    let pivotRow = col;
    let pivotAbs = Math.abs(M[col]![col]!);
    for (let r = col + 1; r < d; r += 1) {
      const cand = Math.abs(M[r]![col]!);
      if (cand > pivotAbs) {
        pivotAbs = cand;
        pivotRow = r;
      }
    }
    if (pivotAbs < 1e-12) return null;
    if (pivotRow !== col) {
      const tmp = M[col]!;
      M[col] = M[pivotRow]!;
      M[pivotRow] = tmp;
    }
    const pivot = M[col]![col]!;
    for (let r = col + 1; r < d; r += 1) {
      const factor = M[r]![col]! / pivot;
      if (factor === 0) continue;
      for (let c = col; c <= d; c += 1) {
        M[r]![c]! -= factor * M[col]![c]!;
      }
    }
  }

  const sol = new Array<number>(d).fill(0);
  for (let r = d - 1; r >= 0; r -= 1) {
    let sum = M[r]![d]!;
    for (let c = r + 1; c < d; c += 1) sum -= M[r]![c]! * sol[c]!;
    sol[r] = sum / M[r]![r]!;
    if (!Number.isFinite(sol[r])) return null;
  }
  return sol;
}

function sigmoid(eta: number): number {
  if (eta >= 0) {
    const e = Math.exp(-eta);
    return 1 / (1 + e);
  }
  const e = Math.exp(eta);
  return e / (1 + e);
}

interface CurveFitResult {
  points: Array<{ x: number; y: number }>;
  yMin: number;
  yMax: number;
  isProbability: boolean;
}

/**
 * Fast real-time RCS curve preview fitted on observed `(x, y)` pairs
 * (IRLS for binary logistic outcomes; regularized OLS otherwise).
 */
function fitRealtimeSplinePreview(
  pairs: ReadonlyArray<{ x: number; y: number }>,
  knots: readonly number[],
  domainMin: number,
  domainMax: number,
  isBinaryOutcome: boolean,
): CurveFitResult | null {
  if (knots.length < 3 || pairs.length < 4 || domainMax <= domainMin) return null;
  const sortedKnots = [...knots].sort((a, b) => a - b);
  if (sortedKnots.some((k, i) => i > 0 && k <= sortedKnots[i - 1]!)) return null;

  // Cap sample for instant interactive responsiveness (<1ms).
  const step = Math.max(1, Math.floor(pairs.length / 800));
  const sample: Array<{ x: number; y: number }> = [];
  for (let i = 0; i < pairs.length; i += step) sample.push(pairs[i]!);

  const n = sample.length;
  const rawBasis = sample.map((pt) => restrictedCubic(pt.x, sortedKnots));
  const basisDim = rawBasis[0]!.length; // knots.length - 1
  const p = 1 + basisDim;

  // Standardize basis columns for numerical stability during live editing.
  const means = new Array<number>(basisDim).fill(0);
  const scales = new Array<number>(basisDim).fill(1);
  for (let j = 0; j < basisDim; j += 1) {
    let sum = 0;
    for (let i = 0; i < n; i += 1) sum += rawBasis[i]![j]!;
    means[j] = sum / n;
    let sq = 0;
    for (let i = 0; i < n; i += 1) {
      const diff = rawBasis[i]![j]! - means[j]!;
      sq += diff * diff;
    }
    scales[j] = Math.sqrt(sq / n) || 1;
  }

  const X = rawBasis.map((row) => [
    1,
    ...row.map((val, j) => (val - means[j]!) / scales[j]!),
  ]);

  const binaryValid =
    isBinaryOutcome && sample.every((pt) => pt.y === 0 || pt.y === 1);

  let beta: number[] | null = null;

  if (binaryValid) {
    const meanY = sample.reduce((acc, pt) => acc + pt.y, 0) / n;
    const clampedP = Math.max(0.02, Math.min(0.98, meanY));
    const current = new Array<number>(p).fill(0);
    current[0] = Math.log(clampedP / (1 - clampedP));

    for (let iter = 0; iter < 8; iter += 1) {
      const A = Array.from({ length: p }, () => new Array<number>(p).fill(0));
      const g = new Array<number>(p).fill(0);
      for (let i = 0; i < n; i += 1) {
        const xi = X[i]!;
        let eta = 0;
        for (let j = 0; j < p; j += 1) eta += xi[j]! * current[j]!;
        const prob = sigmoid(Math.max(-18, Math.min(18, eta)));
        const w = Math.max(1e-4, prob * (1 - prob));
        const resid = sample[i]!.y - prob;
        for (let j = 0; j < p; j += 1) {
          g[j]! += xi[j]! * resid;
          for (let k = j; k < p; k += 1) {
            A[j]![k]! += w * xi[j]! * xi[k]!;
          }
        }
      }
      for (let j = 0; j < p; j += 1) {
        A[j]![j]! += j === 0 ? 1e-6 : 0.05;
        for (let k = 0; k < j; k += 1) A[j]![k] = A[k]![j]!;
      }
      const delta = solveLinearSystem(A, g);
      if (!delta) break;
      const maxStep = Math.max(...delta.map(Math.abs));
      const damp = maxStep > 3 ? 3 / maxStep : 1;
      for (let j = 0; j < p; j += 1) current[j]! += damp * delta[j]!;
      if (maxStep < 1e-4) break;
    }
    beta = current;
  } else {
    const A = Array.from({ length: p }, () => new Array<number>(p).fill(0));
    const rhs = new Array<number>(p).fill(0);
    for (let i = 0; i < n; i += 1) {
      const xi = X[i]!;
      const yi = sample[i]!.y;
      for (let j = 0; j < p; j += 1) {
        rhs[j]! += xi[j]! * yi;
        for (let k = j; k < p; k += 1) {
          A[j]![k]! += xi[j]! * xi[k]!;
        }
      }
    }
    for (let j = 0; j < p; j += 1) {
      A[j]![j]! += j === 0 ? 1e-6 : 0.02;
      for (let k = 0; k < j; k += 1) A[j]![k] = A[k]![j]!;
    }
    beta = solveLinearSystem(A, rhs);
  }

  if (!beta) return null;

  const gridSize = 72;
  const points: Array<{ x: number; y: number }> = [];
  for (let i = 0; i <= gridSize; i += 1) {
    const x = domainMin + (i / gridSize) * (domainMax - domainMin);
    const raw = restrictedCubic(x, sortedKnots);
    let eta = beta[0]!;
    for (let j = 0; j < basisDim; j += 1) {
      eta += ((raw[j]! - means[j]!) / scales[j]!) * beta[j + 1]!;
    }
    const y = binaryValid ? sigmoid(Math.max(-18, Math.min(18, eta))) : eta;
    if (Number.isFinite(y)) points.push({ x, y });
  }

  if (points.length < 2) return null;

  if (binaryValid) {
    return { points, yMin: 0, yMax: 1, isProbability: true };
  }

  let yMin = Infinity;
  let yMax = -Infinity;
  for (const pt of points) {
    if (pt.y < yMin) yMin = pt.y;
    if (pt.y > yMax) yMax = pt.y;
  }
  const pad = Math.max(1e-3, (yMax - yMin) * 0.14);
  return { points, yMin: yMin - pad, yMax: yMax + pad, isProbability: false };
}

const SVG_W = 520;
const SVG_H = 164;
const PAD_L = 38;
const PAD_R = 14;
const PAD_T = 14;
const PAD_B = 28;
const PLOT_W = SVG_W - PAD_L - PAD_R;
const PLOT_H = SVG_H - PAD_T - PAD_B;

type DragTarget =
  | { kind: 'knot'; index: number; startClientX: number }
  | { kind: 'reference'; startClientX: number };

/**
 * Interactive real-time mini chart for adjusting restricted cubic spline knots
 * and reference value directly by dragging handles along the predictor curve.
 */
export function SplineKnotPicker({
  columnName,
  values,
  pairs = [],
  isBinaryOutcome = false,
  min,
  max,
  knots,
  reference,
  onChange,
}: SplineKnotPickerProps) {
  const svgRef = useRef<SVGSVGElement>(null);
  const dragRef = useRef<DragTarget | null>(null);
  const didDragRef = useRef(false);
  const [activeDrag, setActiveDrag] = useState<DragTarget | null>(null);
  const [hoveredHandle, setHoveredHandle] = useState<string | null>(null);
  const [targetCount, setTargetCount] = useState<number>(() =>
    knots.length >= 3 && knots.length <= 7 ? knots.length : 3,
  );
  const [clickMode, setClickMode] = useState<'knot' | 'reference'>('knot');
  const [hoverX, setHoverX] = useState<number | null>(null);

  const domain = useMemo(() => {
    const finite = values.filter(Number.isFinite);
    const lo = finite.length > 0 ? Math.min(...finite) : (min ?? 0);
    const hi = finite.length > 0 ? Math.max(...finite) : (max ?? 100);
    if (!Number.isFinite(lo) || !Number.isFinite(hi) || hi <= lo) {
      return { min: 0, max: 100, span: 100, hasData: false };
    }
    return { min: lo, max: hi, span: hi - lo, hasData: true };
  }, [values, min, max]);

  const histogram = useMemo(() => {
    if (!domain.hasData || values.length === 0) return [];
    const bins = 24;
    const counts = new Array<number>(bins).fill(0);
    for (const v of values) {
      if (!Number.isFinite(v)) continue;
      const idx = Math.min(bins - 1, Math.max(0, Math.floor(((v - domain.min) / domain.span) * bins)));
      counts[idx]! += 1;
    }
    const maxCount = Math.max(1, ...counts);
    return counts.map((count, idx) => ({
      x0: PAD_L + (idx / bins) * PLOT_W,
      width: Math.max(1, PLOT_W / bins - 1.5),
      height: (count / maxCount) * (PLOT_H * 0.42),
    }));
  }, [domain, values]);

  const binnedObserved = useMemo(() => {
    if (pairs.length < 6 || !domain.hasData) return [];
    const sorted = [...pairs].sort((a, b) => a.x - b.x);
    const binCount = Math.min(10, Math.max(4, Math.floor(sorted.length / 5)));
    const out: Array<{ x: number; y: number }> = [];
    for (let b = 0; b < binCount; b += 1) {
      const start = Math.floor((b * sorted.length) / binCount);
      const end = Math.floor(((b + 1) * sorted.length) / binCount);
      if (end <= start) continue;
      let sx = 0;
      let sy = 0;
      for (let i = start; i < end; i += 1) {
        sx += sorted[i]!.x;
        sy += sorted[i]!.y;
      }
      out.push({ x: sx / (end - start), y: sy / (end - start) });
    }
    return out;
  }, [pairs, domain.hasData]);

  const validKnots = useMemo(
    () => knots.filter((k) => Number.isFinite(k) && k >= domain.min && k <= domain.max).sort((a, b) => a - b),
    [knots, domain.min, domain.max],
  );

  const curveFit = useMemo(
    () => fitRealtimeSplinePreview(pairs, validKnots, domain.min, domain.max, isBinaryOutcome),
    [pairs, validKnots, domain.min, domain.max, isBinaryOutcome],
  );

  // Fallback basis preview when no outcome pairs exist yet
  const basisPaths = useMemo(() => {
    if (curveFit || validKnots.length < 3 || !domain.hasData) return [];
    const grid = Array.from({ length: 65 }, (_, i) => domain.min + (i / 64) * domain.span);
    const evals = grid.map((x) => restrictedCubic(x, validKnots));
    const dim = evals[0]!.length;
    return Array.from({ length: dim }, (_, termIdx) => {
      const ys = evals.map((row) => row[termIdx]!);
      const yLo = Math.min(...ys);
      const yHi = Math.max(...ys);
      const ySpan = yHi - yLo || 1;
      const d = grid
        .map((x, i) => {
          const px = PAD_L + ((x - domain.min) / domain.span) * PLOT_W;
          const py = PAD_T + PLOT_H - ((ys[i]! - yLo) / ySpan) * (PLOT_H * 0.78) - PLOT_H * 0.08;
          return `${i === 0 ? 'M' : 'L'}${px.toFixed(1)},${py.toFixed(1)}`;
        })
        .join(' ');
      return d;
    });
  }, [curveFit, validKnots, domain]);

  const toSvgX = (x: number) => PAD_L + ((x - domain.min) / domain.span) * PLOT_W;

  const yBounds = useMemo(() => {
    if (curveFit) return { min: curveFit.yMin, max: curveFit.yMax, isProb: curveFit.isProbability };
    if (binnedObserved.length > 0) {
      if (isBinaryOutcome) return { min: 0, max: 1, isProb: true };
      const ys = binnedObserved.map((pt) => pt.y);
      const lo = Math.min(...ys);
      const hi = Math.max(...ys);
      const pad = Math.max(1e-3, (hi - lo) * 0.2);
      return { min: lo - pad, max: hi + pad, isProb: false };
    }
    return { min: 0, max: 1, isProb: isBinaryOutcome };
  }, [curveFit, binnedObserved, isBinaryOutcome]);

  const toSvgY = (y: number) => {
    const span = yBounds.max - yBounds.min || 1;
    const ratio = Math.max(0, Math.min(1, (y - yBounds.min) / span));
    return PAD_T + PLOT_H - ratio * PLOT_H;
  };

  const curvePath = useMemo(() => {
    if (!curveFit) return '';
    return curveFit.points
      .map((pt, i) => `${i === 0 ? 'M' : 'L'}${toSvgX(pt.x).toFixed(1)},${toSvgY(pt.y).toFixed(1)}`)
      .join(' ');
  }, [curveFit, domain, yBounds]);

  const interpolateCurveY = (x: number): number => {
    if (!curveFit || curveFit.points.length === 0) return PAD_T + PLOT_H * 0.45;
    let closest = curveFit.points[0]!;
    let bestDist = Math.abs(closest.x - x);
    for (const pt of curveFit.points) {
      const dist = Math.abs(pt.x - x);
      if (dist < bestDist) {
        bestDist = dist;
        closest = pt;
      }
    }
    return toSvgY(closest.y);
  };

  const clientXToDomainX = (clientX: number): number | null => {
    const svg = svgRef.current;
    if (!svg || !domain.hasData) return null;
    const rect = svg.getBoundingClientRect();
    if (rect.width <= 0) return null;
    const svgX = ((clientX - rect.left) / rect.width) * SVG_W;
    const clampedRatio = Math.max(0, Math.min(1, (svgX - PAD_L) / PLOT_W));
    return roundForSpan(domain.min + clampedRatio * domain.span, domain.span);
  };

  const handleSelectCount = (count: number) => {
    didDragRef.current = false;
    setTargetCount(count);
    const suggested = suggestHarrellKnots(values, count, domain.min, domain.max);
    const nextRef =
      Number.isFinite(reference) && reference >= domain.min && reference <= domain.max
        ? reference
        : suggested.reference;
    onChange({ knots: suggested.knots, reference: nextRef });
  };

  const minKnotGap = useMemo(() => {
    if (!domain.hasData) return 1;
    const raw = roundForSpan(domain.span * 0.015, domain.span);
    if (raw > 0) return raw;
    return domain.span >= 100 ? 1 : domain.span >= 10 ? 0.1 : domain.span >= 1 ? 0.01 : 0.001;
  }, [domain]);

  const clampKnotAt = (index: number, candidate: number): number => {
    const prev = index > 0 ? validKnots[index - 1]! : undefined;
    const next = index < validKnots.length - 1 ? validKnots[index + 1]! : undefined;
    let lo = prev !== undefined ? prev + minKnotGap : domain.min;
    let hi = next !== undefined ? next - minKnotGap : domain.max;
    if (lo > hi && prev !== undefined && next !== undefined) {
      const mid = roundForSpan((prev + next) / 2, domain.span);
      return mid > prev && mid < next ? mid : validKnots[index]!;
    }
    lo = Math.max(domain.min, lo);
    hi = Math.min(domain.max, hi);
    const clamped = Math.max(lo, Math.min(hi, candidate));
    const rounded = roundForSpan(clamped, domain.span);
    if (prev !== undefined && rounded <= prev) return lo;
    if (next !== undefined && rounded >= next) return hi;
    return Math.max(domain.min, Math.min(domain.max, rounded));
  };

  const updateKnotAt = (index: number, candidate: number) => {
    if (index < 0 || index >= validKnots.length) return;
    const nextVal = clampKnotAt(index, candidate);
    if (nextVal === validKnots[index]) return;
    const nextKnots = validKnots.map((k, i) => (i === index ? nextVal : k));
    onChange({ knots: nextKnots, reference });
  };

  const startKnotDrag = (index: number, event: PointerEvent<SVGGElement>) => {
    event.stopPropagation();
    event.preventDefault();
    const target: DragTarget = { kind: 'knot', index, startClientX: event.clientX };
    dragRef.current = target;
    didDragRef.current = false;
    setActiveDrag(target);
    try {
      svgRef.current?.setPointerCapture?.(event.pointerId);
    } catch {
      // Ignore pointer capture errors in non-interactive / synthetic test environments.
    }
  };

  const startReferenceDrag = (event: PointerEvent<SVGGElement>) => {
    event.stopPropagation();
    event.preventDefault();
    const target: DragTarget = { kind: 'reference', startClientX: event.clientX };
    dragRef.current = target;
    didDragRef.current = false;
    setActiveDrag(target);
    try {
      svgRef.current?.setPointerCapture?.(event.pointerId);
    } catch {
      // Ignore pointer capture errors in non-interactive / synthetic test environments.
    }
  };

  const handleSvgPointerMove = (event: PointerEvent<SVGSVGElement>) => {
    const nextX = clientXToDomainX(event.clientX);
    setHoverX(nextX);
    const current = dragRef.current;
    if (!current || nextX === null) return;

    if (Math.abs(event.clientX - current.startClientX) > 1) {
      didDragRef.current = true;
    }

    if (current.kind === 'knot') {
      didDragRef.current = true;
      updateKnotAt(current.index, nextX);
      return;
    }

    didDragRef.current = true;
    if (nextX !== reference) {
      onChange({ knots: [...validKnots], reference: nextX });
    }
  };

  const endDrag = (event: PointerEvent<SVGSVGElement>) => {
    if (!dragRef.current) return;
    dragRef.current = null;
    setActiveDrag(null);
    if (didDragRef.current) {
      setTimeout(() => {
        didDragRef.current = false;
      }, 0);
    }
    try {
      if (svgRef.current?.hasPointerCapture?.(event.pointerId)) {
        svgRef.current.releasePointerCapture(event.pointerId);
      }
    } catch {
      // Ignore release errors when pointer was not captured.
    }
  };

  const handleKnotKeyDown = (index: number, event: KeyboardEvent<SVGGElement>) => {
    const step = roundForSpan(domain.span * (event.shiftKey ? 0.05 : 0.015), domain.span) || minKnotGap;
    if (event.key === 'ArrowLeft' || event.key === 'ArrowDown') {
      event.preventDefault();
      updateKnotAt(index, validKnots[index]! - step);
    } else if (event.key === 'ArrowRight' || event.key === 'ArrowUp') {
      event.preventDefault();
      updateKnotAt(index, validKnots[index]! + step);
    } else if (event.key === 'Backspace' || event.key === 'Delete') {
      event.preventDefault();
      onChange({ knots: validKnots.filter((_, i) => i !== index), reference });
    }
  };

  const handleReferenceKeyDown = (event: KeyboardEvent<SVGGElement>) => {
    if (!Number.isFinite(reference)) return;
    const step = roundForSpan(domain.span * (event.shiftKey ? 0.05 : 0.015), domain.span) || minKnotGap;
    if (event.key === 'ArrowLeft' || event.key === 'ArrowDown') {
      event.preventDefault();
      const next = Math.max(domain.min, roundForSpan(reference - step, domain.span));
      onChange({ knots: [...validKnots], reference: next });
    } else if (event.key === 'ArrowRight' || event.key === 'ArrowUp') {
      event.preventDefault();
      const next = Math.min(domain.max, roundForSpan(reference + step, domain.span));
      onChange({ knots: [...validKnots], reference: next });
    }
  };

  const handleSvgClick = (event: MouseEvent<SVGSVGElement>) => {
    if (didDragRef.current) {
      didDragRef.current = false;
      return;
    }

    const clickedX = clientXToDomainX(event.clientX);
    if (clickedX === null) return;

    if (clickMode === 'reference') {
      onChange({ knots: [...validKnots], reference: clickedX });
      return;
    }

    const svg = svgRef.current;
    const rect = svg?.getBoundingClientRect();
    const clickSvgX = rect && rect.width > 0 ? ((event.clientX - rect.left) / rect.width) * SVG_W : toSvgX(clickedX);

    // Don't accidentally remove or duplicate when simply clicking an existing knot handle.
    if (validKnots.some((k) => Math.abs(toSvgX(k) - clickSvgX) < 9)) {
      return;
    }

    let nextKnots: number[];
    if (validKnots.length < targetCount && validKnots.length < 7) {
      nextKnots = [...validKnots, clickedX];
    } else if (validKnots.length >= targetCount && validKnots.length > 0) {
      let nearestIdx = 0;
      let nearestDist = Math.abs(validKnots[0]! - clickedX);
      for (let i = 1; i < validKnots.length; i += 1) {
        const dist = Math.abs(validKnots[i]! - clickedX);
        if (dist < nearestDist) {
          nearestDist = dist;
          nearestIdx = i;
        }
      }
      nextKnots = validKnots.map((k, i) => (i === nearestIdx ? clickedX : k));
    } else {
      nextKnots = [clickedX];
    }

    const uniqueSorted = [...new Set(nextKnots)].sort((a, b) => a - b);
    const nextRef =
      Number.isFinite(reference) && reference >= domain.min && reference <= domain.max
        ? reference
        : suggestHarrellKnots(values, Math.max(3, uniqueSorted.length), domain.min, domain.max).reference;

    onChange({ knots: uniqueSorted, reference: nextRef });
  };

  const remainingNeeded = Math.max(0, 3 - validKnots.length);

  return (
    <div className="space-y-2 rounded-lg border border-border/70 bg-background/40 p-3 sm:col-span-2 lg:col-span-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="text-xs font-medium text-muted-foreground">Nós da spline</span>
          <div role="group" aria-label={`Quantidade de nós da spline para ${columnName}`} className="inline-flex items-center gap-0.5 rounded-md border border-border bg-background/60 p-0.5">
            {KNOT_COUNTS.map((count) => {
              const active = targetCount === count;
              return (
                <button
                  key={count}
                  type="button"
                  aria-pressed={active}
                  onClick={() => handleSelectCount(count)}
                  className={cn(
                    'min-w-[26px] rounded px-1.5 py-0.5 font-mono text-xs font-semibold transition-colors',
                    active
                      ? 'bg-white/[0.14] text-foreground'
                      : 'text-muted-foreground hover:text-foreground',
                  )}
                >
                  {count}
                </button>
              );
            })}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          <div role="group" aria-label={`Modo de clique no gráfico de ${columnName}`} className="inline-flex items-center gap-0.5 rounded-md border border-border bg-background/60 p-0.5 text-[11px]">
            <button
              type="button"
              aria-pressed={clickMode === 'knot'}
              onClick={() => setClickMode('knot')}
              className={cn(
                'rounded px-2 py-0.5 font-medium transition-colors',
                clickMode === 'knot' ? 'bg-white/[0.14] text-foreground' : 'text-muted-foreground hover:text-foreground',
              )}
            >
              Nós
            </button>
            <button
              type="button"
              aria-pressed={clickMode === 'reference'}
              onClick={() => setClickMode('reference')}
              className={cn(
                'rounded px-2 py-0.5 font-medium transition-colors',
                clickMode === 'reference' ? 'bg-white/[0.14] text-foreground' : 'text-muted-foreground hover:text-foreground',
              )}
            >
              Referência
            </button>
          </div>
          {validKnots.length > 0 && (
            <button
              type="button"
              onClick={() => onChange({ knots: [], reference })}
              aria-label={`Limpar nós de ${columnName}`}
              className="inline-flex items-center gap-1 rounded-md border border-border/70 px-2 py-0.5 text-[11px] text-muted-foreground transition-colors hover:border-white/25 hover:text-foreground"
            >
              <RotateCcw className="size-3" aria-hidden />
              Limpar
            </button>
          )}
        </div>
      </div>

      <svg
        ref={svgRef}
        viewBox={`0 0 ${SVG_W} ${SVG_H}`}
        className={cn(
          'block h-44 w-full touch-none select-none rounded-md border border-border/50 bg-[#0b0d10]',
          activeDrag ? 'cursor-grabbing' : 'cursor-crosshair',
        )}
        role="img"
        aria-label={`Prévia em tempo real da spline cúbica de ${columnName}. Arraste cada nó ou a referência para ajustar.`}
        onPointerMove={handleSvgPointerMove}
        onPointerUp={endDrag}
        onPointerCancel={endDrag}
        onPointerLeave={() => {
          if (!dragRef.current) setHoverX(null);
        }}
        onClick={handleSvgClick}
      >
        {/* Horizontal guide lines */}
        {[0, 0.5, 1].map((frac) => {
          const py = PAD_T + PLOT_H * (1 - frac);
          const yVal = yBounds.min + frac * (yBounds.max - yBounds.min);
          return (
            <g key={frac}>
              <line
                x1={PAD_L}
                y1={py}
                x2={SVG_W - PAD_R}
                y2={py}
                stroke="rgba(255,255,255,0.08)"
                strokeWidth={1}
              />
              <text
                x={PAD_L - 6}
                y={py}
                textAnchor="end"
                dominantBaseline="central"
                fontSize={9}
                fill="rgba(255,255,255,0.42)"
                fontFamily="ui-monospace, monospace"
              >
                {yBounds.isProb ? `${Math.round(yVal * 100)}%` : formatAxisNumber(yVal, yBounds.max - yBounds.min)}
              </text>
            </g>
          );
        })}

        {/* Predictor density histogram in background */}
        {histogram.map((bar, idx) => (
          <rect
            key={idx}
            x={bar.x0}
            y={PAD_T + PLOT_H - bar.height}
            width={bar.width}
            height={bar.height}
            rx={1}
            fill="rgba(255,255,255,0.08)"
          />
        ))}

        {/* Observed empirical binned outcome dots */}
        {binnedObserved.map((pt, idx) => (
          <circle
            key={`obs-${idx}`}
            cx={toSvgX(pt.x)}
            cy={toSvgY(pt.y)}
            r={2.8}
            fill="rgba(255,255,255,0.28)"
            stroke="rgba(255,255,255,0.55)"
            strokeWidth={0.8}
          />
        ))}

        {/* Fallback RCS basis curves when no outcome pairs exist */}
        {basisPaths.map((d, idx) => (
          <path
            key={`basis-${idx}`}
            d={d}
            fill="none"
            stroke={`rgba(255,255,255,${idx === 0 ? 0.5 : 0.25})`}
            strokeWidth={idx === 0 ? 1.5 : 1.1}
            strokeDasharray={idx === 0 ? undefined : '3 3'}
          />
        ))}

        {/* Live fitted restricted cubic spline curve */}
        {curvePath && (
          <path
            d={curvePath}
            fill="none"
            stroke="#ffffff"
            strokeWidth={2.2}
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        )}

        {/* Hover crosshair (hidden while actively dragging a handle) */}
        {hoverX !== null && !activeDrag && !hoveredHandle && (
          <g pointerEvents="none">
            <line
              x1={toSvgX(hoverX)}
              y1={PAD_T}
              x2={toSvgX(hoverX)}
              y2={PAD_T + PLOT_H}
              stroke="rgba(255,255,255,0.3)"
              strokeDasharray="2 3"
              strokeWidth={1}
            />
            <text
              x={Math.min(SVG_W - PAD_R - 24, Math.max(PAD_L + 24, toSvgX(hoverX)))}
              y={PAD_T + 9}
              textAnchor="middle"
              fontSize={9.5}
              fill="rgba(255,255,255,0.8)"
              fontFamily="ui-monospace, monospace"
            >
              {formatAxisNumber(hoverX, domain.span)}
            </text>
          </g>
        )}

        {/* Draggable Reference vertical marker & diamond */}
        {Number.isFinite(reference) && reference >= domain.min && reference <= domain.max && (() => {
          const rx = toSvgX(reference);
          const ry = interpolateCurveY(reference);
          const isRefDragging = activeDrag?.kind === 'reference';
          const isRefHot = isRefDragging || hoveredHandle === 'reference';
          return (
            <g
              role="slider"
              tabIndex={0}
              aria-label={`Valor de referência de ${columnName}`}
              aria-valuemin={domain.min}
              aria-valuemax={domain.max}
              aria-valuenow={reference}
              className={isRefDragging ? 'cursor-grabbing outline-none' : 'cursor-ew-resize outline-none'}
              onPointerDown={startReferenceDrag}
              onPointerEnter={() => setHoveredHandle('reference')}
              onPointerLeave={() => setHoveredHandle((prev) => (prev === 'reference' ? null : prev))}
              onKeyDown={handleReferenceKeyDown}
            >
              <rect
                x={rx - 9}
                y={PAD_T}
                width={18}
                height={PLOT_H}
                fill="transparent"
              />
              <line
                x1={rx}
                y1={PAD_T}
                x2={rx}
                y2={PAD_T + PLOT_H}
                stroke={isRefHot ? 'rgba(255,255,255,0.85)' : 'rgba(255,255,255,0.48)'}
                strokeDasharray="4 3"
                strokeWidth={isRefHot ? 1.5 : 1.1}
              />
              {isRefHot && (
                <circle
                  cx={rx}
                  cy={ry}
                  r={10}
                  fill="rgba(255,255,255,0.12)"
                  pointerEvents="none"
                />
              )}
              <polygon
                points={`${rx},${ry - (isRefHot ? 6 : 5)} ${rx + (isRefHot ? 6 : 5)},${ry} ${rx},${ry + (isRefHot ? 6 : 5)} ${rx - (isRefHot ? 6 : 5)},${ry}`}
                fill="#0b0d10"
                stroke="#ffffff"
                strokeWidth={isRefHot ? 1.7 : 1.3}
              />
              {isRefHot && (
                <g pointerEvents="none">
                  <rect
                    x={Math.min(SVG_W - PAD_R - 54, Math.max(PAD_L, rx - 27))}
                    y={PAD_T + 1}
                    width={54}
                    height={15}
                    rx={3}
                    fill="#181b20"
                    stroke="rgba(255,255,255,0.3)"
                    strokeWidth={0.8}
                  />
                  <text
                    x={Math.min(SVG_W - PAD_R - 27, Math.max(PAD_L + 27, rx))}
                    y={PAD_T + 11.5}
                    textAnchor="middle"
                    fontSize={9}
                    fill="#ffffff"
                    fontFamily="ui-monospace, monospace"
                  >
                    ref {formatAxisNumber(reference, domain.span)}
                  </text>
                </g>
              )}
            </g>
          );
        })()}

        {/* Draggable Knot vertical lines, handles and bottom labels */}
        {validKnots.map((knot, idx) => {
          const px = toSvgX(knot);
          const py = interpolateCurveY(knot);
          const handleId = `knot-${idx}`;
          const isDragging = activeDrag?.kind === 'knot' && activeDrag.index === idx;
          const isHot = isDragging || hoveredHandle === handleId;
          return (
            <g
              key={handleId}
              role="slider"
              tabIndex={0}
              aria-label={`Nó ${idx + 1} de ${columnName}`}
              aria-valuemin={idx > 0 ? validKnots[idx - 1] : domain.min}
              aria-valuemax={idx < validKnots.length - 1 ? validKnots[idx + 1] : domain.max}
              aria-valuenow={knot}
              className={isDragging ? 'cursor-grabbing outline-none' : 'cursor-ew-resize outline-none'}
              onPointerDown={(event) => startKnotDrag(idx, event)}
              onPointerEnter={() => setHoveredHandle(handleId)}
              onPointerLeave={() => setHoveredHandle((prev) => (prev === handleId ? null : prev))}
              onDoubleClick={(event) => {
                event.stopPropagation();
                onChange({ knots: validKnots.filter((_, i) => i !== idx), reference });
              }}
              onKeyDown={(event) => handleKnotKeyDown(idx, event)}
            >
              {/* Generous invisible drag hit area along the full vertical guide */}
              <rect
                x={px - 10}
                y={PAD_T}
                width={20}
                height={PLOT_H}
                fill="transparent"
              />
              <line
                x1={px}
                y1={PAD_T}
                x2={px}
                y2={PAD_T + PLOT_H}
                stroke={isHot ? 'rgba(255,255,255,0.88)' : 'rgba(255,255,255,0.38)'}
                strokeWidth={isHot ? 1.6 : 1.1}
              />
              {isHot && (
                <circle
                  cx={px}
                  cy={py}
                  r={10.5}
                  fill="rgba(255,255,255,0.16)"
                  pointerEvents="none"
                />
              )}
              <circle
                cx={px}
                cy={py}
                r={isHot ? 5.6 : 4.5}
                fill="#ffffff"
                stroke="#0b0d10"
                strokeWidth={1.6}
              />
              {isHot && (
                <g pointerEvents="none">
                  <rect
                    x={Math.min(SVG_W - PAD_R - 42, Math.max(PAD_L, px - 21))}
                    y={PAD_T + 1}
                    width={42}
                    height={15}
                    rx={3}
                    fill="#181b20"
                    stroke="rgba(255,255,255,0.35)"
                    strokeWidth={0.8}
                  />
                  <text
                    x={Math.min(SVG_W - PAD_R - 21, Math.max(PAD_L + 21, px))}
                    y={PAD_T + 11.5}
                    textAnchor="middle"
                    fontSize={9}
                    fontWeight={600}
                    fill="#ffffff"
                    fontFamily="ui-monospace, monospace"
                  >
                    {formatAxisNumber(knot, domain.span)}
                  </text>
                </g>
              )}
              <text
                x={Math.min(SVG_W - PAD_R - 14, Math.max(PAD_L + 14, px))}
                y={SVG_H - 9}
                textAnchor="middle"
                fontSize={9.5}
                fontWeight={isHot ? 700 : 600}
                fill={isHot ? '#ffffff' : 'rgba(255,255,255,0.84)'}
                fontFamily="ui-monospace, monospace"
                pointerEvents="none"
              >
                {formatAxisNumber(knot, domain.span)}
              </text>
            </g>
          );
        })}

        {/* Min / max domain endpoints */}
        <text
          x={PAD_L}
          y={SVG_H - 9}
          textAnchor="start"
          fontSize={8.5}
          fill="rgba(255,255,255,0.34)"
          fontFamily="ui-monospace, monospace"
          pointerEvents="none"
        >
          {formatAxisNumber(domain.min, domain.span)}
        </text>
        <text
          x={SVG_W - PAD_R}
          y={SVG_H - 9}
          textAnchor="end"
          fontSize={8.5}
          fill="rgba(255,255,255,0.34)"
          fontFamily="ui-monospace, monospace"
          pointerEvents="none"
        >
          {formatAxisNumber(domain.max, domain.span)}
        </text>
      </svg>

      <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-muted-foreground">
        <span>
          {clickMode === 'reference'
            ? 'Arraste o losango ou clique no gráfico para definir o valor de referência.'
            : remainingNeeded > 0
              ? `Clique no gráfico para adicionar mais ${remainingNeeded} ${remainingNeeded === 1 ? 'nó' : 'nós'} (mínimo 3) e arraste para ajustar.`
              : validKnots.length < targetCount
                ? `Arraste qualquer nó ou clique no gráfico para completar (${validKnots.length}/${targetCount}). Duplo clique remove um nó.`
                : `Arraste cada nó (ou o losango de referência) para ajustar em tempo real. Duplo clique remove um nó.`}
        </span>
        <span className="font-mono text-[10px]">
          {validKnots.length >= 3 ? `${validKnots.length - 1} termos RCS` : `${validKnots.length}/3 nós`}
          {Number.isFinite(reference) ? ` · ref ${formatAxisNumber(reference, domain.span)}` : ''}
        </span>
      </div>
    </div>
  );
}

