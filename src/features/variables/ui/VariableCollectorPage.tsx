/**
 * /variaveis: Coletor de variáveis. Fluxo: variáveis → território → período →
 * saída → gerar script → (rodar no computador) → reimportar. Sem servidor: o site só monta a receita.
 */
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { RotateCcw, Search } from 'lucide-react';
import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { FILTER_PANEL_FONT } from '@/components/ui/topicTree/filters/filterChrome';
import { indexCatalog, loadVariableCatalog, type CatalogIndex } from '../catalog';
import { availableEpidemiologicalRates, collectionVariableIds } from '../epidemiologicalRates';
import { DEFAULT_CALENDAR, DEFAULT_RECIPE_OUTPUT, DEFAULT_WORLD, estimateCollection, needsSeats, recipeAlerts, recordSources } from '../recipe';
import { generateScript, loadSeats } from '../scriptGenerator';
import { loadPublishedPackage, planPackageRun } from '../collectorPackage';
import { periodDays } from '../periodCoverage';
import { loadTerritoryModel, resolveTerritory, ufsDeBusca, type TerritoryModel } from '../territorySelection';
import { DERIVATION_IDS, isBinaryCalendarIndicator } from '../territoryVariables';
import { applyComparisons, comparisonIssues, comparisonSummary } from '../comparisons';
import { describeCountries } from '../countries';
import { isSyntheticVariable, isTableItem, loadDatasusTables, withDatasus, type DatasusTables } from '../datasus';
import { blockVariables, diseaseGroupVariables, diseaseOfSearchVariable, diseaseOfVariable, diseaseOptions, groupsOfBlocks, measureOf, withDiseaseGroups } from '../diseases';
import { groupId as newId } from '../comparisons';
import './collector.css';
import { buildWorkbookPreview } from '../preview';
import type { CollectionRecipe, Comparison, DiseaseBlock, EventReference, TerritoryPick, WorldOptions } from '../types';
import type { RecipeAlert } from '../recipe';
import { ComparisonPanel } from './ComparisonPanel';
import { GeneratePanel } from './GeneratePanel';
import { ProvedorDeChegadas, realcar, rolarAte, useOrquestradorDeChegadas } from './chegada';
import { PeriodOutputPanel } from './PeriodOutputPanel';
import { parsePrivatePackages, PRIVATE_MODE, type PrivatePackage } from './privatePackages';
import { TerritoryPanel } from './TerritoryPanel';
import { DiseasePanel } from './DiseasePanel';
import { VariableSearch } from './VariableSearch';


export function VariableCollectorPage() {
  const [loaded, setLoaded] = useState<{ index: CatalogIndex; model: TerritoryModel } | null>(null);
  const [loadError, setLoadError] = useState('');
  /** Trocar a chave recria o coletor do zero (todas as escolhas da página). */
  const [resetKey, setResetKey] = useState(0);
  useEffect(() => {
    let alive = true;
    Promise.all([loadVariableCatalog(), loadTerritoryModel()])
      .then(([catalog, model]) => { if (alive) setLoaded({ index: indexCatalog(catalog), model }); })
      .catch(() => { if (alive) setLoadError('Não foi possível carregar o catálogo de variáveis. Recarregue a página.'); });
    return () => { alive = false; };
  }, []);
  return <div className="mx-auto w-full max-w-6xl space-y-5 px-3 pb-16 pt-4 sm:px-5" style={{ fontFamily: FILTER_PANEL_FONT }}>
    {!loaded && <PageHeader />}
    {loadError ? <p role="alert" className="rounded-2xl border border-red-400/30 bg-red-500/[0.07] p-4 text-sm text-red-100">{loadError}</p>
      : !loaded ? <div role="status" aria-live="polite" className="space-y-3">
        <span className="sr-only">Carregando catálogo e territórios…</span>
        {[220, 120, 160].map((h) => <div key={h} className="animate-pulse rounded-[28px] border border-white/[0.05] bg-white/[0.02] motion-reduce:animate-none" style={{ height: h }} />)}
      </div>
        : <Collector key={resetKey} index={loaded.index} model={loaded.model} onReset={() => setResetKey((k) => k + 1)} />}
  </div>;
}

/** Título à esquerda; à direita, a busca de qualquer variável (estilo Mneuma) e o ícone de recomeçar. */
function PageHeader({ right, headerRef }: { right?: ReactNode; headerRef?: React.Ref<HTMLElement> }) {
  return <header ref={headerRef} className="flex flex-wrap items-center justify-between gap-3">
    <h1 className="text-2xl font-semibold tracking-[-0.02em] text-white">Coletor de variáveis</h1>
    {right && <div className="flex w-full items-center gap-1.5 sm:w-[min(420px,100%)]">{right}</div>}
  </header>;
}

/**
 * A busca do cabeçalho. Quando o cabeçalho sai da tela, ela vai para o canto superior direito (ao lado do ícone de
 * recomeçar) encolhida numa lupa; clicar, focar ou apertar "/" abre a barra ali mesmo (a largura cresce), e Esc ou um
 * clique fora a fecham. É o mesmo componente o tempo todo: o que já foi digitado não se perde.
 */
function BuscaFlutuante({ flutuando, children }: { flutuando: boolean; children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  const [aberta, setAberta] = useState(false);
  useEffect(() => { if (!flutuando) setAberta(false); }, [flutuando]);
  // Adicionou pela busca: a lupa recolhe para não cobrir o painel onde a variável vai aparecer.
  useEffect(() => {
    const el = ref.current;
    const recolher = () => setAberta(false);
    el?.addEventListener('lacir-busca-adicionou', recolher);
    return () => el?.removeEventListener('lacir-busca-adicionou', recolher);
  }, []);
  useEffect(() => {
    if (!flutuando || !aberta) return;
    const fora = (e: PointerEvent) => {
      const alvo = e.target as Element | null;
      if (ref.current?.contains(alvo) || alvo?.closest?.('[data-variable-search],[data-anchored-popover]')) return;
      setAberta(false);
    };
    document.addEventListener('pointerdown', fora, true);
    return () => document.removeEventListener('pointerdown', fora, true);
  }, [flutuando, aberta]);
  const encolhida = flutuando && !aberta;
  return <div ref={ref} data-busca-flutuante={flutuando ? (aberta ? 'aberta' : 'lupa') : undefined}
    onFocusCapture={(e) => { if (flutuando && !(e.target as HTMLElement).dataset.lupa) setAberta(true); }}
    onKeyDownCapture={(e) => { if (flutuando && e.key === 'Escape' && !(e.target as HTMLInputElement).value) setAberta(false); }}
    className={cn('min-w-0', flutuando
      ? cn('fixed right-[60px] z-40 overflow-hidden transition-[width,height,top] duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] motion-reduce:transition-none sm:right-[68px]',
        encolhida ? 'top-[76px] h-[38px] w-[38px] rounded-lg' : 'top-[73px] h-11 w-[min(420px,calc(100vw-6rem))] rounded-full')
      : 'w-full')}>
    <div className={cn('w-full transition-opacity duration-200', encolhida && 'pointer-events-none opacity-0')}>{children}</div>
    {encolhida && <button type="button" data-lupa="1" aria-label="Buscar qualquer variável (atalho /)" title="Buscar qualquer variável"
      onClick={() => { setAberta(true); ref.current?.querySelector<HTMLInputElement>('input[type=search]')?.focus(); }}
      className="absolute inset-0 grid place-items-center rounded-lg text-white/45 outline-none transition-colors hover:text-white focus-visible:ring-1 focus-visible:ring-white/40">
      <Search aria-hidden className="size-4" />
    </button>}
  </div>;
}

/**
 * Ícone discreto no canto superior direito: recomeça a coleta do zero, depois de confirmar. Quando o cabeçalho
 * da página sai da tela, o ícone fica fixo no canto, logo abaixo da barra do site.
 */
function ResetButton({ onConfirm, floating }: { onConfirm: () => void; floating: boolean }) {
  const [open, setOpen] = useState(false);
  return <>
    <button type="button" onClick={() => setOpen(true)} aria-label="Recomeçar do zero" title="Recomeçar do zero"
      className={floating
        ? 'fixed right-4 top-[76px] z-40 grid size-[38px] place-items-center rounded-lg text-white/45 outline-none transition-colors hover:text-white focus-visible:ring-1 focus-visible:ring-white/40 sm:right-6'
        : 'shrink-0 rounded-lg p-2 text-white/30 outline-none transition-colors hover:text-white/80 focus-visible:ring-1 focus-visible:ring-white/40'}>
      <RotateCcw aria-hidden className="size-4" />
    </button>
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogContent showCloseButton={false}>
        <DialogHeader>
          <DialogTitle>Recomeçar do zero?</DialogTitle>
          <DialogDescription>Tem certeza? Isso apaga as variáveis, o território, o período, a saída, os grupos, os países e as edições da prévia desta página. Não dá para desfazer.</DialogDescription>
        </DialogHeader>
        <DialogFooter>
          <Button type="button" variant="outline" onClick={() => setOpen(false)}>Cancelar</Button>
          <Button type="button" variant="destructive" onClick={() => { onConfirm(); setOpen(false); }}>Sim, recomeçar</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  </>;
}

function Collector({ index: catalogIndex, model, onReset }: { index: CatalogIndex; model: TerritoryModel; onReset: () => void }) {
  /** Variáveis fora das linhas de doença (campos, território, calendário, países…). */
  const [selected, setSelected] = useState<string[]>([]);
  /** Linhas do passo 1: doenças (com os recortes marcados) e grupos de doenças somadas. */
  const [blocos, setBlocos] = useState<DiseaseBlock[]>([]);
  /** CID-10 completa e SIGTAP (chunks próprios, carregados depois do catálogo). */
  const [tables, setTables] = useState<DatasusTables | null>(null);
  useEffect(() => {
    let alive = true;
    loadDatasusTables().then((t) => { if (alive) setTables(t); }).catch(() => { /* sem as tabelas, só o catálogo curado */ });
    return () => { alive = false; };
  }, []);
  const gruposDoencas = useMemo(() => groupsOfBlocks(blocos), [blocos]);
  // Índice com os itens da CID-10 completa e do SIGTAP que estão nas linhas e as variáveis geradas das tabelas (CNES…).
  const itensTabela = useMemo(() => [...new Set(blocos.flatMap((b) => (b.tipo === 'doenca' ? [b.item] : b.itens)).filter(isTableItem))].sort(), [blocos]);
  const stepIndex = useMemo(() => withDatasus(catalogIndex, tables, itensTabela, selected), [catalogIndex, tables, itensTabela, selected]);
  // Índice com as colunas dos grupos de doenças: prévia, script, alertas e o passo 4 (comparar) as tratam como qualquer recorte.
  const index = useMemo(() => withDiseaseGroups(stepIndex, gruposDoencas), [stepIndex, gruposDoencas]);
  const groupColumns = useMemo(() => diseaseGroupVariables(gruposDoencas, stepIndex), [stepIndex, gruposDoencas]);
  const allSelected = useMemo(() => [...new Set([...blockVariables(blocos), ...groupColumns.map((v) => v.id), ...selected])], [blocos, groupColumns, selected]);
  const diseaseOpts = useMemo(() => diseaseOptions(stepIndex), [stepIndex]);
  // Cabeçalho fora da tela → o ícone de recomeçar fica fixo no canto.
  const headerRef = useRef<HTMLElement>(null);
  const [headerHidden, setHeaderHidden] = useState(false);
  useEffect(() => {
    const el = headerRef.current;
    if (!el || typeof IntersectionObserver === 'undefined') return;
    const obs = new IntersectionObserver(([entry]) => setHeaderHidden(!entry!.isIntersecting), { rootMargin: '-64px 0px 0px 0px' });
    obs.observe(el);
    return () => obs.disconnect();
  }, []);
  const [picks, setPicks] = useState<TerritoryPick[]>([]);
  const [referencia, setReferencia] = useState<EventReference>('residencia');
  // Busca completa (todas as UFs) é fixa: conta o caso do morador do território mesmo internado ou morto em outro estado.
  const buscaCompleta = true;
  const [periodo, setPeriodo] = useState<CollectionRecipe['periodo']>({ inicio: '2024-01', fim: '2024-12', granularidade: 'mes', base_sih: 'competencia', margem_competencias: 6 });
  const [saida, setSaida] = useState<CollectionRecipe['saida']>({ ...DEFAULT_RECIPE_OUTPUT });
  const [calendario, setCalendario] = useState<CollectionRecipe['calendario']>(DEFAULT_CALENDAR);
  const [privatePackages, setPrivatePackages] = useState<PrivatePackage[]>([]);
  const [packError, setPackError] = useState('');
  const [comparisons, setComparisons] = useState<Comparison[]>([]);
  const [comparisonSync, setComparisonSync] = useState(0);
  const [paises, setPaises] = useState<string[]>([]);
  /** Aba do mundo: linhas (país, continente, mundo) e estratos da OMS, escolhidos nas opções de "Óbitos no mundo". */
  const [mundo, setMundo] = useState<WorldOptions>(DEFAULT_WORLD);
  const temMortalidadeOms = allSelected.some((id) => index.byId.get(id)?.coleta.conector === 'who_mortality');

  const resolved = useMemo(() => resolveTerritory(picks, model), [picks, model]);
  const selectedRecortes = useMemo(() => allSelected.filter((id) => index.byId.get(id)?.recorte), [allSelected, index]);
  // Receita: os grupos de território/período ampliam a coleta para cobri-los; as UFs de busca saem da união.
  const recipe: CollectionRecipe = useMemo(() => {
    const base: CollectionRecipe = {
      versao_receita: 1, catalogo_versao: index.catalog.versao, criada_em: new Date().toISOString(), variaveis: allSelected,
      territorio: { selecoes: picks, municipios: resolved.municipios, referencia, ufs_busca: [], busca_completa: buscaCompleta },
      periodo, saida, calendario, comparacoes: comparisons, paises, ...(temMortalidadeOms ? { mundo } : {}),
      ...(blocos.length ? { blocos_doencas: blocos } : {}), ...(gruposDoencas.length ? { grupos_doencas: gruposDoencas } : {}),
    };
    const applied = applyComparisons(base, model, index);
    const ufs = [...new Set(applied.territorio.municipios.map((m) => model.municipios.get(m)?.uf).filter((uf): uf is string => Boolean(uf)))];
    return { ...applied, territorio: { ...applied.territorio, ufs_busca: ufsDeBusca(model.ufs.filter((uf) => ufs.includes(uf)), model, buscaCompleta) } };
  }, [index, allSelected, blocos, gruposDoencas, picks, resolved.municipios, referencia, buscaCompleta, periodo, saida, calendario, comparisons, paises, model, temMortalidadeOms, mundo]);
  const full = useMemo(() => collectionVariableIds(recipe, index), [recipe, index]);
  // Abas de dados da planilha (dados + uma por comparação): mini prévia no passo 4 e prévia completa ao gerar.
  const workbook = useMemo(() => buildWorkbookPreview(recipe, index, model), [recipe, index, model]);
  const autoAdded = useMemo(() => full.filter((id) => !allSelected.includes(id)), [full, allSelected]);
  const variables = full.map((id) => index.byId.get(id)!);
  const records = recordSources(variables);
  const taxasDisponiveis = useMemo(() => availableEpidemiologicalRates(recipe, index), [recipe, index]);
  const busca = recipe.territorio.ufs_busca;
  const alerts = useMemo(() => [
    ...recipeAlerts({ ...recipe, variaveis: full }, index),
    ...comparisonIssues(recipe, index, { inicio: periodo.inicio, fim: periodo.fim, municipios: resolved.municipios.length }),
  ], [recipe, full, index, periodo.inicio, periodo.fim, resolved.municipios.length]);
  const errors = alerts.filter((a) => a.nivel === 'erro');
  // "Escolha ao menos uma variável" e "Escolha o território" não aparecem como aviso: o botão de gerar treme e a página
  // leva ao campo que falta (passo 1 ou 2), em vermelho por um instante.
  const SEM_AVISO = new Set(['variaveis', 'territorio']);
  const alertasVisiveis = alerts.filter((a) => !(a.nivel === 'erro' && a.campo && SEM_AVISO.has(a.campo)));
  // A saída e a estratificação ficam no Formato da saída do passo 1: comparar é sempre o passo 4.
  const hasExposures = variables.some((v) => ['pm25', 'meteorologia', 'inpe'].includes(v.fonte));
  const numeroComparar = 4;

  function changeSelection(ids: string[]) {
    if (!calendario.indicadores_binarios && ids.some((id) => isBinaryCalendarIndicator(id) && !selected.includes(id))) {
      setCalendario((previous) => ({ ...previous, indicadores_binarios: true }));
    }
    setSelected(ids);
  }

  /**
   * Seleção aplicada de uma vez (pacotes privados, chips do rodapé): recortes de doença entram na linha da doença (ou
   * criam uma); colunas de grupo saem do grupo; o resto fica em `selected`.
   */
  function aplicarSelecao(ids: string[]) {
    const agora = new Set(ids);
    const adicionadas = ids.filter((id) => !allSelected.includes(id));
    const removidas = allSelected.filter((id) => !agora.has(id));
    let next = blocos.map((b) => (b.tipo === 'doenca' ? { ...b, variaveis: b.variaveis.filter((v) => !removidas.includes(v)) } : b));
    for (const col of groupColumns.filter((v) => removidas.includes(v.id))) {
      next = next.map((b) => (b.tipo === 'grupo' && b.id === col.grupo_doencas ? { ...b, medidas: b.medidas.filter((m) => m !== col.medida_grupo) } : b));
    }
    const soltas: string[] = [];
    for (const vid of adicionadas) {
      const v = stepIndex.byId.get(vid);
      const d = v && measureOf(v) ? diseaseOfVariable(diseaseOpts, vid) : undefined;
      if (!d) { soltas.push(vid); continue; }
      const linha = next.find((b) => b.tipo === 'doenca' && b.item === d.item.id);
      next = linha ? next.map((b) => (b === linha && b.tipo === 'doenca' ? { ...b, variaveis: [...b.variaveis, vid] } : b))
        : [...next, { tipo: 'doenca', id: newId(), item: d.item.id, variaveis: [vid] }];
    }
    setBlocos(next);
    changeSelection([...selected.filter((v) => !removidas.includes(v)), ...soltas]);
  }

  // Busca do topo: tirar é na hora; cada variável adicionada é anunciada e o painel dela mostra a chegada (rola,
  // abre, marca à vista). A adição roda no meio da animação, então usa o estado mais recente (refs e setState funcional).
  const { contexto: chegadas, anunciar } = useOrquestradorDeChegadas();
  // Busca do topo → CID-10 completa: rola até o campo das doenças e abre a caixa com o texto já buscado.
  const [pedidoCid, setPedidoCid] = useState<{ consulta: string; n: number } | null>(null);
  const buscarNaCid = async (consulta: string) => {
    await rolarAte(document.querySelector('[data-campo="variaveis"]'));
    setPedidoCid((anterior) => ({ consulta, n: (anterior?.n ?? 0) + 1 }));
  };
  const recente = useRef({ stepIndex, diseaseOpts });
  recente.current = { stepIndex, diseaseOpts };
  function adicionarDaBusca(vid: string) {
    const v = recente.current.stepIndex.byId.get(vid);
    const d = diseaseOfSearchVariable(recente.current.diseaseOpts, v);
    if (d) {
      setBlocos((prev) => {
        if (blockVariables(prev).includes(vid)) return prev;
        const linha = prev.find((b) => b.tipo === 'doenca' && b.item === d.item.id);
        return linha ? prev.map((b) => (b === linha && b.tipo === 'doenca' ? { ...b, variaveis: [...b.variaveis, vid] } : b))
          : [...prev, { tipo: 'doenca', id: newId(), item: d.item.id, variaveis: [vid] }];
      });
      return;
    }
    if (isBinaryCalendarIndicator(vid)) setCalendario((prev) => (prev.indicadores_binarios ? prev : { ...prev, indicadores_binarios: true }));
    setSelected((prev) => (prev.includes(vid) ? prev : [...prev, vid]));
  }
  function changeFromSearch(ids: string[]) {
    const agora = new Set(ids);
    const removidas = allSelected.filter((id) => !agora.has(id));
    if (removidas.length) aplicarSelecao(allSelected.filter((id) => !removidas.includes(id)));
    for (const vid of ids.filter((id) => !allSelected.includes(id))) void anunciar(vid, () => adicionarDaBusca(vid));
  }

  // Gerar com algo faltando: rola até o campo do primeiro erro e o destaca em vermelho por alguns segundos.
  function showMissing(alert: RecipeAlert | undefined) {
    const el = alert?.campo ? document.querySelector<HTMLElement>(`[data-campo="${alert.campo}"]`) : null;
    if (!el) return;
    el.scrollIntoView?.({ behavior: 'smooth', block: 'center' });
    el.classList.remove('lacir-campo-erro');
    void el.offsetWidth;
    el.classList.add('lacir-campo-erro');
    window.setTimeout(() => el.classList.remove('lacir-campo-erro'), 2600);
  }

  const anosPeriodo = useMemo(() => [Number(periodo.inicio.slice(0, 4)), Number(periodo.fim.slice(0, 4))] as const, [periodo.inicio, periodo.fim]);
  // Lugar escolhido na busca do topo: entra (ou sai) do território, e a página mostra o passo 2 com ele.
  const locaisDaBusca = {
    model, picks,
    onToggle: (pick: TerritoryPick) => {
      const igual = (p: TerritoryPick) => p.tipo === pick.tipo && p.codigo === pick.codigo;
      const tem = picks.some((p) => igual(p) && !p.excluir);
      setPicks((prev) => (tem ? prev.filter((p) => !(igual(p) && !p.excluir)) : [...prev.filter((p) => !igual(p) && p.tipo !== 'brasil'), pick]));
      if (tem) return;
      chegadas.depois(async () => {
        const campo = document.querySelector('[data-campo="territorio"]');
        await rolarAte(campo);
        realcar(document.querySelector('[aria-label="Territórios escolhidos"]') ?? campo);
      });
    },
  };

  return <ProvedorDeChegadas valor={chegadas}>
    <PageHeader headerRef={headerRef} right={<><BuscaFlutuante flutuando={headerHidden}><VariableSearch index={index} selected={allSelected} onSelectedChange={changeFromSearch} locais={locaisDaBusca} onBuscarNaCid={buscarNaCid} /></BuscaFlutuante><ResetButton onConfirm={onReset} floating={headerHidden} /></>} />
    <DiseasePanel index={stepIndex} tables={tables} pedidoCid={pedidoCid} blocos={blocos} onBlocosChange={setBlocos} outras={selected} onOutrasChange={changeSelection}
      todas={allSelected} onRemoveVariable={(vid) => aplicarSelecao(allSelected.filter((x) => x !== vid))}
      onAddVariables={(ids) => aplicarSelecao([...new Set([...allSelected, ...ids.filter((x) => catalogIndex.byId.has(x) || isSyntheticVariable(x))])])}
      groupColumns={groupColumns} autoAdded={new Set(autoAdded)}
      mundo={mundo} onMundoChange={setMundo} paises={paises} anos={[Number(periodo.inicio.slice(0, 4)), Number(periodo.fim.slice(0, 4))]}
      modo={saida.modo} onModoChange={(modo) => setSaida((s) => ({ ...s, modo, nivel: s.nivel === 'registro' ? 'municipio' : s.nivel }))}
      saida={saida} onSaidaChange={setSaida} taxasDisponiveis={taxasDisponiveis} hasExposures={hasExposures}
      privateMode={PRIVATE_MODE} privatePackages={privatePackages}
      onLoadPrivatePackages={async (file) => {
        try { setPrivatePackages(parsePrivatePackages(await file.text(), stepIndex)); setPackError(''); } catch (e) { setPackError(e instanceof Error ? e.message : 'Arquivo inválido.'); }
      }} />
    {packError && <p role="alert" className="text-[12.5px] text-red-200">{packError}</p>}
    {autoAdded.length > 0 && <p className="px-2 text-[12px] text-white/45">Adicionadas automaticamente (dependências): {autoAdded.map((id) => index.byId.get(id)?.rotulo_pt ?? id).join('; ')}.</p>}
    <TerritoryPanel model={model} picks={picks} onPicksChange={setPicks} resolved={resolved} referencia={referencia} onReferenciaChange={setReferencia}
      nivel={saida.nivel} modo={saida.modo} onNivelChange={(nivel) => setSaida((s) => ({ ...s, nivel }))} index={index} selected={selected} onSelectedChange={changeSelection} todas={allSelected} tables={tables}
      paises={paises} onPaisesChange={setPaises} anos={anosPeriodo} />
    <PeriodOutputPanel periodo={periodo} onPeriodoChange={setPeriodo} saida={saida} onSaidaChange={setSaida} calendario={calendario} onCalendarioChange={setCalendario}
      hasWhoMortality={variables.some((v) => v.coleta.conector === 'who_mortality')}
      hasSih={records.includes('sih')} hasRecords={records.length > 0} hasExposures={variables.some((v) => ['pm25', 'meteorologia', 'inpe'].includes(v.fonte))}
      hasCalendar={variables.some((v) => v.fonte === 'calendario' && v.id.startsWith('cal_'))} alerts={alertasVisiveis} index={index} variaveisColeta={variables} selected={selected} onSelectedChange={changeSelection} taxasDisponiveis={taxasDisponiveis} />
    <ComparisonPanel numero={numeroComparar} index={index} model={model} comparisons={comparisons} onChange={setComparisons} syncKey={comparisonSync}
      selected={allSelected} recortes={selectedRecortes} periodo={periodo} picks={picks} resolved={resolved} sheets={workbook.filter((s) => s.coluna)} />
    <GeneratePanel recipe={recipe} disabled={errors.length > 0} disabledReason={errors.find((e) => !(e.campo && SEM_AVISO.has(e.campo)))?.texto} preview={() => workbook}
      onBlocked={() => showMissing(errors.find((e) => e.campo) ?? errors[0])}
      onPreviewEdit={(e) => setSaida((s) => ({ ...s, colunas_excluidas: e.excluidas, colunas_renomeadas: e.renomeadas }))}
      previewEdits={{ excluidas: saida.colunas_excluidas?.length ?? 0, renomeadas: Object.keys(saida.colunas_renomeadas ?? {}).length }}
      onGenerate={async () => {
        const seats = needsSeats(variables) ? await loadSeats() : undefined;
        const out = generateScript({ recipe, index, model, seats });
        // Pacote publicado no PyPI com este motor: o comando vira uma linha com a receita compacta.
        const plano = await loadPublishedPackage().then((pub) => planPackageRun(out.config, model, pub, index)).catch(() => null);
        const fmtMes = (v: string) => v.split('-').reverse().join('/');
        return {
          out, pacote: plano?.ok ? plano : null, estimates: estimateCollection(recipe, index), municipios: recipe.territorio.municipios.length, ufsBusca: records.length ? busca : [], catalogVersion: index.catalog.versao,
          resumo: {
            territorio: [resolved.rotulo || (comparisons.some((c) => c.grupos.some((g) => g.selecoes?.length)) ? 'grupos de território' : ''),
              variables.some((v) => v.fonte === 'internacional') ? `países: ${describeCountries(paises)}` : ''].filter(Boolean).join(' · ') || 'não se aplica',
            periodo: `${recipe.periodo.granularidade === 'dia' ? periodDays(recipe.periodo).map((d) => d.split('-').reverse().join('/')).join(' a ') : `${fmtMes(recipe.periodo.inicio)} a ${fmtMes(recipe.periodo.fim)}`} (granularidade ${recipe.periodo.granularidade === 'dia' ? 'diária' : recipe.periodo.granularidade === 'mes' ? 'mensal' : 'anual'})`,
            saida: recipe.saida.modo === 'microdado' ? 'microdado (uma linha por registro)' : `agregado por ${recipe.saida.nivel}`,
            grupos: recipe.comparacoes?.length ? comparisonSummary(recipe.comparacoes) : undefined,
          },
        };
      }} />
  </ProvedorDeChegadas>;
}

export default VariableCollectorPage;
