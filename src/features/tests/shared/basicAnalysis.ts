import * as t from '../t-student/tStudentEngine';
import * as correlation from '../correlacao/correlacaoEngine';
import * as prais from '../prais-winsten/praisEngine';
import * as mann from '../mann-whitney/mannWhitneyEngine';
import { prepareMannWhitneySamples } from '../mann-whitney/mannWhitneySamples';
import * as anova from '../anova-tukey/anovaEngine';
import * as kruskal from '../kruskal-dunn/kruskalEngine';
import * as chi from '../qui-quadrado/quiQuadradoEngine';
import * as logistic from '../logistica/logisticaEngine';
import * as poisson from '../poisson/poissonEngine';
import * as nb from '../binomial-negativa/binomialNegativaEngine';
import { prepareGroupedSamples, type GroupedSampleFormat } from '@/shared/data-input/groupedSamples';
import { isColumnActive, type TableDocument } from '@/shared/data-input/tableDocument';
import type { TStudentMode } from '../t-student/tStudentConfig';
import type { CorrelacaoMethod } from '../correlacao/correlacaoConfig';
import type { TemporalMode } from '@/shared/data-input/temporalPeriods';

export interface BasicInput {
  headers: string[]; rows: string[][]; recognizedColumns: Record<string, number>; document?: TableDocument;
}
export interface BasicOptions {
  mode?: TStudentMode; method?: CorrelacaoMethod; temporalMode?: TemporalMode; format?: GroupedSampleFormat;
  /** Qui-quadrado: tabela de contagens pronta (DATASUS) ou uma observação por linha; sem ele, detecta. */
  inputFormat?: 'individual' | 'counts';
}
const checked = (errors: string[]) => { if (errors.length) throw new Error(errors[0]); };
function standard<D, R, O>(input: BasicInput, engine: {
  buildDatasetFromConfirmed: (input: BasicInput) => D; validateDataset: (dataset: D) => string[];
  runAnalysis: (dataset: D) => R; toEngineOutput: (dataset: D, result: R) => O;
  validateColumnTypes?: (headers: string[], rows: string[][], columns: Record<string, number>) => string[];
}) {
  if (engine.validateColumnTypes) checked(engine.validateColumnTypes(input.headers, input.rows, input.recognizedColumns));
  const dataset = engine.buildDatasetFromConfirmed(input);
  checked(engine.validateDataset(dataset));
  const result = engine.runAnalysis(dataset);
  return { dataset, result, engineOutput: engine.toEngineOutput(dataset, result) };
}
export const basicCalculators = {
  't-student': (input: BasicInput, options: BasicOptions) => {
    const mode = options.mode ?? 'independent';
    const dataset = t.buildDatasetFromConfirmed({ ...input, mode });
    checked(t.validateSampleSize(mode, dataset));
    const result = t.runAnalysis(mode, dataset);
    return { dataset, result, engineOutput: t.toEngineOutput(dataset, result) };
  },
  correlacao: (input: BasicInput, options: BasicOptions) => {
    const method = options.method ?? 'pearson';
    const dataset = correlation.buildDatasetFromConfirmed({ ...input, method });
    checked(correlation.validatePairs(dataset));
    const engineOutput = correlation.toEngineOutput(dataset, method);
    return { dataset, result: engineOutput.result, engineOutput };
  },
  'prais-winsten': (input: BasicInput, options: BasicOptions) => {
    const dataset = prais.buildDatasetFromConfirmed({ ...input, temporalMode: options.temporalMode });
    const issues = prais.validateSeriesIssues(dataset);
    checked(issues.filter(({ severity }) => severity === 'error').map(({ message }) => message));
    const engineOutput = prais.runAnalysis(dataset);
    return { dataset, result: engineOutput.model, engineOutput, issues };
  },
  'mann-whitney': (input: BasicInput, options: BasicOptions) => {
    const format = options.format ?? 'long';
    const prepared = input.document ? prepareMannWhitneySamples(input.document, format, input.recognizedColumns) : undefined;
    const dataset = prepared ? mann.buildDatasetFromPrepared(prepared, {
      outcome: format === 'wide' ? prepared.groups.map(({ label }) => label).join(' / ') || 'valores' : input.headers[input.recognizedColumns.desfecho] || 'desfecho',
      group: format === 'wide' ? 'colunas separadas' : input.headers[input.recognizedColumns.grupo] || 'grupo',
    }) : mann.buildDatasetFromConfirmed(input);
    checked(mann.validateDataset(dataset));
    const result = mann.runAnalysis(dataset);
    return { dataset, result, engineOutput: mann.toEngineOutput(dataset, result) };
  },
  'anova-tukey': (input: BasicInput) => standard(input, anova),
  'kruskal-dunn': (input: BasicInput) => standard(input, kruskal),
  'qui-quadrado': (input: BasicInput, options: BasicOptions) => {
    const excludedColumnIndexes = input.document?.columns.flatMap((column, i) => isColumnActive(column) ? [] : [i]) ?? [];
    const inputFormat = options.inputFormat ?? chi.resolveQuiQuadradoInputFormat({ ...input, inputFormat: 'auto', excludedColumnIndexes });
    // Numa tabela de contagens as células são frequências: a checagem "parece numérica" só vale para dados individuais.
    if (inputFormat === 'individual') {
      const categorical = input.document?.columns.flatMap((column, i) => column.explicitType && column.type === 'categorica' ? [i] : []) ?? [];
      checked(chi.validateColumnTypes(input.headers, input.rows, input.recognizedColumns, categorical));
    }
    const dataset = chi.buildDatasetFromConfirmed({ ...input, inputFormat, excludedColumnIndexes });
    checked(chi.validateDataset(dataset));
    const result = chi.runAnalysis(dataset);
    return { dataset, result, engineOutput: chi.toEngineOutput(dataset, result) };
  },
  logistica: (input: BasicInput) => standard(input, logistic),
  poisson: (input: BasicInput) => standard(input, poisson),
  'binomial-negativa': (input: BasicInput) => standard(input, nb),
};
export type BasicTestId = keyof typeof basicCalculators;
export type BasicOutput<K extends BasicTestId> = ReturnType<(typeof basicCalculators)[K]>;
export function calculateBasic<K extends BasicTestId>(id: K, input: BasicInput, options: BasicOptions): BasicOutput<K> {
  return basicCalculators[id](input, options) as BasicOutput<K>;
}
