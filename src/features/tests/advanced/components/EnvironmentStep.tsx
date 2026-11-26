import { useMemo, useState } from 'react';
import { Button } from '@/components/ui/button';
import type { WheelOption } from '@/components/ui/wheelPicker/WheelPicker';
import type { EnvironmentalPlan } from '@/features/advanced-analysis/environment';
import { AnalysisField, FileDropInput, inputStyle, panelStyle } from './formControls';
import { WheelField } from './WheelField';

export function EnvironmentStep({ disabled, onPrepare }: {
  disabled: boolean;
  onPrepare: (pm25: File, coverage: File, plan: EnvironmentalPlan) => void;
}) {
  const [pm25, setPm25] = useState<File>();
  const [coverage, setCoverage] = useState<File>();
  const [outcome, setOutcome] = useState('');
  const [lag, setLag] = useState('0');
  const maxLag = Number(lag);
  const ready = !!pm25 && !!coverage && !!outcome.trim() && !!lag && Number.isInteger(maxLag) && maxLag >= 0 && maxLag <= 30;
  const lagOptions = useMemo<WheelOption[]>(
    () => Array.from({ length: 31 }, (_, day) => ({
      value: String(day),
      label: day === 1 ? '1 dia' : `${day} dias`,
      className: day === 0 ? 'text-teal-400 font-extrabold' : 'text-white font-bold',
    })),
    [],
  );

  return (
    <details className={panelStyle}>
      <summary className="cursor-pointer font-semibold">Preparar análise diária de PM2,5</summary>
      <div className="lacir-field-enter space-y-4 pt-1">
        <p className="text-sm text-muted-foreground">
          A base principal deve conter os eventos diários do SIH. Para cada dia com internação, o desenho case-crossover usa como comparação
          os mesmos dias da semana do mesmo mês e município. Todos os dias de cada estrato precisam de cobertura do SIH e exposição válida.
        </p>
        <fieldset disabled={disabled} className="grid min-w-0 gap-4 sm:grid-cols-2">
          <FileDropInput
            label="PM2,5 diário"
            accept=".csv,.tsv,.txt,.xlsx,.parquet"
            disabled={disabled}
            fileName={pm25?.name}
            onFileSelect={setPm25}
          />
          <FileDropInput
            label="Cobertura verificada do SIH"
            accept=".csv,.tsv,.txt,.xlsx,.parquet"
            disabled={disabled}
            fileName={coverage?.name}
            onFileSelect={setCoverage}
          />
          <AnalysisField label="Código do desfecho na base do SIH">
            <input className={inputStyle} value={outcome} onChange={(event) => setOutcome(event.currentTarget.value)} />
          </AnalysisField>
          <WheelField
            label="Defasagem máxima em dias"
            options={lagOptions}
            value={String(Number.isInteger(maxLag) && maxLag >= 0 && maxLag <= 30 ? maxLag : 0)}
            onChange={setLag}
            readout={maxLag === 0 ? 'Mesmo dia (lag 0)' : `Janela de 0 a ${maxLag} dias`}
            disabled={disabled}
            lockable
          />
          <details className="text-sm text-muted-foreground sm:col-span-2">
            <summary className="cursor-pointer font-medium">Colunas esperadas</summary>
            <ul className="ml-5 mt-1 list-disc">
              <li>Eventos SIH: <code>codmun6, data, desfecho, hospitalizacoes</code>.</li>
              <li>PM2,5: <code>code_muni, date, value</code>.</li>
              <li>Cobertura SIH: <code>codmun6, inicio, fim</code>, com datas inclusivas no formato AAAA-MM-DD.</li>
            </ul>
          </details>
          <div className="flex flex-wrap items-center gap-3 sm:col-span-2">
            <Button
              type="button"
              disabled={!ready}
              onClick={() => {
                if (pm25 && coverage && ready) onPrepare(pm25, coverage, { outcome: outcome.trim(), maxLag });
              }}
            >
              Montar estratos diários
            </Button>
            {!ready && (
              <span className="text-xs text-muted-foreground">
                {!pm25 || !coverage
                  ? 'Anexe os dois arquivos (PM2,5 diário e cobertura do SIH).'
                  : !outcome.trim()
                  ? 'Informe o código do desfecho na base do SIH.'
                  : 'Use uma defasagem inteira entre 0 e 30 dias.'}
              </span>
            )}
          </div>
        </fieldset>
      </div>
    </details>
  );
}
