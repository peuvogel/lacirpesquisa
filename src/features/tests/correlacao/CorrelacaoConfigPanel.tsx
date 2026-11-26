import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { ColumnPreviewTable } from '@/routes/estatistica/ColumnPreviewTable';
import type { TableDocument } from '@/shared/data-input/tableDocument';
import type { ImportWarning } from '@/shared/data-input/types';
import { AlphaSelector, type AlphaValue } from '@/features/tests/shared/AlphaSelector';
import { LiveValidationAlert } from '@/features/tests/shared/LiveValidationAlert';
import { errorsToValidationItems, resolveLiveTableInput } from '@/features/tests/shared/liveValidation';
import { RoleBindingPanel } from '@/features/tests/shared/RoleBindingPanel';
import { DidacticCards } from '@/features/tests/shared/DidacticCards';
import { ModeChoiceCard } from '@/features/tests/shared/ModeChoiceCard';
import { SoftResetAlert } from '@/features/tests/shared/SoftResetAlert';
import {
  didacticCards,
  METHOD_OPTIONS,
  TABULAR_OPTIONS,
  type CorrelacaoMethod,
} from './correlacaoConfig';
import { buildDatasetFromConfirmed, validatePairs } from './correlacaoEngine';

export interface CorrelacaoLoadedInput {
  headers: string[];
  rows: string[][];
  recognizedColumns: Record<string, number>;
  sourceLabel: string;
}

export interface CorrelacaoConfigPanelProps {
  /** "Limpar tabela" embaixo de "Analisar dados": apaga os dados e volta para a etapa Dados. */
  onClear?: () => void;
  loadedInput: CorrelacaoLoadedInput;
  method: CorrelacaoMethod;
  onMethodChange: (method: CorrelacaoMethod) => void;
  alpha: AlphaValue;
  onAlphaChange: (value: AlphaValue) => void;
  showSoftReset: boolean;
  onConfirm: (confirmed: {
    headers: string[];
    rows: string[][];
    recognizedColumns: Record<string, number>;
  }) => void;
  document?: TableDocument;
  testId?: string;
  onDocumentChange?: (document: TableDocument) => void;
  onUndo?: () => void;
  importWarnings?: ImportWarning[];
}

export function CorrelacaoConfigPanel({
  onClear,
  loadedInput,
  method,
  onMethodChange,
  alpha,
  onAlphaChange,
  showSoftReset,
  onConfirm,
  document,
  testId,
  onDocumentChange,
  onUndo,
  importWarnings,
}: CorrelacaoConfigPanelProps) {
  const live = resolveLiveTableInput(loadedInput, document, testId, TABULAR_OPTIONS);
  const liveErrors = live.requiredMappingsComplete && !live.explicitlyWrongType
    ? validatePairs(
      buildDatasetFromConfirmed({
        headers: live.headers,
        rows: live.rows,
        recognizedColumns: live.recognizedColumns,
        method,
      }),
    )
    : [];
  const liveIssues = errorsToValidationItems(liveErrors, 'correlacao');

  return (
    <div className="space-y-4">
      {showSoftReset ? <SoftResetAlert /> : null}

      <div className="space-y-3">
        <h2 className="text-lg font-bold text-foreground">Revise as colunas antes de analisar</h2>
        <p className="text-sm text-muted-foreground">Fonte: {loadedInput.sourceLabel}.</p>
        <ColumnPreviewTable
          onClear={onClear}
          headers={loadedInput.headers}
          bodyRows={loadedInput.rows}
          recognizedColumns={loadedInput.recognizedColumns}
          tabularOptions={TABULAR_OPTIONS}
          onUndo={onUndo}
          onConfirm={onConfirm}
          confirmDisabled={liveErrors.length > 0}
          editable
          document={document}
          testId={testId}
          onDocumentChange={onDocumentChange}
          importWarnings={importWarnings}
          beforeActions={(
            <div className="space-y-4">
              <ModeChoiceCard
                groupLabel="Método de correlação"
                options={[...METHOD_OPTIONS]}
                value={method}
                onChange={(value) => onMethodChange(value as CorrelacaoMethod)}
              />

              {/* Significância e papéis lado a lado: as duas escolhas que governam a
                  análise, agora fora da tabela. */}
              <div className="grid gap-4 lg:grid-cols-2">
                <AlphaSelector value={alpha} onChange={onAlphaChange} />
                <RoleBindingPanel
                  document={document}
                  testId={testId}
                  tabularOptions={TABULAR_OPTIONS}
                  onDocumentChange={onDocumentChange}
                />
              </div>

              <DidacticCards cards={didacticCards} />

              <LiveValidationAlert issues={liveIssues} />
            </div>
          )}
        />
      </div>
    </div>
  );
}

export function CorrelacaoValidationAlert({ message }: { message: string }) {
  return (
    <Alert variant="destructive" className="border-l-4">
      <AlertTitle className="text-base font-bold">Não foi possível analisar com estas configurações.</AlertTitle>
      <AlertDescription className="text-base">
        {message}
        <p className="mt-2">Ajuste os dados ou as opções acima e tente novamente.</p>
      </AlertDescription>
    </Alert>
  );
}
