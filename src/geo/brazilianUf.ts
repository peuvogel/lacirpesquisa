import { UF_LIST, type UfEntry } from '@/routes/mapas/ufCodes';
import { normalizeHeaderToken } from '@/shared/data-input/parseTabular';

type UfTag = 'sigla' | 'name' | 'code' | 'combined';
type UfAlias = { uf: UfEntry; tag: Exclude<UfTag, 'combined'> };

export type UfResolution =
  | { status: 'matched'; uf: UfEntry; tag: UfTag }
  | { status: 'unknown' }
  | { status: 'ambiguous'; candidates: string[] };

export interface UfColumnProfile {
  kind: 'uf';
  evidence: 'header' | 'values';
  matched: number;
  unknown: number;
  ambiguous: number;
  states: string[];
}

// One source of truth for official names, siglas and two-digit IBGE codes.
// The 27 sigla/code pairs also match UF_COD used in the local Tórax extracts.
const aliases = new Map<string, UfAlias>();
for (const uf of UF_LIST) {
  aliases.set(uf.ibgeCode, { uf, tag: 'code' });
  aliases.set(uf.sigla.toLowerCase(), { uf, tag: 'sigla' });
  aliases.set(normalizeHeaderToken(uf.name), { uf, tag: 'name' });
}
const maxAliasWords = Math.max(...[...aliases.keys()].map((name) => name.split(' ').length));

/** Resolves whole UF labels, including composites such as "29 – Bahia (BA)". */
export function resolveBrazilianUf(value: string): UfResolution {
  const raw = value.trim();
  if (!raw || /^[+-]\d|^\d+[.,]\d+$/.test(raw)) return { status: 'unknown' };
  const direct = aliases.get(raw.toLowerCase());
  if (direct) return { status: 'matched', ...direct };
  const token = normalizeHeaderToken(raw)
    .replace(/^(?:uf(?: de)?|estado(?: d[aeo])?|state) (.+)$/, '$1')
    .replace(/^(\d{2})([a-z]{2})$/, '$1 $2')
    .replace(/^([a-z]{2})(\d{2})$/, '$1 $2');
  const exact = aliases.get(token);
  if (exact) return { status: 'matched', ...exact };

  const words = token.split(' ');
  if (words.length < 2 || words.length > 3 * maxAliasWords) return { status: 'unknown' };
  const resolved = new Map<string, UfEntry>();
  let parts = 0;
  for (let start = 0; start < words.length;) {
    let end = Math.min(start + maxAliasWords, words.length);
    let alias: UfAlias | undefined;
    for (; end > start; end -= 1) {
      alias = aliases.get(words.slice(start, end).join(' '));
      if (alias) break;
    }
    if (!alias || parts === 3) return { status: 'unknown' };
    resolved.set(alias.uf.sigla, alias.uf);
    parts += 1;
    start = end;
  }
  if (resolved.size > 1) return { status: 'ambiguous', candidates: [...resolved.keys()].sort() };
  const uf = resolved.values().next().value;
  return uf ? { status: 'matched', uf, tag: 'combined' } : { status: 'unknown' };
}

export function ufHeaderEvidence(name: string): 'explicit' | 'state' | undefined {
  const token = normalizeHeaderToken(name).replace(/^(?:aux )+/, '');
  if (/^(?:cduf|coduf|siglauf|nomeuf|ufcod|statecode|estado uf)$/.test(token)
    || /^(?:(?:cd|cod|codigo|code|id|name|nome|nm|sigla|ibge)(?: d[aeo])? )*(?:uf|unidade da federacao|unidade federativa|state)(?: (?:de|da|do|cod|codigo|code|cd|ibge|name|sigla|nome|source|origem|destino|res|residencia|moradia|int|internacao|nascimento|ocorrencia|notificacao|zi|estado))*$/.test(token)) {
    return 'explicit';
  }
  if (/^(?:(?:codigo|cod|nome|sigla)(?: d[aeo])? )?estados?(?: (?:de|da|do|origem|destino|res|residencia|moradia|int|internacao|nascimento|ocorrencia|notificacao))*$/.test(token)) {
    return 'state';
  }
}

/** Identifies state columns without interpreting a column of unrelated numbers as IBGE codes. */
export function profileUfColumn(
  name: string,
  rows: readonly (readonly string[])[],
  index: number,
  isMissing = (raw: string) => !raw.trim(),
): UfColumnProfile | undefined {
  const header = ufHeaderEvidence(name);
  const token = normalizeHeaderToken(name).replace(/^(?:aux )+/, '');
  if (!header && /^(?:id|cnes|cpf|cns|n aih|code muni|cod ?mun\d*|cod ibge|municipio|iso\d*|paciente|participante|sujeito|nome)(?: |$)/.test(token)) {
    return undefined;
  }

  const distinct = new Map<string, UfResolution>();
  function resolve(raw: string) {
    const cached = distinct.get(raw);
    if (cached) return cached;
    const resolved = resolveBrazilianUf(raw);
    if (distinct.size < 128) distinct.set(raw, resolved);
    return resolved;
  }
  if (!header) {
    const sampleStep = Math.max(1, Math.floor(rows.length / 24));
    let hasTextTag = false;
    for (let row = 0; row < rows.length && !hasTextTag; row += sampleStep) {
      const resolved = resolve(rows[row][index] ?? '');
      hasTextTag = resolved.status === 'matched' && resolved.tag !== 'code';
    }
    if (!hasTextTag) return undefined;
  }

  let matched = 0;
  let unknown = 0;
  let ambiguous = 0;
  const tags = new Set<UfTag>();
  const states = new Set<string>();
  for (const row of rows) {
    const raw = row[index] ?? '';
    if (isMissing(raw)) continue;
    const resolved = resolve(raw);
    if (resolved.status === 'matched') {
      matched += 1;
      states.add(resolved.uf.sigla);
      tags.add(resolved.tag);
    } else if (resolved.status === 'ambiguous') ambiguous += 1;
    else unknown += 1;
  }
  const observed = matched + unknown + ambiguous;
  if (header === 'state' && (!matched || matched < observed / 2)) return undefined;
  // For data-only evidence, require text labels with wide coverage and either
  // multiple states or multiple forms of the same state (e.g. BA, Bahia, 29).
  if (!header && (matched < observed * 0.9 || (states.size < 2 && tags.size < 2) || (tags.size === 1 && tags.has('code')))) {
    return undefined;
  }
  return { kind: 'uf', evidence: header ? 'header' : 'values', matched, unknown, ambiguous, states: [...states].sort() };
}

export function ufCategory(raw: string, geography?: UfColumnProfile): string {
  const value = raw.trim();
  if (!geography) return value;
  const resolved = resolveBrazilianUf(value);
  return resolved.status === 'matched' ? resolved.uf.sigla : value;
}
