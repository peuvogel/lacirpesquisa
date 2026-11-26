import { useState } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import { cn } from '@/lib/utils';
import type { TStudentMode } from './tStudentConfig';

export interface TStudentModeSchematicProps {
  mode: TStudentMode;
  onModeChange?: (mode: TStudentMode) => void;
  className?: string;
}

/** Minimalist person silhouette path centered around (0, 0), height ~24px. */
function PersonGlyph({
  x,
  y,
  variant = 'solid',
  delay = 0,
  reduceMotion,
  highlighted = false,
  dimmed = false,
  onHoverStart,
  onHoverEnd,
}: {
  x: number;
  y: number;
  variant?: 'solid' | 'outline';
  delay?: number;
  reduceMotion: boolean;
  highlighted?: boolean;
  dimmed?: boolean;
  onHoverStart?: () => void;
  onHoverEnd?: () => void;
}) {
  const isSolid = variant === 'solid';
  const targetY = !reduceMotion && highlighted ? y - 1.8 : y;
  const targetScale = !reduceMotion && highlighted ? 1.12 : 1;
  const targetOpacity = highlighted ? 1 : dimmed ? 0.48 : 1;

  return (
    <motion.g
      initial={reduceMotion ? false : { opacity: 0, y: y + 3, scale: 1 }}
      animate={{ opacity: targetOpacity, y: targetY, scale: targetScale }}
      transition={
        reduceMotion
          ? { duration: 0 }
          : highlighted || dimmed
            ? { type: 'spring', stiffness: 420, damping: 26, mass: 0.6 }
            : { duration: 0.28, delay, ease: 'easeOut' }
      }
      style={{ transformOrigin: `${x}px -2px` }}
      className="cursor-pointer"
      onMouseEnter={onHoverStart}
      onMouseLeave={onHoverEnd}
    >
      {/* Generous invisible hover target so pointer interaction feels effortless */}
      <circle cx={x} cy={-2} r={9.5} fill="transparent" />

      {/* Discreet soft halo on hover */}
      <circle
        cx={x}
        cy={-2}
        r={8.2}
        fill="rgba(255,255,255,0.12)"
        style={{
          opacity: highlighted ? 1 : 0,
          transition: 'opacity 180ms ease-out',
        }}
        pointerEvents="none"
      />

      <circle
        cx={x}
        cy={-7.5}
        r={3.2}
        fill={
          isSolid
            ? highlighted
              ? '#ffffff'
              : 'rgba(255,255,255,0.88)'
            : highlighted
              ? 'rgba(255,255,255,0.24)'
              : 'rgba(255,255,255,0.12)'
        }
        stroke={isSolid ? 'none' : highlighted ? '#ffffff' : 'rgba(255,255,255,0.72)'}
        strokeWidth={isSolid ? 0 : highlighted ? 1.45 : 1.25}
        style={{ transition: 'fill 160ms ease, stroke 160ms ease' }}
      />
      <path
        d={`M${x - 5} 4.5 C${x - 5} -0.5, ${x - 2.6} -2.4, ${x} -2.4 C${x + 2.6} -2.4, ${x + 5} -0.5, ${x + 5} 4.5 Z`}
        fill={
          isSolid
            ? highlighted
              ? '#ffffff'
              : 'rgba(255,255,255,0.84)'
            : highlighted
              ? 'rgba(255,255,255,0.2)'
              : 'rgba(255,255,255,0.1)'
        }
        stroke={isSolid ? 'none' : highlighted ? '#ffffff' : 'rgba(255,255,255,0.7)'}
        strokeWidth={isSolid ? 0 : highlighted ? 1.45 : 1.25}
        strokeLinejoin="round"
        style={{ transition: 'fill 160ms ease, stroke 160ms ease' }}
      />
    </motion.g>
  );
}

function IndependentDiagram({ reduceMotion }: { reduceMotion: boolean }) {
  const [hovered, setHovered] = useState<{ group: 'a' | 'b'; idx: number } | null>(null);
  const leftGroup = [
    { x: 34, y: 26 },
    { x: 52, y: 21 },
    { x: 70, y: 26 },
    { x: 43, y: 50 },
    { x: 61, y: 50 },
  ];
  const rightGroup = [
    { x: 150, y: 26 },
    { x: 168, y: 21 },
    { x: 186, y: 26 },
    { x: 159, y: 50 },
    { x: 177, y: 50 },
  ];

  const hoverGroupA = hovered?.group === 'a';
  const hoverGroupB = hovered?.group === 'b';

  return (
    <svg
      viewBox="0 0 220 74"
      className="mx-auto block h-20 w-full max-w-[240px]"
      role="img"
      aria-label="Esquema do teste t independente: dois grupos distintos de unidades comparados entre si"
      onMouseLeave={() => setHovered(null)}
    >
      {/* Subtle group enclosures */}
      <rect
        x={19}
        y={8}
        width={66}
        height={58}
        rx={10}
        fill={hoverGroupA ? 'rgba(255,255,255,0.055)' : 'rgba(255,255,255,0.03)'}
        stroke={hoverGroupA ? 'rgba(255,255,255,0.28)' : 'rgba(255,255,255,0.12)'}
        strokeWidth={1}
        style={{ transition: 'fill 180ms ease, stroke 180ms ease' }}
      />
      <rect
        x={135}
        y={8}
        width={66}
        height={58}
        rx={10}
        fill={hoverGroupB ? 'rgba(255,255,255,0.045)' : 'rgba(255,255,255,0.02)'}
        stroke={hoverGroupB ? 'rgba(255,255,255,0.28)' : 'rgba(255,255,255,0.12)'}
        strokeDasharray="3 3"
        strokeWidth={1}
        style={{ transition: 'fill 180ms ease, stroke 180ms ease' }}
      />

      {/* Group A (solid individuals) */}
      {leftGroup.map((pt, idx) => (
        <PersonGlyph
          key={`a-${idx}`}
          x={pt.x}
          y={pt.y}
          variant="solid"
          delay={idx * 0.04}
          reduceMotion={reduceMotion}
          highlighted={hoverGroupA && hovered.idx === idx}
          dimmed={hovered !== null && !(hoverGroupA && hovered.idx === idx)}
          onHoverStart={() => setHovered({ group: 'a', idx })}
          onHoverEnd={() => setHovered((prev) => (prev?.group === 'a' && prev.idx === idx ? null : prev))}
        />
      ))}

      {/* Comparison bridge between two independent groups */}
      <motion.line
        x1={92}
        y1={37}
        x2={128}
        y2={37}
        stroke={hovered ? 'rgba(255,255,255,0.72)' : 'rgba(255,255,255,0.55)'}
        strokeWidth={1.5}
        strokeLinecap="round"
        initial={reduceMotion ? false : { pathLength: 0, opacity: 0 }}
        animate={{ pathLength: 1, opacity: 1 }}
        transition={reduceMotion ? { duration: 0 } : { duration: 0.35, delay: 0.14 }}
        style={{ transition: 'stroke 180ms ease' }}
      />
      <motion.path
        d="M96 33.5 L91.5 37 L96 40.5 M124 33.5 L128.5 37 L124 40.5"
        fill="none"
        stroke={hovered ? 'rgba(255,255,255,0.72)' : 'rgba(255,255,255,0.55)'}
        strokeWidth={1.4}
        strokeLinecap="round"
        strokeLinejoin="round"
        initial={reduceMotion ? false : { opacity: 0 }}
        animate={{ opacity: 1 }}
        transition={reduceMotion ? { duration: 0 } : { duration: 0.25, delay: 0.28 }}
        style={{ transition: 'stroke 180ms ease' }}
      />
      {!reduceMotion && (
        <motion.circle
          cy={37}
          r={2.1}
          fill="rgba(255,255,255,0.9)"
          initial={{ cx: 98, opacity: 0.2 }}
          animate={{ cx: [98, 122, 98], opacity: [0.35, 0.95, 0.35] }}
          transition={{ duration: 2.8, repeat: Infinity, ease: 'easeInOut' }}
        />
      )}

      {/* Group B (outlined individuals = distinct sample) */}
      {rightGroup.map((pt, idx) => (
        <PersonGlyph
          key={`b-${idx}`}
          x={pt.x}
          y={pt.y}
          variant="outline"
          delay={0.08 + idx * 0.04}
          reduceMotion={reduceMotion}
          highlighted={hoverGroupB && hovered.idx === idx}
          dimmed={hovered !== null && !(hoverGroupB && hovered.idx === idx)}
          onHoverStart={() => setHovered({ group: 'b', idx })}
          onHoverEnd={() => setHovered((prev) => (prev?.group === 'b' && prev.idx === idx ? null : prev))}
        />
      ))}

      <text
        x={52}
        y={72}
        textAnchor="middle"
        fill={hoverGroupA ? 'rgba(255,255,255,0.88)' : 'rgba(255,255,255,0.45)'}
        fontSize={8.5}
        fontWeight={500}
        style={{ transition: 'fill 160ms ease' }}
      >
        Grupo A
      </text>
      <text
        x={168}
        y={72}
        textAnchor="middle"
        fill={hoverGroupB ? 'rgba(255,255,255,0.88)' : 'rgba(255,255,255,0.45)'}
        fontSize={8.5}
        fontWeight={500}
        style={{ transition: 'fill 160ms ease' }}
      >
        Grupo B
      </text>
    </svg>
  );
}

function PairedDiagram({ reduceMotion }: { reduceMotion: boolean }) {
  const [hoveredPair, setHoveredPair] = useState<number | null>(null);
  const pairs = [
    { leftX: 54, rightX: 166, y: 18 },
    { leftX: 44, rightX: 156, y: 39 },
    { leftX: 60, rightX: 172, y: 60 },
  ];

  return (
    <svg
      viewBox="0 0 220 74"
      className="mx-auto block h-20 w-full max-w-[240px]"
      role="img"
      aria-label="Esquema do teste t pareado: cada unidade é medida duas vezes e ligada à sua própria repetição"
      onMouseLeave={() => setHoveredPair(null)}
    >
      {pairs.map((pair, idx) => {
        const isPairHovered = hoveredPair === idx;
        const isPairDimmed = hoveredPair !== null && !isPairHovered;
        return (
          <g key={idx}>
            <PersonGlyph
              x={pair.leftX}
              y={pair.y}
              variant="solid"
              delay={idx * 0.06}
              reduceMotion={reduceMotion}
              highlighted={isPairHovered}
              dimmed={isPairDimmed}
              onHoverStart={() => setHoveredPair(idx)}
              onHoverEnd={() => setHoveredPair((prev) => (prev === idx ? null : prev))}
            />
            <motion.line
              x1={pair.leftX + 12}
              y1={pair.y - 2}
              x2={pair.rightX - 12}
              y2={pair.y - 2}
              stroke={
                isPairHovered
                  ? 'rgba(255,255,255,0.88)'
                  : isPairDimmed
                    ? 'rgba(255,255,255,0.18)'
                    : 'rgba(255,255,255,0.42)'
              }
              strokeWidth={isPairHovered ? 1.7 : 1.35}
              strokeLinecap="round"
              initial={reduceMotion ? false : { pathLength: 0, opacity: 0 }}
              animate={{ pathLength: 1, opacity: 1 }}
              transition={reduceMotion ? { duration: 0 } : { duration: 0.36, delay: 0.1 + idx * 0.08 }}
              style={{ transition: 'stroke 160ms ease, stroke-width 160ms ease' }}
            />
            {!reduceMotion && (
              <motion.circle
                cy={pair.y - 2}
                r={isPairHovered ? 2.3 : 1.9}
                fill="rgba(255,255,255,0.9)"
                initial={{ cx: pair.leftX + 14, opacity: 0 }}
                animate={{
                  cx: [pair.leftX + 14, pair.rightX - 14],
                  opacity: isPairDimmed ? [0, 0.25, 0] : [0, 0.9, 0],
                }}
                transition={{
                  duration: 2.2,
                  delay: idx * 0.35,
                  repeat: Infinity,
                  repeatDelay: 0.6,
                  ease: 'easeInOut',
                }}
              />
            )}
            <PersonGlyph
              x={pair.rightX}
              y={pair.y}
              variant="solid"
              delay={0.14 + idx * 0.06}
              reduceMotion={reduceMotion}
              highlighted={isPairHovered}
              dimmed={isPairDimmed}
              onHoverStart={() => setHoveredPair(idx)}
              onHoverEnd={() => setHoveredPair((prev) => (prev === idx ? null : prev))}
            />
          </g>
        );
      })}

      <text
        x={54}
        y={72}
        textAnchor="middle"
        fill={hoveredPair !== null ? 'rgba(255,255,255,0.75)' : 'rgba(255,255,255,0.45)'}
        fontSize={8.5}
        fontWeight={500}
        style={{ transition: 'fill 160ms ease' }}
      >
        Momento 1
      </text>
      <text
        x={166}
        y={72}
        textAnchor="middle"
        fill={hoveredPair !== null ? 'rgba(255,255,255,0.75)' : 'rgba(255,255,255,0.45)'}
        fontSize={8.5}
        fontWeight={500}
        style={{ transition: 'fill 160ms ease' }}
      >
        Momento 2
      </text>
    </svg>
  );
}

const MODE_COPY: Record<TStudentMode, { title: string; question: string; hint: string }> = {
  independent: {
    title: 't independente (Welch)',
    question: 'Há diferença entre dois grupos distintos?',
    hint: 'Unidades diferentes em cada coluna',
  },
  paired: {
    title: 't pareado',
    question: 'Há mudança no mesmo grupo em dois momentos?',
    hint: 'Mesma unidade pareada linha a linha',
  },
};

/**
 * Minimalist animated icon schematic explaining the active Student's t-test
 * comparison mode (independent groups vs. paired measurements).
 */
export function TStudentModeSchematic({
  mode,
  onModeChange,
  className,
}: TStudentModeSchematicProps) {
  const reduceMotion = useReducedMotion() ?? false;
  const copy = MODE_COPY[mode];

  return (
    <aside
      aria-label="Esquema visual do teste t selecionado"
      className={cn(
        'flex flex-col justify-between gap-2.5 rounded-xl border border-border/60 bg-background/25 px-4 py-3.5',
        className,
      )}
    >
      <div className="flex items-center justify-between gap-2">
        <span className="text-xs font-semibold text-foreground">{copy.title}</span>
        {onModeChange && (
          <div className="inline-flex items-center gap-1" role="group" aria-label="Alternar esquema visual">
            {(['independent', 'paired'] as const).map((item) => {
              const active = mode === item;
              return (
                <button
                  key={item}
                  type="button"
                  onClick={() => onModeChange(item)}
                  className={cn(
                    'rounded px-1.5 py-0.5 text-[11px] font-medium transition-colors',
                    active
                      ? 'bg-white/[0.1] text-foreground'
                      : 'text-muted-foreground hover:text-foreground',
                  )}
                >
                  {item === 'independent' ? 'Independente' : 'Pareado'}
                </button>
              );
            })}
          </div>
        )}
      </div>

      <div className="min-h-[84px] py-1">
        <AnimatePresence mode="wait" initial={false}>
          <motion.div
            key={mode}
            initial={reduceMotion ? false : { opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={reduceMotion ? { opacity: 0 } : { opacity: 0 }}
            transition={reduceMotion ? { duration: 0 } : { duration: 0.16, ease: 'easeOut' }}
          >
            {mode === 'independent' ? (
              <IndependentDiagram reduceMotion={reduceMotion} />
            ) : (
              <PairedDiagram reduceMotion={reduceMotion} />
            )}
          </motion.div>
        </AnimatePresence>
      </div>

      <div className="space-y-0.5 text-center">
        <p className="text-xs font-medium text-foreground/90">{copy.question}</p>
        <p className="text-[11px] text-muted-foreground">{copy.hint}</p>
      </div>
    </aside>
  );
}

