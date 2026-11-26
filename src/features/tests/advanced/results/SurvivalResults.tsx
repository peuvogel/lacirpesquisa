import { PValue } from '@/features/tests/shared/significance';
import { useMemo, useRef } from 'react';
import type { ChartData, ChartOptions } from 'chart.js';
import { Button } from '@/components/ui/button';
import { csvCell, downloadText } from '@/features/advanced-analysis/exportRun';
import type { SurvivalPlan, SurvivalResult } from '@/features/advanced-analysis/survival';
import { ChartCanvas } from '@/shared/charts/ChartCanvas';
import { fmtNumber, fmtP } from '@/shared/format';
import { TableExportActions } from '@/shared/tables/TableExportActions';

const colors = ['#126350', '#325da3', '#a85811', '#873686', '#923426', '#3f5268'];

export function SurvivalResults({ summary, plan, alpha = 0.05, showChart = true }: { summary: SurvivalResult['survival']; plan: SurvivalPlan; showChart?: boolean; alpha?: number }) {
  const canvas = useRef<HTMLCanvasElement | null>(null);
  const data = useMemo<ChartData>(() => ({
    datasets: summary.curves.map(({ label, points }, i) => ({
      label,
      data: [{ x: 0, y: 1 }, ...points.map(({ time, survival }) => ({ x: time, y: survival }))],
      stepped: 'before', pointRadius: 0, pointHoverRadius: 4,
      borderWidth: 2, borderColor: colors[i % colors.length],
      borderDash: i >= colors.length ? [Math.floor(i / colors.length) * 3, 4] : undefined,
    })),
  }), [summary.curves]);
  const options = useMemo<ChartOptions>(() => ({
    scales: {
      x: { type: 'linear', min: 0, title: { display: true, text: `Tempo (${plan.unit})` } },
      y: { min: 0, max: 1, title: { display: true, text: 'Probabilidade sem evento' },
        ticks: { callback: (value) => `${Math.round(Number(value) * 100)}%` } },
    },
  }), [plan.unit]);
  const max = Math.max(...summary.curves.map(({ points }) => points.at(-1)?.time ?? 0));
  const times = max ? Array.from({ length: 6 }, (_, i) => i * (max / 5)) : [0];
  const atRiskExport = {
    title: 'Em risco · Kaplan–Meier',
    subtitle: `Tempo em ${plan.unit}${plan.group ? ` · grupos por ${plan.group}` : ''}`,
    filename: 'lacir-kaplan-meier-em-risco',
    headers: ['Em risco', ...times.map((time) => fmtNumber(time, Number.isInteger(time) ? 0 : 2))],
    rows: summary.curves.map(({ label, points, total }) => [
      label,
      ...times.map((time) => {
        const point = points.find((entry) => entry.time >= time);
        return String(point?.atRisk ?? (time === 0 ? total : 0));
      }),
    ]),
  };
  const phExport = summary.proportionalHazards?.length
    ? {
        title: 'Teste de proporcionalidade pelo tempo de seguimento',
        filename: 'lacir-proporcionalidade-riscos',
        headers: ['Coeficiente', 'χ²', 'gl', 'p'],
        rows: summary.proportionalHazards.map(({ term, chiSquare, df, p }) => [
          term,
          fmtNumber(chiSquare),
          String(df),
          fmtP(p),
        ]),
      }
    : null;

  return <div className="space-y-3 border-t border-border pt-4">
    <h3 className="font-medium">Curvas de Kaplan–Meier</h3>
    <p className="break-words text-sm text-muted-foreground">Origem do seguimento {plan.origin} · unidade {plan.unit}{plan.group ? ` · grupos por ${plan.group}` : ''}.</p>
    {showChart && <ChartCanvas type="line" data={data} options={options} height={350} ariaLabel="Probabilidade sem evento pelo tempo de seguimento"
      onCanvasReady={(element) => { canvas.current = element; }} />}
    <div className="space-y-1">
      <div className="flex justify-end">
        <TableExportActions table={atRiskExport} />
      </div>
      <div className="overflow-x-auto">
        <table className="w-full min-w-[30rem] text-left text-sm tabular-nums">
          <thead><tr><th className="px-2 py-1">Em risco</th>{times.map((time) => <th className="px-2 py-1" key={time}>{fmtNumber(time, Number.isInteger(time) ? 0 : 2)}</th>)}</tr></thead>
          <tbody>{summary.curves.map(({ label, points, total }) => <tr className="border-t border-border" key={label}>
            <th className="px-2 py-1 font-medium" scope="row">{label}</th>
            {times.map((time) => {
              const point = points.find((entry) => entry.time >= time);
              return <td key={time} className="px-2 py-1">{point?.atRisk ?? (time === 0 ? total : 0)}</td>;
            })}
          </tr>)}</tbody>
        </table>
      </div>
    </div>
    {summary.logRank && <p className="text-sm">Log-rank · χ² {fmtNumber(summary.logRank.chiSquare)} · {summary.logRank.df} gl · p <PValue value={summary.logRank.p} alpha={alpha} /></p>}
    {!!summary.proportionalHazards?.length && <details className="space-y-2 border-t border-border/60 pt-3 text-sm">
      <summary className="cursor-pointer font-medium">Teste de proporcionalidade pelo tempo de seguimento</summary>
      {phExport && <div className="mt-2 flex justify-end"><TableExportActions table={phExport} /></div>}
      <div className="lacir-field-enter overflow-x-auto">
        <table className="mt-1 w-full text-left tabular-nums">
          <thead><tr>{['Coeficiente', 'χ²', 'gl', 'p'].map((label) => <th key={label} className="px-2 py-1">{label}</th>)}</tr></thead>
          <tbody>{summary.proportionalHazards.map(({ term, chiSquare, df, p }, i) => <tr key={i} className="border-t border-border">
            <th scope="row" className="px-2 py-1 font-medium">{term}</th><td>{fmtNumber(chiSquare)}</td><td>{df}</td><td><PValue value={p} alpha={alpha} /></td>
          </tr>)}</tbody>
        </table>
      </div>
    </details>}
    <div className="flex flex-wrap gap-2">
      <Button type="button" variant="outline" onClick={() => {
        const labels = ['Grupo', 'Tempo', 'Em risco', 'Eventos', 'Censuras', 'Sobrevivência', 'IC95% inferior', 'IC95% superior'];
        const rows = summary.curves.flatMap(({ label, points }) => points.map((point) =>
          [label, point.time, point.atRisk, point.events, point.censored, point.survival, ...point.ci95]));
        downloadText('lacir-kaplan-meier.csv', [labels, ...rows].map((row) => row.map(csvCell).join(',')).join('\r\n'), 'text/csv;charset=utf-8');
      }}>Curvas CSV</Button>
      {showChart && <Button type="button" variant="outline" onClick={() => {
        if (!canvas.current) return;
        const link = document.createElement('a');
        link.download = 'lacir-kaplan-meier.png';
        link.href = canvas.current.toDataURL('image/png');
        link.click();
      }}>Curvas PNG</Button>}
    </div>
  </div>;
}
