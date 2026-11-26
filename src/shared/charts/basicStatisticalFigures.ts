import { isWorldLocationColumn, findWorldLocationColumn } from '@/geo/worldLocations';
import { profileUfColumn, resolveBrazilianUf } from '@/geo/brazilianUf';
import type { TStudentEngineOutput } from '@/features/tests/t-student/tStudentEngine';
import type { MannWhitneyEngineOutput } from '@/features/tests/mann-whitney/mannWhitneyEngine';
import type { AnovaEngineOutput } from '@/features/tests/anova-tukey/anovaEngine';
import type { KruskalEngineOutput } from '@/features/tests/kruskal-dunn/kruskalEngine';
import type { CorrelacaoEngineOutput } from '@/features/tests/correlacao/correlacaoEngine';
import type { QuiQuadradoEngineOutput } from '@/features/tests/qui-quadrado/quiQuadradoEngine';
import type { PoissonEngineOutput } from '@/features/tests/poisson/poissonEngine';
import type { BinomialNegativaEngineOutput } from '@/features/tests/binomial-negativa/binomialNegativaEngine';
import type { LogisticaEngineOutput } from '@/features/tests/logistica/logisticaEngine';
import type { PraisEngineOutput } from '@/features/tests/prais-winsten/praisEngine';
import {
  detectFigureGroupColumn,
  detectFigureTimeColumn,
  normalizeFigureTimeLabel,
} from './figureAutoDetect';
import {
  contingencyFigures, descriptiveFigures, figure, regressionDiagnosticFigures,
  type FigureContext, type FigureObservation, type StatisticalFigure,
} from './statisticalFigures';

export interface BasicTableContext {
  headers: readonly string[];
  rows: readonly (readonly string[])[];
}

function detectBasicTableExtras(
  tableContext: BasicTableContext | undefined,
  expectedRows: number,
  excludedHeaders: readonly string[] = [],
) {
  if (!tableContext || tableContext.rows.length !== expectedRows || tableContext.rows.length === 0) {
    return undefined;
  }
  const excluded = new Set(excludedHeaders.filter(Boolean));
  const colObjs = tableContext.headers.map((name) => ({ name }));
  const timeCol = detectFigureTimeColumn(colObjs, tableContext.rows, excluded);
  const ufColIdx = tableContext.headers.findIndex((name, idx) => !excluded.has(name) && Boolean(profileUfColumn(name, tableContext.rows, idx)));
  const countryColIdx = findWorldLocationColumn(colObjs, tableContext.rows);
  const groupExcluded = new Set([...excluded, ...(timeCol ? [timeCol.name] : [])]);
  const groupCol =
    ufColIdx >= 0
      ? { index: ufColIdx, name: tableContext.headers[ufColIdx]! }
      : countryColIdx >= 0 && !groupExcluded.has(tableContext.headers[countryColIdx]!)
        ? { index: countryColIdx, name: tableContext.headers[countryColIdx]! }
        : detectFigureGroupColumn(colObjs, tableContext.rows, groupExcluded);

  return {
    rows: tableContext.rows,
    timeCol,
    ufColIdx,
    countryColIdx: countryColIdx >= 0 && !excluded.has(tableContext.headers[countryColIdx]!) ? countryColIdx : -1,
    groupCol,
  };
}

export function basicStatisticalFigures(
  scope: string,
  input: unknown,
  source = 'Dados confirmados no teste',
  version = 'sessão atual',
  tableContext?: BasicTableContext,
): StatisticalFigure[] {
  const context: FigureContext = { statistic: scope, source, version };
  if (scope.startsWith('t-student')) {
    const output = input as TStudentEngineOutput;
    if (!output.g1 || !output.g2) return [];
    const rows = [output.g1, output.g2].flatMap((values, group) => values.map((y) => ({ y, group: output.labels[group] })));
    const figures = descriptiveFigures(context, rows, { outcome: 'Valor observado', group: 'Grupo' });
    if (output.mode === 'paired' && output.g1.length === output.g2.length) {
      figures.unshift(figure(context, 'paired-comparison', 'dumbbell', 'Antes e depois de cada par', output.g1.length, {
        descricao: 'Cada linha liga as duas medidas da mesma pessoa ou unidade.',
        exemplo: 'Uma linha 12 → 9 mostra redução de três unidades naquele par.',
        xLabel: 'Valor observado', yLabel: 'Par', horizontal: true,
        series: [{ name: `${output.labels[0]} → ${output.labels[1]}`,
          data: output.g1.map((before, i) => ({ x: `Par ${i + 1}`, y: [before, output.g2[i]] })) }],
        dados_origem: output.labels, nota_metodologica: 'O pareamento segue a ordem das linhas confirmadas no teste.',
      }));
    }
    return figures;
  }
  if (scope === 'mann-whitney') {
    const output = input as MannWhitneyEngineOutput;
    return descriptiveFigures(context, [output.groupA, output.groupB].flatMap((values, i) => values.map((y) => ({ y, group: output.labels[i] }))),
      { outcome: output.headers.outcome, group: output.headers.group });
  }
  if (scope === 'anova-tukey' || scope === 'kruskal-dunn') {
    const output = input as AnovaEngineOutput | KruskalEngineOutput;
    const figures = descriptiveFigures(context, output.groupOrder.flatMap((group) => output.groups[group].map((y) => ({ y, group }))),
      { outcome: output.headers.outcome, group: output.headers.group });
    if (output.pairwise?.length) {
      const pairs = new Map(output.pairwise.flatMap(({ groupA, groupB, pAdj }) => [[JSON.stringify([groupA, groupB]), pAdj], [JSON.stringify([groupB, groupA]), pAdj]] as Array<[string, number]>));
      figures.push(figure(context, 'posthoc-heatmap', 'heatmap', 'Heatmap de comparações entre grupos', output.groupOrder.reduce((n, key) => n + output.groups[key].length, 0), {
        descricao: 'Cada célula mostra o p ajustado da comparação entre dois grupos. Células mais intensas indicam p menor.',
        exemplo: 'Na célula A × B, p ajustado de 0,02 indica evidência de diferença ao nível de 5%, após o ajuste do teste.',
        xLabel: 'Grupo', yLabel: 'Grupo', heatmapPValues: true,
        series: output.groupOrder.map((name) => ({ name, data: output.groupOrder.map((x) => ({ x, y: pairs.get(JSON.stringify([name, x])) ?? null })) })),
        nota_metodologica: scope === 'anova-tukey' ? 'P-valores ajustados pelo teste de Tukey já calculado na análise. Diagonal sem comparação.' : 'P-valores de Dunn com ajuste de Holm já calculados na análise. Diagonal sem comparação.',
      }));
    }
    return figures;
  }
  if (scope.startsWith('correlacao-')) {
    const output = input as CorrelacaoEngineOutput;
    const world = isWorldLocationColumn('Entidade', output.labels ?? []);
    const extras = detectBasicTableExtras(tableContext, output.y.length, output.headers);
    const rows: FigureObservation[] = output.y.map((y, i) => ({
      y,
      x: output.x[i],
      country: world ? output.labels?.[i] : (extras && extras.countryColIdx >= 0 ? extras.rows[i]?.[extras.countryColIdx] : undefined),
      uf: !world && resolveBrazilianUf(output.labels?.[i] ?? '').status === 'matched'
        ? output.labels?.[i]
        : (extras && extras.ufColIdx >= 0 ? extras.rows[i]?.[extras.ufColIdx] : undefined),
      time: extras?.timeCol ? normalizeFigureTimeLabel(extras.rows[i]?.[extras.timeCol.index]) : undefined,
      group: extras?.groupCol ? extras.rows[i]?.[extras.groupCol.index]?.trim() || undefined : undefined,
    }));
    const figures = descriptiveFigures(context, rows, {
      outcome: output.headers[1],
      x: output.headers[0],
      time: extras?.timeCol?.name,
      group: extras?.groupCol?.name,
    });
    figures.push(...descriptiveFigures(context, output.x.map((y) => ({ y })), { outcome: output.headers[0] })
      .map((figure) => ({ ...figure, figure_id: `exposure-${figure.figure_id}`, titulo: `${figure.titulo} · ${output.headers[0]}` })));
    return figures;
  }
  if (scope === 'qui-quadrado') {
    const output = input as QuiQuadradoEngineOutput;
    return contingencyFigures(context, output.dataset.table, output.dataset.rowLabels, output.dataset.colLabels, output.dataset.columnHeaders);
  }
  if (scope.startsWith('prais-winsten-')) {
    const output = input as PraisEngineOutput;
    const rows = output.dataset.values.map((y, i) => ({
      y, x: output.dataset.time[i], time: output.dataset.orderedRows[i]?.timeLabel ?? String(output.dataset.time[i]),
      fitted: output.model.scale === 'log' ? Math.log10(output.fitted[i]) : output.fitted[i], residual: output.residuals[i],
    }));
    const figures = descriptiveFigures(context, rows, { outcome: output.dataset.yHeaderLabel, time: output.dataset.timeHeaderLabel });
    figures.push(...regressionDiagnosticFigures(context, rows.map((row) => ({
      ...row, y: output.model.scale === 'log' ? Math.log10(row.y) : row.y,
    })), output.model.scale === 'log' ? `log10(${output.dataset.yHeaderLabel})` : output.dataset.yHeaderLabel));
    return figures;
  }
  if (scope === 'poisson' || scope === 'binomial-negativa' || scope === 'logistica') {
    const output = input as PoissonEngineOutput | BinomialNegativaEngineOutput | LogisticaEngineOutput;
    const { dataset, result } = output;
    const extras = detectBasicTableExtras(tableContext, dataset.y.length, [dataset.outcomeHeader]);
    const rows: FigureObservation[] = dataset.y.map((y, i) => {
      const row = dataset.design.matrix[i];
      const eta = row.reduce((sum, cell, j) => sum + cell * result.coefficients[j].beta, dataset.design.offset?.[i] ?? 0);
      const fitted = scope === 'logistica' ? 1 / (1 + Math.exp(-eta)) : Math.exp(eta);
      const theta = 'theta' in result ? result.theta : undefined;
      const variance = scope === 'logistica' ? fitted * (1 - fitted) : fitted * (1 + (theta ? fitted / theta : 0));
      const rawRow = extras?.rows[i];
      return {
        y,
        x: row[1],
        fitted,
        residual: variance > 0 ? (y - fitted) / Math.sqrt(variance) : undefined,
        denominator: dataset.design.offset ? Math.exp(dataset.design.offset[i]) : undefined,
        time: rawRow && extras?.timeCol ? normalizeFigureTimeLabel(rawRow[extras.timeCol.index]) : undefined,
        uf: rawRow && extras && extras.ufColIdx >= 0 ? rawRow[extras.ufColIdx] : undefined,
        country: rawRow && extras && extras.countryColIdx >= 0 ? rawRow[extras.countryColIdx] : undefined,
        group: rawRow && extras?.groupCol ? rawRow[extras.groupCol.index]?.trim() || undefined : undefined,
      };
    });
    const xHeader = dataset.predictorHeaders.find((h) => h !== extras?.timeCol?.name) ?? dataset.predictorHeaders[0];
    const coefficients = result.coefficients.filter(({ term }) => term !== '(Intercept)');
    const modelFigure = figure(context, 'model-coefficients', 'forest', 'Associações e IC95%', dataset.n, {
      descricao: 'Cada ponto representa a associação estimada e o segmento mostra o intervalo de confiança de 95%.',
      exemplo: 'Um intervalo que cruza 1 inclui a ausência de associação. A decisão estatística usa o α escolhido na análise.',
      xLabel: `${scope === 'logistica' ? 'Odds ratio' : dataset.design.offset ? 'Razão de taxas' : 'Razão de médias'} (escala log)`, yLabel: 'Preditores',
      rowLabels: coefficients.map(({ term }) => term), exponentiateX: true, reference: 0,
      series: coefficients.map(({ term, beta, se }, i) => ({ name: term, data: [
        { x: beta - 1.959963984540054 * se, y: i }, { x: beta, y: i }, { x: beta + 1.959963984540054 * se, y: i },
      ] })),
    });
    const calibration: StatisticalFigure[] = [];
    if (scope === 'logistica') {
      const sorted = [...rows].sort((a, b) => a.fitted! - b.fitted!);
      const binCount = Math.min(10, sorted.length);
      const bins = Array.from({ length: binCount }, (_, i) => {
        const bin = sorted.slice(Math.floor(i * sorted.length / binCount), Math.floor((i + 1) * sorted.length / binCount));
        return { x: bin.reduce((sum, row) => sum + row.fitted!, 0) / bin.length, y: bin.reduce((sum, row) => sum + row.y, 0) / bin.length, n: bin.length };
      });
      calibration.push(figure(context, 'calibration', 'line', 'Probabilidade prevista e proporção observada', dataset.n, {
        descricao: 'Compara a proporção de eventos observada e a probabilidade média prevista em faixas de mesmo tamanho.',
        exemplo: 'Pontos próximos da diagonal indicam boa concordância nessas faixas; este gráfico não substitui validação externa.',
        xLabel: 'Probabilidade média prevista', yLabel: 'Proporção observada de eventos',
        series: [{ name: 'Observado por faixa', data: bins }, { name: 'Concordância ideal', data: [{ x: 0, y: 0 }, { x: 1, y: 1 }] }],
        nota_metodologica: 'Faixas por ordem da probabilidade ajustada, calculadas com todas as observações. Avaliação descritiva na própria amostra de ajuste.',
      }));
    }
    return [
      modelFigure, ...calibration,
      ...descriptiveFigures(context, rows, {
        outcome: dataset.outcomeHeader,
        x: xHeader,
        time: extras?.timeCol?.name,
        group: extras?.groupCol?.name,
        measure: dataset.design.offset ? 'rate' : scope === 'logistica' ? 'percent' : 'sum',
      }),
      ...regressionDiagnosticFigures(context, rows, dataset.outcomeHeader),
    ];
  }
  return [];
}
