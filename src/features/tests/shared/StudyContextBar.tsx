import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { ChevronDown, Stethoscope } from 'lucide-react';
import type { DatasetColumn } from '@/features/advanced-analysis/dataset';
import { cn } from '@/lib/utils';
import { AnalysisInfo } from '@/shared/info/AnalysisInfo';
import { CidTreePicker } from './CidTreePicker';
import { ContextTreePicker } from './ContextTreePicker';
import {
  getStudyContextPreset,
  hasStudyContextContent,
  type CidSelection,
  type StudyContext,
} from './studyContext';
import {
  detectTableStudyContext,
  type DetectedTableStudyContext,
} from './studyContextCatalog';

export interface StudyContextBarProps {
  testKey: string;
  value: StudyContext;
  onChange: (next: StudyContext) => void;
  columns?: readonly string[];
  datasetColumns?: readonly DatasetColumn[];
  rows?: readonly (readonly string[])[];
  detectedCids?: readonly CidSelection[];
  detectedContext?: DetectedTableStudyContext;
  className?: string;
  /** Compact embedded mode used inside DesignStep right below Pergunta de pesquisa. */
  embedded?: boolean;
}

const barInputClass =
  'min-w-0 w-full rounded-md border border-border bg-background px-3 py-1.5 text-sm text-foreground placeholder:text-muted-foreground/70 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring';

/**
 * Clinical context & ICD-10 selector bar. Allows picking standardized TabNet
 * CID-10 codes/diseases plus territory/group (all Brazilian states & world
 * countries) and period/year descriptors — auto-detected from the active table
 * whenever available — that feed the deterministic research question, charts,
 * maps, and exported reports.
 */
export function StudyContextBar({
  testKey,
  value,
  onChange,
  columns = [],
  datasetColumns,
  detectedCids,
  detectedContext,
  rows,
  className,
  embedded = false,
}: StudyContextBarProps) {
  const varsId = useId();

  const preset = getStudyContextPreset(testKey);
  const [detailsOpen, setDetailsOpen] = useState(() =>
    embedded || Boolean(value.groupsLabel || value.variablesLabel || value.studyNote),
  );
  const containerRef = useRef<HTMLDivElement>(null);
  const hasContent = hasStudyContextContent(value);

  const detected = useMemo(
    () => {
      const result = detectedContext ?? detectTableStudyContext({ headers: columns, rows, datasetColumns });
      return detectedCids ? { ...result, cids: [...detectedCids], signature: `${result.signature}::${detectedCids.map(({ code, count }) => `${code}:${count}`).join('|')}` } : result;
    },
    [columns, rows, datasetColumns, detectedCids, detectedContext],
  );

  const latestValueRef = useRef(value);
  latestValueRef.current = value;
  const latestOnChangeRef = useRef(onChange);
  latestOnChangeRef.current = onChange;
  const lastAutoRef = useRef<{ signature: string; groupsLabel?: string; studyNote?: string; variablesLabel?: string }>({
    signature: '',
  });

  useEffect(() => {
    if (!detected.signature) return;
    if (lastAutoRef.current.signature === detected.signature) return;

    const current = latestValueRef.current;
    const prevAuto = lastAutoRef.current;

    const currentGroups = current.groupsLabel?.trim() ?? '';
    const currentNote = current.studyNote?.trim() ?? '';
    const currentVariables = current.variablesLabel?.trim() ?? '';
    const manualCids = current.cids.filter(({ origin }) => origin !== 'table');
    const manualCodes = new Set(manualCids.map(({ code }) => code.toUpperCase().replace('.', '')));
    const cids = [...manualCids, ...detected.cids.filter(({ code }) => !manualCodes.has(code.toUpperCase().replace('.', '')))];
    const cidsChanged = JSON.stringify(cids) !== JSON.stringify(current.cids);

    const shouldFillGroups = (!currentGroups && Boolean(detected.groupsLabel))
      || (prevAuto.groupsLabel !== undefined && currentGroups === prevAuto.groupsLabel && currentGroups !== (detected.groupsLabel ?? ''));
    const shouldFillNote = (!currentNote && Boolean(detected.studyNote))
      || (prevAuto.studyNote !== undefined && currentNote === prevAuto.studyNote && currentNote !== (detected.studyNote ?? ''));
    // Bases do Coletor LACIR trazem fontes, procedimentos e granularidade: preenchem "Variáveis" se estiver vazio.
    const shouldFillVariables = (!currentVariables && Boolean(detected.variablesLabel))
      || (prevAuto.variablesLabel !== undefined && currentVariables === prevAuto.variablesLabel && currentVariables !== (detected.variablesLabel ?? ''));

    lastAutoRef.current = {
      signature: detected.signature,
      groupsLabel: shouldFillGroups ? detected.groupsLabel : prevAuto.groupsLabel,
      studyNote: shouldFillNote ? detected.studyNote : prevAuto.studyNote,
      variablesLabel: shouldFillVariables ? detected.variablesLabel : prevAuto.variablesLabel,
    };

    if (shouldFillGroups || shouldFillNote || shouldFillVariables || cidsChanged) {
      latestOnChangeRef.current({
        ...current,
        cids,
        ...(shouldFillGroups ? { groupsLabel: detected.groupsLabel } : {}),
        ...(shouldFillNote ? { studyNote: detected.studyNote } : {}),
        ...(shouldFillVariables ? { variablesLabel: detected.variablesLabel } : {}),
      });
    }
  }, [detected]);

  function appendColumnToken(columnName: string) {
    const current = value.variablesLabel?.trim() ?? '';
    const existingTokens = current.split(/[·,;+]/).map((s) => s.trim()).filter(Boolean);
    if (existingTokens.includes(columnName)) return;
    const next = current ? `${current} · ${columnName}` : columnName;
    onChange({ ...value, variablesLabel: next });
    setDetailsOpen(true);
  }

  function handleClearContext() {
    // Preserve the current table signature so clearing does not immediately re-auto-fill.
    lastAutoRef.current = {
      signature: detected.signature,
      groupsLabel: undefined,
      studyNote: undefined,
      variablesLabel: undefined,
    };
    onChange({ cids: [] });
  }

  return (
    <section
      ref={containerRef}
      aria-label="Contexto clínico e CID-10 do estudo"
      className={cn(
        embedded
          ? 'space-y-3'
          : 'mb-5 space-y-3 border-b border-border/60 pb-4',
        className,
      )}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-1.5">
          <Stethoscope className="size-3.5 shrink-0 text-muted-foreground" aria-hidden />
          <span className="text-sm font-medium text-foreground">
            Contexto do estudo
          </span>
          <AnalysisInfo
            title="Contexto clínico e CID-10"
            detail={preset.subtitle}
            example="Os itens informados alimentam automaticamente a pergunta de pesquisa, os títulos dos gráficos/mapas e os relatórios exportados."
          />
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {hasContent && (
            <button
              type="button"
              onClick={handleClearContext}
              className="text-xs font-medium text-muted-foreground transition-colors hover:text-foreground"
            >
              Limpar contexto
            </button>
          )}
          {!embedded && (
            <button
              type="button"
              aria-expanded={detailsOpen}
              onClick={() => setDetailsOpen((prev) => !prev)}
              className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-xs font-medium text-muted-foreground transition-colors hover:bg-white/5 hover:text-foreground"
            >
              <span>Variáveis</span>
              <ChevronDown
                className={cn('size-3.5 transition-transform duration-150', detailsOpen && 'rotate-180')}
                aria-hidden
              />
            </button>
          )}
        </div>
      </div>

      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-[minmax(0,1.2fr)_minmax(0,1fr)_minmax(0,.85fr)]">
        <CidTreePicker value={value.cids} detected={detected.cids} onChange={(cids) => onChange({ ...value, cids })} />
        <ContextTreePicker kind="groups" label={preset.groupsLabel} value={value.groupsLabel ?? ''}
          autoValue={detected.groupsLabel} detectedOptions={detected.locationOptions}
          onChange={(groupsLabel) => onChange({ ...value, groupsLabel })} />
        <ContextTreePicker kind="period" label="Anos" value={value.studyNote ?? ''}
          autoValue={detected.studyNote} detectedOptions={detected.periodOptions}
          onChange={(studyNote) => onChange({ ...value, studyNote })} />
      </div>

      {!embedded && detailsOpen && (
        <div className="space-y-3 pt-1">
          <div className="grid gap-3">
            <div className="space-y-1">
              <label htmlFor={varsId} className="block text-xs font-medium text-muted-foreground">
                {preset.variablesLabel}
              </label>
              <input
                id={varsId}
                type="text"
                value={value.variablesLabel ?? ''}
                placeholder={preset.variablesPlaceholder}
                onChange={(event) => onChange({ ...value, variablesLabel: event.currentTarget.value })}
                className={barInputClass}
              />
            </div>
          </div>
          {columns.length > 0 && (
            <div className="flex flex-wrap items-center gap-1.5 pt-0.5 text-xs">
              <span className="text-muted-foreground">Variáveis da base:</span>
              {columns.slice(0, 12).map((col) => (
                <button
                  key={col}
                  type="button"
                  onClick={() => appendColumnToken(col)}
                  className="rounded-md border border-border/70 px-2 py-0.5 font-mono text-[11px] text-muted-foreground transition-colors hover:border-white/25 hover:text-foreground"
                >
                  + {col}
                </button>
              ))}
            </div>
          )}
        </div>
      )}
    </section>
  );
}
