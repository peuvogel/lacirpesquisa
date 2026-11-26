/**
 * Aba do mundo (país × ano): colunas e linhas que dependem das opções de "Óbitos no mundo" (passo 1). Os mesmos nomes
 * saem do script Python (montar_internacional), então a prévia do site e a planilha batem.
 *
 * - Linhas: cada país (os do passo 2; quem não reportou à OMS entra com a OMS vazia e "sem dado"), a soma por continente
 *   e a soma mundial (só dos países que reportaram no ano, com quantos reportaram e quantos ficaram sem dado).
 * - Colunas: ao lado de cada medida da OMS (óbitos, taxa padronizada, população), masculino/feminino e as 18 faixas
 *   etárias da OMS, quando pedidas.
 */
import { CONTINENT_LABEL, COUNTRIES } from './countries';
import type { CollectionRecipe, VariableDefinition, WorldOptions } from './types';

/** Faixas etárias do WHO Mortality Database (as mesmas da população-padrão): 0–4, 5–9 … 80–84, 85+. */
export const WHO_AGE_BANDS: readonly string[] = [...Array.from({ length: 17 }, (_, i) => `${i * 5}a${i * 5 + 4}`), '85mais'];
export const WHO_SEXES: readonly string[] = ['masc', 'fem'];

export const WORLD_STATUS_COLUMN = 'situacao_oms';
export const WORLD_COVERAGE_COLUMNS = ['paises_com_dado_oms', 'paises_sem_dado_oms'] as const;
export const WORLD_LEVEL_COLUMN = 'nivel';

const DEFAULT: WorldOptions = { linhas: ['pais'] };
export const worldOptions = (recipe: Pick<CollectionRecipe, 'mundo'>): WorldOptions => (recipe.mundo?.linhas?.length ? recipe.mundo : DEFAULT);

/** Medida da OMS que ganha colunas por sexo e faixa etária (óbitos, taxa padronizada e população da Mortality Database). */
export const isWhoMortality = (v: VariableDefinition) => v.coleta.conector === 'who_mortality';

/** Colunas de uma variável na aba do mundo: a principal e, para as da OMS, as de sexo e faixa etária pedidas. */
export function worldVariableColumns(v: VariableDefinition, mundo: WorldOptions): string[] {
  if (!isWhoMortality(v)) return [v.coluna];
  return [v.coluna, ...(mundo.sexo ? WHO_SEXES.map((s) => `${v.coluna}_${s}`) : []), ...(mundo.faixa_etaria ? WHO_AGE_BANDS.map((b) => `${v.coluna}_${b}`) : [])];
}

/** Colunas que identificam a linha e a cobertura da OMS (antes das variáveis). */
export function worldKeyColumns(vars: readonly VariableDefinition[], mundo: WorldOptions): string[] {
  const oms = vars.some(isWhoMortality);
  const somas = mundo.linhas.some((l) => l !== 'pais');
  return ['iso3', 'pais', 'ano', ...(somas ? [WORLD_LEVEL_COLUMN] : []), ...(oms ? [WORLD_STATUS_COLUMN] : []), ...(oms && somas ? WORLD_COVERAGE_COLUMNS : [])];
}

/** Continentes do site (rótulo em português) com os ISO3 de cada um: as linhas "por continente". */
export function continentRows(): Array<{ rotulo: string; paises: string[] }> {
  return Object.entries(CONTINENT_LABEL).map(([key, rotulo]) => ({ rotulo, paises: COUNTRIES.filter((c) => c.continente === key).map((c) => c.iso3) }));
}

/** ISO3 → continente (rótulo), enviado ao script para as somas por continente. */
export const continentOfCountry = (): Record<string, string> => Object.fromEntries(COUNTRIES.map((c) => [c.iso3, CONTINENT_LABEL[c.continente]!]));

/** Rótulo da linha da soma mundial. */
export const WORLD_SUM_LABEL = 'Mundo (soma dos países que reportaram à OMS)';
