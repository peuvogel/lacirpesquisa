import { useId } from 'react';
import { Info } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import type { DatasetColumn } from '@/features/advanced-analysis/dataset';
import { isBinaryLogistic, usesTrials } from '@/features/advanced-analysis/models';
import type { AnalysisRecipe } from '@/features/advanced-analysis/recipe';
import { ModeChoiceCard } from '@/features/tests/shared/ModeChoiceCard';
import { ColumnSelect, inputStyle, AnalysisField } from '../components/formControls';
import {
  presetsToModeOptions,
  type AdvancedPresetDefinition,
} from './advancedPresets';

function PresetDetailPopover({ preset }: { preset: AdvancedPresetDefinition }) {
  const titleId = useId();
  return (
    <Popover>
      <PopoverTrigger asChild>
        <button
          type="button"
          className="inline-flex size-6 shrink-0 items-center justify-center rounded-full text-muted-foreground transition-colors hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          aria-label={`Informações detalhadas sobre ${preset.title}`}
        >
          <Info className="size-3.5" aria-hidden />
        </button>
      </PopoverTrigger>
      <PopoverContent
        align="start"
        aria-labelledby={titleId}
        className="max-h-[75vh] w-[min(92vw,36rem)] max-w-[calc(100vw-2rem)] space-y-2.5 overflow-y-auto bg-[var(--color-elevated)]"
      >
        <div className="space-y-1">
          <p id={titleId} className="text-sm font-semibold text-foreground">{preset.title}</p>
          <p className="font-mono text-[11px] font-medium text-accent">{preset.badge}</p>
          <p className="text-xs leading-relaxed text-muted-foreground">{preset.summary}</p>
        </div>

        <div className="space-y-2 text-xs leading-relaxed">
          <div className="rounded-md border border-border/70 bg-background/50 p-2.5">
            <p className="font-semibold text-emerald-400">Quando usar</p>
            <p className="mt-1 text-muted-foreground">{preset.guide.whenToUse}</p>
          </div>
          <div className="rounded-md border border-border/70 bg-background/50 p-2.5">
            <p className="font-semibold text-amber-400">Quando NÃO usar (contraindicações)</p>
            <p className="mt-1 text-muted-foreground">{preset.guide.whenNotToUse}</p>
          </div>
          <div className="rounded-md border border-border/70 bg-background/50 p-2.5">
            <p className="font-semibold text-foreground">Contexto Epidemiologia e DATASUS</p>
            <p className="mt-1 text-muted-foreground">{preset.guide.datasusContext}</p>
          </div>
          <div className="rounded-md border border-border/70 bg-background/50 p-2.5">
            <p className="font-semibold text-foreground">Minúcias técnicas configuradas</p>
            <p className="mt-1 text-muted-foreground">{preset.guide.technicalDetails}</p>
          </div>
          <div className="rounded-md border border-border/70 bg-background/50 p-2.5">
            <p className="font-semibold text-foreground">Armadilhas e pressupostos</p>
            <p className="mt-1 text-muted-foreground">{preset.guide.pitfalls}</p>
          </div>
          <p className="pt-0.5 text-foreground">
            <span className="font-semibold">Exemplo prático: </span>
            {preset.guide.example}
          </p>
        </div>
      </PopoverContent>
    </Popover>
  );
}

export interface PresetModePanelProps {
  presets: readonly AdvancedPresetDefinition[];
  activePresetId: string;
  columns: DatasetColumn[];
  recipe: AnalysisRecipe;
  errors: Readonly<Record<string, string>>;
  onSelectPreset: (preset: AdvancedPresetDefinition) => void;
  onChangeRecipe: (next: AnalysisRecipe) => void;
  onSwitchToManual: () => void;
}

/**
 * Guided preset selector positioned right below "Pergunta de pesquisa".
 * Renders an `ModeChoiceCard` pill strip + a dark `idade · Ajuste`-style card
 * with exhaustive epidemiology/DATASUS `(i)` documentation and essential column bindings.
 */
export function PresetModePanel({
  presets,
  activePresetId,
  columns,
  recipe,
  errors,
  onSelectPreset,
  onChangeRecipe,
  onSwitchToManual,
}: PresetModePanelProps) {
  const activePreset = presets.find((p) => p.id === activePresetId) ?? presets[0];
  if (!activePreset) return null;

  const modeOptions = presetsToModeOptions(presets);
  const summary = recipe.model === 'summary' ? recipe.summary : undefined;
  const survival = recipe.model === 'cox' ? recipe.survival : undefined;
  const likelihoodCount = recipe.model === 'poisson' || recipe.model === 'negative-binomial';
  const needsCluster =
    recipe.variance === 'cluster' || recipe.model === 'logistic-gee' || recipe.model === 'logistic-mixed';
  const hasColumnError = Object.keys(errors).length > 0;
  const change = (patch: Partial<AnalysisRecipe>) => onChangeRecipe({ ...recipe, ...patch });

  return (
    <div className="lacir-field-enter space-y-3" data-lacir-preset-panel="">
      <ModeChoiceCard
        groupLabel="Preset epidemiológico"
        options={modeOptions}
        value={activePreset.id}
        onChange={(nextId) => {
          const picked = presets.find((p) => p.id === nextId);
          if (picked) onSelectPreset(picked);
        }}
      />

      <div className="lacir-field-enter space-y-3 border-l-2 border-accent/50 pl-4 py-1.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-1.5">
            <strong className="text-sm font-semibold text-foreground">{activePreset.title}</strong>
            <span className="text-xs font-medium text-accent">· {activePreset.badge}</span>
            <PresetDetailPopover preset={activePreset} />
          </div>
          <Button type="button" variant="ghost" size="sm" onClick={onSwitchToManual}>
            Ajustar no manual
          </Button>
        </div>

        <p className="text-xs leading-relaxed text-muted-foreground">{activePreset.summary}</p>

        <div className="grid gap-2 sm:grid-cols-2">
          <div className="rounded-md border border-border/70 bg-background/40 px-3 py-2 text-xs">
            <p className="font-semibold text-emerald-400">Quando usar</p>
            <p className="mt-1 line-clamp-3 leading-relaxed text-muted-foreground">
              {activePreset.guide.whenToUse}
            </p>
          </div>
          <div className="rounded-md border border-border/70 bg-background/40 px-3 py-2 text-xs">
            <p className="font-semibold text-amber-400">Quando NÃO usar</p>
            <p className="mt-1 line-clamp-3 leading-relaxed text-muted-foreground">
              {activePreset.guide.whenNotToUse}
            </p>
          </div>
        </div>

        {recipe.predictors.length > 0 && recipe.model !== 'summary' && (
          <div className="flex flex-wrap items-center gap-1.5" aria-label="Preditores configurados pelo preset">
            {recipe.predictors.map((term, index) => {
              const role = term.role ?? (index === 0 ? 'exposure' : 'adjustment');
              const modifier = term.spline
                ? `spline (${term.spline.knots.join('; ')})`
                : term.scale
                  ? `÷ ${term.scale}`
                  : term.transform === 'log'
                    ? 'log'
                    : term.kind === 'categorical'
                      ? 'categórica'
                      : 'numérica';
              return (
                <span
                  key={term.column}
                  className="inline-flex items-center gap-1 rounded-full border border-border bg-background/60 px-2.5 py-0.5 text-[11px] text-foreground"
                >
                  <strong>{term.column}</strong>
                  <span className="text-muted-foreground">
                    · {role === 'exposure' ? 'Exposição' : 'Ajuste'} · {modifier}
                  </span>
                </span>
              );
            })}
          </div>
        )}

        <details open={hasColumnError || undefined} className="rounded-md border border-border/60 bg-background/25 px-3 py-2">
          <summary className="cursor-pointer text-xs font-medium text-foreground">
            {hasColumnError
              ? 'Complete ou ajuste as colunas exigidas pelo preset'
              : 'Colunas vinculadas automaticamente (clique para revisar ou trocar)'}
          </summary>
          <div className="mt-3 grid gap-3 sm:grid-cols-2">
            <ColumnSelect
              label={survival ? 'Indicador de evento (1) ou censura (0)' : 'Desfecho'}
              columns={columns}
              value={recipe.outcome}
              error={errors.outcome}
              onChange={(outcome) => change({ outcome })}
            />
            {(isBinaryLogistic(recipe.model) || summary?.method === 'fisher' || summary?.method === 'chi-square') && (
              <AnalysisField label="Categoria do evento" error={errors.eventValue}>
                <input
                  className={inputStyle}
                  value={recipe.eventValue ?? ''}
                  placeholder="1 para desfecho 0/1"
                  onChange={(e) => change({ eventValue: e.currentTarget.value || undefined })}
                />
              </AnalysisField>
            )}
            {survival && (
              <>
                <ColumnSelect
                  label="Tempo de seguimento"
                  columns={columns}
                  value={survival.time}
                  error={errors['survival.time']}
                  onChange={(time) => change({ survival: { ...survival, time } })}
                />
                <ColumnSelect
                  label="Grupo para Kaplan–Meier e log-rank (opcional)"
                  columns={columns}
                  value={survival.group}
                  error={errors['survival.group']}
                  onChange={(group) => change({ survival: { ...survival, group: group || undefined } })}
                />
              </>
            )}
            {likelihoodCount && (
              <ColumnSelect
                label="Denominador de exposição (offset log)"
                columns={columns}
                value={recipe.offset}
                error={errors.offset}
                onChange={(offset) => change({ offset: offset || undefined })}
              />
            )}
            {usesTrials(recipe.model) && (
              <ColumnSelect
                label="Total de tentativas"
                columns={columns}
                value={recipe.trials}
                error={errors.trials}
                onChange={(trials) => change({ trials: trials || undefined })}
              />
            )}
            {needsCluster && (
              <ColumnSelect
                label={recipe.model === 'logistic-mixed' ? 'Grupo do intercepto aleatório' : 'Coluna de agrupamento'}
                columns={columns}
                value={recipe.cluster}
                error={errors.cluster}
                onChange={(cluster) => change({ cluster: cluster || undefined })}
              />
            )}
            {recipe.series && (
              <>
                <ColumnSelect
                  label="Coluna de tempo"
                  columns={columns}
                  value={recipe.series.column}
                  error={errors['series.column']}
                  onChange={(column) => change({ series: { ...recipe.series!, column } })}
                />
                <AnalysisField
                  label="Intervenções em ordem cronológica, separadas por vírgula"
                  error={errors['series.interventions']}
                >
                  <input
                    className={inputStyle}
                    value={recipe.series.interventions.join(', ')}
                    placeholder="Ex.: 2020-03, 2022-01"
                    onChange={(e) => {
                      const interventions = e.currentTarget.value
                        .split(',')
                        .map((item) => item.trim())
                        .filter(Boolean);
                      change({ series: { ...recipe.series!, interventions } });
                    }}
                  />
                </AnalysisField>
              </>
            )}
            {recipe.fixedEffects && (
              <>
                <ColumnSelect
                  label="Primeiro efeito fixo"
                  columns={columns}
                  value={recipe.fixedEffects[0]}
                  error={errors['fixedEffects.0']}
                  onChange={(val) => change({ fixedEffects: [val, ...recipe.fixedEffects!.slice(1)] })}
                />
                <ColumnSelect
                  label="Segundo efeito fixo (opcional)"
                  columns={columns}
                  value={recipe.fixedEffects[1]}
                  error={errors['fixedEffects.1']}
                  onChange={(val) =>
                    change({
                      fixedEffects: val ? [recipe.fixedEffects![0], val] : [recipe.fixedEffects![0]],
                    })
                  }
                />
              </>
            )}
            {summary && (
              <>
                <ColumnSelect
                  label={
                    summary.method === 'propensity'
                      ? 'Código do hospital'
                      : ['loess', 'moran', 'concentration'].includes(summary.method)
                        ? 'Identificador da unidade'
                        : 'Grupo ou série'
                  }
                  columns={columns}
                  value={summary.group}
                  error={errors['summary.group']}
                  onChange={(group) => change({ summary: { ...summary, group: group || undefined } })}
                />
                {['prais', 'spearman', 'loess', 'propensity'].includes(summary.method) && (
                  <ColumnSelect
                    label={
                      summary.method === 'prais'
                        ? 'Ano'
                        : summary.method === 'propensity'
                          ? 'Exposição hospitalar (0/1)'
                          : 'Variável explicativa'
                    }
                    columns={columns}
                    value={summary.x}
                    error={errors['summary.x']}
                    onChange={(x) => change({ summary: { ...summary, x: x || undefined } })}
                  />
                )}
                {['describe', 'prais'].includes(summary.method) && (
                  <ColumnSelect
                    label="Denominador da taxa (opcional)"
                    columns={columns}
                    value={summary.denominator}
                    error={errors['summary.denominator']}
                    onChange={(denominator) =>
                      change({
                        summary: {
                          ...summary,
                          denominator: denominator || undefined,
                          multiplier: denominator ? summary.multiplier ?? 100000 : undefined,
                        },
                      })
                    }
                  />
                )}
                {summary.method === 'loess' && (
                  <AnalysisField label="Código da unidade de referência" error={errors['summary.target']}>
                    <input
                      className={inputStyle}
                      value={summary.target ?? ''}
                      placeholder="Ex.: Brasil, BRA ou código IBGE"
                      onChange={(e) =>
                        change({ summary: { ...summary, target: e.currentTarget.value || undefined } })
                      }
                    />
                  </AnalysisField>
                )}
              </>
            )}
          </div>
        </details>
      </div>
    </div>
  );
}
