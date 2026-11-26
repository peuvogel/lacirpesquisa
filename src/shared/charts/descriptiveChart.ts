import { isMissing, numericCell } from '@/features/advanced-analysis/dataset';
import { normalizeFigureTimeLabel } from './figureAutoDetect';
import { summarizeBoxPlot } from './chartFactories/boxPlotChart';
import { figure, type FigureContext, type FigurePoint, type StatisticalFigure } from './statisticalFigures';

export type DescriptiveKind = 'bar' | 'line' | 'scatter' | 'histogram' | 'boxPlot' | 'heatmap' | 'ecdf';
export type DescriptiveMeasure = 'count' | 'percent' | 'mean' | 'median' | 'sum' | 'proportion' | 'rate';
export interface FigureDataset {
  headers: string[];
  rows: string[][];
  name?: string;
  version?: string;
  scope?: string;
  kinds?: Array<'numeric' | 'category' | 'time'>;
}
export interface DescriptiveChartSpec {
  kind: DescriptiveKind;
  x?: string;
  y?: string;
  group?: string;
  measure: DescriptiveMeasure;
  denominator?: string;
  multiplier?: number;
  bins?: number;
}
export interface SavedDescriptiveChart { id: string; spec: DescriptiveChartSpec }
export const DESCRIPTIVE_TYPES: Array<{ value: DescriptiveKind; label: string }> = [
  { value: 'bar', label: 'Barras' }, { value: 'line', label: 'Linhas / evolução' },
  { value: 'scatter', label: 'Dispersão (X × Y)' }, { value: 'histogram', label: 'Histograma' },
  { value: 'boxPlot', label: 'Boxplot' }, { value: 'heatmap', label: 'Mapa de calor' }, { value: 'ecdf', label: 'Distribuição acumulada' },
];
export const DESCRIPTIVE_MEASURES: Array<{ value: DescriptiveMeasure; label: string }> = [
  { value: 'count', label: 'Número de observações' }, { value: 'percent', label: '% do total de observações' },
  { value: 'mean', label: 'Média' }, { value: 'median', label: 'Mediana' }, { value: 'sum', label: 'Soma' },
  { value: 'proportion', label: 'Percentual de eventos (0/1)' }, { value: 'rate', label: 'Taxa com denominador' },
];
export function needsMeasureVariable(spec: DescriptiveChartSpec) {
  return ['scatter', 'boxPlot'].includes(spec.kind) || ['bar', 'line', 'heatmap'].includes(spec.kind) && !['count', 'percent'].includes(spec.measure);
}
export function figureColumnKinds(data: FigureDataset): NonNullable<FigureDataset['kinds']> {
  return data.headers.map((name, i) => {
    if (data.kinds?.[i]) return data.kinds[i];
    const sample = data.rows.slice(0, 200).map((row) => row[i] ?? '').filter((cell) => !isMissing(cell));
    if (/^(ano|year|data|date|mes|month|tempo|periodo|competencia)(_|$)/i.test(name)) return 'time';
    return sample.length && sample.every((cell) => numericCell(cell) !== null) ? 'numeric' : 'category';
  });
}
export function defaultDescriptiveSpec(data: FigureDataset): DescriptiveChartSpec {
  const kinds = figureColumnKinds(data);
  const numeric = data.headers.filter((_, i) => kinds[i] === 'numeric');
  const category = data.headers.find((_, i) => kinds[i] !== 'numeric');
  if (category) return { kind: 'bar', x: category, y: numeric[0], measure: numeric.length ? 'mean' : 'count' };
  if (numeric.length > 1) return { kind: 'scatter', x: numeric[0], y: numeric[1], measure: 'mean' };
  if (numeric.length) return { kind: 'histogram', x: numeric[0], measure: 'count', bins: 20 };
  return { kind: 'bar', x: data.headers[0], measure: 'count' };
}
export function changeDescriptiveKind(data: FigureDataset, spec: DescriptiveChartSpec, kind: DescriptiveKind): DescriptiveChartSpec {
  const kinds = figureColumnKinds(data);
  const numeric = data.headers.filter((_, i) => kinds[i] === 'numeric');
  const categorical = data.headers.find((_, i) => kinds[i] !== 'numeric');
  const numericX = ['scatter', 'histogram', 'ecdf'].includes(kind);
  const x = numericX ? numeric.includes(spec.x ?? '') ? spec.x : numeric[0]
    : kind === 'boxPlot' ? spec.x && !numeric.includes(spec.x) ? spec.x : categorical
    : spec.x ?? categorical ?? data.headers[0];
  const y = numeric.includes(spec.y ?? '') && (kind !== 'scatter' || spec.y !== x) ? spec.y
    : numeric.find((name) => name !== x) ?? numeric[0];
  return { ...spec, kind, x, y,
    group: kind === 'heatmap' ? spec.group && spec.group !== x ? spec.group : data.headers.find((name) => name !== x) : kind === 'boxPlot' ? undefined : spec.group,
    measure: ['histogram', 'ecdf'].includes(kind) ? 'count' : spec.measure,
  };
}
export function readDescriptiveCharts(raw: unknown): SavedDescriptiveChart[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  return raw.flatMap((entry) => {
    if (!entry || typeof entry !== 'object' || typeof entry.id !== 'string' || seen.has(entry.id) || !entry.spec) return [];
    const spec = entry.spec as DescriptiveChartSpec;
    if (!DESCRIPTIVE_TYPES.some(({ value }) => value === spec.kind) || !DESCRIPTIVE_MEASURES.some(({ value }) => value === spec.measure)) return [];
    if (['x', 'y', 'group', 'denominator'].some((key) => spec[key as keyof DescriptiveChartSpec] !== undefined && typeof spec[key as keyof DescriptiveChartSpec] !== 'string')) return [];
    seen.add(entry.id);
    return [{ id: entry.id, spec: { kind: spec.kind, measure: spec.measure, x: spec.x, y: spec.y, group: spec.group, denominator: spec.denominator,
      ...(Number.isFinite(spec.bins) ? { bins: Math.max(5, Math.min(80, Math.round(spec.bins!))) } : {}),
      ...(Number.isFinite(spec.multiplier) && spec.multiplier! > 0 ? { multiplier: spec.multiplier } : {}),
    } }];
  }).slice(0, 32);
}

const compare = new Intl.Collator('pt-BR', { numeric: true }).compare;
const quantile = (sorted: number[], p: number) => { const pos = (sorted.length - 1) * p; return sorted[Math.floor(pos)] + (sorted[Math.ceil(pos)] - sorted[Math.floor(pos)]) * (pos % 1); };

/** Rebuilds real values from the entire chosen table, never from plotted samples. */
export function buildDescriptiveChart(data: FigureDataset, spec: DescriptiveChartSpec, context: FigureContext, id: string): StatisticalFigure {
  const column = (name?: string, required = true) => {
    const index = name ? data.headers.indexOf(name) : -1;
    if (required && index < 0) throw new Error(`Selecione uma coluna válida${name ? `: ${name}` : ''}.`);
    return index;
  };
  const kind = spec.kind;
  const numericX = ['scatter', 'histogram', 'ecdf'].includes(kind);
  const xi = column(spec.x, kind !== 'boxPlot');
  const yi = column(spec.y, needsMeasureVariable(spec));
  const gi = column(spec.group, kind === 'heatmap');
  const di = column(spec.denominator, spec.measure === 'rate' && ['bar', 'line', 'heatmap'].includes(kind));
  if (kind === 'heatmap' && spec.x === spec.group) throw new Error('Escolha colunas diferentes nos dois eixos do mapa de calor.');
  if (kind === 'scatter' && spec.x === spec.y) throw new Error('Escolha variáveis diferentes nos eixos X e Y.');
  const multiplier = spec.multiplier ?? 100_000;
  if (!(multiplier > 0) || !Number.isFinite(multiplier)) throw new Error('Informe um multiplicador positivo para a taxa.');
  const measures = ['bar', 'line', 'heatmap'].includes(kind);
  const needsY = needsMeasureVariable(spec);
  const kinds = figureColumnKinds(data);
  const rows: Array<{ x: string | number; y?: number; group: string; denominator?: number }> = [];
  let excluded = 0;
  for (const row of data.rows) {
    const rawX = xi < 0 ? 'Total' : row[xi] ?? '';
    const x = numericX ? numericCell(rawX) : kinds[xi] === 'time' ? normalizeFigureTimeLabel(rawX) : rawX.trim();
    const y = needsY ? numericCell(row[yi] ?? '') : undefined;
    const denominator = measures && spec.measure === 'rate' ? numericCell(row[di] ?? '') : undefined;
    const rawGroup = gi < 0 ? 'Total' : row[gi] ?? '';
    if (x === null || x === undefined || x === '' || typeof x === 'string' && isMissing(x) || needsY && y === null
      || denominator !== undefined && (denominator === null || denominator <= 0 || (y ?? -1) < 0)) { excluded += 1; continue; }
    if (measures && spec.measure === 'proportion' && y !== 0 && y !== 1) throw new Error('Percentual de eventos requer uma variável codificada como 0 e 1.');
    rows.push({ x, y: y ?? undefined, denominator: denominator ?? undefined, group: isMissing(rawGroup) ? 'Sem informação' : rawGroup.trim() });
  }
  if (!rows.length) throw new Error('Não há observações válidas para as variáveis escolhidas. Revise as colunas e os dados ausentes.');
  const seriesGroups = new Map<string, typeof rows>();
  for (const row of rows) {
    const group = kind === 'boxPlot' ? String(row.x) : row.group;
    if (!seriesGroups.has(group)) seriesGroups.set(group, []);
    seriesGroups.get(group)!.push(row);
  }
  if (['scatter', 'line', 'histogram', 'ecdf', 'bar'].includes(kind) && seriesGroups.size > 40) throw new Error('Há mais de 40 séries. Remova a separação por grupos ou escolha uma coluna com menos categorias.');
  const groups = [...seriesGroups].sort(([a], [b]) => compare(a, b));
  const field = needsY ? spec.y! : spec.x!;
  const measureLabel = ({ count: 'Observações', percent: '% do total de observações', mean: `Média de ${field}`, median: `Mediana de ${field}`, sum: `Soma de ${field}`, proportion: 'Eventos (%)', rate: `Taxa por ${multiplier.toLocaleString('pt-BR')}` })[spec.measure];
  const summarize = (items: typeof rows): number => {
    if (spec.measure === 'count') return items.length;
    if (spec.measure === 'percent') return 100 * items.length / rows.length;
    const sum = items.reduce((n, { y }) => n + y!, 0);
    if (spec.measure === 'sum') return sum;
    if (spec.measure === 'median') return quantile(items.map(({ y }) => y!).sort((a, b) => a - b), .5);
    if (spec.measure === 'rate') return multiplier * sum / items.reduce((n, { denominator }) => n + denominator!, 0);
    return sum / items.length * (spec.measure === 'proportion' ? 100 : 1);
  };
  const sourceColumns = [spec.x, needsY ? spec.y : undefined, kind !== 'boxPlot' ? spec.group : undefined, measures && spec.measure === 'rate' ? spec.denominator : undefined].filter((s): s is string => !!s);
  const common = { descricao: `Gráfico descritivo de ${sourceColumns.join(' × ')}.`,
    exemplo: 'Troque as colunas em Dados e eixos para recalcular a figura.', dados_origem: [...new Set(sourceColumns)],
    grupo: (kind === 'boxPlot' ? spec.x : spec.group) ?? '', descriptiveSpec: spec,
    nota_metodologica: `${rows.length.toLocaleString('pt-BR')} de ${data.rows.length.toLocaleString('pt-BR')} observações da base disponíveis nesta figura. ${excluded} excluídas por valores ausentes ou incompatíveis nos campos escolhidos. ${data.scope ?? ''} ${spec.measure === 'rate' ? 'Taxa = soma dos numeradores / soma dos denominadores × multiplicador.' : spec.measure === 'percent' ? 'Percentuais calculados sobre todas as observações válidas desta figura.' : ''} Análise descritiva.`,
  };
  if (kind === 'scatter') return figure(context, id, 'scatter', `${spec.y} por ${spec.x}`, rows.length, {
    ...common, xLabel: spec.x!, yLabel: spec.y!, series: groups.map(([name, items]) => ({ name, data: items.map(({ x, y }) => ({ x, y: y! })) })),
  });
  if (kind === 'histogram') {
    let low = Infinity; let high = -Infinity;
    for (const row of rows) { low = Math.min(low, row.x as number); high = Math.max(high, row.x as number); }
    const bins = high === low ? 1 : Math.max(5, Math.min(80, Math.round(spec.bins ?? 20)));
    const start = high === low ? low - .5 : low; const width = high === low ? 1 : (high - low) / bins;
    const formatter = new Intl.NumberFormat('pt-BR', { maximumSignificantDigits: 12 });
    const rawLabels = Array.from({ length: bins }, (_, i) => `${formatter.format(start + i * width)}–${formatter.format(start + (i + 1) * width)}`);
    const labels = new Set(rawLabels).size === bins ? rawLabels : rawLabels.map((label, i) => `${i + 1} · ${label}`);
    return figure(context, id, 'bar', `Distribuição de ${spec.x}`, rows.length, { ...common, xLabel: spec.x!, yLabel: 'Observações',
      series: groups.map(([name, items]) => {
        const counts = Array<number>(bins).fill(0);
        for (const { x } of items) counts[Math.min(bins - 1, Math.floor(((x as number) - start) / width))] += 1;
        return { name, data: counts.map((y, i) => ({ x: labels[i], y })) };
      }),
    });
  }
  if (kind === 'boxPlot') {
    const boxes: FigurePoint[] = []; const outliers: FigurePoint[] = [];
    for (const [name, items] of groups) {
      const box = summarizeBoxPlot(items.map(({ y }) => y!));
      boxes.push({ x: name, y: [box.low, box.q1, box.median, box.q3, box.high], n: items.length });
      for (const y of box.outliers) outliers.push({ x: name, y });
    }
    return figure(context, id, 'boxPlot', `${spec.y}${spec.x ? ` por ${spec.x}` : ''}`, rows.length, { ...common, xLabel: spec.x ?? 'Total', yLabel: spec.y!,
      series: [{ name: spec.y!, type: 'boxPlot', data: boxes }, { name: 'Valores extremos', type: 'scatter', data: outliers }],
    });
  }
  if (kind === 'ecdf') return figure(context, id, 'line', `Distribuição acumulada de ${spec.x}`, rows.length, { ...common, xLabel: spec.x!, yLabel: 'Observações acumuladas (%)', step: true,
    series: groups.map(([name, items]) => ({ name, data: items.map(({ x }) => x as number).sort((a, b) => a - b).map((x, i) => ({ x, y: 100 * (i + 1) / items.length })) })),
  });
  const categories = [...new Set(rows.map(({ x }) => x))].sort((a, b) => typeof a === 'number' && typeof b === 'number' ? a - b : compare(String(a), String(b)));
  const sparse = categories.length * groups.length > 100_000;
  const series = groups.map(([name, items]) => {
    const byX = new Map<string | number, typeof rows>();
    for (const row of items) { if (!byX.has(row.x)) byX.set(row.x, []); byX.get(row.x)!.push(row); }
    const xs = sparse ? [...byX.keys()].sort((a, b) => compare(String(a), String(b))) : categories;
    return { name, data: xs.map((x) => ({ x, y: byX.has(x) ? summarize(byX.get(x)!) : ['count', 'percent'].includes(spec.measure) ? 0 : null, n: byX.get(x)?.length ?? 0 })) };
  });
  return figure(context, id, kind, `${measureLabel} por ${spec.x}`, rows.length, {
    ...common, xLabel: spec.x!, yLabel: kind === 'heatmap' ? spec.group! : measureLabel, series,
    horizontal: kind === 'bar' && categories.length > 8,
  });
}

export function automaticDescriptiveSpec(source: StatisticalFigure, data: FigureDataset): DescriptiveChartSpec | undefined {
  if (source.descriptiveSpec) return source.descriptiveSpec;
  const has = (name?: string) => !!name && data.headers.includes(name);
  const y = source.dados_origem.find((name) => name !== source.grupo && has(name));
  const group = has(source.grupo) ? source.grupo : undefined;
  if (source.figure_id === 'outcome-histogram' && has(source.xLabel)) return { kind: 'histogram', x: source.xLabel, measure: 'count', bins: 20 };
  if (source.figure_id === 'outcome-ecdf' && has(source.xLabel)) return { kind: 'ecdf', x: source.xLabel, measure: 'count' };
  if (source.figure_id === 'outcome-boxplot' && has(source.yLabel)) return { kind: 'boxPlot', x: group, y: source.yLabel, measure: 'mean' };
  if (source.figure_id === 'exposure-outcome' && has(source.xLabel) && has(source.yLabel)) return { kind: 'scatter', x: source.xLabel, y: source.yLabel, group, measure: 'mean' };
  if (source.figure_id === 'group-size' && group) return { kind: 'bar', x: group, measure: 'count' };
  if (source.figure_id === 'group-outcome' && group && y && !/taxa|evento/i.test(source.yLabel)) return { kind: 'bar', x: group, y, measure: /total|soma/i.test(source.yLabel) ? 'sum' : 'mean' };
  return undefined;
}
