import { useMemo, useRef } from 'react';
import { Button } from '@/components/ui/button';
import { periodLabel, type SeriesDiagnostics } from '@/features/advanced-analysis/timeSeries';
import { downloadText } from '@/features/advanced-analysis/exportRun';
import { ChartCanvas } from '@/shared/charts/ChartCanvas';
import { buildTimeseriesChartData } from '@/shared/charts/chartFactories/timeseriesChart';
import { fmtNumber } from '@/shared/format';
import { TableExportActions } from '@/shared/tables/TableExportActions';

export function SeriesResults({ series, showChart = true }: { series: SeriesDiagnostics; showChart?: boolean }) {
  const canvas = useRef<HTMLCanvasElement | null>(null);
  const unit = { year: 'Ano', month: 'Mês', day: 'Dia' }[series.unit];
  const chart = useMemo(() => {
    if (!series.points?.length) return undefined;
    return buildTimeseriesChartData(
      series.points.map((point) => point.period), series.points.map((point) => point.observed),
      series.points.map((point) => point.fitted), series.points.map((point) => point.label),
      {
        x: unit, y: series.ratePer100000 ? 'Taxa por 100 mil unidades de exposição' : 'Contagem',
        observed: 'Observado', fitted: 'Ajustado', interventions: series.interventions, maxSpan: 1,
        ticks: (value) => Number.isInteger(value) ? periodLabel(value, series.unit) : '',
      },
    );
  }, [series, unit]);
  const acfRows = series.acf.filter((entry) => entry.pairs);
  const acfExport = {
    title: 'Autocorrelação dos resíduos (ACF)',
    filename: 'lacir-acf-serie-temporal',
    headers: ['Defasagem', 'Autocorrelação (ACF)', 'Pares'],
    rows: acfRows.map(({ lag, correlation, pairs }) => [
      String(lag),
      correlation === null ? '—' : fmtNumber(correlation),
      String(pairs),
    ]),
  };

  return <div className="space-y-3 border-t border-border pt-4">
    <h3 className="font-medium">Diagnósticos da série temporal</h3>
    <p className="text-sm text-muted-foreground">
      Origem do tempo {series.origin} · {series.groups} {series.groups === 1 ? 'série' : 'séries'} · {series.missingPeriods} períodos ausentes entre observações.
    </p>
    {showChart && chart && <ChartCanvas type="line" {...chart} height={340} ariaLabel="Série temporal observada e ajustada, com as intervenções marcadas"
      onCanvasReady={(value) => { canvas.current = value; }} />}
    <p className="text-sm text-muted-foreground">{series.durbinWatson === null
      ? 'Durbin–Watson requer uma série única e sem lacunas.'
      : `Durbin–Watson descritivo dos resíduos de Pearson: ${fmtNumber(series.durbinWatson)}.`}{' '}
      A ACF usa pares separados pela defasagem real no calendário e centraliza os resíduos dentro de cada série.
    </p>
    <div className="space-y-1">
      <div className="flex justify-end">
        <TableExportActions table={acfExport} />
      </div>
      <div className="overflow-x-auto">
        <table className="text-left text-sm tabular-nums">
          <thead><tr>{['Defasagem', 'Autocorrelação (ACF)', 'Pares'].map((name) => <th key={name} className="px-2 py-1">{name}</th>)}</tr></thead>
          <tbody>{acfRows.map(({ lag, correlation, pairs }) => <tr key={lag} className="border-t border-border">
            <td className="px-2 py-1">{lag}</td><td className="px-2 py-1">{correlation === null ? '—' : fmtNumber(correlation)}</td><td className="px-2 py-1">{pairs}</td>
          </tr>)}</tbody>
        </table>
      </div>
    </div>
    {series.points && <div className="flex flex-wrap gap-2">
      <Button type="button" variant="outline" onClick={() => {
        const rows = series.points!.map(({ label, observed, fitted }) => `${label},${observed},${fitted}`);
        downloadText('lacir-serie-temporal.csv', ['Periodo,Observado,Ajustado', ...rows].join('\n'), 'text/csv;charset=utf-8');
      }}>Série temporal CSV</Button>
      {showChart && <Button type="button" variant="outline" onClick={() => {
        if (!canvas.current) return;
        const link = document.createElement('a');
        link.download = 'lacir-serie-temporal.png';
        link.href = canvas.current.toDataURL('image/png');
        link.click();
      }}>Série temporal PNG</Button>}
    </div>}
  </div>;
}
