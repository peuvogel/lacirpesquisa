import { useId, useMemo } from 'react';
import { History, Info } from 'lucide-react';

import { deriveRecognizedColumnsFromDocument } from '@/shared/data-input/analysisTable';
import { parseNumber } from '@/shared/data-input/legacyAdapters';
import { isSupportedTemporalToken } from '@/shared/data-input/temporalPeriods';
import {
  clearTableRoleBindings,
  enabledRowEntries,
  enabledRows,
  setTableRoleBinding,
  type TableDocument,
} from '@/shared/data-input/tableDocument';
import { incompatibleTwoLevelColumns, twoLevelRule } from '@/shared/data-input/binaryColumns';
import type { TabularInputOptions } from '@/shared/data-input/types';
import { ChoicePoll } from '@/components/ui/ChoicePoll';
import { SelectMenu } from '@/components/ui/select-menu';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { roleExample, roleHelp, roleLabel } from './roleHelp';

function columnLabel(header: string, index: number): string {
  return `${header || `Coluna ${index + 1}`} · coluna ${index + 1}`;
}

function roleValueIsCompatible(
  value: string,
  role: string,
  numericKeys: readonly string[],
  temporalKeys: readonly string[],
): boolean {
  const trimmed = value.trim();
  // Engines intentionally omit blank cells (for example, independent Welch
  // samples may have unequal lengths), so absence is not a type mismatch.
  if (!trimmed) return true;
  if (temporalKeys.includes(role)) return isSupportedTemporalToken(trimmed);
  if (numericKeys.includes(role)) return parseNumber(trimmed) !== null;
  return true;
}

export interface RoleBindingPanelProps {
  document?: TableDocument;
  testId?: string;
  tabularOptions?: TabularInputOptions;
  onDocumentChange?: (document: TableDocument) => void;
}

/**
 * Escolha de qual coluna cumpre cada papel da análise, ao lado do nível de
 * significância. Os vínculos são por teste (`document.bindings[testId]`), ao
 * contrário de colunas, tipos e interruptores, que são da tabela inteira.
 */
export function RoleBindingPanel({
  document,
  testId,
  tabularOptions,
  onDocumentChange,
}: RoleBindingPanelProps) {
  const errorIdPrefix = useId();
  const bindingKeys = useMemo(() => {
    if (!document || !testId || !tabularOptions) return [];
    return [...new Set([
      ...(tabularOptions.requiredKeys ?? []),
      ...Object.keys(tabularOptions.aliases ?? {}),
      ...(tabularOptions.numericKeys ?? []),
      ...(tabularOptions.temporalKeys ?? []),
    ])];
  }, [document, tabularOptions, testId]);

  const recognizedColumns = useMemo(
    () => (document && testId && tabularOptions
      ? deriveRecognizedColumnsFromDocument(document, testId, tabularOptions)
      : {}),
    [document, tabularOptions, testId],
  );

  // Papéis que só aceitam dois valores (desfecho binário, dois grupos): as
  // colunas importadas que não servem ficam bloqueadas, com o motivo.
  const incompatibleByRole = useMemo(() => {
    const result = new Map<string, Map<number, string>>();
    if (!document || !tabularOptions) return result;
    let rows: string[][] | undefined;
    bindingKeys.forEach((role) => {
      const rule = twoLevelRule(tabularOptions, role);
      if (!rule) return;
      rows ??= enabledRows(document);
      result.set(role, incompatibleTwoLevelColumns(rows, document.columns.length, rule));
    });
    return result;
  }, [bindingKeys, document, tabularOptions]);

  if (!bindingKeys.length || !document || !testId) return null;

  const requiredBindingKeys = new Set(tabularOptions?.requiredKeys ?? []);
  const numericKeys = tabularOptions?.numericKeys ?? [];
  const temporalKeys = tabularOptions?.temporalKeys ?? [];
  const explicitBindings = document.bindings[testId] ?? {};
  const headers = document.columns.map((column) => column.name);

  const hasExplicitBindings = Object.keys(explicitBindings).length > 0;

  function handleBindingChange(role: string, columnId: string) {
    if (!document || !testId) return;
    const next = setTableRoleBinding(document, testId, role, columnId || null);
    if (next !== document) onDocumentChange?.(next);
  }

  function handleRestoreDefaults() {
    if (!document || !testId) return;
    const next = clearTableRoleBindings(document, testId);
    if (next !== document) onDocumentChange?.(next);
  }

  return (
    <section
      aria-label="Vinculações para esta análise"
      className="border-t border-border/60 pt-4 lg:border-t-0 lg:border-l lg:border-border/60 lg:pl-6 lg:pt-0"
    >
      <div className="flex items-start justify-between gap-2">
        <div>
          <p className="text-sm font-bold text-foreground">Papéis desta análise</p>
          <p className="mt-1 text-xs text-muted-foreground">
            Escolha qual coluna representa cada papel. Isso é independente do tipo dos dados.
          </p>
        </div>
        <div className="flex shrink-0 items-center gap-3">
        {/* Sempre montado, só desabilitado enquanto nada foi escolhido à mão —
            aparecer e sumir empurraria o cabeçalho. Mesmo idioma do
            "Redefinir tipos" da prévia. */}
        <button
          type="button"
          onClick={handleRestoreDefaults}
          disabled={!hasExplicitBindings}
          aria-label="Restaurar papéis para a detecção automática"
          title="Devolve todos os papéis à detecção automática"
          className="inline-flex shrink-0 items-center gap-1.5 bg-transparent text-xs font-bold text-muted-foreground transition-colors hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:pointer-events-none disabled:opacity-40"
        >
          <History className="size-3.5" aria-hidden />
          Restaurar padrão
        </button>
        <Popover>
          <PopoverTrigger asChild>
            <button
              type="button"
              aria-label="O que significa cada papel"
              className="inline-flex size-7 shrink-0 items-center justify-center rounded-full bg-transparent text-white transition-opacity hover:opacity-70 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <Info className="size-3.5" aria-hidden />
            </button>
          </PopoverTrigger>
          <PopoverContent align="end" className="w-80">
            <p className="text-sm font-bold text-foreground">O que significa cada papel</p>
            <dl className="mt-2 space-y-2">
              {bindingKeys.map((role) => {
                const example = roleExample(testId, role);
                return (
                  <div key={role}>
                    <dt className="text-xs font-bold text-foreground">{roleLabel(role)}</dt>
                    {/* Definição e exemplo em elementos separados: o exemplo é
                        o que tira a dúvida, mas cada um tem de continuar
                        consultável pelo seu próprio texto. */}
                    <dd className="text-xs text-muted-foreground">
                      <span className="block">{roleHelp(testId, role)}</span>
                      {example ? (
                        <span className="mt-0.5 block font-mono text-[0.6875rem] text-muted-foreground/80">
                          {example}
                        </span>
                      ) : null}
                    </dd>
                  </div>
                );
              })}
            </dl>
          </PopoverContent>
        </Popover>
        </div>
      </div>
      <div className="mt-3 grid gap-2 sm:grid-cols-2">
        {bindingKeys.map((role) => {
          const selectedIndex = recognizedColumns[role];
          const missingRequiredRole = requiredBindingKeys.has(role) && selectedIndex === undefined;
          const errorId = `${errorIdPrefix}-${role}-error`;
          const selectedColumn = selectedIndex === undefined ? undefined : document.columns[selectedIndex];
          const explicitlyWrongType = selectedColumn?.explicitType === true && (
            (numericKeys.includes(role) && selectedColumn.type !== 'numerica')
            || (temporalKeys.includes(role) && selectedColumn.type !== 'tempo')
          );
          const hasIncompatibleValue = selectedIndex !== undefined && enabledRowEntries(document).some(({ row }) => (
            !roleValueIsCompatible(
              String(row[selectedIndex] ?? ''),
              role,
              numericKeys,
              temporalKeys,
            )
          ));
          const incompatibleColumns = incompatibleByRole.get(role);
          const twoLevelProblem = selectedIndex === undefined ? undefined : incompatibleColumns?.get(selectedIndex);
          const incompatibleRole = !missingRequiredRole && (explicitlyWrongType || hasIncompatibleValue || !!twoLevelProblem);
          const invalidRole = missingRequiredRole || incompatibleRole;
          const selectedId = selectedIndex === undefined
            ? ''
            : document.columns[selectedIndex]?.id ?? String(selectedIndex);
          const usedIndexes = new Set(
            Object.entries(explicitBindings)
              .filter(([boundRole]) => boundRole !== role)
              .map(([, columnId]) => columnId === null
                ? -1
                : document.columns.findIndex((column) => column.id === columnId))
              .filter((index): index is number => index !== undefined && index >= 0),
          );
          const selectId = `${errorIdPrefix}-${role}-select`;
          return (
            <div key={role} className="flex flex-col gap-1.5 text-xs font-bold text-foreground">
              <label htmlFor={selectId}>
                {roleLabel(role)}
                {requiredBindingKeys.has(role) ? ' (obrigatório)' : ' (opcional)'}
              </label>
              <SelectMenu
                id={selectId}
                aria-label={`Vincular ${roleLabel(role)}`}
                aria-invalid={invalidRole || undefined}
                aria-describedby={invalidRole ? errorId : undefined}
                value={selectedId}
                onChange={(event) => handleBindingChange(role, event.target.value)}
                className={
                  invalidRole
                    ? 'h-auto rounded-md border border-destructive/80 bg-background px-2 py-1.5 text-sm font-normal ring-1 ring-destructive/30'
                    : 'h-auto rounded-md border border-border bg-background px-2 py-1.5 text-sm font-normal'
                }
              >
                <option value="">Não selecionada</option>
                {headers.map((header, index) => {
                  const id = document.columns[index]?.id ?? String(index);
                  const reason = incompatibleColumns?.get(index);
                  return (
                    <option key={id} value={id} disabled={usedIndexes.has(index) || !!reason}>
                      {reason ? `${columnLabel(header, index)} — ${reason}` : columnLabel(header, index)}
                    </option>
                  );
                })}
              </SelectMenu>
              {document.columns.length > 0 && document.columns.length <= 10 && (
                <ChoicePoll.Root
                  value={selectedId}
                  onValueChange={(next) => {
                    const nextId = Array.isArray(next) ? (next[0] ?? '') : next;
                    handleBindingChange(role, nextId);
                  }}
                  className="gap-1 font-normal"
                >
                  <ChoicePoll.Options
                    aria-label={`Escolha rápida de ${roleLabel(role)}`}
                    className="grid content-start gap-1.5 grid-cols-[repeat(auto-fill,minmax(min(100%,11rem),1fr))]"
                  >
                    {headers.map((header, index) => {
                      const colId = document.columns[index]?.id ?? String(index);
                      const isUsedElsewhere = usedIndexes.has(index);
                      const reason = incompatibleColumns?.get(index);
                      const displayLabel = header || `Coluna ${index + 1}`;
                      return (
                        <ChoicePoll.Option
                          key={colId}
                          value={colId}
                          disabled={isUsedElsewhere || !!reason}
                          title={reason ? `${displayLabel}: ${reason}` : displayLabel}
                          className="min-w-0 items-start rounded-lg px-2.5 py-2"
                        >
                          <ChoicePoll.Indicator className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                          <ChoicePoll.Label className="block break-words line-clamp-2 text-xs leading-snug">
                            {displayLabel}
                          </ChoicePoll.Label>
                        </ChoicePoll.Option>
                      );
                    })}
                  </ChoicePoll.Options>
                </ChoicePoll.Root>
              )}
              {invalidRole ? (
                <span id={errorId} role="alert" className="lacir-field-enter font-normal text-destructive">
                  {missingRequiredRole
                    ? `Selecione uma coluna para ${roleLabel(role).toLocaleLowerCase('pt-BR')}.`
                    : twoLevelProblem
                    ? `A coluna vinculada a ${roleLabel(role).toLocaleLowerCase('pt-BR')} não serve: ${twoLevelProblem}. Escolha uma coluna com exatamente dois valores${twoLevelRule(tabularOptions, role) === 'binary' ? ' (0/1 ou dois rótulos)' : ''}.`
                    : explicitlyWrongType && !hasIncompatibleValue
                    ? `A coluna vinculada a ${roleLabel(role).toLocaleLowerCase('pt-BR')} está marcada com tipo incompatível (exige valores incompatíveis com o tipo atual).`
                    : `A coluna vinculada a ${roleLabel(role).toLocaleLowerCase('pt-BR')} tem valores incompatíveis.`}
                </span>
              ) : null}
            </div>
          );
        })}
      </div>
    </section>
  );
}
