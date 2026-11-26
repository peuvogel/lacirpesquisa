import { useEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import { Info, Pencil, RotateCcw } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import type { DatasetColumn, DatasetColumnStats } from '@/features/advanced-analysis/dataset';
import { isBinaryLogistic, usesTrials, type GeeCorrelation, type Variance } from '@/features/advanced-analysis/models';
import { recipeFormula, type AnalysisRecipe, type Predictor } from '@/features/advanced-analysis/recipe';
import { cn } from '@/lib/utils';
import { AnalysisInfo } from '@/shared/info/AnalysisInfo';
import { ModeChoiceCard } from '@/features/tests/shared/ModeChoiceCard';
import {
  buildDeterministicResearchQuestion,
  getResearchQuestionOverflows,
  type ResearchQuestionOverflowGroup,
} from '@/features/tests/shared/researchQuestion';
import { StudyContextBar } from '@/features/tests/shared/StudyContextBar';
import type { DetectedTableStudyContext } from '@/features/tests/shared/studyContextCatalog';
import type { CidSelection, StudyContext } from '@/features/tests/shared/studyContext';
import {
  presetGuideToSections,
  presetsForTest,
  presetsToModeOptions,
  type AdvancedPresetDefinition,
} from './advancedPresets';
import type { AdvancedTestId } from '../registry';
import { RecipeFilters } from './RecipeFilters';
import { SummaryDesign } from './SummaryDesign';
import type { WheelOption } from '@/components/ui/wheelPicker/WheelPicker';
import { SeriesDesign } from './SeriesDesign';
import { DistributedLagDesign } from './DistributedLagDesign';
import { AnalysisField, ColumnSelect, inputStyle, panelStyle } from '../components/formControls';
import { SplineKnotPicker, suggestHarrellKnots } from '../components/SplineKnotPicker';
import { WheelField } from '../components/WheelField';

import { SelectMenu } from '@/components/ui/select-menu';
type PredictorSwitchRole = 'none' | 'exposure' | 'adjustment';

const PREDICTOR_ROLE_OPTIONS: ReadonlyArray<{ value: PredictorSwitchRole; label: string }> = [
  { value: 'none', label: 'Não usar' },
  { value: 'exposure', label: 'Exposição' },
  { value: 'adjustment', label: 'Ajuste' },
];

function PredictorRoleSwitch({
  columnName,
  value,
  onChange,
}: {
  columnName: string;
  value: PredictorSwitchRole;
  onChange: (next: PredictorSwitchRole) => void;
}) {
  const buttonRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const selectedIndex = PREDICTOR_ROLE_OPTIONS.findIndex((option) => option.value === value);
  const focusableIndex = selectedIndex >= 0 ? selectedIndex : 0;

  const selectAt = (index: number) => {
    const option = PREDICTOR_ROLE_OPTIONS[index];
    if (!option) return;
    onChange(option.value);
    buttonRefs.current[index]?.focus();
  };

  const handleKeyDown = (event: KeyboardEvent<HTMLButtonElement>, index: number) => {
    const last = PREDICTOR_ROLE_OPTIONS.length - 1;
    switch (event.key) {
      case 'ArrowRight':
      case 'ArrowDown':
        event.preventDefault();
        selectAt(index === last ? 0 : index + 1);
        break;
      case 'ArrowLeft':
      case 'ArrowUp':
        event.preventDefault();
        selectAt(index === 0 ? last : index - 1);
        break;
      case 'Home':
        event.preventDefault();
        selectAt(0);
        break;
      case 'End':
        event.preventDefault();
        selectAt(last);
        break;
      default:
        break;
    }
  };

  return (
    <div
      role="radiogroup"
      aria-label={`Papel de ${columnName}`}
      className="inline-flex items-center gap-0.5 rounded-lg border border-border bg-[var(--color-surface)] p-1"
    >
      {PREDICTOR_ROLE_OPTIONS.map((option, index) => {
        const selected = value === option.value;
        return (
          <button
            key={option.value}
            ref={(node) => {
              buttonRefs.current[index] = node;
            }}
            type="button"
            role="radio"
            aria-checked={selected}
            tabIndex={index === focusableIndex ? 0 : -1}
            onClick={() => onChange(option.value)}
            onKeyDown={(event) => handleKeyDown(event, index)}
            className={cn(
              'relative flex min-h-[34px] items-center justify-center rounded-md border px-3 py-1.5 text-xs font-bold whitespace-nowrap transition-colors duration-150 sm:px-3.5 sm:text-sm',
              'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-1 focus-visible:ring-offset-[var(--color-bg)]',
              selected
                ? 'border-white/[0.12] bg-white/[0.09] text-foreground'
                : 'border-transparent text-muted-foreground hover:bg-white/[0.04] hover:text-foreground',
            )}
          >
            {option.label}
          </button>
        );
      })}
    </div>
  );
}

const BASE_HAC_LAGS = [1, 2, 3, 4, 6, 8, 12, 18, 24, 36];

function buildNumericWheelOptions(
  presets: readonly number[],
  current: number | undefined,
  accentValue?: number,
): WheelOption[] {
  const values =
    current !== undefined && Number.isFinite(current) && !presets.includes(current)
      ? [...presets, current].sort((a, b) => a - b)
      : presets;
  return values.map((entry) => ({
    value: String(entry),
    label: String(entry),
    className:
      accentValue !== undefined && entry === accentValue
        ? 'text-teal-400 font-extrabold'
        : 'text-white font-bold',
  }));
}

interface Props {
  columns: DatasetColumn[];
  rows?: readonly string[][];
  columnStats?: Record<string, DatasetColumnStats>;
  testId: AdvancedTestId;
  recipe: AnalysisRecipe;
  errors?: Readonly<Record<string, string>>;
  onChange: (recipe: AnalysisRecipe) => void;
  onCutpointValidity: (column: string, invalid: boolean) => void;
  onRawErrorChange?: (field: string, message: string | null) => void;
  studyContext?: StudyContext;
  detectedCids?: readonly CidSelection[];
  detectedContext?: DetectedTableStudyContext;
  onStudyContextChange?: (next: StudyContext) => void;
}

interface InjectedFieldProps {
  id?: string;
  className?: string;
  disabled?: boolean;
  'aria-invalid'?: 'true' | 'false' | boolean;
  'aria-describedby'?: string;
}

function CutpointsInput({
  column,
  cutpoints,
  onCommit,
  onValidityChange,
  onRawErrorChange,
  id,
  className,
  disabled,
  'aria-invalid': ariaInvalid,
  'aria-describedby': ariaDescribedby,
}: InjectedFieldProps & {
  column: string;
  cutpoints?: number[];
  onCommit: (next: number[] | undefined) => void;
  onValidityChange: (invalid: boolean) => void;
  onRawErrorChange?: (field: string, message: string | null) => void;
}) {
  const fieldKey = `predictor.${column}.cutpoints`;
  const [text, setText] = useState(() => cutpoints?.join('; ') ?? '');

  useEffect(() => () => {
    onValidityChange(false);
    onRawErrorChange?.(fieldKey, null);
  }, [fieldKey]);

  return (
    <input
      id={id}
      disabled={disabled}
      aria-invalid={ariaInvalid}
      aria-describedby={ariaDescribedby}
      className={cn(inputStyle, className)}
      value={text}
      placeholder="Ex.: 0; 2; 4"
      onBlur={(event) => {
        if (!event.currentTarget.validity.valid) event.currentTarget.reportValidity();
      }}
      onChange={(event) => {
        const nextText = event.currentTarget.value;
        setText(nextText);
        const raw = nextText.trim();
        const boundaries = raw ? raw.split(';').map((part) => part.trim()) : [];
        const parsed = boundaries.map((part) => Number(part.replace(',', '.')));
        const invalid = parsed.some((value, i) => !boundaries[i] || !Number.isFinite(value) || (i > 0 && value <= parsed[i - 1]));
        const message = 'Informe limites numéricos crescentes separados por ponto e vírgula.';
        event.currentTarget.setCustomValidity(invalid ? message : '');
        onValidityChange(invalid);
        onRawErrorChange?.(fieldKey, invalid ? message : null);
        if (!invalid) onCommit(parsed.length ? parsed : undefined);
      }}
    />
  );
}

function SplineKnotsInput({
  column,
  knots,
  onCommit,
  onRawErrorChange,
  id,
  className,
  disabled,
  'aria-invalid': ariaInvalid,
  'aria-describedby': ariaDescribedby,
}: InjectedFieldProps & {
  column: string;
  knots: number[];
  onCommit: (next: number[]) => void;
  onRawErrorChange?: (field: string, message: string | null) => void;
}) {
  const fieldKey = `predictor.${column}.splineKnots`;
  const [text, setText] = useState(() => (knots.length ? knots.join('; ') : ''));
  const knotsKey = knots.join('; ');

  useEffect(() => {
    setText((prev) => {
      const trimmed = prev.trim();
      const prevParts = trimmed ? trimmed.split(';').map((part) => part.trim()) : [];
      const prevParsed = prevParts.map((part) => (part ? Number(part.replace(',', '.')) : NaN));
      const sameValues =
        prevParsed.length === knots.length
        && prevParsed.every((value, idx) => Number.isFinite(value) && value === knots[idx]);
      return sameValues ? prev : knotsKey;
    });
  }, [knotsKey]);

  useEffect(() => () => {
    onRawErrorChange?.(fieldKey, null);
  }, [fieldKey]);

  return (
    <input
      id={id}
      disabled={disabled}
      aria-invalid={ariaInvalid}
      aria-describedby={ariaDescribedby}
      className={cn(inputStyle, className)}
      value={text}
      placeholder="Ex.: 10; 30; 50"
      onChange={(event) => {
        const nextText = event.currentTarget.value;
        setText(nextText);
        const trimmed = nextText.trim();
        if (!trimmed) {
          onRawErrorChange?.(fieldKey, null);
          onCommit([]);
          return;
        }
        const parts = trimmed.split(';').map((part) => part.trim());
        const parsed = parts.map((part) => (part ? Number(part.replace(',', '.')) : NaN));
        if (parts.some((part, i) => !part || !Number.isFinite(parsed[i]))) {
          onRawErrorChange?.(fieldKey, 'Informe apenas números separados por ponto e vírgula (ex.: 10; 30; 50).');
          return;
        }
        onRawErrorChange?.(fieldKey, null);
        onCommit(parsed);
      }}
    />
  );
}

function OverflowMarkerTooltip({ group }: { group: ResearchQuestionOverflowGroup }) {
  const [open, setOpen] = useState(false);
  const [limit, setLimit] = useState(40);

  return (
    <span
      className="relative inline-block align-baseline"
      onMouseEnter={() => setOpen(true)}
      onMouseLeave={() => setOpen(false)}
      onFocus={() => setOpen(true)}
      onBlur={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget as Node | null)) {
          setOpen(false);
        }
      }}
    >
      <button
        type="button"
        onClick={(event) => {
          event.stopPropagation();
          setOpen((prev) => !prev);
        }}
        aria-label={`${group.title}: ${group.items.slice(0, 3).join(', ')}${group.items.length > 3 ? `; e mais ${group.items.length - 3}` : ''}`}
        className="mx-0.5 inline-flex items-center rounded border border-border bg-white/[0.08] px-1.5 py-0 font-mono text-xs font-semibold text-foreground transition-colors hover:bg-white/[0.15] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
      >
        {group.marker}
      </button>
      {open && (
        <span
          role="tooltip"
          className="lacir-field-enter absolute left-0 top-full z-40 mt-1.5 block w-max max-w-xs rounded-lg border border-border bg-popover p-2.5 text-left text-xs text-popover-foreground shadow-lg"
        >
          <span className="mb-1.5 block text-[11px] font-medium text-muted-foreground">
            {group.title}
          </span>
          <span className="block max-h-64 space-y-1 overflow-y-auto">
            {group.items.slice(0, limit).map((item, idx) => (
              <span key={`${item}-${idx}`} className="block text-foreground">
                · {item}
              </span>
            ))}
          </span>
          {group.items.length > limit && <button type="button" className="mt-2 text-primary" onClick={(event) => { event.stopPropagation(); setLimit((value) => value + 40); }}>Mostrar mais ({group.items.length - limit} restantes)</button>}
        </span>
      )}
    </span>
  );
}

function ResearchQuestionRichPreview({
  text,
  overflows,
  onStartEdit,
}: {
  text: string;
  overflows: ResearchQuestionOverflowGroup[];
  onStartEdit: () => void;
}) {
  // Replace each overflow marker (`+X`) in order of appearance with an interactive hover tooltip.
  const segments: Array<{ kind: 'text'; value: string } | { kind: 'overflow'; group: ResearchQuestionOverflowGroup }> = [];
  let cursor = 0;

  for (const group of overflows) {
    const idx = text.indexOf(group.marker, cursor);
    if (idx < 0) continue;
    if (idx > cursor) {
      segments.push({ kind: 'text', value: text.slice(cursor, idx) });
    }
    segments.push({ kind: 'overflow', group });
    cursor = idx + group.marker.length;
  }
  if (cursor < text.length) {
    segments.push({ kind: 'text', value: text.slice(cursor) });
  }

  return (
    <div
      onClick={onStartEdit}
      className={cn(
        inputStyle,
        'min-h-[3.5rem] cursor-text py-2 leading-relaxed transition-colors hover:border-white/25',
      )}
    >
      {segments.map((seg, idx) =>
        seg.kind === 'text' ? (
          <span key={`t-${idx}`}>{seg.value}</span>
        ) : (
          <OverflowMarkerTooltip key={`o-${idx}-${seg.group.marker}`} group={seg.group} />
        ),
      )}
    </div>
  );
}

function columnHasNonPositiveValues(
  columnName: string | undefined,
  columnStats: Record<string, DatasetColumnStats> | undefined,
  columns: readonly DatasetColumn[],
  rows: readonly string[][] | undefined,
): boolean {
  if (!columnName) return false;
  const stats = columnStats?.[columnName];
  if (stats && stats.numericCount > 0) {
    if (stats.min !== undefined && stats.min <= 0) return true;
    if (stats.positiveCount < stats.numericCount) return true;
  }
  if (rows && rows.length > 0) {
    const colIdx = columns.findIndex((c) => c.name === columnName);
    if (colIdx >= 0) {
      for (const row of rows) {
        const raw = row[colIdx]?.trim();
        if (!raw) continue;
        const parsed = Number(raw.replace(',', '.'));
        if (Number.isFinite(parsed) && parsed <= 0) return true;
      }
    }
  }
  return false;
}

function extractSplinePreviewData(
  predictorColumn: string,
  outcomeColumn: string | undefined,
  isBinary: boolean,
  eventValue: string | undefined,
  columns: readonly DatasetColumn[],
  rows: readonly string[][] | undefined,
): { values: number[]; pairs: Array<{ x: number; y: number }> } {
  if (!rows || rows.length === 0) return { values: [], pairs: [] };
  const xIdx = columns.findIndex((c) => c.name === predictorColumn);
  if (xIdx < 0) return { values: [], pairs: [] };
  const yIdx = outcomeColumn ? columns.findIndex((c) => c.name === outcomeColumn) : -1;

  // Determine fallback binary event level when eventValue is not explicitly chosen
  let inferredEventLevel = eventValue?.trim() || '';
  if (isBinary && !inferredEventLevel && yIdx >= 0) {
    const distinct = new Set<string>();
    for (const row of rows) {
      const raw = row[yIdx]?.trim();
      if (raw) {
        distinct.add(raw);
        if (distinct.size > 2) break;
      }
    }
    if (distinct.size === 2) {
      const sorted = [...distinct].sort((a, b) => a.localeCompare(b, 'pt-BR', { numeric: true }));
      inferredEventLevel = sorted[1]!;
    }
  }

  const values: number[] = [];
  const pairs: Array<{ x: number; y: number }> = [];

  for (const row of rows) {
    const rawX = row[xIdx]?.trim();
    if (!rawX) continue;
    const x = Number(rawX.replace(',', '.'));
    if (!Number.isFinite(x)) continue;
    values.push(x);

    if (yIdx >= 0) {
      const rawY = row[yIdx]?.trim();
      if (!rawY) continue;
      if (isBinary) {
        if (inferredEventLevel) {
          pairs.push({ x, y: rawY === inferredEventLevel ? 1 : 0 });
        } else {
          const parsedY = Number(rawY.replace(',', '.'));
          if (parsedY === 0 || parsedY === 1) {
            pairs.push({ x, y: parsedY });
          }
        }
      } else {
        const y = Number(rawY.replace(',', '.'));
        if (Number.isFinite(y)) {
          pairs.push({ x, y });
        }
      }
    }
  }

  return { values, pairs };
}

export function DesignStep({ columns, rows, columnStats, testId, recipe, errors = {}, onChange, onCutpointValidity, onRawErrorChange, studyContext, detectedCids, detectedContext, onStudyContextChange }: Props) {
  const presets = presetsForTest(testId);
  const [selectedConfigId, setSelectedConfigId] = useState<string>('manual');
  const [predictorSearch, setPredictorSearch] = useState('');
  const [questionCustomized, setQuestionCustomized] = useState(false);
  const [editingQuestion, setEditingQuestion] = useState(false);

  useEffect(() => {
    setSelectedConfigId('manual');
    setPredictorSearch('');
    setQuestionCustomized(false);
    setEditingQuestion(false);
  }, [testId]);

  const deterministicQuestion = useMemo(
    () => buildDeterministicResearchQuestion({ testId, recipe, columns, studyContext }),
    [testId, recipe, columns, studyContext],
  );
  const questionOverflows = useMemo(() => {
    const raw = getResearchQuestionOverflows(studyContext);
    const list: ResearchQuestionOverflowGroup[] = [];
    if (raw.cid) list.push(raw.cid);
    if (raw.groups) list.push(raw.groups);
    return list;
  }, [studyContext]);
  const lastAutoQuestionRef = useRef<string>('');
  const latestOnChangeRef = useRef(onChange);
  latestOnChangeRef.current = onChange;

  useEffect(() => {
    if (questionCustomized || !deterministicQuestion) return;
    const current = recipe.question.trim();
    const shouldAutoSync =
      !current
      || current.startsWith('Dados simulados.')
      || current === lastAutoQuestionRef.current;
    if (shouldAutoSync && current !== deterministicQuestion) {
      lastAutoQuestionRef.current = deterministicQuestion;
      latestOnChangeRef.current({ ...recipe, question: deterministicQuestion });
    } else if (shouldAutoSync) {
      lastAutoQuestionRef.current = deterministicQuestion;
    }
  }, [deterministicQuestion, questionCustomized, recipe]);

  const applyPreset = (preset: AdvancedPresetDefinition) => {
    for (const term of recipe.predictors) {
      onCutpointValidity(term.column, false);
      onRawErrorChange?.(`predictor.${term.column}.cutpoints`, null);
      onRawErrorChange?.(`predictor.${term.column}.splineKnots`, null);
    }
    setSelectedConfigId(preset.id);
    const nextRecipe = preset.apply({ testId, columns, columnStats, current: recipe });
    if (!questionCustomized) {
      const nextAuto = buildDeterministicResearchQuestion({ testId, recipe: nextRecipe, columns, studyContext });
      lastAutoQuestionRef.current = nextAuto;
      onChange({ ...nextRecipe, question: nextAuto });
      return;
    }
    onChange(nextRecipe);
  };

  const likelihoodCount = recipe.model === 'poisson' || recipe.model === 'negative-binomial';
  const gee = recipe.model === 'logistic-gee';
  const mixed = recipe.model === 'logistic-mixed';
  const summary = recipe.model === 'summary';
  const linear = recipe.model === 'linear';
  const survival = recipe.model === 'cox' ? recipe.survival : undefined;
  const outcomeRequiresNumeric =
    !survival
    && !isBinaryLogistic(recipe.model)
    && recipe.summary?.method !== 'fisher'
    && recipe.summary?.method !== 'chi-square';
  // Cox exige indicador 0/1; as logísticas aceitam dois rótulos (com a categoria do evento).
  const binaryOutcomeRule = survival ? 'zero-one' : isBinaryLogistic(recipe.model) ? 'two-values' : undefined;
  const disabledOutcomeColumns = useMemo(
    () => (
      outcomeRequiresNumeric
        ? new Set(
          columns
            .filter((col) => {
              if (col.kind === 'numeric') return false;
              const stats = columnStats?.[col.name];
              const isAutoBinary01 =
                !col.explicitKind
                && Boolean(stats && stats.numericCount > 0 && stats.binary01Count === stats.nonMissing);
              return !isAutoBinary01;
            })
            .map((col) => col.name),
        )
        : binaryOutcomeRule && !(recipe.filters?.length)
          // Desfecho que só tolera dois valores: colunas com outra quantidade
          // de valores ficam bloqueadas. Com filtros ativos, uma coluna de
          // várias categorias ainda pode virar binária, então nada é travado.
          ? new Set(
            columns
              .filter((col) => {
                const stats = columnStats?.[col.name];
                if (!stats?.exact || stats.nonMissing === 0) return false;
                if (binaryOutcomeRule === 'zero-one') {
                  return stats.distinctCount !== 2 || stats.binary01Count !== stats.nonMissing;
                }
                return stats.distinctCount !== 2;
              })
              .map((col) => col.name),
          )
          : undefined
    ),
    [columns, columnStats, outcomeRequiresNumeric, binaryOutcomeRule, recipe.filters?.length],
  );
  const predictorColumns = recipe.predictors.filter((term) => !term.spline)
    .map((term) => columns.find((column) => column.name === term.column)).filter((column) => column !== undefined);
  const change = (patch: Partial<AnalysisRecipe>) => onChange({ ...recipe, ...patch });
  const replacePredictor = (index: number, term: Predictor) => change({ predictors: recipe.predictors.map((previous, i) => i === index ? term : previous) });
  const activePreset = selectedConfigId !== 'manual' ? presets.find((p) => p.id === selectedConfigId) : undefined;
  const isManual = selectedConfigId === 'manual' || !activePreset;
  const questionMatchesAuto = recipe.question.trim() === deterministicQuestion.trim();

  return <section className={panelStyle} aria-labelledby="advanced-design">
    <div className="flex items-center gap-1">
      <h2 id="advanced-design" className="text-lg font-semibold">Modelo e variáveis</h2>
      <AnalysisInfo title="Modelo e variáveis" detail="O desfecho responde à pergunta de pesquisa. A exposição é a variável de interesse. Os ajustes entram no modelo para comparar observações com valores semelhantes de outras características." />
    </div>
    <div className="space-y-3 rounded-lg border border-border/70 bg-background/25 p-3.5">
      <div className="space-y-1.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-1">
            <label htmlFor={`question-${testId}`} className="text-sm font-medium text-foreground">
              Pergunta de pesquisa
            </label>
            <AnalysisInfo
              title="Pergunta de pesquisa"
              detail="Montada automaticamente a partir do teste, desfecho, exposições, ajustes, CID-10 e recorte territorial. Você pode editar o texto livremente ou regerá-lo a qualquer momento."
            />
          </div>
          <div className="flex items-center gap-2">
            {!questionMatchesAuto && deterministicQuestion ? (
              <button
                type="button"
                onClick={() => {
                  setQuestionCustomized(false);
                  setEditingQuestion(false);
                  lastAutoQuestionRef.current = deterministicQuestion;
                  change({ question: deterministicQuestion });
                }}
                className="inline-flex items-center gap-1 rounded-md border border-border bg-white/[0.04] px-2 py-0.5 text-xs font-medium text-muted-foreground transition-colors hover:bg-white/[0.08] hover:text-foreground"
              >
                <RotateCcw className="size-3" aria-hidden />
                <span>Gerar automaticamente</span>
              </button>
            ) : (
              <span className="text-[11px] text-muted-foreground">Atualizada automaticamente</span>
            )}
            {questionOverflows.length > 0 && questionMatchesAuto && !editingQuestion && (
              <button
                type="button"
                onClick={() => setEditingQuestion(true)}
                className="inline-flex items-center gap-1 rounded-md border border-border/70 px-2 py-0.5 text-[11px] font-medium text-muted-foreground transition-colors hover:border-white/25 hover:text-foreground"
              >
                <Pencil className="size-3" aria-hidden />
                <span>Editar</span>
              </button>
            )}
          </div>
        </div>
        {questionOverflows.length > 0 && questionMatchesAuto && !editingQuestion ? (
          <ResearchQuestionRichPreview
            text={recipe.question || deterministicQuestion}
            overflows={questionOverflows}
            onStartEdit={() => setEditingQuestion(true)}
          />
        ) : (
          <textarea
            id={`question-${testId}`}
            rows={2}
            autoFocus={editingQuestion}
            className={cn(inputStyle, 'min-h-[3.5rem] resize-y leading-relaxed')}
            value={recipe.question}
            placeholder={deterministicQuestion}
            onBlur={() => setEditingQuestion(false)}
            onChange={(event) => {
              const nextValue = event.currentTarget.value;
              setQuestionCustomized(nextValue.trim().length > 0 && nextValue.trim() !== deterministicQuestion.trim());
              change({ question: nextValue });
            }}
          />
        )}
      </div>
      {studyContext && onStudyContextChange && (
        <div className="border-t border-border/50 pt-3">
          <StudyContextBar
            embedded
            testKey={testId}
            value={studyContext}
            columns={columns.map((column) => column.name)}
            datasetColumns={columns}
            detectedCids={detectedCids}
            detectedContext={detectedContext}
            rows={rows}
            onChange={onStudyContextChange}
          />
        </div>
      )}
    </div>
    {presets.length > 0 && (
      <div className="space-y-3">
        <ModeChoiceCard
          className="[&_h3]:text-sm [&_h3]:font-medium"
          groupLabel="Modo de configuração"
          value={isManual ? 'manual' : activePreset.id}
          onChange={(nextId) => {
            if (nextId === 'manual') {
              setSelectedConfigId('manual');
              return;
            }
            const found = presets.find((p) => p.id === nextId);
            if (found) applyPreset(found);
          }}
          options={[
            {
              id: 'manual',
              title: 'Modo manual',
              description: 'Configuração completa de desfecho, exposições, ajustes, interações, erros-padrão e filtros.',
            },
            ...presetsToModeOptions(presets),
          ]}
        />
        {!isManual && activePreset && (
          <div className="rounded-lg border border-border/70 bg-background/40 p-3.5">
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div className="space-y-1">
                <div className="flex flex-wrap items-center gap-2">
                  <h4 className="text-sm font-semibold text-foreground">{activePreset.title}</h4>
                  <span className="font-mono text-[11px] font-medium text-muted-foreground">
                    {activePreset.badge}
                  </span>
                </div>
                <p className="text-xs leading-relaxed text-muted-foreground">{activePreset.summary}</p>
              </div>
              <div className="flex items-center gap-2">
                <Popover>
                  <PopoverTrigger asChild>
                    <button
                      type="button"
                      aria-label={`Informações detalhadas sobre ${activePreset.title}`}
                      className="inline-flex size-7 shrink-0 items-center justify-center rounded-full border border-border/70 bg-background/80 text-muted-foreground transition-colors hover:border-white/30 hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                    >
                      <Info className="size-3.5" aria-hidden />
                    </button>
                  </PopoverTrigger>
                  <PopoverContent
                    align="end"
                    role="dialog"
                    aria-label={activePreset.title}
                    className="max-h-[75vh] w-[min(92vw,34rem)] space-y-3 overflow-y-auto p-4 text-xs"
                  >
                    <div className="space-y-1">
                      <p className="text-sm font-bold text-foreground">{activePreset.title}</p>
                      <p className="font-mono text-[11px] text-muted-foreground">{activePreset.badge}</p>
                    </div>
                    {presetGuideToSections(activePreset.guide).map((section) => (
                      <div key={section.label} className="space-y-1 border-t border-border/50 pt-2">
                        <p className="font-semibold text-foreground">{section.label}</p>
                        <p className="leading-relaxed text-muted-foreground">{section.text}</p>
                      </div>
                    ))}
                    <div className="space-y-1 border-t border-border/50 pt-2">
                      <p className="font-semibold text-foreground">Exemplo prático</p>
                      <p className="leading-relaxed text-muted-foreground">{activePreset.guide.example}</p>
                    </div>
                  </PopoverContent>
                </Popover>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => setSelectedConfigId('manual')}
                >
                  Ajustar no manual
                </Button>
              </div>
            </div>
          </div>
        )}
      </div>
    )}
    {isManual && <>
    <div className="grid gap-3 sm:grid-cols-2">
      {(testId === 'advanced-series' || testId === 'advanced-spline' || testId === 'advanced-dlnm') && !recipe.fixedEffects && <AnalysisField segmented label="Família de contagem"><SelectMenu className={inputStyle} value={recipe.model} onChange={(event) => change({
        model: event.currentTarget.value as 'poisson' | 'negative-binomial',
      })}>
        <option value="poisson">Poisson</option>
        <option value="negative-binomial">Binomial negativa (NB2)</option>
      </SelectMenu>
      </AnalysisField>}
      {recipe.summary?.method !== 'table1' && <ColumnSelect
        poll
        className="sm:col-span-2"
        label={survival ? 'Indicador de evento (1) ou censura (0)' : 'Desfecho'}
        columns={columns}
        value={recipe.outcome}
        disabledColumns={disabledOutcomeColumns}
        disabledReason={outcomeRequiresNumeric ? 'requer numérica' : binaryOutcomeRule === 'zero-one' ? 'não é 0/1' : 'não é binária'}
        error={errors.outcome}
        help={survival ? 'Marque 1 para quem teve o evento e 0 para quem foi acompanhado sem evento até a última observação.' : 'Coluna do que você quer explicar, como número de internações, dias de permanência ou ocorrência de óbito.'}
        onChange={(outcome) => {
          const outcomeHasNonPositive = columnHasNonPositiveValues(outcome, columnStats, columns, rows);
          change({ outcome, ...(outcomeHasNonPositive ? { outcomeLog: undefined } : {}) });
        }}
      />}
      {(isBinaryLogistic(recipe.model) || recipe.summary?.method === 'fisher' || recipe.summary?.method === 'chi-square') && <AnalysisField className="lacir-field-enter" label="Categoria do evento" error={errors.eventValue}>
        <input className={inputStyle} value={recipe.eventValue ?? ''} placeholder="1 para desfecho 0/1"
          onChange={(event) => change({ eventValue: event.currentTarget.value || undefined })} />
      </AnalysisField>}
      {survival && <div className="lacir-field-enter grid gap-3 sm:col-span-2 sm:grid-cols-2">
        <ColumnSelect label="Tempo de seguimento" help="Tempo entre a origem do acompanhamento e o evento ou a última observação de cada pessoa." columns={columns} value={survival.time} error={errors['survival.time']} onChange={(time) => change({ survival: { ...survival, time } })} />
        <ColumnSelect label="Grupo para Kaplan–Meier e log-rank (opcional)" columns={columns} value={survival.group} error={errors['survival.group']} onChange={(group) => change({ survival: { ...survival, group: group || undefined } })} />
        <AnalysisField label="Origem do seguimento" error={errors['survival.origin']}><input className={inputStyle} value={survival.origin} placeholder="Ex.: data do diagnóstico"
          onChange={(event) => change({ survival: { ...survival, origin: event.currentTarget.value } })} />
        </AnalysisField>
        <AnalysisField label="Unidade de tempo" helpKey="Unidade de seguimento" error={errors['survival.unit']}><input className={inputStyle} value={survival.unit} placeholder="Ex.: dias"
          onChange={(event) => change({ survival: { ...survival, unit: event.currentTarget.value } })} />
        </AnalysisField>
      </div>}
      {likelihoodCount && <ColumnSelect className="lacir-field-enter" label="Denominador de exposição (offset log)" help="População ou tempo sob risco. Permite comparar taxas entre unidades de tamanhos diferentes. Use valores positivos na escala original." columns={columns} value={recipe.offset} error={errors.offset} onChange={(offset) => change({ offset: offset || undefined })} />}
      {usesTrials(recipe.model) && <ColumnSelect className="lacir-field-enter" label="Total de tentativas" help="Número de pessoas ou observações elegíveis em cada linha. Se o desfecho é número de curas, informe o total de casos elegíveis." columns={columns} value={recipe.trials} error={errors.trials} onChange={(trials) => change({ trials: trials || undefined })} />}
      {linear && (() => {
        const outcomeHasNonPositive = columnHasNonPositiveValues(recipe.outcome, columnStats, columns, rows);
        const outcomeLogDisabled = outcomeHasNonPositive && !recipe.outcomeLog;
        return (
          <div className="lacir-field-enter flex items-center gap-1.5">
            <label
              className={cn(
                'flex items-center gap-2 text-sm',
                outcomeLogDisabled ? 'cursor-not-allowed text-muted-foreground opacity-55' : 'cursor-pointer',
              )}
              title={outcomeHasNonPositive ? 'Indisponível porque a coluna contém valores menores ou iguais a zero.' : undefined}
            >
              <input
                type="checkbox"
                checked={!!recipe.outcomeLog}
                disabled={outcomeLogDisabled}
                onChange={(event) => change({ outcomeLog: event.currentTarget.checked || undefined })}
              />
              <span>Log natural do desfecho</span>
              {outcomeHasNonPositive && (
                <span className="text-[11px] text-muted-foreground">(há valores ≤ 0)</span>
              )}
            </label>
            <AnalysisInfo title="Log natural do desfecho" />
          </div>
        );
      })()}
      {!summary && !gee && !mixed && !survival && <AnalysisField className="lacir-field-enter" segmented lockable label="Erros-padrão">
        <SelectMenu className={inputStyle} value={recipe.variance} onChange={(event) => {
          const variance = event.currentTarget.value as Variance;
          change({ variance, cluster: variance === 'cluster' ? recipe.cluster : undefined, hacLag: variance === 'hac' ? 3 : undefined });
        }}>
          <option value="model">Do modelo</option>
          <option value="hc0">Robustos (HC0)</option>
          <option value="cluster">Robustos por agrupamento (HC0)</option>
          {recipe.series && <option value="hac">Robustos à autocorrelação (HAC)</option>}
        </SelectMenu>
      </AnalysisField>}
      {(recipe.variance === 'cluster' || mixed) && <ColumnSelect className="lacir-field-enter" label={mixed ? 'Grupo do intercepto aleatório' : 'Coluna de agrupamento'} help="Identificador compartilhado por observações relacionadas, como o código CNES das internações feitas no mesmo hospital." columns={columns} value={recipe.cluster} error={errors.cluster} onChange={(cluster) => change({ cluster: cluster || undefined })} />}
      {gee && <AnalysisField className="lacir-field-enter" segmented lockable label="Correlação de trabalho"><SelectMenu className={inputStyle} value={recipe.geeCorrelation ?? 'exchangeable'} onChange={(event) => change({ geeCorrelation: event.currentTarget.value as GeeCorrelation })}>
        <option value="exchangeable">Permutável</option>
        <option value="independence">Independência</option>
      </SelectMenu>
      </AnalysisField>}
      {recipe.variance === 'hac' && <WheelField
        lockable
        className="lacir-field-enter"
        label="Defasagem máxima HAC"
        options={buildNumericWheelOptions(BASE_HAC_LAGS, recipe.hacLag, 3)}
        value={String(recipe.hacLag ?? 3)}
        readout={`${recipe.hacLag ?? 3} períodos`}
        error={errors.hacLag}
        onChange={(next) => change({ hacLag: Number(next) })}
      />}
    </div>
    {summary && <SummaryDesign columns={columns} rows={rows} plan={recipe.summary ?? { method: 'describe' }} errors={errors}
      onChange={(plan) => change(plan.method === 'table1' ? { summary: plan, outcome: plan.variables?.[0]?.name ?? '' } : { summary: plan })} onRawErrorChange={onRawErrorChange} />}
    {likelihoodCount && <p className="lacir-field-enter text-sm text-muted-foreground">O offset usa população ou pessoa-tempo como denominador. A coluna deve estar na escala original e ter valores positivos.</p>}
    {recipe.variance === 'cluster' && <p className="lacir-field-enter text-sm text-muted-foreground">Use a chave que identifica observações relacionadas, como o CNES nas internações do mesmo hospital.</p>}
    {mixed && <p className="lacir-field-enter text-sm text-muted-foreground">O modelo estima um intercepto por grupo. Os odds ratios comparam observações com o mesmo intercepto aleatório.</p>}
    {survival && <p className="lacir-field-enter text-sm text-muted-foreground">Cada linha representa uma pessoa. Informe o tempo até o evento ou até a última observação. Inclua preditores para estimar o modelo de Cox.</p>}
    {(testId === 'advanced-panel' || !!recipe.fixedEffects) && <div className="lacir-field-enter space-y-3 border-t border-border pt-4">
      <div className="flex items-center gap-1"><label className="flex items-center gap-2 text-sm font-medium">
        <input type="checkbox" checked={!!recipe.fixedEffects} disabled={testId === 'advanced-panel'} onChange={(event) => change({ fixedEffects: event.currentTarget.checked ? [''] : undefined, completeStrata: undefined })} />
        Incluir efeitos fixos de painel (PPML)
      </label><AnalysisInfo title="Incluir efeitos fixos de painel (PPML)" /></div>
      {recipe.fixedEffects && <div className="lacir-field-enter space-y-3">
        <div className="grid gap-3 sm:grid-cols-2">
          <ColumnSelect label="Primeiro efeito fixo" columns={columns} value={recipe.fixedEffects[0]} error={errors['fixedEffects.0']}
            onChange={(value) => change({ fixedEffects: [value, ...recipe.fixedEffects!.slice(1)] })} />
          <ColumnSelect label="Segundo efeito fixo (opcional)" columns={columns} value={recipe.fixedEffects[1]} error={errors['fixedEffects.1']}
            onChange={(value) => change({
              fixedEffects: value ? [recipe.fixedEffects![0], value] : [recipe.fixedEffects![0]],
              completeStrata: value ? undefined : recipe.completeStrata
            })} />
        </div>
        {recipe.fixedEffects.length === 1 && <div className="lacir-field-enter flex items-center gap-1"><label className="flex items-center gap-2 text-sm">
          <input type="checkbox" checked={!!recipe.completeStrata} onChange={(event) => change({ completeStrata: event.currentTarget.checked || undefined })} />
          Excluir o estrato inteiro se alguma variável estiver ausente
        </label><AnalysisInfo title="Excluir o estrato inteiro se alguma variável estiver ausente" /></div>}
        <p className="text-sm text-muted-foreground">Para um painel municipal, selecione município e ano. Os coeficientes usam a variação que permanece após o ajuste por esses efeitos.</p>
      </div>}
    </div>}
    {(testId === 'advanced-series' || !!recipe.series) && !recipe.fixedEffects && <SeriesDesign columns={columns} rows={rows} columnStats={columnStats} plan={recipe.series} errors={errors} required={testId === 'advanced-series'} onChange={(series) => change(series || recipe.variance !== 'hac'
      ? { series } : { series, variance: 'model', hacLag: undefined })} onRawErrorChange={onRawErrorChange} />}
    {(testId === 'advanced-dlnm' || !!recipe.distributedLag) && <DistributedLagDesign required={testId === 'advanced-dlnm'} columns={columns} plan={recipe.distributedLag} errors={errors} onChange={(distributedLag) => change({ distributedLag })} onRawErrorChange={onRawErrorChange} />}
    {!summary && (() => {
      const predictorsWithIndex = recipe.predictors.map((term, index) => ({
        term,
        index,
        role: (term.role ?? (index === 0 ? 'exposure' : 'adjustment')) as 'exposure' | 'adjustment',
      }));
      const entryByColumn = new Map(predictorsWithIndex.map((entry) => [entry.term.column, entry]));
      const exposureCount = predictorsWithIndex.filter((entry) => entry.role === 'exposure').length;
      const adjustmentCount = predictorsWithIndex.filter((entry) => entry.role === 'adjustment').length;

      const columnMap = new Map(columns.map((column) => [column.name, column]));
      const candidateList: Array<{ name: string; kind: DatasetColumn['kind']; unavailable?: boolean }> = [
        ...columns
          .filter(
            (column) =>
              (column.name !== recipe.outcome && column.name !== survival?.time)
              || entryByColumn.has(column.name),
          )
          .map((column) => ({ name: column.name, kind: column.kind })),
        ...recipe.predictors
          .filter((term) => !columnMap.has(term.column))
          .map((term) => ({
            name: term.column,
            kind: (term.kind === 'numeric' ? 'numeric' : 'categorical') as DatasetColumn['kind'],
            unavailable: true,
          })),
      ];

      const normalizedSearch = predictorSearch.trim().toLowerCase();
      const visibleCandidates = normalizedSearch
        ? candidateList.filter((item) => item.name.toLowerCase().includes(normalizedSearch) || entryByColumn.has(item.name))
        : candidateList;

      const setColumnRole = (columnName: string, nextRole: PredictorSwitchRole) => {
        const existing = entryByColumn.get(columnName);
        if (nextRole === 'none') {
          if (!existing) return;
          onCutpointValidity(columnName, false);
          onRawErrorChange?.(`predictor.${columnName}.cutpoints`, null);
          onRawErrorChange?.(`predictor.${columnName}.splineKnots`, null);
          const keptInteractionIndices = recipe.interactions
            .map((pair, idx) => (!pair.includes(columnName) ? idx : -1))
            .filter((idx) => idx >= 0);
          const nextInteractions = keptInteractionIndices.map((idx) => recipe.interactions[idx]!);
          const nextInteractionKinds = recipe.interactionKinds
            ? keptInteractionIndices.map((idx) => recipe.interactionKinds![idx]!)
            : undefined;
          change({
            predictors: recipe.predictors.filter((_, i) => i !== existing.index),
            interactions: nextInteractions,
            interactionKinds: nextInteractionKinds?.length ? nextInteractionKinds : undefined,
          });
          return;
        }
        if (existing) {
          if (existing.role === nextRole) return;
          replacePredictor(existing.index, { ...existing.term, role: nextRole });
          return;
        }
        const detectedKind = columnMap.get(columnName)?.kind === 'numeric' ? 'numeric' : 'categorical';
        change({
          predictors: [
            ...recipe.predictors,
            { column: columnName, kind: detectedKind, role: nextRole },
          ],
        });
      };

      return (
        <>
          <div className="space-y-3.5 border-t border-border pt-5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="space-y-0.5">
                <div className="flex items-center gap-1.5">
                  <h3 className="text-base font-semibold text-foreground">Exposições e ajustes</h3>
                  <AnalysisInfo
                    title="Exposições e ajustes"
                    detail="Variáveis numéricas entram por unidade. Variáveis categóricas comparam cada nível com a categoria de referência. Use o seletor ao lado de cada coluna para defini-la como Exposição, Ajuste ou Não usar."
                  />
                </div>
                <p className="text-xs text-muted-foreground">
                  Escolha o papel de cada variável da tabela diretamente no seletor ao lado do nome.
                </p>
              </div>
              <span className="rounded-md border border-border/70 bg-muted/30 px-2.5 py-1 font-mono text-xs text-muted-foreground">
                {exposureCount} {exposureCount === 1 ? 'exposição' : 'exposições'} · {adjustmentCount}{' '}
                {adjustmentCount === 1 ? 'ajuste' : 'ajustes'}
              </span>
            </div>

            {errors.predictors && (
              <p className="lacir-field-enter text-xs text-destructive" role="alert">
                {errors.predictors}
              </p>
            )}

            {candidateList.length > 8 && (
              <input
                type="search"
                value={predictorSearch}
                onChange={(event) => setPredictorSearch(event.currentTarget.value)}
                placeholder="Filtrar variáveis da tabela…"
                aria-label="Filtrar variáveis de exposição e ajuste"
                className={inputStyle}
              />
            )}

            {visibleCandidates.length > 0 ? (
              <div className="space-y-2.5">
                {visibleCandidates.map((candidate) => {
                  const entry = entryByColumn.get(candidate.name);
                  const currentRole: PredictorSwitchRole = entry ? entry.role : 'none';
                  const term = entry?.term;
                  const index = entry?.index ?? -1;
                  const fieldPrefix = `predictor.${candidate.name}`;
                  const cardError = entry ? errors[fieldPrefix] : undefined;
                  const typeLabel =
                    (term ? term.kind : candidate.kind) === 'numeric'
                      ? 'Numérica'
                      : candidate.kind === 'date'
                        ? 'Data'
                        : 'Categórica';

                  return (
                    <div
                      key={candidate.name}
                      className={cn(
                        'rounded-lg border transition-[opacity,background-color,border-color] duration-150',
                        cardError
                          ? 'border-destructive bg-background/60 p-3.5'
                          : currentRole !== 'none'
                            ? 'border-border bg-background/60 p-3.5'
                            : 'border-border/40 bg-background/15 px-3.5 py-2.5 opacity-55 hover:opacity-80',
                      )}
                    >
                      <div className="flex flex-wrap items-center justify-between gap-3">
                        <div className="flex min-w-0 flex-wrap items-baseline gap-2">
                          <strong
                            className={cn(
                              'break-all font-mono text-sm',
                              currentRole === 'none' ? 'font-medium text-muted-foreground' : 'font-semibold text-foreground',
                            )}
                          >
                            {candidate.name}
                          </strong>
                          <span className="text-xs text-muted-foreground">
                            {typeLabel}
                          </span>
                          {candidate.unavailable && (
                            <span className="text-xs text-muted-foreground">
                              · indisponível
                            </span>
                          )}
                        </div>

                        <div className="flex flex-wrap items-center gap-2">
                          <PredictorRoleSwitch
                            columnName={candidate.name}
                            value={currentRole}
                            onChange={(nextRole) => setColumnRole(candidate.name, nextRole)}
                          />
                          {entry && (
                            <Button
                              type="button"
                              variant="ghost"
                              size="sm"
                              aria-label={`Remover ${candidate.name}`}
                              onClick={() => setColumnRole(candidate.name, 'none')}
                            >
                              Remover
                            </Button>
                          )}
                        </div>
                      </div>

                      {term && (() => {
                        const colStats = columnStats?.[candidate.name];
                        const hasNumericValues =
                          candidate.kind === 'numeric'
                          || (colStats ? colStats.numericCount > 0 : false);
                        const canToggleCategorical = hasNumericValues;

                        return (
                        <div className="mt-3 space-y-3 border-t border-border/50 pt-3">
                          {cardError && <p className="text-xs text-destructive">{cardError}</p>}
                          {canToggleCategorical && (
                            <label className="inline-flex cursor-pointer items-center gap-2 text-xs text-muted-foreground transition-colors hover:text-foreground">
                              <input
                                type="checkbox"
                                checked={term.kind === 'categorical'}
                                onChange={(event) => {
                                  const asCategorical = event.currentTarget.checked;
                                  onCutpointValidity(term.column, false);
                                  onRawErrorChange?.(`${fieldPrefix}.cutpoints`, null);
                                  onRawErrorChange?.(`${fieldPrefix}.splineKnots`, null);
                                  replacePredictor(index, {
                                    column: term.column,
                                    role: term.role,
                                    kind: asCategorical ? 'categorical' : 'numeric',
                                  });
                                }}
                              />
                              <span>Tratar como categórica (níveis ou faixas)</span>
                            </label>
                          )}
                          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                            {term.kind === 'categorical' ? (
                              <div key="categorical" className="contents">
                                <AnalysisField label="Categoria de referência">
                                  <input
                                    className={inputStyle}
                                    value={term.reference ?? ''}
                                    placeholder="Menor nível em ordem alfanumérica"
                                    onChange={(event) =>
                                      replacePredictor(index, {
                                        ...term,
                                        reference: event.currentTarget.value || undefined,
                                      })
                                    }
                                  />
                                </AnalysisField>
                                {!term.cutpoints && (
                                  <AnalysisField
                                    label="Agrupar pelos primeiros caracteres do código"
                                    error={errors[`${fieldPrefix}.prefix`]}
                                  >
                                    <input
                                      className={inputStyle}
                                      type="number"
                                      step="1"
                                      min="1"
                                      max="32"
                                      placeholder="Opcional"
                                      value={term.prefix ?? ''}
                                      onChange={(event) =>
                                        replacePredictor(index, {
                                          ...term,
                                          prefix: event.currentTarget.value ? Number(event.currentTarget.value) : undefined,
                                          reference: undefined,
                                        })
                                      }
                                    />
                                  </AnalysisField>
                                )}
                                {!term.prefix && hasNumericValues && (
                                  <AnalysisField
                                    label="Limites de faixas numéricas (separados por ponto e vírgula)"
                                    error={errors[`${fieldPrefix}.cutpoints`]}
                                  >
                                    <CutpointsInput
                                      key={`${term.column}-${term.kind}`}
                                      column={term.column}
                                      cutpoints={term.cutpoints}
                                      onCommit={(cutpoints) => replacePredictor(index, { ...term, cutpoints })}
                                      onValidityChange={(invalid) => onCutpointValidity(term.column, invalid)}
                                      onRawErrorChange={onRawErrorChange}
                                    />
                                  </AnalysisField>
                                )}
                              </div>
                            ) : (
                              <div key="numeric" className="contents">
                                {!linear && (
                                  <div className="flex items-center gap-1">
                                    <label className="flex items-center gap-2 text-sm">
                                      <input
                                        type="checkbox"
                                        checked={!!term.spline}
                                        onChange={(event) => {
                                          const enabled = event.currentTarget.checked;
                                          onRawErrorChange?.(`${fieldPrefix}.splineKnots`, null);
                                          let nextSpline: Predictor['spline'] = undefined;
                                          if (enabled) {
                                            const preview = extractSplinePreviewData(
                                              term.column,
                                              recipe.outcome,
                                              isBinaryLogistic(recipe.model),
                                              recipe.eventValue,
                                              columns,
                                              rows,
                                            );
                                            const suggested = suggestHarrellKnots(
                                              preview.values,
                                              3,
                                              colStats?.min,
                                              colStats?.max,
                                            );
                                            nextSpline = {
                                              knots: suggested.knots,
                                              reference: suggested.reference,
                                            };
                                          }
                                          replacePredictor(index, {
                                            ...term,
                                            scale: undefined,
                                            transform: undefined,
                                            spline: nextSpline,
                                          });
                                        }}
                                      />{' '}
                                      Spline cúbica restrita
                                    </label>
                                    <AnalysisInfo title="Spline cúbica restrita" />
                                  </div>
                                )}
                                {term.spline ? (() => {
                                  const binaryOutcome = isBinaryLogistic(recipe.model);
                                  const preview = extractSplinePreviewData(
                                    term.column,
                                    recipe.outcome,
                                    binaryOutcome,
                                    recipe.eventValue,
                                    columns,
                                    rows,
                                  );
                                  return (
                                    <div key="spline-fields" className="contents">
                                      <div className="sm:col-span-2 lg:col-span-3">
                                        <SplineKnotPicker
                                          columnName={term.column}
                                          values={preview.values}
                                          pairs={preview.pairs}
                                          isBinaryOutcome={binaryOutcome}
                                          min={colStats?.min}
                                          max={colStats?.max}
                                          knots={term.spline.knots}
                                          reference={term.spline.reference}
                                          onChange={({ knots, reference }) => {
                                            onRawErrorChange?.(`${fieldPrefix}.splineKnots`, null);
                                            replacePredictor(index, {
                                              ...term,
                                              spline: { knots, reference },
                                            });
                                          }}
                                        />
                                      </div>
                                      <AnalysisField
                                        lockable
                                        label="Nós da spline (separados por ponto e vírgula)"
                                        error={errors[`${fieldPrefix}.splineKnots`]}
                                      >
                                        <SplineKnotsInput
                                          key={`${term.column}-${term.kind}-spline`}
                                          column={term.column}
                                          knots={term.spline.knots}
                                          onCommit={(knots) =>
                                            replacePredictor(index, {
                                              ...term,
                                              spline: { knots, reference: term.spline!.reference },
                                            })
                                          }
                                          onRawErrorChange={onRawErrorChange}
                                        />
                                      </AnalysisField>
                                      <AnalysisField label="Valor de referência da curva" error={errors[`${fieldPrefix}.splineRef`]}>
                                        <input
                                          className={inputStyle}
                                          type="number"
                                          step="any"
                                          value={Number.isFinite(term.spline.reference) ? term.spline.reference : ''}
                                          onChange={(event) =>
                                            replacePredictor(index, {
                                              ...term,
                                              spline: {
                                                knots: term.spline!.knots,
                                                reference: event.currentTarget.value ? Number(event.currentTarget.value) : NaN,
                                              },
                                            })
                                          }
                                        />
                                      </AnalysisField>
                                    </div>
                                  );
                                })() : (
                                  <div key="linear-fields" className="contents">
                                    <AnalysisField
                                      label="Dividir por (unidade do efeito)"
                                      helpKey="Escala"
                                      error={errors[`${fieldPrefix}.scale`]}
                                    >
                                      <input
                                        className={inputStyle}
                                        type="number"
                                        min="0"
                                        step="any"
                                        value={term.scale ?? ''}
                                        placeholder="1"
                                        onChange={(event) =>
                                          replacePredictor(index, {
                                            ...term,
                                            scale: event.currentTarget.value ? Number(event.currentTarget.value) : undefined,
                                          })
                                        }
                                      />
                                    </AnalysisField>
                                    {(() => {
                                      const predictorHasNonPositive = columnHasNonPositiveValues(term.column, columnStats, columns, rows);
                                      const logDisabled = predictorHasNonPositive && term.transform !== 'log';
                                      return (
                                        <div className="flex items-center gap-1.5">
                                          <label
                                            className={cn(
                                              'flex items-center gap-2 text-sm',
                                              logDisabled ? 'cursor-not-allowed text-muted-foreground opacity-55' : 'cursor-pointer',
                                            )}
                                            title={predictorHasNonPositive ? 'Indisponível porque a coluna contém valores menores ou iguais a zero.' : undefined}
                                          >
                                            <input
                                              type="checkbox"
                                              checked={term.transform === 'log'}
                                              disabled={logDisabled}
                                              onChange={(event) =>
                                                replacePredictor(index, {
                                                  ...term,
                                                  transform: event.currentTarget.checked ? 'log' : undefined,
                                                })
                                              }
                                            />
                                            <span>Aplicar log natural</span>
                                            {predictorHasNonPositive && (
                                              <span className="text-[11px] text-muted-foreground">(há valores ≤ 0)</span>
                                            )}
                                          </label>
                                          <AnalysisInfo title="Aplicar log natural" />
                                        </div>
                                      );
                                    })()}
                                  </div>
                                )}
                              </div>
                            )}
                          </div>
                        </div>
                        );
                      })()}
                    </div>
                  );
                })}
              </div>
            ) : (
              <p className="text-xs text-muted-foreground">
                Nenhuma coluna disponível para exposição ou ajuste.
              </p>
            )}
          </div>
          <div className="space-y-3 border-t border-border pt-4">
            {predictorColumns.length > 1 && (
              <div className="flex items-center gap-1">
                <h3 className="font-medium">Interações</h3>
                <AnalysisInfo
                  title="Interações"
                  detail="Uma interação permite testar se a associação de uma exposição muda com outro fator."
                  example="Feriado × região estima se a mudança nas internações durante o feriado difere entre regiões."
                />
              </div>
            )}
            {recipe.interactions.map(([first, second], index) => {
              const interactionError = errors[`interaction.${index}`];
              const predFirst = recipe.predictors.find((p) => p.column === first);
              const predSecond = recipe.predictors.find((p) => p.column === second);
              const kindFirst: Predictor['kind'] = recipe.interactionKinds?.[index]?.[0] ?? predFirst?.kind ?? 'categorical';
              const kindSecond: Predictor['kind'] = recipe.interactionKinds?.[index]?.[1] ?? predSecond?.kind ?? 'categorical';

              const resolveDefaultKinds = (
                pairs: [string, string][],
                currentKinds?: [Predictor['kind'], Predictor['kind']][],
              ): [Predictor['kind'], Predictor['kind']][] =>
                pairs.map(([c0, c1], i) => {
                  const p0 = recipe.predictors.find((p) => p.column === c0);
                  const p1 = recipe.predictors.find((p) => p.column === c1);
                  return [
                    currentKinds?.[i]?.[0] ?? p0?.kind ?? 'categorical',
                    currentKinds?.[i]?.[1] ?? p1?.kind ?? 'categorical',
                  ];
                });

              const compactKinds = (
                pairs: [string, string][],
                kinds: [Predictor['kind'], Predictor['kind']][],
              ): [Predictor['kind'], Predictor['kind']][] | undefined => {
                const anyOverride = pairs.some(([c0, c1], i) => {
                  const p0 = recipe.predictors.find((p) => p.column === c0);
                  const p1 = recipe.predictors.find((p) => p.column === c1);
                  return (p0 && kinds[i]![0] !== p0.kind) || (p1 && kinds[i]![1] !== p1.kind);
                });
                return anyOverride ? kinds : undefined;
              };

              const updateInteractionMember = (position: 0 | 1, colName: string) => {
                const nextPairs = recipe.interactions.map((pair, i): [string, string] =>
                  i !== index ? pair : position === 0 ? [colName, second] : [first, colName],
                );
                const nextKinds = resolveDefaultKinds(nextPairs, recipe.interactionKinds);
                const selectedPred = recipe.predictors.find((p) => p.column === colName);
                if (selectedPred) {
                  nextKinds[index] = position === 0
                    ? [selectedPred.kind, nextKinds[index]![1]]
                    : [nextKinds[index]![0], selectedPred.kind];
                }
                change({
                  interactions: nextPairs,
                  interactionKinds: compactKinds(nextPairs, nextKinds),
                });
              };

              const updateInteractionMode = (position: 0 | 1, mode: Predictor['kind']) => {
                const nextKinds = resolveDefaultKinds(recipe.interactions, recipe.interactionKinds);
                nextKinds[index] = position === 0
                  ? [mode, nextKinds[index]![1]]
                  : [nextKinds[index]![0], mode];
                change({
                  interactionKinds: compactKinds(recipe.interactions, nextKinds),
                });
              };

              const interactionSummary =
                first && second
                  ? kindFirst === 'numeric' && kindSecond === 'numeric'
                    ? 'Numérica × Numérica (termo multiplicativo contínuo)'
                    : kindFirst === 'categorical' && kindSecond === 'categorical'
                      ? 'Categórica × Categórica (contrastes entre pares de categorias)'
                      : 'Categórica × Numérica (efeito numérico variando por categoria)'
                  : null;

              return (
                <div key={index} className="lacir-field-enter space-y-2 rounded-lg border border-border/70 bg-background/40 p-3">
                  <div className="grid gap-3 sm:grid-cols-[1fr_1fr_auto] sm:items-start">
                    {([0, 1] as const).map((position) => {
                      const member = position === 0 ? first : second;
                      const memberKind = position === 0 ? kindFirst : kindSecond;
                      const memberCol = columns.find((col) => col.name === member);
                      const memberStats = member ? columnStats?.[member] : undefined;
                      const canBeNumeric =
                        Boolean(member)
                        && (memberCol?.kind === 'numeric' || (memberStats ? memberStats.numericCount > 0 : false));

                      return (
                        <div key={position} className="space-y-1.5">
                          <ColumnSelect
                            label={`Variável ${position + 1} da interação ${index + 1}`}
                            columns={predictorColumns}
                            value={member}
                            onChange={(value) => updateInteractionMember(position, value)}
                          />
                          {member ? (
                            <div className="flex flex-wrap items-center justify-between gap-1.5">
                              <span className="text-[11px] text-muted-foreground">Mensurar como</span>
                              {canBeNumeric ? (
                                <div
                                  role="group"
                                  aria-label={`Modo de ${member} na interação ${index + 1}`}
                                  className="inline-flex items-center gap-0.5 rounded-md border border-border bg-background/70 p-0.5 text-[11px]"
                                >
                                  <button
                                    type="button"
                                    aria-pressed={memberKind === 'numeric'}
                                    onClick={() => updateInteractionMode(position, 'numeric')}
                                    className={cn(
                                      'rounded px-2 py-0.5 font-medium transition-colors',
                                      memberKind === 'numeric'
                                        ? 'bg-white/[0.14] text-foreground'
                                        : 'text-muted-foreground hover:text-foreground',
                                    )}
                                  >
                                    Numérica
                                  </button>
                                  <button
                                    type="button"
                                    aria-pressed={memberKind === 'categorical'}
                                    onClick={() => updateInteractionMode(position, 'categorical')}
                                    className={cn(
                                      'rounded px-2 py-0.5 font-medium transition-colors',
                                      memberKind === 'categorical'
                                        ? 'bg-white/[0.14] text-foreground'
                                        : 'text-muted-foreground hover:text-foreground',
                                    )}
                                  >
                                    Categórica
                                  </button>
                                </div>
                              ) : (
                                <span
                                  className="font-mono text-[11px] text-muted-foreground"
                                  title="Esta coluna contém valores textuais e entra como categórica."
                                >
                                  Categórica
                                </span>
                              )}
                            </div>
                          ) : null}
                        </div>
                      );
                    })}
                    <Button
                      type="button"
                      variant="ghost"
                      className="sm:mt-6"
                      onClick={() => {
                        const nextPairs = recipe.interactions.filter((_, i) => i !== index);
                        const nextKinds = recipe.interactionKinds?.filter((_, i) => i !== index);
                        change({
                          interactions: nextPairs,
                          interactionKinds: nextKinds?.length ? nextKinds : undefined,
                        });
                      }}
                    >
                      Remover interação
                    </Button>
                  </div>
                  {interactionSummary && (
                    <p className="text-[11px] text-muted-foreground">{interactionSummary}</p>
                  )}
                  {interactionError && <p className="text-xs text-destructive">{interactionError}</p>}
                </div>
              );
            })}
            {predictorColumns.length > 1 && (
              <Button
                type="button"
                variant="outline"
                onClick={() => {
                  const nextPairs: [string, string][] = [...recipe.interactions, ['', '']];
                  const nextKinds = recipe.interactionKinds
                    ? [...recipe.interactionKinds, ['categorical', 'categorical'] as [Predictor['kind'], Predictor['kind']]]
                    : undefined;
                  change({ interactions: nextPairs, interactionKinds: nextKinds });
                }}
              >
                Adicionar interação
              </Button>
            )}
          </div>
        </>
      );
    })()}
    <RecipeFilters columns={columns} filters={recipe.filters} errors={errors} onChange={(filters) => change({ filters })} />
    </>}
    <p className="break-words border-t border-border/60 pt-3 font-mono text-xs text-muted-foreground" aria-label="Fórmula">{recipeFormula({ ...recipe, offset: likelihoodCount ? recipe.offset : undefined })}</p>
  </section>;
}
