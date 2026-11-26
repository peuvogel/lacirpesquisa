import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { ColumnPreviewTable } from '@/routes/estatistica/ColumnPreviewTable';
import type { TableDocument } from '@/shared/data-input/tableDocument';
import type { ImportWarning } from '@/shared/data-input/types';
import { AlphaSelector, type AlphaValue } from '@/features/tests/shared/AlphaSelector';
import { LiveValidationAlert } from '@/features/tests/shared/LiveValidationAlert';
import { errorsToValidationItems, resolveLiveTableInput } from '@/features/tests/shared/liveValidation';
import { RoleBindingPanel } from '@/features/tests/shared/RoleBindingPanel';
import { DidacticCards } from '@/features/tests/shared/DidacticCards';
import { SoftResetAlert } from '@/features/tests/shared/SoftResetAlert';
import {
  didacticCards,
  TABULAR_OPTIONS,
} from './binomialNegativaConfig';
import { buildDatasetFromConfirmed, validateColumnTypes, validateDataset } from './binomialNegativaEngine';

export interface BinomialNegativaLoadedInput {
  headers: string[];
  rows: string[][];
  recognizedColumns: Record<string, number>;
  sourceLabel: string;
}

export interface BinomialNegativaConfigPanelProps {
  /** "Limpar tabela" embaixo de "Analisar dados": apaga os dados e volta para a etapa Dados. */
  onClear?: () => void;
  loadedInput: BinomialNegativaLoadedInput;
  alpha: AlphaValue;
  onAlphaChange: (value: AlphaValue) => void;
  showSoftReset: boolean;
  onRoleAdjust: () => void;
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

export function BinomialNegativaConfigPanel({
  onClear,
  loadedInput,
  alpha,
  onAlphaChange,
  showSoftReset,
  onRoleAdjust,
  onConfirm,
  document,
  testId,
  onDocumentChange,
  onUndo,
  importWarnings,
}: BinomialNegativaConfigPanelProps) {
  const live = resolveLiveTableInput(loadedInput, document, testId, TABULAR_OPTIONS);
  const liveErrors = live.requiredMappingsComplete && !live.explicitlyWrongType
    ? (() => {
      const typeErrors = validateColumnTypes(live.headers, live.rows, live.recognizedColumns);
      if (typeErrors.length) return typeErrors;
      return validateDataset(buildDatasetFromConfirmed({
        headers: live.headers,
        rows: live.rows,
        recognizedColumns: live.recognizedColumns,
      }));
    })()
    : [];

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
          onRoleAdjust={onRoleAdjust}
          onUndo={onUndo}
          onConfirm={onConfirm}
          confirmDisabled={liveErrors.length > 0}
          document={document}
          testId={testId}
          onDocumentChange={onDocumentChange}
          importWarnings={importWarnings}
          beforeActions={(
            <div className="space-y-4">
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

              <LiveValidationAlert issues={errorsToValidationItems(liveErrors, 'binomial-negativa')} />
            </div>
          )}
        />
      </div>
    </div>
  );
}

export function BinomialNegativaValidationAlert({ message }: { message: string }) {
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
