import { useMemo, useRef, useState } from 'react';
import { GitBranch, Plus, Trash2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { downloadText } from '@/features/advanced-analysis/exportRun';
import type { AnalysisRun } from '@/features/advanced-analysis/recipe';
import {
  checkFlow, emptyFlow, FLOW_FONT, FLOW_PALETTES, FLOW_SIZES, flowFromRun, layoutFlow, mapNode, newExclusion, newNode, parseFlow,
  removeNode, toGraceFlow, type FlowNode, type FlowPaletteId, type LaidNode, type StudyFlow,
} from './studyFlow';

import { SelectMenu } from '@/components/ui/select-menu';
const fmt = (value: number | null) => value === null ? '?' : value.toLocaleString('pt-BR');
const field = 'min-w-0 w-full rounded-md border border-border bg-background px-2.5 py-1.5 text-sm text-foreground focus-visible:outline-2 focus-visible:outline-ring';

/** Fluxograma em SVG puro, no padrão de figuras científicas (caixas retas, setas sólidas, exclusões tracejadas). */
export function StudyFlowDiagram({ flow, svgRef }: { flow: StudyFlow; svgRef?: React.Ref<SVGSVGElement> }) {
  const layout = useMemo(() => layoutFlow(flow), [flow]);
  const palette = FLOW_PALETTES[flow.palette];
  const marker = `flow-arrow-${flow.palette}`;
  const nodes: LaidNode[] = [];
  const collect = (node: LaidNode) => { nodes.push(node); node.children.forEach(collect); };
  collect(layout.root);
  const line = { stroke: palette.stroke, strokeWidth: 1.3, fill: 'none' } as const;

  return <svg ref={svgRef} viewBox={`0 0 ${layout.width} ${layout.height}`} width="100%" role="img" xmlns="http://www.w3.org/2000/svg"
    aria-label={`Fluxograma do estudo. ${nodes.map((node) => `${node.title.join(' ')} n = ${fmt(node.n)}`).join('; ')}`}
    style={{ maxWidth: layout.width, background: '#ffffff' }} fontFamily={FLOW_FONT}>
    <defs>
      <marker id={marker} viewBox="0 0 10 10" refX={9.5} refY={5} markerWidth={8} markerHeight={8} orient="auto-start-reverse">
        <path d="M0,1 L10,5 L0,9 z" fill={palette.stroke} />
      </marker>
    </defs>
    <rect width={layout.width} height={layout.height} fill="#ffffff" />
    {layout.titleLines.map((text, i) => <text key={i} x={layout.width / 2} y={28 + 18 + i * 24} textAnchor="middle" fontSize={17} fontWeight={700} fill={palette.ink}>{text}</text>)}
    {nodes.map((node) => {
      const left = node.cx - node.w / 2;
      const bottom = node.y + node.h;
      const midY = node.y + node.h / 2;
      return <g key={node.id}>
        {/* Conexões até os ramos */}
        {node.link === 'single' && <line x1={node.cx} y1={bottom} x2={node.children[0]!.cx} y2={node.children[0]!.y - 1} {...line} markerEnd={`url(#${marker})`} />}
        {node.link === 'sides' && node.children.map((child, i) => {
          const sideX = i === 0 ? left : left + node.w;
          return <g key={child.id}>
            <line x1={sideX} y1={midY - 6} x2={sideX} y2={midY + 6} {...line} />
            <path d={`M${sideX},${midY} H${child.cx} V${child.y - 1}`} {...line} markerEnd={`url(#${marker})`} />
          </g>;
        })}
        {node.link === 'bus' && node.busY !== undefined && <g>
          <line x1={node.cx} y1={bottom} x2={node.cx} y2={node.busY} {...line} />
          <line x1={node.children[0]!.cx} y1={node.busY} x2={node.children.at(-1)!.cx} y2={node.busY} {...line} />
          {node.children.map((child) => <line key={child.id} x1={child.cx} y1={node.busY} x2={child.cx} y2={child.y - 1} {...line} markerEnd={`url(#${marker})`} />)}
        </g>}
        {node.link === 'none' && node.exclusions.length > 0 && <line x1={node.cx} y1={bottom} x2={node.cx} y2={node.exclusions.at(-1)!.lineY} {...line} />}
        {/* Exclusões: caixa menor à direita, ligada por linha tracejada */}
        {node.exclusions.map((excl, i) => <g key={i}>
          <line x1={node.cx} y1={excl.lineY} x2={excl.x} y2={excl.lineY} stroke={palette.stroke} strokeWidth={1.1} strokeDasharray="4 3" />
          <rect x={excl.x} y={excl.y} width={excl.w} height={excl.h} fill="#ffffff" stroke={palette.excludeStroke} strokeWidth={1} />
          {excl.lines.map((text, j) => <text key={j} x={excl.x + excl.w / 2} y={excl.y + 16 + j * 13} textAnchor="middle" fontSize={FLOW_SIZES.exclusion} fontWeight={700} fill={palette.ink}>{text}</text>)}
          <text x={excl.x + excl.w / 2} y={excl.y + 16 + excl.lines.length * 13 + 1} textAnchor="middle" fontSize={10} fill={palette.muted}>(n = {fmt(excl.n)})</text>
        </g>)}
        {/* Caixa da etapa */}
        <rect x={left} y={node.y} width={node.w} height={node.h} fill={palette.fill} stroke={palette.stroke} strokeWidth={1.4} />
        {node.title.map((text, i) => <text key={i} x={node.cx} y={node.y + 22 + i * 17} textAnchor="middle" fontSize={FLOW_SIZES.title} fontWeight={700} fill={palette.ink}>{text}</text>)}
        {node.detail.map((text, i) => <text key={`d${i}`} x={node.cx} y={node.y + 22 + node.title.length * 17 + i * 14} textAnchor="middle" fontSize={11} fill={palette.muted}>{text}</text>)}
        <text x={node.cx} y={node.y + 22 + node.title.length * 17 + node.detail.length * 14 + 2} textAnchor="middle" fontSize={12.5} fill={palette.ink}>(n = {fmt(node.n)})</text>
      </g>;
    })}
    {layout.noteLines.map((text, i) => <text key={i} x={28} y={layout.height - 28 - (layout.noteLines.length - 1 - i) * 14} fontSize={10.5} fontStyle="italic" fill={palette.muted}>{text}</text>)}
  </svg>;
}

async function svgToPng(svg: SVGSVGElement, filename: string) {
  const xml = new XMLSerializer().serializeToString(svg);
  const url = URL.createObjectURL(new Blob([xml], { type: 'image/svg+xml;charset=utf-8' }));
  try {
    const image = new Image();
    await new Promise<void>((resolve, reject) => { image.onload = () => resolve(); image.onerror = () => reject(new Error('Não foi possível preparar a imagem.')); image.src = url; });
    const box = svg.viewBox.baseVal;
    const canvas = document.createElement('canvas');
    canvas.width = box.width * 3; canvas.height = box.height * 3;
    const context = canvas.getContext('2d');
    if (!context) throw new Error('O navegador não disponibilizou a exportação da imagem.');
    context.fillStyle = '#ffffff'; context.fillRect(0, 0, canvas.width, canvas.height);
    context.drawImage(image, 0, 0, canvas.width, canvas.height);
    const blob = await new Promise<Blob>((resolve, reject) => canvas.toBlob((value) => value ? resolve(value) : reject(new Error('Falha ao criar o PNG.')), 'image/png'));
    const link = document.createElement('a');
    link.download = filename; link.href = URL.createObjectURL(blob); link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 1000);
  } finally { URL.revokeObjectURL(url); }
}

function NumberInput({ value, onChange, label }: { value: number | null; onChange: (value: number | null) => void; label: string }) {
  return <input aria-label={label} className={`${field} w-28 shrink-0 tabular-nums`} inputMode="numeric" placeholder="n"
    value={value === null ? '' : String(value)}
    onChange={(event) => { const raw = event.currentTarget.value.replace(/[^\d]/g, ''); onChange(raw ? Number(raw) : null); }} />;
}

function NodeEditor({ node, depth, path, isRoot, onUpdate, onRemove }: {
  node: FlowNode; depth: number; path: string; isRoot: boolean;
  onUpdate: (id: string, fn: (node: FlowNode) => FlowNode) => void; onRemove: (id: string) => void;
}) {
  const set = (patch: Partial<FlowNode>) => onUpdate(node.id, (current) => ({ ...current, ...patch }));
  return <div className="space-y-2" style={{ marginLeft: depth ? 14 : 0 }}>
    <div className={`space-y-1.5 rounded-lg border p-2.5 ${depth ? 'border-border/60' : 'border-border'}`}>
      <div className="flex items-center gap-1.5">
        <span className="w-8 shrink-0 text-xs font-semibold text-muted-foreground tabular-nums">{path}</span>
        <input aria-label={`Título da etapa ${path}`} className={`${field} font-medium`} value={node.title} onChange={(event) => set({ title: event.currentTarget.value })} />
        <NumberInput label={`n da etapa ${path}`} value={node.n} onChange={(n) => set({ n })} />
        {!isRoot && <Button type="button" size="icon" variant="ghost" aria-label={`Remover etapa ${path}`} onClick={() => onRemove(node.id)}><Trash2 className="size-4" aria-hidden /></Button>}
      </div>
      <input aria-label={`Detalhe da etapa ${path}`} placeholder="Detalhe opcional (fonte, período, critério)" className={`${field} text-xs`} value={node.detail}
        onChange={(event) => set({ detail: event.currentTarget.value })} />
      {node.exclusions.map((item, i) => <div key={item.id} className="flex items-center gap-1.5 pl-8">
        <span className="shrink-0 text-xs text-muted-foreground" aria-hidden>┄</span>
        <input aria-label={`Exclusão ${i + 1} da etapa ${path}`} className={`${field} text-xs`} value={item.reason}
          onChange={(event) => set({ exclusions: node.exclusions.map((entry) => entry.id === item.id ? { ...entry, reason: event.currentTarget.value } : entry) })} />
        <NumberInput label={`n da exclusão ${i + 1} da etapa ${path}`} value={item.n}
          onChange={(n) => set({ exclusions: node.exclusions.map((entry) => entry.id === item.id ? { ...entry, n } : entry) })} />
        <Button type="button" size="icon" variant="ghost" aria-label={`Remover exclusão ${i + 1} da etapa ${path}`}
          onClick={() => set({ exclusions: node.exclusions.filter(({ id }) => id !== item.id) })}><Trash2 className="size-4" aria-hidden /></Button>
      </div>)}
      <div className="flex flex-wrap gap-1 pl-8">
        {node.exclusions.length < 8 && <Button type="button" size="sm" variant="ghost" onClick={() => set({ exclusions: [...node.exclusions, newExclusion()] })}><Plus className="size-3.5" aria-hidden />Exclusão</Button>}
        {node.children.length < 6 && <Button type="button" size="sm" variant="ghost" onClick={() => set({ children: [...node.children, newNode()] })}><Plus className="size-3.5" aria-hidden />{node.children.length ? 'Ramo' : 'Etapa abaixo'}</Button>}
        {!node.children.length && <Button type="button" size="sm" variant="ghost" onClick={() => set({ children: [newNode('Grupo A'), newNode('Grupo B')] })}><GitBranch className="size-3.5" aria-hidden />Dividir em grupos</Button>}
      </div>
    </div>
    {node.children.map((child, i) => <NodeEditor key={child.id} node={child} depth={depth + 1} path={`${path}.${i + 1}`} isRoot={false} onUpdate={onUpdate} onRemove={onRemove} />)}
  </div>;
}

/** Fluxograma preenchido automaticamente com a atrição real da análise e totalmente editável. */
export function StudyFlowBuilder({ run }: { run?: AnalysisRun }) {
  const [flow, setFlow] = useState<StudyFlow>(() => run ? flowFromRun(run) : emptyFlow());
  const [importError, setImportError] = useState('');
  const svgRef = useRef<SVGSVGElement | null>(null);
  const fileRef = useRef<HTMLInputElement | null>(null);
  const issues = useMemo(() => checkFlow(flow), [flow]);
  const update = (patch: Partial<StudyFlow>) => setFlow((current) => ({ ...current, ...patch }));
  const slug = 'lacir-fluxograma';

  return <div className="space-y-4">
    <div className="flex flex-wrap items-center gap-2">
      {run && <Button type="button" size="sm" variant="secondary" onClick={() => setFlow(flowFromRun(run))}>Recalcular com os dados da análise</Button>}
      <Button type="button" size="sm" variant="outline" onClick={() => setFlow(emptyFlow())}>Começar em branco</Button>
      <SelectMenu aria-label="Estilo do fluxograma" className={`${field} w-56`} value={flow.palette} onChange={(event) => update({ palette: event.currentTarget.value as FlowPaletteId })}>
        {(Object.keys(FLOW_PALETTES) as FlowPaletteId[]).map((id) => <option key={id} value={id}>{FLOW_PALETTES[id].label}</option>)}
      </SelectMenu>
      <Button type="button" size="sm" variant="outline" onClick={() => { if (svgRef.current) void svgToPng(svgRef.current, `${slug}.png`); }}>PNG</Button>
      <Button type="button" size="sm" variant="outline" onClick={() => { if (svgRef.current) downloadText(`${slug}.svg`, new XMLSerializer().serializeToString(svgRef.current), 'image/svg+xml;charset=utf-8'); }}>SVG</Button>
      <Button type="button" size="sm" variant="outline" onClick={() => downloadText(`${slug}.json`, JSON.stringify(flow, null, 2), 'application/json')}>Salvar JSON</Button>
      <Button type="button" size="sm" variant="outline" onClick={() => downloadText(`${slug}-poster.json`, JSON.stringify({ flow: toGraceFlow(flow) }, null, 2), 'application/json')}>JSON do pôster</Button>
      <Button type="button" size="sm" variant="ghost" onClick={() => fileRef.current?.click()}>Abrir JSON</Button>
      <input ref={fileRef} type="file" accept=".json" className="hidden" aria-label="Abrir fluxograma salvo" onChange={async (event) => {
        const file = event.currentTarget.files?.[0];
        event.currentTarget.value = '';
        if (!file) return;
        try { setFlow(parseFlow(await file.text())); setImportError(''); }
        catch (error) { setImportError(error instanceof Error ? error.message : 'Arquivo inválido.'); }
      }} />
    </div>
    {run && <p className="text-xs text-muted-foreground">As contagens vêm da base importada: cada exclusão corresponde a um filtro da análise ou a uma variável sem informação, na ordem em que foram aplicados. Edite títulos e acrescente ramos livremente.</p>}
    {importError && <p role="alert" className="text-sm text-destructive">{importError}</p>}
    {issues.length > 0 && <ul className="list-disc space-y-1 rounded-md border border-amber-500/30 bg-amber-500/10 py-2 pl-7 pr-3 text-sm" aria-label="Conferência das contagens">
      {issues.map(({ message }) => <li key={message}>{message}</li>)}
    </ul>}
    <div className="min-w-0 overflow-x-auto rounded-xl border border-border/70 bg-white p-3">
      <StudyFlowDiagram flow={flow} svgRef={svgRef} />
    </div>
    <details className="rounded-xl border border-border/70 p-3" open>
      <summary className="cursor-pointer text-sm font-semibold">Editar etapas, exclusões e ramos</summary>
      <div className="mt-3 space-y-3">
        <div className="grid gap-2 sm:grid-cols-2">
          <label className="space-y-1 text-sm"><span className="font-medium">Título (opcional)</span>
            <input className={field} value={flow.title} onChange={(event) => update({ title: event.currentTarget.value })} /></label>
          <label className="space-y-1 text-sm"><span className="font-medium">Nota de rodapé (opcional)</span>
            <input className={field} value={flow.note} onChange={(event) => update({ note: event.currentTarget.value })} /></label>
        </div>
        <NodeEditor node={flow.root} depth={0} path="1" isRoot
          onUpdate={(id, fn) => setFlow((current) => ({ ...current, root: mapNode(current.root, id, fn) }))}
          onRemove={(id) => setFlow((current) => ({ ...current, root: removeNode(current.root, id) }))} />
      </div>
    </details>
  </div>;
}
