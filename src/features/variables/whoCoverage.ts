/**
 * Cobertura do WHO Mortality Database: em que anos cada país enviou à OMS óbitos nacionais por causa (CID-10). Serve
 * para dizer, nas opções de "Óbitos no mundo", quantos países ficam sem dado no período; no script, esses países entram
 * na aba mundo como linha marcada "sem dado". Tabela gerada por scripts/catalog/oms_cobertura.py, carregada sob demanda.
 */
import { normalizeSearch } from './catalog';
import { COUNTRIES, WHO_COUNTRY_ALIASES } from './countries';

interface CoverageFile { paises: Array<[string, string, number[]]> }

export interface WhoCoverage {
  /** ISO3 → anos com óbitos nacionais por causa na OMS. */
  anos: ReadonlyMap<string, readonly number[]>;
  /** Nomes da OMS sem país correspondente na lista do site (territórios, unidades extintas). */
  semIso3: readonly string[];
}

const chave = (nome: string) => normalizeSearch(nome).replace(/[^a-z0-9]/g, '');

/** Liga os nomes em inglês da OMS ao ISO3 dos países do site (nome, nomes alternativos e o dicionário da OMS). */
export function coverageFromFile(file: CoverageFile): WhoCoverage {
  const porNome = new Map<string, string>();
  for (const c of COUNTRIES) {
    for (const nome of [c.nome, ...c.aliases, ...(WHO_COUNTRY_ALIASES[c.iso3] ? [WHO_COUNTRY_ALIASES[c.iso3]!] : [])]) {
      if (!porNome.has(chave(nome))) porNome.set(chave(nome), c.iso3);
    }
  }
  const anos = new Map<string, number[]>();
  const semIso3: string[] = [];
  for (const [, nome, lista] of file.paises) {
    const iso3 = porNome.get(chave(nome));
    if (!iso3) { semIso3.push(nome); continue; }
    anos.set(iso3, [...new Set([...(anos.get(iso3) ?? []), ...lista])].sort((a, b) => a - b));
  }
  return { anos, semIso3 };
}

let coveragePromise: Promise<WhoCoverage> | undefined;
export function loadWhoCoverage(): Promise<WhoCoverage> {
  coveragePromise ??= import('./data/whoMortalityCoverage.json')
    .then((m) => coverageFromFile(m.default as unknown as CoverageFile))
    .catch((error) => { coveragePromise = undefined; throw error; });
  return coveragePromise;
}

/** Países (ISO3) com algum ano de dado da OMS entre `inicio` e `fim` (os que o globo acende). */
export function countriesWithData(coverage: WhoCoverage, inicio: number, fim: number): Set<string> {
  const sem = new Set(countriesWithoutData(coverage, [], inicio, fim));
  return new Set(COUNTRIES.map((c) => c.iso3).filter((iso3) => !sem.has(iso3)));
}

/** Países (ISO3) sem nenhum ano com dado da OMS entre `inicio` e `fim`, dentre `paises` (vazio = todos). */
export function countriesWithoutData(coverage: WhoCoverage, paises: readonly string[], inicio: number, fim: number): string[] {
  const alvo = paises.length ? paises : COUNTRIES.map((c) => c.iso3);
  return alvo.filter((iso3) => !(coverage.anos.get(iso3) ?? []).some((ano) => ano >= inicio && ano <= fim));
}
