export type TimeUnit = 'year' | 'month' | 'day';

export interface SeriesPlan {
  column: string;
  unit: TimeUnit;
  group?: string;
  origin?: string;
  interventions: string[];
  season?: { period: number; harmonics: number };
}

interface TimeRow {
  index: number;
  period: number;
  label: string;
}

const dayMs = 86_400_000;
const civilPattern = /^([1-9]\d{3})(?:-(\d{2})(?:-(\d{2}))?)?$/;
const brazilianDate = /^(\d{2})\/(\d{2})\/([1-9]\d{3})$/;
const slashIsoDate = /^([1-9]\d{3})\/(\d{2})\/(\d{2})$/;
const brazilianMonth = /^(\d{2})\/([1-9]\d{3})$/;
const slashYearMonth = /^([1-9]\d{3})\/(\d{2})$/;

export function normalizeCivilToken(raw: string): string {
  return raw
    .trim()
    .replace(brazilianDate, '$3-$2-$1')
    .replace(slashIsoDate, '$1-$2-$3')
    .replace(brazilianMonth, '$2-$1')
    .replace(slashYearMonth, '$1-$2');
}

export function civilPeriod(raw: string, unit: TimeUnit): number {
  const value = raw.trim();
  const match = civilPattern.exec(normalizeCivilToken(value));
  const year = Number(match?.[1]);
  const month = Number(match?.[2] ?? '01');
  const day = Number(match?.[3] ?? '01');
  const date = new Date(Date.UTC(year, month - 1, day));
  if (!match || (unit !== 'year' && !match[2]) || (unit === 'day' && !match[3])
    || date.getUTCFullYear() !== year || date.getUTCMonth() + 1 !== month || date.getUTCDate() !== day) {
    const formats = { year: 'AAAA', month: 'AAAA-MM ou data completa', day: 'AAAA-MM-DD ou DD/MM/AAAA' };
    throw new Error(`Período “${value}” inválido. Use ${formats[unit]}.`);
  }
  if (unit === 'year') return year;
  if (unit === 'month') return year * 12 + month - 1;
  return date.getTime() / dayMs;
}

export interface SeriesTimeUnitDetection {
  unit: TimeUnit;
  unitLabel: 'Ano' | 'Mês' | 'Dia';
  confidence: 'high' | 'medium' | 'low';
  shouldLock: boolean;
  validCount: number;
  totalCount: number;
  compatibleUnits: TimeUnit[];
  sampleTokens: string[];
  formatLabel: string;
  reason: string;
}

interface TimeColumnStatHint {
  nonMissing: number;
  integerCount: number;
  min?: number;
  max?: number;
  exact?: boolean;
}

const UNIT_LABELS: Record<TimeUnit, 'Ano' | 'Mês' | 'Dia'> = {
  year: 'Ano',
  month: 'Mês',
  day: 'Dia',
};

function normalizeTimeHeader(name: string): string {
  return name.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();
}

function headerUnitHint(name: string): TimeUnit | null {
  const norm = normalizeTimeHeader(name);
  if (/\b(dia|data|dt|diario|date|day)\b|^dt_|_dt$/.test(norm)) return 'day';
  if (/\b(mes|competencia|compet|anomes|mensal|month|ym)\b|ano_mes/.test(norm)) return 'month';
  if (/\b(ano|year|anual|exercicio)\b|^ano_|_ano$/.test(norm)) return 'year';
  return null;
}

export function detectSeriesTimeUnit(
  columnName: string,
  rawValues?: readonly string[],
  stats?: TimeColumnStatHint,
): SeriesTimeUnitDetection | null {
  const headerHint = headerUnitHint(columnName);
  const tokens = (rawValues ?? [])
    .map((v) => v.trim())
    .filter((v) => v.length > 0 && !/^(NA|N\/A|NULL|N\/D|NAN)$/i.test(v))
    .slice(0, 240);

  if (tokens.length > 0) {
    let yearCount = 0;
    let monthCount = 0;
    let dateCount = 0;
    const parsedDates: Array<{ year: number; month: number; day: number }> = [];
    const sampleTokens: string[] = [];

    for (const token of tokens) {
      const normalized = normalizeCivilToken(token);
      const match = civilPattern.exec(normalized);
      if (!match) continue;
      const year = Number(match[1]);
      if (year < 1800 || year > 2200) continue;
      const month = Number(match[2] ?? '01');
      const day = Number(match[3] ?? '01');
      const date = new Date(Date.UTC(year, month - 1, day));
      if (
        date.getUTCFullYear() !== year
        || date.getUTCMonth() + 1 !== month
        || date.getUTCDate() !== day
      ) {
        continue;
      }
      if (sampleTokens.length < 3 && !sampleTokens.includes(token)) {
        sampleTokens.push(token);
      }
      if (!match[2]) {
        yearCount += 1;
      } else if (!match[3]) {
        monthCount += 1;
      } else {
        dateCount += 1;
        parsedDates.push({ year, month, day });
      }
    }

    const validCount = yearCount + monthCount + dateCount;
    const ratio = validCount / tokens.length;

    if (validCount > 0 && ratio >= 0.8) {
      const isComplete = validCount === tokens.length;
      const confidence: 'high' | 'medium' = isComplete ? 'high' : 'medium';

      if (yearCount === validCount) {
        return {
          unit: 'year',
          unitLabel: 'Ano',
          confidence,
          shouldLock: isComplete,
          validCount,
          totalCount: tokens.length,
          compatibleUnits: ['year'],
          sampleTokens,
          formatLabel: 'AAAA',
          reason: `Padrão anual AAAA identificado na coluna “${columnName}” (ex.: ${sampleTokens.slice(0, 2).join(', ')})`,
        };
      }

      if (monthCount === validCount) {
        return {
          unit: 'month',
          unitLabel: 'Mês',
          confidence,
          shouldLock: isComplete,
          validCount,
          totalCount: tokens.length,
          compatibleUnits: ['month', 'year'],
          sampleTokens,
          formatLabel: 'AAAA-MM',
          reason: `Padrão mensal AAAA-MM identificado na coluna “${columnName}” (ex.: ${sampleTokens.slice(0, 2).join(', ')})`,
        };
      }

      if (dateCount === validCount) {
        const distinctDaysOfMonth = new Set(parsedDates.map((d) => d.day));
        const distinctYearMonths = new Set(parsedDates.map((d) => d.year * 12 + d.month));
        const distinctYears = new Set(parsedDates.map((d) => d.year));

        // Annual cadence stored as full dates (e.g. 2018-01-01, 2019-01-01, 2020-01-01)
        if (
          parsedDates.length >= 2
          && distinctDaysOfMonth.size === 1
          && parsedDates.every((d) => d.month === parsedDates[0]!.month)
          && distinctYears.size === parsedDates.length
          && headerHint === 'year'
        ) {
          return {
            unit: 'year',
            unitLabel: 'Ano',
            confidence,
            shouldLock: isComplete,
            validCount,
            totalCount: tokens.length,
            compatibleUnits: ['year', 'month', 'day'],
            sampleTokens,
            formatLabel: 'AAAA-MM-DD (anual)',
            reason: `Datas com cadência anual na coluna “${columnName}” (ex.: ${sampleTokens.slice(0, 2).join(', ')})`,
          };
        }

        // Monthly cadence stored as full dates on a fixed day of month (e.g. 2020-01-01, 2020-02-01, 2020-03-01)
        const sortedMonths = [...distinctYearMonths].sort((a, b) => a - b);
        const isConsecutiveMonths =
          sortedMonths.length >= 3
          && sortedMonths.slice(1).every((m, idx) => m - sortedMonths[idx]! === 1);

        if (
          parsedDates.length >= 3
          && distinctDaysOfMonth.size === 1
          && (isConsecutiveMonths || headerHint === 'month')
        ) {
          return {
            unit: 'month',
            unitLabel: 'Mês',
            confidence,
            shouldLock: isComplete,
            validCount,
            totalCount: tokens.length,
            compatibleUnits: ['month', 'day', 'year'],
            sampleTokens,
            formatLabel: 'AAAA-MM-DD (cadência mensal)',
            reason: `Datas com cadência mensal fixa na coluna “${columnName}” (ex.: ${sampleTokens.slice(0, 2).join(', ')})`,
          };
        }

        return {
          unit: 'day',
          unitLabel: 'Dia',
          confidence,
          shouldLock: isComplete,
          validCount,
          totalCount: tokens.length,
          compatibleUnits: ['day', 'month', 'year'],
          sampleTokens,
          formatLabel: 'AAAA-MM-DD',
          reason: `Datas completas com resolução diária na coluna “${columnName}” (ex.: ${sampleTokens.slice(0, 2).join(', ')})`,
        };
      }

      // Mixed year/month/day tokens: only coarser units that accept all tokens are compatible
      const compatibleUnits: TimeUnit[] =
        yearCount > 0 ? ['year'] : monthCount > 0 ? ['month', 'year'] : ['day', 'month', 'year'];
      const chosenUnit = compatibleUnits[0]!;
      return {
        unit: chosenUnit,
        unitLabel: UNIT_LABELS[chosenUnit],
        confidence: 'medium',
        shouldLock: false,
        validCount,
        totalCount: tokens.length,
        compatibleUnits,
        sampleTokens,
        formatLabel: chosenUnit === 'year' ? 'AAAA' : 'AAAA-MM',
        reason: `Unidade mais fina compatível com todos os registros de “${columnName}”`,
      };
    }
  }

  // Fallback to columnStats (e.g. when previewRows are not provided)
  if (
    stats
    && stats.nonMissing >= 2
    && stats.integerCount === stats.nonMissing
    && stats.min !== undefined
    && stats.max !== undefined
    && stats.min >= 1800
    && stats.max <= 2200
  ) {
    const sampleTokens = [String(stats.min), String(stats.max)];
    return {
      unit: 'year',
      unitLabel: 'Ano',
      confidence: 'high',
      shouldLock: true,
      validCount: stats.nonMissing,
      totalCount: stats.nonMissing,
      compatibleUnits: ['year'],
      sampleTokens,
      formatLabel: 'AAAA',
      reason: `Inteiros anuais (${stats.min}–${stats.max}) identificados na coluna “${columnName}”`,
    };
  }

  // Fallback to header hint when no contradicting values were found
  if (headerHint && tokens.length === 0) {
    const compatibleUnits: TimeUnit[] =
      headerHint === 'year'
        ? ['year']
        : headerHint === 'month'
          ? ['month', 'year']
          : ['day', 'month', 'year'];
    return {
      unit: headerHint,
      unitLabel: UNIT_LABELS[headerHint],
      confidence: 'medium',
      shouldLock: false,
      validCount: 0,
      totalCount: 0,
      compatibleUnits,
      sampleTokens: [],
      formatLabel: headerHint === 'year' ? 'AAAA' : headerHint === 'month' ? 'AAAA-MM' : 'AAAA-MM-DD',
      reason: `Recomendado pelo nome da coluna “${columnName}”`,
    };
  }

  return null;
}

export function analyzeSeriesTimeColumns(
  columns: readonly { name: string; kind: string }[],
  rows?: readonly string[][],
  columnStats?: Readonly<Record<string, TimeColumnStatHint>>,
): {
  byColumn: Record<string, SeriesTimeUnitDetection>;
  recommended?: { column: string; detection: SeriesTimeUnitDetection };
} {
  const byColumn: Record<string, SeriesTimeUnitDetection> = Object.create(null);
  let bestColumn: { column: string; detection: SeriesTimeUnitDetection; score: number } | undefined;

  columns.forEach((column, colIndex) => {
    const rawValues = rows?.map((row) => row[colIndex] ?? '');
    const stats = columnStats?.[column.name];
    const detection = detectSeriesTimeUnit(column.name, rawValues, stats);
    if (!detection) return;
    byColumn[column.name] = detection;

    const hasTemporalHeader =
      headerUnitHint(column.name) !== null
      || /\b(tempo|periodo|período|time|period|compet)\b/i.test(normalizeTimeHeader(column.name));
    const score =
      (detection.confidence === 'high' ? 100 : 50)
      + (hasTemporalHeader ? 25 : 0);

    if (!bestColumn || score > bestColumn.score) {
      bestColumn = { column: column.name, detection, score };
    }
  });

  return {
    byColumn,
    recommended: bestColumn ? { column: bestColumn.column, detection: bestColumn.detection } : undefined,
  };
}

export function periodLabel(period: number, unit: TimeUnit): string {
  if (unit === 'year') return String(period);
  if (unit === 'month') return `${Math.floor(period / 12)}-${String(period % 12 + 1).padStart(2, '0')}`;
  return new Date(period * dayMs).toISOString().slice(0, 10);
}

export function seriesTerms(plan: SeriesPlan, fittedOrigin?: number) {
  const time = fittedOrigin === undefined ? 'tempo' : `tempo desde ${periodLabel(fittedOrigin, plan.unit)}`;
  const interventions = plan.interventions.flatMap((date) => [`nível (${date})`, `inclinação após (${date})`]);
  const seasonal = Array.from({ length: plan.season?.harmonics ?? 0 }, (_, i) => [
    `sen(${i + 1} × 2π × tempo / ${plan.season!.period})`, `cos(${i + 1} × 2π × tempo / ${plan.season!.period})`,
  ]).flat();
  return [time, ...interventions, ...seasonal];
}

export function buildSeriesDesign(plan: SeriesPlan, dates: string[], groups?: string[]) {
  const series = new Map<string, TimeRow[]>();
  const periods = dates.map((date) => civilPeriod(date, plan.unit));
  let min = Infinity;
  let max = -Infinity;
  for (const [index, period] of periods.entries()) {
    min = Math.min(min, period);
    max = Math.max(max, period);
    const group = groups?.[index] ?? '';
    const row = { index, period, label: periodLabel(period, plan.unit) };
    const entries = series.get(group);
    if (entries) entries.push(row);
    else series.set(group, [row]);
  }
  for (const points of series.values()) {
    points.sort((a, b) => a.period - b.period);
    if (points.some(({ period }, index) => index > 0 && period === points[index - 1].period)) {
      throw new Error('Há mais de uma observação por período na mesma série. Agregue os dados ou identifique a coluna da unidade.');
    }
  }
  const origin = plan.origin ? civilPeriod(plan.origin, plan.unit) : min;
  const breaks = plan.interventions.map((date) => civilPeriod(date, plan.unit));
  if (breaks.some((period, index) => period <= (breaks[index - 1] ?? min) || period >= max)) {
    throw new Error('As intervenções devem ser distintas, ordenadas e interiores ao período analisado.');
  }
  let segment = 0;
  const pair = [...new Set(periods)].sort((a, b) => a - b);
  const counts = Array<number>(breaks.length + 1).fill(0);
  for (const period of pair) {
    while (segment < breaks.length && period >= breaks[segment]) segment += 1;
    counts[segment] += 1;
  }
  if (counts.some((count) => count < 2)) throw new Error('Cada segmento precisa de pelo menos dois períodos observados.');
  const terms = seriesTerms(plan, origin);
  const matrix = periods.map((period) => {
    const time = period - origin;
    const ramps = breaks.flatMap((boundary) => [Number(period >= boundary), Math.max(0, period - boundary)]);
    const seasonal = Array.from({ length: plan.season?.harmonics ?? 0 }, (_, i) => {
      const phase = 2 * Math.PI * time * (i + 1) / plan.season!.period;
      return [Math.sin(phase), Math.cos(phase)];
    }).flat();
    return [time, ...ramps, ...seasonal];
  });
  return { terms, matrix, series, periods, origin, unit: plan.unit, interventions: breaks };
}

export interface SeriesDiagnostics {
  unit: TimeUnit;
  origin: string;
  interventions: Array<{ period: number; label: string }>;
  groups: number;
  missingPeriods: number;
  durbinWatson: number | null;
  acf: Array<{ lag: number; correlation: number | null; pairs: number }>;
  points?: Array<{ period: number; label: string; observed: number; fitted: number }>;
  ratePer100000: boolean;
}

export function diagnoseSeries(
  design: ReturnType<typeof buildSeriesDesign>,
  outcome: number[],
  predictions: Array<{ fitted: number; pearsonResidual: number }>,
  exposure?: number[],
): SeriesDiagnostics {
  let missingPeriods = 0;
  let diffSq = 0;
  let residualSq = 0;
  const lags = Array.from({ length: 12 }, (_, i) => ({ lag: i + 1, product: 0, denominator: 0, pairs: 0 }));
  let points: SeriesDiagnostics['points'];
  for (const series of design.series.values()) {
    const values = series.map(({ index }) => predictions[index].pearsonResidual);
    const mean = values.reduce((sum, value) => sum + value, 0) / values.length;
    const centered = values.map((value) => value - mean);
    const sumSq = centered.reduce((sum, value) => sum + value ** 2, 0);
    residualSq += values.reduce((sum, value) => sum + value ** 2, 0);
    const lookup = new Map(series.map(({ period }, i) => [period, i]));
    for (const lag of lags) lag.denominator += sumSq;
    for (const [i, { period }] of series.entries()) {
      if (i > 0) missingPeriods += period - series[i - 1].period - 1;
      const previous = lookup.get(period - 1);
      if (previous !== undefined) diffSq += (values[i] - values[previous]) ** 2;
      for (const entry of lags) {
        const prior = lookup.get(period - entry.lag);
        if (prior === undefined) continue;
        entry.product += centered[i] * centered[prior];
        entry.pairs += 1;
      }
    }
    if (design.series.size === 1 && series.length <= 2_000) {
      points = series.map(({ index, period, label }) => {
        const scale = exposure ? 100_000 / Math.exp(exposure[index]) : 1;
        return { period, label, observed: outcome[index] * scale, fitted: predictions[index].fitted * scale };
      });
    }
  }
  return {
    unit: design.unit,
    origin: periodLabel(design.origin, design.unit),
    interventions: design.interventions.map((period) => ({ period, label: periodLabel(period, design.unit) })),
    groups: design.series.size,
    missingPeriods,
    durbinWatson: design.series.size === 1 && missingPeriods === 0 && residualSq > 0 ? diffSq / residualSq : null,
    acf: lags.map(({ lag, product, denominator, pairs }) => ({ lag, pairs, correlation: pairs && denominator > 0 ? product / denominator : null })),
    points,
    ratePer100000: !!exposure,
  };
}
