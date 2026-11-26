import { compactFigureLabel, figureDisplayLabels } from './figureLabels';
import { useEffect, useRef, useState, type MouseEvent, type PointerEvent, type RefObject } from 'react';
import type ApexCharts from 'apexcharts';
import { Minus, MousePointer2, Square, X } from 'lucide-react';
import { figureCategories, type FigureAppearance, type FigureGuide } from './figureAppearance';
import { plotFraction, plotState, plotValue, type PlotBounds, type PlotState } from './directEditing';
import { bandAt, bandRectangles, constrainBandMove, constrainBandStroke, guideFromSpan, guideSpan, type GuideRect } from './guideGeometry';
import type { StatisticalFigure } from './statisticalFigures';

import { SelectMenu } from '@/components/ui/select-menu';
type Tool = 'select' | 'line' | 'band';
type TextField = { kind: 'title' | 'axisX' | 'axisY' | 'category' | 'series' | 'guide'; index?: number; value: string; left: number; top: number; width: number };
type Drag = { axis: 'x' | 'y'; start: number; bounds: PlotBounds; state: PlotState; pointer: number; figure: StatisticalFigure; guide?: FigureGuide; part: 'body' | 'start' | 'end'; id: string };
export type FigureDrawingRequest = { id: string; kind: 'line' | 'band'; axis: 'x' | 'y' };
const markSelector = '.apexcharts-bar-area,.apexcharts-boxPlot-area,.apexcharts-marker,.apexcharts-heatmap-rect,.apexcharts-series path';

export function useFigureDirectEditing({ figure, source, plotFigure = figure, seriesIndices, appearance, onChange, root, chart, ready, drawingRequest }: {
  figure: StatisticalFigure; source: StatisticalFigure; plotFigure?: StatisticalFigure; seriesIndices?: number[]; appearance: FigureAppearance;
  onChange?: (style: FigureAppearance) => void; root: RefObject<HTMLDivElement | null>; chart: RefObject<ApexCharts | null>; ready: boolean;
  drawingRequest?: FigureDrawingRequest;
}) {
  const [text, setText] = useState<TextField | null>(null);
  const [selectedGuideId, setSelectedGuideId] = useState<string | null>(null);
  const [plot, setPlot] = useState<PlotBounds | null>(null);
  const [axis, setAxis] = useState<'x' | 'y'>(figure.horizontal ? 'x' : 'y');
  const [tool, setTool] = useState<Tool>('select');
  const [notice, setNotice] = useState('');
  const [preview, setPreview] = useState<GuideRect[]>([]);
  const [bandAnchor, setBandAnchor] = useState<Drag | null>(null);
  const [readout, setReadout] = useState<{ axis: 'x' | 'y'; from: string; to?: string; left: number; top: number } | null>(null);
  const drag = useRef<Drag | null>(null);
  const skipClick = useRef<{ x: number; y: number; until: number } | null>(null);
  const colorInput = useRef<HTMLInputElement | null>(null);
  const coloredPoint = useRef('');
  const editable = !!onChange && !['brazilMap', 'worldMap', 'brazilTerritoryMap'].includes(figure.tipo_apexcharts);
  const guides = appearance.guides ?? [];

  function bounds(): PlotBounds | null {
    const box = root.current?.querySelector('.apexcharts-grid')?.getBoundingClientRect();
    return box && box.width > 0 && box.height > 0 ? { left: box.left, top: box.top, width: box.width, height: box.height } : null;
  }
  useEffect(() => {
    if (!ready || !editable || !root.current) return;
    const refresh = () => {
      const box = bounds(); const host = root.current?.getBoundingClientRect();
      if (box && host) {
        const next = { left: box.left - host.left, top: box.top - host.top, width: box.width, height: box.height };
        setPlot((old) => old && Object.keys(next).every((key) => old[key as keyof PlotBounds] === next[key as keyof PlotBounds]) ? old : next);
      }
    };
    refresh();
    const observer = typeof ResizeObserver === 'undefined' ? undefined : new ResizeObserver(refresh);
    observer?.observe(root.current);
    const mutations = typeof MutationObserver === 'undefined' ? undefined : new MutationObserver(refresh);
    mutations?.observe(root.current.querySelector('.lacir-figure__plot') ?? root.current, { childList: true, subtree: true, attributes: true, attributeFilter: ['width', 'height'] });
    return () => { observer?.disconnect(); mutations?.disconnect(); };
  }, [ready, editable, plotFigure]);
  useEffect(() => {
    if (!editable) { drag.current = null; skipClick.current = null; setPreview([]); setReadout(null); setBandAnchor(null); setText(null); setSelectedGuideId(null); setTool('select'); }
  }, [editable]);
  useEffect(() => setAxis(figure.horizontal ? 'x' : 'y'), [figure.horizontal]);
  useEffect(() => {
    if (!editable || !drawingRequest) return;
    pointerCancel(); setTool(drawingRequest.kind); setAxis(drawingRequest.axis); setNotice('');
  }, [drawingRequest, editable]);
  useEffect(() => {
    if (!editable || tool === 'select') return;
    const cancel = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      event.preventDefault(); event.stopPropagation(); pointerCancel(); setTool('select'); setNotice('');
    };
    document.addEventListener('keydown', cancel, true);
    return () => document.removeEventListener('keydown', cancel, true);
  }, [editable, tool]);

  function currentState() {
    const raw = chart.current?.getState(); if (!raw) return undefined;
    const ticks = (which: string) => [...root.current?.querySelectorAll(`.apexcharts-${which}axis-label`) ?? []].flatMap((el) => {
      let label = (el.querySelector('title')?.textContent ?? el.querySelector('tspan')?.textContent ?? el.textContent ?? '').trim().replace(/\s/g, '');
      if (label.includes(',')) label = label.replace(/\./g, '').replace(',', '.');
      else if (/^-?\d{1,3}(?:\.\d{3})+$/.test(label)) label = label.replace(/\./g, '');
      const number = Number(label); return Number.isFinite(number) && label ? [number] : [];
    });
    return plotState(plotFigure, raw, ticks('x'), ticks('y'));
  }
  function showReadout(chosen: 'x' | 'y', from: string, to: string | undefined, event: { clientX: number; clientY: number }) {
    const host = root.current?.getBoundingClientRect(); if (!host) return;
    setReadout({ axis: chosen, from, to, left: Math.max(8, Math.min(host.width - 230, event.clientX - host.left + 14)), top: Math.max(8, event.clientY - host.top - 42) });
  }
  function linePreview(chosen: 'x' | 'y', from: string, state: PlotState) {
    const f = plotFraction(plotFigure, state, chosen, from);
    setPreview([chosen === 'x' ? { guideId: 'cursor', left: f, top: 0, width: 0, height: 1 } : { guideId: 'cursor', left: 0, top: f, width: 1, height: 0 }]);
  }
  function inside(box: PlotBounds, x: number, y: number) { return x >= box.left && x <= box.left + box.width && y >= box.top && y <= box.top + box.height; }
  function fraction(box: PlotBounds, which: 'x' | 'y', at: number) { return Math.max(0, Math.min(1, (at - (which === 'x' ? box.left : box.top)) / (which === 'x' ? box.width : box.height))); }
  function consume(event: MouseEvent | PointerEvent) { event.preventDefault(); event.stopPropagation(); }
  function release(pointer: number) { try { root.current?.releasePointerCapture?.(pointer); } catch { /* The browser may already have released a cancelled pointer. */ } }
  function capture(pointer: number) { try { root.current?.setPointerCapture?.(pointer); } catch { /* Mouse-only browsers still finish drags inside the plot. */ } }
  function beginText(target: Element, field: Omit<TextField, 'left' | 'top' | 'width'>) {
    const box = target.getBoundingClientRect(); const host = root.current!.getBoundingClientRect();
    setText({ ...field, left: Math.max(0, Math.min(host.width - 220, box.left - host.left)), top: Math.max(0, box.top - host.top - 3), width: Math.min(host.width - 8, Math.max(180, box.width + 30)) });
  }
  function click(event: MouseEvent<HTMLDivElement>) {
    if (!editable || !ready || !root.current) return;
    const target = event.target as Element;
    if (!root.current.contains(target) || target.closest('[data-direct-editor]')) return;
    if (!target.closest('.apexcharts-legend-series') && target.closest('button,input,select,textarea,a,summary')) return;
    const skipped = skipClick.current; skipClick.current = null;
    if (skipped && performance.now() <= skipped.until && Math.abs(event.clientX - skipped.x) < 8 && Math.abs(event.clientY - skipped.y) < 8) { consume(event); return; }
    const handle = target.closest('[data-guide-handle]');
    if (handle && tool === 'select') { setSelectedGuideId(handle.getAttribute('data-guide-handle')); consume(event); return; }
    const title = target.closest('h3'); const xTitle = target.closest('.apexcharts-xaxis-title'); const yTitle = target.closest('.apexcharts-yaxis-title');
    const guideLabel = target.closest('[data-guide-index]');
    if (title || xTitle || yTitle || guideLabel) {
      consume(event);
      if (guideLabel) { const index = Number(guideLabel.getAttribute('data-guide-index')); beginText(guideLabel, { kind: 'guide', index, value: guides[index]?.label ?? '' }); }
      else beginText((title ?? xTitle ?? yTitle)!, { kind: title ? 'title' : xTitle ? 'axisX' : 'axisY', value: title ? figure.titulo : xTitle ? figure.horizontal ? figure.yLabel : figure.xLabel : figure.horizontal ? figure.xLabel : figure.yLabel });
      return;
    }
    const legend = target.closest('.apexcharts-legend-series');
    if (legend) {
      const rendered = Number(legend.getAttribute('rel')) - 1; const index = seriesIndices?.[rendered] ?? rendered;
      if (figure.series[index]) { consume(event); beginText(target, { kind: 'series', index, value: figure.series[index].name }); }
      return;
    }
    const tick = target.closest('.apexcharts-xaxis-label,.apexcharts-yaxis-label');
    if (tick) {
      const label = tick.querySelector('title')?.textContent ?? tick.querySelector('tspan')?.textContent ?? tick.textContent ?? '';
      const categories = figureCategories(figure); const display = figureDisplayLabels(figure);
      const index = categories.findIndex((name) => name === label.trim() || display.category(name) === label.trim() || compactFigureLabel(display.category(name)) === label.trim());
      if (index >= 0) { consume(event); beginText(tick, { kind: 'category', index, value: categories[index] }); }
      return;
    }
    const box = bounds(); const state = currentState();
    if (!box || !state || !inside(box, event.clientX, event.clientY)) return;
    if (tool === 'line') {
      const chosen = event.shiftKey ? axis === 'x' ? 'y' : 'x' : axis;
      const from = plotValue(plotFigure, state, box, chosen, chosen === 'x' ? event.clientX : event.clientY);
      if (from) {
        const existing = guides.find((guide) => guide.kind === 'line' && guide.axis === chosen && Math.abs(plotFraction(plotFigure, state, chosen, guide.from) - fraction(box, chosen, chosen === 'x' ? event.clientX : event.clientY)) * (chosen === 'x' ? box.width : box.height) < 4);
        if (existing) setSelectedGuideId(existing.id);
        else {
          const guide: FigureGuide = { id: crypto.randomUUID(), kind: 'line', axis: chosen, from, color: '#775DD0', opacity: 1, dashed: true, label: 'Referência' };
          onChange?.({ ...appearance, guides: [...guides, guide] }); setSelectedGuideId(guide.id);
        }
        setTool('select');
        setPreview([]); setReadout(null);
      }
      consume(event); return;
    }
    if (tool === 'band') { consume(event); return; }
    if (target.closest(markSelector)) return;
    setSelectedGuideId(bandAt(bandRectangles(plotFigure, state, guides), fraction(box, 'x', event.clientX), fraction(box, 'y', event.clientY)) ?? null);
    consume(event);
  }
  function draft(current: Drag, at: number): FigureGuide | undefined {
    if (current.guide?.kind === 'line') return { ...current.guide, from: plotValue(current.figure, current.state, current.bounds, current.axis, at) };
    const a = fraction(current.bounds, current.axis, current.start); const b = fraction(current.bounds, current.axis, at);
    const span = current.guide ? constrainBandMove(current.figure, current.state, guides, current.guide, b - a, current.part)
      : constrainBandStroke(current.figure, current.state, guides, current.axis, a, b);
    if (!span) return undefined;
    const base: FigureGuide = current.guide ?? { id: current.id, kind: 'band', axis: current.axis, from: '', color: '#FEB019', opacity: .2, dashed: false, label: '' };
    return guideFromSpan(current.figure, current.state, base, span);
  }
  function pointerDown(event: PointerEvent<HTMLDivElement>) {
    if (!editable || !ready || event.button !== 0 || event.isPrimary === false || drag.current || !root.current?.contains(event.target as Node)) return;
    const target = event.target as Element;
    if (target.closest('[data-direct-editor],button,input,select,textarea,a,summary')) return;
    const box = bounds(); const state = currentState(); if (!box || !state) return;
    const handle = target.closest('[data-guide-handle]');
    let guide = tool === 'select' && handle ? guides.find(({ id }) => id === handle.getAttribute('data-guide-handle')) : undefined;
    const hit = bandAt(bandRectangles(plotFigure, state, guides), fraction(box, 'x', event.clientX), fraction(box, 'y', event.clientY));
    if (!guide && tool === 'select' && hit === selectedGuideId && !target.closest(markSelector) && inside(box, event.clientX, event.clientY)) guide = guides.find(({ id }) => id === hit);
    if (!guide && (tool !== 'band' || !inside(box, event.clientX, event.clientY))) return;
    if (!guide && !bandAnchor && hit) { setSelectedGuideId(hit); setNotice('Essa área já está pintada. Comece o arraste em uma área livre.'); consume(event); return; }
    const chosen = guide?.axis ?? bandAnchor?.axis ?? (event.shiftKey ? axis === 'x' ? 'y' : 'x' : axis);
    drag.current = bandAnchor && !guide ? { ...bandAnchor, pointer: event.pointerId } : { axis: chosen, start: chosen === 'x' ? event.clientX : event.clientY, bounds: box, state, figure: plotFigure, pointer: event.pointerId, guide, id: guide?.id ?? crypto.randomUUID(), part: (handle?.getAttribute('data-guide-part') as Drag['part']) ?? 'body' };
    setNotice(''); if (guide) setSelectedGuideId(guide.id);
    capture(event.pointerId); consume(event);
  }
  function pointerMove(event: PointerEvent<HTMLDivElement>) {
    if (!editable || !ready) return;
    const current = drag.current ?? bandAnchor;
    if (!current) {
      if (tool === 'select' || (event.target as Element).closest('[data-direct-editor],button,input,select,textarea')) return;
      const box = bounds(); const state = currentState();
      if (!box || !state || !inside(box, event.clientX, event.clientY)) { setReadout(null); setPreview([]); return; }
      const chosen = event.shiftKey ? axis === 'x' ? 'y' : 'x' : axis;
      const from = plotValue(plotFigure, state, box, chosen, chosen === 'x' ? event.clientX : event.clientY);
      linePreview(chosen, from, state); showReadout(chosen, from, undefined, event); return;
    }
    if (drag.current && current.pointer !== event.pointerId) return;
    const at = current.axis === 'x' ? event.clientX : event.clientY;
    if (Math.abs(at - current.start) < 3) return;
    const next = draft(current, at);
    if (!next) { setPreview([]); return; }
    showReadout(next.axis, next.from, next.to, event);
    if (next.kind === 'line') {
      const f = plotFraction(current.figure, current.state, next.axis, next.from);
      setPreview([next.axis === 'x' ? { guideId: next.id, left: f, top: 0, width: 0, height: 1 } : { guideId: next.id, left: 0, top: f, width: 1, height: 0 }]);
    } else {
      // Other paint wins in the preview, including a horizontal/vertical crossing.
      setPreview(bandRectangles(current.figure, current.state, current.guide ? guides.map((guide) => guide.id === next.id ? next : guide) : [...guides, next]).filter(({ guideId }) => guideId === next.id));
    }
    consume(event);
  }
  function pointerUp(event: PointerEvent<HTMLDivElement>) {
    const current = drag.current; if (!current || current.pointer !== event.pointerId) return;
    drag.current = null; setPreview([]); release(current.pointer);
    const at = current.axis === 'x' ? event.clientX : event.clientY;
    if (Math.abs(at - current.start) >= 3) {
      const next = draft(current, at);
      if (next) {
        if (!current.guide) next.label = 'Intervalo de referência';
        else if (next.kind === 'line' && next.label.startsWith('Referência ')) next.label = `Referência ${next.from}`;
        onChange?.({ ...appearance, guides: current.guide ? guides.map((guide) => guide.id === next.id ? next : guide) : [...guides, next] });
        setSelectedGuideId(next.id);
        setTool('select');
        setBandAnchor(null); setReadout(null);
      } else setNotice('Não há espaço livre nessa direção. A faixa termina no limite da área vizinha.');
      skipClick.current = { x: event.clientX, y: event.clientY, until: performance.now() + 500 };
    } else if (current.guide) setSelectedGuideId(current.guide.id);
    else if (tool === 'band') {
      setBandAnchor(current);
      const from = plotValue(current.figure, current.state, current.bounds, current.axis, current.start);
      linePreview(current.axis, from, current.state); showReadout(current.axis, from, undefined, event);
    }
    consume(event);
  }
  function pointerCancel(event?: PointerEvent<HTMLDivElement>) {
    if (event?.type === 'lostpointercapture' && !drag.current) return;
    const current = drag.current; drag.current = null; setBandAnchor(null); setReadout(null); setPreview([]); if (current) release(current.pointer);
  }
  function pointerLeave() { if (!drag.current && !bandAnchor) { setReadout(null); setPreview([]); } }
  function commitText() {
    if (!text || !onChange) return;
    if (text.kind === 'title' || text.kind === 'axisX' || text.kind === 'axisY') onChange({ ...appearance, [text.kind]: text.value });
    else if (text.kind === 'guide') onChange({ ...appearance, guides: guides.map((guide, i) => i === text.index ? { ...guide, label: text.value } : guide) });
    else {
      const key = text.kind === 'category' ? 'categoryLabels' : 'datasetLabels';
      const values = [...appearance[key] ?? (text.kind === 'category' ? figureCategories(source) : source.series.map(({ name }) => name))];
      values[text.index!] = text.value; onChange({ ...appearance, [key]: values });
    }
    setText(null);
  }
  function pickPointColor(seriesIndex: number, dataPointIndex: number) {
    if (!editable || !ready || tool !== 'select' || drag.current || !colorInput.current || !Number.isInteger(seriesIndex) || !Number.isInteger(dataPointIndex)) return;
    coloredPoint.current = `${seriesIndex}:${dataPointIndex}`;
    colorInput.current.value = appearance.pointColors?.[coloredPoint.current] ?? appearance.colors?.[seriesIndex] ?? '#008ffb';
    try { if (typeof colorInput.current.showPicker === 'function') colorInput.current.showPicker(); else colorInput.current.click(); } catch { colorInput.current.click(); }
  }
  const state = ready && editable ? currentState() : undefined;
  const selectedGuide = guides.find(({ id }) => id === selectedGuideId);
  const patchGuide = (patch: Partial<FigureGuide>) => onChange?.({ ...appearance, guides: guides.map((guide) => guide.id === selectedGuideId ? { ...guide, ...patch } : guide) });
  const position = (guide: FigureGuide, part: 'line' | 'start' | 'end' | 'body', f: number) => {
    if (!plot) return {};
    if (part === 'body') return guide.axis === 'x' ? { left: plot.left + f * plot.width - 10, top: plot.top + 4, width: 20, height: 20, cursor: 'move' }
      : { left: plot.left + 4, top: plot.top + f * plot.height - 10, width: 20, height: 20, cursor: 'move' };
    return guide.axis === 'x' ? { left: plot.left + f * plot.width - 5, top: plot.top, width: 10, height: plot.height, cursor: 'ew-resize' }
      : { left: plot.left, top: plot.top + f * plot.height - 5, width: plot.width, height: 10, cursor: 'ns-resize' };
  };
  const overlay = editable && ready ? <>
    {plot && state && guides.filter(({ kind }) => kind === 'line').map((guide) => {
      const f = plotFraction(plotFigure, state, guide.axis, guide.from); if (!Number.isFinite(f) || f < 0 || f > 1) return null;
      return <div key={guide.id} className="lacir-guide-handle" data-guide-handle={guide.id} title="Arraste para mover; clique para editar ou apagar" style={position(guide, 'line', f)} />;
    })}
    {plot && state && selectedGuide?.kind === 'band' && (() => {
      const span = guideSpan(plotFigure, state, selectedGuide); if (!span) return null;
      return <>{(['start', 'end', 'body'] as const).map((part) => <div key={part} className={`lacir-guide-handle lacir-guide-handle--selected${part === 'body' ? ' lacir-guide-grip' : ''}`} data-guide-handle={selectedGuide.id} data-guide-part={part}
        title={part === 'body' ? 'Arraste para mover a faixa inteira' : 'Arraste para ajustar este limite'} style={position(selectedGuide, part, part === 'start' ? span[0] : part === 'end' ? span[1] : (span[0] + span[1]) / 2)}>{part === 'body' ? '↔' : null}</div>)}</>;
    })()}
    {plot && preview.map((rect, i) => <div key={i} className="lacir-plot-drag-preview" style={{ left: plot.left + rect.left * plot.width, top: plot.top + rect.top * plot.height, width: Math.max(2, rect.width * plot.width), height: Math.max(2, rect.height * plot.height) }} />)}
    {readout && <output className="lacir-coordinate-readout" aria-label="Coordenada da marcação" style={{ left: readout.left, top: readout.top }}>Eixo {readout.axis.toUpperCase()} · {readout.from.replace('.', ',')}{readout.to !== undefined ? ` → ${readout.to.replace('.', ',')}` : ''}</output>}
    {text && <input data-direct-editor autoFocus className="lacir-direct-text" aria-label="Editar texto diretamente no gráfico" value={text.value} style={{ left: text.left, top: text.top, width: text.width }} onChange={(e) => setText({ ...text, value: e.target.value })} onBlur={commitText}
      onKeyDown={(e) => { if (e.key === 'Enter') commitText(); if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); setText(null); } }} />}
    <input ref={colorInput} type="color" data-direct-editor className="lacir-direct-color" aria-label="Cor do elemento selecionado" onChange={(e) => onChange?.({ ...appearance, pointColors: { ...appearance.pointColors, [coloredPoint.current]: e.target.value } })} />
  </> : null;
  const hint = editable ? <><div className="lacir-direct-hint" data-direct-editor>
    <div role="group" aria-label="Ferramentas de marcação">{([['select', 'Selecionar', MousePointer2], ['line', 'Adicionar linha', Minus], ['band', 'Pintar área', Square]] as const).map(([value, label, Icon]) => <button key={value} type="button" aria-pressed={tool === value} onClick={() => { pointerCancel(); setTool(tool === value ? 'select' : value); setNotice(''); }}><Icon size={14} aria-hidden />{label}</button>)}</div>
    {tool !== 'select' && <><label>Direção <SelectMenu aria-label="Direção da marcação no gráfico" value={axis} onChange={(e) => setAxis(e.target.value as 'x' | 'y')}><option value="y">Horizontal</option><option value="x">Vertical</option></SelectMenu></label><button type="button" aria-label="Cancelar desenho da marcação" onClick={() => { pointerCancel(); setTool('select'); }}><X size={13} aria-hidden />Cancelar</button></>}
    <span role="status">{tool === 'select' ? 'Clique para selecionar. Arraste uma linha ou os limites de uma faixa para ajustar.' : tool === 'line' ? 'Mova o cursor para conferir o valor e clique para inserir. Esc cancela.' : bandAnchor ? 'Clique no limite final da faixa. Esc cancela.' : 'Clique nos dois limites ou arraste para criar a faixa. Esc cancela.'}</span>
  </div>
    {notice && <p className="lacir-direct-notice" role="status">{notice}</p>}
    {selectedGuide && <div className="lacir-guide-selection" data-direct-editor role="group" aria-label="Editar marcação selecionada">
      <span>{selectedGuide.label}<small>Eixo {selectedGuide.axis.toUpperCase()} · {selectedGuide.from.replace('.', ',')}{selectedGuide.to !== undefined ? ` → ${selectedGuide.to.replace('.', ',')}` : ''}</small></span><label>Cor<input type="color" aria-label="Cor da marcação selecionada" value={selectedGuide.color} onChange={(e) => patchGuide({ color: e.target.value })} /></label>
      {selectedGuide.kind === 'band' && <label>Opacidade<input type="range" aria-label="Opacidade da marcação selecionada" min="0" max="100" value={selectedGuide.opacity * 100} onChange={(e) => patchGuide({ opacity: Number(e.target.value) / 100 })} /></label>}
      <button type="button" onClick={() => { onChange?.({ ...appearance, guides: guides.filter(({ id }) => id !== selectedGuideId) }); setSelectedGuideId(null); }}>Apagar</button>
      <button type="button" aria-label="Fechar opções da marcação" onClick={() => { setSelectedGuideId(null); setTool('select'); }}>Concluir</button>
    </div>}</> : null;
  return { click, pointerDown, pointerMove, pointerUp, pointerCancel, pointerLeave, overlay, hint, pickPointColor, tool };
}
