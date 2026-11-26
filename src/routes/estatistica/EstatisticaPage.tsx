import { AnalysisActivityContext, isLargeAnalysis, type AnalysisActivity } from '@/shared/session/analysisActivity';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { AlertTriangle } from 'lucide-react';
import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { motion, useReducedMotion } from 'motion/react';
import { useLocation } from 'react-router-dom';
import { AnovaTukeyTest } from '@/features/tests/anova-tukey/AnovaTukeyTest';
import { BinomialNegativaTest } from '@/features/tests/binomial-negativa/BinomialNegativaTest';
import { CorrelacaoTest } from '@/features/tests/correlacao/CorrelacaoTest';
import { KruskalDunnTest } from '@/features/tests/kruskal-dunn/KruskalDunnTest';
import { LogisticaTest } from '@/features/tests/logistica/LogisticaTest';
import { MannWhitneyTest } from '@/features/tests/mann-whitney/MannWhitneyTest';
import { PoissonTest } from '@/features/tests/poisson/PoissonTest';
import { PraisWinstenTest } from '@/features/tests/prais-winsten/PraisWinstenTest';
import { QuiQuadradoTest } from '@/features/tests/qui-quadrado/QuiQuadradoTest';
import { TStudentTest } from '@/features/tests/t-student/TStudentTest';
import { getTestById, isTestAvailable, type TestId } from '@/features/tests/registry';
import { buildBasicToAdvancedHandoff, extractActiveDatasetTable } from '@/features/tests/shared/handoffBindings';
import { editableFamilyDataset, familyDatasetToSession, sessionTableSignature } from '@/features/tests/shared/familyDataSync';
import { useStatisticsSession, type SessionDataset } from '@/shared/session/StatisticsSessionProvider';
import { PersistenceNotice } from '@/shared/session/PersistenceNotice';
import { StudyContextBar } from '@/features/tests/shared/StudyContextBar';
import { useStudyContext } from '@/features/tests/shared/studyContext';
import { AnimatedTestTitle } from './AnimatedTestTitle';
import { AnalysisErrorBoundary } from './AnalysisErrorBoundary';
import { LeaveWarningGuard } from './LeaveWarningGuard';
import { QualTesteModal } from './QualTesteModal';
import {
  advancedTestIds,
  ADVANCED_TESTS,
  type AdvancedTestId,
} from '@/features/tests/advanced/registry';
import type { AdvancedHandoff, AdvancedTabStore } from '@/features/tests/advanced/modules/types';
import { existingTestFamily } from '@/features/tests/advanced/families';
import { FamilyAnalysisOptions } from '@/features/tests/advanced/components/FamilyAnalysisOptions';
import { PostDataControlsProvider } from '@/shared/flow/FlowSteps';
import { AnalysisInfo } from '@/shared/info/AnalysisInfo';
import { Sidebar } from './Sidebar';

const AdvancedTestRouter = lazy(() => import('@/features/tests/advanced/AdvancedTestRouter')
  .then((module) => ({ default: module.AdvancedTestRouter })));

export interface EstatisticaHandoffState {
  activeTestId?: string;
  recognizedColumns?: Record<string, number>;
}

interface RenderActiveTestProps {
  /**
   * `TestId`, não `string`: junto com o `default` exaustivo abaixo, isso faz
   * o TypeScript recusar a compilação assim que um novo id entrar em
   * `TEST_REGISTRY` sem um `case` correspondente aqui — a mesma garantia que
   * `TEST_ICONS` já tem em SidebarTestLink.tsx. Com `string`, o id novo
   * caía no `default` e o módulo simplesmente não renderizava, sem erro.
   */
  activeTestId: TestId;
  handoffRecognizedColumns?: Record<string, number>;
  onCrossTestHandoff: (testId: string, recognizedColumns?: Record<string, number>) => void;
}

function renderActiveTest({
  activeTestId,
  handoffRecognizedColumns,
  onCrossTestHandoff,
}: RenderActiveTestProps) {
  switch (activeTestId) {
    case 't-student':
      return <TStudentTest key={activeTestId} />;
    case 'mann-whitney':
      return <MannWhitneyTest key={activeTestId} />;
    case 'correlacao':
      return <CorrelacaoTest key={activeTestId} />;
    case 'prais-winsten':
      return <PraisWinstenTest key={activeTestId} />;
    case 'qui-quadrado':
      return <QuiQuadradoTest key={activeTestId} />;
    case 'anova-tukey':
      return (
        <AnovaTukeyTest
          key={activeTestId}
          onNavigateTest={(testId, recognizedColumns) =>
            onCrossTestHandoff(testId, recognizedColumns)
          }
        />
      );
    case 'kruskal-dunn':
      return (
        <KruskalDunnTest
          key={activeTestId}
          handoffRecognizedColumns={handoffRecognizedColumns}
          onNavigateTest={(testId) => onCrossTestHandoff(testId)}
        />
      );
    case 'poisson':
      return (
        <PoissonTest
          key={activeTestId}
          onNavigateTest={(testId, recognizedColumns) =>
            onCrossTestHandoff(testId, recognizedColumns)
          }
        />
      );
    case 'binomial-negativa':
      return (
        <BinomialNegativaTest
          key={activeTestId}
          handoffRecognizedColumns={handoffRecognizedColumns}
        />
      );
    case 'logistica':
      return <LogisticaTest key={activeTestId} />;
    default: {
      // Erro de compilação (TS2322) se um id de TEST_REGISTRY ficar sem
      // `case` acima — a ausência vira falha de build, não tela vazia.
      const exhaustive: never = activeTestId;
      return exhaustive;
    }
  }
}

// Deliberate two-column layout (D-05). Plan 01-10 mounts the active test
// module into #lacir-test-module-mount below — no placeholder copy here.
export function EstatisticaPage() {
  const {
    hasData,
    dataset,
    testSlots,
    switchTest,
    setDataset,
    setTestSlotMeta,
    persistenceMode,
    persistenceStatus,
    persistenceError,
    clearSession,
  } = useStatisticsSession();
  const reduceMotion = useReducedMotion();
  const location = useLocation();
  const [activity, setActivity] = useState<AnalysisActivity>();
  const reportActivity = useCallback((value: AnalysisActivity | undefined) => setActivity(value), []);
  const [pendingSwitch, setPendingSwitch] = useState<{ reason: 'busy' | 'results'; run: () => void }>();
  const switchSequence = useRef(0);
  const datasetRef = useRef(dataset);
  datasetRef.current = dataset;
  // Estado das abas avançadas, mantido aqui para que a volta ao cálculo básico
  // possa levar junto a base importada no modo avançado.
  const advancedStore = useRef<AdvancedTabStore>({ tabs: new Map(), familyDatasets: new Map() });
  // Só para avisar ao sair da página: a troca de análise nunca descarta a base.
  const protectedAnalysis = !!activity?.busy || isLargeAnalysis(activity) || isLargeAnalysis(dataset ? { rows: dataset.rows.length, columns: dataset.headers.length } : undefined);
  /**
   * Trocar de teste ou de tipo de cálculo é sempre permitido e mantém os dados
   * importados. Só pede confirmação quando a troca pode custar algo: um
   * processamento em andamento (é interrompido) ou resultados já calculados
   * (podem não ser mantidos).
   */
  function requestTestChange(id: string, action: () => void, { warn = true }: { warn?: boolean } = {}) {
    if (id === (advancedTestId ?? activeTestId)) return;
    const run = () => { switchSequence.current += 1; action(); };
    const reason = !warn ? undefined : activity?.busy ? 'busy' : activity?.hasResults ? 'results' : undefined;
    if (reason) setPendingSwitch({ reason, run });
    else run();
  }
  function confirmTestChange() {
    const run = pendingSwitch?.run;
    setPendingSwitch(undefined);
    run?.();
  }
  const [activeTestId, setActiveTestId] = useState<TestId>('t-student');
  const [handoffRecognizedColumns, setHandoffRecognizedColumns] = useState<
    Record<string, number> | undefined
  >();
  const [qualTesteOpen, setQualTesteOpen] = useState(false);
  const [advancedTestId, setAdvancedTestId] = useState<AdvancedTestId>();
  const [hasOpenedAdvanced, setHasOpenedAdvanced] = useState(false);
  const [handoff, setHandoff] = useState<AdvancedHandoff>();
  const handoffSequence = useRef(0);
  const rememberedModes = useRef(new Map<TestId, AdvancedTestId | undefined>());
  const showAdvanced = advancedTestId !== undefined;
  const existingFamily = advancedTestId ? existingTestFamily(advancedTestId) : activeTestId;
  const advancedTest = advancedTestId ? ADVANCED_TESTS[advancedTestId] : undefined;
  const canOpenAdvanced = import.meta.env.MODE !== 'offline' && window.location.protocol !== 'file:';

  useEffect(() => {
    if (!hasData) return;

    const handoff = location.state as EstatisticaHandoffState | null;
    const handoffId = handoff?.activeTestId;
    if (handoffId && isTestAvailable(handoffId)) {
      setActiveTestId(handoffId);
    }
    if (handoff?.recognizedColumns) {
      setHandoffRecognizedColumns(handoff.recognizedColumns);
    }
  }, [hasData, location.state]);

  function performSelectTest(id: string) {
    if (!isTestAvailable(id)) return;
    if (id === existingFamily) return;
    setHandoff(undefined);
    setAdvancedTestId(rememberedModes.current.get(id));
    if (id === activeTestId) return;
    // Cada teste guarda os seus: sair arquiva a tabela atual e entrar publica a
    // que aquele teste tinha. O encaminhamento pelos resultados é outro caminho
    // (handleCrossTestHandoff), que leva a tabela junto.
    switchTest(activeTestId, id);
    setHandoffRecognizedColumns(undefined);
    setActiveTestId(id);
  }

  function performSelectAdvanced(id: AdvancedTestId, transferData = false) {
    const family = existingTestFamily(id);
    if (family) {
      rememberedModes.current.set(family, id);
      if (family !== activeTestId) {
        switchTest(activeTestId, family);
        setHandoffRecognizedColumns(undefined);
        setActiveTestId(family);
      }
    }
    if (transferData && !showAdvanced && dataset) {
      const signature = sessionTableSignature(dataset);
      const shared = family ? advancedStore.current.familyDatasets.get(family) : undefined;
      if (signature && shared?.originSignature === signature) {
        // O modo avançado já tem exatamente esta tabela: reabri-la zeraria a
        // configuração e os resultados que ele guardou.
        setHandoff(undefined);
      } else {
        const transferred = buildBasicToAdvancedHandoff(activeTestId, dataset, testSlots?.[activeTestId]?.settings);
        handoffSequence.current += 1;
        setHandoff({
          id: handoffSequence.current,
          testId: id,
          table: transferred.table,
          bindings: transferred.bindings,
          signature,
        });
      }
    } else if (!transferData) {
      setHandoff(undefined);
    }
    setHasOpenedAdvanced(true);
    setAdvancedTestId(id);
  }

  /**
   * Volta do modo avançado ao cálculo básico da mesma família: se a base do
   * modo avançado não é a mesma tabela do básico (foi importada ou editada lá),
   * ela passa a ser a tabela do básico — os dados importados acompanham a troca.
   */
  function bringAdvancedDataToBasic(family: TestId) {
    const shared = advancedStore.current.familyDatasets.get(family);
    if (!shared) return;
    const current = datasetRef.current;
    if (shared.originSignature && shared.originSignature === sessionTableSignature(current)) return;
    const sequence = switchSequence.current;
    const publish = (next: SessionDataset) => {
      // Outra base: um resultado confirmado da tabela anterior não deve
      // reaparecer sozinho só porque a revisão coincide.
      setTestSlotMeta(family, { confirmedRevision: undefined });
      setDataset(next);
      const latest = advancedStore.current.familyDatasets.get(family);
      if (latest && latest.profile === shared.profile) {
        advancedStore.current.familyDatasets.set(family, { ...latest, originSignature: sessionTableSignature(next) });
      }
    };
    const editable = editableFamilyDataset(shared);
    if (editable) { publish(editable); return; }
    void familyDatasetToSession(shared)
      .then((next) => {
        // Descarta a conversão se o usuário já trocou de novo ou importou outra base.
        if (next && sequence === switchSequence.current && datasetRef.current === current) publish(next);
      })
      .catch(() => undefined);
  }

  function performSelectCalculation(id: TestId | AdvancedTestId) {
    if (!isTestAvailable(id)) {
      if (advancedTestIds.includes(id)) performSelectAdvanced(id, true);
      return;
    }
    if (showAdvanced && existingFamily === id) bringAdvancedDataToBasic(id);
    rememberedModes.current.set(id, undefined);
    setHandoff(undefined);
    setAdvancedTestId(undefined);
    if (id !== activeTestId) {
      switchTest(activeTestId, id);
      setHandoffRecognizedColumns(undefined);
      setActiveTestId(id);
    }
  }

  function handleSelectTest(id: string) { if (isTestAvailable(id) && id !== existingFamily) requestTestChange(id, () => performSelectTest(id)); }
  function selectAdvanced(id: AdvancedTestId, transferData = false) { requestTestChange(id, () => performSelectAdvanced(id, transferData)); }
  function selectCalculation(id: TestId | AdvancedTestId) { requestTestChange(id, () => performSelectCalculation(id)); }
  // O encaminhamento parte dos próprios resultados, leva a tabela junto e o
  // teste de origem reconstrói o resultado ao voltar: não há o que avisar.
  function handleCrossTestHandoff(id: string, columns?: Record<string, number>) { requestTestChange(id, () => performCrossTestHandoff(id, columns), { warn: false }); }

  // Trocar de teste na barra lateral recomeça a leitura do topo; mudar apenas o
  // tipo de cálculo/regressão dentro da mesma família preserva a posição atual.
  const pageScrollKey = existingFamily ?? advancedTestId;
  const didMountScrollRef = useRef(false);
  useEffect(() => {
    if (!didMountScrollRef.current) {
      didMountScrollRef.current = true;
      return;
    }
    if (typeof window === 'undefined' || typeof window.scrollTo !== 'function') return;
    const reduceMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    window.scrollTo({ top: 0, behavior: reduceMotion ? 'auto' : 'smooth' });
  }, [pageScrollKey]);

  function performCrossTestHandoff(testId: string, recognizedColumns?: Record<string, number>) {
    if (!isTestAvailable(testId) || testId === activeTestId) return;
    setAdvancedTestId(undefined);
    rememberedModes.current.set(testId, undefined);
    // Encaminhamento leva a tabela: arquiva no destino antes de trocar.
    setTestSlotMeta(testId, {});
    switchTest(activeTestId, testId);
    setActiveTestId(testId);
    if (recognizedColumns) {
      setHandoffRecognizedColumns(recognizedColumns);
    }
  }

  const activeTest = getTestById(existingFamily ?? activeTestId);
  const title = existingFamily ? activeTest.title : advancedTest!.title;
  const subtitle = existingFamily ? activeTest.subtitle : advancedTest!.detail;
  const example = existingFamily ? activeTest.example : advancedTest!.example;
  const [basicStudyContext, setBasicStudyContext] = useStudyContext(activeTestId);
  const basicActiveTable = useMemo(
    () => (dataset ? extractActiveDatasetTable(dataset) : undefined),
    [dataset],
  );
  const familyOptionsNode = canOpenAdvanced && existingFamily ? (
    <FamilyAnalysisOptions
      family={existingFamily}
      advancedId={advancedTestId}
      onSelect={selectCalculation}
      onExpand={(id) => selectAdvanced(id, true)}
      busy={false}
    />
  ) : null;

  return (
    <AnalysisActivityContext.Provider value={reportActivity}>
      <LeaveWarningGuard force={protectedAnalysis} />
      <Dialog open={!!pendingSwitch} onOpenChange={(open) => { if (!open) setPendingSwitch(undefined); }}>
        <DialogContent className="gap-0 overflow-hidden rounded-[18px] border border-white/[0.09] bg-[#0c0c0f] p-0 text-zinc-100 shadow-[0_24px_70px_-12px_rgba(0,0,0,0.8)] ring-0 sm:max-w-[464px] [&>[data-slot=dialog-close]]:top-4 [&>[data-slot=dialog-close]]:right-4 [&>[data-slot=dialog-close]]:rounded-lg [&>[data-slot=dialog-close]]:text-zinc-500 [&>[data-slot=dialog-close]]:hover:bg-white/[0.06] [&>[data-slot=dialog-close]]:hover:text-zinc-200">
          <div className="space-y-4 px-6 pt-6 pb-5">
            <DialogHeader className="gap-0 pr-8">
              <div className="flex items-start gap-3.5">
                <div className="mt-0.5 flex size-9 shrink-0 items-center justify-center rounded-[10px] border border-white/[0.08] bg-white/[0.03] text-zinc-300">
                  <AlertTriangle className="size-4" aria-hidden />
                </div>
                <div className="min-w-0 space-y-1">
                  <p className="text-[10px] font-medium uppercase tracking-[0.08em] text-zinc-500">
                    {pendingSwitch?.reason === 'busy' ? 'Processamento em andamento' : 'Resultados na tela'}
                  </p>
                  <DialogTitle className="text-[16px] leading-snug font-semibold tracking-[-0.015em] text-zinc-100">
                    Trocar de análise?
                  </DialogTitle>
                </div>
              </div>
              <DialogDescription className="pt-3 text-[13px] leading-[1.6] text-zinc-400">
                {pendingSwitch?.reason === 'busy'
                  ? 'A análise em andamento será interrompida. Você poderá rodá-la de novo quando voltar.'
                  : 'Os resultados calculados aqui podem não ser mantidos depois da troca.'}
              </DialogDescription>
            </DialogHeader>
            <div className="rounded-[10px] border border-white/[0.06] bg-white/[0.02] px-3.5 py-2.5 text-[12px] leading-relaxed text-zinc-400">
              Os dados importados continuam disponíveis: não será preciso importá-los de novo. Para guardar os resultados, exporte-os ou copie-os antes de trocar.
            </div>
          </div>
          <div className="flex flex-col-reverse gap-2 border-t border-white/[0.07] bg-white/[0.015] px-6 py-3.5 sm:flex-row sm:items-center sm:justify-end">
            <Button
              type="button"
              variant="ghost"
              className="h-9 rounded-[10px] border border-white/[0.1] px-3.5 text-[13px] font-medium text-zinc-300 hover:bg-white/[0.06] hover:text-zinc-100"
              onClick={() => setPendingSwitch(undefined)}
            >
              Continuar aqui
            </Button>
            <Button
              type="button"
              variant="ghost"
              className="h-9 rounded-[10px] bg-zinc-100 px-4 text-[13px] font-medium text-zinc-950 hover:bg-white hover:text-zinc-950"
              onClick={confirmTestChange}
            >
              Trocar de análise
            </Button>
          </div>
        </DialogContent>
      </Dialog>
      <PersistenceNotice
        mode={persistenceMode}
        status={persistenceStatus}
        message={persistenceError}
      />
      <div className="mx-auto flex min-h-[calc(100vh-4rem)] min-w-0 max-w-[1600px] gap-0">
        <Sidebar
          activeTestId={existingFamily ?? null}
          onSelectTest={handleSelectTest}
          onOpenQualTeste={() => setQualTesteOpen(true)}
          advanced={canOpenAdvanced ? { activeId: existingFamily ? undefined : advancedTestId, onSelect: (id) => selectAdvanced(id) } : undefined}
        />
        <section
          className="lacir-estatistica-main min-w-0 flex-1 px-4 py-6 sm:px-6 sm:py-8"
          data-has-session-data={hasData}
        >
          <div className="mb-6 flex items-center gap-2">
            <AnimatedTestTitle key={existingFamily ?? advancedTestId} title={title} className="font-sans text-display font-bold text-text" />
            <AnalysisInfo title={title} detail={subtitle} example={example} />
          </div>
          {hasOpenedAdvanced && <div hidden={!showAdvanced}>
            <AnalysisErrorBoundary resetKey={advancedTestId ?? 'advanced'} onClearData={clearSession}>
              <Suspense fallback={<p role="status" className="text-sm text-muted-foreground">Carregando análise…</p>}>
                <PostDataControlsProvider value={familyOptionsNode}>
                  <AdvancedTestRouter testId={advancedTestId} onSelectTest={selectAdvanced} handoff={handoff} store={advancedStore.current} />
                </PostDataControlsProvider>
              </Suspense>
            </AnalysisErrorBoundary>
          </div>}
          {!showAdvanced && <div>
          {/* A caixa do teste entra junto com o título, keyed para replay na troca. */}
          <motion.div
            key={activeTestId}
            id="lacir-test-module-mount"
            data-active-test-id={activeTestId}
            initial={reduceMotion ? false : { opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            transition={reduceMotion ? { duration: 0 } : { duration: 0.28, ease: 'easeOut' }}
          >
            <AnalysisErrorBoundary resetKey={`${activeTestId}|${dataset?.table?.id ?? 'sem-dados'}`} onClearData={clearSession}>
              <PostDataControlsProvider
                value={
                  <>
                    {familyOptionsNode}
                    {!showAdvanced && (
                      <StudyContextBar
                        testKey={activeTestId}
                        value={basicStudyContext}
                        onChange={setBasicStudyContext}
                        columns={basicActiveTable?.headers ?? dataset?.headers}
                        rows={basicActiveTable?.rows}
                      />
                    )}
                  </>
                }
              >
                {renderActiveTest({
                  activeTestId,
                  handoffRecognizedColumns,
                  onCrossTestHandoff: handleCrossTestHandoff,
                })}
              </PostDataControlsProvider>
            </AnalysisErrorBoundary>
          </motion.div>
          </div>}
        </section>
        <QualTesteModal
          open={qualTesteOpen}
          onOpenChange={setQualTesteOpen}
          onSelectTest={handleSelectTest}
        />
      </div>
    </AnalysisActivityContext.Provider>
  );
}
