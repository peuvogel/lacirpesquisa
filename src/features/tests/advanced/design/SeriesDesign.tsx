import { useEffect, useMemo, useRef, useState } from 'react';
import { CheckCircle2, Lock, Sparkles, TriangleAlert } from 'lucide-react';
import type { DatasetColumn, DatasetColumnStats } from '@/features/advanced-analysis/dataset';
import {
  analyzeSeriesTimeColumns,
  civilPeriod,
  type SeriesPlan,
  type TimeUnit,
} from '@/features/advanced-analysis/timeSeries';
import { cn } from '@/lib/utils';
import { AnalysisInfo } from '@/shared/info/AnalysisInfo';
import type { WheelOption } from '@/components/ui/wheelPicker/WheelPicker';
import { AnalysisField, ColumnSelect, inputStyle } from '../components/formControls';
import { WheelField } from '../components/WheelField';
import { HarmonicWavePreview } from './HarmonicWavePreview';

import { SelectMenu } from '@/components/ui/select-menu';
const harmonicOptions: WheelOption[] = [1, 2, 3, 4, 5, 6, 7, 8].map((n) => ({
  value: String(n),
  label: String(n),
  className: n === 1 ? 'text-teal-400 font-extrabold' : 'text-white font-bold',
}));

const examples = { year: '2020, 2022', month: '2020-03, 2022-01', day: '2020-03-01, 2022-01-01' };
const cycles = { year: 4, month: 12, day: 7 };
const unitLabels: Record<TimeUnit, string> = { year: 'Ano', month: 'Mês', day: 'Dia' };

function InterventionsInput({
  plan,
  onCommit,
  onRawErrorChange,
  id,
  className,
  disabled,
  'aria-invalid': ariaInvalid,
  'aria-describedby': ariaDescribedby,
}: {
  plan: SeriesPlan;
  onCommit: (interventions: string[]) => void;
  onRawErrorChange?: (field: string, message: string | null) => void;
  id?: string;
  className?: string;
  disabled?: boolean;
  'aria-invalid'?: 'true' | 'false' | boolean;
  'aria-describedby'?: string;
}) {
  const [text, setText] = useState(() => plan.interventions.join(', '));

  useEffect(() => () => {
    onRawErrorChange?.('series.interventions', null);
  }, []);

  return (
    <input
      id={id}
      disabled={disabled}
      aria-invalid={ariaInvalid}
      aria-describedby={ariaDescribedby}
      className={cn(inputStyle, className)}
      value={text}
      placeholder={examples[plan.unit]}
      onChange={(event) => {
        const nextText = event.currentTarget.value;
        setText(nextText);
        const parts = nextText.split(',').map((value) => value.trim());
        const interventions = parts.filter(Boolean);
        let rawError: string | null = null;
        try {
          const parsed = interventions.map((value) => civilPeriod(value, plan.unit));
          if (parsed.some((period, i) => i > 0 && period <= parsed[i - 1])) {
            rawError = 'Informe as intervenções em ordem cronológica e sem repetir períodos.';
          }
        } catch (err) {
          rawError = err instanceof Error ? err.message : 'Data de intervenção inválida.';
        }
        onRawErrorChange?.('series.interventions', rawError);
        onCommit(interventions);
      }}
    />
  );
}

export function SeriesDesign({
  columns,
  rows,
  columnStats,
  plan,
  errors = {},
  onChange,
  onRawErrorChange,
  required = false,
}: {
  columns: DatasetColumn[];
  rows?: readonly string[][];
  columnStats?: Readonly<Record<string, DatasetColumnStats>>;
  required?: boolean;
  plan?: SeriesPlan;
  errors?: Readonly<Record<string, string>>;
  onChange: (plan: SeriesPlan | undefined) => void;
  onRawErrorChange?: (field: string, message: string | null) => void;
}) {
  const timeAnalysis = useMemo(
    () => analyzeSeriesTimeColumns(columns, rows, columnStats),
    [columns, rows, columnStats],
  );
  const activeDetection = plan?.column
    ? timeAnalysis.byColumn[plan.column]
    : timeAnalysis.recommended?.detection;
  const activeDetectedColumn = plan?.column || timeAnalysis.recommended?.column || '';
  const [unitLocked, setUnitLocked] = useState<boolean>(() =>
    Boolean(activeDetection?.shouldLock && plan && plan.unit === activeDetection.unit),
  );
  const lastColumnRef = useRef<string | undefined>(plan?.column || timeAnalysis.recommended?.column);

  useEffect(() => {
    if (!plan) return;
    const effectiveCol = plan.column || timeAnalysis.recommended?.column;
    const prevCol = lastColumnRef.current;
    lastColumnRef.current = effectiveCol;
    if (!activeDetection) {
      if (prevCol !== effectiveCol) setUnitLocked(false);
      return;
    }
    if (prevCol !== effectiveCol || (!plan.column && plan.unit !== activeDetection.unit)) {
      setUnitLocked(activeDetection.shouldLock);
      if (plan.unit !== activeDetection.unit) {
        onRawErrorChange?.('series.interventions', null);
        onChange({
          ...plan,
          unit: activeDetection.unit,
          interventions: [],
          origin: undefined,
          season: plan.season
            ? { period: cycles[activeDetection.unit], harmonics: plan.season.harmonics }
            : undefined,
        });
      }
    } else if (activeDetection.shouldLock && plan.unit === activeDetection.unit) {
      setUnitLocked(true);
    }
  }, [plan?.column, activeDetection?.unit, activeDetection?.shouldLock, timeAnalysis.recommended?.column]);

  const applyDetectedUnit = (unit: TimeUnit, lockAfter = true) => {
    if (!plan) return;
    onRawErrorChange?.('series.interventions', null);
    setUnitLocked(lockAfter);
    onChange({
      ...plan,
      unit,
      interventions: [],
      origin: undefined,
      season: plan.season ? { period: cycles[unit], harmonics: plan.season.harmonics } : undefined,
    });
  };

  return <div className="space-y-3 border-t border-border pt-4">
    <div className="flex items-center gap-1">
      <h3 className="font-medium">Série temporal</h3>
      <AnalysisInfo title="Série temporal" detail="Use uma observação por período e por série. Escolha datas de intervenção definidas no protocolo. Os harmônicos ajustam os ciclos que se repetem." />
    </div>
    {!required && <div className="flex items-center gap-1"><label className="flex items-center gap-2 text-sm font-medium">
      <input type="checkbox" checked={!!plan} onChange={(event) => {
        if (!event.currentTarget.checked) {
          onRawErrorChange?.('series.interventions', null);
          onChange(undefined);
          return;
        }
        const rec = timeAnalysis.recommended;
        setUnitLocked(Boolean(rec?.detection.shouldLock));
        onChange({
          column: rec?.column ?? '',
          unit: rec?.detection.unit ?? 'month',
          interventions: [],
        });
      }} />
      Incluir tendência ou série temporal interrompida
    </label><AnalysisInfo title="Incluir tendência ou série temporal interrompida" /></div>}
    {plan && <div className="lacir-field-enter space-y-3">
      <div className="grid gap-3 sm:grid-cols-2">
        <div className="space-y-1.5">
          <ColumnSelect
            label="Coluna de tempo"
            columns={columns}
            value={plan.column}
            error={errors['series.column']}
            onChange={(column) => {
              const det = column ? timeAnalysis.byColumn[column] : undefined;
              lastColumnRef.current = column;
              if (det) {
                setUnitLocked(det.shouldLock);
                const unitChanged = det.unit !== plan.unit;
                if (unitChanged) onRawErrorChange?.('series.interventions', null);
                onChange({
                  ...plan,
                  column,
                  unit: det.unit,
                  interventions: unitChanged ? [] : plan.interventions,
                  origin: unitChanged ? undefined : plan.origin,
                  season: plan.season
                    ? { period: unitChanged ? cycles[det.unit] : plan.season.period, harmonics: plan.season.harmonics }
                    : undefined,
                });
              } else {
                setUnitLocked(false);
                onChange({ ...plan, column });
              }
            }}
          />
          {!plan.column && timeAnalysis.recommended && (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border bg-background/40 px-2.5 py-1.5 text-xs text-muted-foreground">
              <span className="flex items-center gap-1.5">
                <Sparkles className="size-3.5 shrink-0 text-foreground/70" aria-hidden />
                <span>
                  Coluna temporal identificada: <strong className="font-mono text-foreground">{timeAnalysis.recommended.column}</strong> ({timeAnalysis.recommended.detection.unitLabel})
                </span>
              </span>
              <button
                type="button"
                className="rounded border border-border bg-white/[0.06] px-2 py-0.5 font-semibold text-foreground transition-colors hover:bg-white/[0.12]"
                onClick={() => {
                  const rec = timeAnalysis.recommended!;
                  lastColumnRef.current = rec.column;
                  setUnitLocked(rec.detection.shouldLock);
                  onRawErrorChange?.('series.interventions', null);
                  onChange({
                    ...plan,
                    column: rec.column,
                    unit: rec.detection.unit,
                    interventions: rec.detection.unit !== plan.unit ? [] : plan.interventions,
                    origin: rec.detection.unit !== plan.unit ? undefined : plan.origin,
                    season: plan.season
                      ? { period: cycles[rec.detection.unit], harmonics: plan.season.harmonics }
                      : undefined,
                  });
                }}
              >
                Usar {timeAnalysis.recommended.column}
              </button>
            </div>
          )}
        </div>
        <div className="space-y-1.5">
          <AnalysisField
            segmented
            lockable
            locked={unitLocked}
            onLockedChange={setUnitLocked}
            label="Unidade de tempo"
          >
            <SelectMenu
              className={inputStyle}
              value={plan.unit}
              onChange={(event) => {
                const unit = event.currentTarget.value as SeriesPlan['unit'];
                onRawErrorChange?.('series.interventions', null);
                onChange({ ...plan, unit, interventions: [], origin: undefined, season: undefined });
              }}
            >
              <option value="year">Ano</option>
              <option value="month">Mês</option>
              <option value="day">Dia</option>
            </SelectMenu>
          </AnalysisField>
          {activeDetection && plan.unit === activeDetection.unit && (
            <div
              data-testid="series-unit-detection-badge"
              data-detected-unit={activeDetection.unit}
              data-unit-locked={unitLocked ? 'true' : 'false'}
              className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-muted-foreground"
            >
              <span className="flex items-center gap-1.5">
                <CheckCircle2 className="size-3.5 shrink-0 text-foreground/70" aria-hidden />
                <span>
                  <strong className="text-foreground">
                    {activeDetection.confidence === 'high' ? 'Reconhecido na tabela:' : 'Recomendado:'}{' '}
                    {activeDetection.unitLabel}
                  </strong>{' '}
                  · {activeDetection.reason}
                </span>
              </span>
              {unitLocked && (
                <span className="inline-flex items-center gap-1 font-mono text-[10px] text-muted-foreground">
                  <Lock className="size-2.5" aria-hidden />
                  Trancado
                </span>
              )}
            </div>
          )}
          {activeDetection && plan.unit !== activeDetection.unit && (
            <div
              data-testid="series-unit-recommendation-alert"
              data-recommended-unit={activeDetection.unit}
              className={cn(
                'flex flex-wrap items-center justify-between gap-2 rounded-lg border px-2.5 py-1.5 text-[11px]',
                !activeDetection.compatibleUnits.includes(plan.unit)
                  ? 'border-destructive/50 bg-destructive/5 text-foreground'
                  : 'border-border bg-background/40 text-muted-foreground',
              )}
            >
              <span className="flex items-center gap-1.5">
                <TriangleAlert className="size-3.5 shrink-0 text-muted-foreground" aria-hidden />
                <span>
                  {!activeDetection.compatibleUnits.includes(plan.unit) ? (
                    <>
                      <strong>Incompatível com a tabela:</strong> “{activeDetectedColumn}” está em formato de{' '}
                      <strong>{activeDetection.unitLabel}</strong> ({activeDetection.formatLabel}) e falhará como {unitLabels[plan.unit]}.
                    </>
                  ) : (
                    <>
                      <strong className="text-foreground">Recomendado pela tabela:</strong> {activeDetection.unitLabel} ({activeDetection.reason}).
                    </>
                  )}
                </span>
              </span>
              <button
                type="button"
                className="shrink-0 rounded border border-border bg-white/[0.06] px-2 py-0.5 font-semibold text-foreground transition-colors hover:bg-white/[0.12]"
                onClick={() => applyDetectedUnit(activeDetection.unit, activeDetection.shouldLock)}
              >
                Usar {activeDetection.unitLabel}
              </button>
            </div>
          )}
        </div>
        <ColumnSelect label="Identificador da série (opcional)" columns={columns} value={plan.group} error={errors['series.group']} onChange={(group) => onChange({ ...plan, group: group || undefined })} />
        <AnalysisField label="Origem do tempo (opcional)" error={errors['series.origin']}><input className={inputStyle} value={plan.origin ?? ''} placeholder="Primeiro período analisado"
          onChange={(event) => onChange({ ...plan, origin: event.currentTarget.value || undefined })} />
        </AnalysisField>
        <AnalysisField label="Intervenções em ordem cronológica, separadas por vírgula" className="sm:col-span-2" error={errors['series.interventions']}>
          <InterventionsInput
            key={plan.unit}
            plan={plan}
            onCommit={(interventions) => onChange({ ...plan, interventions })}
            onRawErrorChange={onRawErrorChange}
          />
        </AnalysisField>
      </div>
      <p className="text-sm text-muted-foreground">Cada intervenção acrescenta um termo de nível e um termo de inclinação. Use uma observação por período e por unidade.</p>
      <div className="flex items-center gap-1"><label className="flex items-center gap-2 text-sm">
        <input type="checkbox" checked={!!plan.season} onChange={(event) => onChange({ ...plan, season: event.currentTarget.checked ? { period: cycles[plan.unit], harmonics: 1 } : undefined })} /> Ajustar sazonalidade com harmônicos
      </label><AnalysisInfo title="Ajustar sazonalidade com harmônicos" /></div>
      {plan.season && <div className="lacir-field-enter grid gap-4 lg:grid-cols-[minmax(14rem,18rem)_minmax(0,1fr)] lg:items-start">
        <AnalysisField lockable label="Duração do ciclo em unidades de tempo" error={errors['series.season']}><input className={inputStyle} type="number" step="any" min="1" value={plan.season.period || ''}
          onChange={(event) => onChange({ ...plan, season: { period: Number(event.currentTarget.value), harmonics: plan.season!.harmonics } })} />
        </AnalysisField>
        <WheelField
          lockable
          width={112}
          label="Número de harmônicos"
          options={harmonicOptions}
          value={String(plan.season.harmonics || 1)}
          readout={`${plan.season.harmonics || 1} ${(plan.season.harmonics || 1) === 1 ? 'harmônico' : 'harmônicos'}`}
          error={errors['series.season']}
          onChange={(next) => onChange({ ...plan, season: { period: plan.season!.period, harmonics: Number(next) } })}
          aside={
            <HarmonicWavePreview
              compact
              harmonics={plan.season.harmonics || 1}
              period={plan.season.period}
              unit={plan.unit}
            />
          }
        />
      </div>}
    </div>}
  </div>;
}
