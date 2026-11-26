import { isMissing, MAX_ANALYSIS_CELLS, numericCell } from './dataset';
import { civilPeriod, periodLabel } from './timeSeries';

export interface EnvironmentalPlan {
  outcome: string;
  maxLag: number;
}

export interface EnvironmentalCounts {
  strata: number;
  discardedForSihCoverage: number;
  discardedForPm25: number;
  eventsRead: number;
  eventsRetained: number;
  dailyExposureRows: number;
  exposureDaysRequired: number;
  exposureDaysMissing: number;
}

export interface EnvironmentalAudit extends EnvironmentalCounts {
  plan: EnvironmentalPlan;
  events: { name: string; sha256: string };
  exposure: { name: string; sha256: string };
  coverage: { name: string; sha256: string };
}

function municipality(raw: string) {
  if (!/^\d{6,7}$/.test(raw?.trim())) throw new Error('Use códigos IBGE de município com 6 ou 7 dígitos nas três bases.');
  return raw.trim().slice(0, 6);
}

function positions(headers: string[], required: string[]) {
  return required.map((name) => {
    const position = headers.indexOf(name);
    if (position < 0) throw new Error(`A coluna “${name}” é necessária na preparação da base diária.`);
    return position;
  });
}

type Table = { headers: string[]; rows: string[][] };
type Stratum = { municipality: string; name: string; days: number[]; observed: Map<number, number> };
type CoverageRange = [start: number, end: number];

function coverageIndex(coverage: Table) {
  const [codeCol, firstCol, lastCol] = positions(coverage.headers, ['codmun6', 'inicio', 'fim']);
  const ranges = new Map<string, CoverageRange[]>();
  for (const row of coverage.rows) {
    const code = municipality(row[codeCol]);
    const first = civilPeriod(row[firstCol], 'day');
    const last = civilPeriod(row[lastCol], 'day');
    if (last < first) throw new Error('A data final de cobertura do SIH deve ser igual ou posterior à inicial.');
    const intervals = ranges.get(code);
    if (intervals) intervals.push([first, last]);
    else ranges.set(code, [[first, last]]);
  }
  return ranges;
}

function strataOf(table: Table, outcome: string) {
  const [codeCol, dateCol, outcomeCol, countCol] = positions(table.headers, ['codmun6', 'data', 'desfecho', 'hospitalizacoes']);
  const strata = new Map<string, Stratum>();
  let eventsRead = 0;
  for (const row of table.rows) {
    if (row[outcomeCol].trim() !== outcome) continue;
    const code = municipality(row[codeCol]);
    const time = civilPeriod(row[dateCol], 'day');
    const count = numericCell(row[countCol]);
    if (count === null || !Number.isSafeInteger(count) || count < 1) throw new Error('O arquivo esparso do SIH requer contagens inteiras positivas no desfecho selecionado.');
    const month = periodLabel(time, 'day').slice(0, 7);
    const weekday = ((time + 4) % 7 + 7) % 7;
    const name = `${code}/${month}/${weekday}`;
    let stratum = strata.get(name);
    if (!stratum) {
      const first = civilPeriod(`${month}-01`, 'day');
      const days = [];
      for (let day = first + ((time - first) % 7); periodLabel(day, 'day').startsWith(month); day += 7) days.push(day);
      stratum = { municipality: code, name, days, observed: new Map() };
      strata.set(name, stratum);
    }
    if (stratum.observed.has(time)) throw new Error('Há mais de um registro do mesmo desfecho para o mesmo município-dia no SIH.');
    stratum.observed.set(time, count);
    eventsRead += count;
    if (!Number.isSafeInteger(eventsRead)) throw new Error('O total de eventos diários excede o limite numérico.');
  }
  if (!strata.size) throw new Error('O desfecho informado não aparece no arquivo do SIH.');
  return { strata, eventsRead };
}

export async function prepareDailyCaseCrossover(
  events: Table,
  coverage: Table,
  exposureHeaders: string[],
  exposureBlocks: AsyncIterable<string[][]>,
  plan: EnvironmentalPlan,
  progress?: (rows: number) => void,
) {
  const maxLag = plan.maxLag;
  if (!Number.isSafeInteger(maxLag) || maxLag < 0 || maxLag > 30) throw new Error('Informe uma defasagem máxima inteira entre 0 e 30 dias.');
  const outcome = plan.outcome.trim();
  if (isMissing(outcome)) throw new Error('Informe o código do desfecho como aparece no SIH.');
  const [codeCol, dateCol, valueCol] = positions(exposureHeaders, ['code_muni', 'date', 'value']);
  const ranges = coverageIndex(coverage);
  const { strata, eventsRead } = strataOf(events, outcome);
  const lags = Array.from({ length: maxLag + 1 }, (_, lag) => lag);
  const headers = ['codmun6', 'data', 'estrato', 'desfecho', 'hospitalizacoes', ...lags.map((lag) => `pm25_lag${lag}`)];
  const eligible: Stratum[] = [];
  const needed = new Map<string, Map<number, number | null | undefined>>();
  let discardedForSihCoverage = 0;
  let upperBound = 0;
  for (const stratum of strata.values()) {
    const intervals = ranges.get(stratum.municipality);
    if (!intervals || stratum.days.some((day) => !intervals.some(([from, to]) => day >= from && day <= to))) {
      discardedForSihCoverage += 1;
      continue;
    }
    eligible.push(stratum);
    upperBound += stratum.days.length * headers.length;
    if (upperBound > MAX_ANALYSIS_CELLS) throw new Error('A base diária excederia o limite local. Use um desfecho ou recorte de municípios menor.');
    let days = needed.get(stratum.municipality);
    if (!days) {
      days = new Map();
      needed.set(stratum.municipality, days);
    }
    for (const day of stratum.days) for (const lag of lags) days.set(day - lag, undefined);
  }
  if (!eligible.length) throw new Error('Nenhum estrato tem cobertura declarada do SIH em todos os dias selecionados.');
  let dailyExposureRows = 0;
  for await (const block of exposureBlocks) {
    for (const row of block) {
      const days = needed.get(municipality(row[codeCol]));
      if (!days) continue;
      const date = civilPeriod(row[dateCol], 'day');
      if (!days.has(date)) continue;
      if (days.get(date) !== undefined) throw new Error('A base de PM2,5 contém mais de um registro para um município-dia necessário.');
      const value = numericCell(row[valueCol]);
      if (!isMissing(row[valueCol]) && (value === null || value < 0)) throw new Error('A concentração de PM2,5 deve ser numérica e não negativa.');
      days.set(date, value);
    }
    dailyExposureRows += block.length;
    progress?.(dailyExposureRows);
  }
  let exposureDaysRequired = 0;
  let exposureDaysMissing = 0;
  for (const days of needed.values()) {
    exposureDaysRequired += days.size;
    for (const value of days.values()) if (value == null) exposureDaysMissing += 1;
  }
  const rows: string[][] = [];
  let discardedForPm25 = 0;
  let eventsRetained = 0;
  for (const { municipality: code, days, observed, name } of eligible) {
    const exposures = needed.get(code)!;
    if (days.some((day) => lags.some((lag) => exposures.get(day - lag) == null))) {
      discardedForPm25 += 1;
      continue;
    }
    for (const day of days) {
      const count = observed.get(day) ?? 0;
      eventsRetained += count;
      rows.push([code, periodLabel(day, 'day'), name, outcome, String(count), ...lags.map((lag) => String(exposures.get(day - lag)))]);
    }
  }
  if (!rows.length) throw new Error('Nenhum estrato permaneceu após verificar PM2,5 em todos os dias e defasagens.');
  const audit: EnvironmentalCounts = {
    strata: eligible.length - discardedForPm25, discardedForSihCoverage, discardedForPm25, eventsRead, eventsRetained,
    dailyExposureRows, exposureDaysRequired, exposureDaysMissing,
  };
  return { headers, rows, audit };
}
