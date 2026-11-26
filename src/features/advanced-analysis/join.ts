import { resolveBrazilianUf } from '@/geo/brazilianUf';
import { isMissing, MAX_ANALYSIS_CELLS } from './dataset';
import { civilPeriod } from './timeSeries';

export interface JoinKey { left: string; right: string; format: 'exact' | 'uf' | 'ibge6' | 'day' | 'month' }
export interface JoinPlan { keys: JoinKey[]; columns: string[] }
interface InvalidUfKeys { unknown: number; ambiguous: number }
export interface JoinCounts {
  leftRows: number;
  rightRows: number;
  matched: number;
  unmatched: number;
  ufKeys?: { left: InvalidUfKeys; right: InvalidUfKeys };
}
export interface JoinAudit extends JoinCounts {
  plan: JoinPlan;
  previous?: JoinAudit;
  left: { name: string; sha256: string; sheet?: string };
  right: { name: string; sha256: string; sheet?: string };
}

function select(headers: string[], name: string) {
  const position = headers.indexOf(name);
  if (position < 0) throw new Error(`A coluna “${name}” não está disponível para o cruzamento.`);
  return position;
}

function code(raw: string, format: JoinKey['format'], invalidUfKeys?: InvalidUfKeys) {
  const value = raw.trim();
  if (isMissing(value)) return undefined;
  if (format === 'exact') return value;
  if (format === 'uf') {
    const resolved = resolveBrazilianUf(value);
    if (resolved.status === 'matched') return resolved.uf.sigla;
    if (invalidUfKeys) invalidUfKeys[resolved.status] += 1;
    return undefined;
  }
  if (format === 'day' || format === 'month') return String(civilPeriod(value, format));
  if (!/^\d{6,7}$/.test(value)) throw new Error('A chave municipal precisa ter 6 ou 7 dígitos para usar a conversão IBGE.');
  return value.slice(0, 6);
}

function keyFor(row: string[], positions: number[], keys: JoinKey[], invalidUfKeys?: InvalidUfKeys): string | undefined {
  const values = positions.map((position, index) => code(row[position], keys[index].format, invalidUfKeys));
  return values.some((value) => value === undefined) ? undefined : JSON.stringify(values);
}

export async function joinTables(
  left: { headers: string[]; rows: string[][] },
  rightHeaders: string[],
  blocks: AsyncIterable<string[][]>,
  plan: JoinPlan,
  onProgress?: (count: number) => void,
) {
  if (!plan.keys.length || !plan.columns.length) throw new Error('Escolha as chaves e as colunas auxiliares do cruzamento.');
  const leftPositions = plan.keys.map(({ left: name }) => select(left.headers, name));
  const rightPositions = plan.keys.map(({ right: name }) => select(rightHeaders, name));
  if (new Set(leftPositions).size !== plan.keys.length || new Set(rightPositions).size !== plan.keys.length) {
    throw new Error('Cada coluna-chave pode ser usada uma vez por tabela.');
  }
  const valuesToAdd = plan.columns.map((name) => select(rightHeaders, name));
  const headers = [...left.headers, ...plan.columns.map((name) => `aux_${name}`)];
  if (headers.length > 128 || new Set(headers.map((name) => name.toLowerCase())).size !== headers.length) {
    throw new Error('O cruzamento deve produzir até 128 colunas de nomes distintos.');
  }
  if (left.rows.length * headers.length > MAX_ANALYSIS_CELLS) throw new Error('O cruzamento excede o limite de células em memória.');
  const ufKeys: JoinCounts['ufKeys'] = plan.keys.some(({ format }) => format === 'uf') ? {
    left: { unknown: 0, ambiguous: 0 }, right: { unknown: 0, ambiguous: 0 },
  } : undefined;
  const leftKeys = left.rows.map((row) => keyFor(row, leftPositions, plan.keys, ufKeys?.left));
  const requested = new Set(leftKeys.filter((key) => key !== undefined));
  const matches = new Map<string, string[]>();
  let rightRows = 0;
  for await (const rows of blocks) {
    for (const row of rows) {
      const key = keyFor(row, rightPositions, plan.keys, ufKeys?.right);
      if (key === undefined || !requested.has(key)) continue;
      if (matches.has(key)) throw new Error('Há uma chave duplicada na base auxiliar que corresponde à base principal. Use uma chave composta ou revise o grão dos dados.');
      matches.set(key, valuesToAdd.map((position) => row[position]));
    }
    rightRows += rows.length;
    onProgress?.(rightRows);
  }
  const absent = plan.columns.map(() => '');
  let matched = 0;
  const rows = left.rows.map((row, i) => {
    const key = leftKeys[i];
    const values = key === undefined ? undefined : matches.get(key);
    if (values) matched += 1;
    return [...row, ...(values ?? absent)];
  });
  const audit: JoinCounts = { leftRows: rows.length, rightRows, matched, unmatched: rows.length - matched };
  if (ufKeys) audit.ufKeys = ufKeys;
  return { headers, rows, audit };
}

export function encodeTable(headers: string[], rows: string[][]): string {
  const encode = (row: string[]) => row.map((value) => `"${value.replace(/"/g, '""')}"`).join(',');
  return [encode(headers), ...rows.map(encode)].join('\n');
}
