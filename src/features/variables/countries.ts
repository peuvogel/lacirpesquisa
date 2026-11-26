/**
 * Países e mundo para as variáveis internacionais (OMS, Banco Mundial, PNUD, IBAS). A receita guarda ISO3 em
 * `paises`; lista vazia = todos os países. "WLD" é o total mundial publicado pela OMS (GHO) e pelo Banco Mundial.
 */
import catalog from '@/geo/worldCountryCatalog.json';
import { normalizeSearch } from './catalog';

export const WORLD = 'WLD';

export interface Country { iso3: string; iso2: string; nome: string; continente: string; aliases: string[] }

export const CONTINENT_LABEL: Record<string, string> = {
  'South America': 'América do Sul', 'North America': 'América do Norte e Central', Europe: 'Europa', Africa: 'África', Asia: 'Ásia', Oceania: 'Oceania',
};

export const COUNTRIES: readonly Country[] = catalog
  .filter((c) => c.iso3 && c.iso3 !== '-99' && CONTINENT_LABEL[c.continent])
  .map((c) => ({ iso3: c.iso3, iso2: c.iso2, nome: c.name, continente: c.continent, aliases: c.aliases }))
  .sort((a, b) => a.nome.localeCompare(b.nome, 'pt-BR'));

// Nomes alternativos do dicionário oficial de países do WHO Mortality Database.
// https://www.who.int/data/data-collection-tools/who-mortality-database
export const WHO_COUNTRY_ALIASES: Partial<Record<string, string>> = {
  FSM: 'Micronesia (Federated States of)',
  IRN: 'Iran (Islamic Republic of)',
  LAO: "Lao People's Democratic Republic",
  LBY: 'Libyan Arab Jamahiriya',
  MDA: 'Republic of Moldova',
  PRK: "Democratic Peoples's Republic of Korea",
  PSE: 'Occupied Palestinian Territory',
  SYR: 'Syrian Arab Republic',
  TWN: 'China: Province of Taiwan only',
  VCT: 'Saint Vincent and Grenadines',
  VIR: 'Virgin Islands (USA)',
};

export const COUNTRY_BY_ISO3 = new Map(COUNTRIES.map((c) => [c.iso3, c]));
export const ISO3_BY_ISO2 = new Map(COUNTRIES.filter((c) => c.iso2).map((c) => [c.iso2, c.iso3]));

export const countryName = (iso3: string) => (iso3 === WORLD ? 'Mundo (total mundial)' : COUNTRY_BY_ISO3.get(iso3)?.nome ?? iso3);

export function continentCountries(continente: string): string[] {
  return COUNTRIES.filter((c) => c.continente === continente).map((c) => c.iso3);
}

/** Busca por nome em português, nomes alternativos (inglês, espanhol…) e ISO2/ISO3. */
export function searchCountries(query: string, limit = 10): Country[] {
  const q = normalizeSearch(query);
  if (q.length < 2) return [];
  const exact: Country[] = []; const rest: Country[] = [];
  for (const c of COUNTRIES) {
    const nomes = [c.nome, ...c.aliases].map(normalizeSearch);
    if (c.iso3.toLowerCase() === q || c.iso2.toLowerCase() === q || nomes.some((n) => n === q)) exact.push(c);
    else if (nomes.some((n) => n.includes(q))) rest.push(c);
  }
  return [...exact, ...rest].slice(0, limit);
}

/** Liga/desliga um continente inteiro (se já está todo escolhido, tira). */
export function toggleContinent(paises: readonly string[], continente: string): string[] {
  const alvo = continentCountries(continente);
  const tem = new Set(paises);
  return alvo.every((iso) => tem.has(iso)) ? paises.filter((iso) => !alvo.includes(iso)) : [...paises, ...alvo.filter((iso) => !tem.has(iso))];
}

export function toggleCountry(paises: readonly string[], iso3: string): string[] {
  return paises.includes(iso3) ? paises.filter((p) => p !== iso3) : [...paises, iso3];
}

/** Rótulo curto da escolha ("Todos os países", "Mundo + Argentina, Chile e mais 3"). */
export function describeCountries(paises: readonly string[]): string {
  if (!paises.length) return 'Todos os países';
  const nomes = paises.map(countryName);
  return nomes.length <= 3 ? nomes.join(', ') : `${nomes.slice(0, 3).join(', ')} e mais ${nomes.length - 3}`;
}
