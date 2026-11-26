/**
 * 1. Doenças e desfechos: o ponto de partida do coletor. Cada linha é uma doença (com os desfechos que entram como
 * coluna: internações, óbitos, casos do Painel Oncologia, notificações, nascidos e, à parte, óbitos no mundo da OMS)
 * ou um grupo de doenças somadas numa coluna só. Arrastar uma linha sobre outra soma as duas (o nome da linha vira
 * o chip dela dentro do grupo, e volta a ser linha ao desagrupar); cada linha pode ser duplicada ou excluída, e
 * Ctrl/⌘+Z desfaz. Aqui também ficam o formato da saída (agregado ou microdado) e os campos de cada registro.
 */
import { createContext, Fragment, useContext, useEffect, useId, useMemo, useRef, useState, type DragEvent, type ReactNode, type Ref } from 'react';
import { AnimatePresence, LayoutGroup, motion, useIsPresent, useReducedMotion } from 'motion/react';
import { BookOpen, ChevronDown, Copy, Filter, GripVertical, Layers, Merge, Plus, Scissors, Sigma, Trash2, Undo2, Ungroup, X } from 'lucide-react';
import { cn } from '@/lib/utils';
import { SpinningGlobe } from '@/components/icons/SpinningGlobe';
import TopicTreeSelector from '@/components/ui/topicTree/TopicTreeSelector';
import { TreeBranch } from '@/components/ui/topicTree/TreeBranch';
import { GradeRolavel } from './GradeRolavel';
import { AgeBandsEditor, DERIVATIONS, OutputOptions } from './OutputOptions';
import type { EpidemiologicalRateOption } from '../epidemiologicalRates';
import type { TopicNode } from '@/components/ui/topicTree/types';
import { AnchoredFilterPopover } from '@/components/ui/topicTree/filters/AnchoredFilterPopover';
import { FilterCheck } from '@/components/ui/topicTree/filters/FilterCheck';
import { FilterTrigger } from '@/components/ui/topicTree/filters/FilterTrigger';
import { ChipOverflowList } from '@/components/ui/topicTree/filters/ChipOverflowList';
import { ActiveChip, FILTER_CHIP_ACTIVE, FILTER_CHIP_BASE, FILTER_CHIP_IDLE, FILTER_PANEL_FONT, FilterChipRow } from '@/components/ui/topicTree/filters/filterChrome';
import '@/components/ui/topicTree/filters/topic-tree.css';
import '@/components/ui/topicTree/styles/scrollbar.css';
import type { CatalogIndex } from '../catalog';
import { groupId as newId, WORLD_SHEET } from '../comparisons';
import { CID_ITEM, cidIndex, sigtapIndex, SIGTAP_ITEM, TABLE_AREA_IDS, withDatasus, type DatasusTables } from '../datasus';
import { COUNTRIES, countryName } from '../countries';
import { defaultMeasure, diseaseOfSearchVariable, diseaseOptions, groupMeasureIssue, inheritedMeasures, isWorldMeasure, MEASURES, WORLD_EXTRAS, type DiseaseOption } from '../diseases';
import { countriesWithoutData, loadWhoCoverage, type WhoCoverage } from '../whoCoverage';
import { espera, proximoQuadro, realcar, rolarAte, TEMPOS, useDonoDeChegada } from './chegada';
import { KEY_FIELDS, RECORD_FIELDS, type OutputMode } from '../recordFields';
import type { CollectionRecipe, DiseaseBlock, MeasureId, SourceId, VariableDefinition, WorldOptions, WorldRowLevel } from '../types';
import { attachSleekDragGhost } from './dragGhost';
import { Hint } from './Hint';
import { HINTS, type HintKey, type HintText } from '../hints';
import { TableBrowser } from './TableBrowser';
import type { PrivatePackage } from './privatePackages';
import { withParents } from './treeSelection';
import './diseasePanel.css';

type Doenca = Extract<DiseaseBlock, { tipo: 'doenca' }>;
type Grupo = Extract<DiseaseBlock, { tipo: 'grupo' }>;

const EASE_MNEUMA: [number, number, number, number] = [0.22, 1, 0.36, 1];
/** Tempo da linha nova crescer até a altura dela; o quique vem logo depois. */
const ENTRADA_S = 0.3;
const ENTRADA_MS = ENTRADA_S * 1000 - 40;
const fieldLabel = 'text-[11px] font-medium text-white/40';
const countPill = 'rounded-full border border-white/15 bg-white/[0.07] px-2 py-0.5 text-[10.5px] font-medium tabular-nums text-white/90';
const chip = (on: boolean) => cn(FILTER_CHIP_BASE, 'px-2.5 py-1 text-[12px] outline-none focus-visible:ring-1 focus-visible:ring-white/40', on ? FILTER_CHIP_ACTIVE : FILTER_CHIP_IDLE);
/** Ícones de ação das linhas: sem fundo; no hover só o traço acende (ver diseasePanel.css). */
const iconButton = 'lacir-linha-acao rounded-lg p-1.5 text-white/35 outline-none transition-colors duration-200 hover:text-white/90 focus-visible:text-white/90 focus-visible:ring-1 focus-visible:ring-white/40';

/** Nome curto de cada desfecho no chip da linha. */
const MEASURE_SHORT: Record<MeasureId, string> = {
  internacoes: 'Internações', procedimentos: 'Internações (procedimento)', obitos_cb: 'Óbitos (causa básica)', obitos_qm: 'Óbitos (qualquer menção)',
  painel: 'Casos (Painel)', notificacoes: 'Notificações', nascidos: 'Nascidos vivos', obitos_oms: 'Óbitos no mundo (OMS)',
  taxa_oms: 'Taxa padronizada no mundo (OMS)',
};

/** Nome curto da fonte no subtítulo da linha ("Pleura e espaço pleural | CID J86 | SIH, SIM"). */
const FONTE_CURTA: Partial<Record<SourceId, string>> = {
  sih: 'SIH', sim: 'SIM', 'painel-oncologia': 'Painel Oncologia', sinan: 'SINAN', sinasc: 'SINASC', internacional: 'OMS',
};

/** Rótulo curto de um recorte mais específico (o chip já diz o desfecho). */
const variantLabel = (v: VariableDefinition) => v.rotulo_pt
  .replace(/^(?:(?:Internações|Óbitos|Notificações|Tuberculose): ?|Painel Oncologia: casos de |Nascidos com )/, '')
  .replace(/, (causa básica|qualquer menção)$/, '');

export interface DiseasePanelProps {
  index: CatalogIndex;
  blocos: DiseaseBlock[];
  onBlocosChange: (blocos: DiseaseBlock[]) => void;
  /** Variáveis fora das linhas de doença (campos dos registros e as dos outros passos). */
  outras: string[];
  onOutrasChange: (ids: string[]) => void;
  /** Tudo o que entra na coleta (para o resumo do rodapé). */
  todas: string[];
  onRemoveVariable: (id: string) => void;
  onAddVariables: (ids: readonly string[]) => void;
  modo: 'agregado' | 'microdado';
  onModoChange: (modo: 'agregado' | 'microdado') => void;
  /** Colunas geradas pelos grupos de doenças. */
  groupColumns: VariableDefinition[];
  autoAdded: ReadonlySet<string>;
  privateMode: boolean;
  privatePackages: PrivatePackage[];
  onLoadPrivatePackages?: (file: File) => void;
  /** CID-10 completa e SIGTAP (carregados à parte; null enquanto carregam). */
  tables?: DatasusTables | null;
  /** Busca do topo pediu "procurar na CID-10 completa": abre a caixa com o texto. */
  pedidoCid?: { consulta: string; n: number } | null;
  /** Aba do mundo: linhas (país, continente, mundo) e estratos dos dados da OMS. */
  mundo: WorldOptions;
  onMundoChange: (mundo: WorldOptions) => void;
  /** Países do passo 2 (vazio = todos) e anos do período, para contar quem fica sem dado da OMS. */
  paises: readonly string[];
  anos: readonly [number, number];
  /** Saída e estratificação (era o passo 4): ficam no Formato da saída, junto dos campos de cada formato. */
  saida?: CollectionRecipe['saida'];
  onSaidaChange?: (saida: CollectionRecipe['saida']) => void;
  taxasDisponiveis?: EpidemiologicalRateOption[];
  hasExposures?: boolean;
}

function diseaseNodes(options: readonly DiseaseOption[]): TopicNode[] {
  const areas = new Map<string, { label: string; items: DiseaseOption[] }>();
  for (const d of options) {
    const entry = areas.get(d.area.id) ?? { label: d.area.rotulo, items: [] };
    entry.items.push(d);
    areas.set(d.area.id, entry);
  }
  return [...areas].map(([id, { label, items }]) => ({
    id: `area:${id}`, label, level: 'specialty' as const, count: items.length,
    children: items.map((d) => ({
      id: d.item.id, label: d.item.cids?.length ? `${d.item.rotulo} · ${d.item.cids.join(', ')}` : d.item.rotulo, level: 'theme' as const,
      aliases: [...d.item.sinonimos, ...(d.item.cids ?? []), ...(d.item.cids ?? []).map((cid) => cid.replace('.', ''))],
    })),
  }));
}

const isEditable = (el: EventTarget | null) => {
  const tag = (el as HTMLElement | null)?.tagName?.toLowerCase();
  return tag === 'input' || tag === 'textarea' || (el as HTMLElement | null)?.isContentEditable === true;
};

/* ───────────── origem do dado (subtítulo de cada linha) ───────────── */

/** CIDs da doença (ou dos membros do grupo); nos procedimentos, os códigos SIGTAP. */
function codigosDe(membros: readonly DiseaseOption[]): string {
  const cids = [...new Set(membros.flatMap((d) => d.item.cids ?? []))];
  if (cids.length) return `CID ${cids.join(', ').replace(/-/g, '–')}`;
  const sigtap = [...new Set(membros.flatMap((d) => d.measures.get('procedimentos')?.[0]?.codigos?.sigtap ?? []))];
  if (!sigtap.length) return '';
  return sigtap.length <= 2 ? `SIGTAP ${sigtap.join(', ')}` : `SIGTAP (${sigtap.length} procedimentos)`;
}

/** Fontes dos desfechos disponíveis (as dos marcados em destaque); a OMS só entra quando o desfecho do mundo está marcado. */
function fontesDe(disponiveis: readonly MeasureId[], marcadas: ReadonlySet<MeasureId>): Array<{ rotulo: string; marcada: boolean }> {
  const out = new Map<string, boolean>();
  for (const m of MEASURES) {
    if (!disponiveis.includes(m.id) || (isWorldMeasure(m.id) && !marcadas.has(m.id))) continue;
    const rotulo = FONTE_CURTA[m.fonte] ?? m.fonte;
    out.set(rotulo, (out.get(rotulo) ?? false) || marcadas.has(m.id));
  }
  return [...out].map(([rotulo, marcada]) => ({ rotulo, marcada }));
}

function Origem({ partes, fontes, className }: { partes: string[]; fontes: Array<{ rotulo: string; marcada: boolean }>; className?: string }) {
  const blocos: ReactNode[] = partes.filter(Boolean);
  if (fontes.length) {
    blocos.push(<span key="fontes">{fontes.map((f, i) => <Fragment key={f.rotulo}>{i ? ', ' : ''}<span className={f.marcada ? 'text-white/70' : undefined}>{f.rotulo}</span></Fragment>)}</span>);
  }
  if (!blocos.length) return null;
  return <p className={cn('truncate text-[11px] text-white/40', className)} data-origem="">
    {blocos.map((b, i) => <Fragment key={i}>{i > 0 && <><span aria-hidden className="px-1.5 text-white/20">|</span><span className="sr-only">, </span></>}{b}</Fragment>)}
  </p>;
}

/* ───────────── painel ───────────── */

/** Linhas que acabaram de receber algo (soma ou entrada): quicam; na soma, com a ondinha no ponto da soltura. */
interface Pouso { ids: ReadonlySet<string>; x?: number; y?: number; n: number }

export function DiseasePanel(props: DiseasePanelProps) {
  const { index, blocos, onBlocosChange, outras, onOutrasChange, todas, onRemoveVariable, modo, onModoChange, groupColumns, autoAdded, saida, onSaidaChange, taxasDisponiveis = [], hasExposures = false } = props;
  const id = useId();
  const reduced = Boolean(useReducedMotion());
  const sectionRef = useRef<HTMLElement>(null);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [arrastando, setArrastando] = useState<string | null>(null);
  const [alvo, setAlvo] = useState<string | null>(null);
  const [pouso, setPouso] = useState<Pouso | null>(null);
  const pousoTimer = useRef<number | undefined>(undefined);
  const options = useMemo(() => diseaseOptions(index), [index]);
  const byItem = useMemo(() => new Map(options.map((d) => [d.item.id, d])), [options]);
  // A árvore curada não mostra as linhas que vieram da CID-10 completa ou do SIGTAP (essas têm navegador próprio).
  const nodes = useMemo(() => diseaseNodes(options.filter((d) => !TABLE_AREA_IDS.has(d.area.id))), [options]);
  const treeItems = useMemo(() => new Set(nodes.flatMap((n) => (n.children ?? []).map((c) => c.id))), [nodes]);
  const nomeDe = (item: string) => byItem.get(item)?.item.rotulo ?? item;
  const nomeBloco = (b: DiseaseBlock) => (b.tipo === 'grupo' ? b.nome : nomeDe(b.item));

  /*
   * Fichas: o nome de uma linha e o chip dessa doença dentro de um grupo compartilham o mesmo layoutId, para a linha
   * "virar" chip ao somar e o chip voltar a ser linha ao desagrupar. `fichas` guarda, para cada "grupo:item", a chave
   * da linha de onde a doença veio; `linhaFicha`, a chave que uma linha nova herdou de um chip.
   */
  const fichas = useRef(new Map<string, string>());
  const linhaFicha = useRef(new Map<string, string>());
  const tituloKey = (rowId: string) => linhaFicha.current.get(rowId) ?? rowId;
  const chipKey = (gid: string, item: string) => fichas.current.get(`${gid}:${item}`) ?? `${gid}:${item}`;

  // Ctrl/⌘+Z desfaz as mudanças feitas nas linhas (vale depois de interagir com este passo).
  const historico = useRef<DiseaseBlock[][]>([]);
  const [, renderizar] = useState(0);
  const ativo = useRef(false);
  const commit = (next: DiseaseBlock[]) => { historico.current.push(blocos); renderizar((n) => n + 1); onBlocosChange(next); };
  const desfazer = () => { const anterior = historico.current.pop(); if (anterior) { renderizar((n) => n + 1); onBlocosChange(anterior); } };
  const desfazerRef = useRef(desfazer); desfazerRef.current = desfazer;
  useEffect(() => {
    const onDown = (e: Event) => { ativo.current = Boolean(sectionRef.current?.contains(e.target as Node)); };
    const onKey = (e: KeyboardEvent) => {
      if (!ativo.current || isEditable(e.target) || !(e.metaKey || e.ctrlKey) || e.shiftKey || e.key.toLowerCase() !== 'z') return;
      e.preventDefault();
      desfazerRef.current();
    };
    document.addEventListener('pointerdown', onDown, true);
    document.addEventListener('focusin', onDown, true);
    document.addEventListener('keydown', onKey);
    return () => { document.removeEventListener('pointerdown', onDown, true); document.removeEventListener('focusin', onDown, true); document.removeEventListener('keydown', onKey); };
  }, []);
  useEffect(() => () => window.clearTimeout(pousoTimer.current), []);

  /** Quique (e ondinha no ponto da soltura) nas linhas que receberam a soma ou acabaram de entrar (depois de assentar). */
  const marcarPouso = (rowIds: readonly string[], ponto?: { x: number; y: number }, atraso = 0) => {
    window.clearTimeout(pousoTimer.current);
    const aplicar = () => {
      setPouso({ ids: new Set(rowIds), ...ponto, n: Date.now() });
      pousoTimer.current = window.setTimeout(() => setPouso(null), 700);
    };
    if (atraso) pousoTimer.current = window.setTimeout(aplicar, atraso); else aplicar();
  };
  /** Linhas novas: entram crescendo e, ao assentar, quicam. */
  const marcarEntrada = (novas: readonly DiseaseBlock[]) => { if (novas.length && !reduced) marcarPouso(novas.map((b) => b.id), undefined, ENTRADA_MS); };

  const mainVars = (item: string, medidas: readonly MeasureId[]) => medidas.flatMap((m) => byItem.get(item)?.measures.get(m)?.[0]?.id ?? []);
  const nomeUnico = (nome: string, ignorar?: string) => {
    const usados = new Set(blocos.filter((b) => b.tipo === 'grupo' && b.id !== ignorar).map((b) => (b as Grupo).nome.toLowerCase()));
    let n = nome; for (let i = 2; usados.has(n.toLowerCase()); i += 1) n = `${nome} ${i}`;
    return n;
  };

  /** Soma a linha `srcId` com a linha `tgtId`: vira (ou cresce) um grupo no lugar da linha de destino. */
  function somar(srcId: string, tgtId: string, ponto?: { x: number; y: number }) {
    const src = blocos.find((b) => b.id === srcId);
    const tgt = blocos.find((b) => b.id === tgtId);
    if (!src || !tgt || src === tgt) return;
    const itensDe = (b: DiseaseBlock) => (b.tipo === 'doenca' ? [b.item] : b.itens);
    const itens = [...new Set([...itensDe(tgt), ...itensDe(src)])];
    let novo: DiseaseBlock;
    if (itens.length < 2 && src.tipo === 'doenca' && tgt.tipo === 'doenca') {
      novo = { ...tgt, variaveis: [...new Set([...tgt.variaveis, ...src.variaveis])] };
    } else {
      const marcadas = [src, tgt].flatMap((b) => (b.tipo === 'doenca' ? b.variaveis : mainVars(b.itens[0]!, b.medidas)));
      const herdadas = [src, tgt].flatMap((b) => (b.tipo === 'grupo' ? b.medidas : []));
      const medidas = [...new Set([...herdadas, ...inheritedMeasures(itens, marcadas, options)])].filter((m) => !groupMeasureIssue({ itens }, m, options));
      const nome = tgt.tipo === 'grupo' ? tgt.nome : src.tipo === 'grupo' ? src.nome : nomeUnico(`${nomeDe(tgt.item)} + ${nomeDe(src.item)}`.slice(0, 60));
      // O grupo fica no lugar (e com o id) da linha de destino: ela "puxa" a outra.
      novo = { tipo: 'grupo', id: tgt.id, nome, itens, medidas: medidas.length ? medidas : inheritedMeasures(itens, [], options) };
      const origem = new Map<string, string>();
      for (const b of [src, tgt]) {
        if (b.tipo === 'doenca') origem.set(b.item, tituloKey(b.id));
        else for (const item of b.itens) origem.set(item, chipKey(b.id, item));
      }
      for (const [item, key] of origem) fichas.current.set(`${novo.id}:${item}`, key);
    }
    commit(blocos.filter((b) => b.id !== src.id).map((b) => (b.id === tgt.id ? novo : b)));
    marcarPouso([novo.id], ponto);
  }

  function duplicar(b: DiseaseBlock) {
    const copia: DiseaseBlock = b.tipo === 'grupo' ? { ...b, id: newId(), nome: nomeUnico(`${b.nome} (cópia)`) } : { ...b, id: newId(), variaveis: [...b.variaveis] };
    const i = blocos.indexOf(b);
    commit([...blocos.slice(0, i + 1), copia, ...blocos.slice(i + 1)]);
  }
  const excluir = (b: DiseaseBlock) => commit(blocos.filter((x) => x.id !== b.id));
  const atualizar = (bid: string, patch: Partial<Doenca> | Partial<Grupo>, registrar = true) => {
    const next = blocos.map((b) => (b.id === bid ? { ...b, ...patch } as DiseaseBlock : b));
    if (registrar) commit(next); else onBlocosChange(next);
  };
  /** Linha nova para uma doença que sai de um grupo: reaproveita o id de onde ela veio, para o chip voltar a ser essa linha. */
  const linhaQueSai = (g: Grupo, item: string, usados: Set<string>, medidas: readonly MeasureId[]): DiseaseBlock => {
    const key = chipKey(g.id, item);
    const rowId = !key.includes(':') && !usados.has(key) ? key : newId();
    usados.add(rowId);
    if (rowId !== key) linhaFicha.current.set(rowId, key);
    return { tipo: 'doenca', id: rowId, item, variaveis: mainVars(item, medidas) };
  };
  /** Desfaz o grupo (ou tira uma doença dele): cada doença volta como linha própria, com os mesmos desfechos. */
  function desagrupar(g: Grupo, soItem?: string) {
    const sai = soItem ? [soItem] : g.itens;
    const ficam = g.itens.filter((x) => !sai.includes(x));
    const dissolve = ficam.length < 2;
    const usados = new Set(blocos.filter((b) => !(dissolve && b.id === g.id)).map((b) => b.id));
    const soltas = (dissolve ? [...ficam, ...sai] : sai).map((item) => linhaQueSai(g, item, usados, g.medidas));
    const i = blocos.indexOf(g);
    const resto: DiseaseBlock[] = dissolve ? [] : [{ ...g, itens: ficam }];
    commit([...blocos.slice(0, i), ...resto, ...soltas, ...blocos.slice(i + 1)]);
  }

  const itensNaTela = new Set(blocos.flatMap((b) => (b.tipo === 'doenca' ? [b.item] : b.itens)));
  /** Tira doenças das linhas (e dos grupos; um grupo que fica com uma doença volta a ser linha). */
  const semItens = (removidas: readonly string[]) => {
    const usados = new Set(blocos.map((b) => b.id));
    return blocos.flatMap((b): DiseaseBlock[] => {
      if (b.tipo === 'doenca') return removidas.includes(b.item) ? [] : [b];
      const itens = b.itens.filter((x) => !removidas.includes(x));
      if (itens.length === b.itens.length || itens.length >= 2) return [{ ...b, itens }];
      usados.delete(b.id);
      return itens.map((item) => linhaQueSai(b, item, usados, b.medidas));
    });
  };
  const novaLinha = (option: DiseaseOption | undefined): DiseaseBlock[] => (option
    ? [{ tipo: 'doenca', id: newId(), item: option.item.id, variaveis: [defaultMeasure(option)?.id].filter((x): x is string => Boolean(x)) }] : []);
  const onTreeToggle = (ids: string[]) => {
    const agora = new Set(ids.filter((x) => byItem.has(x)));
    const adicionadas = [...agora].filter((x) => !itensNaTela.has(x));
    // Só a árvore curada decide sobre os itens dela: linhas da CID-10 completa e do SIGTAP ficam.
    const removidas = [...itensNaTela].filter((x) => treeItems.has(x) && !agora.has(x));
    const novas = adicionadas.flatMap((item) => novaLinha(byItem.get(item)));
    commit([...semItens(removidas), ...novas]);
    marcarEntrada(novas);
  };
  /** Marca ou desmarca um código da CID-10 completa ou do SIGTAP (cada código vira uma linha). */
  const toggleTabela = (item: string) => {
    if (itensNaTela.has(item)) { commit(semItens([item])); return; }
    if (!props.tables) return;
    const option = diseaseOptions(withDatasus(index, props.tables, [item], [])).find((d) => d.item.id === item);
    const novas = novaLinha(option);
    commit([...blocos, ...novas]);
    marcarEntrada(novas);
  };
  const tabelas = useMemo(() => (props.tables ? { cid: cidIndex(props.tables.cid10), sigtap: sigtapIndex(props.tables.sigtap) } : null), [props.tables]);
  const codigosTabela = (prefixo: string) => new Set([...itensNaTela].filter((x) => x.startsWith(prefixo)).map((x) => x.slice(prefixo.length)));
  const nomesDe = (prefixo: string) => blocos.flatMap((b) => (b.tipo === 'doenca' ? [b.item] : b.itens)).filter((x) => x.startsWith(prefixo)).map(nomeDe);

  // Arrastar uma linha sobre outra soma as duas.
  const dragStart = (e: DragEvent<HTMLElement>, b: DiseaseBlock) => {
    if ((e.target as HTMLElement).closest?.('input, button')) { e.preventDefault(); return; }
    e.dataTransfer.effectAllowed = 'move';
    e.dataTransfer.setData('text/plain', b.id);
    attachSleekDragGhost(e, nomeBloco(b));
    setArrastando(b.id);
  };
  const dragOver = (e: DragEvent<HTMLElement>, bid: string) => {
    if (!arrastando || arrastando === bid) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = 'move';
    if (alvo !== bid) setAlvo(bid);
  };
  const drop = (e: DragEvent<HTMLElement>, bid: string) => {
    e.preventDefault();
    const src = arrastando ?? e.dataTransfer.getData('text/plain');
    const rect = e.currentTarget.getBoundingClientRect();
    setArrastando(null); setAlvo(null);
    if (src && src !== bid) somar(src, bid, { x: (e.clientX || 0) - rect.left, y: (e.clientY || 0) - rect.top });
  };

  // Campos dos registros (microdado: colunas de cada linha; agregado: médias e somas por linha). Só aparecem as
  // fontes dos desfechos marcados (Internações → SIH, Casos do Painel → Painel Oncologia…) e, no SINAN, só os campos
  // do agravo escolhido (encerramento de tuberculose só com tuberculose). Sem doença, nenhum campo.
  const desfechosMarcados = [
    ...blocos.flatMap((b) => (b.tipo === 'doenca' ? b.variaveis.map((v) => index.byId.get(v)) : [])),
    ...groupColumns,
  ].filter((v): v is VariableDefinition => Boolean(v) && v!.fonte !== 'internacional');
  const fontesDoencas = new Set<string>(desfechosMarcados.map((v) => v.fonte));
  const agravosMarcados = new Set(desfechosMarcados.filter((v) => v.fonte === 'sinan').map((v) => String(v.coleta.agravo ?? '')).filter(Boolean));
  const chaveFontes = `${[...fontesDoencas].sort().join()}|${[...agravosMarcados].sort().join()}`;
  const fieldGroups = useMemo(() => {
    const items = new Map((index.catalog.areas ?? []).flatMap((a) => a.itens).map((it) => [it.id, it]));
    return RECORD_FIELDS.filter(({ fonte }) => fontesDoencas.has(fonte)).flatMap(({ fonte, item, label }) => {
      const vars = (items.get(item)?.variaveis ?? []).map((vid) => index.byId.get(vid))
        .filter((v): v is VariableDefinition => Boolean(v) && v!.fonte === fonte && v!.coleta.tipo === 'campo'
          && (modo === 'microdado' || v!.agregacao !== 'nao-agrega')
          && (!v!.coleta.agravo || agravosMarcados.has(String(v!.coleta.agravo))));
      return vars.length ? [{ fonte, label, vars }] : [];
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [index, modo, chaveFontes]);
  // Desmarcou o último desfecho de uma fonte (ou o agravo): os campos dela saem da seleção, para a coleta não puxar
  // registros que ninguém pediu. Se a fonte voltar, os campos-chave voltam a ser sugeridos.
  const camposPorFonte = useMemo(() => {
    const items = new Map((index.catalog.areas ?? []).flatMap((a) => a.itens).map((it) => [it.id, it]));
    return RECORD_FIELDS.map(({ fonte, item }) => ({ fonte, vars: (items.get(item)?.variaveis ?? []).map((vid) => index.byId.get(vid))
      .filter((v): v is VariableDefinition => Boolean(v) && v!.fonte === fonte && v!.coleta.tipo === 'campo') }));
  }, [index]);
  const fontesAntes = useRef({ fontes: fontesDoencas, agravos: agravosMarcados });
  const outrasSet = new Set(outras);
  const grupoDaIdade = fieldGroups.find((g) => g.vars.some((v) => v.coluna === 'idade_anos'))?.fonte;
  const toggleCampo = (vid: string) => onOutrasChange(outrasSet.has(vid) ? outras.filter((x) => x !== vid) : [...outras, vid]);

  // Formato da saída: duas badges; clicar escolhe o formato e abre a grade de campos dele (clicar de novo recolhe).
  const [formatoAberto, setFormatoAberto] = useState<OutputMode | null>(null);
  const [formatoMontado, setFormatoMontado] = useState(false);
  const gradeAberta = formatoAberto !== null && formatoAberto === modo;
  const escolherFormato = (v: OutputMode) => {
    if (modo === v && formatoAberto === v) { setFormatoAberto(null); return; }
    if (modo !== v) onModoChange(v);
    setFormatoAberto(v);
    setFormatoMontado(true);
  };
  // Campos-chave já marcados na primeira abertura de cada formato e fonte (se nada daquela fonte estiver marcado).
  const chavesAplicadas = useRef(new Set<string>());
  const outrasRef = useRef(outras);
  outrasRef.current = outras;
  useEffect(() => {
    if (!gradeAberta) return;
    const atuais = outrasRef.current;
    const novos: string[] = [];
    for (const g of fieldGroups) {
      const chave = `${modo}:${g.fonte}`;
      if (chavesAplicadas.current.has(chave)) continue;
      chavesAplicadas.current.add(chave);
      const ids = new Set(g.vars.map((v) => v.id));
      if (atuais.some((x) => ids.has(x))) continue;
      novos.push(...(KEY_FIELDS[modo][g.fonte] ?? []).filter((x) => ids.has(x)));
    }
    if (novos.length) onOutrasChange([...atuais, ...novos]);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [gradeAberta, modo, fieldGroups]);
  useEffect(() => {
    const antes = fontesAntes.current;
    fontesAntes.current = { fontes: fontesDoencas, agravos: agravosMarcados };
    const fontesPerdidas = new Set([...antes.fontes].filter((f) => !fontesDoencas.has(f)));
    const agravosPerdidos = new Set([...antes.agravos].filter((a) => !agravosMarcados.has(a)));
    if (!fontesPerdidas.size && !agravosPerdidos.size) return;
    const sair = new Set(camposPorFonte.flatMap(({ fonte, vars }) => vars
      .filter((v) => fontesPerdidas.has(fonte) || (v.coleta.agravo && agravosPerdidos.has(String(v.coleta.agravo))))
      .map((v) => v.id)));
    for (const f of fontesPerdidas) for (const m of ['agregado', 'microdado']) chavesAplicadas.current.delete(`${m}:${f}`);
    const atuais = outrasRef.current;
    if (atuais.some((x) => sair.has(x))) onOutrasChange(atuais.filter((x) => !sair.has(x)));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [chaveFontes]);

  // Aba do mundo: as séries extras da OMS de cada doença, a população e a cobertura (quem fica sem dado no período).
  const extrasMundo = (item: string) => (WORLD_EXTRAS[item] ?? []).map((vid) => index.byId.get(vid)).filter((v): v is VariableDefinition => Boolean(v));
  const algumMundo = groupColumns.some((v) => v.fonte === 'internacional')
    || blocos.some((b) => b.tipo === 'doenca' && b.variaveis.some((vid) => index.byId.get(vid)?.fonte === 'internacional'));
  const [cobertura, setCobertura] = useState<WhoCoverage | null>(null);
  useEffect(() => {
    if (!algumMundo || cobertura) return;
    let vivo = true;
    loadWhoCoverage().then((c) => { if (vivo) setCobertura(c); }).catch(() => { /* sem a tabela, a linha de cobertura some */ });
    return () => { vivo = false; };
  }, [algumMundo, cobertura]);
  const [anoInicio, anoFim] = props.anos;
  // Com linhas por continente ou mundo, a soma usa todos os países; só por país, os do passo 2 (vazio = todos).
  const avaliar = props.mundo.linhas.some((l) => l !== 'pais') ? [] : props.paises;
  const semDado = cobertura ? countriesWithoutData(cobertura, avaliar, anoInicio, anoFim) : null;
  const populacaoOms = outras.includes('who_populacao');
  const mundoCtx: MundoCtxValue = {
    opcoes: props.mundo, onChange: props.onMundoChange, semDado,
    avaliados: avaliar.length || COUNTRIES.length,
    periodo: anoInicio === anoFim ? String(anoInicio) : `${anoInicio}–${anoFim}`,
    populacao: populacaoOms, onPopulacao: () => onOutrasChange(populacaoOms ? outras.filter((x) => x !== 'who_populacao') : [...outras, 'who_populacao']),
  };

  /*
   * Chegada pela busca do topo (ver chegada.tsx): o usuário sempre vê a variável entrando.
   * - Recorte de doença: doença nova abre "Doenças e procedimentos", revela e marca a doença ali, e a linha entra;
   *   doença já na tela rola até a linha e liga o chip. Em ambos, a linha quica e o chip acende.
   * - Campo de registro: abre a grade do formato da saída e marca a caixa (sem os campos-chave automáticos).
   * - Qualquer outra (sem painel próprio): rola até "Variáveis selecionadas" e a etiqueta entra em primeiro, acesa.
   */
  const campoDoencasRef = useRef<HTMLDivElement>(null);
  const formatoRef = useRef<HTMLDivElement>(null);
  const rodapeRef = useRef<HTMLDivElement>(null);
  const blocosRef = useRef(blocos);
  blocosRef.current = blocos;
  const [revelarDoenca, setRevelarDoenca] = useState<{ id: string; n: number } | null>(null);
  const [revelarVid, setRevelarVid] = useState<{ vid: string; n: number } | null>(null);
  const [rodapeFrente, setRodapeFrente] = useState<string | null>(null);
  const noPainel = (seletor: string) => sectionRef.current?.querySelector<HTMLElement>(seletor) ?? null;
  const linhaDoItem = (item: string) => blocosRef.current.find((b) => b.tipo === 'doenca' && b.item === item);
  useDonoDeChegada(0, {
    cuida: (vid) => Boolean(diseaseOfSearchVariable(options, index.byId.get(vid))),
    mostrar: async (vid, marcar) => {
      const d = diseaseOfSearchVariable(options, index.byId.get(vid))!;
      const existente = linhaDoItem(d.item.id);
      if (existente) {
        await rolarAte(noPainel(`[data-linha="${CSS.escape(existente.id)}"]`));
        setRevelarVid({ vid, n: Date.now() });
        await espera(TEMPOS.abrir);
        marcar();
      } else if (treeItems.has(d.item.id)) {
        // Doença nova da lista pronta: marcada à vista no seletor, como se o usuário a tivesse escolhido ali.
        await rolarAte(campoDoencasRef.current);
        setPickerOpen(true);
        await espera(TEMPOS.abrir);
        setRevelarDoenca({ id: d.item.id, n: Date.now() });
        await espera(TEMPOS.revelar);
        marcar();
        await espera(TEMPOS.marcar);
        setPickerOpen(false);
        setRevelarDoenca(null);
      } else {
        marcar();
      }
      await proximoQuadro();
      const linha = linhaDoItem(d.item.id);
      if (!linha) return;
      setRevelarVid({ vid, n: Date.now() });
      await rolarAte(noPainel(`[data-linha="${CSS.escape(linha.id)}"]`));
      if (!reduced) marcarPouso([linha.id]);
      await proximoQuadro();
      realcar(noPainel(`[data-linha="${CSS.escape(linha.id)}"] [data-vid="${CSS.escape(vid)}"]`));
    },
  });
  useDonoDeChegada(2, {
    // Campos do registro e as colunas calculadas da saída (taxas por população, lags, média móvel) moram no Formato.
    cuida: (vid) => fieldGroups.some((g) => g.vars.some((v) => v.id === vid)) || (Boolean(saida) && DERIVATIONS.some((d) => d.id === vid && (d.exposures ? hasExposures : true))),
    mostrar: async (vid, marcar) => {
      // Abrir a grade pela busca não marca os campos-chave: só a variável escolhida entra.
      for (const g of fieldGroups) chavesAplicadas.current.add(`${modo}:${g.fonte}`);
      setFormatoAberto(modo);
      setFormatoMontado(true);
      await rolarAte(formatoRef.current);
      await espera(TEMPOS.abrir);
      const caixa = noPainel(`[data-campo="formato"] [data-vid="${CSS.escape(vid)}"]`);
      caixa?.scrollIntoView?.({ block: 'nearest', inline: 'center', behavior: reduced ? 'auto' : 'smooth' });
      await rolarAte(caixa);
      marcar();
      await proximoQuadro();
      realcar(caixa, 'lacir-chegou-caixa');
    },
  });
  useDonoDeChegada(99, {
    cuida: () => true,
    mostrar: async (vid, marcar) => {
      await rolarAte(rodapeRef.current);
      setRodapeFrente(vid);
      marcar();
      await proximoQuadro();
      const etiqueta = rodapeRef.current?.querySelector('[aria-label="Variáveis selecionadas"] > .mn-active-tag');
      realcar(etiqueta);
    },
  });

  const colunas = blocos.reduce((n, b) => n + (b.tipo === 'doenca' ? b.variaveis.length : 0), 0) + groupColumns.length;
  const treeSelected = withParents(nodes, itensNaTela);
  const arrastado = arrastando ? blocos.find((b) => b.id === arrastando) : undefined;

  // layoutIds na tela: um por nome de linha e um por chip (sem repetir, mesmo com fichas antigas depois de desfazer).
  const layoutUsados = new Set(blocos.filter((b) => b.tipo === 'doenca').map((b) => `nome-${tituloKey(b.id)}`));
  const chipLayout = (g: Grupo): Map<string, string> => new Map(g.itens.map((item) => {
    let key = `nome-${chipKey(g.id, item)}`;
    if (layoutUsados.has(key)) key = `nome-${g.id}:${item}`;
    layoutUsados.add(key);
    return [item, key];
  }));

  return <section ref={sectionRef} aria-labelledby={`${id}-t`} style={{ fontFamily: FILTER_PANEL_FONT }}
    className="space-y-4 rounded-[28px] border border-white/[0.06] bg-[#07070a] p-4 shadow-[0_28px_90px_-48px_rgba(0,0,0,0.95)] sm:p-5">
    <div className="flex flex-wrap items-baseline justify-between gap-2">
      <h2 id={`${id}-t`} className="text-[15px] font-semibold text-white">1. Doenças e desfechos</h2>
      {/* "Desfazer" e a contagem entram deslizando; o vizinho escorrega (layout) em vez de pular. */}
      <LayoutGroup id="lacir-doencas-cabecalho">
        <div className="flex items-center gap-2">
          <AnimatePresence initial={false} mode="popLayout">
            {historico.current.length > 0 && <motion.span key="desfazer" layout={!reduced} className="inline-flex"
              initial={reduced ? false : { opacity: 0, x: 8, filter: 'blur(2px)' }} animate={{ opacity: 1, x: 0, filter: 'blur(0px)' }}
              exit={reduced ? { opacity: 0 } : { opacity: 0, x: 8, filter: 'blur(2px)' }} transition={{ duration: 0.26, ease: EASE_MNEUMA }}>
              <Hint text={{ texto: 'Desfazer a última mudança nas linhas (Ctrl+Z ou ⌘Z).' }}>
                <button type="button" onClick={desfazer}
                  className="lacir-linha-acao inline-flex items-center gap-1 rounded-lg px-2 py-1 text-[11.5px] text-white/50 outline-none transition-colors hover:text-white focus-visible:ring-1 focus-visible:ring-white/40">
                  <Undo2 aria-hidden className="size-3.5" /> Desfazer
                </button>
              </Hint>
            </motion.span>}
            {colunas > 0 && <motion.span key="colunas" layout={!reduced} className={cn(countPill, 'inline-flex items-baseline gap-1')}
              initial={reduced ? false : { opacity: 0, x: 8, scale: 0.96 }} animate={{ opacity: 1, x: 0, scale: 1 }}
              exit={reduced ? { opacity: 0 } : { opacity: 0, x: 8, scale: 0.96 }} transition={{ duration: 0.26, ease: EASE_MNEUMA }}>
              <span className="sr-only" aria-live="polite">{colunas} {colunas === 1 ? 'coluna de desfecho' : 'colunas de desfecho'}</span>
              <span aria-hidden className="inline-flex items-baseline gap-1"><NumeroRolante valor={colunas} reduced={reduced} />{colunas === 1 ? 'coluna de desfecho' : 'colunas de desfecho'}</span>
            </motion.span>}
          </AnimatePresence>
          {props.privateMode && <PrivatePacks {...props} />}
        </div>
      </LayoutGroup>
    </div>
    <p className="max-w-3xl text-[12.5px] leading-relaxed text-white/45">
      Escolha as doenças, agravos ou procedimentos e o que contar de cada um: a lista pronta, a CID-10 inteira ou o SIGTAP inteiro. Para somar numa coluna só, arraste uma linha sobre a outra (ou use <Merge aria-hidden className="inline size-3.5 align-[-2px]" />).
    </p>

    <div ref={campoDoencasRef} data-campo="variaveis" className="rounded-2xl">
      <AnchoredFilterPopover open={pickerOpen} onOpenChange={setPickerOpen} ariaLabel="Doenças e procedimentos" contentClassName="w-[min(600px,calc(100vw-1.5rem))]"
        trigger={<FilterTrigger label="Doenças e procedimentos" placeholder="Lista pronta: doenças, agravos do SINAN e procedimentos" open={pickerOpen} icon={Layers} compact
          selectedLabels={blocos.filter((b) => b.tipo === 'grupo' || treeItems.has(b.item)).map(nomeBloco)} />}>
        <TopicTreeSelector nodes={nodes} selected={treeSelected} onToggle={onTreeToggle} selectionMode="items" revelar={revelarDoenca}
          searchPlaceholder="Doença, sinônimo ou CID (ex.: piotórax, J86, dengue)…" emptyLabel="Nenhuma doença encontrada" />
      </AnchoredFilterPopover>
      <div className="mt-2 grid gap-2 sm:grid-cols-2">
        <TableBrowser titulo="CID-10 completa (todas as doenças)" icon={BookOpen} disabled={!tabelas} rotuloRaiz="Capítulos da CID-10"
          roots={tabelas?.cid.chapters ?? []} children={tabelas?.cid.children} all={tabelas?.cid.all ?? []}
          selected={codigosTabela(CID_ITEM)} onToggle={(code) => toggleTabela(`${CID_ITEM}${code}`)} selectedLabels={nomesDe(CID_ITEM)} pedido={props.pedidoCid}
          placeholder="Buscar CID ou doença (ex.: I21, infarto, J86.0)"
          nota="Cada marca vira uma linha: um capítulo, um grupo, uma categoria (J86) ou uma subcategoria (J86.0). Internações (SIH), óbitos (SIM), óbitos no mundo (OMS) e, quando couber, Painel Oncologia e nascidos (SINASC)." />
        <TableBrowser titulo="Procedimentos do SUS (SIGTAP)" icon={Scissors} disabled={!tabelas} rotuloRaiz="Grupos do SIGTAP"
          roots={tabelas?.sigtap.roots ?? []} children={tabelas?.sigtap.children} all={tabelas?.sigtap.all ?? []}
          selected={codigosTabela(SIGTAP_ITEM)} onToggle={(code) => toggleTabela(`${SIGTAP_ITEM}${code}`)} selectedLabels={nomesDe(SIGTAP_ITEM)}
          placeholder="Buscar código ou nome (ex.: 0412, lobectomia)"
          nota={`Procedimentos que podem ser o principal de uma internação (AIH). Um grupo soma todos os procedimentos dele. ${props.tables?.sigtap.fonte.rotulo ?? ''}.`} />
      </div>
    </div>

    {/* Primeira doença: o quadro vazio recolhe enquanto a lista cresce (e o contrário ao tirar a última). */}
    <AnimatePresence initial={false}>
    {blocos.length > 0 ? <motion.div key="lista" className="space-y-1.5"
      initial={reduced ? { opacity: 0 } : { opacity: 0, height: 0 }} animate={{ opacity: 1, height: 'auto', transitionEnd: { overflow: 'visible' } }}
      exit={reduced ? { opacity: 0 } : { opacity: 0, height: 0 }} style={{ overflow: 'hidden' }} transition={{ duration: reduced ? 0.12 : 0.32, ease: EASE_MNEUMA }}>
      <p className="min-h-4 text-[11px] text-white/45" aria-live="polite">{arrastado ? `Solte sobre outra linha para somar com “${nomeBloco(arrastado)}”.` : ''}</p>
      <MundoCtx.Provider value={mundoCtx}>
      <LayoutGroup id="lacir-doencas">
        <ul className="relative divide-y divide-white/[0.05] overflow-hidden rounded-2xl border border-white/[0.06] bg-white/[0.015]" aria-label="Doenças escolhidas">
          <AnimatePresence initial={false} mode="popLayout">
            {blocos.map((b) => {
              const option = b.tipo === 'doenca' ? byItem.get(b.item) : undefined;
              if (b.tipo === 'doenca' && !option) return null;
              const outrasLinhas = blocos.filter((x) => x.id !== b.id);
              const acoes = <div className="flex shrink-0 items-center self-end sm:self-start">
                {outrasLinhas.length > 0 && <SomarCom nome={nomeBloco(b)} opcoes={outrasLinhas.map((x) => ({ id: x.id, nome: nomeBloco(x), grupo: x.tipo === 'grupo' }))} onEscolher={(tgt) => somar(b.id, tgt)} />}
                <Hint text={{ texto: 'Duplicar linha' }}>
                  <button type="button" onClick={() => duplicar(b)} aria-label={`Duplicar ${nomeBloco(b)}`} className={iconButton}><Copy aria-hidden className="size-3.5" /></button>
                </Hint>
                {b.tipo === 'grupo' && <Hint text={{ texto: 'Desfazer o grupo: cada doença volta a ser uma linha.' }}>
                  <button type="button" onClick={() => desagrupar(b)} aria-label={`Desagrupar ${b.nome}`} className={iconButton}><Ungroup aria-hidden className="size-3.5" /></button>
                </Hint>}
                <Hint text={{ texto: 'Excluir linha (Ctrl+Z desfaz)' }}>
                  <button type="button" onClick={() => excluir(b)} aria-label={`Excluir ${nomeBloco(b)}`}
                    className={cn(iconButton, 'lacir-linha-acao--excluir hover:text-red-300 focus-visible:text-red-300')}><Trash2 aria-hidden className="size-3.5" /></button>
                </Hint>
              </div>;
              return <Linha key={b.id} linhaId={b.id} rotulo={b.tipo === 'grupo' ? `Grupo ${b.nome}` : option!.item.rotulo} reduced={reduced} grupo={b.tipo === 'grupo'}
                isAlvo={alvo === b.id && arrastando !== b.id} arrastada={arrastando === b.id} pouso={pouso?.ids.has(b.id) ? pouso : null}
                dnd={{
                  onDragStartCapture: (e) => dragStart(e, b),
                  onDragEndCapture: () => { setArrastando(null); setAlvo(null); },
                  onDragOver: (e) => dragOver(e, b.id),
                  onDragLeave: (e) => { if (!e.currentTarget.contains(e.relatedTarget as Node)) setAlvo((a) => (a === b.id ? null : a)); },
                  onDrop: (e) => drop(e, b.id),
                }}>
                {b.tipo === 'doenca'
                  ? <DoencaRow bloco={b} option={option!} autoAdded={autoAdded} tituloId={reduced ? undefined : `nome-${tituloKey(b.id)}`}
                    extrasMundo={extrasMundo(b.item)} onVariaveis={(ids) => atualizar(b.id, { variaveis: ids })} revelarVid={revelarVid}
                    onToggle={(vid) => atualizar(b.id, { variaveis: b.variaveis.includes(vid) ? b.variaveis.filter((x) => x !== vid) : [...b.variaveis, vid] })} acoes={acoes} />
                  : <GrupoRow grupo={b} byItem={byItem} options={options} acoes={acoes} chipIds={reduced ? null : chipLayout(b)}
                    colunas={groupColumns.filter((v) => v.grupo_doencas === b.id)}
                    onRename={(nome) => atualizar(b.id, { nome }, false)}
                    onToggleMeasure={(m) => atualizar(b.id, { medidas: b.medidas.includes(m) ? b.medidas.filter((x) => x !== m) : [...b.medidas, m] })}
                    onMedidas={(medidas) => atualizar(b.id, { medidas })}
                    onRemoveMember={(item) => desagrupar(b, item)} />}
              </Linha>;
            })}
          </AnimatePresence>
        </ul>
      </LayoutGroup>
      </MundoCtx.Provider>
    </motion.div> : <motion.button key="vazio" type="button" onClick={() => setPickerOpen(true)}
      initial={reduced ? { opacity: 0 } : { opacity: 0, height: 0 }} animate={{ opacity: 1, height: 'auto' }}
      exit={reduced ? { opacity: 0 } : { opacity: 0, height: 0, paddingTop: 0, paddingBottom: 0 }} style={{ overflow: 'hidden' }} transition={{ duration: reduced ? 0.12 : 0.32, ease: EASE_MNEUMA }}
      className="flex w-full flex-col items-center gap-2 rounded-2xl border border-dashed border-white/[0.1] px-4 py-7 text-center text-white/45 outline-none transition-colors hover:border-white/25 hover:text-white/80 focus-visible:ring-1 focus-visible:ring-white/40">
      <Plus aria-hidden className="size-4" />
      <span className="text-[12.5px] font-medium">Comece pelas doenças: qualquer CID-10, agravo do SINAN ou procedimento do SUS.</span>
      <span className="text-[11px] text-white/35">Rede de saúde (CNES), território, calendário e países ficam nos passos seguintes e na busca no alto da página.</span>
    </motion.button>}
    </AnimatePresence>

    <div ref={formatoRef} className="space-y-2 border-t border-white/[0.05] pt-4" data-campo="formato">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
        <p className={fieldLabel}>Formato da saída</p>
        <div role="radiogroup" aria-label="Formato da saída" className="flex flex-wrap gap-1.5">
          {([['agregado', 'Agregado (unidade × período)'], ['microdado', 'Microdado (1 linha por registro)']] as const).map(([v, label]) =>
            <Hint key={v} id={`formato.${v}`}><button type="button" role="radio" aria-checked={modo === v} aria-expanded={gradeAberta && modo === v} aria-controls={`${id}-campos`}
              onClick={() => escolherFormato(v)} className={cn(chip(modo === v), 'gap-1.5')}>
              {label}
              <ChevronDown aria-hidden className={cn('size-3 opacity-60 transition-transform duration-200', gradeAberta && modo === v && 'rotate-180')} />
            </button></Hint>)}
        </div>
      </div>
      {formatoMontado && <TreeBranch open={gradeAberta}>
        <div id={`${id}-campos`} role="group" aria-label={modo === 'microdado' ? 'Campos de cada registro' : 'Medidas por linha'} inert={!gradeAberta}
          className="mn-topic-picker space-y-3 pt-2">
          <p className="text-[11.5px] leading-snug text-white/45">{modo === 'microdado'
            ? 'Campos de cada registro: cada um vira uma coluna da planilha.'
            : 'Médias e somas dos registros em cada linha (unidade × período), além das contagens.'}</p>
          {fieldGroups.length ? fieldGroups.map((g) => <div key={g.fonte} className="min-w-0 space-y-1">
            <p className={fieldLabel}>{g.label} <span className="font-normal text-white/30">· {g.vars.length} {g.vars.length === 1 ? 'campo' : 'campos'}</span></p>
            <GradeRolavel label={g.label} itens={g.vars.length}>
              {g.vars.map((v) => {
                const on = outrasSet.has(v.id);
                return <button key={v.id} type="button" role="checkbox" data-vid={v.id} aria-checked={on} onClick={() => toggleCampo(v.id)}
                  className="mn-tree-row group/row flex h-8 min-w-0 items-center gap-2.5 rounded-md pr-2 text-left outline-none focus-visible:ring-1 focus-visible:ring-white/30">
                  <FilterCheck checked={on} className="shrink-0" />
                  <span className={cn('truncate text-[12.5px] font-medium tracking-[-0.015em] transition-colors duration-150', on ? 'text-white' : 'text-white/55 group-hover/row:text-white/80')}>{v.rotulo_pt}</span>
                </button>;
              })}
            </GradeRolavel>
            {/* Microdado: a faixa etária é uma coluna do registro, ligada aqui, no 1º grupo que tem a idade. */}
            {modo === 'microdado' && saida && onSaidaChange && g.fonte === grupoDaIdade && <FaixaDoRegistro saida={saida} onSaidaChange={onSaidaChange}
              idade={g.vars.find((v) => v.coluna === 'idade_anos')!} idadeMarcada={outrasSet.has(g.vars.find((v) => v.coluna === 'idade_anos')!.id)}
              marcarIdade={(vid) => { if (!outrasSet.has(vid)) onOutrasChange([...outras, vid]); }} />}
          </div>) : fontesDoencas.size === 0
            ? <p className="text-[12px] leading-relaxed text-white/40">Escolha as doenças e os desfechos acima: os campos aparecem conforme o que for marcado. Internações mostram os campos do SIH; Óbitos, os do SIM; Casos do Painel, os do Painel Oncologia; e assim por diante.</p>
            : <p className="text-[12px] text-white/35">Os desfechos marcados não têm registros individuais com campos (ex.: só óbitos no mundo).</p>}
          {saida && onSaidaChange && <OutputOptions modo={modo} saida={saida} onSaidaChange={onSaidaChange} taxasDisponiveis={taxasDisponiveis}
            hasRecords={fontesDoencas.size > 0} hasExposures={hasExposures} selected={outras} onSelectedChange={onOutrasChange} />}
        </div>
      </TreeBranch>}
    </div>

    <div ref={rodapeRef} className="flex flex-col gap-2 border-t border-white/[0.05] pt-3 sm:flex-row sm:items-center">
      <div className="hide-scrollbar flex min-h-8 min-w-0 flex-1 items-center gap-1.5 overflow-x-auto">
        {todas.length === 0 ? <span className="text-[12px] text-white/30">Nenhuma variável selecionada. Comece pelas doenças ou use a busca no alto da página.</span>
          : <ChipOverflowList className="flex-nowrap" aria-label="Variáveis selecionadas" title="Outras variáveis selecionadas" priorizar={rodapeFrente}
            items={todas.map((vid) => ({ id: vid, label: `${(index.byId.get(vid) ?? groupColumns.find((v) => v.id === vid))?.rotulo_pt ?? vid}${autoAdded.has(vid) ? ' (auto)' : ''}`, onRemove: () => onRemoveVariable(vid) }))} />}
      </div>
      <div className="flex shrink-0 items-center gap-3">
        <span className="text-[12px] text-white/55" aria-live="polite"><strong className="text-white">{todas.length}</strong> selecionada{todas.length === 1 ? '' : 's'}</span>
        {(todas.length > 0 || blocos.length > 0) && <button type="button" onClick={() => { commit([]); onOutrasChange([]); }}
          className="inline-flex items-center gap-1 rounded-full px-1 text-[12px] font-medium text-white/45 outline-none hover:text-white/80 focus-visible:ring-1 focus-visible:ring-white/30">
          <X aria-hidden className="h-3 w-3" /> Limpar tudo
        </button>}
      </div>
    </div>
  </section>;
}

/**
 * Número que troca na vertical (a mesma troca do gatilho dos filtros): subindo, o novo entra por baixo e o antigo sai
 * por cima; descendo, o contrário.
 */
function NumeroRolante({ valor, reduced }: { valor: number; reduced: boolean }) {
  const anterior = useRef(valor);
  const direcao = valor >= anterior.current ? 1 : -1;
  useEffect(() => { anterior.current = valor; }, [valor]);
  if (reduced) return <span className="tabular-nums">{valor}</span>;
  return <span className="relative inline-flex overflow-hidden tabular-nums">
    <AnimatePresence initial={false} mode="popLayout" custom={direcao}>
      <motion.span key={valor} custom={direcao} className="inline-block"
        variants={{ entra: (d: number) => ({ y: `${d * 100}%`, opacity: 0 }), fica: { y: '0%', opacity: 1 }, sai: (d: number) => ({ y: `${d * -100}%`, opacity: 0 }) }}
        initial="entra" animate="fica" exit="sai" transition={{ duration: 0.28, ease: EASE_MNEUMA }}>{valor}</motion.span>
    </AnimatePresence>
  </span>;
}

/* ───────────── linhas ───────────── */

interface RowDnd {
  onDragStartCapture: (e: DragEvent<HTMLElement>) => void;
  onDragEndCapture: () => void;
  onDragOver: (e: DragEvent<HTMLElement>) => void;
  onDragLeave: (e: DragEvent<HTMLElement>) => void;
  onDrop: (e: DragEvent<HTMLElement>) => void;
}

/**
 * Uma linha da lista (doença ou grupo): entra, sai e muda de lugar animada. O mesmo `li` serve aos dois conteúdos, para
 * a linha de destino continuar no lugar quando vira grupo. O motion usa onDragStart/onDragEnd para o arrasto dele, por
 * isso o arrasto nativo entra na fase de captura. Linhas saindo ficam fora da árvore de acessibilidade.
 */
function Linha({ ref, linhaId, rotulo, reduced, grupo, isAlvo, arrastada, pouso, dnd, children }: {
  ref?: Ref<HTMLLIElement>; linhaId: string; rotulo: string; reduced: boolean; grupo: boolean; isAlvo: boolean; arrastada: boolean; pouso: Pouso | null; dnd: RowDnd; children: ReactNode;
}) {
  const presente = useIsPresent();
  // Entra crescendo da altura 0 (as linhas de baixo descem junto, sem salto) e sai encolhendo de leve.
  return <motion.li ref={ref} layout={reduced ? false : 'position'} style={{ overflow: 'hidden' }}
    initial={reduced ? false : { opacity: 0, height: 0 }} animate={{ opacity: 1, height: 'auto' }}
    exit={reduced ? { opacity: 0 } : { opacity: 0, scale: 0.98 }}
    transition={{ duration: reduced ? 0.12 : ENTRADA_S, ease: EASE_MNEUMA }}
    aria-label={rotulo} aria-hidden={presente ? undefined : true} inert={!presente} data-linha={linhaId}
    draggable={presente} {...(presente ? dnd : {})}>
    <div className={cn('lacir-linha group/linha relative flex flex-col gap-2 px-3 py-2.5 sm:flex-row sm:items-start',
      grupo ? 'bg-white/[0.025]' : 'hover:bg-white/[0.02]', arrastada && 'lacir-linha--arrastada', isAlvo && 'lacir-linha--alvo', pouso && 'lacir-linha--pouso')}>
      {pouso?.x !== undefined && !reduced && <span aria-hidden className="pointer-events-none absolute inset-0 overflow-hidden">
        <span key={pouso.n} className="lacir-linha-onda" style={{ left: pouso.x, top: pouso.y }} />
      </span>}
      {children}
    </div>
  </motion.li>;
}

function Alca() {
  return <span aria-hidden title="Arraste sobre outra linha para somar" className="mt-1 hidden cursor-grab text-white/20 transition-colors group-hover/linha:text-white/55 active:cursor-grabbing sm:block">
    <GripVertical className="size-4" />
  </span>;
}

/**
 * Desfecho do mundo (OMS): o mesmo chip dos outros desfechos, com o globinho girando. Ligado e com países sem dado da
 * OMS no período, fica cinza com um ponto "incompleto" (a dica diz quantos faltam).
 */
function ChipMundo({ on, disabled, hint, onClick }: { on: boolean; disabled?: boolean; hint: string; onClick: () => void }) {
  const ctx = useContext(MundoCtx);
  const faltam = ctx?.semDado?.length ?? 0;
  const incompleto = on && faltam > 0;
  const texto = incompleto ? `${hint} Incompleto: ${ctx!.avaliados - faltam} de ${ctx!.avaliados} países com dado da OMS em ${ctx!.periodo} (${Math.round((faltam / ctx!.avaliados) * 100)}% faltantes).` : hint;
  return <Hint text={{ texto }}>
    <button type="button" aria-pressed={on} aria-label="Óbitos no mundo (OMS)" data-cobertura={on ? (incompleto ? 'incompleta' : 'completa') : undefined} disabled={disabled} onClick={onClick}
      className={cn(chip(on && !incompleto), 'gap-1.5', incompleto && '!border-white/20 !bg-white/[0.05] !text-white/55', disabled && 'cursor-not-allowed opacity-40')}>
      <SpinningGlobe size={14} duration={on ? 6 : 12} className={cn('shrink-0', (!on || incompleto) && 'opacity-60 grayscale')} />
      Óbitos no mundo
      {incompleto && <span aria-hidden className="size-1.5 rounded-full bg-white/40" title="incompleto" />}
    </button>
  </Hint>;
}

const SeparadorMundo = () => <span aria-hidden className="mx-0.5 h-4 w-px self-center bg-white/10" />;

/** Opções da aba do mundo, iguais para todas as linhas (cada linha só escolhe as medidas dela). */
interface MundoCtxValue {
  opcoes: WorldOptions;
  onChange: (mundo: WorldOptions) => void;
  populacao: boolean;
  onPopulacao: () => void;
  /** Países sem nenhum dado da OMS no período (null enquanto a cobertura carrega) e quantos foram avaliados. */
  semDado: readonly string[] | null;
  avaliados: number;
  periodo: string;
}
const MundoCtx = createContext<MundoCtxValue | null>(null);

/** Linhas da aba do mundo, cada uma com a dica (e a mini tabela de exemplo) do dicionário de dicas. */
const LINHAS_MUNDO: ReadonlyArray<[WorldRowLevel, string, HintKey]> = [
  ['pais', 'Por país', 'mundo.pais'],
  ['continente', 'Por continente', 'mundo.continente'],
  ['mundo', 'Mundo todo', 'mundo.mundo'],
];

interface MedidaMundo { key: string; label: string; on: boolean; hint: HintText; disabled?: boolean; onClick: () => void; coluna?: string; oms?: boolean }

/**
 * Mini prévia da aba do mundo com as opções de agora: as colunas que a planilha vai ter e uma linha de cada tipo
 * (país que reportou, país sem dado, continente, mundo). Ensina pela tabela em vez de texto.
 */
function MiniAbaMundo({ opcoes, medidas, semDado }: { opcoes: WorldOptions; medidas: readonly MedidaMundo[]; semDado: readonly string[] | null }) {
  const ligadas = medidas.filter((m) => m.on && m.coluna);
  if (!ligadas.length) return null;
  const somas = opcoes.linhas.some((l) => l !== 'pais');
  const oms = ligadas.some((m) => m.oms);
  const extras = (coluna: string, m: MedidaMundo) => (m.oms ? [...(opcoes.sexo ? [`${coluna}_masc`] : []), ...(opcoes.faixa_etaria ? [`${coluna}_0a4`] : [])] : []);
  const colunas = ['pais', 'ano', ...(somas ? ['nivel'] : []), ...(oms ? ['situacao_oms'] : []), ...ligadas.flatMap((m) => [m.coluna!, ...extras(m.coluna!, m)])];
  const mostradas = colunas.slice(0, 7);
  const linha = (pais: string, nivel: string, situacao: string, valor: string) => {
    const base: Record<string, string> = { pais, ano: '2021', nivel, situacao_oms: situacao };
    return mostradas.map((c) => base[c] ?? valor);
  };
  const linhas = [
    ...(opcoes.linhas.includes('pais') ? [linha('Brasil', 'pais', 'reportou', '…'), ...(semDado?.length ? [linha(countryName(semDado[0]!), 'pais', 'sem dado', '')] : [])] : []),
    ...(opcoes.linhas.includes('continente') ? [linha('América do Sul', 'continente', 'soma', '…')] : []),
    ...(opcoes.linhas.includes('mundo') ? [linha('Mundo', 'mundo', 'soma', '…')] : []),
  ];
  return <div className="overflow-x-auto rounded-xl border border-white/[0.06]">
    <table aria-label={`Prévia da aba ${WORLD_SHEET}`} className="w-full text-left text-[10.5px] tabular-nums">
      <thead><tr className="text-white/45">{mostradas.map((c) => <th key={c} scope="col" className="whitespace-nowrap px-2 py-1 font-mono font-medium">{c}</th>)}
        {colunas.length > mostradas.length && <th scope="col" className="px-2 py-1 text-white/30">+{colunas.length - mostradas.length}</th>}</tr></thead>
      <tbody>{linhas.map((l, i) => <tr key={i} className={cn('border-t border-white/[0.05]', l.includes('sem dado') ? 'text-white/35' : 'text-white/65')}>
        {l.map((v, j) => <td key={j} className="whitespace-nowrap px-2 py-1">{v}</td>)}{colunas.length > mostradas.length && <td />}
      </tr>)}</tbody>
    </table>
  </div>;
}

/**
 * Margem que abre embaixo de "Óbitos no mundo" quando ele é ligado: as medidas da doença (óbitos, taxa padronizada,
 * outras séries da OMS) e, para a aba do mundo inteira, as linhas (país, continente, mundo), a separação por sexo ou
 * faixa etária, a população da OMS e quantos países ficam sem dado no período.
 */
function MargemMundo({ aberta, rotulo, medidas }: { aberta: boolean; rotulo: string; medidas: readonly MedidaMundo[] }) {
  const ctx = useContext(MundoCtx);
  const [montada, setMontada] = useState(aberta);
  useEffect(() => { if (aberta) setMontada(true); }, [aberta]);
  if (!ctx || !montada) return null;
  const { opcoes, onChange } = ctx;
  const toggleLinha = (l: WorldRowLevel) => {
    const linhas = opcoes.linhas.includes(l) ? opcoes.linhas.filter((x) => x !== l) : [...opcoes.linhas, l];
    if (linhas.length) onChange({ ...opcoes, linhas: LINHAS_MUNDO.map(([id]) => id).filter((id) => linhas.includes(id)) });
  };
  const semDado = ctx.semDado;
  const incompleto = Boolean(semDado?.length);
  return <TreeBranch open={aberta}>
    <div role="group" aria-label={`Opções de óbitos no mundo: ${rotulo}`} inert={!aberta}
      className="mt-1.5 space-y-2.5 rounded-2xl border border-white/[0.06] bg-white/[0.02] px-3 py-2.5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="inline-flex items-center gap-1.5 text-[12px] font-medium text-white/80"><SpinningGlobe size={13} duration={8} className="shrink-0" />Óbitos no mundo <span className="font-normal text-white/35">· aba {WORLD_SHEET}</span></p>
        {semDado && <Hint text={{ texto: incompleto ? `Países sem dado da OMS em ${ctx.periodo} entram como linha "sem dado" (sem valores). Continente e mundo somam só os que reportaram.` : `Todos os ${ctx.avaliados} países têm dado da OMS em ${ctx.periodo}.` }}>
          <span tabIndex={0} data-cobertura={incompleto ? 'incompleta' : 'completa'} className={cn('inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] outline-none',
            incompleto ? 'border-white/15 text-white/50' : 'border-emerald-400/30 text-emerald-200/80')}>
            <span aria-hidden className={cn('size-1.5 rounded-full', incompleto ? 'bg-white/40' : 'bg-emerald-400')} />
            {incompleto ? 'incompleto' : 'completo'}
          </span>
        </Hint>}
      </div>
      <FilterChipRow label="Medida" labelPt="pt-1.5">
        <div className="flex flex-wrap gap-1.5">
          {medidas.map((m) => <Hint key={m.key} text={m.hint}>
            <button type="button" data-vid={m.key} aria-pressed={m.on} disabled={m.disabled} onClick={m.onClick} className={cn(chip(m.on), m.disabled && 'cursor-not-allowed opacity-40')}>{m.label}</button>
          </Hint>)}
        </div>
      </FilterChipRow>
      <FilterChipRow label="Linhas" labelPt="pt-1.5">
        <div className="flex flex-wrap gap-1.5" role="group" aria-label="Linhas da aba mundo">
          {LINHAS_MUNDO.map(([id, label, dica]) => {
            const on = opcoes.linhas.includes(id);
            return <Hint key={id} text={on && opcoes.linhas.length === 1 ? { ...HINTS[dica], texto: `${HINTS[dica].texto} Deixe ao menos um tipo de linha.` } : HINTS[dica]}>
              <button type="button" aria-pressed={on} onClick={() => toggleLinha(id)} className={chip(on)}>{label}</button>
            </Hint>;
          })}
        </div>
      </FilterChipRow>
      <FilterChipRow label="Separar" labelPt="pt-1.5">
        <div className="flex flex-wrap gap-1.5">
          <Hint id="mundo.sexo">
            <button type="button" aria-pressed={Boolean(opcoes.sexo)} onClick={() => onChange({ ...opcoes, sexo: !opcoes.sexo })} className={chip(Boolean(opcoes.sexo))}>Por sexo</button>
          </Hint>
          <Hint id="mundo.faixa">
            <button type="button" aria-pressed={Boolean(opcoes.faixa_etaria)} onClick={() => onChange({ ...opcoes, faixa_etaria: !opcoes.faixa_etaria })} className={chip(Boolean(opcoes.faixa_etaria))}>Por faixa etária</button>
          </Hint>
          <SeparadorMundo />
          <Hint id="mundo.populacao">
            <button type="button" aria-pressed={ctx.populacao} onClick={ctx.onPopulacao} className={chip(ctx.populacao)}>População (OMS)</button>
          </Hint>
        </div>
      </FilterChipRow>
      <MiniAbaMundo opcoes={opcoes} medidas={medidas} semDado={semDado} />
      {/* Quantos países TÊM o dado; o "% faltantes" mostra, no hover, quais faltam. */}
      {semDado && <p className="text-[11.5px] text-white/45" role="status">
        <strong className="font-medium text-white/75">{ctx.avaliados - semDado.length}</strong> de {ctx.avaliados} países com dado da OMS em {ctx.periodo}
        {semDado.length > 0 && <> · <Hint text={{ texto: `Sem dado da OMS em ${ctx.periodo} (${semDado.length}): ${semDado.slice(0, 40).map(countryName).join(', ')}${semDado.length > 40 ? ` e mais ${semDado.length - 40}` : ''}. Entram na aba mundo como linha "sem dado".` }}>
          <span tabIndex={0} aria-label={`${Math.round((semDado.length / ctx.avaliados) * 100)}% faltantes: ${semDado.map(countryName).join(', ')}`}
            className="cursor-help text-white/65 underline decoration-white/25 decoration-dotted underline-offset-[3px] outline-none focus-visible:text-white">
            {Math.round((semDado.length / ctx.avaliados) * 100)}% faltantes
          </span>
        </Hint></>}
      </p>}
    </div>
  </TreeBranch>;
}

function DoencaRow({ bloco, option, autoAdded, onToggle, onVariaveis, extrasMundo, acoes, tituloId, revelarVid }: {
  bloco: Doenca; option: DiseaseOption; autoAdded: ReadonlySet<string>; onToggle: (vid: string) => void; onVariaveis: (ids: string[]) => void;
  extrasMundo: readonly VariableDefinition[]; acoes: ReactNode; tituloId?: string;
  /** Variável chegando pela busca: se for um recorte específico, a lista deles abre para ela aparecer. */
  revelarVid?: { vid: string; n: number } | null;
}) {
  const [maisAberto, setMaisAberto] = useState(false);
  const marcadas = new Set(bloco.variaveis);
  const medidas = MEASURES.filter((m) => !isWorldMeasure(m.id) && option.measures.has(m.id));
  const mundo = option.measures.get('obitos_oms')?.[0];
  const taxa = option.measures.get('taxa_oms')?.[0];
  // Tudo o que a linha pode ter no mundo: óbitos, taxa padronizada e outras séries da OMS (ex.: tuberculose).
  const doMundo = [mundo, taxa, ...extrasMundo].filter((v): v is VariableDefinition => Boolean(v));
  const mundoLigado = doMundo.some((v) => marcadas.has(v.id));
  const medidasMundo: MedidaMundo[] = doMundo.map((v) => ({
    key: v.id, on: marcadas.has(v.id), onClick: () => onToggle(v.id), coluna: v.coluna, oms: v.coleta.conector === 'who_mortality',
    label: v === mundo ? 'Óbitos' : v === taxa ? 'Taxa padronizada (/100 mil)' : v.rotulo_pt,
    hint: v === taxa ? { ...HINTS['mundo.taxa'], texto: `${HINTS['mundo.taxa'].texto} Coluna ${v.coluna}.` } : { texto: `${v.rotulo_pt}. Coluna ${v.coluna}.` },
  }));
  const variantes = medidas.flatMap((m) => option.measures.get(m.id)!.slice(1).map((v) => ({ m, v })));
  const variantesMarcadas = variantes.filter(({ v }) => marcadas.has(v.id)).length;
  useEffect(() => {
    if (revelarVid && variantes.some(({ v }) => v.id === revelarVid.vid)) setMaisAberto(true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [revelarVid?.n]);
  const medidasMarcadas = new Set([...option.measures].filter(([, list]) => list.some((v) => marcadas.has(v.id))).map(([m]) => m));
  return <>
    <Alca />
    <div className="min-w-0 sm:w-[30%] sm:shrink-0">
      <p className="truncate text-[13.5px] font-semibold text-white">
        <motion.span layoutId={tituloId} layout={tituloId ? 'position' : false} transition={{ duration: 0.32, ease: EASE_MNEUMA }}
          className="inline-block max-w-full truncate align-top">{option.item.rotulo}</motion.span>
      </p>
      <Origem partes={[option.area.rotulo, codigosDe([option])]} fontes={fontesDe([...option.measures.keys()], medidasMarcadas)} />
    </div>
    <div className="min-w-0 flex-1 space-y-1.5">
      <div className="flex flex-wrap gap-1.5" role="group" aria-label={`Desfechos de ${option.item.rotulo}`}>
        {medidas.map((m) => {
          const v = option.measures.get(m.id)![0]!;
          return <Hint key={m.id} text={{ texto: `${v.rotulo_pt}. Coluna ${v.coluna}.` }}>
            <button type="button" data-vid={v.id} aria-pressed={marcadas.has(v.id)} onClick={() => onToggle(v.id)} className={chip(marcadas.has(v.id))}>
              {MEASURE_SHORT[m.id]}{autoAdded.has(v.id) ? ' (auto)' : ''}
            </button>
          </Hint>;
        })}
        {variantes.length > 0 && <button type="button" aria-expanded={maisAberto} onClick={() => setMaisAberto((x) => !x)}
          className="inline-flex items-center gap-1 rounded-full px-2 py-1 text-[11.5px] text-white/45 outline-none hover:text-white/80 focus-visible:ring-1 focus-visible:ring-white/40">
          {variantesMarcadas ? `${variantesMarcadas} recorte${variantesMarcadas > 1 ? 's' : ''} específico${variantesMarcadas > 1 ? 's' : ''}` : `Mais recortes (${variantes.length})`}
          <ChevronDown aria-hidden className={cn('size-3 transition-transform', maisAberto && 'rotate-180')} />
        </button>}
        {doMundo.length > 0 && <>
          <SeparadorMundo />
          <ChipMundo on={mundoLigado}
            onClick={() => (mundoLigado ? onVariaveis(bloco.variaveis.filter((x) => !doMundo.some((v) => v.id === x))) : onToggle(doMundo[0]!.id))}
            hint={`${(mundo ?? doMundo[0]!).rotulo_pt}: causa básica, por país e ano (WHO Mortality Database). Vai para a aba "${WORLD_SHEET}" da planilha; ao ligar, abrem as opções (taxa, linhas por continente ou mundo, sexo, faixa etária).`} />
        </>}
      </div>
      {doMundo.length > 0 && <MargemMundo aberta={mundoLigado} rotulo={option.item.rotulo} medidas={medidasMundo} />}
      {maisAberto && <div className="flex flex-wrap gap-1.5" role="group" aria-label={`Recortes específicos de ${option.item.rotulo}`}>
        {variantes.map(({ m, v }) => <Hint key={v.id} text={{ texto: `${v.descricao_pt} Coluna ${v.coluna}.` }}>
          <button type="button" data-vid={v.id} aria-pressed={marcadas.has(v.id)} onClick={() => onToggle(v.id)} className={chip(marcadas.has(v.id))}>
            <span className="text-white/40">{MEASURE_SHORT[m.id]}:</span> {variantLabel(v)}
          </button>
        </Hint>)}
      </div>}
    </div>
    {acoes}
  </>;
}

function GrupoRow({ grupo, byItem, options, acoes, colunas, chipIds, onRename, onToggleMeasure, onMedidas, onRemoveMember }: {
  grupo: Grupo; byItem: ReadonlyMap<string, DiseaseOption>; options: readonly DiseaseOption[]; acoes: ReactNode; colunas: VariableDefinition[];
  chipIds: ReadonlyMap<string, string> | null; onRename: (nome: string) => void; onToggleMeasure: (m: MeasureId) => void; onMedidas: (m: MeasureId[]) => void;
  onRemoveMember: (item: string) => void;
}) {
  const membros = grupo.itens.map((x) => byItem.get(x)).filter((d): d is DiseaseOption => Boolean(d));
  const disponiveis = MEASURES.filter((m) => membros.some((d) => d.measures.has(m.id)));
  const ativas = new Set(grupo.medidas.filter((m) => !groupMeasureIssue(grupo, m, options)));
  const nacionais = disponiveis.filter((m) => !isWorldMeasure(m.id));
  const doMundo = disponiveis.filter((m) => isWorldMeasure(m.id));
  const chipDe = (m: MeasureId) => {
    const issue = groupMeasureIssue(grupo, m, options);
    return { issue, on: grupo.medidas.includes(m) && !issue, col: colunas.find((v) => v.medida_grupo === m) };
  };
  const mundoLigado = doMundo.some((m) => chipDe(m.id).on);
  const primeiroMundo = doMundo.find((m) => !chipDe(m.id).issue);
  return <>
    <Alca />
    <div className="min-w-0 space-y-1.5 sm:w-[30%] sm:shrink-0">
      <div className="flex items-center gap-1.5">
        <Hint text={{ texto: 'Soma das doenças numa coluna: cada registro conta uma vez.' }}>
          <span className="flex size-5 shrink-0 items-center justify-center rounded-md bg-white/[0.08] text-white/70"><Sigma aria-hidden className="size-3" /></span>
        </Hint>
        <label className="sr-only" htmlFor={`${grupo.id}-nome`}>Nome do grupo de doenças</label>
        <input id={`${grupo.id}-nome`} value={grupo.nome} onChange={(e) => onRename(e.currentTarget.value)} placeholder="Nome do grupo"
          className="h-7 min-w-0 flex-1 rounded-lg border border-transparent bg-transparent px-1.5 text-[13.5px] font-semibold text-white outline-none hover:border-white/[0.1] focus-visible:border-white/30 focus-visible:bg-black/40" />
      </div>
      <Origem className="pl-6" partes={[codigosDe(membros)]} fontes={fontesDe(disponiveis.map((m) => m.id), ativas)} />
      <ChipOverflowList className="gap-1 pl-6" aria-label={`Doenças do grupo ${grupo.nome}`} title={`Outras doenças de ${grupo.nome}`}
        items={membros.map((d) => ({ id: d.item.id, label: d.item.rotulo, onRemove: () => onRemoveMember(d.item.id) }))}
        renderChip={(item) => {
          const layoutId = chipIds?.get(item.id);
          return <motion.span key={item.id} layoutId={layoutId} layout={layoutId ? 'position' : false} transition={{ duration: 0.32, ease: EASE_MNEUMA }} className="inline-flex min-w-0 max-w-full">
            <ActiveChip label={item.label} onRemove={item.onRemove} className="min-w-0 max-w-full shrink" />
          </motion.span>;
        }} />
    </div>
    <div className="min-w-0 flex-1 space-y-1">
      <p className={fieldLabel}>Somar numa coluna</p>
      <div className="flex flex-wrap gap-1.5" role="group" aria-label={`Desfechos do grupo ${grupo.nome}`}>
        {nacionais.map((m) => {
          const { issue, on, col } = chipDe(m.id);
          return <Hint key={m.id} text={{ texto: issue || (col ? `Coluna ${col.coluna}: ${col.rotulo_pt}. Cada registro conta uma vez.` : 'Soma os registros das doenças do grupo numa coluna; cada registro conta uma vez.') }}>
            <button type="button" aria-pressed={on} disabled={Boolean(issue)} onClick={() => onToggleMeasure(m.id)}
              className={cn(chip(on), issue && 'cursor-not-allowed opacity-40')}>{MEASURE_SHORT[m.id]}</button>
          </Hint>;
        })}
        {doMundo.length > 0 && <>
          <SeparadorMundo />
          <ChipMundo on={mundoLigado} disabled={!primeiroMundo}
            onClick={() => (mundoLigado ? onMedidas(grupo.medidas.filter((m) => !isWorldMeasure(m))) : primeiroMundo && onToggleMeasure(primeiroMundo.id))}
            hint={primeiroMundo ? `Soma os óbitos das doenças do grupo no mundo (OMS, causa básica), por país e ano, na aba "${WORLD_SHEET}"; ao ligar, abrem as opções.` : chipDe(doMundo[0]!.id).issue} />
        </>}
      </div>
      {doMundo.length > 0 && <MargemMundo aberta={mundoLigado} rotulo={grupo.nome} medidas={doMundo.map((m) => {
        const { issue, on, col } = chipDe(m.id);
        return { key: m.id, on, disabled: Boolean(issue), onClick: () => onToggleMeasure(m.id), coluna: col?.coluna, oms: true,
          label: m.id === 'taxa_oms' ? 'Taxa padronizada (/100 mil)' : 'Óbitos',
          hint: issue ? { texto: issue } : m.id === 'taxa_oms' ? { ...HINTS['mundo.taxa'], texto: `${HINTS['mundo.taxa'].texto}${col ? ` Coluna ${col.coluna}.` : ''}` }
            : { texto: col ? `Coluna ${col.coluna}: ${col.rotulo_pt}.` : 'Soma dos óbitos das doenças do grupo, causa básica.' } };
      })} />}
    </div>
    {acoes}
  </>;
}

/** Alternativa ao arrastar (teclado e toque): escolhe com que linha somar. */
function SomarCom({ nome, opcoes, onEscolher }: { nome: string; opcoes: Array<{ id: string; nome: string; grupo: boolean }>; onEscolher: (id: string) => void }) {
  const [open, setOpen] = useState(false);
  // A dica envolve um span: o gatilho do popover não aceita o Provider da dica como filho direto.
  return <Hint text={{ texto: 'Somar com outra linha' }}>
    <span className="inline-flex">
      <AnchoredFilterPopover open={open} onOpenChange={setOpen} ariaLabel={`Somar ${nome} com`} contentClassName="w-[min(300px,calc(100vw-1.5rem))]"
        trigger={<button type="button" aria-label={`Somar ${nome} com…`} className={iconButton}><Merge aria-hidden className="size-3.5" /></button>}>
        <div className="rounded-2xl border border-white/[0.08] bg-[#0a0a0e]/95 p-1.5 shadow-[0_24px_60px_-28px_rgba(0,0,0,0.95)] backdrop-blur-xl" style={{ fontFamily: FILTER_PANEL_FONT }}>
          <p className="px-2.5 pb-1 pt-1.5 text-[11px] font-medium text-white/40">Somar “{nome}” com</p>
          {opcoes.map((o) => <button key={o.id} type="button" onClick={() => { onEscolher(o.id); setOpen(false); }}
            className="flex w-full items-center gap-2 rounded-xl px-2.5 py-2 text-left text-[12.5px] text-white/80 outline-none hover:bg-white/[0.06] focus-visible:bg-white/[0.06]">
            {o.grupo && <Sigma aria-hidden className="size-3.5 text-white/45" />}{o.nome}
          </button>)}
        </div>
      </AnchoredFilterPopover>
    </span>
  </Hint>;
}

function PrivatePacks({ privatePackages, onLoadPrivatePackages, onAddVariables }: DiseasePanelProps) {
  const [open, setOpen] = useState(false);
  return <AnchoredFilterPopover open={open} onOpenChange={setOpen} ariaLabel="Pacotes por estudo" contentClassName="w-[min(460px,calc(100vw-1.5rem))]"
    trigger={<button type="button" aria-label="Pacotes por estudo (modo privado)" aria-expanded={open} data-testid="pacotes-trigger"
      className="flex size-8 items-center justify-center rounded-xl text-white/40 outline-none hover:text-white/80 focus-visible:ring-1 focus-visible:ring-white/40">
      <Filter aria-hidden className="size-4" />
    </button>}>
    <div className="max-h-[min(70vh,560px)] overflow-y-auto rounded-2xl border border-white/[0.08] bg-[#0a0a0c]/95 p-3 shadow-[0_24px_60px_-28px_rgba(0,0,0,0.95)] backdrop-blur-xl">
      <p className="px-1 pb-2 text-[11px] font-medium text-white/40">Pacotes por estudo (modo privado)</p>
      {privatePackages.length ? <ul className="space-y-1">{privatePackages.map((pack) => <li key={pack.id}>
        <button type="button" onClick={() => { onAddVariables(pack.variaveis); setOpen(false); }}
          className="w-full rounded-xl px-3 py-2 text-left outline-none transition-colors hover:bg-white/[0.05] focus-visible:ring-1 focus-visible:ring-white/30">
          <span className="block text-[13px] font-medium text-white/85">{pack.rotulo}</span>
          <span className="block text-[12px] text-white/45">{pack.variaveis.length} variáveis{pack.periodo ? ` · ${pack.periodo.inicio}–${pack.periodo.fim}` : ''}</span>
        </button></li>)}</ul>
        : <label className="block cursor-pointer rounded-xl border border-dashed border-white/15 px-3 py-3 text-[12px] text-white/55 hover:border-white/30">
          Carregar arquivo privado de pacotes (.json, fora do Git)
          <input type="file" accept="application/json,.json" className="sr-only" onChange={(event) => { const file = event.currentTarget.files?.[0]; if (file) onLoadPrivatePackages?.(file); }} />
        </label>}
    </div>
  </AnchoredFilterPopover>;
}

/**
 * Faixa etária do microdado: uma coluna calculada da idade de cada registro, com as faixas escolhidas no editor.
 * Ligar a coluna marca também o campo Idade (o script parte dele).
 */
function FaixaDoRegistro({ saida, onSaidaChange, idade, idadeMarcada, marcarIdade }: {
  saida: CollectionRecipe['saida']; onSaidaChange: (s: CollectionRecipe['saida']) => void; idade: VariableDefinition; idadeMarcada: boolean; marcarIdade: (vid: string) => void;
}) {
  const ligada = saida.estratos.includes('faixa_etaria') && idadeMarcada;
  const alternar = () => {
    if (ligada) { onSaidaChange({ ...saida, estratos: saida.estratos.filter((e) => e !== 'faixa_etaria') }); return; }
    marcarIdade(idade.id);
    onSaidaChange({ ...saida, estratos: [...new Set([...saida.estratos, 'faixa_etaria' as const])] });
  };
  return <div className="space-y-1.5 pt-1">
    <Hint text={{ texto: 'Acrescenta a coluna faixa_etaria, calculada da idade de cada registro nas faixas abaixo.' }}>
      <button type="button" role="checkbox" aria-checked={ligada} onClick={alternar}
        className="mn-tree-row group/row flex h-8 items-center gap-2.5 rounded-md pr-2 text-left outline-none focus-visible:ring-1 focus-visible:ring-white/30">
        <FilterCheck checked={ligada} className="shrink-0" />
        <span className={cn('text-[12.5px] font-medium tracking-[-0.015em]', ligada ? 'text-white' : 'text-white/55 group-hover/row:text-white/80')}>Faixa etária (coluna)</span>
      </button>
    </Hint>
    {ligada && <AgeBandsEditor cortes={saida.faixas_etarias} onChange={(faixas_etarias) => onSaidaChange({ ...saida, faixas_etarias })} />}
  </div>;
}
