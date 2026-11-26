import { useMemo, useRef, useState } from 'react';
import { ChartNoAxesCombined, Download, Image as ImageIcon } from 'lucide-react';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { downloadText } from '@/features/advanced-analysis/exportRun';
import type { MoranDiagnosticsData } from '@/features/advanced-analysis/summary';
import { downloadFigureJpeg, downloadFigurePng, figureSvg } from '@/shared/charts/figureExports';
import type { StatisticalFigure } from '@/shared/charts/statisticalFigures';
import { fmtNumber, fmtP, fmtSigned, fmtPEq } from '@/shared/format';
import { AnalysisInfo } from '@/shared/info/AnalysisInfo';
import '@/shared/charts/statisticalFigures.css';

import { SelectMenu } from '@/components/ui/select-menu';
type SignificanceFilter = 'raw' | 'bh' | 'all';
type ClusterBucket = 'ns' | 'HH' | 'LL' | 'LH' | 'HL';

const CLUSTER_META: ReadonlyArray<{
  key: ClusterBucket;
  label: string;
  color: string;
  stroke: string;
}> = [
  { key: 'ns', label: 'Não significativo', color: '#9ca3af', stroke: '#6b7280' },
  { key: 'HH', label: 'Alto–Alto', color: '#dc2626', stroke: '#991b1b' },
  { key: 'LL', label: 'Baixo–Baixo', color: '#2563eb', stroke: '#1e40af' },
  { key: 'LH', label: 'Baixo–Alto', color: '#818cf8', stroke: '#4f46e5' },
  { key: 'HL', label: 'Alto–Baixo', color: '#fca5a5', stroke: '#ef4444' },
];

const BELL_ZONES: ReadonlyArray<{
  id: string;
  from: number;
  to: number;
  pLabel: string;
  zLabel: string;
  fill: string;
  regime: 'dispersed' | 'random' | 'clustered';
}> = [
  { id: 'disp-01', from: -3.85, to: -2.58, pLabel: '0,01', zLabel: '< -2,58', fill: '#2b5c9e', regime: 'dispersed' },
  { id: 'disp-05', from: -2.58, to: -1.96, pLabel: '0,05', zLabel: '-2,58 – -1,96', fill: '#6a8ec1', regime: 'dispersed' },
  { id: 'disp-10', from: -1.96, to: -1.65, pLabel: '0,10', zLabel: '-1,96 – -1,65', fill: '#a8b9c6', regime: 'dispersed' },
  { id: 'random', from: -1.65, to: 1.65, pLabel: '---', zLabel: '-1,65 – 1,65', fill: '#fef6b5', regime: 'random' },
  { id: 'clus-10', from: 1.65, to: 1.96, pLabel: '0,10', zLabel: '1,65 – 1,96', fill: '#f8b878', regime: 'clustered' },
  { id: 'clus-05', from: 1.96, to: 2.58, pLabel: '0,05', zLabel: '1,96 – 2,58', fill: '#ee6a41', regime: 'clustered' },
  { id: 'clus-01', from: 2.58, to: 3.85, pLabel: '0,01', zLabel: '> 2,58', fill: '#c82323', regime: 'clustered' },
];

const REGIME_LABELS: Record<'dispersed' | 'random' | 'clustered', string> = {
  dispersed: 'Disperso',
  random: 'Aleatório',
  clustered: 'Agrupado',
};

const REGIME_STROKE: Record<'dispersed' | 'random' | 'clustered', string> = {
  dispersed: '#2b5c9e',
  random: '#eab308',
  clustered: '#ea580c',
};

// 5x5 schematic mosaic palettes (Dispersed checkerboard, Random scatter, Clustered block)
const MOSAIC_DISPERSED = [
  1, 0, 1, 2, 0,
  0, 2, 0, 1, 2,
  1, 0, 2, 0, 1,
  2, 1, 0, 2, 0,
  0, 2, 1, 0, 1,
];
const MOSAIC_RANDOM = [
  0, 2, 0, 1, 2,
  1, 1, 2, 0, 0,
  0, 0, 1, 2, 1,
  2, 0, 0, 1, 0,
  1, 2, 1, 0, 2,
];
const MOSAIC_CLUSTERED = [
  1, 1, 2, 0, 0,
  1, 1, 2, 0, 0,
  1, 2, 2, 0, 0,
  2, 2, 0, 0, 2,
  0, 0, 0, 2, 2,
];
const MOSAIC_SHADES = ['#ffffff', '#334155', '#cbd5e1'];

function normalPdf(z: number): number {
  return Math.exp(-0.5 * z * z) / Math.sqrt(2 * Math.PI);
}

function buildBellSlicePath(
  from: number,
  to: number,
  toSvgX: (z: number) => number,
  toSvgY: (density: number) => number,
  steps = 44,
): string {
  const baseY = toSvgY(0);
  const parts: string[] = [`M ${toSvgX(from).toFixed(2)} ${baseY.toFixed(2)}`];
  for (let i = 0; i <= steps; i += 1) {
    const z = from + ((to - from) * i) / steps;
    parts.push(`L ${toSvgX(z).toFixed(2)} ${toSvgY(normalPdf(z)).toFixed(2)}`);
  }
  parts.push(`L ${toSvgX(to).toFixed(2)} ${baseY.toFixed(2)} Z`);
  return parts.join(' ');
}

function buildBellOutlinePath(
  from: number,
  to: number,
  toSvgX: (z: number) => number,
  toSvgY: (density: number) => number,
  steps = 120,
): string {
  const parts: string[] = [];
  for (let i = 0; i <= steps; i += 1) {
    const z = from + ((to - from) * i) / steps;
    const cmd = i === 0 ? 'M' : 'L';
    parts.push(`${cmd} ${toSvgX(z).toFixed(2)} ${toSvgY(normalPdf(z)).toFixed(2)}`);
  }
  return parts.join(' ');
}

function makeExportStub(id: string, title: string, moran: MoranDiagnosticsData): StatisticalFigure {
  return {
    figure_id: id,
    tipo_apexcharts: 'scatter',
    titulo: title,
    descricao: '',
    exemplo: '',
    unidade: moran.outcomeLabel,
    grupo: moran.grain,
    dados_origem: [moran.outcomeLabel],
    estatistica_id: 'advanced-moran',
    n: moran.unitCount,
    nota_metodologica: '',
    fonte: moran.version,
    data_version: '1',
    xLabel: 'Valor padronizado (zi)',
    yLabel: 'Defasagem espacial (Wzi)',
    series: [],
  };
}

function classifyPoint(
  point: MoranDiagnosticsData['points'][number],
  filter: SignificanceFilter,
  hasPermutations: boolean,
): ClusterBucket {
  if (!point.quadrant) return 'ns';
  if (filter === 'all' || !hasPermutations) return point.quadrant;
  const p = filter === 'bh' ? point.pAdjustedBh : point.pValue;
  if (p === null || p >= 0.05) return 'ns';
  return point.quadrant;
}

function ExportMenu({
  title,
  figureId,
  svgRef,
  moran,
  subtitle,
}: {
  title: string;
  figureId: string;
  svgRef: React.RefObject<SVGSVGElement | null>;
  moran: MoranDiagnosticsData;
  subtitle?: string;
}) {
  return (
    <Popover>
      <PopoverTrigger asChild>
        <button
          type="button"
          className="lacir-figure-icon"
          aria-label={`Exportar ${title}`}
          title={`Exportar ${title}`}
        >
          <Download size={16} aria-hidden />
        </button>
      </PopoverTrigger>
      <PopoverContent align="end" className="lacir-figure-export">
        <p>Exportar figura</p>
        <button
          type="button"
          onClick={() => {
            if (!svgRef.current) return;
            void downloadFigurePng(svgRef.current, makeExportStub(figureId, title, moran), [], subtitle);
          }}
        >
          <ImageIcon size={15} aria-hidden />
          <span>Imagem PNG <small>Alta resolução</small></span>
        </button>
        <button
          type="button"
          onClick={() => {
            if (!svgRef.current) return;
            downloadText(
              `${figureId}.svg`,
              figureSvg(svgRef.current, title, [], subtitle),
              'image/svg+xml;charset=utf-8',
            );
          }}
        >
          <ImageIcon size={15} aria-hidden />
          <span>Vetor SVG <small>Editável e sem perda de qualidade</small></span>
        </button>
        <button
          type="button"
          onClick={() => {
            if (!svgRef.current) return;
            void downloadFigureJpeg(svgRef.current, makeExportStub(figureId, title, moran), [], subtitle);
          }}
        >
          <ImageIcon size={15} aria-hidden />
          <span>Imagem JPEG <small>Alta resolução · fundo branco</small></span>
        </button>
      </PopoverContent>
    </Popover>
  );
}

function niceTicks(min: number, max: number): number[] {
  const span = Math.max(0.5, max - min);
  const rawStep = span / 6;
  const mag = 10 ** Math.floor(Math.log10(rawStep));
  const norm = rawStep / mag;
  const step = (norm <= 1 ? 1 : norm <= 2 ? 2 : norm <= 5 ? 5 : 10) * mag;
  const start = Math.ceil(min / step) * step;
  const ticks: number[] = [];
  for (let v = start; v <= max + step * 0.01; v += step) {
    const clean = Math.abs(v) < 1e-10 ? 0 : Number(v.toFixed(4));
    ticks.push(clean);
  }
  return ticks;
}

function clipRegressionSegment(
  slope: number,
  xMin: number,
  xMax: number,
  yMin: number,
  yMax: number,
): { x1: number; y1: number; x2: number; y2: number } | null {
  if (!Number.isFinite(slope)) return null;
  if (Math.abs(slope) < 1e-9) {
    if (0 < yMin || 0 > yMax) return null;
    return { x1: xMin, y1: 0, x2: xMax, y2: 0 };
  }
  const candidates: Array<{ x: number; y: number }> = [
    { x: xMin, y: slope * xMin },
    { x: xMax, y: slope * xMax },
    { x: yMin / slope, y: yMin },
    { x: yMax / slope, y: yMax },
  ].filter(
    (pt) =>
      Number.isFinite(pt.x)
      && Number.isFinite(pt.y)
      && pt.x >= xMin - 1e-6
      && pt.x <= xMax + 1e-6
      && pt.y >= yMin - 1e-6
      && pt.y <= yMax + 1e-6,
  );
  if (candidates.length < 2) return null;
  candidates.sort((a, b) => a.x - b.x || a.y - b.y);
  const first = candidates[0]!;
  const last = candidates[candidates.length - 1]!;
  return { x1: first.x, y1: first.y, x2: last.x, y2: last.y };
}

function MoranScatterplotCard({ moran, subtitle }: { moran: MoranDiagnosticsData; subtitle?: string }) {
  const hasPermutations = moran.permutations > 0;
  const [sigFilter, setSigFilter] = useState<SignificanceFilter>(hasPermutations ? 'raw' : 'all');
  const [focusedBucket, setFocusedBucket] = useState<ClusterBucket | null>(null);
  const [hoveredId, setHoveredId] = useState<string | null>(null);
  const svgRef = useRef<SVGSVGElement | null>(null);

  const classified = useMemo(() => {
    const byBucket = new Map<ClusterBucket, Array<{ point: MoranDiagnosticsData['points'][number]; bucket: ClusterBucket }>>();
    for (const meta of CLUSTER_META) byBucket.set(meta.key, []);
    for (const point of moran.points) {
      const bucket = classifyPoint(point, sigFilter, hasPermutations);
      byBucket.get(bucket)!.push({ point, bucket });
    }
    return byBucket;
  }, [moran.points, sigFilter, hasPermutations]);

  const domain = useMemo(() => {
    const xs = moran.points.map((p) => p.z);
    const ys = moran.points.map((p) => p.lag);
    const minX = Math.min(-0.8, ...xs);
    const maxX = Math.max(0.8, ...xs);
    const minY = Math.min(-0.8, ...ys);
    const maxY = Math.max(0.8, ...ys);
    const padX = Math.max(0.25, (maxX - minX) * 0.1);
    const padY = Math.max(0.25, (maxY - minY) * 0.1);
    return { xMin: minX - padX, xMax: maxX + padX, yMin: minY - padY, yMax: maxY + padY };
  }, [moran.points]);

  const W = 540;
  const H = 390;
  const margin = { top: 20, right: 20, bottom: 44, left: 54 };
  const plotW = W - margin.left - margin.right;
  const plotH = H - margin.top - margin.bottom;
  const sx = (x: number) => margin.left + ((x - domain.xMin) / (domain.xMax - domain.xMin)) * plotW;
  const sy = (y: number) => margin.top + (1 - (y - domain.yMin) / (domain.yMax - domain.yMin)) * plotH;

  const xTicks = niceTicks(domain.xMin, domain.xMax);
  const yTicks = niceTicks(domain.yMin, domain.yMax);
  const regLine = moran.globalI !== null
    ? clipRegressionSegment(moran.globalI, domain.xMin, domain.xMax, domain.yMin, domain.yMax)
    : null;

  const hoveredPoint = hoveredId ? moran.points.find((p) => p.id === hoveredId) : undefined;
  const hoveredBucket = hoveredPoint ? classifyPoint(hoveredPoint, sigFilter, hasPermutations) : null;
  const title = `Dispersão de Moran: ${moran.outcomeLabel}`;

  return (
    <article className="lacir-figure-card" aria-label={`Gráfico: ${title}`}>
      <div className="lacir-figure">
        <header className="lacir-figure__header">
          <div className="lacir-figure__heading">
            <span className="lacir-figure__kind">Dispersão de Moran · LISA (GeoDa)</span>
            <div className="lacir-figure__title">
              <h3>{title}</h3>
              <AnalysisInfo
                title="Dispersão de Moran e Quadrantes LISA"
                detail="Relaciona o valor padronizado de cada unidade (zᵢ, eixo X) à média espacial dos seus vizinhos (Wzᵢ, eixo Y). A inclinação da linha diagonal pontilhada corresponde diretamente ao Índice Global de Moran."
                example="Pontos vermelhos (Alto–Alto) indicam unidades com valor acima da média cercadas por vizinhos igualmente acima da média (p < 0,05)."
              />
            </div>
            {subtitle && <p className="lacir-figure__subtitle">{subtitle}</p>}
          </div>
          <div className="lacir-figure__actions">
            {hasPermutations && (
              <SelectMenu
                aria-label="Critério de significância LISA"
                value={sigFilter}
                onChange={(e) => setSigFilter(e.currentTarget.value as SignificanceFilter)}
                className="h-7 rounded-md border border-border bg-background px-2 text-[11px] text-foreground outline-none focus-visible:border-ring"
              >
                <option value="raw">p &lt; 0,05</option>
                <option value="bh">p adj. BH &lt; 0,05</option>
                <option value="all">Todos os quadrantes</option>
              </SelectMenu>
            )}
            <ExportMenu title={title} figureId="moran-scatterplot" svgRef={svgRef} moran={moran} subtitle={subtitle} />
          </div>
        </header>

        <div className="grid gap-3 lg:grid-cols-[minmax(0,1fr)_172px]">
          <div className="lacir-figure__canvas !p-0 overflow-hidden">
            <div className="bg-white p-2.5">
              <svg
                ref={svgRef}
                viewBox={`0 0 ${W} ${H}`}
                className="block h-auto w-full"
                role="img"
                aria-label={`${title} com ${moran.unitCount} unidades`}
                xmlns="http://www.w3.org/2000/svg"
              >
                <rect x="0" y="0" width={W} height={H} fill="#ffffff" />

                {/* Grid */}
                {xTicks.map((tick) => {
                  const px = sx(tick);
                  return (
                    <g key={`x-${tick}`}>
                      <line x1={px} x2={px} y1={margin.top} y2={margin.top + plotH} stroke="#eef2f7" strokeWidth="1" />
                      <text x={px} y={margin.top + plotH + 15} textAnchor="middle" fill="#64748b" fontSize="10">
                        {fmtNumber(tick, 1)}
                      </text>
                    </g>
                  );
                })}
                {yTicks.map((tick) => {
                  const py = sy(tick);
                  return (
                    <g key={`y-${tick}`}>
                      <line x1={margin.left} x2={margin.left + plotW} y1={py} y2={py} stroke="#eef2f7" strokeWidth="1" />
                      <text x={margin.left - 8} y={py + 3} textAnchor="end" fill="#64748b" fontSize="10">
                        {fmtNumber(tick, 1)}
                      </text>
                    </g>
                  );
                })}

                {/* Plot frame */}
                <rect x={margin.left} y={margin.top} width={plotW} height={plotH} fill="none" stroke="#cbd5e1" strokeWidth="1" />

                {/* Quadrant watermark tags */}
                <text x={margin.left + plotW - 6} y={margin.top + 14} textAnchor="end" fill="#94a3b8" fontSize="9.5" fontWeight="600">
                  Alto–Alto (HH)
                </text>
                <text x={margin.left + 6} y={margin.top + 14} textAnchor="start" fill="#94a3b8" fontSize="9.5" fontWeight="600">
                  Baixo–Alto (LH)
                </text>
                <text x={margin.left + 6} y={margin.top + plotH - 6} textAnchor="start" fill="#94a3b8" fontSize="9.5" fontWeight="600">
                  Baixo–Baixo (LL)
                </text>
                <text x={margin.left + plotW - 6} y={margin.top + plotH - 6} textAnchor="end" fill="#94a3b8" fontSize="9.5" fontWeight="600">
                  Alto–Baixo (HL)
                </text>

                {/* Zero axes */}
                <line x1={sx(0)} x2={sx(0)} y1={margin.top} y2={margin.top + plotH} stroke="#64748b" strokeWidth="1" strokeDasharray="4 4" />
                <line x1={margin.left} x2={margin.left + plotW} y1={sy(0)} y2={sy(0)} stroke="#64748b" strokeWidth="1" strokeDasharray="4 4" />

                {/* Moran regression slope */}
                {regLine && (
                  <line
                    x1={sx(regLine.x1)}
                    y1={sy(regLine.y1)}
                    x2={sx(regLine.x2)}
                    y2={sy(regLine.y2)}
                    stroke="#334155"
                    strokeWidth="1.5"
                    strokeDasharray="6 4"
                  />
                )}

                {/* Points rendered in stable z-order: insignificant underneath significant clusters */}
                {CLUSTER_META.map((meta) => {
                  const entries = classified.get(meta.key) ?? [];
                  const dimmed = focusedBucket !== null && focusedBucket !== meta.key;
                  return (
                    <g key={meta.key} opacity={dimmed ? 0.16 : 1}>
                      {entries.map(({ point }) => {
                        const isHovered = hoveredId === point.id;
                        return (
                          <circle
                            key={point.id}
                            cx={sx(point.z)}
                            cy={sy(point.lag)}
                            r={isHovered ? 6 : meta.key === 'ns' ? 3.5 : 4.3}
                            fill={meta.color}
                            stroke={isHovered ? '#0f172a' : meta.stroke}
                            strokeWidth={isHovered ? 1.8 : 0.6}
                            className="cursor-pointer transition-all"
                            tabIndex={0}
                            role="button"
                            aria-label={`${point.id}: valor ${fmtNumber(point.value, 2)}, zi ${fmtSigned(point.z, 2)}, Wzi ${fmtSigned(point.lag, 2)}, ${meta.label}`}
                            onMouseEnter={() => setHoveredId(point.id)}
                            onMouseLeave={() => setHoveredId(null)}
                            onFocus={() => setHoveredId(point.id)}
                            onBlur={() => setHoveredId(null)}
                            onClick={() => setHoveredId(point.id)}
                          >
                            <title>
                              {`${point.id} · Valor: ${fmtNumber(point.value, 2)} · zᵢ: ${fmtSigned(point.z, 3)} · Wzᵢ: ${fmtSigned(point.lag, 3)} · ${meta.label}${point.pValue !== null ? ` · p ${fmtPEq(point.pValue)}` : ''}`}
                            </title>
                          </circle>
                        );
                      })}
                    </g>
                  );
                })}

                {/* Axis labels */}
                <text x={margin.left + plotW / 2} y={H - 8} textAnchor="middle" fill="#334155" fontSize="11" fontWeight="600">
                  Valor padronizado (zᵢ)
                </text>
                <text
                  x={15}
                  y={margin.top + plotH / 2}
                  textAnchor="middle"
                  fill="#334155"
                  fontSize="11"
                  fontWeight="600"
                  transform={`rotate(-90 15 ${margin.top + plotH / 2})`}
                >
                  Defasagem espacial (Wzᵢ)
                </text>
              </svg>

              {/* Hover / focus live readout inside white frame */}
              <div className="mt-1 flex min-h-5 items-center justify-center px-2 text-[11px] text-slate-600" aria-live="polite">
                {hoveredPoint ? (
                  <span>
                    <strong className="text-slate-900">{hoveredPoint.id}</strong>
                    {' · Valor: '}{fmtNumber(hoveredPoint.value, 2)}
                    {' · zᵢ: '}{fmtSigned(hoveredPoint.z, 2)}
                    {' · Wzᵢ: '}{fmtSigned(hoveredPoint.lag, 2)}
                    {' · '}
                    <strong className="text-slate-800">
                      {CLUSTER_META.find((m) => m.key === hoveredBucket)?.label}
                    </strong>
                    {hoveredPoint.pValue !== null ? ` · p ${fmtPEq(hoveredPoint.pValue)}` : ''}
                  </span>
                ) : (
                  <span>Passe ou clique nos pontos para consultar zᵢ, Wzᵢ e p local</span>
                )}
              </div>
            </div>

            {/* GeoDa dark legend strip */}
            <div
              className="flex flex-wrap items-center justify-center gap-x-3 gap-y-1 bg-[#161b26] px-3 py-2 text-[11px] text-slate-100"
              role="group"
              aria-label="Legenda dos quadrantes LISA"
            >
              {CLUSTER_META.map((meta) => {
                const count = classified.get(meta.key)?.length ?? 0;
                const active = focusedBucket === meta.key;
                return (
                  <button
                    key={meta.key}
                    type="button"
                    aria-pressed={active}
                    aria-label={`${meta.label} (${count})`}
                    onClick={() => setFocusedBucket((curr) => (curr === meta.key ? null : meta.key))}
                    className={`inline-flex items-center gap-1.5 rounded px-1.5 py-0.5 transition-opacity ${focusedBucket && !active ? 'opacity-45 hover:opacity-80' : 'opacity-100 hover:bg-white/10'}`}
                  >
                    <span
                      aria-hidden="true"
                      className="inline-block size-2.5 rounded-full"
                      style={{ backgroundColor: meta.color }}
                    />
                    <span>{meta.label}</span>
                    <span className="text-slate-400 tabular-nums">({count})</span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* GeoDa stats sidebar */}
          <aside className="flex flex-col justify-between gap-2 rounded-xl border border-border bg-background/60 p-3 text-xs">
            <div className="space-y-2.5">
              <div>
                <p className="text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">Contagem</p>
                <p className="text-base font-bold text-foreground tabular-nums">{moran.unitCount.toLocaleString('pt-BR')}</p>
              </div>
              <div className="border-t border-border/60 pt-2">
                <p className="font-semibold text-foreground">Valor (zᵢ)</p>
                <p className="text-muted-foreground tabular-nums">
                  Média: {moran.meanZ !== null ? fmtSigned(moran.meanZ, 3) : '—'}
                </p>
                <p className="text-muted-foreground tabular-nums">
                  σ: {moran.sdZ !== null ? fmtNumber(moran.sdZ, 3) : '—'}
                </p>
              </div>
              <div className="border-t border-border/60 pt-2">
                <p className="font-semibold text-foreground">Defasagem (Wzᵢ)</p>
                <p className="text-muted-foreground tabular-nums">
                  Média: {moran.meanLag !== null ? fmtSigned(moran.meanLag, 3) : '—'}
                </p>
                <p className="text-muted-foreground tabular-nums">
                  σ: {moran.sdLag !== null ? fmtNumber(moran.sdLag, 3) : '—'}
                </p>
              </div>
              <div className="border-t border-border/60 pt-2">
                <p className="font-semibold text-foreground">Moran Global</p>
                <p className="font-mono text-sm font-bold text-accent tabular-nums">
                  I = {moran.globalI !== null ? fmtSigned(moran.globalI, 4) : '—'}
                </p>
                <p className="text-muted-foreground tabular-nums">
                  E[I] = {moran.expectedI !== null ? fmtSigned(moran.expectedI, 4) : '—'}
                </p>
                {moran.pPermutation !== null && (
                  <p className="text-muted-foreground tabular-nums">
                    p (perm.): {fmtP(moran.pPermutation)}
                  </p>
                )}
              </div>
            </div>
          </aside>
        </div>

        <footer className="lacir-figure__footer">
          <span className="lacir-figure__sample">N = {moran.unitCount.toLocaleString('pt-BR')}</span>
          <span className="lacir-figure__source">
            {moran.grain} · {moran.version}
          </span>
        </footer>
      </div>
    </article>
  );
}

function RegimeMosaic({
  values,
  title,
  active,
  strokeColor,
  x,
  y,
  w,
  h,
}: {
  values: readonly number[];
  title: string;
  active: boolean;
  strokeColor: string;
  x: number;
  y: number;
  w: number;
  h: number;
}) {
  const cols = 5;
  const rows = 5;
  const pad = 6;
  const innerW = w - pad * 2;
  const innerH = h - pad * 2;
  const cw = innerW / cols;
  const ch = innerH / rows;

  return (
    <g>
      {active && (
        <rect
          x={x - 5}
          y={y - 5}
          width={w + 10}
          height={h + 10}
          rx="6"
          fill="none"
          stroke={strokeColor}
          strokeWidth="3"
        />
      )}
      <rect x={x} y={y} width={w} height={h} rx="3" fill="#f8fafc" stroke="#334155" strokeWidth="1.2" />
      {values.map((shade, idx) => {
        const r = Math.floor(idx / cols);
        const c = idx % cols;
        return (
          <rect
            key={idx}
            x={x + pad + c * cw}
            y={y + pad + r * ch}
            width={cw}
            height={ch}
            fill={MOSAIC_SHADES[shade] ?? '#ffffff'}
            stroke="#475569"
            strokeWidth="0.6"
          />
        );
      })}
      <text
        x={x + w / 2}
        y={y + h + 20}
        textAnchor="middle"
        fill={active ? '#0f172a' : '#475569'}
        fontSize="12"
        fontWeight={active ? '700' : '600'}
      >
        {title}
      </text>
    </g>
  );
}

function MoranCriticalCurveCard({ moran, subtitle }: { moran: MoranDiagnosticsData; subtitle?: string }) {
  const svgRef = useRef<SVGSVGElement | null>(null);
  const regime = moran.regime ?? 'random';
  const zRaw = moran.zScore;
  const zClamped = zRaw !== null ? Math.max(-3.65, Math.min(3.65, zRaw)) : null;

  const W = 580;
  const H = 435;
  const curveLeft = 34;
  const curveRight = 408;
  const curveTop = 58;
  const curveBottom = 236;
  const zMin = -3.85;
  const zMax = 3.85;
  const maxDensity = normalPdf(0);

  const zx = (z: number) => curveLeft + ((z - zMin) / (zMax - zMin)) * (curveRight - curveLeft);
  const zy = (density: number) => curveBottom - (density / maxDensity) * (curveBottom - curveTop);

  const boxWidth = 112;
  const boxHeight = 82;
  const boxY = 304;
  const boxPositions = {
    dispersed: 42,
    random: 234,
    clustered: 426,
  };
  const activeBoxCenter = boxPositions[regime] + boxWidth / 2;
  const zMarkerX = zClamped !== null ? zx(zClamped) : zx(0);
  const title = 'Autocorrelação espacial global · Curva crítica (Z)';

  const interpretationText = useMemo(() => {
    if (zRaw === null || moran.globalI === null) {
      return 'Variabilidade insuficiente para estimar o escore Z analítico desta configuração.';
    }
    const zFmt = fmtSigned(zRaw, 2);
    const absZ = Math.abs(zRaw);
    const pText = absZ >= 2.58 ? 'menor que 1%' : absZ >= 1.96 ? 'menor que 5%' : absZ >= 1.65 ? 'menor que 10%' : 'compatível com variação aleatória';
    if (regime === 'clustered') {
      return `Dado o escore Z = ${zFmt}, há probabilidade ${pText} de que esse padrão agrupado (I = ${fmtSigned(moran.globalI, 3)}) seja fruto do acaso.`;
    }
    if (regime === 'dispersed') {
      return `Dado o escore Z = ${zFmt}, há probabilidade ${pText} de que esse padrão disperso (I = ${fmtSigned(moran.globalI, 3)}) seja fruto do acaso.`;
    }
    return `Com escore Z = ${zFmt} (faixa -1,65 a +1,65), o padrão espacial observado não difere estatisticamente do aleatório.`;
  }, [moran.globalI, regime, zRaw]);

  return (
    <article className="lacir-figure-card" aria-label={`Gráfico: ${title}`}>
      <div className="lacir-figure">
        <header className="lacir-figure__header">
          <div className="lacir-figure__heading">
            <span className="lacir-figure__kind">Curva Crítica de Moran Global</span>
            <div className="lacir-figure__title">
              <h3>{title}</h3>
              <AnalysisInfo
                title="Distribuição Normal Crítica do Moran Global"
                detail="Compara o escore Z analítico do Índice Global de Moran com os valores críticos da distribuição normal padrão (-2,58; -1,96; -1,65; +1,65; +1,96; +2,58), indicando se o padrão territorial tende a ser Disperso, Aleatório ou Agrupado."
                example="Um escore Z > +2,58 cai na cauda vermelha direita (p < 0,01) e aponta agrupamento espacial significativo."
              />
            </div>
            {subtitle && <p className="lacir-figure__subtitle">{subtitle}</p>}
          </div>
          <div className="lacir-figure__actions">
            <span
              className="rounded-full border px-2 py-0.5 text-[11px] font-semibold"
              style={{
                borderColor: REGIME_STROKE[regime],
                color: '#f8fafc',
                backgroundColor: `${REGIME_STROKE[regime]}33`,
              }}
            >
              {REGIME_LABELS[regime]}
            </span>
            <ExportMenu title={title} figureId="moran-critical-curve" svgRef={svgRef} moran={moran} subtitle={subtitle} />
          </div>
        </header>

        <div className="lacir-figure__canvas">
          <svg
            ref={svgRef}
            viewBox={`0 0 ${W} ${H}`}
            className="block h-auto w-full"
            role="img"
            aria-label={`${title}: padrão ${REGIME_LABELS[regime]}${zRaw !== null ? ` com Z = ${fmtSigned(zRaw, 2)}` : ''}`}
            xmlns="http://www.w3.org/2000/svg"
          >
            <rect x="0" y="0" width={W} height={H} fill="#ffffff" />

            {/* Significance range callouts above tails */}
            <g>
              <line x1={curveLeft + 4} y1={142} x2={zx(-1.65)} y2={142} stroke="#0f172a" strokeWidth="1.5" />
              <polygon points={`${curveLeft + 4},142 ${curveLeft + 11},138 ${curveLeft + 11},146`} fill="#0f172a" />
              <line x1={zx(-1.65)} y1={132} x2={zx(-1.65)} y2={152} stroke="#0f172a" strokeWidth="1.4" />
              <text x={(curveLeft + zx(-1.65)) / 2} y={160} textAnchor="middle" fill="#0f172a" fontSize="11" fontWeight="600">
                Significativo
              </text>

              <line x1={zx(1.65)} y1={142} x2={curveRight - 4} y2={142} stroke="#0f172a" strokeWidth="1.5" />
              <polygon points={`${curveRight - 4},142 ${curveRight - 11},138 ${curveRight - 11},146`} fill="#0f172a" />
              <line x1={zx(1.65)} y1={132} x2={zx(1.65)} y2={152} stroke="#0f172a" strokeWidth="1.4" />
              <text x={(zx(1.65) + curveRight) / 2} y={160} textAnchor="middle" fill="#0f172a" fontSize="11" fontWeight="600">
                Significativo
              </text>
            </g>

            {/* 7 Critical Zones under Bell Curve */}
            {BELL_ZONES.map((zone) => (
              <path
                key={zone.id}
                d={buildBellSlicePath(zone.from, zone.to, zx, zy)}
                fill={zone.fill}
                stroke="#0f172a"
                strokeWidth="0.8"
              />
            ))}

            {/* Bold Bell Curve Outline */}
            <path d={buildBellOutlinePath(zMin, zMax, zx, zy)} fill="none" stroke="#0f172a" strokeWidth="2" />
            <line x1={curveLeft} y1={curveBottom} x2={curveRight} y2={curveBottom} stroke="#0f172a" strokeWidth="1.5" />

            {/* Random label inside bell */}
            <text x={zx(0)} y={(curveTop + curveBottom) / 2 + 12} textAnchor="middle" fill="#1e293b" fontSize="12" fontWeight="600">
              (Aleatório)
            </text>

            {/* Critical Z-score ticks */}
            {[-2.58, -1.96, -1.65, 0, 1.65, 1.96, 2.58].map((tick) => (
              <g key={tick}>
                <line x1={zx(tick)} x2={zx(tick)} y1={curveBottom} y2={curveBottom + 4} stroke="#334155" strokeWidth="1" />
                <text x={zx(tick)} y={curveBottom + 15} textAnchor="middle" fill="#475569" fontSize="8.5">
                  {tick === 0 ? '0' : fmtSigned(tick, 2)}
                </text>
              </g>
            ))}

            {/* Right-hand Significance & Critical Value Legend Table */}
            <g transform="translate(418, 18)">
              <text x="28" y="10" textAnchor="middle" fill="#0f172a" fontSize="10" fontWeight="700">
                Significância
              </text>
              <text x="28" y="22" textAnchor="middle" fill="#0f172a" fontSize="10" fontWeight="700">
                (valor p)
              </text>
              <text x="112" y="10" textAnchor="middle" fill="#0f172a" fontSize="10" fontWeight="700">
                Valor crítico
              </text>
              <text x="112" y="22" textAnchor="middle" fill="#0f172a" fontSize="10" fontWeight="700">
                (escore Z)
              </text>
              {BELL_ZONES.map((zone, idx) => {
                const ry = 36 + idx * 19;
                return (
                  <g key={zone.id}>
                    <text x="44" y={ry + 10} textAnchor="end" fill="#1e293b" fontSize="9.5" fontWeight="600">
                      {zone.pLabel}
                    </text>
                    <rect x="52" y={ry + 1} width="16" height="10" fill={zone.fill} stroke="#334155" strokeWidth="0.8" />
                    <text x="112" y={ry + 10} textAnchor="middle" fill="#1e293b" fontSize="9.5">
                      {zone.zLabel}
                    </text>
                  </g>
                );
              })}
            </g>

            {/* Observed Z marker & dashed drop line to active regime box */}
            {zRaw !== null && zClamped !== null && (
              <g>
                <line
                  x1={zMarkerX}
                  x2={zMarkerX}
                  y1={curveTop - 16}
                  y2={curveBottom + 6}
                  stroke={REGIME_STROKE[regime]}
                  strokeWidth="2.2"
                />
                <circle
                  cx={zMarkerX}
                  cy={zy(normalPdf(zClamped))}
                  r="4.5"
                  fill={REGIME_STROKE[regime]}
                  stroke="#ffffff"
                  strokeWidth="1.5"
                />
                <rect
                  x={Math.max(12, Math.min(curveRight - 104, zMarkerX - 52))}
                  y={curveTop - 38}
                  width="104"
                  height="22"
                  rx="4"
                  fill="#0f172a"
                />
                <text
                  x={Math.max(64, Math.min(curveRight - 52, zMarkerX))}
                  y={curveTop - 23}
                  textAnchor="middle"
                  fill="#ffffff"
                  fontSize="10.5"
                  fontWeight="700"
                >
                  Z = {fmtSigned(zRaw, 2)}
                </text>
                <path
                  d={`M ${zMarkerX.toFixed(1)} ${curveBottom + 18} L ${zMarkerX.toFixed(1)} 274 L ${activeBoxCenter.toFixed(1)} 274 L ${activeBoxCenter.toFixed(1)} ${boxY - 6}`}
                  fill="none"
                  stroke={REGIME_STROKE[regime]}
                  strokeWidth="2.2"
                  strokeDasharray="4 4"
                />
              </g>
            )}

            {/* 3 Regime Schematics: Disperso, Aleatório, Agrupado */}
            <RegimeMosaic
              values={MOSAIC_DISPERSED}
              title="Disperso"
              active={zRaw !== null && regime === 'dispersed'}
              strokeColor={REGIME_STROKE.dispersed}
              x={boxPositions.dispersed}
              y={boxY}
              w={boxWidth}
              h={boxHeight}
            />
            <RegimeMosaic
              values={MOSAIC_RANDOM}
              title="Aleatório"
              active={zRaw !== null && regime === 'random'}
              strokeColor={REGIME_STROKE.random}
              x={boxPositions.random}
              y={boxY}
              w={boxWidth}
              h={boxHeight}
            />
            <RegimeMosaic
              values={MOSAIC_CLUSTERED}
              title="Agrupado"
              active={zRaw !== null && regime === 'clustered'}
              strokeColor={REGIME_STROKE.clustered}
              x={boxPositions.clustered}
              y={boxY}
              w={boxWidth}
              h={boxHeight}
            />
          </svg>

          <p className="mt-2 border-t border-slate-200 pt-2 text-center text-xs font-medium text-slate-700">
            {interpretationText}
          </p>
        </div>

        <footer className="lacir-figure__footer">
          <span className="lacir-figure__sample">
            I = {moran.globalI !== null ? fmtSigned(moran.globalI, 3) : '—'} · Z ={' '}
            {zRaw !== null ? fmtSigned(zRaw, 2) : '—'}
          </span>
          <span className="lacir-figure__source">
            {moran.pPermutation !== null
              ? `p por permutação ${fmtPEq(moran.pPermutation)} (${moran.permutations} permutações)`
              : `${moran.permutations} permutações`}
          </span>
        </footer>
      </div>
    </article>
  );
}

/**
 * Dedicated GeoDa-style Moran Scatterplot (with LISA significance coloring & slope)
 * and ArcGIS-style Global Moran Z-score Critical Normal Distribution diagram.
 */
export function MoranDiagnosticsCharts({
  moran,
  contextSubtitle,
}: {
  moran: MoranDiagnosticsData;
  contextSubtitle?: string;
}) {
  if (!moran.points.length) return null;

  return (
    <section className="lacir-figure-dashboard" aria-label="Gráficos espaciais de Moran">
      <header className="lacir-figure-dashboard__header">
        <div>
          <div className="lacir-figure-dashboard__eyebrow">
            <ChartNoAxesCombined size={14} aria-hidden /> ANÁLISE ESPACIAL · MORAN GLOBAL E LISA
          </div>
          <div className="lacir-figure-dashboard__title">
            <h2>Gráficos de autocorrelação espacial (Moran)</h2>
            <AnalysisInfo
              title="Diagnósticos visuais de Moran"
              detail="Reúne a dispersão de Moran com quadrantes LISA (Alto–Alto, Baixo–Baixo, Baixo–Alto, Alto–Baixo e Não significativo) e a curva normal crítica do escore Z global indicando padrão Disperso, Aleatório ou Agrupado."
            />
          </div>
          <p className="lacir-figure-dashboard__caption">
            {contextSubtitle?.trim() || `${moran.grain} · ${moran.unitCount.toLocaleString('pt-BR')} unidades avaliadas`}
          </p>
        </div>
      </header>
      <div className="lacir-figure-grid">
        <MoranScatterplotCard moran={moran} subtitle={contextSubtitle} />
        <MoranCriticalCurveCard moran={moran} subtitle={contextSubtitle} />
      </div>
    </section>
  );
}
