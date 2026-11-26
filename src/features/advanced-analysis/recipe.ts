import type { FigureDataset } from '@/shared/charts/descriptiveChart';
import type { CollectionMetadata } from '@/features/variables/types';
import type { StatisticalFigure } from '@/shared/charts/statisticalFigures';
import type { FigurePlan } from './figures';
import { encodeBinaryOutcome } from './binaryOutcome';
import { categoricalCell, isMissing, numericCell, type DatasetColumn, type DatasetTable } from './dataset';
import { isBinaryLogistic, MODEL_LABELS, usesTrials, type GeeCorrelation, type GlmInput, type GlmResult, type LinearResult, type ModelId, type Variance } from './models';
import type { JoinAudit } from './join';
import type { EnvironmentalAudit } from './environment';
import { buildSeriesDesign, civilPeriod, seriesTerms, type SeriesDiagnostics, type SeriesPlan } from './timeSeries';
import { restrictedCubic, type CompiledSpline, type SplineCurve, type SplinePlan } from './spline';
import type { SurvivalPlan, SurvivalResult } from './survival';
import { buildDistributedLag, type DistributedLagFit, type DistributedLagPlan } from './distributedLag';
import { passesFilter, type RowFilter } from './rowFilter';
import type { SummaryPlan, SummaryResult } from './summary';
import { validateSpatialAdjacency, type SpatialAdjacency } from './spatial';

export interface Predictor {
  column: string;
  kind: 'numeric' | 'categorical';
  role?: 'exposure' | 'adjustment';
  reference?: string;
  prefix?: number;
  scale?: number;
  transform?: 'log';
  cutpoints?: number[];
  spline?: SplinePlan;
}

export interface AnalysisRecipe {
  version: 1;
  alpha?: number;
  fingerprint: string;
  sheet?: string;
  studyId?: string;
  question: string;
  model: ModelId;
  outcome: string;
  outcomeLog?: boolean;
  eventValue?: string;
  figures?: FigurePlan;
  summary?: SummaryPlan;
  predictors: Predictor[];
  offset?: string;
  trials?: string;
  cluster?: string;
  geeCorrelation?: GeeCorrelation;
  survival?: SurvivalPlan;
  distributedLag?: DistributedLagPlan;
  series?: SeriesPlan;
  hacLag?: number;
  fixedEffects?: string[];
  completeStrata?: boolean;
  variance: Variance;
  interactions: [string, string][];
  /** Optional per-interaction variable measurement overrides (`numeric` vs `categorical`) for each pair. */
  interactionKinds?: [Predictor['kind'], Predictor['kind']][];
  filters: RowFilter[];
}

export interface CohortSummary {
  imported: number;
  empty: number;
  filtered: number;
  missing: number;
  analyzed: number;
  events: number | null;
  excludedFixedEffects?: number;
  excludedWithStrata?: number;
  incompleteStrata?: number;
  excludedSpatial?: number;
  excludedMatching?: number;
  /**
   * Atrição registrada na ordem de aplicação: cada linha excluída conta no primeiro filtro que reprova
   * (índice de `recipe.filters`) ou na primeira variável necessária sem informação.
   */
  attrition?: { filters: number[]; missing: Array<{ column: string; excluded: number }> };
}

export interface AnalysisRun {
  version: 1;
  engine: string;
  executedAt: string;
  dataName: string;
  formula: string;
  missingPolicy: 'complete-cases';
  join?: JoinAudit;
  environment?: EnvironmentalAudit;
  references: Record<string, string>;
  recipe: AnalysisRecipe;
  cohort: CohortSummary;
  result: GlmResult | SurvivalResult | LinearResult | SummaryResult;
  series?: SeriesDiagnostics;
  splines?: SplineCurve[];
  distributedLag?: DistributedLagFit;
  figures?: StatisticalFigure[];
  figureData?: FigureDataset;
  /** Proveniência da coleta LACIR quando a planilha veio do Coletor de variáveis. */
  collection?: CollectionMetadata;
}

export interface NamedAnalysis {
  label: string;
  recipe: AnalysisRecipe;
}

/**
 * Remaps every column-name reference inside an `AnalysisRecipe` according to
 * `renameMap` (old header -> new header). Returns the original `recipe`
 * reference untouched when no referenced column changes.
 */
export function remapRecipeColumns(
  recipe: AnalysisRecipe,
  renameMap: ReadonlyMap<string, string>,
): AnalysisRecipe {
  if (!renameMap.size) return recipe;
  let changed = false;
  const mapCol = (name: string): string => {
    const mapped = renameMap.get(name);
    if (mapped !== undefined && mapped !== name) {
      changed = true;
      return mapped;
    }
    return name;
  };
  const mapOpt = (name: string | undefined): string | undefined => (
    name === undefined ? undefined : mapCol(name)
  );

  const next: AnalysisRecipe = {
    ...recipe,
    outcome: mapCol(recipe.outcome),
    offset: mapOpt(recipe.offset),
    trials: mapOpt(recipe.trials),
    cluster: mapOpt(recipe.cluster),
    fixedEffects: recipe.fixedEffects?.map(mapCol),
    survival: recipe.survival
      ? { ...recipe.survival, time: mapCol(recipe.survival.time), group: mapOpt(recipe.survival.group) }
      : undefined,
    series: recipe.series
      ? { ...recipe.series, column: mapCol(recipe.series.column), group: mapOpt(recipe.series.group) }
      : undefined,
    distributedLag: recipe.distributedLag
      ? { ...recipe.distributedLag, columns: recipe.distributedLag.columns.map(mapCol) }
      : undefined,
    predictors: recipe.predictors.map((term) => ({ ...term, column: mapCol(term.column) })),
    interactions: recipe.interactions.map(([first, second]) => [mapCol(first), mapCol(second)] as [string, string]),
    filters: recipe.filters.map((filter) => ({ ...filter, column: mapCol(filter.column) })),
    figures: recipe.figures
      ? {
        ...recipe.figures,
        group: mapOpt(recipe.figures.group),
        x: mapOpt(recipe.figures.x),
        time: mapOpt(recipe.figures.time),
      }
      : undefined,
    summary: recipe.summary
      ? {
        ...recipe.summary,
        group: mapOpt(recipe.summary.group),
        x: mapOpt(recipe.summary.x),
        denominator: mapOpt(recipe.summary.denominator),
        time: mapOpt(recipe.summary.time),
        ...(recipe.summary.baseline
          ? { baseline: recipe.summary.baseline.map((item) => ({ ...item, name: mapCol(item.name) })) }
          : {}),
      }
      : undefined,
  };

  return changed ? next : recipe;
}

const varianceIds = ['model', 'hc0', 'cluster', 'hac'];

function object(input: unknown): Record<string, unknown> {
  if (!input || Array.isArray(input) || typeof input !== 'object') throw new Error('Estrutura de receita inválida.');
  return input as Record<string, unknown>;
}

function string(input: unknown): string {
  if (typeof input !== 'string' || input.length > 4_000) throw new Error('Campo de texto inválido na receita.');
  return input;
}

function optionalString(input: unknown): string | undefined {
  return input === undefined ? undefined : string(input);
}

function array(input: unknown): unknown[] {
  if (!Array.isArray(input)) throw new Error('Lista inválida na receita.');
  return input;
}

function decodeFilter(input: unknown): RowFilter {
  const filter = object(input);
  const column = string(filter.column);
  const operators = ['equals', 'oneOf', 'greaterThan', 'atLeast', 'atMost'].filter((key) => Object.hasOwn(filter, key));
  if (operators.length !== 1) throw new Error('Um filtro requer um único operador.');
  if ('equals' in filter) return { column, equals: string(filter.equals) };
  if ('oneOf' in filter) {
    const oneOf = array(filter.oneOf).map((value) => string(value).trim());
    if (!oneOf.length || new Set(oneOf).size !== oneOf.length) throw new Error('Informe valores distintos para a lista do filtro.');
    return { column, oneOf };
  }
  const key = operators[0];
  const value = filter[key];
  if (typeof value !== 'number' || !Number.isFinite(value)) throw new Error('Limite numérico inválido no filtro.');
  if (key === 'greaterThan') return { column, greaterThan: value };
  if (key === 'atLeast') return { column, atLeast: value };
  return { column, atMost: value };
}

function decodeSummary(input: unknown): SummaryPlan {
  const plan = object(input);
  const { method, multiplier, span, anchorYear, replicates, seed } = plan;
  if (method !== 'describe' && method !== 'fisher' && method !== 'kruskal' && method !== 'mann-whitney'
    && method !== 'chi-square' && method !== 'spearman' && method !== 'prais' && method !== 'concentration'
    && method !== 'loess' && method !== 'moran' && method !== 'propensity' && method !== 'table1') throw new Error('Método descritivo incompatível.');
  const group = optionalString(plan.group);
  const x = optionalString(plan.x);
  const denominator = optionalString(plan.denominator);
  if ((method === 'fisher' || method === 'chi-square' || method === 'kruskal' || method === 'mann-whitney') && !group?.trim()) {
    throw new Error('Informe uma coluna para dividir as observações em grupos.');
  }
  if ((method === 'prais' || method === 'spearman' || method === 'loess') && !x?.trim()) throw new Error('Informe a coluna explicativa.');
  if (multiplier !== undefined && (!denominator || typeof multiplier !== 'number' || !Number.isFinite(multiplier) || multiplier <= 0)) {
    throw new Error('Informe um multiplicador positivo e um denominador para a taxa.');
  }
  if (denominator && method !== 'prais' && method !== 'describe' && method !== 'spearman') throw new Error('O método não aceita um denominador.');
  if (method === 'propensity') {
    if (!group?.trim() || !x?.trim() || group === x) throw new Error('Informe o identificador hospitalar e a exposição binária em colunas distintas.');
    const baseline = array(plan.baseline).map((raw) => {
      const entry = object(raw);
      const name = string(entry.name);
      const { kind, timing } = entry;
      if (!name.trim() || name === group || name === x || (kind !== 'numeric' && kind !== 'binary') || timing !== 'pre-exposure') {
        throw new Error('Selecione covariáveis medidas antes da exposição em colunas distintas.');
      }
      return { name, kind, timing } as const;
    });
    if (!baseline.length || new Set(baseline.map(({ name }) => name)).size !== baseline.length) throw new Error('Informe covariáveis pré-exposição distintas.');
    return { method, group, x, baseline };
  }
  if (method === 'table1') {
    const variables = array(plan.variables).map((raw) => {
      const entry = object(raw);
      const name = string(entry.name);
      if (!name.trim() || name === group || (entry.kind !== 'numeric' && entry.kind !== 'categorical')) {
        throw new Error('Cada variável da Tabela 1 precisa de nome, tipo numérico ou categórico e coluna diferente do grupo.');
      }
      return { name, kind: entry.kind } as const;
    });
    if (!variables.length || variables.length > 60 || new Set(variables.map(({ name }) => name)).size !== variables.length) {
      throw new Error('Informe de 1 a 60 variáveis distintas para a Tabela 1.');
    }
    return { method, group, variables };
  }
  if (method === 'moran') {
    const { permutations, adjacency } = plan;
    if (!group?.trim() || typeof permutations !== 'number' || !Number.isSafeInteger(permutations) || permutations < 0 || permutations > 9999
      || typeof seed !== 'number' || !Number.isSafeInteger(seed) || seed < 0 || seed > 2 ** 32 - 1) {
      throw new Error('Moran requer identificador geográfico, vizinhança, semente e 0 a 9.999 permutações.');
    }
    const graph = object(adjacency) as unknown as SpatialAdjacency;
    validateSpatialAdjacency(graph);
    return { method, group, permutations, seed, adjacency: graph };
  }
  if (method === 'loess') {
    const time = string(plan.time);
    const target = string(plan.target);
    if (!group?.trim() || !time.trim() || !target.trim() || typeof span !== 'number' || span < 0.3 || span > 1
      || !Number.isFinite(span) || typeof anchorYear !== 'number' || !Number.isSafeInteger(anchorYear)
      || typeof replicates !== 'number' || !Number.isInteger(replicates) || replicates < 199 || replicates > 1999
      || typeof seed !== 'number' || !Number.isSafeInteger(seed) || seed < 0 || seed > 2 ** 32 - 1) {
      throw new Error('O LOESS requer unidade, ano-alvo, entidade de referência, span de 0,3 a 1 e 199 a 1.999 reamostragens.');
    }
    return { method, group, x, time, target, span, anchorYear, replicates, seed };
  }
  const mannWhitney = plan.mannWhitney === undefined ? undefined : object(plan.mannWhitney);
  if (mannWhitney && (method !== 'mann-whitney'
    || mannWhitney.method !== undefined && !['auto', 'exact', 'asymptotic'].includes(String(mannWhitney.method))
    || mannWhitney.continuityCorrection !== undefined && typeof mannWhitney.continuityCorrection !== 'boolean')) {
    throw new Error('Configuração incompatível com o teste de Mann–Whitney.');
  }
  return {
    method, group, x, denominator, multiplier, scale: plan.scale === 'original' ? 'original' : undefined,
    mannWhitney: mannWhitney ? { method: mannWhitney.method as 'auto' | 'exact' | 'asymptotic' | undefined,
      continuityCorrection: mannWhitney.continuityCorrection as boolean | undefined } : undefined,
  };
}

function decodeDistributedLag(input: unknown): DistributedLagPlan {
  const data = object(input);
  const columns = array(data.columns).map((value) => string(value).trim());
  if (columns.length < 3 || columns.length > 31 || columns.some((value) => !value)
    || new Set(columns).size !== columns.length) {
    throw new Error('Informe 3 a 31 colunas distintas em ordem, a partir da defasagem 0.');
  }
  function parseKnots(value: unknown) {
    const knots = array(value);
    if (knots.length < 3 || knots.length > 6 || knots.some((knot) => typeof knot !== 'number' || !Number.isFinite(knot))) {
      throw new Error('O DLNM requer 3 a 6 nós numéricos em cada eixo.');
    }
    const result = knots as number[];
    if (result.some((item, i) => i > 0 && item <= result[i - 1])) throw new Error('Os nós do DLNM devem estar em ordem crescente.');
    return result;
  }
  const exposureKnots = data.exposureKnots === 'quantiles' ? 'quantiles' : parseKnots(data.exposureKnots);
  const lagKnots = parseKnots(data.lagKnots);
  if (lagKnots[0] !== 0 || lagKnots.at(-1) !== columns.length - 1) {
    throw new Error('Os nós de defasagem devem começar em 0 e terminar na última coluna de exposição.');
  }
  const reference = data.reference;
  const contrast = data.contrast;
  if ((reference !== 'median' && (typeof reference !== 'number' || !Number.isFinite(reference)))
    || (contrast !== 'p90' && (typeof contrast !== 'number' || !Number.isFinite(contrast)))) {
    throw new Error('Informe valores de referência e contraste da exposição.');
  }
  return { columns, exposureKnots, lagKnots, reference, contrast };
}

function decodeSeries(value: unknown): SeriesPlan {
  const data = object(value);
  const unit = data.unit;
  if (unit !== 'day' && unit !== 'month' && unit !== 'year') throw new Error('Escolha a unidade de tempo da série.');
  const origin = optionalString(data.origin);
  if (origin !== undefined) civilPeriod(origin, unit);
  const interventions = array(data.interventions).map(string);
  const dates = interventions.map((date) => civilPeriod(date, unit));
  if (dates.some((date, i) => i > 0 && date <= dates[i - 1])) throw new Error('Informe as intervenções em ordem cronológica e sem repetir períodos.');
  const season = data.season === undefined ? undefined : object(data.season);
  let seasonal: SeriesPlan['season'];
  if (season) {
    const { period, harmonics } = season;
    if (typeof period !== 'number' || !Number.isFinite(period) || typeof harmonics !== 'number'
      || !Number.isSafeInteger(harmonics) || harmonics < 1 || harmonics > 8 || period <= 2 * harmonics) {
      throw new Error('A sazonalidade requer 1 a 8 harmônicos e um ciclo maior que duas vezes o número de harmônicos.');
    }
    seasonal = { period, harmonics };
  }
  const column = string(data.column);
  if (!column) throw new Error('Escolha a coluna de tempo da série.');
  const group = optionalString(data.group);
  if (group === column) throw new Error('A coluna de unidade deve ser diferente da coluna temporal.');
  return { column, unit, origin, group, interventions, season: seasonal };
}

function decodeRecipe(root: Record<string, unknown>): AnalysisRecipe {
  const data = object(root.recipe ?? root);
  if (data.alpha !== undefined && (typeof data.alpha !== 'number' || !Number.isFinite(data.alpha) || data.alpha < 0.001 || data.alpha > 0.1)) {
    throw new Error('O nível de significância deve estar entre 0,1% e 10%.');
  }
  if (data.version !== 1) throw new Error('Versão de receita incompatível.');
  if (typeof data.model !== 'string' || !Object.hasOwn(MODEL_LABELS, data.model)
    || typeof data.variance !== 'string' || !varianceIds.includes(data.variance)) {
    throw new Error('Modelo ou método de variância incompatível.');
  }
  const fingerprint = string(data.fingerprint);
  const model = data.model as ModelId;
  const variance = data.variance as Variance;
  const summary = model === 'summary' ? decodeSummary(data.summary) : undefined;
  if (summary?.method === 'propensity' && (summary.group === data.outcome || summary.x === data.outcome
    || summary.baseline?.some(({ name }) => name === data.outcome))) throw new Error('O desfecho precisa estar separado da exposição e das colunas de pareamento.');
  const eventValue = optionalString(data.eventValue)?.trim();
  if (eventValue !== undefined && (!eventValue || (!isBinaryLogistic(model)
    && !(summary?.method === 'fisher' || summary?.method === 'chi-square')))) {
    throw new Error('A categoria do evento é usada em desfechos binários da regressão logística, do qui-quadrado ou de Fisher.');
  }
  if (summary && variance !== 'model') throw new Error('A análise descritiva usa o procedimento de inferência do método escolhido.');
  if (data.outcomeLog !== undefined && (model !== 'linear' || typeof data.outcomeLog !== 'boolean')) {
    throw new Error('A transformação log do desfecho é exclusiva da regressão linear.');
  }
  const needsCluster = variance === 'cluster' || model === 'logistic-mixed';
  const cluster = needsCluster ? optionalString(data.cluster) : undefined;
  if ((model === 'logistic-gee' && variance !== 'cluster') || (model === 'logistic-mixed' && variance !== 'model')) {
    throw new Error('A variância da regressão logística agrupada é definida pelo método escolhido.');
  }
  if ((model === 'logistic-gee' || model === 'logistic-mixed') && !cluster?.trim()) {
    throw new Error('Escolha a coluna que identifica os grupos da análise.');
  }
  const geeCorrelation = data.geeCorrelation ?? 'exchangeable';
  if (model === 'logistic-gee' && geeCorrelation !== 'independence' && geeCorrelation !== 'exchangeable') {
    throw new Error('A estrutura de correlação GEE é incompatível.');
  }
  let survival: SurvivalPlan | undefined;
  if (model === 'cox') {
    if (!data.survival) throw new Error('Indique o tempo de seguimento e a definição de evento ou censura.');
    const entry = object(data.survival);
    const time = string(entry.time).trim();
    const origin = string(entry.origin).trim();
    const unit = string(entry.unit).trim();
    const group = optionalString(entry.group)?.trim() || undefined;
    const event = string(data.outcome);
    if (!time || !origin || !unit || !event || time === event || group === event || group === time || variance !== 'model') {
      throw new Error('Escolha colunas distintas de tempo e evento (1) ou censura (0), além da origem e da unidade do tempo.');
    }
    survival = { time, origin, unit, group };
  }
  if (fingerprint !== '' && !/^[0-9a-f]{64}$/.test(fingerprint)) throw new Error('Identificação da base inválida.');
  if (data.trials !== undefined && !usesTrials(data.model as ModelId)) throw new Error('Total de tentativas é exclusivo dos modelos de resposta binomial agrupada.');
  if (data.offset !== undefined && data.model !== 'poisson' && data.model !== 'negative-binomial') throw new Error('O offset de exposição é usado nos modelos de contagem.');
  if (data.series !== undefined && data.model !== 'poisson' && data.model !== 'negative-binomial') throw new Error('A série temporal está disponível para modelos de contagem.');
  if (data.distributedLag !== undefined && model !== 'poisson' && model !== 'negative-binomial') throw new Error('O DLNM usa modelos de contagem com ligação log.');
  if (data.variance === 'hac' && (data.series === undefined || typeof data.hacLag !== 'number'
    || !Number.isSafeInteger(data.hacLag) || data.hacLag < 1 || data.hacLag > 60)) {
    throw new Error('Para erros-padrão HAC, configure a série e uma defasagem máxima de 1 a 60.');
  }
  const fixedEffects = data.fixedEffects === undefined ? undefined : array(data.fixedEffects).map(string);
  if (fixedEffects && (data.model !== 'poisson' || data.series !== undefined || fixedEffects.length < 1 || fixedEffects.length > 2
    || fixedEffects.some((name) => !name.trim()) || new Set(fixedEffects).size !== fixedEffects.length)) {
    throw new Error('Configure uma ou duas colunas distintas de efeitos fixos em um modelo Poisson de painel.');
  }
  if (data.completeStrata !== undefined && (typeof data.completeStrata !== 'boolean'
    || (data.completeStrata && fixedEffects?.length !== 1))) {
    throw new Error('A exclusão por estrato completo exige uma coluna de efeito fixo.');
  }
  const predictors = array(data.predictors).map((value): Predictor => {
    const term = object(value);
    if (term.kind !== 'numeric' && term.kind !== 'categorical') throw new Error('Tipo de variável inválido.');
    if (term.role !== undefined && term.role !== 'exposure' && term.role !== 'adjustment') throw new Error('Papel de variável inválido.');
    if (term.scale !== undefined && (typeof term.scale !== 'number' || !Number.isFinite(term.scale) || term.scale <= 0)) {
      throw new Error('A escala do preditor precisa ser positiva.');
    }
    if (term.transform !== undefined && term.transform !== 'log') throw new Error('Transformação indisponível.');
    if (term.kind === 'categorical' && (term.scale !== undefined || term.transform !== undefined)) {
      throw new Error('Uma variável categórica não aceita transformação logarítmica ou divisão por unidade.');
    }
    const cutpoints = term.cutpoints === undefined ? undefined : array(term.cutpoints).map((edge) => {
      if (typeof edge !== 'number' || !Number.isFinite(edge)) throw new Error('Limite de faixa inválido.');
      return edge;
    });
    if (cutpoints && (!cutpoints.length || term.kind !== 'categorical' || cutpoints.some((edge, i) => i > 0 && edge <= cutpoints[i - 1]))) {
      throw new Error('As faixas numéricas precisam ter limites crescentes.');
    }
    const prefix = term.prefix;
    if (prefix !== undefined && (term.kind !== 'categorical' || cutpoints || typeof prefix !== 'number'
      || !Number.isInteger(prefix) || prefix < 1 || prefix > 32)) {
      throw new Error('Escolha de 1 a 32 caracteres para agrupar os níveis categóricos por prefixo.');
    }
    let spline: SplinePlan | undefined;
    if (term.spline !== undefined) {
      const config = object(term.spline);
      const knots = array(config.knots).map((value) => {
        if (typeof value !== 'number' || !Number.isFinite(value)) throw new Error('Cada nó da spline precisa ser um número.');
        return value;
      });
      const reference = config.reference;
      if (term.kind !== 'numeric' || term.scale !== undefined || term.transform !== undefined || typeof reference !== 'number'
        || !Number.isFinite(reference) || knots.length < 3 || knots.length > 7 || knots.some((value, i) => i > 0 && value <= knots[i - 1])) {
        throw new Error('A spline requer 3 a 7 nós crescentes e um valor de referência na escala original da variável numérica.');
      }
      spline = { knots, reference };
    }
    return { column: string(term.column), kind: term.kind, role: term.role, reference: optionalString(term.reference), prefix, scale: term.scale, transform: term.transform, cutpoints, spline };
  });
  const interactions = array(data.interactions).map((value): [string, string] => {
    const pair = array(value);
    if (pair.length !== 2) throw new Error('Uma interação precisa ter dois preditores.');
    return [string(pair[0]), string(pair[1])];
  });
  let interactionKinds: [Predictor['kind'], Predictor['kind']][] | undefined;
  if (data.interactionKinds !== undefined) {
    const rawKinds = array(data.interactionKinds);
    if (rawKinds.length !== interactions.length) {
      throw new Error('Os modos de interação devem corresponder às interações configuradas.');
    }
    interactionKinds = rawKinds.map((entry): [Predictor['kind'], Predictor['kind']] => {
      const tuple = array(entry);
      if (
        tuple.length !== 2
        || (tuple[0] !== 'numeric' && tuple[0] !== 'categorical')
        || (tuple[1] !== 'numeric' && tuple[1] !== 'categorical')
      ) {
        throw new Error('Modo de variável inválido na interação.');
      }
      return [tuple[0], tuple[1]];
    });
  }
  const filters = array(data.filters).map(decodeFilter);
  const visual = data.figures === undefined ? undefined : object(data.figures);
  const figures = visual ? { group: optionalString(visual.group), x: optionalString(visual.x), time: optionalString(visual.time) } : undefined;
  if (summary?.method === 'propensity' && filters.some(({ column }) => column === data.outcome)) throw new Error('O pareamento requer uma seleção independente do desfecho.');
  if (summary && (predictors.length || interactions.length)) throw new Error('Use as colunas do método descritivo para definir as variáveis.');
  if (model === 'linear' && predictors.some((term) => term.spline)) throw new Error('As curvas de spline estão disponíveis nos modelos com medida de associação na escala de razão.');
  return {
    version: 1, alpha: data.alpha as number | undefined, fingerprint, sheet: optionalString(data.sheet), studyId: optionalString(data.studyId), question: string(data.question),
    outcome: string(data.outcome), model, variance, predictors,
    summary, eventValue, figures, outcomeLog: data.outcomeLog === true || undefined,
    offset: optionalString(data.offset), trials: optionalString(data.trials), cluster,
    geeCorrelation: model === 'logistic-gee' ? geeCorrelation as GeeCorrelation : undefined,
    survival,
    distributedLag: data.distributedLag === undefined ? undefined : decodeDistributedLag(data.distributedLag),
    series: data.series === undefined ? undefined : decodeSeries(data.series),
    hacLag: data.variance === 'hac' ? data.hacLag as number : undefined, fixedEffects,
    completeStrata: data.completeStrata === true || undefined, interactions,
    ...(interactionKinds ? { interactionKinds } : {}),
    filters,
  };
}

function parseJson(json: string): Record<string, unknown> {
  if (json.length > 24_000_000) throw new Error('O arquivo de receita excede o tamanho suportado.');
  return object(JSON.parse(json));
}

export function parseRecipe(json: string): AnalysisRecipe {
  return decodeRecipe(parseJson(json));
}

export function parseRecipeCollection(json: string): NamedAnalysis[] {
  const root = parseJson(json);
  if (root.analyses === undefined) return [{ label: 'Receita importada', recipe: decodeRecipe(root) }];
  if (root.version !== 1) throw new Error('Versão de coleção de receitas incompatível.');
  if (!Array.isArray(root.analyses)) throw new Error('Coleção de receitas inválida.');
  const analyses = root.analyses.map((value) => {
    const entry = object(value);
    return { label: string(entry.label), recipe: decodeRecipe(entry) };
  });
  if (!analyses.length) throw new Error('A coleção não contém análises.');
  return analyses;
}

function label(term: Predictor): string {
  if (term.spline) return `spline(${term.column}; nós ${term.spline.knots.join(', ')}; referência ${term.spline.reference})`;
  if (term.cutpoints) return `${term.column} (faixas)`;
  if (term.prefix) return `prefixo(${term.column}, ${term.prefix})`;
  const original = term.transform === 'log' ? `log(${term.column})` : term.column;
  return term.scale !== undefined && term.scale !== 1 ? `${original} / ${term.scale}` : original;
}

export function recipeFormula(recipe: AnalysisRecipe, temporalTerms?: string[]): string {
  if (recipe.summary) {
    const { method, group, x, denominator, multiplier, target, anchorYear } = recipe.summary;
    const metric = recipe.eventValue !== undefined ? `evento(${recipe.outcome} = ${recipe.eventValue})` : denominator ? `${multiplier ?? 1} × ${recipe.outcome} / ${denominator}` : recipe.outcome;
    return `${method}(${[metric, x, group, target, anchorYear, ...recipe.summary.baseline?.map(({ name }) => name) ?? []].filter((entry) => entry !== undefined).join(', ')})`;
  }
  const names = new Map(recipe.predictors.map((term) => [term.column, label(term)]));
  const predictorKinds = new Map(recipe.predictors.map((term) => [term.column, term.kind]));
  const formatInteractionMember = (col: string, overrideKind?: Predictor['kind']) => {
    const base = names.get(col) ?? col;
    const mainKind = predictorKinds.get(col);
    if (overrideKind && mainKind && overrideKind !== mainKind) {
      return `${base} (${overrideKind === 'categorical' ? 'cat.' : 'num.'})`;
    }
    return base;
  };
  const terms = [
    ...names.values(),
    ...recipe.interactions.map((pair, idx) =>
      pair
        .map((name, side) => formatInteractionMember(name, recipe.interactionKinds?.[idx]?.[side]))
        .join(' × '),
    ),
  ];
  if (recipe.series) terms.push(...(temporalTerms ?? seriesTerms(recipe.series)));
  if (recipe.distributedLag) terms.push(`DLNM(${recipe.distributedLag.columns[0] || 'exposição'}, 0–${recipe.distributedLag.columns.length - 1} dias)`);
  if (recipe.offset) terms.push(`offset(log(${recipe.offset}))`);
  if (recipe.model === 'logistic-mixed') terms.push(`(1 | ${recipe.cluster || 'grupo'})`);
  const outcome = recipe.model === 'cox' ? `Surv(${recipe.survival?.time || 'tempo'}, ${recipe.outcome || 'evento'})`
    : recipe.trials ? `${recipe.outcome} de ${recipe.trials}` : recipe.outcomeLog ? `log(${recipe.outcome})` : recipe.eventValue !== undefined ? `evento(${recipe.outcome} = ${recipe.eventValue})` : recipe.outcome;
  const effects = recipe.fixedEffects?.length ? ` | ${recipe.fixedEffects.join(' + ')}` : '';
  return `${outcome || 'desfecho'} ~ ${terms.join(' + ') || '1'}${effects}`;
}

export function predictorCategory(term: Predictor, raw: string, column?: DatasetColumn): string {
  if (isMissing(raw)) return 'Sem informação';
  if (term.prefix) {
    const category = categoricalCell(raw, column);
    if (category.length < term.prefix) throw new Error(`“${term.column}” contém códigos mais curtos que o prefixo informado.`);
    return category.slice(0, term.prefix);
  }
  if (!term.cutpoints) return categoricalCell(raw, column);
  const value = numericCell(raw);
  if (value === null) throw new Error(`“${term.column}” contém valores que não são numéricos.`);
  const edge = term.cutpoints.findIndex((limit) => value <= limit);
  if (edge < 0) return `> ${term.cutpoints.at(-1)}`;
  return edge === 0 ? `≤ ${term.cutpoints[0]}` : `${term.cutpoints[edge - 1]} < x ≤ ${term.cutpoints[edge]}`;
}

function count(raw: string, name: string): number {
  const value = numericCell(raw);
  if (value === null || !Number.isSafeInteger(value) || value < 0) throw new Error(`“${name}” contém contagens inválidas.`);
  return value;
}

export function compileRecipe(recipe: AnalysisRecipe, data: DatasetTable, fingerprint: string) {
  if (recipe.fingerprint !== fingerprint) throw new Error('Esta receita está vinculada a um arquivo diferente. Confirme o vínculo com a base atual.');
  if (!recipe.outcome) throw new Error('Escolha o desfecho.');
  const survivalPlan = recipe.model === 'cox' ? recipe.survival : undefined;
  if (recipe.model === 'cox' && (!survivalPlan?.time || !survivalPlan.origin || !survivalPlan.unit
    || survivalPlan.time === recipe.outcome || survivalPlan.group === recipe.outcome || survivalPlan.group === survivalPlan.time)) {
    throw new Error('A sobrevivência requer tempo, origem, unidade e um indicador explícito de evento (1) ou censura (0).');
  }
  if ((isBinaryLogistic(recipe.model) || usesTrials(recipe.model) || survivalPlan) && recipe.offset) throw new Error('O offset de exposição é usado nos modelos de contagem.');
  if (usesTrials(recipe.model) && !recipe.trials) throw new Error('Escolha a coluna de tentativas do modelo binomial.');
  const needsCluster = recipe.variance === 'cluster' || recipe.model === 'logistic-mixed';
  if (needsCluster && !recipe.cluster) throw new Error('Escolha a coluna de agrupamento.');
  const roles = new Map(data.columns.map((column, index) => [column.name, index]));
  function column(name: string): number {
    const index = roles.get(name);
    if (index === undefined) throw new Error(`A coluna “${name}” não foi encontrada na base.`);
    return index;
  }
  for (const name of Object.values(recipe.figures ?? {})) if (name) column(name);
  const outcome = column(recipe.outcome);
  const offset = recipe.offset ? column(recipe.offset) : undefined;
  const trials = usesTrials(recipe.model) ? column(recipe.trials!) : undefined;
  const cluster = needsCluster ? column(recipe.cluster!) : undefined;
  const timeColumn = recipe.series ? column(recipe.series.column) : undefined;
  const lagColumns = recipe.distributedLag?.columns.map(column) ?? [];
  const timeGroup = recipe.series?.group ? column(recipe.series.group) : undefined;
  const followup = survivalPlan ? column(survivalPlan.time) : undefined;
  const survivalGroup = survivalPlan?.group ? column(survivalPlan.group) : undefined;
  const effects = recipe.fixedEffects?.map((name) => ({ name, index: column(name) }));
  const predictors = recipe.predictors.map((term) => column(term.column));
  if (predictors.includes(outcome) || new Set(predictors).size !== predictors.length) {
    throw new Error('Use cada preditor uma vez e escolha um desfecho diferente dos preditores.');
  }
  if (followup !== undefined && predictors.includes(followup)) throw new Error('O tempo de seguimento pertence ao desfecho de sobrevivência.');
  if (lagColumns.includes(outcome) || predictors.some((index) => lagColumns.includes(index))) {
    throw new Error('As colunas de defasagem entram no DLNM. Escolha um desfecho e ajustes diferentes.');
  }
  if (trials === outcome || offset === outcome) throw new Error('Use uma coluna de denominador diferente da coluna de desfecho.');
  const filters = recipe.filters.map((filter) => ({ index: column(filter.column), filter }));
  const required = [outcome, ...predictors, ...lagColumns, offset, trials, cluster, timeColumn, timeGroup, followup, survivalGroup, ...effects?.map(({ index }) => index) ?? []]
    .filter((index) => index !== undefined);
  const prefiltered = data.prefiltered ?? 0;
  const cohort: CohortSummary = { imported: data.rows.length + prefiltered, empty: data.emptyRows, filtered: prefiltered, missing: 0, analyzed: 0, events: 0 };
  const stratum = recipe.completeStrata ? effects?.[0]?.index : undefined;
  const incomplete = new Set<string>();
  const filterCounts = filters.map(() => 0);
  const missingCounts = new Map<number, number>();
  const completeRows = data.rows.filter((row) => {
    const failed = filters.findIndex(({ index, filter }) => !passesFilter(row[index], filter, data.columns[index]));
    if (failed >= 0) {
      cohort.filtered += 1;
      filterCounts[failed] += 1;
      return false;
    }
    const absent = required.find((index) => isMissing(row[index]));
    if (absent !== undefined) {
      cohort.missing += 1;
      missingCounts.set(absent, (missingCounts.get(absent) ?? 0) + 1);
      if (stratum !== undefined && !isMissing(row[stratum])) incomplete.add(row[stratum].trim());
      return false;
    }
    return true;
  });
  cohort.attrition = { filters: filterCounts, missing: [...missingCounts].map(([index, excluded]) => ({ column: data.columns[index].name, excluded })) };
  const rows = stratum === undefined ? completeRows : completeRows.filter((row) => !incomplete.has(row[stratum].trim()));
  if (stratum !== undefined) {
    cohort.incompleteStrata = incomplete.size;
    cohort.excludedWithStrata = completeRows.length - rows.length;
  }
  if (!rows.length) throw new Error('Não há observações completas após aplicar os filtros.');

  const termNames = effects?.length || survivalPlan ? [] : ['(Intercept)'];
  const references: Record<string, string> = Object.create(null);
  const splines: CompiledSpline[] = [];
  let nextTerm = termNames.length;
  const buildNumericEncoder = (term: Predictor, index: number) => ({
    names: [label({ ...term, kind: 'numeric', spline: undefined, cutpoints: undefined, prefix: undefined })],
    values: (row: string[]) => {
      const value = numericCell(row[index]);
      if (value === null) throw new Error(`“${term.column}” contém valores que não são numéricos.`);
      if (term.transform === 'log' && value <= 0) throw new Error(`O log de “${term.column}” requer valores positivos.`);
      return [(term.transform === 'log' ? Math.log(value) : value) / (term.scale ?? 1)];
    },
  });

  const buildCategoricalEncoder = (term: Predictor, index: number, recordReference: boolean) => {
    const bounds = term.cutpoints;
    const rangeNames = bounds?.map((edge, j) => j ? `${bounds[j - 1]} < x ≤ ${edge}` : `≤ ${edge}`);
    rangeNames?.push(`> ${bounds!.at(-1)}`);
    const key = (row: string[]) => predictorCategory(term, row[index], data.columns[index]);
    const levelsPresent = new Set(rows.map(key));
    const levels = rangeNames ? rangeNames.filter((level) => levelsPresent.has(level)) : [...levelsPresent].sort();
    if (levels.length < 2) throw new Error(`“${term.column}” contém apenas uma categoria na coorte final.`);
    const reference = term.reference ? term.cutpoints || term.prefix ? term.reference : categoricalCell(term.reference, data.columns[index]) : levels[0];
    if (!levels.includes(reference)) throw new Error(`A categoria de referência “${reference}” está ausente em “${term.column}”.`);
    if (recordReference) references[term.column] = reference;
    const contrasts = levels.filter((level) => level !== reference);
    return {
      names: contrasts.map((level) => `${term.prefix ? label(term) : term.column} [${level}]`),
      values: (row: string[]) => {
        const category = key(row);
        return contrasts.map((level) => Number(category === level));
      },
    };
  };

  const encoders = recipe.predictors.map((term, i) => {
    const index = predictors[i];
    if (term.spline) {
      const { knots, reference } = term.spline;
      let minimum = Infinity;
      let maximum = -Infinity;
      for (const row of rows) {
        const value = numericCell(row[index]);
        if (value === null) throw new Error(`“${term.column}” contém valores que não são numéricos.`);
        minimum = Math.min(minimum, value);
        maximum = Math.max(maximum, value);
      }
      if (knots[0] < minimum || knots.at(-1)! > maximum || reference < minimum || reference > maximum) {
        throw new Error(`Os nós e o valor de referência de “${term.column}” precisam estar no intervalo observado (${minimum} a ${maximum}).`);
      }
      const names = Array.from({ length: knots.length - 1 }, (_, j) => `${term.column} [spline ${j + 1}]`);
      splines.push({ ...term.spline, column: term.column, range: [minimum, maximum], indices: names.map((_, j) => nextTerm + j) });
      nextTerm += names.length;
      return { names, values: (row: string[]) => restrictedCubic(numericCell(row[index])!, knots) };
    }
    if (term.kind === 'numeric') {
      nextTerm += 1;
      return buildNumericEncoder(term, index);
    }
    const cat = buildCategoricalEncoder(term, index, true);
    nextTerm += cat.names.length;
    return cat;
  });
  termNames.push(...encoders.flatMap((term) => term.names));
  const seenInteractions = new Set<string>();
  const interactions = recipe.interactions.map(([first, second], interactionIndex) => {
    const pairKey = JSON.stringify([first, second].sort());
    const a = recipe.predictors.findIndex((term) => term.column === first);
    const b = recipe.predictors.findIndex((term) => term.column === second);
    if (a < 0 || b < 0 || a === b || seenInteractions.has(pairKey)) throw new Error('Use dois preditores diferentes em cada interação.');
    if (recipe.predictors[a].spline || recipe.predictors[b].spline) {
      throw new Error('As curvas de spline estão disponíveis para termos sem interação.');
    }
    seenInteractions.add(pairKey);
    const override = recipe.interactionKinds?.[interactionIndex];
    const encA =
      override && override[0] !== recipe.predictors[a].kind
        ? override[0] === 'numeric'
          ? buildNumericEncoder(recipe.predictors[a], predictors[a])
          : buildCategoricalEncoder({ ...recipe.predictors[a], kind: 'categorical', scale: undefined, transform: undefined }, predictors[a], false)
        : encoders[a];
    const encB =
      override && override[1] !== recipe.predictors[b].kind
        ? override[1] === 'numeric'
          ? buildNumericEncoder(recipe.predictors[b], predictors[b])
          : buildCategoricalEncoder({ ...recipe.predictors[b], kind: 'categorical', scale: undefined, transform: undefined }, predictors[b], false)
        : encoders[b];
    termNames.push(...encA.names.flatMap((x) => encB.names.map((y) => `${x} × ${y}`)));
    return {
      a,
      b,
      customA: encA === encoders[a] ? undefined : encA,
      customB: encB === encoders[b] ? undefined : encB,
    };
  });
  const series = recipe.series && timeColumn !== undefined ? buildSeriesDesign(
    recipe.series, rows.map((row) => row[timeColumn]),
    timeGroup === undefined ? undefined : rows.map((row) => categoricalCell(row[timeGroup], data.columns[timeGroup])),
  ) : undefined;
  if (series) termNames.push(...series.terms);
  const distributedLag = recipe.distributedLag && buildDistributedLag(recipe.distributedLag,
    rows.map((row) => lagColumns.map((index) => numericCell(row[index]) ?? NaN)), termNames.length);
  if (distributedLag) termNames.push(...distributedLag.terms);
  if (!termNames.length && !survivalPlan) throw new Error('Inclua ao menos um preditor que varie dentro dos efeitos fixos.');
  if (recipe.variance === 'hac' && series?.series.size !== 1) throw new Error('Erros-padrão HAC estão disponíveis para uma série única.');
  const y = isBinaryLogistic(recipe.model) ? encodeBinaryOutcome(rows.map((row) => row[outcome]), recipe.eventValue) : rows.map((row) => {
    if (recipe.model !== 'linear') return count(row[outcome], recipe.outcome);
    const value = numericCell(row[outcome]);
    if (value === null || (recipe.outcomeLog && value <= 0)) throw new Error(`O desfecho “${recipe.outcome}” requer ${recipe.outcomeLog ? 'valores numéricos positivos' : 'valores numéricos'}.`);
    return recipe.outcomeLog ? Math.log(value) : value;
  });
  const survival = followup === undefined ? undefined : {
    time: rows.map((row) => {
      const duration = numericCell(row[followup]);
      if (duration === null || duration < 0) throw new Error('O tempo de seguimento precisa ser numérico e não negativo.');
      return duration;
    }),
    group: survivalGroup === undefined ? undefined : rows.map((row) => categoricalCell(row[survivalGroup], data.columns[survivalGroup])),
  };
  const input: GlmInput = {
    model: recipe.model, terms: termNames, y, variance: recipe.variance,
    matrix: rows.map((row, index) => {
      const terms = encoders.map((term) => term.values(row));
      return [...(effects?.length || survivalPlan ? [] : [1]), ...terms.flat(),
        ...interactions.flatMap(({ a, b, customA, customB }) => {
          const valsA = customA ? customA.values(row) : terms[a];
          const valsB = customB ? customB.values(row) : terms[b];
          return valsA.flatMap((x) => valsB.map((value) => x * value));
        }),
        ...(series?.matrix[index] ?? []), ...(distributedLag?.matrices[index] ?? [])];
    }),
    offset: offset === undefined ? undefined : rows.map((row) => {
      const exposure = numericCell(row[offset]);
      if (exposure === null || exposure <= 0) throw new Error(`O offset “${recipe.offset}” requer um denominador positivo.`);
      return Math.log(exposure);
    }),
    trials: trials === undefined ? undefined : rows.map((row) => count(row[trials], recipe.trials!)),
    clusters: cluster === undefined ? undefined : rows.map((row) => categoricalCell(row[cluster], data.columns[cluster])),
    hac: recipe.variance === 'hac' && series ? { bandwidth: recipe.hacLag!, periods: series.periods } : undefined,
  };
  cohort.analyzed = y.length;
  cohort.events = recipe.model === 'linear' ? null : y.reduce((sum, value) => sum + value, 0);
  const fixedEffects = effects?.map(({ name, index }) => ({ name, values: rows.map((row) => categoricalCell(row[index], data.columns[index])) }));
  return { input, rows, cohort, references, series, survival, distributedLag, splines, fixedEffects, formula: recipeFormula(recipe, series?.terms) };
}
