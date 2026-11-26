import { useEffect, useId, useRef, useState, type ReactNode, type PointerEvent as ReactPointerEvent } from 'react';
import { createPortal } from 'react-dom';
import { GripVerticalIcon, XIcon } from 'lucide-react';
import { Label } from '@/components/ui/label';
import { Button } from '@/components/ui/button';
import { Switch } from '@/components/ui/switch';
import { cn } from '@/lib/utils';
import { ChartClickEditor } from './ChartClickEditor';
import type { ChartStyleOverrides } from './chartOverrides';
import type {
  AnnotationDefinition,
  ChartProps,
} from './useChartCustomizer';
import './chartEditor.css';

export interface ChartEditPanelProps {
  open: boolean;
  embedded?: boolean;
  children?: ReactNode;
  referenceControls?: ReactNode;
  dataControls?: ReactNode;
  onOpenChange: (open: boolean) => void;
  chartLabel: string;
  chart: ChartProps;
  overrides: ChartStyleOverrides;
  onOverridesChange: (next: ChartStyleOverrides) => void;
  annotations?: AnnotationDefinition[];
  annotationToggles: Record<string, boolean>;
  onAnnotationToggle: (id: string, value: boolean) => void;
  onReset: () => void;
}

const PANEL_WIDTH = 380;

function initialPosition() {
  if (typeof window === 'undefined') return { x: 48, y: 96 };
  const x = Math.max(16, window.innerWidth - PANEL_WIDTH - 32);
  const y = Math.max(72, Math.round(window.innerHeight * 0.12));
  return { x, y };
}

/**
 * Non-modal floating editor — draggable, hover-elevated, no backdrop blur
 * so chart changes stay visible in real time.
 */
export function ChartEditPanel({
  open,
  embedded = false,
  children,
  referenceControls,
  dataControls,
  onOpenChange,
  chartLabel,
  chart,
  overrides,
  onOverridesChange,
  annotations = [],
  annotationToggles,
  onAnnotationToggle,
  onReset,
}: ChartEditPanelProps) {
  const titleId = useId();
  const panelRef = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState(initialPosition);
  const [dragging, setDragging] = useState(false);
  const [hovered, setHovered] = useState(false);
  const [section, setSection] = useState<'data' | 'appearance' | 'references'>(dataControls ? 'data' : 'appearance');
  const [entered, setEntered] = useState(false);
  const dragOffset = useRef({ x: 0, y: 0 });

  useEffect(() => {
    if (!open) {
      setEntered(false);
      return;
    }
    setPos(initialPosition());
    const id = requestAnimationFrame(() => setEntered(true));
    return () => cancelAnimationFrame(id);
  }, [open, chartLabel]);

  useEffect(() => {
    if (!open || embedded) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onOpenChange(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onOpenChange, embedded]);

  const onDragPointerDown = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (event.button !== 0) return;
    const target = event.target as HTMLElement;
    if (target.closest('button, a, input, select, textarea, [role="button"]')) return;

    event.preventDefault();
    dragOffset.current = {
      x: event.clientX - pos.x,
      y: event.clientY - pos.y,
    };
    setDragging(true);
    event.currentTarget.setPointerCapture(event.pointerId);
  };

  const onDragPointerMove = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (!dragging) return;
    const panel = panelRef.current;
    const width = panel?.offsetWidth ?? PANEL_WIDTH;
    const height = panel?.offsetHeight ?? 320;
    const nextX = event.clientX - dragOffset.current.x;
    const nextY = event.clientY - dragOffset.current.y;
    const maxX = Math.max(8, window.innerWidth - width - 8);
    const maxY = Math.max(8, window.innerHeight - height - 8);
    setPos({
      x: Math.min(Math.max(8, nextX), maxX),
      y: Math.min(Math.max(8, nextY), maxY),
    });
  };

  const onDragPointerUp = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (!dragging) return;
    setDragging(false);
    try {
      event.currentTarget.releasePointerCapture(event.pointerId);
    } catch {
      /* already released */
    }
  };

  if (!open || typeof document === 'undefined') return null;

  const panel = <div
      ref={panelRef}
      role={embedded ? "region" : "dialog"}
      aria-modal={embedded ? undefined : "false"}
      aria-labelledby={titleId}
      data-lacir-chart-edit-panel=""
      data-dragging={dragging || undefined}
      onMouseEnter={() => setHovered(true)}
      onMouseLeave={() => setHovered(false)}
      className={cn(
        'mn-chart-editor',
        embedded ? 'lacir-chart-edit-embedded flex w-full flex-col overflow-hidden rounded-2xl border border-border bg-popover text-popover-foreground' : 'lacir-chart-edit-float fixed z-50 flex w-[min(100vw-1.5rem,380px)] flex-col overflow-hidden rounded-xl border border-border bg-popover text-popover-foreground outline-none',
        'transition-[transform,box-shadow,border-color,opacity] duration-200 ease-out',
        !embedded && (entered ? 'translate-y-0 opacity-100' : 'translate-y-3 opacity-0'),
        !embedded && dragging && 'cursor-grabbing select-none transition-none',
        !embedded && (hovered || dragging
          ? 'border-border shadow-[0_16px_48px_-12px_rgba(0,0,0,0.55)] ring-1 ring-foreground/10'
          : 'shadow-lg ring-1 ring-foreground/5'),
      )}
      style={embedded ? undefined : { left: pos.x, top: pos.y }}
    >
      {embedded ? <p id={titleId} className="sr-only">Editar gráfico</p> : <div
        className={cn(
          'mn-chart-editor-header flex items-start gap-2 border-b border-border px-4 py-4',
          !embedded && 'cursor-grab active:cursor-grabbing',
          dragging && 'cursor-grabbing',
        )}
        onPointerDown={embedded ? undefined : onDragPointerDown}
        onPointerMove={embedded ? undefined : onDragPointerMove}
        onPointerUp={onDragPointerUp}
        onPointerCancel={onDragPointerUp}
      >
        {!embedded && <GripVerticalIcon
          className="mt-0.5 size-4 shrink-0 text-muted-foreground"
          aria-hidden
        />}
        <div className="min-w-0 flex-1">
          <p id={titleId} className="text-sm font-medium leading-none">
            Editar gráfico
          </p>
          <p className="mt-1 truncate text-xs text-muted-foreground">{chartLabel}</p>
        </div>
        <Button
          type="button"
          variant="ghost"
          size="icon-sm"
          aria-label="Fechar editor"
          onClick={() => onOpenChange(false)}
        >
          <XIcon />
        </Button>
      </div>}

      {(referenceControls || dataControls) && <div className="lacir-figure-editor-tabs" role="group" aria-label="Opções de edição">
        {dataControls && <button type="button" aria-pressed={section === 'data'} onClick={() => setSection('data')}>Dados e eixos</button>}
        <button type="button" aria-pressed={section === 'appearance'} onClick={() => setSection('appearance')}>Aparência</button>
        {referenceControls && <button type="button" aria-pressed={section === 'references'} onClick={() => setSection('references')}>Linhas e faixas</button>}
      </div>}
      <div className="lacir-chart-edit-body max-h-[min(52vh,380px)] space-y-5 overflow-y-auto px-4 py-4">
        {section === 'data' && dataControls ? dataControls : section === 'references' && referenceControls ? referenceControls : <>
        {children}

        <ChartClickEditor
          chart={chart}
          overrides={overrides}
          onChange={onOverridesChange}
          embedded
        />

        {annotations.length > 0 ? (
          <fieldset className="space-y-2 rounded-lg border border-border bg-muted/30 p-3">
            <legend className="px-1 text-sm font-medium text-foreground">Outros</legend>
            {annotations.map((def) => (
              <div key={def.id} className="flex min-h-9 items-center justify-between gap-3">
                <Label htmlFor={`edit-ann-${def.id}`} className="text-sm">
                  {def.label}
                </Label>
                <Switch
                  id={`edit-ann-${def.id}`}
                  checked={annotationToggles[def.id] ?? true}
                  onCheckedChange={(checked) => onAnnotationToggle(def.id, checked)}
                />
              </div>
            ))}
          </fieldset>
        ) : null}

        </>}
      </div>

      <div className="mn-chart-editor-footer flex flex-wrap items-center justify-between gap-2 border-t border-border px-4 py-3">
        <Button type="button" variant="ghost" size="sm" onClick={onReset}>
          Restaurar padrão
        </Button>
        <Button type="button" className="mn-chart-editor-done" size="sm" onClick={() => onOpenChange(false)}>
          Concluir
        </Button>
      </div>
    </div>;
  return embedded ? panel : createPortal(panel, document.body);
}
