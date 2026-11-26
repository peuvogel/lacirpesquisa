/**
 * 5. Comparar grupos (opcional): construtor visual (front-end) baseado nos itens
 * já selecionados na coleta (variáveis/doenças, territórios e período).
 *
 * Permite arrastar (ou clicar) itens da coleta para compor múltiplos grupos
 * multidimensionais (ex.: Doença X · 2010–2020 vs Doença X · 2020–2025,
 * Doença X vs Doença Y, Doença X Brasil vs Doença X Nordeste) e combinar esses
 * grupos em várias comparações renomeáveis.
 *
 * As comparações prontas (2+ grupos) sobem para a receita (`composedToComparisons`) e o script Python grava uma aba
 * por comparação na mesma planilha (logo depois da aba `dados`), com a coluna do grupo; cada cartão mostra uma mini
 * prévia dessa aba.
 */
import { useEffect, useId, useMemo, useRef, useState, type DragEvent } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import {
  Check,
  Copy,
  GripVertical,
  Plus,
  Search,
  Table2,
  Trash2,
  X,
} from 'lucide-react';
import { cn } from '@/lib/utils';
import { FILTER_CHIP_ACTIVE, FILTER_CHIP_BASE, FILTER_CHIP_IDLE, FILTER_PANEL_FONT, TAG_REMOVE_BUTTON } from '@/components/ui/topicTree/filters/filterChrome';
import '@/components/ui/topicTree/styles/scrollbar.css';
import type { CatalogIndex } from '../catalog';
import { normalizeSearch } from '../catalog';
import {
  comparisonsToComposed,
  composedToComparisons,
  GROUP_COLORS,
  groupLetter,
  shortVariableLabel,
  type ComposedGroup,
  type GroupComparisonItem,
} from '../comparisons';
import {
  MACRORREGIOES,
  resolveTerritory,
  rotuloEscolha,
  UF_NOMES,
  type ResolvedTerritory,
  type TerritoryModel,
} from '../territorySelection';
import type { SheetPreview } from '../preview';
import type { Comparison, TerritoryPick } from '../types';
import './comparisonPanel.css';
import { attachSleekDragGhost } from './dragGhost';
import { MonthInput } from './MonthInput';

export type { ComposedGroup, GroupComparisonItem };

type DragPayload =
  | { kind: 'variable'; id: string; label: string }
  | { kind: 'territory'; pick: TerritoryPick; label: string }
  | { kind: 'period'; inicio: string; fim: string; label: string }
  | { kind: 'group'; groupId: string; label: string; color: string };

const DRAG_MIME = 'application/x-lacir-group-item';
const EASE_MNEUMA: [number, number, number, number] = [0.22, 1, 0.36, 1];

let localIdSeq = 0;
const nextId = (prefix: string) => `${prefix}-${Date.now().toString(36)}-${(localIdSeq += 1).toString(36)}`;

const monthIndex = (v: string) => Number(v.slice(0, 4)) * 12 + Number(v.slice(5, 7)) - 1;
const fromMonthIndex = (i: number) => `${Math.floor(i / 12)}-${String((i % 12) + 1).padStart(2, '0')}`;
const fmtMonth = (v: string) => (v && v.includes('-') ? v.split('-').reverse().join('/') : v || '-');
const fmtYearOrMonth = (v: string) => {
  if (!v || !v.includes('-')) return v || '-';
  const [y, m] = v.split('-');
  return m === '01' || m === '12' ? y! : `${m}/${y}`;
};

const shortVarLabel = shortVariableLabel;

function payloadKey(payload: DragPayload): string {
  if (payload.kind === 'variable') return `variable:${payload.id}`;
  if (payload.kind === 'territory') return `territory:${payload.pick.tipo}:${payload.pick.codigo}`;
  if (payload.kind === 'period') return `period:${payload.inicio}:${payload.fim}`;
  return `group:${payload.groupId}`;
}

function serializeDrag(event: DragEvent, payload: DragPayload) {
  const text = JSON.stringify(payload);
  event.dataTransfer.setData(DRAG_MIME, text);
  event.dataTransfer.setData('text/plain', text);
  event.dataTransfer.effectAllowed = payload.kind === 'group' ? 'copyLink' : 'copy';
  attachSleekDragGhost(
    event,
    payload.label,
    payload.kind === 'group' ? payload.color : undefined,
  );
}

function readDrag(event: DragEvent, fallback: DragPayload | null): DragPayload | null {
  const raw = event.dataTransfer?.getData(DRAG_MIME) || event.dataTransfer?.getData('text/plain');
  if (raw) {
    try {
      const parsed = JSON.parse(raw) as DragPayload;
      if (parsed && typeof parsed === 'object' && 'kind' in parsed) return parsed;
    } catch {
      // cai para o estado local se o dataTransfer não tiver JSON válido
    }
  }
  return fallback;
}

function buildTerritoryPalette(picks: TerritoryPick[], model: TerritoryModel): TerritoryPick[] {
  const seen = new Set<string>();
  const out: TerritoryPick[] = [];
  const push = (pick: TerritoryPick) => {
    const key = `${pick.tipo}:${pick.codigo}`;
    if (seen.has(key)) return;
    seen.add(key);
    out.push(pick);
  };

  const positive = picks.filter((p) => !p.excluir);
  const hasBrasil = positive.some((p) => p.tipo === 'brasil');

  if (!positive.length || hasBrasil) {
    push({ tipo: 'brasil', codigo: 'BR', rotulo: 'Brasil inteiro' });
    for (const mr of MACRORREGIOES) {
      push({ tipo: 'macrorregiao', codigo: mr.codigo, rotulo: mr.rotulo });
    }
  }

  for (const pick of positive) {
    push(pick);
    if (pick.tipo === 'macrorregiao') {
      const mr = MACRORREGIOES.find((m) => m.codigo === pick.codigo);
      if (mr) {
        for (const uf of mr.ufs) {
          push({ tipo: 'uf', codigo: uf, rotulo: rotuloEscolha('uf', uf, model) });
        }
      }
    }
  }

  return out;
}

function searchTerritoryOptions(
  query: string,
  model: TerritoryModel,
  allowedMunicipios: Set<string>,
): Array<TerritoryPick & { detalhe: string }> {
  const q = normalizeSearch(query);
  if (q.length < 2) return [];
  const restrict = allowedMunicipios.size > 0;
  const out: Array<TerritoryPick & { detalhe: string }> = [];

  if (normalizeSearch('Brasil inteiro').includes(q)) {
    out.push({ tipo: 'brasil', codigo: 'BR', rotulo: 'Brasil inteiro', detalhe: 'país' });
  }
  for (const mr of MACRORREGIOES) {
    if (!normalizeSearch(mr.rotulo).includes(q)) continue;
    const anyIn =
      !restrict ||
      mr.ufs.some((uf) =>
        [...model.municipios.entries()].some(([code, m]) => m.uf === uf && allowedMunicipios.has(code)),
      );
    if (anyIn) out.push({ tipo: 'macrorregiao', codigo: mr.codigo, rotulo: mr.rotulo, detalhe: 'região' });
  }
  for (const [uf, nome] of Object.entries(UF_NOMES)) {
    if (!normalizeSearch(nome).includes(q) && uf.toLowerCase() !== q) continue;
    const anyIn =
      !restrict ||
      [...model.municipios.entries()].some(([code, m]) => m.uf === uf && allowedMunicipios.has(code));
    if (anyIn) out.push({ tipo: 'uf', codigo: uf, rotulo: rotuloEscolha('uf', uf, model), detalhe: 'UF' });
  }
  for (const [code, r] of model.regioes) {
    if (out.length > 18) break;
    if (!normalizeSearch(r.nome).includes(q)) continue;
    if (restrict && ![...model.municipios.entries()].some(([cm, m]) => m.regiao === code && allowedMunicipios.has(cm))) continue;
    // O tipo vai no rótulo do chip: "Região de Saúde Serrinha (BA)" não se confunde com o município Serrinha (BA).
    out.push({ tipo: 'regiao-saude', codigo: code, rotulo: rotuloEscolha('regiao-saude', code, model), detalhe: 'Região de Saúde' });
  }
  for (const [code, m] of model.municipios) {
    if (out.length > 24) break;
    if (restrict && !allowedMunicipios.has(code)) continue;
    if (normalizeSearch(m.nome).includes(q) || code.startsWith(q)) {
      out.push({ tipo: 'municipio', codigo: code, rotulo: `${m.nome} (${m.uf})`, detalhe: 'município' });
    }
  }
  return out.slice(0, 8);
}

interface PeriodPreset {
  id: string;
  label: string;
  detail: string;
  inicio: string;
  fim: string;
}

function buildPeriodPresets(periodo: { inicio: string; fim: string }): PeriodPreset[] {
  const presets: PeriodPreset[] = [
    {
      id: 'full',
      label: 'Período completo',
      detail: `${fmtMonth(periodo.inicio)} a ${fmtMonth(periodo.fim)}`,
      inicio: periodo.inicio,
      fim: periodo.fim,
    },
  ];
  const startIdx = monthIndex(periodo.inicio);
  const endIdx = monthIndex(periodo.fim);
  if (!Number.isFinite(startIdx) || !Number.isFinite(endIdx) || endIdx <= startIdx) return presets;

  const midIdx = Math.floor((startIdx + endIdx) / 2);
  const firstEnd = fromMonthIndex(midIdx);
  const secondStart = fromMonthIndex(Math.min(endIdx, midIdx + 1));
  presets.push(
    {
      id: 'half-1',
      label: `${fmtYearOrMonth(periodo.inicio)}–${fmtYearOrMonth(firstEnd)}`,
      detail: '1ª metade',
      inicio: periodo.inicio,
      fim: firstEnd,
    },
    {
      id: 'half-2',
      label: `${fmtYearOrMonth(secondStart)}–${fmtYearOrMonth(periodo.fim)}`,
      detail: '2ª metade',
      inicio: secondStart,
      fim: periodo.fim,
    },
  );

  if (periodo.inicio < '2020-03' && periodo.fim >= '2020-03') {
    presets.push(
      {
        id: 'pre-2020',
        label: `Pré-pandemia (${fmtYearOrMonth(periodo.inicio)}–02/2020)`,
        detail: 'até fev/2020',
        inicio: periodo.inicio,
        fim: '2020-02',
      },
      {
        id: 'pos-2020',
        label: `Pandemia e pós (03/2020–${fmtYearOrMonth(periodo.fim)})`,
        detail: 'a partir de mar/2020',
        inicio: '2020-03',
        fim: periodo.fim,
      },
    );
  }

  return presets;
}

function summarizeGroup(
  group: ComposedGroup,
  index: CatalogIndex,
  periodo: { inicio: string; fim: string },
  territoryFallback: string,
): string {
  const parts: string[] = [];
  if (group.variaveis.length) {
    parts.push(group.variaveis.map((id) => shortVarLabel(id, index)).join(' + '));
  } else {
    parts.push('Todas variáveis');
  }
  if (group.territorios.length) {
    parts.push(group.territorios.map((t) => t.rotulo).join(' + '));
  } else if (territoryFallback) {
    parts.push(territoryFallback);
  }
  if (group.periodo) {
    parts.push(`${fmtMonth(group.periodo.inicio)} a ${fmtMonth(group.periodo.fim)}`);
  } else {
    parts.push(`${fmtMonth(periodo.inicio)} a ${fmtMonth(periodo.fim)}`);
  }
  return parts.join(' · ');
}

function applyPayloadToGroup(group: ComposedGroup, payload: DragPayload): ComposedGroup {
  if (payload.kind === 'variable') {
    if (group.variaveis.includes(payload.id)) return group;
    return { ...group, variaveis: [...group.variaveis, payload.id] };
  }
  if (payload.kind === 'territory') {
    const exists = group.territorios.some(
      (t) => t.tipo === payload.pick.tipo && t.codigo === payload.pick.codigo,
    );
    if (exists) return group;
    return { ...group, territorios: [...group.territorios, payload.pick] };
  }
  if (payload.kind === 'period') {
    return { ...group, periodo: { inicio: payload.inicio, fim: payload.fim } };
  }
  return group;
}

/** Rótulo e títulos no mesmo padrão dos passos 2 a 4 ("Referência", "Variáveis do território"). */
const fieldLabel = 'text-[11px] font-medium text-white/40';
const subTitle = 'text-[13.5px] font-semibold text-white';
const countPill = 'rounded-full border border-white/15 bg-white/[0.07] px-2 py-0.5 text-[10.5px] font-medium tabular-nums text-white/90';

const compactInputClass =
  'h-8 rounded-lg border border-white/[0.08] bg-black/45 px-2 text-[12px] text-white/90 outline-none transition-colors duration-150 focus-visible:border-white/30';
const compactChip = cn(FILTER_CHIP_BASE, 'inline-flex gap-1.5 px-2.5 py-1 text-[11.5px]');
const actionChip = cn(compactChip, FILTER_CHIP_IDLE, 'text-white/70');
const paletteChip = cn(actionChip, 'group/chip max-w-full cursor-grab pl-1.5 pr-1 active:cursor-grabbing');
const selectedChip = cn(compactChip, FILTER_CHIP_ACTIVE, 'py-0.5');

export interface ComparisonPanelProps {
  /** Número do passo no título (4 quando o passo de saída não aparece). */
  numero?: number;
  index: CatalogIndex;
  model: TerritoryModel;
  /** Comparações da receita (usadas para reabrir o construtor quando `syncKey` muda, ex.: coleta reimportada). */
  comparisons?: Comparison[];
  /** Recebe as comparações prontas (2+ grupos) no formato que o script Python lê. */
  onChange?: (next: Comparison[]) => void;
  /** Muda quando uma receita é carregada de fora; o construtor então se refaz a partir de `comparisons`. */
  syncKey?: number;
  /** Todas as variáveis selecionadas no passo 1. */
  selected?: string[];
  recortes: string[];
  periodo: { inicio: string; fim: string };
  picks: TerritoryPick[];
  resolved?: ResolvedTerritory;
  /** Abas das comparações prontas (mesma ordem e nomes que o script grava), para a mini prévia de cada cartão. */
  sheets?: SheetPreview[];
}

/** Mini prévia da aba de uma comparação: as primeiras colunas e linhas, com a coluna do grupo colorida. */
function MiniSheetPreview({ sheet, groupColor }: { sheet: SheetPreview; groupColor: ReadonlyMap<string, string> }) {
  const MAX_COLS = 6;
  const { colunas, rows, totalRows } = sheet.preview;
  const groupIdx = colunas.findIndex((c) => c.original === sheet.coluna);
  const firstCols = colunas.map((_, i) => i).slice(0, MAX_COLS);
  const shown = groupIdx >= MAX_COLS ? [...firstCols.slice(0, MAX_COLS - 1), groupIdx] : firstCols;
  const hidden = colunas.length - shown.length;
  return (
    <div className="space-y-1.5 border-t border-white/[0.05] pt-2.5">
      <p className="text-[11px] text-white/40">
        Prévia da aba <span className="text-white/70">{sheet.aba}</span>
        {totalRows !== null ? ` · ${totalRows.toLocaleString('pt-BR')} linhas previstas` : ''}
        {hidden > 0 ? ` · +${hidden} colunas` : ''}
      </p>
      <div className="custom-scrollbar overflow-x-auto rounded-xl border border-white/[0.06] bg-black/30">
        <table aria-label={`Prévia da aba ${sheet.aba}`} className="w-full text-left font-mono text-[11px]">
          <thead className="text-white/50">
            <tr>
              {shown.map((i) => (
                <th key={colunas[i]!.original} scope="col" className={cn('whitespace-nowrap px-2 py-1 font-medium', i === groupIdx && 'text-white/85')}>
                  {colunas[i]!.nome}
                </th>
              ))}
              {hidden > 0 && <th scope="col" className="px-2 py-1 font-medium text-white/30">…</th>}
            </tr>
          </thead>
          <tbody className="text-white/45">
            {rows.slice(0, 4).map((row, r) => (
              <tr key={r} className="border-t border-white/[0.05]">
                {shown.map((i) => (
                  <td key={colunas[i]!.original} className="whitespace-nowrap px-2 py-1"
                    style={i === groupIdx ? { color: groupColor.get(row[i] ?? '') } : undefined}>
                    {row[i] ?? ''}
                  </td>
                ))}
                {hidden > 0 && <td className="px-2 py-1 text-white/25">…</td>}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

export function ComparisonPanel({
  numero = 5,
  index,
  model,
  comparisons: value,
  onChange,
  syncKey,
  selected,
  recortes,
  periodo,
  picks,
  resolved,
  sheets = [],
}: ComparisonPanelProps) {
  const id = useId();
  const reducedMotion = useReducedMotion();
  const [initial] = useState(() => comparisonsToComposed(value ?? []));
  const [groups, setGroups] = useState<ComposedGroup[]>(initial.groups);
  const [comparisons, setComparisons] = useState<GroupComparisonItem[]>(initial.items);
  const lastSyncKey = useRef(syncKey);
  // Receita carregada de fora (reimportação): refaz o construtor a partir dela.
  useEffect(() => {
    if (lastSyncKey.current === syncKey) return;
    lastSyncKey.current = syncKey;
    const next = comparisonsToComposed(value ?? []);
    setGroups(next.groups);
    setComparisons(next.items);
  }, [syncKey, value]);
  // Comparações prontas → receita (e daí para o script e o CSV).
  const recipeComparisons = useMemo(() => composedToComparisons(groups, comparisons, index), [groups, comparisons, index]);
  const onChangeRef = useRef(onChange);
  onChangeRef.current = onChange;
  useEffect(() => {
    onChangeRef.current?.(recipeComparisons);
  }, [recipeComparisons]);
  const columnById = useMemo(() => new Map(recipeComparisons.map((c) => [c.id, c.coluna])), [recipeComparisons]);
  const sheetByColumn = useMemo(() => new Map(sheets.map((sheet) => [sheet.coluna, sheet])), [sheets]);
  const [activeGroupId, setActiveGroupId] = useState<string | null>(null);
  const [dragging, setDragging] = useState<DragPayload | null>(null);
  const [dropTargetId, setDropTargetId] = useState<string | null>(null);
  const [recentLand, setRecentLand] = useState<{
    targetId: string;
    slot?: 'variable' | 'territory' | 'period' | 'group';
    itemKey?: string;
    x?: number;
    y?: number;
    seq: number;
  } | null>(null);
  const [territorySearch, setTerritorySearch] = useState('');
  const landTimerRef = useRef<number | null>(null);
  const landSeqRef = useRef(0);

  useEffect(() => {
    const clearDrag = () => {
      setDragging(null);
      setDropTargetId(null);
    };
    window.addEventListener('dragend', clearDrag);
    window.addEventListener('drop', clearDrag);
    return () => {
      window.removeEventListener('dragend', clearDrag);
      window.removeEventListener('drop', clearDrag);
      if (landTimerRef.current !== null) window.clearTimeout(landTimerRef.current);
    };
  }, []);

  function flashLanded(
    targetId: string,
    opts?: {
      slot?: 'variable' | 'territory' | 'period' | 'group';
      itemKey?: string;
      event?: DragEvent<HTMLElement>;
    },
  ) {
    let x: number | undefined;
    let y: number | undefined;
    if (opts?.event) {
      const rect = opts.event.currentTarget.getBoundingClientRect();
      if (rect.width > 0 && rect.height > 0 && (opts.event.clientX || opts.event.clientY)) {
        x = Math.max(12, Math.min(rect.width - 12, opts.event.clientX - rect.left));
        y = Math.max(12, Math.min(rect.height - 12, opts.event.clientY - rect.top));
      }
    }
    const seq = (landSeqRef.current += 1);
    setRecentLand({ targetId, slot: opts?.slot, itemKey: opts?.itemKey, x, y, seq });
    if (landTimerRef.current !== null) window.clearTimeout(landTimerRef.current);
    landTimerRef.current = window.setTimeout(() => setRecentLand(null), 740);
  }

  function startDrag(event: DragEvent, payload: DragPayload) {
    serializeDrag(event, payload);
    setDragging(payload);
  }

  function endDrag() {
    setDragging(null);
    setDropTargetId(null);
  }

  const paletteVariables = useMemo(() => {
    const base = selected?.length ? selected : recortes;
    const seen = new Set<string>();
    const ordered = [...recortes, ...base].filter((varId) => {
      if (seen.has(varId) || !index.byId.has(varId)) return false;
      seen.add(varId);
      return true;
    });
    return ordered.map((varId) => ({
      id: varId,
      label: shortVarLabel(varId, index),
      isRecorte: Boolean(index.byId.get(varId)?.recorte),
    }));
  }, [selected, recortes, index]);

  const territoryPalette = useMemo(() => buildTerritoryPalette(picks, model), [picks, model]);

  const allowedMunicipios = useMemo(
    () => new Set(resolved?.municipios ?? resolveTerritory(picks, model).municipios),
    [resolved, picks, model],
  );

  const territorySearchResults = useMemo(
    () => searchTerritoryOptions(territorySearch, model, allowedMunicipios),
    [territorySearch, model, allowedMunicipios],
  );

  const periodPresets = useMemo(() => buildPeriodPresets(periodo), [periodo]);

  const territoryFallbackLabel =
    resolved?.rotulo || (picks.length ? picks.map((p) => p.rotulo).join(' + ') : 'Território da coleta');

  const groupMap = useMemo(() => new Map(groups.map((g, idx) => [g.id, { group: g, index: idx }])), [groups]);

  const effectiveActiveGroupId =
    activeGroupId && groups.some((g) => g.id === activeGroupId)
      ? activeGroupId
      : groups[0]?.id ?? null;

  const draggingIngredient = dragging !== null && dragging.kind !== 'group';
  const draggingGroup = dragging !== null && dragging.kind === 'group';
  const draggingKey = dragging ? payloadKey(dragging) : null;

  function ensureComparisonWith(nextGroups: ComposedGroup[], suggestedName?: string) {
    setComparisons((prev) => {
      if (prev.length > 0 || nextGroups.length < 2) return prev;
      return [
        {
          id: nextId('cmp'),
          nome: suggestedName ?? 'Comparação 1',
          groupIds: nextGroups.slice(0, 2).map((g) => g.id),
        },
      ];
    });
  }

  function addEmptyGroup(initialPayload?: DragPayload, dropEvent?: DragEvent<HTMLElement>) {
    const newGroupId = nextId('grp');
    const baseName = `Grupo ${groupLetter(groups.length)}`;
    let created: ComposedGroup = {
      id: newGroupId,
      nome: baseName,
      variaveis: [],
      territorios: [],
    };
    if (initialPayload) {
      created = applyPayloadToGroup(created, initialPayload);
      if (initialPayload.kind === 'variable') created.nome = shortVarLabel(initialPayload.id, index);
      else if (initialPayload.kind === 'territory') created.nome = initialPayload.pick.rotulo;
      else if (initialPayload.kind === 'period') created.nome = initialPayload.label;
    }
    const nextGroups = [...groups, created];
    setGroups(nextGroups);
    setActiveGroupId(newGroupId);
    flashLanded(newGroupId, {
      slot: initialPayload?.kind,
      itemKey: initialPayload ? payloadKey(initialPayload) : undefined,
      event: dropEvent,
    });
    ensureComparisonWith(nextGroups);
  }

  function updateGroup(groupId: string, updater: (group: ComposedGroup) => ComposedGroup) {
    setGroups((prev) => prev.map((g) => (g.id === groupId ? updater(g) : g)));
  }

  function duplicateGroup(source: ComposedGroup) {
    const copyId = nextId('grp');
    const clone: ComposedGroup = {
      id: copyId,
      nome: `${source.nome} (cópia)`,
      variaveis: [...source.variaveis],
      territorios: [...source.territorios],
      periodo: source.periodo ? { ...source.periodo } : undefined,
    };
    const nextGroups = [...groups, clone];
    setGroups(nextGroups);
    setActiveGroupId(copyId);
    flashLanded(copyId);
    ensureComparisonWith(nextGroups);
  }

  function removeGroup(groupId: string) {
    setGroups((prev) => prev.filter((g) => g.id !== groupId));
    setComparisons((prev) =>
      prev.map((cmp) => ({ ...cmp, groupIds: cmp.groupIds.filter((gid) => gid !== groupId) })),
    );
  }

  function quickAddPayload(payload: DragPayload) {
    if (!effectiveActiveGroupId) {
      addEmptyGroup(payload);
      return;
    }
    updateGroup(effectiveActiveGroupId, (g) => applyPayloadToGroup(g, payload));
    flashLanded(effectiveActiveGroupId, {
      slot: payload.kind,
      itemKey: payloadKey(payload),
    });
  }

  function handleGroupCardDragOver(event: DragEvent<HTMLElement>, targetGroupId: string) {
    if (draggingGroup) return;
    event.preventDefault();
    event.dataTransfer.dropEffect = 'copy';
    if (dropTargetId !== targetGroupId) setDropTargetId(targetGroupId);
  }

  function handleGroupCardDrop(event: DragEvent<HTMLElement>, targetGroupId: string) {
    event.preventDefault();
    const payload = readDrag(event, dragging);
    endDrag();
    if (!payload || payload.kind === 'group') return;
    updateGroup(targetGroupId, (g) => applyPayloadToGroup(g, payload));
    setActiveGroupId(targetGroupId);
    flashLanded(targetGroupId, {
      slot: payload.kind,
      itemKey: payloadKey(payload),
      event,
    });
  }

  function handleNewGroupZoneDragOver(event: DragEvent<HTMLElement>) {
    if (draggingGroup) return;
    event.preventDefault();
    event.dataTransfer.dropEffect = 'copy';
    if (dropTargetId !== '__new__') setDropTargetId('__new__');
  }

  function handleNewGroupZoneDrop(event: DragEvent<HTMLElement>) {
    event.preventDefault();
    const payload = readDrag(event, dragging);
    endDrag();
    if (!payload || payload.kind === 'group') return;
    addEmptyGroup(payload, event);
  }

  function addComparison(initialGroupIds?: string[], nome?: string) {
    const newCmpId = nextId('cmp');
    const chosen = initialGroupIds ?? groups.slice(0, 2).map((g) => g.id);
    setComparisons((prev) => [
      ...prev,
      {
        id: newCmpId,
        nome: nome ?? `Comparação ${prev.length + 1}`,
        groupIds: chosen,
      },
    ]);
    flashLanded(newCmpId);
  }

  function toggleGroupInComparison(comparisonId: string, groupId: string) {
    setComparisons((prev) =>
      prev.map((cmp) => {
        if (cmp.id !== comparisonId) return cmp;
        const has = cmp.groupIds.includes(groupId);
        return {
          ...cmp,
          groupIds: has ? cmp.groupIds.filter((gid) => gid !== groupId) : [...cmp.groupIds, groupId],
        };
      }),
    );
  }

  function handleComparisonDragOver(event: DragEvent<HTMLElement>, comparisonId: string) {
    if (draggingIngredient) return;
    event.preventDefault();
    event.dataTransfer.dropEffect = 'copy';
    if (dropTargetId !== comparisonId) setDropTargetId(comparisonId);
  }

  function handleComparisonDrop(event: DragEvent<HTMLElement>, comparisonId: string) {
    event.preventDefault();
    const payload = readDrag(event, dragging);
    endDrag();
    if (!payload || payload.kind !== 'group') return;
    setComparisons((prev) =>
      prev.map((cmp) =>
        cmp.id === comparisonId && !cmp.groupIds.includes(payload.groupId)
          ? { ...cmp, groupIds: [...cmp.groupIds, payload.groupId] }
          : cmp,
      ),
    );
    flashLanded(comparisonId, {
      slot: 'group',
      itemKey: payloadKey(payload),
      event,
    });
  }

  function handleNewComparisonDrop(event: DragEvent) {
    event.preventDefault();
    const payload = readDrag(event, dragging);
    endDrag();
    if (!payload || payload.kind !== 'group') return;
    addComparison([payload.groupId]);
  }

  function seedByVariables() {
    const sourceVars = paletteVariables.slice(0, 4);
    if (!sourceVars.length) return;
    const created: ComposedGroup[] = sourceVars.map((v) => ({
      id: nextId('grp'),
      nome: v.label,
      variaveis: [v.id],
      territorios: [],
    }));
    setGroups((prev) => [...prev, ...created]);
    setActiveGroupId(created[0]!.id);
    addComparison(created.map((g) => g.id), sourceVars.slice(0, 2).map((v) => v.label).join(' vs '));
  }

  function seedByPeriodSplit() {
    if (periodPresets.length < 3) return;
    const first = periodPresets.find((p) => p.id === 'pre-2020') ?? periodPresets[1]!;
    const second = periodPresets.find((p) => p.id === 'pos-2020') ?? periodPresets[2]!;
    const defaultVar = paletteVariables[0];
    const prefix = defaultVar ? `${defaultVar.label} · ` : '';
    const created: ComposedGroup[] = [first, second].map((slice) => ({
      id: nextId('grp'),
      nome: `${prefix}${slice.label}`,
      variaveis: defaultVar ? [defaultVar.id] : [],
      territorios: [],
      periodo: { inicio: slice.inicio, fim: slice.fim },
    }));
    setGroups((prev) => [...prev, ...created]);
    setActiveGroupId(created[0]!.id);
    addComparison(created.map((g) => g.id), 'Evolução no período');
  }

  function seedByTerritories() {
    const candidates = territoryPalette.slice(0, 2);
    if (candidates.length < 2) return;
    const defaultVar = paletteVariables[0];
    const prefix = defaultVar ? `${defaultVar.label} · ` : '';
    const created: ComposedGroup[] = candidates.map((pick) => ({
      id: nextId('grp'),
      nome: `${prefix}${pick.rotulo}`,
      variaveis: defaultVar ? [defaultVar.id] : [],
      territorios: [pick],
    }));
    setGroups((prev) => [...prev, ...created]);
    setActiveGroupId(created[0]!.id);
    addComparison(created.map((g) => g.id), candidates.map((c) => c.rotulo).join(' vs '));
  }

  const readyComparisons = comparisons.filter((c) => c.groupIds.length >= 2);
  const chipTransition = reducedMotion
    ? { duration: 0 }
    : { type: 'spring' as const, stiffness: 540, damping: 24, mass: 0.72 };
  const cardTransition = reducedMotion ? { duration: 0 } : { duration: 0.22, ease: EASE_MNEUMA };

  return (
    <section
      aria-labelledby={`${id}-t`}
      data-campo="comparacoes"
      className="space-y-5 rounded-[28px] border border-white/[0.06] bg-[#07070a] p-4 shadow-[0_28px_90px_-48px_rgba(0,0,0,0.95)] sm:p-5"
      style={{ fontFamily: FILTER_PANEL_FONT }}
    >
      {/* Cabeçalho no padrão dos passos 2 a 4 */}
      <div className="space-y-3">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h2 id={`${id}-t`} className="text-[15px] font-semibold text-white">
            {numero}. Comparar grupos <span className="font-normal text-white/40">(opcional)</span>
          </h2>
          {readyComparisons.length > 0 && (
            <span className={countPill} aria-live="polite">
              {readyComparisons.length} {readyComparisons.length === 1 ? 'comparação pronta' : 'comparações prontas'}
            </span>
          )}
        </div>
        <ol className="grid gap-2 sm:grid-cols-3" aria-label="Como comparar grupos">
          {[
            ['Monte os grupos', 'Arraste para um grupo o que você escolheu acima (doença, território, período) ou use o +.'],
            ['Combine os grupos', 'Junte dois ou mais grupos numa comparação: A vs B, A vs B vs C…'],
            ['Confira a aba', 'Cada comparação vira uma aba da planilha, logo depois da aba dados.'],
          ].map(([titulo, texto], i) => (
            <li key={titulo} className="flex gap-2.5 rounded-2xl border border-white/[0.06] bg-white/[0.015] px-3 py-2.5">
              <span aria-hidden className="flex size-5 shrink-0 items-center justify-center rounded-full bg-white/[0.08] text-[11px] font-semibold tabular-nums text-white/80">
                {i + 1}
              </span>
              <span className="min-w-0 text-[12px] leading-snug text-white/45">
                <strong className="block font-medium text-white/80">{titulo}</strong>
                {texto}
              </span>
            </li>
          ))}
        </ol>
      </div>

      {/* Atalhos rápidos derivados da seleção atual */}
      {(paletteVariables.length >= 2 || periodPresets.length >= 3 || territoryPalette.length >= 2) && (
        <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="Atalhos para iniciar grupos">
          <span className={cn(fieldLabel, 'mr-1')}>Começar por</span>
          {paletteVariables.length >= 2 && (
            <button type="button" onClick={seedByVariables} className={actionChip}>
              1 grupo por doença/variável
            </button>
          )}
          {periodPresets.length >= 3 && (
            <button type="button" onClick={seedByPeriodSplit} className={actionChip}>
              Dividir período ({fmtYearOrMonth(periodo.inicio)}–{fmtYearOrMonth(periodo.fim)})
            </button>
          )}
          {territoryPalette.length >= 2 && (
            <button type="button" onClick={seedByTerritories} className={actionChip}>
              {territoryPalette[0]!.rotulo} × {territoryPalette[1]!.rotulo}
            </button>
          )}
        </div>
      )}

      {/* Bancada principal: Paleta da coleta (esquerda) + Grupos montados (direita) */}
      <div className="grid gap-4 lg:grid-cols-[308px_minmax(0,1fr)]">
        {/* Paleta de itens já selecionados na coleta */}
        <aside
          aria-label="Itens disponíveis da coleta"
          className="space-y-4 rounded-2xl border border-white/[0.06] bg-white/[0.015] p-3.5"
        >
          <div className="flex items-center justify-between gap-2 border-b border-white/[0.06] pb-2.5">
            <div>
              <h3 className="text-[13px] font-semibold text-white">Itens da sua coleta</h3>
              <p className="text-[11px] text-white/40">
                {draggingIngredient
                  ? `Solte “${dragging.label}” em um grupo ao lado`
                  : 'Arraste para um grupo ou clique em +'}
              </p>
            </div>
          </div>

          {/* 1. Variáveis / Doenças */}
          <div className="space-y-2">
            <p className={fieldLabel}>Doenças e variáveis ({paletteVariables.length})</p>
            {paletteVariables.length > 0 ? (
              <div className="flex flex-wrap gap-1.5" role="list" aria-label="Variáveis arrastáveis">
                {paletteVariables.map((item) => {
                  const payload: DragPayload = { kind: 'variable', id: item.id, label: item.label };
                  const isBeingDragged = draggingKey === payloadKey(payload);
                  return (
                    <div
                      key={item.id}
                      role="listitem"
                      draggable
                      onDragStart={(e) => startDrag(e, payload)}
                      onDragEnd={endDrag}
                      className={cn(
                        paletteChip,
                        isBeingDragged && 'lacir-cmp-chip--dragging',
                      )}
                    >
                      <GripVertical aria-hidden className="size-3 shrink-0 text-white/28 transition-colors group-hover/chip:text-white/65" />
                      <span className="truncate">{item.label}</span>
                      <button
                        type="button"
                        onClick={() => quickAddPayload(payload)}
                        aria-label={`Adicionar ${item.label} ao grupo ativo`}
                        title="Adicionar ao grupo selecionado"
                        className="ml-0.5 flex size-4 shrink-0 items-center justify-center rounded-md text-white/38 transition-colors hover:bg-white/12 hover:text-white"
                      >
                        <Plus aria-hidden className="size-3" />
                      </button>
                    </div>
                  );
                })}
              </div>
            ) : (
              <p className="rounded-xl border border-dashed border-white/[0.07] px-2.5 py-2 text-[11.5px] text-white/40">
                Selecione doenças ou variáveis no passo 1 para montar grupos a partir delas.
              </p>
            )}
          </div>

          {/* 2. Territórios */}
          <div className="space-y-2 border-t border-white/[0.06] pt-3">
            <p className={fieldLabel}>Territórios da coleta</p>
            <div className="flex flex-wrap gap-1.5" role="list" aria-label="Territórios arrastáveis">
              {territoryPalette.slice(0, 10).map((pick) => {
                const payload: DragPayload = { kind: 'territory', pick, label: pick.rotulo };
                const isBeingDragged = draggingKey === payloadKey(payload);
                return (
                  <div
                    key={`${pick.tipo}:${pick.codigo}`}
                    role="listitem"
                    draggable
                    onDragStart={(e) => startDrag(e, payload)}
                    onDragEnd={endDrag}
                    className={cn(
                      paletteChip,
                      isBeingDragged && 'lacir-cmp-chip--dragging',
                    )}
                  >
                    <GripVertical aria-hidden className="size-3 shrink-0 text-white/28 transition-colors group-hover/chip:text-white/65" />
                    <span className="truncate">{pick.rotulo}</span>
                    <button
                      type="button"
                      onClick={() => quickAddPayload(payload)}
                      aria-label={`Adicionar território ${pick.rotulo} ao grupo ativo`}
                      title="Adicionar ao grupo selecionado"
                      className="ml-0.5 flex size-4 shrink-0 items-center justify-center rounded-md text-white/38 transition-colors hover:bg-white/12 hover:text-white"
                    >
                      <Plus aria-hidden className="size-3" />
                    </button>
                  </div>
                );
              })}
            </div>
            <div className="relative">
              <Search aria-hidden className="pointer-events-none absolute left-2.5 top-2 size-3.5 text-white/35" />
              <input
                type="search"
                value={territorySearch}
                onChange={(e) => setTerritorySearch(e.currentTarget.value)}
                aria-label="Buscar UF, região ou município da coleta"
                placeholder="Buscar UF, região ou município…"
                className={cn(compactInputClass, 'w-full rounded-xl pl-8 text-[11.5px]')}
              />
              {territorySearchResults.length > 0 && (
                <ul
                  aria-label="Sugestões de território"
                  data-anchored-popover="true"
                  data-state="open"
                  className="custom-scrollbar absolute left-0 right-0 top-9 z-30 max-h-52 overflow-y-auto rounded-2xl border border-white/[0.08] bg-[#0a0a0e] p-1.5 shadow-[0_28px_70px_-32px_rgba(0,0,0,0.95)]"
                >
                  {territorySearchResults.map((item) => {
                    const pick: TerritoryPick = { tipo: item.tipo, codigo: item.codigo, rotulo: item.rotulo };
                    return (
                      <li key={`${item.tipo}:${item.codigo}`}>
                        <button
                          type="button"
                          onClick={() => {
                            quickAddPayload({ kind: 'territory', pick, label: pick.rotulo });
                            setTerritorySearch('');
                          }}
                          className="flex w-full items-center justify-between gap-2 rounded-[10px] px-2.5 py-2 text-left text-[12.5px] font-medium text-white/75 transition-colors duration-150 hover:bg-white/[0.06] hover:text-white"
                        >
                          <span className="truncate">{item.rotulo}</span>
                          <span className="shrink-0 text-[10.5px] text-white/35">{item.detalhe}</span>
                        </button>
                      </li>
                    );
                  })}
                </ul>
              )}
            </div>
          </div>

          {/* 3. Recortes de período */}
          <div className="space-y-2 border-t border-white/[0.06] pt-3">
            <p className={fieldLabel}>Recortes de período</p>
            <div className="flex flex-wrap gap-1.5" role="list" aria-label="Períodos arrastáveis">
              {periodPresets.map((preset) => {
                const payload: DragPayload = {
                  kind: 'period',
                  inicio: preset.inicio,
                  fim: preset.fim,
                  label: preset.label,
                };
                const isBeingDragged = draggingKey === payloadKey(payload);
                return (
                  <div
                    key={preset.id}
                    role="listitem"
                    draggable
                    onDragStart={(e) => startDrag(e, payload)}
                    onDragEnd={endDrag}
                    className={cn(
                      paletteChip,
                      isBeingDragged && 'lacir-cmp-chip--dragging',
                    )}
                  >
                    <GripVertical aria-hidden className="size-3 shrink-0 text-white/28 transition-colors group-hover/chip:text-white/65" />
                    <span className="truncate">{preset.label}</span>
                    <button
                      type="button"
                      onClick={() => quickAddPayload(payload)}
                      aria-label={`Aplicar período ${preset.label} ao grupo ativo`}
                      title="Aplicar ao grupo selecionado"
                      className="ml-0.5 flex size-4 shrink-0 items-center justify-center rounded-md text-white/38 transition-colors hover:bg-white/12 hover:text-white"
                    >
                      <Plus aria-hidden className="size-3" />
                    </button>
                  </div>
                );
              })}
            </div>
          </div>
        </aside>

        {/* Área direita: Grupos compostos */}
        <div className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <h3 className={subTitle}>Grupos</h3>
              {groups.length > 0 && <span className={countPill}>{groups.length}</span>}
              {draggingIngredient && (
                <span className="rounded-full border border-white/[0.12] bg-white/[0.05] px-2 py-0.5 text-[10.5px] font-medium text-white/75">
                  Solte em qualquer grupo
                </span>
              )}
            </div>
            <button
              type="button"
              onClick={() => addEmptyGroup()}
              className={actionChip}
            >
              <Plus aria-hidden className="size-3.5" />
              Novo grupo
            </button>
          </div>

          <ol className="grid gap-3 md:grid-cols-2" aria-label="Lista de grupos montados">
            <AnimatePresence initial={false}>
              {groups.map((group, idx) => {
                const accent = GROUP_COLORS[idx % GROUP_COLORS.length]!;
                const isSelected = effectiveActiveGroupId === group.id;
                const isDropping = draggingIngredient && dropTargetId === group.id;
                const land = recentLand?.targetId === group.id ? recentLand : null;
                const isLanded = Boolean(land);
                const isThisGroupDragged = draggingGroup && dragging.groupId === group.id;
                const muniCount = group.territorios.length
                  ? resolveTerritory(group.territorios, model).municipios.length
                  : null;

                const varSlotHighlight = dragging?.kind === 'variable';
                const terrSlotHighlight = dragging?.kind === 'territory';
                const periodSlotHighlight = dragging?.kind === 'period';
                const varSlotFlash = land?.slot === 'variable';
                const terrSlotFlash = land?.slot === 'territory';
                const periodSlotFlash = land?.slot === 'period';

                return (
                  <motion.li
                    key={group.id}
                    layout={!reducedMotion}
                    initial={reducedMotion ? false : { opacity: 0, y: 8, scale: 0.98 }}
                    animate={{ opacity: isThisGroupDragged ? 0.48 : 1, y: 0, scale: isThisGroupDragged ? 0.985 : 1 }}
                    exit={reducedMotion ? { opacity: 0 } : { opacity: 0, scale: 0.96, y: -4 }}
                    transition={cardTransition}
                    data-drop-group={group.id}
                    onClick={() => setActiveGroupId(group.id)}
                    onDragOver={(e) => handleGroupCardDragOver(e, group.id)}
                    onDragLeave={(e) => {
                      const next = e.relatedTarget as Node | null;
                      if (!next || !e.currentTarget.contains(next)) {
                        setDropTargetId((cur) => (cur === group.id ? null : cur));
                      }
                    }}
                    onDrop={(e) => handleGroupCardDrop(e, group.id)}
                    className={cn(
                      'lacir-cmp-card flex flex-col justify-between gap-2.5 rounded-2xl border p-3.5',
                      isDropping
                        ? 'lacir-cmp-card--over'
                        : draggingIngredient
                          ? 'lacir-cmp-card--ready border-white/[0.12]'
                          : isSelected
                            ? 'border-white/[0.18]'
                            : 'border-white/[0.06] hover:border-white/[0.14]',
                      isLanded && 'lacir-cmp-card--landed',
                    )}
                  >
                    {land && !reducedMotion && (
                      <span
                        key={land.seq}
                        aria-hidden
                        className="lacir-cmp-impact-ripple"
                        style={{
                          left: land.x !== undefined ? `${land.x}px` : '50%',
                          top: land.y !== undefined ? `${land.y}px` : '50%',
                          ['--lacir-ripple-accent' as string]: accent,
                        }}
                      />
                    )}
                    <div className="relative z-[1] space-y-2.5">
                      {/* Cabeçalho do grupo (arrastável para comparações + renomeável) */}
                      <div
                        draggable
                        onDragStart={(e) => {
                          const target = e.target as HTMLElement | null;
                          if (target?.closest('input, button')) {
                            e.preventDefault();
                            return;
                          }
                          e.stopPropagation();
                          startDrag(e, {
                            kind: 'group',
                            groupId: group.id,
                            label: group.nome || `Grupo ${groupLetter(idx)}`,
                            color: accent,
                          });
                        }}
                        onDragEnd={endDrag}
                        className="flex cursor-grab items-center gap-1.5 active:cursor-grabbing"
                      >
                        <span
                          title="Arraste este grupo para uma comparação abaixo"
                          className="flex shrink-0 items-center gap-1 rounded-md py-0.5 pr-0.5 text-white/35 transition-colors hover:text-white/75"
                        >
                          <GripVertical aria-hidden className="size-3.5" />
                          <span
                            aria-hidden
                            className="flex size-5 items-center justify-center rounded-full text-[10.5px] font-bold text-black shadow-sm"
                            style={{ background: accent }}
                          >
                            {groupLetter(idx)}
                          </span>
                        </span>
                        <label htmlFor={`${group.id}-nome`} className="sr-only">
                          Nome do grupo {groupLetter(idx)}
                        </label>
                        <input
                          id={`${group.id}-nome`}
                          value={group.nome}
                          onChange={(e) => {
                            const nome = e.currentTarget.value;
                            updateGroup(group.id, (g) => ({ ...g, nome }));
                          }}
                          placeholder={`Grupo ${groupLetter(idx)}`}
                          className="h-7 min-w-0 flex-1 cursor-text rounded-lg border border-transparent bg-transparent px-1.5 text-[13px] font-semibold tracking-[-0.01em] text-white outline-none transition-colors duration-150 hover:border-white/[0.08] focus-visible:border-white/25 focus-visible:bg-black/40"
                        />
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            duplicateGroup(group);
                          }}
                          aria-label={`Duplicar ${group.nome}`}
                          title="Duplicar grupo"
                          className="rounded-lg p-1 text-white/35 transition-colors duration-150 hover:bg-white/[0.07] hover:text-white/85"
                        >
                          <Copy aria-hidden className="size-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            removeGroup(group.id);
                          }}
                          aria-label={`Remover ${group.nome}`}
                          title="Remover grupo"
                          className="rounded-lg p-1 text-white/35 transition-colors duration-150 hover:bg-red-500/12 hover:text-red-300"
                        >
                          <Trash2 aria-hidden className="size-3.5" />
                        </button>
                      </div>

                      {/* Slot 1: Doenças / Variáveis */}
                      <div
                        className={cn(
                          'lacir-cmp-slot space-y-1.5 rounded-xl px-2.5 py-2',
                          varSlotHighlight && (isDropping ? 'lacir-cmp-slot--active' : 'lacir-cmp-slot--target'),
                          varSlotFlash && 'lacir-cmp-slot--flash',
                        )}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className={fieldLabel}>Doenças e variáveis</span>
                          {varSlotHighlight && isDropping && (
                            <span className="rounded-full bg-white/12 px-2 py-0.5 text-[10px] font-medium text-white">
                              Soltar aqui
                            </span>
                          )}
                        </div>
                        {group.variaveis.length > 0 ? (
                          <div className="flex flex-wrap gap-1">
                            <AnimatePresence initial={false}>
                              {group.variaveis.map((varId) => {
                                const justLanded = land?.itemKey === `variable:${varId}`;
                                return (
                                  <motion.span
                                    key={varId}
                                    initial={reducedMotion ? false : { opacity: 0, scale: 0.72, y: -8 }}
                                    animate={
                                      justLanded && !reducedMotion
                                        ? { opacity: 1, scale: [1.08, 1], y: 0 }
                                        : { opacity: 1, scale: 1, y: 0 }
                                    }
                                    exit={reducedMotion ? { opacity: 0 } : { opacity: 0, scale: 0.84 }}
                                    transition={chipTransition}
                                    className={cn(
                                      selectedChip,
                                      justLanded && 'lacir-cmp-landed-chip',
                                    )}
                                  >
                                    <span className="max-w-[190px] truncate">{shortVarLabel(varId, index)}</span>
                                    <button
                                      type="button"
                                      aria-label={`Remover ${shortVarLabel(varId, index)} de ${group.nome}`}
                                      onClick={(e) => {
                                        e.stopPropagation();
                                        updateGroup(group.id, (g) => ({
                                          ...g,
                                          variaveis: g.variaveis.filter((x) => x !== varId),
                                        }));
                                      }}
                                      className={cn(TAG_REMOVE_BUTTON, 'text-white/55')}
                                    >
                                      <X aria-hidden className="size-3" />
                                    </button>
                                  </motion.span>
                                );
                              })}
                            </AnimatePresence>
                          </div>
                        ) : (
                          <p className="text-[11px] text-white/32">
                            Todas selecionadas · arraste uma doença/variável aqui
                          </p>
                        )}
                      </div>

                      {/* Slot 2: Território */}
                      <div
                        className={cn(
                          'lacir-cmp-slot space-y-1.5 rounded-xl px-2.5 py-2',
                          terrSlotHighlight && (isDropping ? 'lacir-cmp-slot--active' : 'lacir-cmp-slot--target'),
                          terrSlotFlash && 'lacir-cmp-slot--flash',
                        )}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className={fieldLabel}>Território</span>
                          {terrSlotHighlight && isDropping ? (
                            <span className="rounded-full bg-white/12 px-2 py-0.5 text-[10px] font-medium text-white">
                              Soltar aqui
                            </span>
                          ) : muniCount !== null ? (
                            <span className="text-[10.5px] tabular-nums text-white/35">
                              {muniCount.toLocaleString('pt-BR')} mun.
                            </span>
                          ) : null}
                        </div>
                        {group.territorios.length > 0 ? (
                          <div className="flex flex-wrap gap-1">
                            <AnimatePresence initial={false}>
                              {group.territorios.map((pick, pickIdx) => {
                                const justLanded = land?.itemKey === `territory:${pick.tipo}:${pick.codigo}`;
                                return (
                                  <motion.span
                                    key={`${pick.tipo}:${pick.codigo}`}
                                    initial={reducedMotion ? false : { opacity: 0, scale: 0.72, y: -8 }}
                                    animate={
                                      justLanded && !reducedMotion
                                        ? { opacity: 1, scale: [1.08, 1], y: 0 }
                                        : { opacity: 1, scale: 1, y: 0 }
                                    }
                                    exit={reducedMotion ? { opacity: 0 } : { opacity: 0, scale: 0.84 }}
                                    transition={chipTransition}
                                    className={cn(
                                      selectedChip,
                                      justLanded && 'lacir-cmp-landed-chip',
                                    )}
                                  >
                                    <span>{pick.rotulo}</span>
                                    <button
                                      type="button"
                                      aria-label={`Remover território ${pick.rotulo} de ${group.nome}`}
                                      onClick={(e) => {
                                        e.stopPropagation();
                                        updateGroup(group.id, (g) => ({
                                          ...g,
                                          territorios: g.territorios.filter((_, i) => i !== pickIdx),
                                        }));
                                      }}
                                      className={cn(TAG_REMOVE_BUTTON, 'text-white/55')}
                                    >
                                      <X aria-hidden className="size-3" />
                                    </button>
                                  </motion.span>
                                );
                              })}
                            </AnimatePresence>
                          </div>
                        ) : (
                          <p className="text-[11px] text-white/32">
                            {territoryFallbackLabel} · arraste um território para recortar
                          </p>
                        )}
                      </div>

                      {/* Slot 3: Período */}
                      <div
                        className={cn(
                          'lacir-cmp-slot space-y-1.5 rounded-xl px-2.5 py-2',
                          periodSlotHighlight && (isDropping ? 'lacir-cmp-slot--active' : 'lacir-cmp-slot--target'),
                          periodSlotFlash && 'lacir-cmp-slot--flash',
                        )}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className={fieldLabel}>Período</span>
                          {periodSlotHighlight && isDropping ? (
                            <span className="rounded-full bg-white/12 px-2 py-0.5 text-[10px] font-medium text-white">
                              Soltar aqui
                            </span>
                          ) : group.periodo ? (
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                updateGroup(group.id, (g) => ({ ...g, periodo: undefined }));
                              }}
                              className="text-[10.5px] text-white/40 transition-colors hover:text-white/85"
                            >
                              Usar período completo
                            </button>
                          ) : (
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                updateGroup(group.id, (g) => ({
                                  ...g,
                                  periodo: { inicio: periodo.inicio, fim: periodo.fim },
                                }));
                              }}
                              className="text-[10.5px] text-white/50 transition-colors hover:text-white"
                            >
                              Recortar período
                            </button>
                          )}
                        </div>
                        {group.periodo ? (
                          <motion.div
                            key={periodSlotFlash ? `p-${land?.seq}` : 'p-static'}
                            initial={reducedMotion ? false : { opacity: 0.7, scale: 0.96 }}
                            animate={{ opacity: 1, scale: 1 }}
                            transition={chipTransition}
                            className="grid grid-cols-2 gap-1.5"
                            onClick={(e) => e.stopPropagation()}
                          >
                            <label className="block">
                              <span className="sr-only">Início de {group.nome}</span>
                              <MonthInput
                                ariaLabel={`Início de ${group.nome}`}
                                min={periodo.inicio}
                                max={periodo.fim}
                                value={group.periodo.inicio}
                                onChange={(inicio) => {
                                  updateGroup(group.id, (g) => ({
                                    ...g,
                                    periodo: { inicio, fim: g.periodo?.fim ?? periodo.fim },
                                  }));
                                }}
                                descreve={(m) => `${group.nome}: a partir de ${m}`}
                                compacto
                                className={cn('w-full', periodSlotFlash && 'lacir-cmp-landed-chip')}
                              />
                            </label>
                            <label className="block">
                              <span className="sr-only">Fim de {group.nome}</span>
                              <MonthInput
                                ariaLabel={`Fim de ${group.nome}`}
                                min={periodo.inicio}
                                max={periodo.fim}
                                value={group.periodo.fim}
                                onChange={(fim) => {
                                  updateGroup(group.id, (g) => ({
                                    ...g,
                                    periodo: { inicio: g.periodo?.inicio ?? periodo.inicio, fim },
                                  }));
                                }}
                                descreve={(m) => `${group.nome}: até ${m}`}
                                compacto
                                className={cn('w-full', periodSlotFlash && 'lacir-cmp-landed-chip')}
                              />
                            </label>
                          </motion.div>
                        ) : (
                          <p className="text-[11px] text-white/32">
                            Período completo ({fmtMonth(periodo.inicio)} a {fmtMonth(periodo.fim)})
                          </p>
                        )}
                      </div>
                    </div>

                    {/* Resumo compacto do grupo */}
                    <p
                      className="relative z-[1] truncate border-t border-white/[0.05] pt-2 text-[11px] text-white/42"
                      title={summarizeGroup(group, index, periodo, territoryFallbackLabel)}
                    >
                      {summarizeGroup(group, index, periodo, territoryFallbackLabel)}
                    </p>
                  </motion.li>
                );
              })}
            </AnimatePresence>

            {/* Cartão-dropzone para criar um novo grupo soltando qualquer item */}
            <li>
              <div
                role="button"
                tabIndex={0}
                onClick={() => addEmptyGroup()}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    addEmptyGroup();
                  }
                }}
                onDragOver={handleNewGroupZoneDragOver}
                onDragLeave={(e) => {
                  const next = e.relatedTarget as Node | null;
                  if (!next || !e.currentTarget.contains(next)) {
                    setDropTargetId((cur) => (cur === '__new__' ? null : cur));
                  }
                }}
                onDrop={handleNewGroupZoneDrop}
                className={cn(
                  'lacir-cmp-dropzone flex h-full min-h-[188px] cursor-pointer flex-col items-center justify-center gap-2 rounded-2xl border border-dashed px-4 py-6 text-center',
                  draggingIngredient && dropTargetId === '__new__'
                    ? 'lacir-cmp-dropzone--over border-white/45 bg-white/[0.06] text-white'
                    : draggingIngredient
                      ? 'border-white/22 bg-white/[0.025] text-white/75'
                      : 'border-white/[0.11] bg-white/[0.01] text-white/45 hover:border-white/25 hover:bg-white/[0.03] hover:text-white/80',
                )}
              >
                <span className="flex size-8 items-center justify-center rounded-xl border border-white/[0.09] bg-white/[0.03]">
                  <Plus aria-hidden className="size-4" />
                </span>
                <div className="space-y-0.5">
                  <p className="text-[12.5px] font-medium">
                    {draggingIngredient
                      ? `Solte para criar grupo com “${dragging.label}”`
                      : groups.length === 0
                        ? 'Arraste um item aqui ou clique para criar o 1º grupo'
                        : 'Arraste aqui ou clique para adicionar grupo'}
                  </p>
                  <p className="text-[11px] text-white/35">
                    Ex.: Doença X · 2010–2020, Doença X · Nordeste…
                  </p>
                </div>
              </div>
            </li>
          </ol>
        </div>
      </div>

      {/* Seção de comparações entre os grupos montados */}
      {groups.length > 0 && (
        <div className="space-y-3 border-t border-white/[0.06] pt-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className={cn(subTitle, 'flex flex-wrap items-center gap-1.5')}>
                Comparações
                {comparisons.length > 0 && <span className={countPill}>{comparisons.length}</span>}
                {draggingGroup && (
                  <span className="ml-1 rounded-full border border-white/[0.14] bg-white/[0.06] px-2 py-0.5 text-[10.5px] font-medium text-white/80">
                    Solte “{dragging.label}” em uma comparação
                  </span>
                )}
              </h3>
              <p className="text-[12px] leading-relaxed text-white/45">
                Marque os grupos de cada comparação (ou arraste um cartão de grupo para cá). Cada uma vira uma aba da planilha, com a mesma tabela da aba dados separada pelos grupos.
              </p>
            </div>
            <button
              type="button"
              onClick={() => addComparison()}
              className={actionChip}
            >
              <Plus aria-hidden className="size-3.5" />
              Nova comparação
            </button>
          </div>

          {comparisons.length > 0 ? (
            <div className="space-y-2.5">
              <AnimatePresence initial={false}>
                {comparisons.map((cmp, cmpIdx) => {
                  const isDropping = draggingGroup && dropTargetId === cmp.id;
                  const cmpLand = recentLand?.targetId === cmp.id ? recentLand : null;
                  const isLanded = Boolean(cmpLand);
                  const resolvedGroups = cmp.groupIds
                    .map((gid) => groupMap.get(gid))
                    .filter((entry): entry is { group: ComposedGroup; index: number } => Boolean(entry));
                  const sheet = sheetByColumn.get(columnById.get(cmp.id));
                  const groupColor = new Map(resolvedGroups.map(({ group, index: gIdx }) => [group.nome, GROUP_COLORS[gIdx % GROUP_COLORS.length]!]));

                  return (
                    <motion.article
                      key={cmp.id}
                      layout={!reducedMotion}
                      initial={reducedMotion ? false : { opacity: 0, y: 8 }}
                      animate={{ opacity: 1, y: 0 }}
                      exit={reducedMotion ? { opacity: 0 } : { opacity: 0, y: -6 }}
                      transition={cardTransition}
                      aria-label={cmp.nome || `Comparação ${cmpIdx + 1}`}
                      onDragOver={(e) => handleComparisonDragOver(e, cmp.id)}
                      onDragLeave={(e) => {
                        const next = e.relatedTarget as Node | null;
                        if (!next || !e.currentTarget.contains(next)) {
                          setDropTargetId((cur) => (cur === cmp.id ? null : cur));
                        }
                      }}
                      onDrop={(e) => handleComparisonDrop(e, cmp.id)}
                      className={cn(
                        'lacir-cmp-card space-y-3 rounded-2xl border p-3.5',
                        isDropping
                          ? 'lacir-cmp-card--over'
                          : draggingGroup
                            ? 'lacir-cmp-card--ready border-white/[0.14]'
                            : 'border-white/[0.06]',
                        isLanded && 'lacir-cmp-card--landed',
                      )}
                    >
                      {cmpLand && !reducedMotion && (
                        <span
                          key={cmpLand.seq}
                          aria-hidden
                          className="lacir-cmp-impact-ripple"
                          style={{
                            left: cmpLand.x !== undefined ? `${cmpLand.x}px` : '50%',
                            top: cmpLand.y !== undefined ? `${cmpLand.y}px` : '50%',
                          }}
                        />
                      )}
                      <header className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex min-w-0 flex-1 flex-wrap items-center gap-2">
                          <label htmlFor={`${cmp.id}-nome`} className="sr-only">
                            Nome da comparação {cmpIdx + 1}
                          </label>
                          <input
                            id={`${cmp.id}-nome`}
                            value={cmp.nome}
                            onChange={(e) => {
                              const nome = e.currentTarget.value;
                              setComparisons((prev) =>
                                prev.map((item) => (item.id === cmp.id ? { ...item, nome } : item)),
                              );
                            }}
                            placeholder={`Comparação ${cmpIdx + 1}`}
                            className="h-8 min-w-[180px] flex-1 rounded-xl border border-white/[0.06] bg-black/30 px-2.5 text-[13px] font-semibold text-white outline-none transition-colors duration-150 hover:border-white/[0.12] focus-visible:border-white/30"
                          />
                          {sheet ? (
                            <span title={`Também gravada em ${sheet.csv}`} className="inline-flex shrink-0 items-center gap-1 rounded-md border border-white/[0.06] bg-white/[0.03] px-1.5 py-0.5 text-[11px] text-white/55">
                              <Table2 aria-hidden className="size-3" />
                              aba {sheet.aba}
                            </span>
                          ) : (
                            <span className="shrink-0 text-[11px] text-white/35">aba criada com 2 grupos ou mais</span>
                          )}
                        </div>
                        <button
                          type="button"
                          onClick={() => setComparisons((prev) => prev.filter((item) => item.id !== cmp.id))}
                          aria-label={`Remover ${cmp.nome || `Comparação ${cmpIdx + 1}`}`}
                          title="Remover comparação"
                          className="rounded-lg p-1 text-white/35 transition-colors duration-150 hover:bg-red-500/12 hover:text-red-300"
                        >
                          <Trash2 aria-hidden className="size-3.5" />
                        </button>
                      </header>

                      {/* Cadeia A vs B vs C */}
                      <div className="flex flex-wrap items-center gap-1.5">
                        {resolvedGroups.length > 0 ? (
                          <AnimatePresence initial={false}>
                            {resolvedGroups.map(({ group, index: gIdx }, pos) => {
                              const accent = GROUP_COLORS[gIdx % GROUP_COLORS.length]!;
                              return (
                                <motion.span
                                  key={group.id}
                                  initial={reducedMotion ? false : { opacity: 0, scale: 0.9 }}
                                  animate={{ opacity: 1, scale: 1 }}
                                  exit={reducedMotion ? { opacity: 0 } : { opacity: 0, scale: 0.9 }}
                                  transition={chipTransition}
                                  className="inline-flex items-center gap-1.5"
                                >
                                  {pos > 0 && <span className="px-0.5 text-[11px] font-medium text-white/35">vs</span>}
                                  <span className={selectedChip}>
                                    <span
                                      aria-hidden
                                      className="size-2 rounded-full"
                                      style={{ background: accent }}
                                    />
                                    <span>{group.nome || `Grupo ${groupLetter(gIdx)}`}</span>
                                    <button
                                      type="button"
                                      aria-label={`Tirar ${group.nome} de ${cmp.nome}`}
                                      onClick={() => toggleGroupInComparison(cmp.id, group.id)}
                                      className={cn(TAG_REMOVE_BUTTON, 'text-white/55')}
                                    >
                                      <X aria-hidden className="size-3" />
                                    </button>
                                  </span>
                                </motion.span>
                              );
                            })}
                          </AnimatePresence>
                        ) : (
                          <p className="text-[12px] text-white/40">
                            Arraste grupos aqui ou marque nos botões abaixo.
                          </p>
                        )}
                      </div>

                      {/* Seletor rápido de grupos para esta comparação */}
                      <div className="flex flex-wrap items-center gap-1.5 border-t border-white/[0.05] pt-2.5">
                        <span className={cn(fieldLabel, 'mr-1')}>Grupos desta comparação</span>
                        {groups.map((g, gIdx) => {
                          const included = cmp.groupIds.includes(g.id);
                          const accent = GROUP_COLORS[gIdx % GROUP_COLORS.length]!;
                          return (
                            <button
                              key={g.id}
                              type="button"
                              aria-pressed={included}
                              onClick={() => toggleGroupInComparison(cmp.id, g.id)}
                              className={included ? selectedChip : actionChip}
                            >
                              {included ? (
                                <Check aria-hidden className="size-3" style={{ color: accent }} />
                              ) : (
                                <span aria-hidden className="size-1.5 rounded-full" style={{ background: accent }} />
                              )}
                              <span>{g.nome || `Grupo ${groupLetter(gIdx)}`}</span>
                            </button>
                          );
                        })}
                      </div>

                      {resolvedGroups.length < 2 ? (
                        <p className="text-[11px] text-amber-300/75">
                          Escolha pelo menos 2 grupos para completar esta comparação.
                        </p>
                      ) : sheet ? (
                        <MiniSheetPreview sheet={sheet} groupColor={groupColor} />
                      ) : null}
                    </motion.article>
                  );
                })}
              </AnimatePresence>
            </div>
          ) : (
            <div
              onDragOver={(e) => {
                if (!draggingGroup) return;
                e.preventDefault();
                if (dropTargetId !== '__new_cmp__') setDropTargetId('__new_cmp__');
              }}
              onDragLeave={() => setDropTargetId((cur) => (cur === '__new_cmp__' ? null : cur))}
              onDrop={handleNewComparisonDrop}
              className={cn(
                'lacir-cmp-dropzone rounded-xl border border-dashed px-3.5 py-3 text-[12px] text-white/45',
                draggingGroup && dropTargetId === '__new_cmp__'
                  ? 'lacir-cmp-dropzone--over border-white/45 bg-white/[0.06] text-white'
                  : draggingGroup
                    ? 'border-white/25 bg-white/[0.03] text-white/75'
                    : 'border-white/[0.08]',
              )}
            >
              {draggingGroup
                ? `Solte “${dragging.label}” aqui para iniciar uma nova comparação.`
                : <>Clique em <strong className="font-medium text-white/75">Nova comparação</strong> ou arraste um grupo para cá.</>}
            </div>
          )}

          {/* Dropzone dedicada para iniciar mais uma comparação ao arrastar um grupo */}
          {draggingGroup && comparisons.length > 0 && (
            <div
              onDragOver={(e) => {
                e.preventDefault();
                if (dropTargetId !== '__new_cmp__') setDropTargetId('__new_cmp__');
              }}
              onDragLeave={() => setDropTargetId((cur) => (cur === '__new_cmp__' ? null : cur))}
              onDrop={handleNewComparisonDrop}
              className={cn(
                'lacir-cmp-dropzone flex items-center justify-center gap-1.5 rounded-xl border border-dashed px-3 py-2.5 text-[12px]',
                dropTargetId === '__new_cmp__'
                  ? 'lacir-cmp-dropzone--over border-white/45 bg-white/[0.06] text-white'
                  : 'border-white/18 bg-white/[0.02] text-white/60',
              )}
            >
              <Plus aria-hidden className="size-3.5" />
              <span>Solte “{dragging.label}” aqui para criar uma nova comparação</span>
            </div>
          )}

        </div>
      )}
    </section>
  );
}
