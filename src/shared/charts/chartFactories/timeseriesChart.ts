import type { ChartData, ChartOptions } from 'chart.js';
import { BASE_OPTS, COLORS, mergeChartOptions } from '../chartTheme';
import { fmtNumber } from '@/shared/format';

export interface AxisLabels {
  x?: string;
  y?: string;
  observed?: string;
  fitted?: string;
  ticks?: (value: number) => string;
  interventions?: Array<{ period: number; label: string }>;
  maxSpan?: number;
}

/** Port of renderTimeseriesChart — observed + fitted Prais line. */
export function buildTimeseriesChartData(
  time: unknown[],
  observed: number[],
  fitted?: number[],
  pointLabels?: string[],
  axisLabels: AxisLabels = {},
): { data: ChartData; options: ChartOptions } {
  const labels = pointLabels ?? time.map(String);
  const numericTime = time.map((value, index) => {
    const numeric = Number(value);
    return Number.isFinite(numeric) ? numeric : index;
  });

  const datasets: ChartData['datasets'] = [
    {
      lacirId: 'observed',
      label: axisLabels.observed ?? (axisLabels.y || 'Observado'),
      data: observed.map((y, index) => ({ x: numericTime[index], y, pointLabel: labels[index] })),
      borderColor: COLORS.blue,
      backgroundColor: 'rgba(37, 99, 235, 0.08)',
      borderWidth: 2.5,
      pointRadius: 4,
      pointHoverRadius: 6,
      fill: true,
      tension: 0.15,
      spanGaps: axisLabels.maxSpan,
      order: 1,
    },
  ];

  if (fitted) {
    datasets.unshift({
      lacirId: 'fitted',
      label: axisLabels.fitted ?? 'Tendência ajustada (Prais-Winsten)',
      data: fitted.map((y, index) => ({ x: numericTime[index], y, pointLabel: labels[index] })),
      borderColor: COLORS.primary,
      backgroundColor: 'transparent',
      borderWidth: 2.5,
      borderDash: [8, 5],
      pointRadius: 0,
      fill: false,
      tension: 0,
      spanGaps: axisLabels.maxSpan,
      order: 0,
    });
  }

  const data: ChartData = { datasets };
  const labelByTime = new Map(numericTime.map((value, index) => [value, labels[index]]));
  const minTime = Math.min(...numericTime);
  const maxTime = Math.max(...numericTime);
  const timePadding = Math.max((maxTime - minTime) * 0.035, 0.5);

  const options = mergeChartOptions(BASE_OPTS, {
    plugins: {
      ...(axisLabels.interventions?.length ? { annotation: {
        annotations: axisLabels.interventions.map(({ period, label }) => ({
          type: 'line' as const, xMin: period, xMax: period, borderColor: COLORS.label, borderWidth: 1,
          borderDash: [4, 4], label: { display: true, content: label, position: 'start' as const },
        })),
      } } : {}),
      tooltip: {
        mode: 'index',
        intersect: false,
        callbacks: {
          label: (item) => `${item.dataset.label}: ${fmtNumber(item.parsed.y, 2)}`,
        },
      },
    },
    scales: {
      x: {
        type: 'linear',
        suggestedMin: minTime - timePadding,
        suggestedMax: maxTime + timePadding,
        title: {
          display: true,
          text: axisLabels.x || 'Período',
          color: COLORS.label,
          font: { size: 12 },
        },
        ticks: {
          callback: (value) => labelByTime.get(Number(value)) ?? axisLabels.ticks?.(Number(value)) ?? String(value),
        },
      },
      y: {
        title: {
          display: true,
          text: axisLabels.y || 'Valor',
          color: COLORS.label,
          font: { size: 12 },
        },
      },
    },
  });

  return { data, options };
}
