import { expect, it } from 'vitest';
import { prepareDailyCaseCrossover } from './environment';
import { civilPeriod, periodLabel } from './timeSeries';

const events = {
  headers: ['codmun6', 'data', 'desfecho', 'hospitalizacoes'],
  rows: [
    ['292740', '2024-01-08', 'empiema', '2'], ['292740', '2024-01-22', 'empiema', '3'],
    ['355030', '2024-01-15', 'empiema', '1'], ['330455', '2024-01-15', 'empiema', '4'],
    ['292740', '2024-01-29', 'outro', '10'],
  ],
};
const coverage = {
  headers: ['codmun6', 'inicio', 'fim'],
  rows: [['2927408', '2024-01-01', '2024-01-31'], ['355030', '2024-01-01', '2024-01-31'], ['330455', '2024-01-05', '2024-01-31']],
};
const exposureHeaders = ['code_muni', 'date', 'value'];
const exposure = ['2927408', '3550308', '3304557'].flatMap((code) => Array.from({ length: 32 }, (_, i) => {
  const date = periodLabel(civilPeriod('2023-12-31', 'day') + i, 'day');
  return [code, date, code === '3550308' && date === '2024-01-14' ? '' : String(i + 10)];
}));
async function* blocks(rows: string[][], size: number) {
  for (let i = 0; i < rows.length; i += size) yield rows.slice(i, i + size);
}

it('expande apenas estratos completos, cruza meses no lag e preserva múltiplos eventos', async () => {
  const plan = { outcome: 'empiema', maxLag: 1 };
  const split = await prepareDailyCaseCrossover(events, coverage, exposureHeaders, blocks(exposure, 5), plan);
  expect(split).toEqual(await prepareDailyCaseCrossover(events, coverage, exposureHeaders, blocks(exposure, 200), plan));
  expect(split.audit).toEqual({
    strata: 1, discardedForSihCoverage: 1, discardedForPm25: 1, eventsRead: 10, eventsRetained: 5,
    dailyExposureRows: 96, exposureDaysRequired: 20, exposureDaysMissing: 1,
  });
  expect(split.rows.map((row) => row[4])).toEqual(['0', '2', '0', '3', '0']);
  expect(split.rows[0].slice(-2)).toEqual(['11', '10']);
  expect(split.rows.every((row) => row[2] === '292740/2024-01/1')).toBe(true);
});

it('rejeita chaves duplicadas na exposição e requer cobertura independente para os dias de controle', async () => {
  const plan = { outcome: 'empiema', maxLag: 1 };
  await expect(prepareDailyCaseCrossover(events, coverage, exposureHeaders, blocks([...exposure, exposure[0]], 10), plan))
    .rejects.toThrow(/mais de um registro/);
  await expect(prepareDailyCaseCrossover(events, { ...coverage, rows: [] }, exposureHeaders, blocks(exposure, 10), plan))
    .rejects.toThrow(/cobertura declarada/);
});
