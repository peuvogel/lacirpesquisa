import { BasicAnalysisRunner } from '@/features/tests/shared/BasicAnalysisRunner';
import { useEffect, useMemo, useState, useRef } from 'react';
import { parseAlpha, type AlphaValue } from '@/features/tests/shared/alpha';
import { ResultsPanelWithCustomizer } from '@/shared/charts/ResultsPanelWithCustomizer';
import { deriveRecognizedColumnsFromTabular } from '@/shared/data-input/recognizedColumnsFromTabular';
import { useAnalysisTable } from '@/shared/data-input/useAnalysisTable';
import { FlowSteps, type FlowStep } from '@/shared/flow/FlowSteps';
import { useStatisticsSession } from '@/shared/session/StatisticsSessionProvider';
import { ClearDataButton } from '@/routes/estatistica/ClearDataButton';
import { TabularInputPanel } from '@/routes/estatistica/TabularInputPanel';
import { AnalysisResultBoundary } from '@/routes/estatistica/AnalysisErrorBoundary';
import {
  TStudentConfigPanel,
  TStudentValidationAlert,
  type TStudentLoadedInput,
} from './TStudentConfigPanel';
import {
  exampleText,
  TABULAR_OPTIONS,
  type TStudentMode,
} from './tStudentConfig';
import {
  buildTStudentChartPresets,
  getDefaultTStudentChartPreset,
  T_STUDENT_CHART_ANNOTATIONS,
} from './tStudentCharts';
import {
  buildDatasetFromConfirmed,
  buildMetrics,
  runAnalysis,
  toEngineOutput,
  validateSampleSize,
} from './tStudentEngine';
import { buildTStudentInterpretation } from './tStudentInterpretation';

interface ConfirmedDataset {
  headers: string[];
  rows: string[][];
  sourceLabel: string;
  recognizedColumns: Record<string, number>;
}

function initialLoadedFromSession(
  sessionDataset: ReturnType<typeof useStatisticsSession>['dataset'],
): TStudentLoadedInput | null {
  if (!sessionDataset) return null;
  return {
    headers: sessionDataset.headers,
    rows: sessionDataset.rows,
    recognizedColumns: deriveRecognizedColumnsFromTabular(
      sessionDataset.headers,
      sessionDataset.rows,
      TABULAR_OPTIONS,
    ),
    sourceLabel: sessionDataset.sourceLabel,
  };
}

function initialStepFromSession(
  sessionDataset: ReturnType<typeof useStatisticsSession>['dataset'],
): FlowStep {
  return sessionDataset ? 'configurar' : 'dados';
}

export function TStudentTest() {
  const { dataset: sessionDataset } = useStatisticsSession();
  const analysisTable = useAnalysisTable('t-student', { tabularOptions: TABULAR_OPTIONS });
  const tabular = analysisTable.tabular;

  const [activeStep, setActiveStep] = useState<FlowStep>(() => initialStepFromSession(sessionDataset));
  const [loadedInput, setLoadedInput] = useState<TStudentLoadedInput | null>(() =>
    initialLoadedFromSession(sessionDataset),
  );
  const [confirmedDataset, setConfirmedDataset] = useState<ConfirmedDataset | null>(null);
  const [mode, setMode] = useState<TStudentMode>(
    () => (analysisTable.settings.mode as TStudentMode) ?? 'independent',
  );
  const [alpha, setAlphaState] = useState<AlphaValue>(() =>
    parseAlpha(analysisTable.settings.alpha),
  );
  const alphaChangedLocallyRef = useRef(false);
  useEffect(() => {
    if (!alphaChangedLocallyRef.current) setAlphaState(parseAlpha(analysisTable.settings.alpha));
  }, [analysisTable.settings.alpha]);

  // A configuração viaja com a tabela: voltar ao teste e recalcular com um alfa
  // diferente do que foi confirmado mostraria números de outro ajuste.
  function setAlpha(next: AlphaValue) {
    alphaChangedLocallyRef.current = true;
    setAlphaState(next);
    analysisTable.setSettings({ alpha: next });
  }
  const [showSoftReset, setShowSoftReset] = useState(false);

  useEffect(() => {
    if (!analysisTable.loadedInput) {
      setLoadedInput(null);
      setActiveStep('dados');
      return;
    }
    setLoadedInput(analysisTable.loadedInput);
    setActiveStep((step) => (step === 'dados' ? 'configurar' : step));
  }, [analysisTable.loadedInput]);

  // Espelho do efeito abaixo: ao voltar ao teste, o resultado reconstruído pela
  // sessão é adotado uma única vez, para cair direto nos resultados. Sem o
  // guarda, ele reverteria toda invalidação local (trocar modo, α, período).
  const adoptedConfirmedRef = useRef(false);
  useEffect(() => {
    if (adoptedConfirmedRef.current) return;
    // Confirmar manualmente também consome a chance de adoção: sem isto, a
    // próxima invalidação local seria revertida pelo confirmado da sessão.
    if (confirmedDataset) {
      adoptedConfirmedRef.current = true;
      return;
    }
    if (!analysisTable.confirmed) return;
    adoptedConfirmedRef.current = true;
    setConfirmedDataset(analysisTable.confirmed);
    setActiveStep('resultados');
  }, [analysisTable.confirmed, confirmedDataset]);

  useEffect(() => {
    if (analysisTable.confirmed || !confirmedDataset) return;
    setConfirmedDataset(null);
    setShowSoftReset(true);
    setActiveStep((step) => (step === 'resultados' ? 'configurar' : step));
  }, [analysisTable.confirmed, confirmedDataset]);

  function handleUseExample() {
    analysisTable.useExample(exampleText);
  }

  function handleModeChange(nextMode: TStudentMode) {
    if (nextMode === mode) return;
    if (confirmedDataset) {
      setConfirmedDataset(null);
      setShowSoftReset(true);
      if (activeStep === 'resultados') setActiveStep('configurar');
    }
    setMode(nextMode);
    analysisTable.setSettings({ mode: nextMode });
  }

  function handleConfigureConfirm(confirmed: {
    headers: string[];
    rows: string[][];
    recognizedColumns: Record<string, number>;
  }) {
    const sourceLabel = loadedInput?.sourceLabel ?? 'colado';
    const nextDataset = analysisTable.confirm() ?? { ...confirmed, sourceLabel };
    setConfirmedDataset(nextDataset);
    setShowSoftReset(false);
    setActiveStep('resultados');
  }

  function handleClearData(confirmado = false) {
    analysisTable.requestClear(() => {
      setLoadedInput(null);
      setConfirmedDataset(null);
      setShowSoftReset(false);
      setActiveStep('dados');
    }, { confirmado });
  }

  const canAdvance = useMemo(
    () => ({
      dados: true,
      configurar: Boolean(loadedInput),
      resultados: Boolean(confirmedDataset),
    }),
    [loadedInput, confirmedDataset],
  );

  function renderResults() {
    if (!confirmedDataset || !loadedInput) return null;

    return <BasicAnalysisRunner testId="t-student" input={confirmedDataset} options={{ mode }} alpha={alpha}>
      {({ dataset, result, engineOutput }) => {
        const alphaNumber = alpha;
        const metrics = buildMetrics(engineOutput.result, engineOutput.labels);
        const interpretation = buildTStudentInterpretation(engineOutput.result, alphaNumber, engineOutput.labels);

        return (
          <ResultsPanelWithCustomizer
            title="Resultados"
            metrics={metrics}
            alpha={alpha}
            engineOutput={engineOutput}
            presets={buildTStudentChartPresets(mode)}
            defaultPresetId={getDefaultTStudentChartPreset(mode, engineOutput.result, engineOutput.labels)}
            preferenceScopeId={`t-student-${mode}`}
            annotations={T_STUDENT_CHART_ANNOTATIONS}
            interpretation={interpretation}
            exportFilename="t-student-lacirstat.png"
            actions={<ClearDataButton onCleared={() => handleClearData(true)} />}
          />
        );
      }}
    </BasicAnalysisRunner>;
  }

  return (
    <FlowSteps
      active={activeStep}
      canAdvance={canAdvance}
      dados={
        <div className="space-y-3">
          <TabularInputPanel
            {...tabular}
            showPreview={false}
            onUseExample={handleUseExample}
            onClear={() => handleClearData()}
            onRawTextChange={analysisTable.requestPaste}
            onFileSelect={analysisTable.requestFile}
            pendingAction={analysisTable.pendingAction}
            onConfirmPendingAction={analysisTable.confirmPendingAction}
            onCancelPendingAction={analysisTable.cancelPendingAction}
          />
        </div>
      }
      configurar={
        loadedInput ? (
          <TStudentConfigPanel
            onClear={() => handleClearData()}
            loadedInput={loadedInput}
            mode={mode}
            onModeChange={handleModeChange}
            alpha={alpha}
            onAlphaChange={setAlpha}
            showSoftReset={showSoftReset}
            onConfirm={handleConfigureConfirm}
            document={analysisTable.table ?? undefined}
            testId="t-student"
            onDocumentChange={analysisTable.setDocument}
            onUndo={analysisTable.undo}
            importWarnings={analysisTable.importWarnings}
          />
        ) : (
          <p className="text-sm text-muted-foreground">Cole os dados acima para continuar.</p>
        )
      }
      resultados={
        <AnalysisResultBoundary
          resetKey="t-student"
          render={() => renderResults() ?? (
            <p className="text-sm text-muted-foreground">
              Confirme a tabela para ver métricas, gráfico e interpretação.
            </p>
          )}
        />
      }
    />
  );
}
