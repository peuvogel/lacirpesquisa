import { useMemo, useRef } from 'react';
import type { ChartData } from 'chart.js';
import { Button } from '@/components/ui/button';
import { downloadText } from '@/features/advanced-analysis/exportRun';
import type { SplineCurve } from '@/features/advanced-analysis/spline';
import { ChartCanvas } from '@/shared/charts/ChartCanvas';
import { BASE_OPTS, COLORS, mergeChartOptions } from '@/shared/charts/chartTheme';

export function SplineResults({ curve, effect, index }: { curve: SplineCurve; effect: string; index: number }) {
  return <ContrastCurve points={curve.points} effect={effect} xLabel={curve.column} title={`Curva ajustada de ${curve.column}`}
    description={`Referência ${curve.reference} · Nós ${curve.knots.join(' · ')} · IC95% pontual`} filename={`lacir-curva-${index}`} />;
}

export function ContrastCurve({ points, effect, xLabel, title, description, filename }: {
  points: SplineCurve['points']; effect: string; xLabel: string; title: string; description: string; filename: string;
}) {
  const canvas = useRef<HTMLCanvasElement | null>(null);
  const chart = useMemo(() => {
    const data: ChartData = { datasets: [
      { label: effect, data: points.map(({ x, logRatio }) => ({ x, y: logRatio })), borderColor: COLORS.primary, pointRadius: 0 },
      { label: 'Limite superior do IC95%', data: points.map(({ x, upper }) => ({ x, y: upper })), borderColor: COLORS.primaryLight,
        pointRadius: 0, backgroundColor: COLORS.primaryLight, fill: 2 },
      { label: 'Limite inferior do IC95%', data: points.map(({ x, lower }) => ({ x, y: lower })), borderColor: COLORS.primaryLight, pointRadius: 0 },
    ] };
    const options = mergeChartOptions(BASE_OPTS, {
      plugins: { annotation: { annotations: {
        nullRatio: { type: 'line', yMin: 0, yMax: 0, borderColor: COLORS.label, borderDash: [5, 4], borderWidth: 1 },
      } } },
      scales: {
        x: { type: 'linear', title: { display: true, text: xLabel } },
        y: { title: { display: true, text: `log(${effect})` } },
      },
    });
    return { data, options };
  }, [points, effect, xLabel]);

  return <div className="space-y-3 border-t border-border pt-4">
    <h3 className="break-words font-medium">{title}</h3>
    <p className="text-sm text-muted-foreground">{description}</p>
    <ChartCanvas type="line" {...chart} height={330} ariaLabel={`${title} com intervalos de confiança`}
      onCanvasReady={(value) => { canvas.current = value; }} />
    <div className="flex flex-wrap gap-2">
      <Button type="button" variant="outline" onClick={() => {
        const exponent = (v: number) => Number.isFinite(Math.exp(v)) ? Math.exp(v) : '';
        const rows = points.map(({ x, logRatio, lower, upper }) => [x, logRatio, lower, upper, ...[logRatio, lower, upper].map(exponent)].join(','));
        downloadText(`${filename}.csv`, ['Valor,LogRazao,IC95LogInferior,IC95LogSuperior,Razao,IC95Inferior,IC95Superior', ...rows].join('\n'), 'text/csv;charset=utf-8');
      }}>Curva CSV</Button>
      <Button type="button" variant="outline" onClick={() => {
        if (!canvas.current) return;
        const link = document.createElement('a');
        link.download = `${filename}.png`;
        link.href = canvas.current.toDataURL('image/png');
        link.click();
      }}>Curva PNG</Button>
    </div>
  </div>;
}
