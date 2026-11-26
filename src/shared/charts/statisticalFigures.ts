import { CONTINENTS, isWorldLocationColumn, resolveWorldLocation } from '@/geo/worldLocations';
import { resolveBrazilianUf } from '@/geo/brazilianUf';
import { UF_LIST } from '@/routes/mapas/ufCodes';
import { summarizeBoxPlot } from './chartFactories/boxPlotChart';
import type { DescriptiveChartSpec } from './descriptiveChart';
import { detectTerritoryFromValues, normalizeHealthRegionCode, normalizeMunicipioCode, type TerritoryAggregate, type TerritoryLevel } from '@/geo/territory/territory';

export type FigureKind = 'bar' | 'line' | 'scatter' | 'boxPlot' | 'heatmap' | 'dumbbell' | 'forest' | 'rangeArea' | 'brazilMap' | 'worldMap' | 'brazilTerritoryMap';
export interface FigurePoint {
  x: string | number;
  y: number | number[] | null;
  label?: string;
  color?: string;
  n?: number;
  /** Numerador para reagregar mapas territoriais (eventos ou soma do desfecho). */
  sum?: number;
  /** Denominador para reagregar mapas territoriais (população, pessoas-ano ou contagem). */
  weight?: number;
}
export interface FigureSeries {
  name: string;
  type?: 'line' | 'scatter' | 'rangeArea' | 'boxPlot';
  data: FigurePoint[];
}
export interface FigureContext {
  statistic: string;
  source: string;
  version: string;
}
export interface StatisticalFigure {
  figure_id: string;
  tipo_apexcharts: FigureKind;
  titulo: string;
  descricao: string;
  exemplo: string;
  unidade: string;
  grupo: string;
  dados_origem: string[];
  estatistica_id: string;
  n: number;
  nota_metodologica: string;
  fonte: string;
  data_version: string;
  xLabel: string;
  yLabel: string;
  series: FigureSeries[];
  horizontal?: boolean;
  stacked?: boolean;
  step?: boolean;
  reference?: number;
  rowLabels?: string[];
  exponentiateX?: boolean;
  mapLevel?: 'country' | 'continent';
  /** Grão dos códigos em mapas territoriais do Brasil. */
  territoryLevel?: TerritoryLevel;
  /** Regra de reagregação dos pontos territoriais para níveis superiores. */
  territoryAggregate?: TerritoryAggregate;
  /** Legenda categórica (ex.: quadrantes do Moran local). Quando presente, as cores vêm de cada ponto. */
  categoricalLegend?: Array<{ label: string; color: string }>;
  heatmapPValues?: boolean;
  colorDomain?: [number, number];
  /** Teto fixo do eixo de valores (ex.: 100 em barras de composição que somam 100%; sem ele o Apex arredonda para 120). */
  valueMax?: number;
  descriptiveSpec?: DescriptiveChartSpec;
}
export interface FigureObservation {
  y: number;
  x?: number;
  group?: string;
  uf?: string;
  country?: string;
  /** Código territorial normalizado (município com 6 dígitos ou Região de Saúde com 5). */
  territory?: string;
  territoryLevel?: TerritoryLevel;
  time?: string;
  denominator?: number;
  fitted?: number;
  residual?: number;
}
export interface DescriptiveFigurePlan {
  outcome: string;
  x?: string;
  group?: string;
  time?: string;
  measure?: 'mean' | 'sum' | 'percent' | 'rate';
  multiplier?: number;
}
export const MAX_FIGURE_POINTS = 2000;

export function figure(
  context: FigureContext, id: string, kind: FigureKind, title: string, n: number,
  fields: Pick<StatisticalFigure, 'descricao' | 'exemplo' | 'xLabel' | 'yLabel' | 'series'> & Partial<StatisticalFigure>,
): StatisticalFigure {
  return {
    figure_id: id, tipo_apexcharts: kind, titulo: title,
    unidade: fields.yLabel, grupo: '', dados_origem: [], estatistica_id: context.statistic, n,
    nota_metodologica: '', fonte: context.source, data_version: context.version,
    ...fields,
  };
}

function limited<T>(values: T[], limit = MAX_FIGURE_POINTS): T[] {
  if (values.length <= limit) return values;
  return Array.from({ length: limit }, (_, index) => values[Math.round(index * (values.length - 1) / (limit - 1))]);
}

function displayNote(shown: number, total: number) {
  return shown < total ? `${shown.toLocaleString('pt-BR')} de ${total.toLocaleString('pt-BR')} pontos exibidos em posições regulares da ordem dos dados.` : '';
}

function groupRows(rows: FigureObservation[]) {
  const groups = new Map<string, FigureObservation[]>();
  for (const row of rows) {
    const key = row.group ?? 'Total';
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key)!.push(row);
  }
  return [...groups].sort(([a], [b]) => a.localeCompare(b, 'pt-BR', { numeric: true }));
}

function histogram(values: number[]) {
  let minimum = Infinity;
  let maximum = -Infinity;
  for (const value of values) {
    minimum = Math.min(minimum, value);
    maximum = Math.max(maximum, value);
  }
  const bins = minimum === maximum ? 1 : Math.min(40, Math.ceil(Math.log2(values.length) + 1));
  const width = minimum === maximum ? 1 : (maximum - minimum) / bins;
  const start = minimum === maximum ? minimum - .5 : minimum;
  const counts = Array<number>(bins).fill(0);
  for (const value of values) counts[Math.min(bins - 1, Math.floor((value - start) / width))] += 1;
  return counts.map((count, index) => {
    const low = start + index * width;
    const high = start + (index + 1) * width;
    return { x: `${low.toLocaleString('pt-BR', { maximumSignificantDigits: 4 })}–${high.toLocaleString('pt-BR', { maximumSignificantDigits: 4 })}`, y: count,
      label: `[${low}, ${high}${index === bins - 1 ? ']' : ')'}` };
  });
}

function aggregate(rows: FigureObservation[], plan: DescriptiveFigurePlan): number | null {
  const sum = rows.reduce((total, row) => total + row.y, 0);
  if (plan.measure === 'rate') {
    const denominator = rows.reduce((total, row) => total + (row.denominator ?? 0), 0);
    return denominator > 0 ? sum / denominator * (plan.multiplier ?? 100000) : null;
  }
  if (plan.measure === 'sum') return sum;
  return sum / rows.length * (plan.measure === 'percent' ? 100 : 1);
}

function measureLabel(plan: DescriptiveFigurePlan) {
  if (plan.measure === 'rate') return `Taxa por ${(plan.multiplier ?? 100000).toLocaleString('pt-BR')}`;
  if (plan.measure === 'sum') return `Total de ${plan.outcome}`;
  if (plan.measure === 'percent') return 'Evento (%)';
  return `Média de ${plan.outcome}`;
}

export function descriptiveFigures(context: FigureContext, rows: FigureObservation[], plan: DescriptiveFigurePlan): StatisticalFigure[] {
  if (!rows.length) return [];
  if (rows.some(({ y, denominator }) => !Number.isFinite(y) || denominator !== undefined && (!Number.isFinite(denominator) || denominator <= 0))) {
    throw new Error('As figuras requerem desfechos finitos e denominadores positivos quando usados.');
  }
  const values = rows.map(({ y }) => y);
  const groups = groupRows(rows);
  const metadata = { dados_origem: [plan.outcome, plan.group, plan.x, plan.time].filter((value): value is string => !!value), grupo: plan.group ?? '' };
  const figures = [
    figure(context, 'outcome-histogram', 'bar', 'Distribuição do desfecho', rows.length, {
      ...metadata, descricao: 'Mostra quantas observações caem em cada faixa do desfecho.',
      exemplo: 'Uma barra alta em 0–5 dias indica que muitas internações duraram até 5 dias.',
      xLabel: plan.outcome, yLabel: 'Observações', series: [{ name: 'Frequência', data: histogram(values) }],
      nota_metodologica: 'Faixas calculadas com todas as observações incluídas. O limite superior entra apenas na última faixa.',
    }),
  ];
  // Caixa por grupo só quando cada grupo tem ao menos 3 valores: com 1 por grupo (ex.: uma taxa por UF) cada "caixa" vira
  // um traço e os nomes não cabem. Nesse caso, e com mais de 30 grupos, uma caixa só para a coorte.
  const boxPerGroup = groups.length <= 30 && groups.every(([, data]) => data.length >= 3);
  const boxGroups = boxPerGroup ? groups : [['Total', rows] as const];
  const boxes = boxGroups.map(([name, data]) => {
    const summary = summarizeBoxPlot(data.map(({ y }) => y));
    return { x: name, y: [summary.low, summary.q1, summary.median, summary.q3, summary.high], n: data.length };
  });
  const outliers = boxGroups.flatMap(([name, data]) => summarizeBoxPlot(data.map(({ y }) => y)).outliers.map((y) => ({ x: name, y })));
  figures.push(figure(context, 'outcome-boxplot', 'boxPlot', 'Boxplot do desfecho', rows.length, {
    ...metadata, descricao: 'A caixa contém os 50% centrais dos valores. O traço no meio é a mediana.',
    exemplo: 'Uma caixa mais alta mostra maior variação entre os valores centrais de um grupo.',
    xLabel: boxPerGroup ? plan.group ?? 'Coorte' : 'Coorte', yLabel: plan.outcome,
    series: [{ name: 'Distribuição', type: 'boxPlot', data: boxes }, { name: 'Valores extremos', type: 'scatter', data: limited(outliers) }],
    nota_metodologica: ['Quartis obtidos dos dados individuais. Bigodes até 1,5 vezes o intervalo interquartil.', displayNote(Math.min(outliers.length, MAX_FIGURE_POINTS), outliers.length)].filter(Boolean).join(' '),
  }));
  const sorted = [...values].sort((a, b) => a - b);
  const cumulative = sorted.map((x, index) => ({ x, y: 100 * (index + 1) / sorted.length }));
  figures.push(figure(context, 'outcome-ecdf', 'line', 'Distribuição acumulada', rows.length, {
    ...metadata, descricao: 'Para cada valor, mostra a porcentagem de observações que têm esse valor ou menos.',
    exemplo: 'Se a curva chega a 80% em 10 dias, oito de cada dez internações duraram até 10 dias.',
    xLabel: plan.outcome, yLabel: 'Observações acumuladas (%)', step: true,
    series: [{ name: 'Acumulado', data: limited(cumulative) }],
    nota_metodologica: displayNote(Math.min(cumulative.length, MAX_FIGURE_POINTS), cumulative.length),
  }));
  if (plan.group && groups.length > 1) {
    figures.push(figure(context, 'group-size', 'bar', 'Observações por grupo', rows.length, {
      ...metadata, descricao: 'Conta quantas observações de cada grupo entraram na figura.',
      exemplo: 'Uma barra com 200 representa 200 internações ou unidades do grupo, conforme a base.',
      xLabel: plan.group, yLabel: 'Observações', horizontal: true,
      series: [{ name: 'N', data: groups.map(([name, data]) => ({ x: name, y: data.length })) }],
    }));
    const groupMeasure = groups.map(([name, data]) => ({ x: name, y: aggregate(data, plan), n: data.length }));
    const label = measureLabel(plan);
    figures.push(figure(context, 'group-outcome', 'bar', 'Desfecho por grupo', rows.length, {
      ...metadata, descricao: 'Compara o resumo observado do desfecho em cada grupo.',
      exemplo: plan.measure === 'rate' ? 'Uma taxa de 30 significa 30 eventos por unidade populacional indicada no eixo.'
        : plan.measure === 'percent' ? 'Uma barra em 8% significa oito eventos a cada 100 observações daquele grupo.'
        : 'Uma média de 7 dias indica a permanência média entre as internações daquele grupo.',
      xLabel: plan.group, yLabel: label, horizontal: true, series: [{ name: label, data: groupMeasure }],
      nota_metodologica: plan.measure === 'rate' ? 'Taxas calculadas pela soma dos eventos dividida pela soma dos denominadores. Associação descritiva, sem ajuste.'
        : 'Resumos observados na coorte, sem ajuste por covariáveis.',
    }));
    const singlePeriod = new Set(rows.map(({ time }) => time).filter(Boolean)).size <= 1;
    if (singlePeriod && groups.every(([, observations]) => observations.length === 1)) {
      figures.push(figure(context, 'unit-ranking', 'bar', 'Unidades ordenadas pelo indicador', rows.length, {
        ...metadata, descricao: 'Ordena as unidades pelo indicador observado no período selecionado.',
        exemplo: 'Selecione um mesmo ano para comparar o indicador entre países ou UFs.',
        xLabel: plan.group, yLabel: label, horizontal: true,
        series: [{ name: label, data: [...groupMeasure].sort((a, b) => (b.y ?? -Infinity) - (a.y ?? -Infinity)) }],
        nota_metodologica: 'Uma observação por unidade e até um período. A comparabilidade das definições e dos denominadores depende da base selecionada.',
      }));
    }
  }
  const paired = rows.filter((row): row is FigureObservation & { x: number } => row.x !== undefined && Number.isFinite(row.x));
  if (plan.x && paired.length) {
    const points = limited(paired);
    const scatterGroups = groupRows(points);
    figures.push(figure(context, 'exposure-outcome', 'scatter', 'Exposição e desfecho', paired.length, {
      ...metadata, descricao: 'Cada ponto mostra a exposição e o desfecho de uma observação.',
      exemplo: 'Um ponto mais à direita e mais alto combina exposição maior com desfecho maior.',
      xLabel: plan.x, yLabel: plan.outcome,
      series: scatterGroups.map(([name, data]) => ({ name, data: data.map(({ x, y }) => ({ x: x!, y })) })),
      nota_metodologica: displayNote(points.length, paired.length),
    }));
  }
  const map = brazilMapFigure(context, rows, plan);
  if (map) figures.push(map);
  const territoryMap = brazilTerritoryFigure(context, rows, plan);
  if (territoryMap) figures.push(territoryMap);
  figures.push(...worldFigures(context, rows, plan));
  if (plan.time) figures.push(...temporalFigures(context, rows, plan));
  return figures;
}

/** Geographic summaries share the exact cohort and aggregation used by the other figures. */
export function brazilMapFigure(context: FigureContext, rows: FigureObservation[], plan: DescriptiveFigurePlan): StatisticalFigure | undefined {
  const tagged = rows.flatMap((row) => {
    const resolved = resolveBrazilianUf(row.uf ?? row.group ?? '');
    return resolved.status === 'matched' ? [{ ...row, uf: resolved.uf.sigla }] : [];
  });
  if (!tagged.length) return undefined;
  // An unlabeled group of arbitrary two-digit numbers is not evidence of geography.
  if (!rows.some(({ uf, group }) => uf || group && /[a-zÀ-ÿ]/i.test(group)) && !/uf|estado|federativ/i.test(plan.group ?? '')) return undefined;
  const periods = [...new Set(tagged.map(({ time }) => time).filter((time): time is string => !!time))].sort((a, b) => a.localeCompare(b, 'pt-BR', { numeric: true }));
  const perState = (values: typeof tagged) => {
    const grouped = new Map<string, typeof tagged>();
    for (const row of values) { if (!grouped.has(row.uf)) grouped.set(row.uf, []); grouped.get(row.uf)!.push(row); }
    return UF_LIST.map(({ sigla, name }) => {
      const values = grouped.get(sigla) ?? [];
      return { x: sigla, y: values.length ? aggregate(values, plan) : null, n: values.length, label: name };
    });
  };
  const label = measureLabel(plan);
  return figure(context, 'brazil-uf-heatmap', 'brazilMap', 'Mapa de calor do Brasil', tagged.length, {
    descricao: 'As cores comparam o indicador entre estados. Passe o mouse ou use o teclado para consultar cada UF. Quando há anos, escolha o período acima do mapa.',
    exemplo: 'Se a Bahia tiver uma taxa maior que São Paulo, receberá uma cor mais intensa. Cinza indica ausência de dados; zero continua sendo um valor válido.',
    xLabel: 'UF', yLabel: label, grupo: plan.group ?? 'UF', dados_origem: [plan.outcome, plan.group, plan.time].filter((value): value is string => !!value),
    series: [{ name: periods.length > 1 ? 'Todos os períodos' : periods[0] ?? 'Indicador', data: perState(tagged) },
      ...(periods.length > 1 ? periods.map((period) => ({ name: period, data: perState(tagged.filter(({ time }) => time === period)) })) : [])],
    nota_metodologica: `${label}. ${plan.measure === 'rate' ? 'Soma dos eventos dividida pela soma dos denominadores, com o multiplicador indicado.' : 'Agregação das observações incluídas na análise.'} ${periods.length > 1 ? 'Todos os períodos agrega os anos disponíveis; selecione um ano para comparações no mesmo período. ' : ''}${rows.length - tagged.length} observações sem UF reconhecida fora do mapa. UFs sem dados ficam em cinza. Malha territorial do IBGE, incluída no aplicativo.`,
  });
}

/** Regra de reagregação compatível com `aggregate` para o mapa territorial. */
export function territoryAggregateFor(plan: DescriptiveFigurePlan): TerritoryAggregate {
  if (plan.measure === 'rate') return { mode: 'ratio', scale: plan.multiplier ?? 100000 };
  if (plan.measure === 'sum') return { mode: 'sum', scale: 1 };
  return { mode: 'ratio', scale: plan.measure === 'percent' ? 100 : 1 };
}

/**
 * Mapa coroplético por município ou Região de Saúde. Cada ponto leva numerador e peso,
 * de modo que o visualizador possa reagregar para Região, Macrorregião de Saúde ou UF
 * somando eventos e denominadores (nunca pela média de taxas).
 */
export function brazilTerritoryFigure(context: FigureContext, rows: FigureObservation[], plan: DescriptiveFigurePlan): StatisticalFigure | undefined {
  let tagged = rows.flatMap((row) => row.territory && row.territoryLevel ? [{ ...row, code: row.territory, level: row.territoryLevel }] : []);
  if (!tagged.length) {
    const groupValues = [...new Set(rows.map(({ group }) => group ?? ''))].filter(Boolean);
    const level = detectTerritoryFromValues(plan.group, groupValues);
    if (!level) return undefined;
    const normalize = level === 'municipio' ? normalizeMunicipioCode : normalizeHealthRegionCode;
    tagged = rows.flatMap((row) => { const code = normalize(row.group); return code ? [{ ...row, code, level }] : []; });
  }
  if (tagged.length < 3) return undefined;
  const level = tagged[0].level;
  const sameLevel = tagged.filter((row) => row.level === level);
  const codes = new Set(sameLevel.map(({ code }) => code));
  if (codes.size < 3) return undefined;
  const aggregateRule = territoryAggregateFor(plan);
  const periods = [...new Set(sameLevel.map(({ time }) => time).filter((time): time is string => !!time))].sort((a, b) => a.localeCompare(b, 'pt-BR', { numeric: true }));
  const summarize = (values: typeof sameLevel) => {
    const grouped = new Map<string, typeof sameLevel>();
    for (const row of values) { if (!grouped.has(row.code)) grouped.set(row.code, []); grouped.get(row.code)!.push(row); }
    return [...grouped].map(([code, items]) => {
      const sum = items.reduce((total, row) => total + row.y, 0);
      const weight = plan.measure === 'rate' ? items.reduce((total, row) => total + (row.denominator ?? 0), 0) : items.length;
      return { x: code, y: aggregate(items, plan), n: items.length, sum, weight };
    });
  };
  const label = measureLabel(plan);
  const levelLabel = level === 'municipio' ? 'município' : 'Região de Saúde';
  return figure(context, level === 'municipio' ? 'brazil-municipio-map' : 'brazil-regiao-saude-map', 'brazilTerritoryMap',
    level === 'municipio' ? 'Mapa por município' : 'Mapa por Região de Saúde', sameLevel.length, {
      descricao: `As cores comparam o indicador por ${levelLabel}. Use o seletor para reagregar por Região de Saúde, Macrorregião de Saúde ou UF e para aproximar um estado.`,
      exemplo: 'Municípios em cinza não têm observação na base; zero continua sendo um valor válido e recebe cor.',
      xLabel: level === 'municipio' ? 'Município (IBGE)' : 'Região de Saúde', yLabel: label, grupo: plan.group ?? levelLabel,
      dados_origem: [plan.outcome, plan.group, plan.time].filter((value): value is string => !!value),
      territoryLevel: level, territoryAggregate: aggregateRule,
      series: [{ name: periods.length > 1 ? 'Todos os períodos' : periods[0] ?? 'Indicador', data: summarize(sameLevel) },
        ...(periods.length > 1 ? periods.map((period) => ({ name: period, data: summarize(sameLevel.filter(({ time }) => time === period)) })) : [])],
      nota_metodologica: `${label}. ${plan.measure === 'rate' ? 'Taxas pela soma dos eventos dividida pela soma dos denominadores, também ao reagregar.' : plan.measure === 'sum' ? 'Soma das observações.' : 'Resumo das observações; ao reagregar, usa a soma dos valores dividida pelo número de observações.'} Malha municipal IBGE e Regiões de Saúde 2024 (Ministério da Saúde) incluídas no aplicativo. ${rows.length - sameLevel.length} observações sem código territorial válido.`,
    });
}

export function worldFigures(context: FigureContext, rows: FigureObservation[], plan: DescriptiveFigurePlan): StatisticalFigure[] {
  if (!rows.some(({ country }) => country) && !isWorldLocationColumn(plan.group ?? '', rows.map(({ group }) => group ?? ''))) return [];
  const tagged = rows.flatMap((row) => {
    const location = resolveWorldLocation(row.country ?? row.group ?? '');
    if (location.kind === 'country') return [{ ...row, key: location.country.iso3, name: location.country.name, continent: location.country.continent }];
    return [];
  });
  const directContinents = rows.flatMap((row) => { const location = resolveWorldLocation(row.country ?? row.group ?? '');
    return location.kind === 'continent' ? [{ ...row, key: location.continent, name: CONTINENTS[location.continent] ?? 'Américas', continent: location.continent }] : []; });
  const data = tagged.length ? tagged : directContinents;
  if (!data.length) return [];
  const countryLevel = tagged.length > 0;
  const periods = [...new Set(data.map(({ time }) => time).filter((time): time is string => !!time))].sort((a, b) => a.localeCompare(b, 'pt-BR', { numeric: true }));
  const summarize = (observations: typeof data, continent = false) => {
    const grouped = new Map<string, typeof data>();
    for (const row of observations) { const key = continent ? row.continent : row.key; if (!grouped.has(key)) grouped.set(key, []); grouped.get(key)!.push(row); }
    return [...grouped].map(([key, values]) => ({ x: key, y: aggregate(values, plan), n: values.length,
      label: continent ? CONTINENTS[key] ?? 'Américas' : values[0].name, ...(key === 'BRA' ? { color: '#00C99B' } : {}) }));
  };
  const label = measureLabel(plan);
  const series = [{ name: periods.length > 1 ? 'Todos os períodos' : periods[0] ?? label, data: summarize(data) },
    ...(periods.length > 1 ? periods.map((period) => ({ name: period, data: summarize(data.filter(({ time }) => time === period)) })) : [])];
  const note = `${label}. ${plan.measure === 'rate' ? 'Taxas pela soma dos eventos dividida pela soma dos denominadores.' : 'Resumo dos valores disponíveis; médias sem denominador são não ponderadas.'} Países e totais continentais não são somados entre si. ${rows.length - data.length} observações fora desta escala geográfica. Sem dados é diferente de zero. Malha Natural Earth 1:50m incluída no aplicativo.`;
  const figures = [figure(context, 'world-country-heatmap', 'worldMap', countryLevel ? 'Mapa de calor mundial por país' : 'Mapa de calor por continente', data.length, {
    descricao: 'Compara o indicador entre países ou continentes. Selecione o ano e consulte cada território.',
    exemplo: 'Compare Brasil, Argentina e Estados Unidos no mesmo ano; a cor mais intensa indica maior valor do indicador informado.',
    xLabel: countryLevel ? 'País' : 'Continente', yLabel: label, mapLevel: countryLevel ? 'country' : 'continent', series,
    nota_metodologica: note, dados_origem: [plan.outcome, plan.group, plan.time].filter((value): value is string => !!value),
  })];
  const ranked = [...series[0].data].sort((a, b) => (b.y ?? -Infinity) - (a.y ?? -Infinity));
  const brazil = ranked.find(({ x }) => x === 'BRA');
  figures.push(figure(context, 'world-country-comparison', 'bar', countryLevel ? 'Comparação entre países e Brasil' : 'Comparação entre continentes', data.length, {
    descricao: 'Ordena os territórios pelo mesmo indicador. Quando presente, o Brasil ganha cor própria e uma linha de referência no seu valor.',
    exemplo: 'Uma barra acima do valor do Brasil representa indicador maior no conjunto de períodos selecionado na análise.',
    xLabel: countryLevel ? 'País' : 'Continente', yLabel: label, horizontal: true, reference: typeof brazil?.y === 'number' ? brazil.y : undefined,
    series: [{ name: label, data: ranked.map((point) => ({ ...point, x: point.label })) }], nota_metodologica: note,
  }));
  if (countryLevel) figures.push(figure(context, 'world-continent-comparison', 'bar', 'Indicador por continente', data.length, {
    descricao: 'Agrupa os países incluídos pelo continente e resume o indicador. A cobertura depende dos países presentes na base.',
    exemplo: 'Com numerador e denominador, o continente usa a soma dos eventos dividida pela soma dos denominadores dos países incluídos.',
    xLabel: 'Continente', yLabel: label, horizontal: true, series: [{ name: label, data: summarize(data, true).map((point) => ({ ...point, x: point.label })) }], nota_metodologica: note,
  }));
  const globalRows = rows.filter((row) => resolveWorldLocation(row.country ?? row.group ?? '').kind === 'world');
  const brazilRows = tagged.filter(({ key }) => key === 'BRA');
  if (brazilRows.length && globalRows.length) {
    const common = [...new Set(brazilRows.map(({ time }) => time ?? 'Conjunto analisado'))]
      .filter((period) => globalRows.some(({ time }) => (time ?? 'Conjunto analisado') === period)).sort();
    if (common.length) figures.push(figure(context, 'world-brazil-global', 'bar', 'Brasil e mundo nos mesmos períodos', brazilRows.filter(({ time }) => common.includes(time ?? 'Conjunto analisado')).length + globalRows.filter(({ time }) => common.includes(time ?? 'Conjunto analisado')).length, {
      descricao: 'Compara o indicador do Brasil com o valor mundial informado na própria base, nos períodos em que ambos estão disponíveis.',
      exemplo: 'Duas barras em 2020 comparam Brasil e mundo em 2020, sem usar países ausentes para inventar um total mundial.',
      xLabel: plan.time ?? 'Período', yLabel: label,
      series: [{ name: 'Brasil', data: common.map((period) => ({ x: period, y: aggregate(brazilRows.filter(({ time }) => (time ?? 'Conjunto analisado') === period), plan) })) },
        { name: 'Mundo (valor informado)', data: common.map((period) => ({ x: period, y: aggregate(globalRows.filter(({ time }) => (time ?? 'Conjunto analisado') === period), plan) })) }],
      nota_metodologica: 'O valor mundial vem de registros explicitamente identificados como Mundo, World ou WLD. Países não são somados ao agregado mundial. Somente períodos em comum.',
    }));
  }
  if (countryLevel && directContinents.length) {
    figures.push(figure(context, 'world-reported-continents', 'bar', 'Brasil e continentes informados na base', directContinents.length + brazilRows.length, {
      descricao: 'Mostra os indicadores continentais já informados na base e, quando disponível, o indicador do Brasil como referência.',
      exemplo: 'Compare o Brasil com o valor publicado para a América do Sul, mantendo cada indicador em sua escala geográfica.',
      xLabel: 'Território', yLabel: label, horizontal: true,
      series: [{ name: label, data: [...summarize(directContinents).map((point) => ({ ...point, x: point.label })),
        ...(brazilRows.length ? [{ x: 'Brasil', y: aggregate(brazilRows, plan), n: brazilRows.length, color: '#00C99B' }] : [])] }],
      nota_metodologica: 'Totais continentais fornecidos pela base; não são recalculados pela soma dos países. Todos os períodos disponíveis na análise.',
    }));
  }
  return figures;
}

export function temporalFigures(context: FigureContext, rows: FigureObservation[], plan: DescriptiveFigurePlan): StatisticalFigure[] {
  const dated = rows.filter(({ time }) => !!time);
  if (!dated.length) return [];
  const groups = groupRows(dated);
  const periods = [...new Set(dated.map(({ time }) => time!))].sort((a, b) => a.localeCompare(b, 'pt-BR', { numeric: true }));
  // Um período só (ex.: 24 países em 2021): a "evolução" seria um ponto solto e o heatmap uma coluna; não há série.
  if (periods.length < 2) return [];
  const sparse = groups.length * periods.length > 100_000;
  const totalsByTime = new Map<string, FigureObservation[]>();
  for (const row of dated) {
    if (!totalsByTime.has(row.time!)) totalsByTime.set(row.time!, []);
    totalsByTime.get(row.time!)!.push(row);
  }
  const series = groups.map(([group, observations]) => {
    const byTime = new Map<string, FigureObservation[]>();
    for (const row of observations) {
      if (!byTime.has(row.time!)) byTime.set(row.time!, []);
      byTime.get(row.time!)!.push(row);
    }
    return { name: group, data: (sparse ? [...byTime.keys()].sort((a, b) => a.localeCompare(b, 'pt-BR', { numeric: true })) : periods).map((period) => {
      const values = byTime.get(period);
      return { x: period, y: values ? aggregate(values, plan) : null, n: values?.length ?? 0 };
    }) };
  });
  const manyGroups = groups.length > 8;
  const lineSeries = manyGroups
    ? [{
      name: 'Total agregado',
      data: periods.map((period) => {
        const values = totalsByTime.get(period) ?? [];
        return { x: period, y: values.length ? aggregate(values, plan) : null, n: values.length };
      }),
    }]
    : series;
  const label = measureLabel(plan);
  const metadata = { dados_origem: [plan.outcome, plan.time!, ...plan.group ? [plan.group] : []], grupo: plan.group ?? '' };
  const figures = [
    figure(context, 'temporal-observed', 'line', 'Evolução por período', dated.length, {
      ...metadata,
      descricao: manyGroups
        ? 'Acompanha o indicador agregado em cada período ao longo do tempo.'
        : 'Acompanha o indicador em cada período, com uma linha por grupo.',
      exemplo: 'Uma linha que sobe entre 2020 e 2021 mostra aumento do indicador no período.',
      xLabel: plan.time!, yLabel: label, series: lineSeries,
      nota_metodologica: [
        manyGroups ? `Série agregada entre ${groups.length} grupos para legibilidade; consulte o heatmap para o detalhamento por grupo.` : '',
        `${rows.length - dated.length} observações sem período ficaram fora desta figura. Períodos sem observação permanecem ausentes.`,
      ].filter(Boolean).join(' '),
    }),
    figure(context, 'temporal-heatmap', 'heatmap', 'Heatmap de grupo por período', dated.length, {
      ...metadata, descricao: 'A cor de cada célula mostra a intensidade do indicador em um grupo e período.',
      exemplo: 'Uma célula mais escura na linha Bahia e coluna 2023 indica valor maior nessa combinação.',
      xLabel: plan.time!, yLabel: plan.group ?? 'Grupo', series,
      nota_metodologica: 'Cada célula usa o mesmo resumo da série temporal. Células sem observações permanecem ausentes.',
    }),
  ];
  if (periods.length >= 2 && groups.length > 1) {
    const first = periods[0];
    const last = periods.at(-1)!;
    const complete = series.filter(({ data }) => data[0]?.x === first && data.at(-1)?.x === last && data[0].y !== null && data.at(-1)!.y !== null);
    if (complete.length) {
      figures.push(figure(context, 'before-after', 'dumbbell', 'Primeiro e último período por grupo', dated.length, {
        ...metadata, descricao: 'Liga o valor do primeiro período ao valor do último em cada grupo.',
        exemplo: 'Um par 12 → 18 indica aumento de 12 para 18 entre os dois períodos indicados.',
        xLabel: label, yLabel: plan.group ?? 'Grupo', horizontal: true,
        series: [{ name: `${first} → ${last}`, data: complete.map(({ name, data }) => ({
          x: name, y: [data[0].y as number, data.at(-1)!.y as number],
        })) }],
        nota_metodologica: `Períodos ${first} e ${last}. ${groups.length - complete.length} grupos sem ambos os períodos ficaram fora. Comparação descritiva.`,
      }));
    }
  }
  return figures;
}

export function regressionDiagnosticFigures(context: FigureContext, rows: FigureObservation[], outcome: string): StatisticalFigure[] {
  const fitted = rows.filter((row): row is FigureObservation & { fitted: number } => row.fitted !== undefined && Number.isFinite(row.fitted));
  if (!fitted.length) return [];
  const shown = limited(fitted);
  const figures = [figure(context, 'observed-fitted', 'scatter', 'Observado e ajustado', fitted.length, {
    descricao: 'Compara o desfecho observado com o valor ajustado pelo modelo.',
    exemplo: 'Pontos perto da diagonal representam observações com valores ajustados próximos dos observados.',
    xLabel: 'Ajustado pelo modelo', yLabel: outcome,
    series: [{ name: 'Observações', data: shown.map(({ fitted, y }) => ({ x: fitted, y })) }],
    nota_metodologica: displayNote(shown.length, fitted.length), dados_origem: [outcome],
  })];
  const residuals = fitted.filter((row): row is typeof row & { residual: number } => row.residual !== undefined && Number.isFinite(row.residual));
  if (residuals.length) {
    const residualShown = limited(residuals);
    figures.push(figure(context, 'residual-fitted', 'scatter', 'Resíduos e valores ajustados', residuals.length, {
      descricao: 'Mostra em quais faixas de valores ajustados o modelo erra mais ou menos.',
      exemplo: 'Uma faixa em forma de funil sugere que a variação dos erros muda ao longo dos valores ajustados.',
      xLabel: 'Ajustado pelo modelo', yLabel: 'Resíduo', reference: 0,
      series: [{ name: 'Resíduos', data: residualShown.map(({ fitted, residual }) => ({ x: fitted, y: residual })) }],
      nota_metodologica: displayNote(residualShown.length, residuals.length), dados_origem: [outcome],
    }));
    figures.push(figure(context, 'residual-histogram', 'bar', 'Distribuição dos resíduos', residuals.length, {
      descricao: 'Conta os resíduos em faixas para mostrar assimetria e valores extremos.',
      exemplo: 'Uma cauda longa à direita mostra que algumas observações ficaram muito acima do valor ajustado.',
      xLabel: 'Resíduo', yLabel: 'Observações', series: [{ name: 'Frequência', data: histogram(residuals.map(({ residual }) => residual)) }],
      dados_origem: [outcome],
    }));
  }
  return figures;
}

export function contingencyFigures(context: FigureContext, table: number[][], rowLabels: string[], colLabels: string[],
  names: [string, string]): StatisticalFigure[] {
  const total = table.reduce((sum, row) => sum + row.reduce((subtotal, value) => subtotal + value, 0), 0);
  const counts = colLabels.map((name, column) => ({
    name, data: rowLabels.map((group, row) => ({ x: group, y: table[row][column] })),
  }));
  const percentages = colLabels.map((name, column) => ({
    name, data: rowLabels.map((group, row) => {
      const denominator = table[row].reduce((sum, value) => sum + value, 0);
      return { x: group, y: denominator ? 100 * table[row][column] / denominator : null, n: denominator };
    }),
  }));
  const meta = { dados_origem: names, grupo: names[0] };
  return [
    figure(context, 'contingency-counts', 'bar', 'Contagens por categoria e grupo', total, {
      ...meta, descricao: 'Coloca lado a lado as contagens de cada categoria em cada grupo.',
      exemplo: 'Uma barra com 12 representa 12 observações daquela combinação de grupo e categoria.',
      xLabel: names[0], yLabel: 'Observações', series: counts,
    }),
    figure(context, 'contingency-percent', 'bar', 'Proporções dentro dos grupos', total, {
      ...meta, descricao: 'Cada barra soma 100% e mostra a composição do grupo.',
      exemplo: 'Um segmento de 30% representa três de cada dez observações daquele grupo.',
      xLabel: names[0], yLabel: 'Observações (%)', series: percentages, stacked: true, valueMax: 100,
      nota_metodologica: 'Cada proporção usa o total do próprio grupo como denominador.',
    }),
    figure(context, 'contingency-heatmap', 'heatmap', 'Heatmap das contagens', total, {
      ...meta, descricao: 'Mostra a contagem em cada combinação das duas categorias.',
      exemplo: 'Uma célula mais intensa marca uma combinação com mais observações.',
      xLabel: names[0], yLabel: names[1],
      series: colLabels.map((name, column) => ({ name, data: rowLabels.map((group, row) => ({ x: group, y: table[row][column] })) })),
    }),
  ];
}
