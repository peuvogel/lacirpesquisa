import { useContext, useMemo } from 'react';
import { AnalysisAuditContext } from '@/features/tests/shared/significance';
import { useOptionalStatisticsSession } from '@/shared/session/StatisticsSessionProvider';
import { isColumnActive, type TableDocument } from '@/shared/data-input/tableDocument';
import { extractActiveDatasetTable } from '@/features/tests/shared/handoffBindings';
import type { FigureDataset } from './descriptiveChart';

export function useFigureDataset(explicit?: FigureDataset | null): FigureDataset | undefined {
  const audit = useContext(AnalysisAuditContext) as { entrada?: { headers: string[]; rows: string[][]; document?: TableDocument }; teste?: string } | undefined;
  const session = useOptionalStatisticsSession();
  const input = audit?.entrada;
  const dataset = session?.dataset;
  return useMemo(() => {
    if (explicit === null) return undefined;
    if (explicit) return explicit;
    if (input) {
      const indices = input.headers.flatMap((_, i) => !input.document || isColumnActive(input.document.columns[i]) ? [i] : []);
      return { headers: indices.map((i) => input.headers[i]), rows: indices.length === input.headers.length ? input.rows : input.rows.map((row) => indices.map((i) => row[i])),
        name: dataset?.sourceLabel ?? 'Dados confirmados', version: input.document ? `${input.document.id}:${input.document.revision}` : String(dataset?.confirmedAt ?? ''),
        scope: 'Linhas incluídas na tabela confirmada. Cada gráfico informa sua própria amostra válida.',
        kinds: input.document ? indices.map((i) => input.document!.columns[i].type === 'numerica' ? 'numeric' as const : input.document!.columns[i].type === 'tempo' ? 'time' as const : 'category' as const) : undefined,
      };
    }
    if (!dataset) return undefined;
    const table = extractActiveDatasetTable(dataset);
    return { ...table, name: dataset.sourceLabel, version: dataset.table ? `${dataset.table.id}:${dataset.table.revision}` : String(dataset.confirmedAt), scope: 'Linhas incluídas na tabela ativa.' };
  }, [explicit, input, dataset]);
}
