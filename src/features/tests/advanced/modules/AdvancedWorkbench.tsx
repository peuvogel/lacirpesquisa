import { useReportAnalysisActivity } from '@/shared/session/analysisActivity';
import { AlphaSelector } from '@/features/tests/shared/AlphaSelector';
import { parseAlpha } from '@/features/tests/shared/alpha';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Button } from '@/components/ui/button';
import { TerminalText } from '@/components/ui/TerminalText';
import { downloadText } from '@/features/advanced-analysis/exportRun';
import {
  fingerprintFile,
  type DatasetColumn,
  type DatasetProfile,
} from '@/features/advanced-analysis/dataset';
import { encodeTable, type JoinPlan } from '@/features/advanced-analysis/join';
import type { EnvironmentalPlan } from '@/features/advanced-analysis/environment';
import { parseRecipe, remapRecipeColumns, type AnalysisRecipe, type AnalysisRun, type NamedAnalysis } from '@/features/advanced-analysis/recipe';
import { validateAdvancedDraft } from '@/features/advanced-analysis/validateDraft';
import { joinDataset, openDataset, preflightAnalysis, prepareEnvironment, runAnalysis, type AnalysisOptions } from '@/features/advanced-analysis/workerClient';
import type { AnalysisSource, AnalysisTerminalEntry } from '@/features/advanced-analysis/workerProtocol';
import { AnalyzeDataAction } from '@/features/tests/shared/AnalyzeDataAction';
import { LiveValidationAlert, type LiveValidationItem } from '@/features/tests/shared/LiveValidationAlert';
import { useStudyContext } from '@/features/tests/shared/studyContext';
import { ColumnPreviewTable, type ColumnRole } from '@/routes/estatistica/ColumnPreviewTable';
import { CollectionOriginsSummary } from '@/features/variables/ui/CollectionPanels';
import { TabularInputPanel } from '@/routes/estatistica/TabularInputPanel';
import { enabledRows, isColumnActive, type TableDocument } from '@/shared/data-input/tableDocument';
import { usePostDataControls } from '@/shared/flow/FlowSteps';
import { EnvironmentStep } from '../components/EnvironmentStep';
import { AnalysisField, inputStyle } from '../components/formControls';
import { IdentifiedGeographyPanel } from '../components/IdentifiedGeographyPanel';
import { JoinStep } from '../components/JoinStep';
import { DesignStep } from '../design/DesignStep';
import { makeAdvancedExample } from '../examples';
import { existingTestFamily } from '../families';
import { advancedTestForRecipe, defaultAdvancedRecipe, type AdvancedTestId } from '../registry';
import { AnalysisResults } from '../results/AnalysisResults';
import {
  applyDocumentReviewUpdate,
  applyPreviewColumnOverrides,
  buildEditableTableDocument,
  detectAdvancedColumnRoles,
  diffActiveColumnRenames,
  dropRenamedCutpointFlags,
  dropRenamedPredictorErrors,
  indexActiveColumnNames,
  isBinaryDatasetName,
  MAX_EDITABLE_BYTES,
  MAX_EDITABLE_ROWS,
} from './tableReview';
import type {
  AdvancedHandoff,
  AdvancedHandoffBindings,
  AdvancedTabSnapshot,
  AdvancedTabStore,
  FamilyDatasetSnapshot,
} from './types';

import { SelectMenu } from '@/components/ui/select-menu';
const emptyRecipe: AnalysisRecipe = {
  version: 1, fingerprint: '', question: '', model: 'logistic', outcome: '', predictors: [],
  variance: 'model', interactions: [], filters: [],
};

function applyHandoffBindings(
  base: AnalysisRecipe,
  bindings: AdvancedHandoffBindings | undefined,
  columns?: DatasetColumn[],
): AnalysisRecipe {
  if (!bindings) return base;
  const hasColumn = (name?: string) => !!name && (!columns || columns.some((column) => column.name === name));
  const next: AnalysisRecipe = structuredClone(base);

  if (bindings.question && !next.question) {
    next.question = bindings.question;
  }
  if (hasColumn(bindings.outcome)) {
    next.outcome = bindings.outcome!;
  }
  if ((next.model === 'poisson' || next.model === 'negative-binomial') && hasColumn(bindings.offset) && bindings.offset !== next.outcome) {
    next.offset = bindings.offset;
  }
  if (next.model === 'summary' && next.summary) {
    next.summary = {
      ...next.summary,
      ...(hasColumn(bindings.group) ? { group: bindings.group } : {}),
      ...(hasColumn(bindings.x) ? { x: bindings.x } : {}),
    };
  } else if (next.model !== 'summary' && bindings.predictors?.length) {
    const validPredictors = bindings.predictors
      .filter((term) => hasColumn(term.column) && term.column !== next.outcome && term.column !== next.offset)
      .map((term, index) => {
        const inspected = columns?.find((column) => column.name === term.column);
        const kind = inspected ? (inspected.kind === 'numeric' ? 'numeric' : 'categorical') : term.kind;
        return {
          column: term.column,
          kind,
          role: term.role ?? (index === 0 ? 'exposure' : 'adjustment'),
        };
      });
    if (validPredictors.length) next.predictors = validPredictors;
  }
  return next;
}

/**
 * A página pode marcar a base da família como já publicada no modo básico
 * (troca de volta para o cálculo básico). Essa marca sobrevive enquanto o
 * perfil for o mesmo, mesmo que esta aba não a conheça.
 */
function keptOriginSignature(
  existing: FamilyDatasetSnapshot | undefined,
  profile: DatasetProfile,
  own: string | undefined,
): string | undefined {
  return own ?? (existing?.profile === profile ? existing.originSignature : undefined);
}

function sameFamilyData(saved: AdvancedTabSnapshot, shared: FamilyDatasetSnapshot): boolean {
  if (!saved.profile) return false;
  return saved.profile === shared.profile || (
    saved.profile.fingerprint === shared.profile.fingerprint
    && saved.source?.sheetName === shared.source.sheetName
  );
}

function initialSnapshot(
  testId: AdvancedTestId,
  handoff: AdvancedHandoff | undefined,
  store: AdvancedTabStore,
): AdvancedTabSnapshot {
  const saved = store.tabs.get(testId);
  const family = existingTestFamily(testId);
  const shared = family ? store.familyDatasets.get(family) : undefined;
  // A aba guardada só volta como estava (com configuração e resultados) se a
  // base da família ainda for a mesma. Se outro modo da família importou ou
  // recebeu uma base nova, ela prevalece: os dados acompanham o usuário.
  if (saved && (!shared || sameFamilyData(saved, shared))) {
    return shared ? { ...saved, originSignature: shared.originSignature } : saved;
  }

  if (shared) {
    const baseRecipe = applyHandoffBindings(
      { ...defaultAdvancedRecipe(testId), fingerprint: shared.profile.fingerprint, sheet: shared.source.sheetName },
      handoff?.bindings,
      shared.profile.columns,
    );
    return {
      source: shared.source,
      profile: shared.profile,
      baseProfile: shared.baseProfile ?? shared.profile,
      tableDoc: shared.tableDoc,
      previewRoles: shared.previewRoles ?? detectAdvancedColumnRoles(shared.profile.columns),
      previewEnabled: shared.previewEnabled ?? shared.profile.columns.map(() => true),
      tableError: shared.tableError ?? '',
      recipe: baseRecipe,
      variants: [],
      rawText: shared.rawText,
      isExample: shared.isExample,
      selectedVariant: -1,
      invalidCutpoints: new Set(),
      rawErrors: {},
      error: '',
      dataError: '',
      originSignature: shared.originSignature,
    };
  }

  return {
    recipe: defaultAdvancedRecipe(testId),
    variants: [],
    rawText: '',
    isExample: false,
    selectedVariant: -1,
    invalidCutpoints: new Set(),
    rawErrors: {},
    error: '',
    dataError: '',
  };
}

/**
 * Shared workbench engine powering every advanced test module:
 * handles data upload/paste/handoff, live validation, worker preflight,
 * the primary "Analisar dados" action, and results rendering.
 */
export function AdvancedWorkbench({ testId, onSelectTest, handoff, store }: {
  testId: AdvancedTestId;
  onSelectTest: (id: AdvancedTestId) => void;
  handoff?: AdvancedHandoff;
  store: AdvancedTabStore;
}) {
  const [seed] = useState(() => initialSnapshot(testId, handoff, store));
  const [rawText, setRawText] = useState(seed.rawText);
  const [isExample, setIsExample] = useState(seed.isExample);
  const [source, setSource] = useState<AnalysisSource | undefined>(seed.source);
  const [profile, setProfile] = useState<DatasetProfile | undefined>(seed.profile);
  const [baseProfile, setBaseProfile] = useState<DatasetProfile | undefined>(seed.baseProfile ?? seed.profile);
  const [tableDoc, setTableDoc] = useState<TableDocument | undefined>(seed.tableDoc);
  const [previewRoles, setPreviewRoles] = useState<ColumnRole[]>(
    () => seed.previewRoles ?? (seed.profile ? detectAdvancedColumnRoles(seed.profile.columns) : []),
  );
  const [previewEnabled, setPreviewEnabled] = useState<boolean[]>(
    () => seed.previewEnabled ?? (seed.profile ? seed.profile.columns.map(() => true) : []),
  );
  const [tableError, setTableError] = useState(seed.tableError ?? '');
  const [tableUndoDepth, setTableUndoDepth] = useState(0);
  const [auxiliary, setAuxiliary] = useState(seed.auxiliary);
  const [recipe, setRecipe] = useState<AnalysisRecipe>(seed.recipe);
  const [variants, setVariants] = useState<NamedAnalysis[]>(seed.variants);
  const [selectedVariant, setSelectedVariant] = useState(seed.selectedVariant);
  const [formGeneration, setFormGeneration] = useState(0);
  const [invalidCutpoints, setInvalidCutpoints] = useState<Set<string>>(() => new Set(seed.invalidCutpoints));
  const [rawErrors, setRawErrors] = useState<Record<string, string>>(seed.rawErrors);
  const [dataLoading, setDataLoading] = useState(false);
  const [dataError, setDataError] = useState(seed.dataError);
  const [preflightState, setPreflightState] = useState<{ key: string; error: string }>({ key: '', error: '' });
  const [progress, setProgress] = useState('');
  const [error, setError] = useState(seed.error);
  const [result, setResult] = useState<AnalysisRun | undefined>(seed.result);
  const [terminalEntries, setTerminalEntries] = useState<AnalysisTerminalEntry[]>([]);
  const [terminalOpen, setTerminalOpen] = useState(false);
  const [terminalStatus, setTerminalStatus] = useState<'running' | 'done' | 'error' | 'cancelled'>('done');
  const [terminalElapsedMs, setTerminalElapsedMs] = useState<number>(0);
  // De qual tabela do modo básico veio a base atual. Vale só enquanto o perfil
  // for o mesmo objeto: importar, colar ou editar aqui cria outro perfil e a
  // base passa a ser "própria" do modo avançado.
  const [origin, setOrigin] = useState<{ signature: string; profile: DatasetProfile } | undefined>(
    () => (seed.originSignature && seed.profile ? { signature: seed.originSignature, profile: seed.profile } : undefined),
  );
  const originSignature = origin && origin.profile === profile ? origin.signature : undefined;

  useReportAnalysisActivity({ rows: profile?.rowsTotal ?? 0, columns: profile?.columns.length ?? 0, bytes: source?.file.size, busy: !!progress || dataLoading, hasResults: !!result });

  const active = useRef<AbortController | null>(null);
  const terminalSeqRef = useRef(0);
  const terminalStartRef = useRef(0);
  const terminalOpenRef = useRef(false);
  const terminalDelayTimerRef = useRef<number | null>(null);
  const terminalCloseTimerRef = useRef<number | null>(null);
  const terminalTickTimerRef = useRef<number | null>(null);
  const appliedHandoffIdRef = useRef<number | undefined>(seed.appliedHandoffId);
  const lastInspectedText = useRef(seed.rawText);
  const resultsRef = useRef<HTMLDivElement | null>(null);
  const previousResultRef = useRef<AnalysisRun | undefined>(seed.result);
  const tableHistoryRef = useRef<TableDocument[]>([]);
  const editFingerprintSeqRef = useRef(0);
  const pendingFingerprintRef = useRef<Promise<string | undefined> | null>(null);
  const snapshotRef = useRef<AdvancedTabSnapshot>(seed);

  snapshotRef.current = {
    source,
    profile,
    baseProfile,
    tableDoc,
    previewRoles,
    previewEnabled,
    tableError,
    auxiliary,
    recipe,
    variants,
    rawText,
    isExample,
    selectedVariant,
    result,
    invalidCutpoints,
    rawErrors,
    error,
    dataError,
    appliedHandoffId: appliedHandoffIdRef.current,
    originSignature,
  };

  // Persist tab snapshot on unmount & keep active family dataset synced right after commit.
  useEffect(() => {
    const family = existingTestFamily(testId);
    if (family && profile && source && variants.length === 0) {
      store.familyDatasets.set(family, {
        source,
        profile,
        baseProfile,
        tableDoc,
        previewRoles,
        previewEnabled,
        tableError,
        rawText,
        isExample,
        originSignature: keptOriginSignature(store.familyDatasets.get(family), profile, originSignature),
      });
    }
  }, [testId, profile, baseProfile, tableDoc, previewRoles, previewEnabled, tableError, source, rawText, isExample, variants.length, store, originSignature]);

  useEffect(() => () => {
    active.current?.abort();
    const snap = snapshotRef.current;
    store.tabs.set(testId, snap);
    const family = existingTestFamily(testId);
    if (family && snap.profile && snap.source && snap.variants.length === 0) {
      store.familyDatasets.set(family, {
        source: snap.source,
        profile: snap.profile,
        baseProfile: snap.baseProfile,
        tableDoc: snap.tableDoc,
        previewRoles: snap.previewRoles,
        previewEnabled: snap.previewEnabled,
        tableError: snap.tableError,
        rawText: snap.rawText,
        isExample: snap.isExample,
        originSignature: keptOriginSignature(store.familyDatasets.get(family), snap.profile, snap.originSignature),
      });
    }
  }, [testId, store]);

  useEffect(() => {
    if (!handoff || handoff.testId !== testId || appliedHandoffIdRef.current === handoff.id) return;
    const analyses = handoff.analyses;
    const baseSelected = analyses?.[0].recipe ?? defaultAdvancedRecipe(testId);
    const selected = analyses ? baseSelected : applyHandoffBindings(baseSelected, handoff.bindings);
    if (analyses) {
      setVariants(analyses);
      setSelectedVariant(0);
    } else {
      setVariants([]);
      setSelectedVariant(-1);
    }
    setIsExample(false);
    setAuxiliary(undefined);
    setResult(undefined);
    setInvalidCutpoints(new Set());
    setRawErrors({});
    setDataError('');
    setPreflightState({ key: '', error: '' });
    setFormGeneration((value) => value + 1);
    setRecipe(selected);
    if (!handoff.table) {
      appliedHandoffIdRef.current = handoff.id;
      return;
    }
    const csv = encodeTable(handoff.table.headers, handoff.table.rows);
    lastInspectedText.current = csv;
    setRawText(csv);
    setProfile(undefined);
    setSource(undefined);
    perform('Abrindo dados desta análise…', async (options) => {
      const inspection = await setDataset(
        { file: new File([csv], 'lacir-dados-da-analise.csv', { type: 'text/csv;charset=utf-8' }) },
        options,
        'never',
        csv,
      );
      setOrigin(handoff.signature ? { signature: handoff.signature, profile: inspection } : undefined);
      const nextRecipe = analyses
        ? selected
        : applyHandoffBindings(
          { ...selected, fingerprint: inspection.fingerprint, sheet: inspection.sheet },
          handoff.bindings,
          inspection.columns,
        );
      setRecipe(nextRecipe);
      setFormGeneration((value) => value + 1);
      appliedHandoffIdRef.current = handoff.id;
    }, { target: 'data' });
  }, [testId, handoff]);

  // Auto-inspect pasted delimited text as soon as at least header + 1 row exist.
  useEffect(() => {
    if (!rawText.trim() || rawText === lastInspectedText.current) return;
    const nonEmptyLines = rawText.split(/\r?\n/).filter((line) => line.trim().length > 0);
    if (nonEmptyLines.length < 2) {
      const warnTimer = window.setTimeout(() => {
        if (profile) {
          setProfile(undefined);
          setSource(undefined);
        }
        setDataError('Inclua o cabeçalho e pelo menos uma linha de dados.');
      }, 450);
      return () => window.clearTimeout(warnTimer);
    }

    const timer = window.setTimeout(() => {
      lastInspectedText.current = rawText;
      const file = new File([rawText], 'lacir-dados-colados.csv', { type: 'text/csv;charset=utf-8' });
      loadData(file, rawText, { fromPasteAuto: true });
    }, 350);

    return () => window.clearTimeout(timer);
  }, [rawText, profile]);

  function perform(
    label: string,
    action: (options: AnalysisOptions) => Promise<void>,
    opts: { target?: 'data' | 'action'; clearProfileOnError?: boolean } = {},
  ) {
    active.current?.abort();
    const controller = new AbortController();
    active.current = controller;
    const target = opts.target ?? 'action';
    if (target === 'data') {
      setDataLoading(true);
      setDataError('');
    } else {
      setError('');
    }
    setProgress(label);
    void action({
      signal: controller.signal,
      onProgress: (value) => {
        if (!controller.signal.aborted) setProgress(value);
      },
    }).catch((reason: unknown) => {
      if (controller.signal.aborted) return;
      const message = reason instanceof Error ? reason.message : 'Ocorreu uma falha na operação.';
      if (target === 'data') {
        if (opts.clearProfileOnError) {
          editFingerprintSeqRef.current += 1;
          pendingFingerprintRef.current = null;
          tableHistoryRef.current = [];
          setTableUndoDepth(0);
          setProfile(undefined);
          setBaseProfile(undefined);
          setTableDoc(undefined);
          committedColNamesRef.current = null;
          setPreviewRoles([]);
          setPreviewEnabled([]);
          setTableError('');
          setSource(undefined);
        }
        setDataError(message);
      } else {
        setError(message);
      }
    }).finally(() => {
      if (active.current !== controller) return;
      active.current = null;
      setProgress('');
      if (target === 'data') setDataLoading(false);
    });
  }

  function resetTableReviewState(inspection: DatasetProfile, editableText?: string) {
    editFingerprintSeqRef.current += 1;
    pendingFingerprintRef.current = null;
    tableHistoryRef.current = [];
    setTableUndoDepth(0);
    setBaseProfile(inspection);
    const nextDoc = buildEditableTableDocument(inspection, inspection.name, editableText);
    setTableDoc(nextDoc);
    committedColNamesRef.current = nextDoc ? indexActiveColumnNames(nextDoc, inspection) : null;
    setPreviewRoles(detectAdvancedColumnRoles(inspection.columns));
    setPreviewEnabled(inspection.columns.map(() => true));
    setTableError('');
  }

  async function setDataset(
    data: AnalysisSource,
    options: AnalysisOptions,
    rebind: 'if-empty' | 'always' | 'never' = 'if-empty',
    editableText?: string,
  ) {
    const inspection = await openDataset(data, options);
    options.signal.throwIfAborted();
    let reviewText = editableText;
    if (
      reviewText === undefined
      && !isBinaryDatasetName(data.file.name)
      && data.file.size <= MAX_EDITABLE_BYTES
      && inspection.rowsTotal <= MAX_EDITABLE_ROWS
      && typeof data.file.text === 'function'
    ) {
      reviewText = await data.file.text().catch(() => undefined);
      options.signal.throwIfAborted();
    }
    setSource({ ...data, sheetName: inspection.sheet });
    setProfile(inspection);
    resetTableReviewState(inspection, reviewText);
    if (rebind === 'always') {
      setRecipe((previous) => ({ ...previous, fingerprint: inspection.fingerprint, sheet: inspection.sheet }));
    } else if (rebind === 'if-empty') {
      setRecipe((previous) => previous.fingerprint ? previous : { ...previous, fingerprint: inspection.fingerprint, sheet: inspection.sheet });
    }
    return inspection;
  }

  function clearData() {
    active.current?.abort();
    if (handoff) appliedHandoffIdRef.current = handoff.id;
    editFingerprintSeqRef.current += 1;
    pendingFingerprintRef.current = null;
    lastInspectedText.current = '';
    tableHistoryRef.current = [];
    setTableUndoDepth(0);
    const family = existingTestFamily(testId);
    if (family) store.familyDatasets.delete(family);
    setRawText('');
    setIsExample(false);
    setSource(undefined);
    setProfile(undefined);
    setBaseProfile(undefined);
    setTableDoc(undefined);
    committedColNamesRef.current = null;
    setPreviewRoles([]);
    setPreviewEnabled([]);
    setTableError('');
    setAuxiliary(undefined);
    setResult(undefined);
    setDataLoading(false);
    setDataError('');
    setPreflightState({ key: '', error: '' });
    setError('');
  }

  function loadData(file: File, text = '', options: { fromPasteAuto?: boolean } = {}) {
    lastInspectedText.current = text;
    if (!options.fromPasteAuto) {
      editFingerprintSeqRef.current += 1;
      pendingFingerprintRef.current = null;
      tableHistoryRef.current = [];
      setTableUndoDepth(0);
      setRawText(text);
      setProfile(undefined);
      setBaseProfile(undefined);
      setTableDoc(undefined);
      committedColNamesRef.current = null;
      setPreviewRoles([]);
      setPreviewEnabled([]);
      setTableError('');
      setSource(undefined);
    }
    setIsExample(false);
    setResult(undefined);
    setAuxiliary(undefined);
    setPreflightState({ key: '', error: '' });
    const isExampleBeforeLoad = isExample;
    perform('Abrindo base…', async (actionOpts) => {
      if (!/\.(csv|tsv|txt|xlsx|parquet)$/i.test(file.name)) {
        throw new Error('Selecione um arquivo CSV, TSV, TXT delimitado, XLSX ou Parquet.');
      }
      const rebindMode = (options.fromPasteAuto || !variants.length) && !isExampleBeforeLoad ? 'always' : 'if-empty';
      const inspection = await setDataset({ file }, actionOpts, rebindMode, text || undefined);
      if (isExampleBeforeLoad) {
        setRecipe({ ...defaultAdvancedRecipe(testId), fingerprint: inspection.fingerprint, sheet: inspection.sheet });
        setFormGeneration((value) => value + 1);
        setInvalidCutpoints(new Set());
        setRawErrors({});
      }
    }, { target: 'data', clearProfileOnError: options.fromPasteAuto });
  }

  function loadExample() {
    perform('Abrindo exemplo…', async (options) => {
      const example = makeAdvancedExample(testId);
      const file = new File([example.csv], 'lacir-exemplo-simulado.csv', { type: 'text/csv;charset=utf-8' });
      const inspection = await setDataset({ file }, options, 'never', example.csv);
      lastInspectedText.current = example.csv;
      setRawText(example.csv);
      setIsExample(true);
      setAuxiliary(undefined);
      setSelectedVariant(-1);
      useVariant({ ...example.recipe, fingerprint: inspection.fingerprint, sheet: inspection.sheet }, false);
    }, { target: 'data' });
  }

  function loadAuxiliary(file: File) {
    setAuxiliary(undefined);
    perform('Lendo tabela auxiliar…', async (options) => {
      if (!/\.(csv|tsv|txt|xlsx|parquet)$/i.test(file.name)) {
        throw new Error('Selecione uma tabela auxiliar em formato compatível.');
      }
      const inspection = await openDataset({ file }, options);
      options.signal.throwIfAborted();
      setAuxiliary({ source: { file, sheetName: inspection.sheet }, profile: inspection });
    });
  }

  function join(plan: JoinPlan) {
    if (!source || !auxiliary) return;
    perform('Cruzando bases…', async (options) => {
      const { csv, audit } = await joinDataset(source, auxiliary.source, plan, options);
      const file = new File([csv], 'lacir-base-cruzada.csv', { type: 'text/csv;charset=utf-8' });
      await setDataset({ file, join: audit, environment: source.environment }, options, variants.length ? 'if-empty' : 'always', csv);
      setAuxiliary(undefined);
      setResult(undefined);
    });
  }

  function buildEnvironment(pm25: File, coverage: File, plan: EnvironmentalPlan) {
    if (!source) return;
    perform('Preparando a base diária…', async (options) => {
      const { csv, environment } = await prepareEnvironment(source, { file: pm25 }, { file: coverage }, plan, options);
      const file = new File([csv], 'lacir-pm25-estratos-diarios.csv', { type: 'text/csv;charset=utf-8' });
      const inspection = await setDataset({ file, environment }, options, 'never', csv);
      const primary: AnalysisRecipe = {
        ...emptyRecipe, fingerprint: inspection.fingerprint, model: 'poisson', outcome: 'hospitalizacoes',
        question: 'PM2,5 e internações em estratos diários, sem ajuste meteorológico',
        predictors: [{ column: 'pm25_lag0', kind: 'numeric', scale: 10, role: 'exposure' }],
        cluster: 'codmun6', variance: 'cluster', fixedEffects: ['estrato'], completeStrata: true,
      };
      const collection: NamedAnalysis[] = [{ label: 'PM2,5 no mesmo dia, sem ajuste meteorológico', recipe: primary }];
      if (plan.maxLag > 0) collection.push({
        label: 'Defasagens lineares simultâneas, sem ajuste meteorológico',
        recipe: { ...primary, predictors: Array.from({ length: plan.maxLag + 1 }, (_, lag) => ({
          column: `pm25_lag${lag}`, kind: 'numeric', scale: 10, role: 'exposure',
        })) },
      });
      if (plan.maxLag >= 2) collection.push({
        label: 'DLNM de PM2,5, sem ajuste meteorológico',
        recipe: { ...primary, predictors: [], distributedLag: {
          columns: Array.from({ length: plan.maxLag + 1 }, (_, lag) => `pm25_lag${lag}`), exposureKnots: 'quantiles',
          lagKnots: [0, Math.max(1, Math.round(plan.maxLag / 3)), plan.maxLag], reference: 'median', contrast: 'p90',
        } },
      });
      setAuxiliary(undefined);
      setVariants(collection);
      setSelectedVariant(0);
      useVariant(primary, true, { nextVariants: collection, nextSelectedVariant: 0 });
    });
  }

  const committedColNamesRef = useRef<Map<string, string> | null>(null);
  const updateRawError = useCallback((field: string, message: string | null) => {
    setRawErrors((previous) => {
      const current = previous[field] ?? null;
      if (current === message) return previous;
      const next = { ...previous };
      if (message) next[field] = message;
      else delete next[field];
      return next;
    });
  }, []);

  const activeGeographyRows = useMemo(() => {
    if (!profile) return [];
    if (!tableDoc) return profile.previewRows;
    const activeIndices = tableDoc.columns
      .map((column, index) => (isColumnActive(column) ? index : -1))
      .filter((index) => index >= 0);
    if (activeIndices.length !== profile.columns.length) return profile.previewRows;
    return enabledRows(tableDoc).map((row) => activeIndices.map((index) => row[index] ?? ''));
  }, [profile, tableDoc]);

  const activeDetectedCids = useMemo(() => {
    if (tableDoc || !profile?.detectedCids) return undefined;
    const names = new Set(profile.columns.map(({ name }) => name));
    return profile.detectedCids.filter(({ sourceColumn }) => !sourceColumn || names.has(sourceColumn));
  }, [profile, tableDoc]);

  const isPasteDirty = Boolean(rawText.trim() && rawText !== lastInspectedText.current);
  const postDataControls = usePostDataControls();
  const mustBind = !!profile && (recipe.fingerprint !== profile.fingerprint || recipe.sheet !== source?.sheetName);
  const validation = useMemo(
    () => validateAdvancedDraft(recipe, profile, { mustBind, rawErrors }),
    [recipe, profile, mustBind, rawErrors],
  );
  const recipeKey = useMemo(
    () => (profile ? `${profile.fingerprint}:${source?.sheetName ?? ''}:${JSON.stringify(recipe)}` : ''),
    [profile, source?.sheetName, recipe],
  );

  // Worker-side preflight catches row/value errors (after filters or non-numeric cells) immediately.
  useEffect(() => {
    if (
      !source
      || !profile
      || !!tableError
      || !validation.canRun
      || invalidCutpoints.size > 0
      || progress
      || dataLoading
      || isPasteDirty
      || /\.parquet$/i.test(source.file.name)
      || typeof Worker === 'undefined'
      || typeof preflightAnalysis !== 'function'
    ) {
      return;
    }

    const targetKey = recipeKey;
    const controller = new AbortController();
    const timer = window.setTimeout(() => {
      void (async () => {
        try {
          const validated = parseRecipe(JSON.stringify(recipe));
          await preflightAnalysis(source, validated, {
            signal: controller.signal,
            onProgress: () => {},
          });
          if (!controller.signal.aborted) {
            setPreflightState((prev) => (prev.error ? { key: targetKey, error: '' } : prev));
          }
        } catch (reason: unknown) {
          if (controller.signal.aborted) return;
          const message = reason instanceof Error ? reason.message : 'Os dados atuais são incompatíveis com esta configuração.';
          setPreflightState({ key: targetKey, error: message });
        }
      })();
    }, 250);

    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [source, profile, recipe, recipeKey, validation.canRun, invalidCutpoints.size, progress, dataLoading, isPasteDirty]);

  // Smoothly reveal analysis results right after an execution completes.
  useEffect(() => {
    const previous = previousResultRef.current;
    previousResultRef.current = result;
    if (!result || result === previous || typeof window === 'undefined') return;
    const node = resultsRef.current;
    if (!node || typeof node.scrollIntoView !== 'function') return;
    const reduceMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    node.scrollIntoView({ behavior: reduceMotion ? 'auto' : 'smooth', block: 'start' });
  }, [result]);

  function useVariant(
    loaded: AnalysisRecipe,
    navigate = true,
    collectionState?: { nextVariants: NamedAnalysis[]; nextSelectedVariant: number },
  ) {
    const targetTab = advancedTestForRecipe(loaded);
    const resolvedRecipe = !loaded.fingerprint && profile
      ? { ...loaded, fingerprint: profile.fingerprint, sheet: source?.sheetName }
      : loaded;

    if (navigate && targetTab !== testId) {
      // Save source/profile & collection into the target tab before navigating.
      const snap = snapshotRef.current;
      store.tabs.set(targetTab, {
        source: snap.source,
        profile: snap.profile,
        baseProfile: snap.baseProfile,
        tableDoc: snap.tableDoc,
        previewRoles: snap.previewRoles,
        previewEnabled: snap.previewEnabled,
        tableError: snap.tableError,
        auxiliary: snap.auxiliary,
        recipe: resolvedRecipe,
        variants: collectionState?.nextVariants ?? snap.variants,
        rawText: snap.rawText,
        isExample: snap.isExample,
        selectedVariant: collectionState?.nextSelectedVariant ?? snap.selectedVariant,
        invalidCutpoints: new Set(),
        rawErrors: {},
        error: '',
        dataError: '',
      });
      onSelectTest(targetTab);
      return;
    }

    setRecipe(resolvedRecipe);
    setFormGeneration((value) => value + 1);
    setInvalidCutpoints(new Set());
    setRawErrors({});
    setPreflightState({ key: '', error: '' });
    setResult(undefined);
  }

  function applyNextDocument(nextDoc: TableDocument, recordUndo = true) {
    if (!profile || !baseProfile) return;
    if (recordUndo && tableDoc) {
      tableHistoryRef.current = [...tableHistoryRef.current.slice(-24), tableDoc];
      setTableUndoDepth(tableHistoryRef.current.length);
    }
    setTableDoc(nextDoc);
    setResult(undefined);
    setPreflightState({ key: '', error: '' });

    const review = applyDocumentReviewUpdate(
      nextDoc,
      baseProfile,
      profile,
      source?.file.name ?? profile.name,
    );
    if (review.error || !review.profile || !review.file || review.csv === undefined) {
      setTableError(review.error ?? 'Revise as colunas antes de analisar.');
      return;
    }

    setTableError('');
    const baselineNames = committedColNamesRef.current ?? indexActiveColumnNames(tableDoc, profile);
    const { renameMap, nextNamesById } = diffActiveColumnRenames(baselineNames, nextDoc, review.profile);
    committedColNamesRef.current = nextNamesById;

    const previousFingerprint = profile.fingerprint;
    const wasBound = recipe.fingerprint === previousFingerprint;
    setProfile(review.profile);
    if (renameMap.size > 0) {
      setRecipe((current) => remapRecipeColumns(current, renameMap));
      setVariants((current) => (
        current.length
          ? current.map((variant) => ({ ...variant, recipe: remapRecipeColumns(variant.recipe, renameMap) }))
          : current
      ));
      setInvalidCutpoints((previous) => dropRenamedCutpointFlags(previous, renameMap));
      setRawErrors((previous) => dropRenamedPredictorErrors(previous, renameMap));
    }
    setSource((previous) => ({
      file: review.file!,
      sheetName: previous?.sheetName,
      join: previous?.join,
      environment: previous?.environment,
    }));

    const seq = ++editFingerprintSeqRef.current;
    const fpPromise = fingerprintFile(review.file)
      .then((nextFingerprint) => {
        if (editFingerprintSeqRef.current !== seq) return undefined;
        setProfile((current) => (current ? { ...current, fingerprint: nextFingerprint } : current));
        if (wasBound) {
          setRecipe((current) => (
            current.fingerprint === previousFingerprint
              ? { ...current, fingerprint: nextFingerprint }
              : current
          ));
        }
        return nextFingerprint;
      })
      .catch(() => undefined);
    pendingFingerprintRef.current = fpPromise;
  }

  function handleTableDocumentChange(nextDoc: TableDocument) {
    applyNextDocument(nextDoc, true);
  }

  function handleUndoTable() {
    const previous = tableHistoryRef.current[tableHistoryRef.current.length - 1];
    if (!previous) return;
    tableHistoryRef.current = tableHistoryRef.current.slice(0, -1);
    setTableUndoDepth(tableHistoryRef.current.length);
    applyNextDocument(previous, false);
  }

  function syncPreviewColumns(nextRoles: ColumnRole[], nextEnabled: boolean[]) {
    setPreviewRoles(nextRoles);
    setPreviewEnabled(nextEnabled);
    setResult(undefined);
    setPreflightState({ key: '', error: '' });
    if (!baseProfile || !profile) return;
    const updated = applyPreviewColumnOverrides(baseProfile, profile, nextRoles, nextEnabled);
    if (updated.error || !updated.profile) {
      setTableError(updated.error ?? 'Revise as colunas antes de analisar.');
      return;
    }
    setTableError('');
    setProfile(updated.profile);
  }

  function handlePreviewRoleChange(index: number, role: ColumnRole) {
    const nextRoles = previewRoles.map((value, position) => (position === index ? role : value));
    syncPreviewColumns(nextRoles, previewEnabled);
  }

  function handlePreviewEnabledChange(index: number, enabled: boolean) {
    const nextEnabled = previewEnabled.map((value, position) => (position === index ? enabled : value));
    syncPreviewColumns(previewRoles, nextEnabled);
  }

  function handleResetPreviewColumns() {
    if (!baseProfile) return;
    syncPreviewColumns(detectAdvancedColumnRoles(baseProfile.columns), previewEnabled);
  }

  const clearTerminalTimers = useCallback(() => {
    if (terminalDelayTimerRef.current !== null) {
      window.clearTimeout(terminalDelayTimerRef.current);
      terminalDelayTimerRef.current = null;
    }
    if (terminalCloseTimerRef.current !== null) {
      window.clearTimeout(terminalCloseTimerRef.current);
      terminalCloseTimerRef.current = null;
    }
    if (terminalTickTimerRef.current !== null) {
      window.clearInterval(terminalTickTimerRef.current);
      terminalTickTimerRef.current = null;
    }
  }, []);

  useEffect(() => () => clearTerminalTimers(), [clearTerminalTimers]);

  const appendTerminalEntry = useCallback(
    (entry: { kind: AnalysisTerminalEntry['kind']; text: string; detail?: string }) => {
      terminalSeqRef.current += 1;
      const id = terminalSeqRef.current;
      const elapsedMs = Math.max(0, Math.round(performance.now() - terminalStartRef.current));
      setTerminalEntries((prev) => {
        const next = [...prev, { id, ...entry, elapsedMs }];
        return next.length > 60 ? next.slice(next.length - 60) : next;
      });
    },
    [],
  );

  function execute() {
    if (!source || tableError || !validation.canRun || invalidCutpoints.size > 0 || activePreflightError || isPasteDirty) return;
    setResult(undefined);
    clearTerminalTimers();
    const isComplex =
      (profile?.rowsTotal ?? 0) >= 500
      || recipe.predictors.length >= 4
      || recipe.predictors.some((term) => Boolean(term.spline))
      || recipe.interactions.length > 0
      || recipe.model === 'logistic-mixed'
      || recipe.model === 'logistic-gee'
      || recipe.model === 'cox'
      || recipe.model === 'negative-binomial'
      || Boolean(recipe.fixedEffects?.length || recipe.distributedLag || recipe.series);

    terminalStartRef.current = performance.now();
    setTerminalEntries([]);
    setTerminalStatus('running');
    setTerminalElapsedMs(0);

    if (isComplex) {
      terminalOpenRef.current = true;
      setTerminalOpen(true);
    } else {
      terminalOpenRef.current = false;
      setTerminalOpen(false);
      terminalDelayTimerRef.current = window.setTimeout(() => {
        terminalOpenRef.current = true;
        setTerminalOpen(true);
      }, 180);
    }

    // The terminal owns its clock. Updating this workbench every 80 ms used
    // to re-render the entire data preview and design while the worker ran.

    perform('Preparando execução…', async (options) => {
      try {
        const pendingFp = pendingFingerprintRef.current ? await pendingFingerprintRef.current : undefined;
        options.signal.throwIfAborted();
        const targetRecipe = pendingFp && recipe.fingerprint !== pendingFp && !mustBind
          ? { ...recipe, fingerprint: pendingFp }
          : recipe;
        const validated = parseRecipe(JSON.stringify(targetRecipe));
        const run = await runAnalysis(source, validated, {
          ...options,
          onLog: (entry) => {
            if (!options.signal.aborted) appendTerminalEntry(entry);
          },
        });
        options.signal.throwIfAborted();
        clearTerminalTimers();
        setTerminalElapsedMs(Math.max(0, Math.round(performance.now() - terminalStartRef.current)));
        setTerminalStatus('done');
        setResult(run);
      } catch (caught) {
        clearTerminalTimers();
        setTerminalElapsedMs(Math.max(0, Math.round(performance.now() - terminalStartRef.current)));
        if (options.signal.aborted) {
          appendTerminalEntry({ kind: 'warn', text: 'Execução cancelada pelo usuário.' });
          setTerminalStatus('cancelled');
          if (terminalOpenRef.current) {
            terminalCloseTimerRef.current = window.setTimeout(() => {
              terminalOpenRef.current = false;
              setTerminalOpen(false);
            }, 650);
          }
        } else {
          const message = caught instanceof Error ? caught.message : 'Falha na execução.';
          appendTerminalEntry({ kind: 'error', text: message });
          setTerminalStatus('error');
        }
        throw caught;
      }
    });
  }

  const activePreflightError = preflightState.key === recipeKey ? preflightState.error : '';
  const liveIssues: LiveValidationItem[] = useMemo(() => {
    const items: LiveValidationItem[] = tableError
      ? [{ code: 'table-review', severity: 'error', message: tableError }]
      : [];
    for (const issue of validation.issues) {
      items.push({ severity: issue.severity, message: issue.message });
    }
    if (activePreflightError && !items.some((item) => item.message === activePreflightError)) {
      items.push({ code: 'preflight', severity: 'error', message: activePreflightError });
    }
    if (invalidCutpoints.size > 0 && !items.some((item) => /faixas numéricas/i.test(item.message))) {
      items.push({ code: 'cutpoints-fallback', severity: 'error', message: 'Corrija os limites das faixas numéricas antes de analisar os dados ou salvar a receita.' });
    }
    return items;
  }, [tableError, validation.issues, activePreflightError, invalidCutpoints.size]);

  const canExecute = !!source && !!profile && !tableError && validation.canRun && !activePreflightError && !invalidCutpoints.size && !progress && !dataLoading && !isPasteDirty;
  const canSaveRecipe = !!profile && !tableError && validation.canSaveRecipe && !invalidCutpoints.size && !progress && !dataLoading && !isPasteDirty;
  const firstBlockingIssue = liveIssues.find((issue) => issue.severity === 'error')?.message ?? null;
  const detectedColumnRoles = useMemo(
    () => (baseProfile ? detectAdvancedColumnRoles(baseProfile.columns) : undefined),
    [baseProfile],
  );

  const contextKey = existingTestFamily(testId) ?? testId;
  const [studyContext, setStudyContext] = useStudyContext(contextKey);

  return <div className="space-y-5" data-active-advanced-test={testId}>
    <fieldset disabled={!!progress}>
      <TabularInputPanel allowParquet showPreview={false} rawText={rawText}
        status={dataLoading || (!profile && isPasteDirty) ? 'parsing' : dataError ? 'error' : profile ? 'loaded' : 'idle'}
        headers={profile?.columns.map(({ name }) => name) ?? []} bodyRows={profile?.previewRows ?? []}
        recognizedColumns={{}} importSummary={null}
        error={dataError ? { message: dataError, details: [] } : null}
        requestId={0}
        setRawText={(value) => {
          if (!value.trim()) {
            clearData();
            return;
          }
          setRawText(value);
          setDataError('');
          setPreflightState({ key: '', error: '' });
          setResult(undefined);
        }}
        setFile={async (file) => loadData(file)} reset={clearData}
        onUseExample={loadExample} onClear={clearData} />
    </fieldset>
    {rawText.trim() && !profile && !dataLoading && <Button type="button" variant="secondary" disabled={!!progress}
      onClick={() => loadData(new File([rawText], 'lacir-dados-colados.csv', { type: 'text/csv;charset=utf-8' }), rawText)}>Usar dados colados</Button>}
    {variants.length > 0 && <AnalysisField label="Análise pré-configurada"><SelectMenu className={inputStyle} disabled={!!progress} value={selectedVariant} onChange={(event) => {
        const index = Number(event.currentTarget.value);
        if (!variants[index]) return;
        setSelectedVariant(index);
        useVariant(variants[index].recipe);
      }}>
        <option value={-1}>Selecione uma receita</option>
        {variants.map(({ label }, index) => <option value={index} key={index}>{label}</option>)}
      </SelectMenu>
    </AnalysisField>}
    {source && profile?.sheets && profile.sheets.length > 1 && <AnalysisField label="Aba da planilha"><SelectMenu className={inputStyle} disabled={!!progress} value={source.sheetName ?? ''} onChange={(event) => {
        const sheetName = event.currentTarget.value;
        if (!sheetName) return;
        setResult(undefined);
        perform('Abrindo aba…', async (options) => { await setDataset({ file: source.file, sheetName }, options, variants.length ? 'if-empty' : 'always'); }, { target: 'data' });
      }}>
        <option value="">Selecione a aba</option>
        {profile.sheets.map((sheet) => <option key={sheet} value={sheet}>{sheet}</option>)}
      </SelectMenu>
    </AnalysisField>}
    {profile && <>
      <div className="space-y-3">
        <h2 className="text-lg font-bold text-foreground">Revise as colunas antes de analisar</h2>
        <p className="text-sm text-muted-foreground">
          {profile.rowsTotal.toLocaleString('pt-BR')} observações · {profile.columns.length} colunas
          {profile.emptyRows > 0 ? ` · ${profile.emptyRows} linhas vazias` : ''}
        </p>
        {(baseProfile ?? profile).collection && <CollectionOriginsSummary collection={(baseProfile ?? profile).collection!} />}
        <fieldset className="min-w-0" disabled={!!progress}>
          <ColumnPreviewTable
            headers={baseProfile?.columns.map((column) => column.name) ?? profile.columns.map((column) => column.name)}
            bodyRows={baseProfile?.previewRows ?? profile.previewRows}
            document={tableDoc}
            onDocumentChange={handleTableDocumentChange}
            editable={Boolean(tableDoc)}
            showActions={false}
            sourceLabel={profile.name}
            totalRowsCount={profile.rowsTotal}
            detectedColumnRoles={detectedColumnRoles}
            columnRoles={tableDoc ? undefined : previewRoles}
            columnEnabledFlags={tableDoc ? undefined : previewEnabled}
            onColumnRoleChange={tableDoc ? undefined : handlePreviewRoleChange}
            onColumnEnabledChange={tableDoc ? undefined : handlePreviewEnabledChange}
            onResetColumnRoles={tableDoc ? undefined : handleResetPreviewColumns}
            onUndo={tableUndoDepth > 0 ? handleUndoTable : undefined}
          />
        </fieldset>
      </div>
      <IdentifiedGeographyPanel
        profile={profile}
        rows={activeGeographyRows}
        isParquet={Boolean(source?.file.name.endsWith('.parquet'))}
      />
      {mustBind && <div className="flex flex-wrap items-center justify-between gap-2 border-l-2 border-warning pl-3 py-1 text-sm">
        <p className="text-foreground">A receita foi vinculada a outra base ou aba. Confirme a fonte para calcular novamente.</p>
        <Button type="button" variant="outline" onClick={() => setRecipe({ ...recipe, fingerprint: profile.fingerprint, sheet: source?.sheetName })}>Vincular à base atual</Button>
      </div>}
      {source?.join && <div className="flex flex-wrap items-center gap-2 text-sm">
        <p>{source.join.matched.toLocaleString('pt-BR')} observações com correspondência e {source.join.unmatched.toLocaleString('pt-BR')} sem correspondência.</p>
        <Button type="button" variant="outline" onClick={async () => downloadText(source.file.name, await source.file.text(), 'text/csv;charset=utf-8')}>Salvar base cruzada</Button>
      </div>}
      {source?.environment && <div className="space-y-2 border-t border-border/60 pt-3 text-sm">
        <p>{source.environment.strata.toLocaleString('pt-BR')} estratos válidos · {source.environment.eventsRetained.toLocaleString('pt-BR')} de {source.environment.eventsRead.toLocaleString('pt-BR')} internações incluídas.</p>
        <p>{source.environment.discardedForSihCoverage.toLocaleString('pt-BR')} estratos excluídos por cobertura do SIH · {source.environment.discardedForPm25.toLocaleString('pt-BR')} por PM2,5 faltante.</p>
        <p className="text-muted-foreground">Base para a análise de PM2,5 sem ajuste por meteorologia ou focos de calor.</p>
        <div className="flex flex-wrap gap-2">
          <Button type="button" variant="outline" onClick={async () => downloadText(source.file.name, await source.file.text(), 'text/csv;charset=utf-8')}>Salvar estratos CSV</Button>
          <Button type="button" variant="outline" onClick={() => downloadText('lacir-pm25-auditoria.json', JSON.stringify(source.environment, null, 2), 'application/json')}>Salvar auditoria JSON</Button>
        </div>
      </div>}
    </>}
    {profile && <JoinStep key={profile.fingerprint} left={profile} right={auxiliary?.profile} disabled={!!progress} onLoad={loadAuxiliary} onJoin={join} onClearAuxiliary={() => setAuxiliary(undefined)} />}
    {profile && !source?.environment && ['codmun6', 'data', 'desfecho', 'hospitalizacoes'].every((name) => profile.columns.some((column) => column.name === name)) &&
      <EnvironmentStep key={profile.fingerprint} disabled={!!progress} onPrepare={buildEnvironment} />}
    {(profile || Boolean(handoff?.table && handoff.testId === testId && appliedHandoffIdRef.current !== handoff.id)) && postDataControls}
    {profile && <fieldset className="min-w-0" disabled={!!progress}>
      <DesignStep
        key={formGeneration}
        testId={testId}
        columns={profile.columns}
        rows={activeGeographyRows}
        columnStats={profile.columnStats}
        recipe={recipe}
        errors={validation.byField}
        onChange={(value) => { setRecipe(value); setResult(undefined); }}
        onCutpointValidity={(column, invalid) => {
          setInvalidCutpoints((previous) => {
            const next = new Set(previous);
            if (invalid) next.add(column);
            else next.delete(column);
            return next;
          });
          if (invalid) setResult(undefined);
        }}
        onRawErrorChange={updateRawError}
        studyContext={studyContext}
        detectedCids={activeDetectedCids}
        detectedContext={!tableDoc && baseProfile?.columns.length === profile.columns.length && baseProfile.columns.every((column, index) => column.name === profile.columns[index]?.name) ? profile.detectedContext : undefined}
        onStudyContextChange={setStudyContext}
      />
    </fieldset>}
    {profile ? (
      <div className="space-y-3 pt-2">
        {liveIssues.length > 0 && (
          <LiveValidationAlert
            issues={liveIssues}
            errorTitle="Corrija antes de analisar"
            warningTitle="Observações antes de analisar"
          />
        )}
        {error && (
          <p role="alert" className="border-l-2 border-destructive pl-3 py-1 text-sm text-destructive">
            {error}
          </p>
        )}
        <AlphaSelector value={parseAlpha(recipe.alpha)} onChange={(alpha) => { setRecipe({ ...recipe, alpha }); setResult(undefined); }} />
        <AnalyzeDataAction
          onClick={execute}
          disabled={!canExecute}
          busy={!!progress}
          busyLabel={progress || 'Analisando dados…'}
          blockedHint={
            !canExecute && !progress
              ? firstBlockingIssue ?? 'Revise as variáveis e configurações acima para liberar a análise.'
              : null
          }
          secondaryActions={
            <>
              <Button
                type="button"
                variant="outline"
                disabled={!canSaveRecipe}
                onClick={() => {
                  try {
                    const validated = parseRecipe(JSON.stringify(recipe));
                    setError('');
                    downloadText('lacir-receita.json', JSON.stringify(validated, null, 2), 'application/json');
                  } catch (reason) {
                    setError(reason instanceof Error ? reason.message : 'A receita não pôde ser salva.');
                  }
                }}
              >
                Salvar receita JSON
              </Button>
              {progress && (
                <Button type="button" variant="outline" onClick={() => active.current?.abort()}>
                  Cancelar
                </Button>
              )}
            </>
          }
        />
        <TerminalText
          open={terminalOpen}
          entries={terminalEntries}
          status={terminalStatus}
          elapsedMs={terminalElapsedMs}
          onDismiss={() => {
            terminalOpenRef.current = false;
            setTerminalOpen(false);
          }}
        />
        {progress && <p role="status" className="sr-only">{progress}</p>}
      </div>
    ) : (
      <>
        {progress && (
          <div className="flex flex-wrap items-center gap-3">
            <Button type="button" variant="outline" onClick={() => active.current?.abort()}>Cancelar</Button>
            <p role="status" className="text-sm text-muted-foreground">{progress}</p>
          </div>
        )}
        {error && <p role="alert" className="rounded-md border border-destructive/40 bg-destructive/10 p-3 text-sm">{error}</p>}
      </>
    )}
    {result && <div ref={resultsRef}><AnalysisResults run={result} /></div>}
  </div>;
}
