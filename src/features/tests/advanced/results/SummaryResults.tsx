import { PValue, isPColumn } from '@/features/tests/shared/significance';
import { useState } from 'react';
import { Button } from '@/components/ui/button';
import {
  Pagination,
  PaginationContent,
  PaginationEllipsis,
  PaginationItem,
  PaginationLink,
  PaginationNext,
  PaginationPrevious,
  buildPaginationItems,
} from '@/components/ui/pagination';
import { csvCell, downloadText } from '@/features/advanced-analysis/exportRun';
import type { SummaryResult } from '@/features/advanced-analysis/summary';
import { ChartCanvas } from '@/shared/charts/ChartCanvas';
import { BASE_OPTS, COLORS, mergeChartOptions } from '@/shared/charts/chartTheme';
import { fmtNumber, fmtP } from '@/shared/format';
import { AnalysisInfo } from '@/shared/info/AnalysisInfo';
import { TableExportActions } from '@/shared/tables/TableExportActions';
import { MoranDiagnosticsCharts } from './MoranDiagnosticsCharts';

const PAGE_SIZE = 30;

function SummaryTable({ table, index, alpha }: { alpha: number; table: SummaryResult['tabulation']['tables'][number]; index: number }) {
  const [page, setPage] = useState(0);
  const first = page * PAGE_SIZE;
  const totalPages = Math.max(1, Math.ceil(table.rows.length / PAGE_SIZE));
  const pageItems = buildPaginationItems(page, totalPages);
  const exportTable = {
    title: table.title,
    filename: `lacir-tabela-${index + 1}`,
    headers: table.columns,
    rows: table.rows.map((row) =>
      row.map((cell, j) =>
        typeof cell === 'number'
          ? isPColumn(table.columns[j])
            ? fmtP(cell)
            : fmtNumber(cell, Number.isInteger(cell) ? 0 : 3)
          : String(cell ?? '—'),
      ),
    ),
  };
  return <section className="space-y-2 border-t border-border pt-4">
    <div className="flex flex-wrap items-center justify-between gap-2">
      <div className="flex flex-wrap items-center gap-2">
        <h3 className="font-medium">{table.title}</h3>
        <AnalysisInfo title={table.title} />
      </div>
      <TableExportActions table={exportTable} />
    </div>
    <div className="overflow-x-auto">
      <table className="w-full text-left text-sm tabular-nums" aria-label={table.title}>
        <thead className="border-b border-border text-muted-foreground"><tr>
          {table.columns.map((column, i) => <th key={i} scope="col" className="px-2 py-2">{column}</th>)}
        </tr></thead>
        <tbody>{table.rows.slice(first, first + PAGE_SIZE).map((row, i) => <tr key={i} className="border-b border-border">
          {row.map((cell, j) => <td key={j} className="px-2 py-2">{typeof cell === 'number'
            ? isPColumn(table.columns[j]) ? <PValue value={cell} alpha={alpha} /> : fmtNumber(cell, Number.isInteger(cell) ? 0 : 3)
            : cell ?? '—'}</td>)}
        </tr>)}</tbody>
      </table>
    </div>
    {!table.rows.length && <p className="text-sm text-muted-foreground">Nenhuma unidade nesta situação.</p>}
    {table.rows.length > PAGE_SIZE && (
      <div className="flex flex-col items-center gap-1 pt-1">
        <Pagination aria-label={`Paginação da tabela ${table.title}`}>
          <PaginationContent>
            <PaginationItem>
              <PaginationPrevious disabled={page === 0} onClick={() => setPage(page - 1)} />
            </PaginationItem>
            {pageItems.map((item, idx) => (
              <PaginationItem key={item === 'ellipsis' ? `ellipsis-${idx}` : item}>
                {item === 'ellipsis' ? (
                  <PaginationEllipsis />
                ) : (
                  <PaginationLink isActive={item === page} onClick={() => setPage(item)}>
                    {item + 1}
                  </PaginationLink>
                )}
              </PaginationItem>
            ))}
            <PaginationItem>
              <PaginationNext disabled={page + 1 >= totalPages} onClick={() => setPage(page + 1)} />
            </PaginationItem>
          </PaginationContent>
        </Pagination>
        <span className="text-[11px] text-muted-foreground tabular-nums">
          {first + 1}–{Math.min(first + PAGE_SIZE, table.rows.length)} de {table.rows.length}
        </span>
      </div>
    )}
    {!!table.rows.length && <div className="flex flex-wrap items-center gap-2">
      <Button type="button" variant="outline" onClick={() => {
        const csv = [table.columns, ...table.rows].map((row) => row.map((cell) => csvCell(cell ?? '')).join(',')).join('\r\n');
        downloadText(`lacir-tabela-${index + 1}.csv`, csv, 'text/csv;charset=utf-8');
      }}>Tabela CSV</Button>
    </div>}
  </section>;
}

export function SummaryResults({ tabulation, method, alpha = 0.05, showCurve = true }: { tabulation: SummaryResult['tabulation']; method: string; alpha?: number; showCurve?: boolean }) {
  const curve = tabulation.curve;
  return <>
    {showCurve && tabulation.moran && <MoranDiagnosticsCharts moran={tabulation.moran} />}
    {showCurve && curve && !tabulation.moran && <ChartCanvas type="scatter" height={330} ariaLabel={`${curve.yLabel} por ${curve.xLabel}`}
      data={{ datasets: [{ label: curve.yLabel, data: curve.points.filter((point): point is { x: number; y: number } => point.y !== null),
        showLine: method !== 'moran', borderColor: COLORS.primary, backgroundColor: COLORS.primary, pointRadius: method === 'moran' ? 3 : 0 }] }}
      options={mergeChartOptions(BASE_OPTS, { scales: {
        x: { type: 'linear', title: { text: curve.xLabel, display: true } },
        y: { type: 'linear', title: { text: curve.yLabel, display: true } },
      } })} />}
    {tabulation.tables.map((table, index) => <SummaryTable alpha={alpha} key={index} table={table} index={index} />)}
    {tabulation.notes && <p className="text-xs leading-relaxed text-muted-foreground">{tabulation.notes}</p>}
  </>;
}
