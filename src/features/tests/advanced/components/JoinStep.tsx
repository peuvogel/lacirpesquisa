import { useEffect, useId, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import type { DatasetProfile } from '@/features/advanced-analysis/dataset';
import type { JoinPlan } from '@/features/advanced-analysis/join';
import { ColumnChoicePoll } from './ColumnChoicePoll';
import { AnalysisField, FileDropInput, inputStyle, panelStyle } from './formControls';

import { SelectMenu } from '@/components/ui/select-menu';
interface Props {
  left: DatasetProfile;
  right?: DatasetProfile;
  disabled: boolean;
  onLoad: (file: File) => void;
  onJoin: (plan: JoinPlan) => void;
  onClearAuxiliary?: () => void;
}

const emptyKey = { left: '', right: '', format: 'exact' } as const;

export function JoinStep({ left, right, disabled, onLoad, onJoin, onClearAuxiliary }: Props) {
  const toggleId = useId();
  const [enabled, setEnabled] = useState(Boolean(right));
  const [keys, setKeys] = useState<JoinPlan['keys']>([emptyKey]);
  const [columns, setColumns] = useState<string[]>([]);
  const ready = right && keys.length && columns.length && keys.every((key) => key.left && key.right);

  useEffect(() => {
    if (right) setEnabled(true);
  }, [right]);

  function selectKey(index: number, side: 'left' | 'right', value: string) {
    setKeys(keys.map((previous, i) => {
      if (i !== index) return previous;
      const selected = { ...previous, [side]: value };
      const principal = left.columns.find(({ name }) => name === selected.left);
      const auxiliary = right?.columns.find(({ name }) => name === selected.right);
      if (principal?.geography?.kind === 'uf' && auxiliary?.geography?.kind === 'uf') selected.format = 'uf';
      return selected;
    }));
  }

  return (
    <section className={panelStyle} aria-label="Cruzar com outra base">
      <div className="space-y-1.5">
        <label
          htmlFor={toggleId}
          className="inline-flex cursor-pointer select-none items-center gap-2.5 text-sm font-semibold text-foreground"
        >
          <Checkbox
            id={toggleId}
            checked={enabled}
            disabled={disabled}
            onCheckedChange={(state) => {
              const next = state === true;
              setEnabled(next);
              if (!next) {
                setKeys([emptyKey]);
                setColumns([]);
                if (right) onClearAuxiliary?.();
              }
            }}
          />
          <span>Cruzar com outra base</span>
        </label>
        {!enabled && (
          <p className="pl-6 text-xs text-muted-foreground">
            Marque para carregar outra base (CSV, TSV, TXT, XLSX ou Parquet) e vincular colunas pela chave em comum.
          </p>
        )}
      </div>

      {enabled && (
        <div className="lacir-field-enter space-y-4 pt-1">
          <p className="text-sm text-muted-foreground">
            As linhas da base principal são preservadas. Quando falta correspondência, o campo auxiliar permanece vazio.
          </p>

          <FileDropInput
            label="Carregar base auxiliar"
            accept=".csv,.tsv,.txt,.xlsx,.parquet"
            disabled={disabled}
            fileName={right?.name}
            summary={
              right
                ? `${right.rowsTotal.toLocaleString('pt-BR')} observações · ${right.columns.length} colunas`
                : 'Arraste um CSV, TSV, TXT, XLSX ou Parquet auxiliar ou clique para selecionar'
            }
            onFileSelect={(file) => {
              setKeys([emptyKey]);
              setColumns([]);
              onLoad(file);
            }}
          />

        {right && (
          <fieldset disabled={disabled} className="lacir-field-enter min-w-0 space-y-4 border-t border-border/60 pt-4">
            <div className="space-y-3">
              <p className="text-sm font-medium text-foreground">Chaves de correspondência</p>
              {keys.map((key, index) => (
                <div
                  key={index}
                  className="lacir-field-enter grid gap-2 sm:grid-cols-2 lg:grid-cols-[1fr_1fr_1fr_auto] lg:items-end"
                >
                  <AnalysisField label={`Chave ${index + 1} na base principal`}>
                    <SelectMenu
                      className={inputStyle}
                      value={key.left}
                      onChange={(event) => selectKey(index, 'left', event.currentTarget.value)}
                    >
                      <option value="">Selecione</option>
                      {left.columns.map(({ name }) => <option key={name} value={name}>{name}</option>)}
                    </SelectMenu>
                  </AnalysisField>
                  <AnalysisField label={`Chave ${index + 1} na base auxiliar`}>
                    <SelectMenu
                      className={inputStyle}
                      value={key.right}
                      onChange={(event) => selectKey(index, 'right', event.currentTarget.value)}
                    >
                      <option value="">Selecione</option>
                      {right.columns.map(({ name }) => <option key={name} value={name}>{name}</option>)}
                    </SelectMenu>
                  </AnalysisField>
                  <AnalysisField label={`Comparação da chave ${index + 1}`}>
                    <SelectMenu
                      className={inputStyle}
                      value={key.format}
                      onChange={(event) => {
                        const format = event.currentTarget.value as JoinPlan['keys'][number]['format'];
                        setKeys(keys.map((row, i) => i === index ? { ...row, format } : row));
                      }}
                    >
                      <option value="exact">Igualdade exata</option>
                      <option value="uf">UF (sigla, nome ou código IBGE)</option>
                      <option value="ibge6">Município IBGE (6 ou 7 dígitos)</option>
                      <option value="day">Data civil (mesmo dia)</option>
                      <option value="month">Competência (mesmo ano e mês)</option>
                    </SelectMenu>
                  </AnalysisField>
                  {keys.length > 1 && (
                    <Button type="button" variant="ghost" onClick={() => setKeys(keys.filter((_, i) => i !== index))}>
                      Remover chave
                    </Button>
                  )}
                </div>
              ))}
              <Button type="button" variant="outline" size="sm" onClick={() => setKeys([...keys, emptyKey])}>
                Adicionar chave
              </Button>
            </div>

            <div className="space-y-2 border-t border-border/60 pt-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-sm font-medium text-foreground">Colunas auxiliares a incluir</p>
                <div className="flex items-center gap-2 text-xs">
                  <button
                    type="button"
                    className="font-semibold text-muted-foreground transition-colors hover:text-foreground"
                    onClick={() => setColumns(right.columns.map(({ name }) => name))}
                  >
                    Selecionar todas
                  </button>
                  <span className="text-border">·</span>
                  <button
                    type="button"
                    className="font-semibold text-muted-foreground transition-colors hover:text-foreground"
                    onClick={() => setColumns([])}
                  >
                    Limpar
                  </button>
                </div>
              </div>
              <ColumnChoicePoll
                multiple
                compact
                columns={right.columns}
                value={columns}
                ariaLabel="Selecionar colunas auxiliares para junção"
                onChange={(nextVal) => setColumns(Array.isArray(nextVal) ? nextVal : [nextVal])}
              />
            </div>

            <div className="flex flex-wrap items-center gap-3 pt-1">
              <Button type="button" disabled={!ready} onClick={() => onJoin({ keys, columns })}>
                Cruzar bases
              </Button>
              {!ready && (
                <p className="text-xs text-muted-foreground">
                  {keys.some((key) => !key.left || !key.right)
                    ? 'Selecione a chave nas duas bases para habilitar o cruzamento.'
                    : 'Marque ao menos uma coluna auxiliar para incluir no cruzamento.'}
                </p>
              )}
            </div>
          </fieldset>
          )}
        </div>
      )}
    </section>
  );
}
