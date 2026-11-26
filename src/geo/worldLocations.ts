import catalog from './worldCountryCatalog.json';
import { normalizeHeaderToken } from '@/shared/data-input/parseTabular';
import { resolveBrazilianUf, ufHeaderEvidence } from './brazilianUf';

export const WORLD_COUNTRIES = catalog;
export type WorldCountry = typeof catalog[number];
export const CONTINENTS: Record<string, string> = { Africa: 'África', Asia: 'Ásia', Europe: 'Europa', 'North America': 'América do Norte', 'South America': 'América do Sul', Oceania: 'Oceania', Antarctica: 'Antártida' };
type Location = { kind: 'country'; country: WorldCountry } | { kind: 'continent'; continent: string } | { kind: 'world' } | { kind: 'unknown' } | { kind: 'ambiguous' };
const aliases = new Map<string, WorldCountry[]>();
for (const country of catalog) {
  for (const name of [country.iso2, country.iso3, country.numeric, country.numeric ? String(Number(country.numeric)) : '', country.name, ...country.aliases]) {
    if (!name || name === '-99') continue;
    const key = normalizeHeaderToken(name);
    const current = aliases.get(key) ?? [];
    if (!current.some(({ iso3 }) => iso3 === country.iso3)) current.push(country);
    aliases.set(key, current);
  }
}
for (const [name, iso3] of Object.entries({ EUA: 'USA', 'U.S.': 'USA', 'U.S.A.': 'USA', UK: 'GBR', 'Reino Unido da Grã-Bretanha e Irlanda do Norte': 'GBR', 'Estados Unidos da América': 'USA', 'Coreia do Sul': 'KOR', 'Coreia do Norte': 'PRK', 'Russia': 'RUS' })) {
  const country = catalog.find((country) => country.iso3 === iso3);
  if (country) aliases.set(normalizeHeaderToken(name), [country]);
}
const continents = new Map<string, string>();
for (const [key, name] of Object.entries(CONTINENTS)) for (const alias of [key, name]) continents.set(normalizeHeaderToken(alias), key);
for (const alias of ['America', 'Americas', 'Américas', '019']) continents.set(normalizeHeaderToken(alias), 'Americas');
for (const [alias, key] of Object.entries({ '002': 'Africa', '142': 'Asia', '150': 'Europe', '009': 'Oceania', '021': 'North America', '005': 'South America' })) continents.set(alias, key);

export function resolveWorldLocation(raw: string): Location {
  const key = normalizeHeaderToken(raw.trim());
  if (['world', 'mundo', 'global', 'wld', '001'].includes(key)) return { kind: 'world' };
  const continent = continents.get(key);
  if (continent) return { kind: 'continent', continent };
  const found = aliases.get(key);
  if (found?.length === 1) return { kind: 'country', country: found[0] };
  if (found?.length) return { kind: 'ambiguous' };
  // Composite identifiers, e.g. "BRA - Brasil", must agree on the same country.
  const parts = raw.split(/\s+[–—-]\s+|\s*[()|]\s*/).filter(Boolean);
  if (parts.length > 1) {
    const countries = parts.map((part) => aliases.get(normalizeHeaderToken(part)));
    if (countries.every((items) => items?.length === 1)) {
      const iso3 = countries[0]![0].iso3;
      return countries.every((items) => items![0].iso3 === iso3) ? { kind: 'country', country: countries[0]![0] } : { kind: 'ambiguous' };
    }
  }
  return { kind: 'unknown' };
}

/** Explicit country headers accept ISO numeric codes; unrelated numbers never infer geography. */
export function isWorldLocationColumn(name: string, values: readonly string[]): boolean {
  if (ufHeaderEvidence(name)) return false;
  const header = normalizeHeaderToken(name);
  if (/\b(pais|paises|country|countries|continent|continente|continentes|iso2|iso3|iso a2|iso a3|iso alpha2|iso alpha3)\b/.test(header)) return true;
  if (/\b(paciente|patient|nome|name|id|cnes|municipio|cidade)\b/.test(header)) return false;
  const sample = values.filter((value) => value.trim()).slice(0, 160);
  if (!sample.length || sample.every((value) => resolveBrazilianUf(value).status === 'matched')) return false;
  const matched = sample.filter((value) => ['country', 'continent'].includes(resolveWorldLocation(value).kind));
  return matched.length / sample.length >= .8 && matched.some((value) => /[a-zÀ-ÿ]{3}/i.test(value));
}

export function findWorldLocationColumn(columns: readonly { name: string }[], rows: readonly (readonly string[])[]): number {
  return columns.findIndex(({ name }, index) => isWorldLocationColumn(name, rows.slice(0, 160).map((row) => row[index] ?? '')));
}
