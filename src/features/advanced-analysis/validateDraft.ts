import type { DatasetColumn, DatasetColumnStats, DatasetProfile } from './dataset';
import { isBinaryLogistic, usesTrials } from './models';
import type { AnalysisRecipe } from './recipe';
import { civilPeriod, detectSeriesTimeUnit } from './timeSeries';

export interface DraftValidationIssue {
  severity: 'error' | 'warning';
  field?: string;
  message: string;
}

export interface DraftValidationOptions {
  mustBind?: boolean;
  /** Raw unparsed input errors keyed by field (e.g. `predictor.col.cutpoints`, `series.interventions`). */
  rawErrors?: Readonly<Record<string, string>>;
}

export interface DraftValidationResult {
  issues: DraftValidationIssue[];
  canRun: boolean;
  canSaveRecipe: boolean;
  byField: Record<string, string>;
}

const NUMERIC_OUTCOME_MODELS = new Set([
  'poisson',
  'negative-binomial',
  'binomial',
  'quasi-binomial',
  'linear',
  'cox',
]);

const COUNT_OUTCOME_MODELS = new Set([
  'poisson',
  'negative-binomial',
  'binomial',
  'quasi-binomial',
]);

const NUMERIC_SUMMARY_METHODS = new Set([
  'describe',
  'kruskal',
  'mann-whitney',
  'spearman',
  'prais',
  'concentration',
  'moran',
  'loess',
]);

function colStats(profile: DatasetProfile, columnName: string): DatasetColumnStats | undefined {
  return profile.columnStats?.[columnName];
}

function hasAnyFilter(recipe: AnalysisRecipe): boolean {
  return recipe.filters.length > 0;
}

/**
 * Validates an in-progress advanced analysis recipe and dataset profile
 * synchronously so users receive immediate field-level and run-level errors
 * whenever any configuration change prevents running.
 */
export function validateAdvancedDraft(
  recipe: AnalysisRecipe,
  profile?: DatasetProfile,
  options: DraftValidationOptions = {},
): DraftValidationResult {
  const issues: DraftValidationIssue[] = [];
  const rawErrors = options.rawErrors ?? {};

  const push = (severity: 'error' | 'warning', message: string, field?: string) => {
    issues.push({ severity, field, message });
  };
  const error = (message: string, field?: string) => push('error', message, field);
  const warning = (message: string, field?: string) => push('warning', message, field);

  if (options.mustBind) {
    error('A receita foi vinculada a outra base ou aba. Confirme o vínculo com a base atual antes de analisar.', 'binding');
  }

  const columns = profile?.columns ?? [];
  const columnMap = new Map<string, DatasetColumn>(columns.map((column) => [column.name, column]));
  const hasProfile = !!profile;
  const filtered = hasAnyFilter(recipe);

  const checkExists = (name: string | undefined, field: string, label: string): DatasetColumn | undefined => {
    if (!name || !hasProfile) return undefined;
    const found = columnMap.get(name);
    if (!found) {
      error(`A coluna de ${label} “${name}” não foi encontrada na base atual.`, field);
    }
    return found;
  };

  const checkNumericColumn = (
    name: string,
    field: string,
    label: string,
    requirements: { positive?: boolean; integer?: boolean; nonNegative?: boolean; binary01?: boolean } = {},
  ) => {
    if (!profile) return;
    const col = columnMap.get(name);
    if (!col) return;
    const stats = colStats(profile, name);

    if (stats?.exact) {
      if (stats.nonMissing > 0 && stats.numericCount === 0) {
        error(`A coluna de ${label} “${name}” não contém valores numéricos válidos.`, field);
        return;
      }
      if (stats.numericCount > 0 && stats.numericCount < stats.nonMissing) {
        const msg = `A coluna de ${label} “${name}” contém valores não numéricos.`;
        if (!filtered) error(msg, field);
        else warning(`${msg} Linhas incompatíveis precisam ficar fora dos filtros.`, field);
      }
      if (requirements.binary01 && stats.numericCount > 0) {
        if (stats.binary01Count === 0) {
          error(`A coluna de ${label} “${name}” precisa conter valores 0 e 1.`, field);
        } else if (!filtered && stats.binary01Count < stats.numericCount) {
          error(`A coluna de ${label} “${name}” contém valores diferentes de 0 e 1.`, field);
        }
      }
      if (requirements.integer && stats.numericCount > 0) {
        if (stats.integerCount === 0) {
          error(`A coluna de ${label} “${name}” exige números inteiros.`, field);
        } else if (!filtered && stats.integerCount < stats.numericCount) {
          error(`A coluna de ${label} “${name}” contém valores não inteiros.`, field);
        }
      }
      if (requirements.nonNegative && stats.numericCount > 0) {
        if (stats.nonNegativeCount === 0) {
          error(`A coluna de ${label} “${name}” exige valores não negativos (≥ 0).`, field);
        } else if (!filtered && stats.nonNegativeCount < stats.numericCount) {
          error(`A coluna de ${label} “${name}” contém valores negativos.`, field);
        }
      }
      if (requirements.positive && stats.numericCount > 0) {
        if (stats.positiveCount === 0) {
          error(`A coluna de ${label} “${name}” exige valores positivos (> 0).`, field);
        } else if (!filtered && stats.positiveCount < stats.numericCount) {
          error(`A coluna de ${label} “${name}” contém valores menores ou iguais a zero.`, field);
        }
      }
      if (col.explicitKind && (col.kind === 'categorical' || col.kind === 'date')) {
        error(
          `A coluna de ${label} “${name}” foi marcada como ${col.kind === 'date' ? 'Tempo' : 'Categórica'} (não numérica) na revisão das colunas.`,
          field,
        );
      }
      return;
    }

    if (col.kind === 'categorical' || col.kind === 'date') {
      error(`A coluna de ${label} “${name}” foi identificada como não numérica.`, field);
    }
  };

  // 1. Outcome validation
  const summaryMethod = recipe.model === 'summary' ? recipe.summary?.method : undefined;
  const binarySummary = summaryMethod === 'fisher' || summaryMethod === 'chi-square';
  const binaryOutcome = isBinaryLogistic(recipe.model) || binarySummary;
  const survivalPlan = recipe.model === 'cox' ? recipe.survival : undefined;

  const table1Plan = summaryMethod === 'table1' ? recipe.summary : undefined;
  if (table1Plan) {
    if (!table1Plan.variables?.length) error('Escolha ao menos uma variável para a Tabela 1.', 'summary.variables');
    table1Plan.variables?.forEach((term) => {
      checkExists(term.name, 'summary.variables', `variável “${term.name}”`);
      if (term.name === table1Plan.group) error(`“${term.name}” é o grupo de comparação e não pode ser descrita como variável.`, 'summary.variables');
    });
    if (table1Plan.group) {
      checkExists(table1Plan.group, 'summary.group', 'grupo');
      const stats = profile ? colStats(profile, table1Plan.group) : undefined;
      if (stats?.exact && stats.distinctCount > 12) {
        error(`A Tabela 1 compara até 12 grupos; “${table1Plan.group}” tem ${stats.distinctCount}.`, 'summary.group');
      }
    }
  } else if (!recipe.outcome) {
    error(
      survivalPlan
        ? 'Selecione a coluna indicadora de evento (1) ou censura (0).'
        : 'Selecione a coluna de desfecho.',
      'outcome',
    );
  } else {
    const outcomeCol = checkExists(recipe.outcome, 'outcome', survivalPlan ? 'evento/censura' : 'desfecho');
    if (outcomeCol) {
      if (NUMERIC_OUTCOME_MODELS.has(recipe.model) || (summaryMethod && NUMERIC_SUMMARY_METHODS.has(summaryMethod))) {
        checkNumericColumn(recipe.outcome, 'outcome', survivalPlan ? 'evento/censura' : 'desfecho', {
          integer: COUNT_OUTCOME_MODELS.has(recipe.model),
          nonNegative: COUNT_OUTCOME_MODELS.has(recipe.model) || summaryMethod === 'concentration',
          positive: recipe.model === 'linear' && !!recipe.outcomeLog,
          binary01: recipe.model === 'cox',
        });
      }
      if (binaryOutcome && profile) {
        const stats = colStats(profile, recipe.outcome);
        if (recipe.eventValue !== undefined && !recipe.eventValue.trim()) {
          error('Informe uma categoria de evento não vazia ou deixe em branco para desfecho 0/1.', 'eventValue');
        }
        if (stats?.exact) {
          if (!recipe.eventValue) {
            if (stats.nonMissing > 0 && stats.binary01Count < stats.nonMissing) {
              const msg = `“${recipe.outcome}” não está codificada como 0 e 1. Informe qual categoria representa o evento.`;
              if (!filtered || stats.binary01Count === 0) error(msg, 'eventValue');
              else warning(msg, 'eventValue');
            } else if (stats.distinctCount < 2) {
              error(`O desfecho “${recipe.outcome}” tem apenas uma categoria na base.`, 'outcome');
            }
          } else if (stats.distinctCount < 2) {
            error(`O desfecho “${recipe.outcome}” precisa de duas categorias para representar evento e não evento.`, 'eventValue');
          } else if (!filtered && stats.distinctCount !== 2) {
            error(`O desfecho binário “${recipe.outcome}” tem ${stats.distinctCount} categorias; filtre ou escolha um desfecho com exatamente 2.`, 'eventValue');
          }
        } else if (!recipe.eventValue && (outcomeCol.kind === 'categorical' || outcomeCol.kind === 'date')) {
          error(`“${recipe.outcome}” parece categórica. Informe a categoria que representa o evento.`, 'eventValue');
        }
      }
    }
  }

  // 2. Trials (binomial / quasi-binomial)
  if (usesTrials(recipe.model)) {
    if (!recipe.trials) {
      error('Selecione a coluna com o total de tentativas.', 'trials');
    } else if (recipe.trials === recipe.outcome) {
      error('Total de tentativas e desfecho precisam usar colunas diferentes.', 'trials');
    } else {
      const trialsCol = checkExists(recipe.trials, 'trials', 'total de tentativas');
      if (trialsCol) checkNumericColumn(recipe.trials, 'trials', 'total de tentativas', { integer: true, positive: true });
    }
  }

  // 3. Offset (poisson / negative-binomial)
  const likelihoodCount = recipe.model === 'poisson' || recipe.model === 'negative-binomial';
  if (likelihoodCount && recipe.offset) {
    if (recipe.offset === recipe.outcome) {
      error('O denominador de exposição (offset) precisa ser diferente da coluna de desfecho.', 'offset');
    } else {
      const offsetCol = checkExists(recipe.offset, 'offset', 'offset');
      if (offsetCol) checkNumericColumn(recipe.offset, 'offset', 'offset', { positive: true });
    }
  }

  // 4. Survival (Cox / KM)
  if (survivalPlan) {
    if (!survivalPlan.time) {
      error('Selecione a coluna de tempo de seguimento.', 'survival.time');
    } else if (survivalPlan.time === recipe.outcome) {
      error('Tempo de seguimento e indicador de evento precisam usar colunas diferentes.', 'survival.time');
    } else {
      const timeCol = checkExists(survivalPlan.time, 'survival.time', 'tempo de seguimento');
      if (timeCol) checkNumericColumn(survivalPlan.time, 'survival.time', 'tempo de seguimento', { nonNegative: true });
    }
    if (!survivalPlan.origin.trim()) {
      error('Informe a origem do seguimento (ex.: data do diagnóstico).', 'survival.origin');
    }
    if (!survivalPlan.unit.trim()) {
      error('Informe a unidade de tempo do seguimento (ex.: dias).', 'survival.unit');
    }
    if (survivalPlan.group) {
      if (survivalPlan.group === recipe.outcome || survivalPlan.group === survivalPlan.time) {
        error('O grupo para Kaplan–Meier precisa ser diferente do evento e do tempo.', 'survival.group');
      } else {
        checkExists(survivalPlan.group, 'survival.group', 'grupo de sobrevivência');
      }
    }
  }

  // 5. Cluster / GEE / Mixed / HAC
  const needsCluster = recipe.variance === 'cluster' || recipe.model === 'logistic-mixed' || recipe.model === 'logistic-gee';
  if (needsCluster) {
    if (!recipe.cluster) {
      error(
        recipe.model === 'logistic-mixed'
          ? 'Selecione a coluna do grupo do intercepto aleatório.'
          : 'Selecione a coluna de agrupamento.',
        'cluster',
      );
    } else if (recipe.cluster === recipe.outcome || recipe.cluster === survivalPlan?.time) {
      error('A coluna de agrupamento deve ser diferente do desfecho e do tempo.', 'cluster');
    } else {
      const clusterCol = checkExists(recipe.cluster, 'cluster', 'agrupamento');
      if (clusterCol && profile) {
        const stats = colStats(profile, recipe.cluster);
        if (stats?.exact && stats.distinctCount < 2) {
          error(`A coluna de agrupamento “${recipe.cluster}” precisa ter pelo menos 2 grupos distintos.`, 'cluster');
        }
      }
    }
  }

  if (recipe.variance === 'hac') {
    if (!recipe.series) {
      error('Erros-padrão HAC exigem configuração de série temporal.', 'hacLag');
    }
    if (
      recipe.hacLag === undefined
      || !Number.isSafeInteger(recipe.hacLag)
      || recipe.hacLag < 1
      || recipe.hacLag > 60
    ) {
      error('Informe uma defasagem máxima HAC inteira entre 1 e 60.', 'hacLag');
    }
  }

  // 6. Fixed effects (PPML)
  if (recipe.fixedEffects) {
    const [first, second] = recipe.fixedEffects;
    if (!first) {
      error('Selecione a coluna do primeiro efeito fixo.', 'fixedEffects.0');
    } else if (first === recipe.outcome) {
      error('O efeito fixo precisa usar uma coluna diferente do desfecho.', 'fixedEffects.0');
    } else {
      checkExists(first, 'fixedEffects.0', 'primeiro efeito fixo');
    }
    if (second) {
      if (second === first) {
        error('Os dois efeitos fixos precisam usar colunas diferentes.', 'fixedEffects.1');
      } else if (second === recipe.outcome) {
        error('O segundo efeito fixo precisa usar uma coluna diferente do desfecho.', 'fixedEffects.1');
      } else {
        checkExists(second, 'fixedEffects.1', 'segundo efeito fixo');
      }
    }
    if (recipe.predictors.length === 0 && !recipe.distributedLag) {
      error('Inclua ao menos um preditor para estimar o modelo com efeitos fixos.', 'predictors');
    }
  }

  // 7. Time series
  if (recipe.series) {
    const { series } = recipe;
    if (!series.column) {
      error('Selecione a coluna de tempo da série.', 'series.column');
    } else if (series.column === recipe.outcome) {
      error('A coluna de tempo da série deve ser diferente do desfecho.', 'series.column');
    } else {
      const seriesCol = checkExists(series.column, 'series.column', 'tempo da série');
      if (seriesCol && profile) {
        const colIdx = profile.columns.findIndex((c) => c.name === series.column);
        const rawSample = colIdx >= 0 ? profile.previewRows.map((row) => row[colIdx] ?? '') : undefined;
        const detection = detectSeriesTimeUnit(series.column, rawSample, colStats(profile, series.column));
        if (detection && !detection.compatibleUnits.includes(series.unit)) {
          warning(
            `A coluna “${series.column}” apresenta formato de ${detection.unitLabel.toLowerCase()} (${detection.formatLabel}); recomenda-se alterar a Unidade de tempo para ${detection.unitLabel}.`,
            'series.column',
          );
        }
      }
    }
    if (series.group) {
      if (series.group === series.column || series.group === recipe.outcome) {
        error('O identificador da série precisa ser diferente do tempo e do desfecho.', 'series.group');
      } else {
        checkExists(series.group, 'series.group', 'identificador da série');
      }
    }
    if (series.origin !== undefined && series.origin.trim() !== '') {
      try {
        civilPeriod(series.origin, series.unit);
      } catch (err) {
        error(err instanceof Error ? err.message : 'Origem temporal inválida.', 'series.origin');
      }
    }
    if (rawErrors['series.interventions']) {
      error(rawErrors['series.interventions'], 'series.interventions');
    } else {
      try {
        const breaks = series.interventions.map((date) => civilPeriod(date, series.unit));
        if (breaks.some((period, i) => i > 0 && period <= breaks[i - 1])) {
          error('Informe as intervenções em ordem cronológica e sem repetir períodos.', 'series.interventions');
        }
      } catch (err) {
        error(err instanceof Error ? err.message : 'Data de intervenção inválida.', 'series.interventions');
      }
    }
    if (series.season) {
      const { period, harmonics } = series.season;
      if (
        !Number.isFinite(period)
        || period <= 0
        || !Number.isSafeInteger(harmonics)
        || harmonics < 1
        || harmonics > 8
        || period <= 2 * harmonics
      ) {
        error('A sazonalidade requer 1 a 8 harmônicos e um ciclo maior que 2 vezes o número de harmônicos.', 'series.season');
      }
    }
  }

  // 8. Distributed lag (DLNM)
  const lagColumnsSet = new Set<string>();
  if (recipe.distributedLag) {
    const dlnm = recipe.distributedLag;
    const cols = dlnm.columns.map((col) => col.trim()).filter(Boolean);
    if (rawErrors['dlnm.columns']) {
      error(rawErrors['dlnm.columns'], 'dlnm.columns');
    } else if (cols.length < 3 || cols.length > 31 || new Set(cols).size !== cols.length) {
      error('Informe de 3 a 31 colunas distintas de exposição em ordem, da defasagem 0 à última.', 'dlnm.columns');
    } else {
      cols.forEach((col) => {
        lagColumnsSet.add(col);
        const found = checkExists(col, 'dlnm.columns', 'exposição em defasagem');
        if (found) checkNumericColumn(col, 'dlnm.columns', 'exposição em defasagem');
        if (col === recipe.outcome) {
          error(`A coluna de defasagem “${col}” não pode ser igual ao desfecho.`, 'dlnm.columns');
        }
      });
    }

    if (rawErrors['dlnm.exposureKnots']) {
      error(rawErrors['dlnm.exposureKnots'], 'dlnm.exposureKnots');
    } else if (dlnm.exposureKnots !== 'quantiles') {
      const knots = dlnm.exposureKnots;
      if (
        knots.length < 3
        || knots.length > 6
        || knots.some((k, i) => !Number.isFinite(k) || (i > 0 && k <= knots[i - 1]))
      ) {
        error('Os nós da exposição exigem 3 a 6 números em ordem crescente (ou deixe em branco para quantis).', 'dlnm.exposureKnots');
      }
    }

    if (rawErrors['dlnm.lagKnots']) {
      error(rawErrors['dlnm.lagKnots'], 'dlnm.lagKnots');
    } else {
      const lKnots = dlnm.lagKnots;
      if (
        lKnots.length < 3
        || lKnots.length > 6
        || lKnots.some((k, i) => !Number.isFinite(k) || (i > 0 && k <= lKnots[i - 1]))
        || (cols.length >= 3 && (lKnots[0] !== 0 || lKnots.at(-1) !== cols.length - 1))
      ) {
        error(
          cols.length >= 3
            ? `Os nós de defasagem devem ser 3 a 6 números crescentes começando em 0 e terminando em ${cols.length - 1}.`
            : 'Os nós de defasagem exigem 3 a 6 números crescentes começando em 0.',
          'dlnm.lagKnots',
        );
      }
    }

    if (
      (dlnm.reference !== 'median' && !Number.isFinite(dlnm.reference))
      || (dlnm.contrast !== 'p90' && !Number.isFinite(dlnm.contrast))
      || (typeof dlnm.reference === 'number' && typeof dlnm.contrast === 'number' && dlnm.reference === dlnm.contrast)
    ) {
      error('Informe valores válidos e distintos para referência e contraste do DLNM.', 'dlnm.contrast');
    }
  }

  // 9. Predictors & Interactions
  if (recipe.model !== 'summary') {
    const seenPredictors = new Set<string>();
    const fixedSet = new Set(recipe.fixedEffects?.filter(Boolean) ?? []);

    for (const term of recipe.predictors) {
      const fieldPrefix = `predictor.${term.column}`;
      if (seenPredictors.has(term.column)) {
        error(`O preditor “${term.column}” foi adicionado mais de uma vez.`, fieldPrefix);
      }
      seenPredictors.add(term.column);

      if (term.column === recipe.outcome) {
        error(`“${term.column}” também está selecionada como desfecho. Remova ou escolha outro desfecho.`, fieldPrefix);
      }
      if (survivalPlan?.time && term.column === survivalPlan.time) {
        error(`“${term.column}” já é o tempo de seguimento e não pode entrar como preditor.`, fieldPrefix);
      }
      if (lagColumnsSet.has(term.column)) {
        error(`“${term.column}” já participa das defasagens (DLNM).`, fieldPrefix);
      }
      if (fixedSet.has(term.column)) {
        error(`“${term.column}” está nos efeitos fixos e não varia dentro dos próprios efeitos fixos.`, fieldPrefix);
      }

      const col = checkExists(term.column, fieldPrefix, 'preditor');
      if (term.kind === 'numeric') {
        if (col) checkNumericColumn(term.column, fieldPrefix, 'preditor', { positive: term.transform === 'log' });
        if (term.scale !== undefined && (!Number.isFinite(term.scale) || term.scale <= 0)) {
          error('O divisor de unidade deve ser um número positivo (> 0).', `${fieldPrefix}.scale`);
        }
        if (term.spline) {
          if (rawErrors[`${fieldPrefix}.splineKnots`]) {
            error(rawErrors[`${fieldPrefix}.splineKnots`], `${fieldPrefix}.splineKnots`);
          } else {
            const { knots } = term.spline;
            if (
              knots.length < 3
              || knots.length > 7
              || knots.some((value, i) => !Number.isFinite(value) || (i > 0 && value <= knots[i - 1]))
            ) {
              error('A spline requer de 3 a 7 nós numéricos em ordem crescente.', `${fieldPrefix}.splineKnots`);
            } else if (profile && col) {
              const stats = colStats(profile, term.column);
              if (stats?.exact && stats.min !== undefined && stats.max !== undefined) {
                if (knots.at(-1)! < stats.min || knots[0] > stats.max) {
                  error(`Os nós da spline precisam estar dentro do intervalo observado (${stats.min} a ${stats.max}).`, `${fieldPrefix}.splineKnots`);
                } else if (!filtered && (knots[0] < stats.min || knots.at(-1)! > stats.max)) {
                  error(`Os nós (${knots.join('; ')}) ultrapassam o intervalo observado (${stats.min} a ${stats.max}).`, `${fieldPrefix}.splineKnots`);
                }
              }
            }
          }
          if (!Number.isFinite(term.spline.reference)) {
            error('Informe um valor numérico de referência para a curva da spline.', `${fieldPrefix}.splineRef`);
          } else if (profile && col) {
            const stats = colStats(profile, term.column);
            if (stats?.exact && !filtered && stats.min !== undefined && stats.max !== undefined) {
              if (term.spline.reference < stats.min || term.spline.reference > stats.max) {
                error(`O valor de referência (${term.spline.reference}) deve estar entre ${stats.min} e ${stats.max}.`, `${fieldPrefix}.splineRef`);
              }
            }
          }
        }
      } else {
        if (rawErrors[`${fieldPrefix}.cutpoints`]) {
          error(rawErrors[`${fieldPrefix}.cutpoints`], `${fieldPrefix}.cutpoints`);
        } else if (term.cutpoints) {
          if (
            !term.cutpoints.length
            || term.cutpoints.some((edge, i) => !Number.isFinite(edge) || (i > 0 && edge <= term.cutpoints![i - 1]))
          ) {
            error('Informe limites numéricos crescentes separados por ponto e vírgula.', `${fieldPrefix}.cutpoints`);
          } else if (col) {
            checkNumericColumn(term.column, `${fieldPrefix}.cutpoints`, 'faixa numérica');
          }
        }
        if (term.prefix !== undefined && (!Number.isInteger(term.prefix) || term.prefix < 1 || term.prefix > 32)) {
          error('O agrupamento por prefixo exige um número inteiro entre 1 e 32.', `${fieldPrefix}.prefix`);
        }
        if (!term.cutpoints && !term.prefix && profile && col) {
          const stats = colStats(profile, term.column);
          if (stats?.exact && stats.distinctCount < 2) {
            error(`“${term.column}” possui apenas uma categoria e não pode entrar como variável categórica.`, fieldPrefix);
          }
        }
      }
    }

    const seenPairs = new Set<string>();
    recipe.interactions.forEach(([first, second], index) => {
      const interactionField = `interaction.${index}`;
      if (!first || !second) {
        error('Selecione as duas variáveis da interação ou remova-a.', interactionField);
        return;
      }
      if (first === second) {
        error('Escolha duas variáveis diferentes para formar a interação.', interactionField);
        return;
      }
      const predA = recipe.predictors.find((term) => term.column === first);
      const predB = recipe.predictors.find((term) => term.column === second);
      if (!predA || !predB) {
        error('Os dois termos da interação precisam estar na lista de preditores.', interactionField);
        return;
      }
      if (predA.spline || predB.spline) {
        error('Interações não podem usar variáveis modeladas com spline.', interactionField);
        return;
      }
      const pairKey = JSON.stringify([first, second].sort());
      if (seenPairs.has(pairKey)) {
        error(`A interação ${first} × ${second} está duplicada.`, interactionField);
        return;
      }
      seenPairs.add(pairKey);

      const overrideKinds = recipe.interactionKinds?.[index];
      if (overrideKinds) {
        ([
          [first, overrideKinds[0], predA],
          [second, overrideKinds[1], predB],
        ] as const).forEach(([colName, mode, pred]) => {
          if (mode === pred.kind) return;
          if (mode === 'numeric') {
            checkNumericColumn(colName, interactionField, `interação (${colName} numérica)`);
          } else if (profile) {
            const stats = colStats(profile, colName);
            if (stats?.exact && stats.distinctCount < 2) {
              error(`“${colName}” possui apenas uma categoria e não pode entrar como categórica na interação.`, interactionField);
            }
          }
        });
      }
    });
  }

  // 10. Summary methods
  if (recipe.model === 'summary' && recipe.summary) {
    const plan = recipe.summary;
    const method = plan.method;

    if ((method === 'fisher' || method === 'chi-square' || method === 'kruskal' || method === 'mann-whitney'
      || method === 'moran' || method === 'loess' || method === 'propensity') && !plan.group?.trim()) {
      error(
        method === 'propensity'
          ? 'Selecione a coluna com o código do hospital.'
          : method === 'loess' || method === 'moran'
          ? 'Selecione a coluna identificadora da unidade.'
          : 'Selecione a coluna de grupo para dividir as observações.',
        'summary.group',
      );
    } else if (plan.group) {
      const groupCol = checkExists(plan.group, 'summary.group', 'grupo');
      if (groupCol && profile && (method === 'mann-whitney' || method === 'fisher')) {
        const stats = colStats(profile, plan.group);
        if (stats?.exact) {
          if (stats.distinctCount < 2) {
            error(`A coluna “${plan.group}” precisa ter 2 grupos distintos (encontrado: ${stats.distinctCount}).`, 'summary.group');
          } else if (!filtered && stats.distinctCount !== 2) {
            error(`${method === 'fisher' ? 'Fisher 2 × 2' : 'Mann–Whitney'} exige exatamente 2 grupos em “${plan.group}” (encontrados: ${stats.distinctCount}).`, 'summary.group');
          }
        }
      }
    }

    if ((method === 'prais' || method === 'spearman' || method === 'loess' || method === 'propensity') && !plan.x?.trim()) {
      error(
        method === 'prais'
          ? 'Selecione a coluna do ano.'
          : method === 'propensity'
          ? 'Selecione a coluna de exposição hospitalar (0/1).'
          : 'Selecione a variável explicativa.',
        'summary.x',
      );
    } else if (plan.x) {
      const xCol = checkExists(plan.x, 'summary.x', 'variável explicativa');
      if (xCol) {
        checkNumericColumn(plan.x, 'summary.x', method === 'prais' ? 'ano' : 'variável explicativa', {
          binary01: method === 'propensity',
        });
      }
    }

    if (plan.denominator) {
      if (plan.denominator === recipe.outcome) {
        error('O denominador da taxa deve ser uma coluna diferente do desfecho.', 'summary.denominator');
      } else {
        const denomCol = checkExists(plan.denominator, 'summary.denominator', 'denominador');
        if (denomCol) checkNumericColumn(plan.denominator, 'summary.denominator', 'denominador', { positive: true });
      }
    }

    if (plan.multiplier !== undefined && (!plan.denominator || !Number.isFinite(plan.multiplier) || plan.multiplier <= 0)) {
      error('Informe um multiplicador positivo e um denominador para a taxa.', 'summary.multiplier');
    }

    if (method === 'propensity') {
      if (plan.group && plan.x && plan.group === plan.x) {
        error('Código do hospital e exposição precisam usar colunas diferentes.', 'summary.x');
      }
      if (!plan.baseline?.length) {
        error('Adicione pelo menos uma covariável pré-exposição para o pareamento.', 'summary.baseline');
      } else {
        plan.baseline.forEach((term) => {
          const bCol = checkExists(term.name, 'summary.baseline', 'covariável pré-exposição');
          if (bCol) checkNumericColumn(term.name, 'summary.baseline', `covariável “${term.name}”`, { binary01: term.kind === 'binary' });
          if (term.name === recipe.outcome) {
            error(`A covariável “${term.name}” não pode ser a mesma coluna do desfecho.`, 'summary.baseline');
          }
          if (term.name === plan.group || term.name === plan.x) {
            error(`A covariável “${term.name}” precisa ser diferente do hospital e da exposição.`, 'summary.baseline');
          }
        });
      }
      if (recipe.outcome && (plan.group === recipe.outcome || plan.x === recipe.outcome)) {
        error('O desfecho precisa estar separado do código do hospital e da exposição.', 'outcome');
      }
    }

    if (method === 'moran') {
      if (!plan.adjacency) {
        error('Carregue o arquivo JSON de vizinhança espacial.', 'summary.adjacency');
      }
      if (
        typeof plan.permutations !== 'number'
        || !Number.isSafeInteger(plan.permutations)
        || plan.permutations < 0
        || plan.permutations > 9999
      ) {
        error('Informe entre 0 e 9.999 permutações.', 'summary.permutations');
      }
      if (
        typeof plan.seed !== 'number'
        || !Number.isSafeInteger(plan.seed)
        || plan.seed < 0
        || plan.seed > 2 ** 32 - 1
      ) {
        error('Informe uma semente numérica inteira válida (≥ 0).', 'summary.seed');
      }
    }

    if (method === 'loess') {
      if (!plan.time?.trim()) {
        error('Selecione a coluna do ano da observação.', 'summary.time');
      } else {
        const tCol = checkExists(plan.time, 'summary.time', 'ano');
        if (tCol) checkNumericColumn(plan.time, 'summary.time', 'ano');
      }
      if (plan.anchorYear === undefined || !Number.isSafeInteger(plan.anchorYear)) {
        error('Informe o ano de referência (inteiro).', 'summary.anchorYear');
      }
      if (!plan.target?.trim()) {
        error('Informe o código da unidade de referência.', 'summary.target');
      }
      if (plan.span === undefined || !Number.isFinite(plan.span) || plan.span < 0.3 || plan.span > 1) {
        error('A fração de vizinhos do LOESS deve ficar entre 0,3 e 1.', 'summary.span');
      }
      if (
        plan.replicates === undefined
        || !Number.isInteger(plan.replicates)
        || plan.replicates < 199
        || plan.replicates > 1999
      ) {
        error('O bootstrap do LOESS exige entre 199 e 1.999 reamostragens.', 'summary.replicates');
      }
      if (
        typeof plan.seed !== 'number'
        || !Number.isSafeInteger(plan.seed)
        || plan.seed < 0
        || plan.seed > 2 ** 32 - 1
      ) {
        error('Informe uma semente numérica inteira válida (≥ 0).', 'summary.seed');
      }
    }
  }

  // 11. Filters
  recipe.filters.forEach((filter, index) => {
    const filterField = `filter.${index}`;
    if (!filter.column) {
      error('Escolha a coluna do filtro ou remova o filtro.', filterField);
      return;
    }
    checkExists(filter.column, filterField, 'filtro');
    if (recipe.summary?.method === 'propensity' && filter.column === recipe.outcome) {
      error('O pareamento por propensão exige filtros independentes do desfecho.', filterField);
    }
    if ('oneOf' in filter) {
      if (!filter.oneOf.length || new Set(filter.oneOf).size !== filter.oneOf.length) {
        error('Informe valores distintos separados por ponto e vírgula para o filtro.', filterField);
      }
    } else if (!('equals' in filter)) {
      const limit = 'greaterThan' in filter
        ? filter.greaterThan
        : 'atLeast' in filter
        ? filter.atLeast
        : filter.atMost;
      if (!Number.isFinite(limit)) {
        error('Informe um limite numérico válido para o filtro.', filterField);
      }
    }
  });

  // 12. Descriptive figure columns
  if (recipe.figures) {
    if (recipe.figures.group) checkExists(recipe.figures.group, 'figures.group', 'grupo dos gráficos');
    if (recipe.figures.x) checkExists(recipe.figures.x, 'figures.x', 'exposição do gráfico');
    if (recipe.figures.time) checkExists(recipe.figures.time, 'figures.time', 'período dos gráficos');
  }

  const byField: Record<string, string> = Object.create(null);
  for (const item of issues) {
    if (item.severity === 'error' && item.field && !byField[item.field]) {
      byField[item.field] = item.message;
    }
  }

  const hasErrors = issues.some((item) => item.severity === 'error');
  return {
    issues,
    canRun: !!profile && !hasErrors,
    canSaveRecipe: !!profile && !hasErrors,
    byField,
  };
}

