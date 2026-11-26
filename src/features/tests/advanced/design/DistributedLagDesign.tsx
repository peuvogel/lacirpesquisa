import { useEffect, useRef, useState } from 'react';
import type { DatasetColumn } from '@/features/advanced-analysis/dataset';
import type { DistributedLagPlan } from '@/features/advanced-analysis/distributedLag';
import { AnalysisInfo } from '@/shared/info/AnalysisInfo';
import { ColumnChoicePoll } from '../components/ColumnChoicePoll';
import { AnalysisField, inputStyle } from '../components/formControls';

const defaultPlan: DistributedLagPlan = {
  columns: [], exposureKnots: 'quantiles', lagKnots: [0, 2, 7], reference: 'median', contrast: 'p90',
};

function parseNumbers(raw: string): number[] | null {
  const parts = raw.split(';').map((item) => item.trim());
  const parsed = parts.map((item) => (item ? Number(item.replace(',', '.')) : NaN));
  if (parts.some((item, i) => !item || !Number.isFinite(parsed[i]))) return null;
  return parsed;
}

function DistributedLagFields({
  columns,
  plan,
  errors,
  onChange,
  onRawErrorChange,
}: {
  columns?: DatasetColumn[];
  plan: DistributedLagPlan;
  errors: Readonly<Record<string, string>>;
  onChange: (value: DistributedLagPlan) => void;
  onRawErrorChange?: (field: string, message: string | null) => void;
}) {
  const [columnsText, setColumnsText] = useState(() => plan.columns.join('; '));
  // Renomear um título na tabela troca plan.columns por fora: o texto acompanha. O que a própria pessoa digita fica
  // como está (mesmo com espaços ou ";" no fim), porque é o mesmo valor que acabou de ser enviado.
  const columnsKey = plan.columns.join('; ');
  const enviado = useRef(columnsKey);
  useEffect(() => {
    if (columnsKey === enviado.current) return;
    enviado.current = columnsKey;
    setColumnsText(columnsKey);
  }, [columnsKey]);
  const [exposureKnotsText, setExposureKnotsText] = useState(() => (plan.exposureKnots === 'quantiles' ? '' : plan.exposureKnots.join('; ')));
  const [lagKnotsText, setLagKnotsText] = useState(() => plan.lagKnots.join('; '));

  useEffect(() => () => {
    onRawErrorChange?.('dlnm.columns', null);
    onRawErrorChange?.('dlnm.exposureKnots', null);
    onRawErrorChange?.('dlnm.lagKnots', null);
  }, []);

  return (
    <div className="grid gap-3 sm:grid-cols-2">
      <AnalysisField label="Colunas da exposição, da defasagem 0 à última" className="sm:col-span-2" error={errors['dlnm.columns']}>
        <input
          className={inputStyle}
          value={columnsText}
          placeholder="pm25_lag0; pm25_lag1; pm25_lag2"
          onChange={(event) => {
            const nextText = event.currentTarget.value;
            setColumnsText(nextText);
            const rawParts = nextText.split(';').map((name) => name.trim());
            const cols = rawParts.filter(Boolean);
            const hasMiddleEmpty = rawParts.slice(0, -1).some((part) => !part);
            onRawErrorChange?.('dlnm.columns', hasMiddleEmpty ? 'Remova separadores vazios entre os nomes das colunas.' : null);
            enviado.current = cols.join('; ');
            onChange({ ...plan, columns: cols });
          }}
        />
      </AnalysisField>
      {columns && columns.length > 0 && (
        <div className="sm:col-span-2">
          <ColumnChoicePoll
            multiple
            compact
            columns={columns.filter((col) => col.kind === 'numeric')}
            value={plan.columns}
            ariaLabel="Colunas numéricas de defasagem"
            onChange={(nextVal) => {
              const cols = Array.isArray(nextVal) ? nextVal : [nextVal];
              setColumnsText(cols.join('; '));
              onRawErrorChange?.('dlnm.columns', null);
              onChange({ ...plan, columns: cols });
            }}
          />
        </div>
      )}
      <AnalysisField lockable label="Nós da exposição" error={errors['dlnm.exposureKnots']}>
        <input
          className={inputStyle}
          value={exposureKnotsText}
          placeholder="P5, P50 e P95 da exposição"
          onChange={(event) => {
            const nextText = event.currentTarget.value;
            setExposureKnotsText(nextText);
            const trimmed = nextText.trim();
            if (!trimmed) {
              onRawErrorChange?.('dlnm.exposureKnots', null);
              onChange({ ...plan, exposureKnots: 'quantiles' });
              return;
            }
            const parsed = parseNumbers(trimmed);
            if (!parsed) {
              onRawErrorChange?.('dlnm.exposureKnots', 'Os nós da exposição exigem 3 a 6 números crescentes separados por ponto e vírgula.');
              return;
            }
            onRawErrorChange?.('dlnm.exposureKnots', null);
            onChange({ ...plan, exposureKnots: parsed });
          }}
        />
      </AnalysisField>
      <AnalysisField lockable label="Nós da defasagem, incluindo 0 e o último dia" error={errors['dlnm.lagKnots']}>
        <input
          className={inputStyle}
          value={lagKnotsText}
          placeholder="0; 2; 7"
          onChange={(event) => {
            const nextText = event.currentTarget.value;
            setLagKnotsText(nextText);
            const trimmed = nextText.trim();
            const parsed = trimmed ? parseNumbers(trimmed) : null;
            if (!parsed) {
              onRawErrorChange?.('dlnm.lagKnots', 'Informe 3 a 6 nós numéricos de defasagem separados por ponto e vírgula.');
              return;
            }
            onRawErrorChange?.('dlnm.lagKnots', null);
            onChange({ ...plan, lagKnots: parsed });
          }}
        />
      </AnalysisField>
      <AnalysisField label="Concentração de referência" error={errors['dlnm.contrast']}>
        <input className={inputStyle} type="number" step="any" value={plan.reference === 'median' ? '' : plan.reference} placeholder="Mediana"
          onChange={(event) => onChange({ ...plan, reference: event.currentTarget.value ? Number(event.currentTarget.value) : 'median' })} />
      </AnalysisField>
      <AnalysisField label="Concentração a comparar por defasagem" error={errors['dlnm.contrast']}>
        <input className={inputStyle} type="number" step="any" value={plan.contrast === 'p90' ? '' : plan.contrast} placeholder="Percentil 90"
          onChange={(event) => onChange({ ...plan, contrast: event.currentTarget.value ? Number(event.currentTarget.value) : 'p90' })} />
      </AnalysisField>
    </div>
  );
}

export function DistributedLagDesign({ columns, plan, errors = {}, onChange, onRawErrorChange, required = false }: {
  columns?: DatasetColumn[];
  required?: boolean;
  plan?: DistributedLagPlan;
  errors?: Readonly<Record<string, string>>;
  onChange: (value?: DistributedLagPlan) => void;
  onRawErrorChange?: (field: string, message: string | null) => void;
}) {
  return <div className="space-y-3 border-t border-border pt-4">
    <div className="flex items-center gap-1">
      <h3 className="font-medium">Defasagens</h3>
      <AnalysisInfo title="Defasagens" detail="Cada coluna representa a exposição em um dia anterior ao desfecho. A defasagem zero é o mesmo dia. Os nós permitem que a curva mude de inclinação." />
    </div>
    {!required && <div className="flex items-center gap-1"><label className="flex items-center gap-2 text-sm font-medium">
      <input type="checkbox" checked={!!plan} onChange={(event) => onChange(event.currentTarget.checked ? defaultPlan : undefined)} />
      Incluir efeito distribuído no tempo (DLNM)
    </label><AnalysisInfo title="Incluir efeito distribuído no tempo (DLNM)" /></div>}
    {plan && <div className="lacir-field-enter space-y-3">
      <p className="text-sm text-muted-foreground">Use uma coluna de exposição por defasagem diária. O modelo estima uma curva conjunta de concentração e defasagem.</p>
      <DistributedLagFields columns={columns} plan={plan} errors={errors} onChange={onChange} onRawErrorChange={onRawErrorChange} />
    </div>}
  </div>;
}
