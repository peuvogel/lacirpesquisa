import { z95 } from '@/features/advanced-analysis/models';
import { fmtNumber, fmtP } from '@/shared/format';
import { TableExportActions } from '@/shared/tables/TableExportActions';
import { PValue } from './significance';

export function RegressionCoefficients({ output, scope, alpha }: { output: unknown; scope?: string; alpha: number }) {
  const value = output as { result?: { coefficients?: Array<{ term: string; beta: number; se: number; z: number; p: number }> }; dataset?: { design?: { offset?: number[] } } };
  if (!Array.isArray(value?.result?.coefficients)) return null;
  const effect = scope === 'logistica' ? 'Odds ratio' : value.dataset?.design?.offset ? 'Razão de taxas' : 'Razão de médias';
  const headers = ['Termo', 'β', 'Erro-padrão', 'z', effect, 'IC95%', 'p'];
  const exportTable = {
    title: 'Coeficientes da regressão',
    filename: `lacir-coeficientes-${scope ?? 'regressao'}`,
    headers,
    rows: value.result.coefficients.map((row) => [
      row.term,
      fmtNumber(row.beta, 4),
      fmtNumber(row.se, 4),
      fmtNumber(row.z, 4),
      fmtNumber(Math.exp(row.beta), 4),
      `${fmtNumber(Math.exp(row.beta - z95 * row.se), 4)} a ${fmtNumber(Math.exp(row.beta + z95 * row.se), 4)}`,
      fmtP(row.p),
    ]),
  };
  return <div className="space-y-1.5">
    <div className="flex justify-end">
      <TableExportActions table={exportTable} />
    </div>
    <div className="overflow-x-auto">
      <table aria-label="Coeficientes da regressão" className="w-full text-left text-sm tabular-nums">
        <thead className="border-b border-border"><tr>{headers.map((label) => <th key={label} className="px-3 py-2">{label}</th>)}</tr></thead>
        <tbody>{value.result.coefficients.map((row) => <tr key={row.term} className="border-b border-border">
          <th scope="row" className="px-3 py-2 font-medium">{row.term}</th>
          {[row.beta, row.se, row.z, Math.exp(row.beta)].map((number, i) => <td key={i} className="px-3 py-2">{fmtNumber(number, 4)}</td>)}
          <td className="px-3 py-2">{fmtNumber(Math.exp(row.beta - z95 * row.se), 4)} a {fmtNumber(Math.exp(row.beta + z95 * row.se), 4)}</td>
          <td className="px-3 py-2"><PValue value={row.p} alpha={alpha} /></td>
        </tr>)}</tbody>
      </table>
    </div>
  </div>;
}
