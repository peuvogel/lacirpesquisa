/**
 * Fluxograma de seleção do estudo (PRISMA/STROBE) em árvore: cada etapa tem um n, exclusões
 * justificadas (caixas laterais tracejadas) e pode se dividir em grupos, que por sua vez podem ter
 * exclusões e novas divisões. O preenchimento automático usa a atrição registrada pelo motor.
 */
import type { AnalysisRun } from '@/features/advanced-analysis/recipe';
import type { RowFilter } from '@/features/advanced-analysis/rowFilter';
import type { CollectionMetadata } from '@/features/variables/types';

export type FlowPaletteId = 'classico' | 'lacir' | 'azul';
export interface FlowExclusion { id: string; reason: string; n: number | null }
export interface FlowNode { id: string; title: string; detail: string; n: number | null; exclusions: FlowExclusion[]; children: FlowNode[] }
export interface StudyFlow { version: 2; title: string; root: FlowNode; note: string; palette: FlowPaletteId }

export interface FlowPalette { label: string; stroke: string; ink: string; muted: string; fill: string; excludeStroke: string }
export const FLOW_PALETTES: Record<FlowPaletteId, FlowPalette> = {
  classico: { label: 'Clássico (preto e branco)', stroke: '#1f2937', ink: '#111827', muted: '#374151', fill: '#ffffff', excludeStroke: '#1f2937' },
  lacir: { label: 'LACIR (verde-azulado)', stroke: '#0f766e', ink: '#0f172a', muted: '#334155', fill: '#ffffff', excludeStroke: '#94a3b8' },
  azul: { label: 'Azul', stroke: '#1d4ed8', ink: '#0f172a', muted: '#334155', fill: '#ffffff', excludeStroke: '#94a3b8' },
};

let counter = 0;
export const flowId = (prefix = 'n') => `${prefix}-${Date.now().toString(36)}-${(counter += 1).toString(36)}`;
export const newNode = (title = 'Nova etapa', n: number | null = null): FlowNode => ({ id: flowId(), title, detail: '', n, exclusions: [], children: [] });
export const newExclusion = (reason = 'Excluídos por', n: number | null = null): FlowExclusion => ({ id: flowId('x'), reason, n });

export function emptyFlow(): StudyFlow {
  const root = newNode('Registros identificados na fonte de dados');
  root.exclusions.push(newExclusion('Excluídos por critério de inclusão'));
  root.children.push(newNode('Amostra analítica final'));
  return { version: 2, title: '', root, note: '', palette: 'classico' };
}

const fmt = (value: number) => value.toLocaleString('pt-BR');

export function describeFilter(filter: RowFilter): string {
  if ('equals' in filter) return `${filter.column} = ${filter.equals}`;
  if ('oneOf' in filter) return `${filter.column} ∈ {${filter.oneOf.slice(0, 6).join(', ')}${filter.oneOf.length > 6 ? ', …' : ''}}`;
  if ('greaterThan' in filter) return `${filter.column} > ${filter.greaterThan}`;
  if ('atLeast' in filter) return `${filter.column} ≥ ${filter.atLeast}`;
  return `${filter.column} ≤ ${filter.atMost}`;
}

/**
 * Monta a árvore com as contagens reais da execução: registros lidos, exclusões por filtro (na ordem),
 * exclusões por variável sem informação, perdas do procedimento e grupos da exposição com o desfecho.
 */
export function flowFromRun(run: AnalysisRun): StudyFlow {
  const { cohort, recipe } = run;
  const read = cohort.imported + cohort.empty;
  const eligible = cohort.imported - cohort.filtered;
  const joins: NonNullable<AnalysisRun['join']>[] = [];
  for (let audit = run.join; audit; audit = audit.previous) joins.unshift(audit);
  const sourceDetail = joins.length
    ? `${joins[0]!.left.name} cruzada com ${joins.map((audit) => `${audit.right.name} (${fmt(audit.matched)} correspondências)`).join(' e ')}`
    : `${run.dataName}${recipe.sheet ? ` · aba ${recipe.sheet}` : ''}`;
  const root: FlowNode = { ...newNode('Registros importados da base de dados', read), detail: sourceDetail };
  if (cohort.empty) root.exclusions.push(newExclusion('Excluídos por linha vazia', cohort.empty));
  const attrition = cohort.attrition;
  const filterTotal = attrition?.filters.reduce((sum, value) => sum + value, 0) ?? 0;
  const prefiltered = cohort.filtered - filterTotal;
  if (prefiltered > 0) root.exclusions.push(newExclusion('Excluídos pelo filtro aplicado na leitura do arquivo', prefiltered));
  if (attrition) {
    attrition.filters.forEach((excluded, index) => {
      const filter = recipe.filters[index];
      if (excluded && filter) root.exclusions.push(newExclusion(`Excluídos por não atender ao critério ${describeFilter(filter)}`, excluded));
    });
  } else if (cohort.filtered) {
    root.exclusions.push(newExclusion(`Excluídos pelos critérios de inclusão${recipe.filters.length ? ` (${recipe.filters.map(describeFilter).join('; ')})` : ''}`, cohort.filtered));
  }
  const eligibleNode = newNode(recipe.filters.length ? 'Registros elegíveis' : 'Registros com dados', eligible);
  if (attrition?.missing.length) {
    attrition.missing.forEach(({ column, excluded }) => eligibleNode.exclusions.push(newExclusion(`Excluídos por ausência de informação em ${column}`, excluded)));
  } else if (cohort.missing) {
    eligibleNode.exclusions.push(newExclusion('Excluídos por ausência de informação nas variáveis da análise', cohort.missing));
  }
  if (cohort.excludedFixedEffects) eligibleNode.exclusions.push(newExclusion('Excluídos por ausência de variação nos efeitos fixos', cohort.excludedFixedEffects));
  if (cohort.excludedWithStrata) eligibleNode.exclusions.push(newExclusion('Excluídos por estrato incompleto', cohort.excludedWithStrata));
  if (cohort.excludedSpatial) eligibleNode.exclusions.push(newExclusion('Excluídos por ausência na vizinhança espacial', cohort.excludedSpatial));
  if (cohort.excludedMatching) eligibleNode.exclusions.push(newExclusion('Excluídos por ausência de par no pareamento', cohort.excludedMatching));
  const accounted = eligibleNode.exclusions.reduce((sum, { n }) => sum + (n ?? 0), 0);
  const residual = eligible - accounted - cohort.analyzed;
  if (residual > 0) eligibleNode.exclusions.push(newExclusion('Excluídos pelo procedimento estatístico', residual));

  const final = newNode('Amostra analítica final', cohort.analyzed);
  if (cohort.events !== null && recipe.outcome) final.detail = `${fmt(cohort.events)} com ${recipe.outcome}${recipe.eventValue ? ` = ${recipe.eventValue}` : ''}`;
  const sizes = run.figures?.find(({ figure_id }) => figure_id === 'group-size');
  const outcome = run.figures?.find(({ figure_id }) => figure_id === 'group-outcome');
  const groupData = sizes?.series[0]?.data ?? [];
  if (groupData.length >= 2 && groupData.length <= 6) {
    final.children = groupData.map((point) => {
      const child = newNode(`${sizes?.xLabel ? `${sizes.xLabel}: ` : ''}${String(point.x)}`, typeof point.y === 'number' ? point.y : null);
      const measure = outcome?.series[0]?.data.find(({ x }) => x === point.x)?.y;
      if (typeof measure === 'number' && outcome) child.detail = `${outcome.yLabel}: ${measure.toLocaleString('pt-BR', { maximumFractionDigits: 1 })}`;
      return child;
    });
  }
  // Encadeia só as etapas que de fato removem registros; a primeira etapa mantida carrega a origem dos dados.
  const chain = [root, ...(eligibleNode.exclusions.length ? [eligibleNode] : []), final]
    .filter((node, index, all) => index === all.length - 1 || node.exclusions.length > 0);
  if (chain[0] !== root) chain[0] = { ...chain[0]!, detail: [sourceDetail, chain[0]!.detail].filter(Boolean).join(' · ') };
  for (let i = chain.length - 2; i >= 0; i -= 1) chain[i] = { ...chain[i]!, children: [chain[i + 1]!] };
  const top = chain[0]!;
  if (run.collection) {
    const extraction = extractionChain(run.collection, top);
    return {
      version: 2, title: '', root: extraction, palette: 'classico',
      note: `Etapas de extração registradas pelo Coletor de variáveis LACIR (${run.collection.gerado_em.slice(0, 10)}) seguidas da atrição da análise (${new Date(run.executedAt).toLocaleDateString('pt-BR')}). Confira sistema, competências e códigos de cada etapa antes de publicar.`,
    };
  }
  return {
    version: 2, title: '', root: top, palette: 'classico',
    note: `Contagens geradas pelo Bioestatística LACIR em ${new Date(run.executedAt).toLocaleDateString('pt-BR')}. Informe sistema, competências e códigos (CID/SIGTAP) de cada etapa antes de publicar.`,
  };
}

/**
 * Etapas da coleta (aba `fluxo`): caixa raiz com as fontes e seus n, exclusões de território, recortes
 * CID/SIGTAP, período e deduplicação como caixas laterais, e a coorte extraída ligada à atrição da análise.
 */
function extractionChain(collection: CollectionMetadata, analysis: FlowNode): FlowNode {
  const steps = collection.fluxo.filter((step) => step.fonte !== 'Saída');
  const sources = [...new Set(steps.map((step) => step.fonte))];
  const readBySource = sources.map((fonte) => {
    const first = steps.find((step) => step.fonte === fonte && step.n_antes === null && step.n_depois !== null);
    return { fonte, n: first?.n_depois ?? null, etapa: first?.etapa ?? '' };
  }).filter(({ n }) => n !== null);
  const total = readBySource.reduce((sum, { n }) => sum + (n ?? 0), 0);
  const root: FlowNode = {
    ...newNode('Registros identificados nas fontes de dados', readBySource.length ? total : null),
    detail: readBySource.map(({ fonte, n, etapa }) => `${fonte}: n = ${fmt(n!)}${etapa ? ` (${etapa.replace(/^.*?\(/, '').replace(/\)$/, '')})` : ''}`).join(' · '),
  };
  for (const step of steps) {
    if (step.excluidos && step.excluidos > 0) root.exclusions.push(newExclusion(`${step.fonte} — ${step.etapa}: ${step.motivo || 'excluídos'}`, step.excluidos));
  }
  const finals = sources.map((fonte) => {
    const withAfter = steps.filter((step) => step.fonte === fonte && step.n_depois !== null);
    return withAfter[withAfter.length - 1]?.n_depois ?? null;
  }).filter((n): n is number => n !== null);
  const ctx = collection.contexto;
  const extracted: FlowNode = {
    ...newNode('Registros extraídos para a base de análise', finals.length ? finals.reduce((a, b) => a + b, 0) : null),
    detail: [ctx.territorio_rotulo ? `${ctx.territorio_rotulo} (${fmt(ctx.municipios_n)} municípios, ${ctx.referencia})` : '',
      ctx.periodo_inicio ? `${ctx.periodo_inicio} a ${ctx.periodo_fim}` : '',
      ctx.cids.length ? `CID-10 ${ctx.cids.map(({ codigo }) => codigo).join(', ')}` : '',
      ctx.procedimentos.length ? `SIGTAP ${ctx.procedimentos.length} procedimento(s)` : ''].filter(Boolean).join(' · '),
    children: [{ ...analysis, detail: [analysis.detail, `unidade: ${ctx.unidade_analise}`].filter(Boolean).join(' · ') }],
  };
  return { ...root, children: [extracted] };
}

/* ───────────── edição imutável ───────────── */
export function mapNode(node: FlowNode, id: string, fn: (node: FlowNode) => FlowNode): FlowNode {
  if (node.id === id) return fn(node);
  return { ...node, children: node.children.map((child) => mapNode(child, id, fn)) };
}
export function removeNode(node: FlowNode, id: string): FlowNode {
  return { ...node, children: node.children.filter((child) => child.id !== id).map((child) => removeNode(child, id)) };
}
export function walk(node: FlowNode, visit: (node: FlowNode, depth: number) => void, depth = 0) {
  visit(node, depth);
  node.children.forEach((child) => walk(child, visit, depth + 1));
}

export interface FlowIssue { message: string }
/** Para cada etapa: n − exclusões deve ser igual à soma dos ramos seguintes. */
export function checkFlow(flow: StudyFlow): FlowIssue[] {
  const issues: FlowIssue[] = [];
  walk(flow.root, (node) => {
    if (!node.children.length || node.n === null) return;
    if (node.exclusions.some(({ n }) => n === null) || node.children.some(({ n }) => n === null)) return;
    const remaining = node.n - node.exclusions.reduce((sum, { n }) => sum + (n ?? 0), 0);
    const next = node.children.reduce((sum, { n }) => sum + (n ?? 0), 0);
    if (remaining !== next) {
      issues.push({ message: `“${node.title}”: ${fmt(node.n)} menos ${fmt(node.n - remaining)} excluídos dá ${fmt(remaining)}, mas ${node.children.length > 1 ? 'os ramos seguintes somam' : 'a etapa seguinte informa'} ${fmt(next)}.` });
    }
  });
  return issues;
}

/** Formato `flow` do pôster GRACE: caminho principal (primeiro ramo) com as divisões resumidas. */
export function toGraceFlow(flow: StudyFlow) {
  const steps: Array<Record<string, unknown>> = [];
  let node: FlowNode | undefined = flow.root;
  while (node) {
    const current: FlowNode = node;
    steps.push({
      title: `${current.title}${current.n !== null ? ` (n = ${fmt(current.n)})` : ''}`,
      subtitle: current.children.length > 1 ? current.children.map(({ title, n }) => `${title}: ${n === null ? '?' : fmt(n)}`).join(' | ') : current.detail,
      ...(current.exclusions.length ? { excluded_label: current.exclusions.map(({ reason, n }) => `−${n === null ? '?' : fmt(n)} ${reason}`).join(' · ') } : {}),
      ...(current.children.length !== 1 ? { highlight: true } : {}),
      tip: current.detail,
    });
    node = current.children.length === 1 ? current.children[0] : undefined;
  }
  return { aria_label: flow.title || 'Fluxograma de seleção do estudo', steps };
}

export function parseFlow(json: string): StudyFlow {
  const data = JSON.parse(json) as Partial<StudyFlow>;
  if (data.version !== 2 || !data.root) throw new Error('Arquivo de fluxograma inválido.');
  const num = (value: unknown) => typeof value === 'number' && Number.isFinite(value) && value >= 0 ? Math.round(value) : null;
  const str = (value: unknown, max = 300) => typeof value === 'string' ? value.slice(0, max) : '';
  let budget = 60;
  const node = (raw: Partial<FlowNode>, depth: number): FlowNode => {
    budget -= 1;
    if (budget < 0 || depth > 8) throw new Error('O fluxograma excede 60 etapas ou 8 níveis.');
    return {
      id: flowId(), title: str(raw.title), detail: str(raw.detail), n: num(raw.n),
      exclusions: (Array.isArray(raw.exclusions) ? raw.exclusions : []).slice(0, 8).map((item) => ({ id: flowId('x'), reason: str(item.reason), n: num(item.n) })),
      children: (Array.isArray(raw.children) ? raw.children : []).slice(0, 6).map((child) => node(child, depth + 1)),
    };
  };
  return { version: 2, title: str(data.title, 200), note: str(data.note, 800), root: node(data.root, 0),
    palette: typeof data.palette === 'string' && data.palette in FLOW_PALETTES ? data.palette : 'classico' };
}

/* ───────────── layout em árvore ───────────── */
export const FLOW_FONT = 'Roboto, "Helvetica Neue", Arial, sans-serif';
const MARGIN = 28;
const SIBLING_GAP = 44;
const EXCL_W = 236;
const EXCL_OFFSET = 56;
const TITLE_SIZE = 13.5;
const EXCL_SIZE = 10.5;

export function wrapText(text: string, maxWidth: number, charWidth: number): string[] {
  const max = Math.max(6, Math.floor(maxWidth / charWidth));
  const lines: string[] = [];
  let current = '';
  for (const word of text.trim().split(/\s+/).filter(Boolean)) {
    if (!current) current = word;
    else if ((current + ' ' + word).length <= max) current += ' ' + word;
    else { lines.push(current); current = word; }
    while (current.length > max) { lines.push(current.slice(0, max - 1) + '-'); current = current.slice(max - 1); }
  }
  if (current) lines.push(current);
  return lines;
}

export interface LaidExclusion { x: number; y: number; w: number; h: number; lines: string[]; n: number | null; lineY: number }
export interface LaidNode {
  id: string; cx: number; y: number; w: number; h: number; title: string[]; detail: string[]; n: number | null;
  exclusions: LaidExclusion[];
  /** como os filhos se ligam: seta única, cotovelos laterais (2 ramos) ou barramento (3+ ramos ou com exclusões) */
  link: 'none' | 'single' | 'sides' | 'bus';
  busY?: number;
  trunkEnd?: number;
  children: LaidNode[];
}
export interface FlowLayout { width: number; height: number; titleLines: string[]; root: LaidNode; noteLines: string[]; offsetX: number }

interface Measured { node: FlowNode; w: number; h: number; title: string[]; detail: string[]; excl: Array<{ lines: string[]; h: number }>;
  left: number; right: number; childOffsets: number[]; children: Measured[]; link: LaidNode['link'] }

function measure(node: FlowNode): Measured {
  const longest = Math.max(...wrapText(node.title || ' ', 300, 7.4).map((line) => line.length), node.detail ? Math.min(42, node.detail.length) * 0.9 : 0, 12);
  const w = Math.min(340, Math.max(210, longest * 7.4 + 40));
  const title = wrapText(node.title || ' ', w - 28, 7.4);
  const detail = node.detail ? wrapText(node.detail, w - 28, 6.3) : [];
  const h = 18 + title.length * 17 + detail.length * 14 + 22;
  const excl = node.exclusions.map((item) => {
    const lines = wrapText(item.reason || 'Motivo da exclusão', EXCL_W - 20, 6.1);
    return { lines, h: 14 + lines.length * 13 + 16 };
  });
  const children = node.children.map(measure);
  const link: LaidNode['link'] = !children.length ? 'none' : children.length === 1 ? 'single' : children.length === 2 && !excl.length ? 'sides' : 'bus';
  const ownLeft = w / 2;
  const ownRight = Math.max(w / 2, excl.length ? EXCL_OFFSET + EXCL_W : 0);
  if (!children.length) return { node, w, h, title, detail, excl, left: ownLeft, right: ownRight, childOffsets: [], children, link };
  const positions = [0];
  for (let i = 1; i < children.length; i += 1) positions.push(positions[i - 1]! + children[i - 1]!.right + SIBLING_GAP + children[i]!.left);
  if (link === 'sides') {
    const minSpan = 2 * (w / 2 + 36);
    if (positions[1]! - positions[0]! < minSpan) positions[1] = positions[0]! + minSpan;
  }
  const mid = (positions[0]! + positions.at(-1)!) / 2;
  const childOffsets = positions.map((position) => position - mid);
  const left = Math.max(ownLeft, -childOffsets[0]! + children[0]!.left);
  const right = Math.max(ownRight, childOffsets.at(-1)! + children.at(-1)!.right);
  return { node, w, h, title, detail, excl, left, right, childOffsets, children, link };
}

function place(m: Measured, cx: number, y: number): LaidNode {
  const bottom = y + m.h;
  const exclusions: LaidExclusion[] = [];
  let cursor = bottom + 24;
  m.excl.forEach((item, i) => {
    exclusions.push({ x: cx + EXCL_OFFSET, y: cursor, w: EXCL_W, h: item.h, lines: item.lines, n: m.node.exclusions[i]!.n, lineY: cursor + item.h / 2 });
    cursor += item.h + 12;
  });
  const trunk = exclusions.length ? cursor + 12 : bottom + (m.link === 'single' ? 52 : 26);
  let childTop = trunk;
  let busY: number | undefined;
  if (m.link === 'sides') childTop = bottom + 46;
  if (m.link === 'bus') { busY = trunk; childTop = trunk + 34; }
  return {
    id: m.node.id, cx, y, w: m.w, h: m.h, title: m.title, detail: m.detail, n: m.node.n, exclusions, link: m.link, busY, trunkEnd: trunk,
    children: m.children.map((child, i) => place(child, cx + m.childOffsets[i]!, childTop)),
  };
}

export function layoutFlow(flow: StudyFlow): FlowLayout {
  const measured = measure(flow.root);
  const titleLines = flow.title ? wrapText(flow.title, 900, 8.6) : [];
  const top = MARGIN + (titleLines.length ? titleLines.length * 24 + 12 : 0);
  const offsetX = MARGIN + measured.left;
  const root = place(measured, offsetX, top);
  let bottom = 0;
  const visit = (node: LaidNode) => {
    bottom = Math.max(bottom, node.y + node.h, ...node.exclusions.map(({ y, h }) => y + h));
    node.children.forEach(visit);
  };
  visit(root);
  const width = Math.max(MARGIN * 2 + measured.left + measured.right, 420);
  const noteLines = flow.note ? wrapText(flow.note, width - MARGIN * 2, 6) : [];
  const height = bottom + MARGIN + (noteLines.length ? 18 + noteLines.length * 14 : 0);
  return { width, height, titleLines, root, noteLines, offsetX };
}

export const FLOW_SIZES = { title: TITLE_SIZE, exclusion: EXCL_SIZE };
