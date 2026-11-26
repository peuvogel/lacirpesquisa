import { useState } from 'react';
import { suggestFigureGuide } from './guideGeometry';
import type { StatisticalFigure } from './statisticalFigures';
import { ChevronDown, Plus, Trash2 } from 'lucide-react';
import { ColorPicker } from '@/components/ui/ColorPicker';
import { ChartNumberControl } from './ChartNumberControl';
import { applyFigureAppearance, type FigureAppearance, type FigureGuide } from './figureAppearance';
import { guideCoordinate } from './figureGuides';

import { SelectMenu } from '@/components/ui/select-menu';
export function FigureGuidesEditor({ value, onChange, figure, onDraw }: { value: FigureAppearance; onChange: (value: FigureAppearance) => void; figure?: StatisticalFigure; onDraw?: (kind: 'line' | 'band', axis: 'x' | 'y') => void }) {
  const [notice, setNotice] = useState('');
  const [draft, setDraft] = useState<FigureGuide | null>(null);
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [inputMode, setInputMode] = useState<'value' | 'graph'>('value');
  const renderedFigure = figure ? applyFigureAppearance(figure, value) : undefined;
  const add = (kind: FigureGuide['kind']) => {
    const seed: FigureGuide = { id: crypto.randomUUID(), label: kind === 'line' ? 'Referência' : 'Intervalo de referência', kind, axis: 'y', from: '0', to: kind === 'band' ? '10' : undefined, color: kind === 'line' ? '#775DD0' : '#FEB019', opacity: .15, dashed: true };
    const guide = renderedFigure ? suggestFigureGuide(renderedFigure, value.guides ?? [], seed) : seed;
    if (guide) { setNotice(''); setDraft(guide); }
    else setNotice('Não há espaço livre neste eixo. Ajuste ou remova uma faixa antes de adicionar outra.');
  };
  const guides = value.guides ?? [];
  const save = (next: FigureGuide[]) => onChange({ ...value, guides: next });
  const patch = (index: number, changes: Partial<FigureGuide>) => save(guides.map((guide, i) => i === index ? { ...guide, ...changes } : guide));
  const coordinate = (guide: FigureGuide, raw: string) => renderedFigure ? guideCoordinate(renderedFigure, guide, raw) : raw.trim() || undefined;
  const draftFrom = draft ? coordinate(draft, draft.from) : undefined;
  const draftTo = draft?.kind === 'band' ? coordinate(draft, draft.to ?? '') : undefined;
  const duplicate = !!draft && draft.kind === 'line' && guides.some((guide) => guide.kind === 'line' && guide.axis === draft.axis && coordinate(guide, guide.from) === draftFrom);
  const canInsert = !!draft && draftFrom !== undefined && (draft.kind === 'line' || draftTo !== undefined && draftTo !== draftFrom) && !duplicate;
  const insert = () => {
    if (!draft || !canInsert) return;
    save([...guides, draft]); setExpandedId(draft.id); setDraft(null); setNotice('');
  };
  return <fieldset className="lacir-guide-editor">
    <legend>Linhas e faixas de referência</legend>
    <p>Adicione pelo valor exato ou use as ferramentas abaixo da prévia para desenhar e arrastar no gráfico.</p>
    <div className="lacir-guide-editor__add">{(['line', 'band'] as const).map((kind) => <button key={kind} type="button" aria-expanded={draft?.kind === kind} onClick={() => add(kind)}><Plus size={14} />{kind === 'line' ? 'Adicionar linha' : 'Adicionar faixa'}</button>)}</div>
    {draft && <div className="lacir-guide-editor__draft" role="group" aria-label={draft.kind === 'line' ? 'Nova linha de referência' : 'Nova faixa de referência'}>
      <p>{draft.kind === 'line' ? 'Nova linha' : 'Nova faixa'}</p>
      {onDraw && <div className="mn-chart-mode" role="group" aria-label="Modo de inserir marcação"><button type="button" aria-pressed={inputMode === 'value'} onClick={() => setInputMode('value')}>Pelo valor</button><button type="button" aria-pressed={inputMode === 'graph'} onClick={() => setInputMode('graph')}>No gráfico</button></div>}
      <label>Direção<SelectMenu aria-label="Direção da nova marcação" value={draft.axis} onChange={(event) => {
        const axis = event.target.value as 'x' | 'y';
        const next = { ...draft, axis };
        setDraft(renderedFigure ? suggestFigureGuide(renderedFigure, guides, next, axis) ?? next : next);
      }}><option value="y">Horizontal · eixo Y</option><option value="x">Vertical · eixo X</option></SelectMenu></label>
      {inputMode === 'value' ? <><div className="lacir-guide-editor__row">
        <label>{draft.kind === 'line' ? 'Valor no eixo' : 'De'}<input autoFocus type="text" aria-label={draft.kind === 'line' ? 'Valor da nova linha' : 'Início da nova faixa'} value={draft.from} onChange={(event) => setDraft({ ...draft, from: event.target.value })} onKeyDown={(event) => { if (event.key === 'Enter') { event.preventDefault(); insert(); } }} /></label>
        {draft.kind === 'band' && <label>Até<input type="text" aria-label="Fim da nova faixa" value={draft.to ?? ''} onChange={(event) => setDraft({ ...draft, to: event.target.value })} /></label>}
      </div>
      {duplicate && <p role="status">Já existe uma linha nesse valor.</p>}
      {draftFrom === undefined && <p role="status">Informe um número ou uma categoria existente nesse eixo.</p>}
      </> : <p className="lacir-guide-editor__draw-help">{draft.kind === 'line' ? 'Veja a coordenada ao mover o cursor e clique na posição desejada.' : 'Clique no início e no fim da faixa ou arraste entre os limites. As coordenadas aparecem na prévia.'}</p>}
      <div className="lacir-guide-editor__draft-actions"><button type="button" onClick={() => setDraft(null)}>Cancelar</button><button type="button" disabled={inputMode === 'value' && !canInsert} onClick={inputMode === 'value' ? insert : () => { onDraw?.(draft.kind, draft.axis); setDraft(null); }}>{inputMode === 'graph' ? 'Posicionar na prévia' : draft.kind === 'line' ? 'Inserir linha' : 'Inserir faixa'}</button></div>
    </div>}
    {!guides.length && !draft && <p className="lacir-guide-editor__empty">Nenhuma marcação adicionada.</p>}
    {guides.map((guide, index) => <details key={guide.id} open={expandedId === guide.id} className="lacir-guide-editor__item">
      <summary onClick={(event) => { event.preventDefault(); setExpandedId(expandedId === guide.id ? null : guide.id); }}><i style={{ background: guide.color }} /><span>{guide.label || (guide.kind === 'line' ? 'Linha' : 'Faixa')}<small>{guide.axis === 'y' ? 'Horizontal' : 'Vertical'} · {guide.from}{guide.kind === 'band' ? ` a ${guide.to ?? ''}` : ''}</small></span><ChevronDown size={14} aria-hidden /></summary>
      <div className="lacir-guide-editor__fields">
      <div className="lacir-guide-editor__row"><label>Descrição na legenda<input type="text" aria-label={`Descrição da marcação ${index + 1}`} value={guide.label} onChange={(e) => patch(index, { label: e.target.value })} placeholder="Ex.: limite da literatura" /></label>
        <button type="button" aria-label={`Remover marcação ${index + 1}`} onClick={() => save(guides.filter((_, i) => i !== index))}><Trash2 size={14} /></button></div>
      <div className="lacir-guide-editor__row"><label>Marcação<SelectMenu value={guide.kind} aria-label={`Tipo da marcação ${index + 1}`} onChange={(e) => patch(index, { kind: e.target.value as FigureGuide['kind'] })}><option value="line">Linha</option><option value="band">Faixa de fundo</option></SelectMenu></label>
        <label>Direção<SelectMenu value={guide.axis} aria-label={`Direção da marcação ${index + 1}`} onChange={(e) => patch(index, { axis: e.target.value as 'x' | 'y' })}><option value="y">Horizontal · eixo Y</option><option value="x">Vertical · eixo X</option></SelectMenu></label></div>
      <div className="lacir-guide-editor__row"><label>{guide.kind === 'band' ? 'De' : 'Valor'}<input type="text" inputMode="decimal" aria-label={`Início da marcação ${index + 1}`} value={guide.from} onChange={(e) => patch(index, { from: e.target.value })} /></label>
        {guide.kind === 'band' && <label>Até<input type="text" inputMode="decimal" aria-label={`Fim da marcação ${index + 1}`} value={guide.to ?? ''} onChange={(e) => patch(index, { to: e.target.value })} /></label>}
        <div className="flex flex-1 flex-col gap-[5px] text-[10px] text-muted-foreground">
          <span>Cor</span>
          <ColorPicker
            triggerVariant="bar"
            ariaLabel={`Cor da marcação ${index + 1}`}
            color={guide.color}
            onChange={(hex) => patch(index, { color: hex })}
          />
        </div>
      </div>
      {guide.kind === 'line' ? <label>Traçado<SelectMenu value={guide.dashed ? 'dashed' : 'solid'} aria-label={`Traçado da marcação ${index + 1}`} onChange={(e) => patch(index, { dashed: e.target.value === 'dashed' })}><option value="dashed">Tracejado</option><option value="solid">Contínuo</option></SelectMenu></label>
        : (
          <ChartNumberControl
            label="Opacidade"
            min={0}
            max={100}
            step={5}
            unit="%"
            value={Math.round(guide.opacity * 100)}
            onChange={(opacity) => patch(index, { opacity: opacity / 100 })}
          />
        )}
      </div>
    </details>)}
    {notice && <p role="status">{notice}</p>}
  </fieldset>;
}
