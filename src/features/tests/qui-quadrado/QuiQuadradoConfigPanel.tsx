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
import type { QuiQuadradoInputFormat } from './quiQuadradoEngine';
import { ModeChoiceCard } from '@/features/tests/shared/ModeChoiceCard';
import {
  didacticCards,
  QUI_QUADRADO_FORMAT_OPTIONS,
  TABULAR_OPTIONS,
} from './quiQuadradoConfig';
import { buildDatasetFromConfirmed, validateColumnTypes, validateDataset } from './quiQuadradoEngine';

export interface QuiQuadradoLoadedInput {
  headers: string[];
  rows: string[][];
  recognizedColumns: Record<string, number>;
  sourceLabel: string;
}

export interface QuiQuadradoConfigPanelProps {
  /** "Limpar tabela" embaixo de "Analisar dados": apaga os dados e volta para a etapa Dados. */
  onClear?: () => void;
  inputFormat: QuiQuadradoInputFormat;
  resolvedFormat: 'individual' | 'counts';
  onInputFormatChange: (format: QuiQuadradoInputFormat) => void;
  loadedInput: QuiQuadradoLoadedInput;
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

export function QuiQuadradoConfigPanel({
  onClear,
  inputFormat,
  resolvedFormat,
  onInputFormatChange,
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
}: QuiQuadradoConfigPanelProps) {
  const live = resolveLiveTableInput(loadedInput, document, testId, TABULAR_OPTIONS);
  const explicitlyCategorical = document
    ? document.columns
      .map((column, index) => ({ column, index }))
      .filter(({ column }) => column.explicitType && column.type === 'categorica')
      .map(({ index }) => index)
    : [];
  const liveErrors = live.requiredMappingsComplete && resolvedFormat === 'individual'
    ? (() => {
      const typeErrors = validateColumnTypes(live.headers, live.rows, live.recognizedColumns, explicitlyCategorical);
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
          tabularOptions={resolvedFormat === 'counts' ? { requiredKeys: [] } : TABULAR_OPTIONS}
          confirmMode="categorical-pair"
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
              <ModeChoiceCard
                groupLabel="Formato dos dados"
                options={[...QUI_QUADRADO_FORMAT_OPTIONS]}
                value={inputFormat}
                onChange={(value) => onInputFormatChange(value as QuiQuadradoInputFormat)}
                headerAction={inputFormat === 'auto' ? (
                  <span role="status" className="rounded-full border border-white/10 px-2 py-0.5 text-xs text-muted-foreground">
                    Detectado: {resolvedFormat === 'counts' ? 'tabela de contagens' : 'dados individuais'}
                  </span>
                ) : null}
              />
              {/* Significância e papéis lado a lado: as duas escolhas que governam a
                  análise, agora fora da tabela. Numa tabela de contagens não há
                  papel a vincular: linhas e colunas já são as categorias. */}
              <div className="grid gap-4 lg:grid-cols-2">
                <AlphaSelector value={alpha} onChange={onAlphaChange} />
                {resolvedFormat === 'individual' ? (
                  <RoleBindingPanel
                    document={document}
                    testId={testId}
                    tabularOptions={TABULAR_OPTIONS}
                    onDocumentChange={onDocumentChange}
                  />
                ) : null}
              </div>

              <DidacticCards cards={didacticCards} />

              <LiveValidationAlert issues={errorsToValidationItems(liveErrors, 'qui-quadrado')} />
            </div>
          )}
        />
      </div>
    </div>
  );
}

export function QuiQuadradoValidationAlert({ message }: { message: string }) {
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
