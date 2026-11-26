import { beforeAll, describe, expect, it } from 'vitest';
import catalogJson from './catalog.json';
import { indexCatalog } from './catalog';
import { continentCountries, COUNTRIES, describeCountries, searchCountries, toggleContinent, toggleCountry, WORLD } from './countries';
import { DEFAULT_CALENDAR, DEFAULT_RECIPE_OUTPUT } from './recipe';
import { generateScript, loadSeats } from './scriptGenerator';
import { loadTerritoryModel, type TerritoryModel } from './territorySelection';
import type { CollectionRecipe, VariableCatalog } from './types';

const index = indexCatalog(catalogJson as unknown as VariableCatalog);
let model: TerritoryModel;
let seats: Record<string, [number, number]>;
beforeAll(async () => { [model, seats] = await Promise.all([loadTerritoryModel(), loadSeats()]); });

describe('países e mundo', () => {
  it('busca por nome em português, em inglês e por ISO', () => {
    expect(searchCountries('argentina')[0]?.iso3).toBe('ARG');
    expect(searchCountries('Germany')[0]?.iso3).toBe('DEU');
    expect(searchCountries('chl')[0]?.iso3).toBe('CHL');
    expect(searchCountries('a')).toEqual([]);
  });

  it('liga e desliga continentes e países, e descreve a escolha', () => {
    const sul = continentCountries('South America');
    expect(sul).toEqual(expect.arrayContaining(['BRA', 'ARG', 'CHL']));
    const comSul = toggleContinent([WORLD], 'South America');
    expect(comSul[0]).toBe(WORLD);
    expect(comSul).toHaveLength(1 + sul.length);
    expect(toggleContinent(comSul, 'South America')).toEqual([WORLD]);
    expect(toggleCountry(['ARG'], 'ARG')).toEqual([]);
    expect(describeCountries([])).toBe('Todos os países');
    expect(describeCountries([WORLD, 'ARG'])).toBe('Mundo (total mundial), Argentina');
    expect(COUNTRIES.some((c) => c.iso3 === WORLD)).toBe(false);
  });

  it('no script: vazio = todos os países (sem agregados regionais); escolha explícita vai como está', () => {
    const base: CollectionRecipe = {
      versao_receita: 1, catalogo_versao: index.catalog.versao, criada_em: '2026-11-24T12:00:00.000Z', variaveis: ['who_gho_tabagismo_padronizado'],
      territorio: { selecoes: [], municipios: [], referencia: 'residencia', ufs_busca: [], busca_completa: false },
      periodo: { inicio: '2015-01', fim: '2020-12', granularidade: 'ano', base_sih: 'competencia', margem_competencias: 0 },
      saida: { ...DEFAULT_RECIPE_OUTPUT }, calendario: DEFAULT_CALENDAR,
    };
    const todos = generateScript({ recipe: base, index, model, seats }).config as { paises: string[] };
    expect(todos.paises).toHaveLength(COUNTRIES.length);
    expect(todos.paises).not.toContain(WORLD);
    const escolhidos = generateScript({ recipe: { ...base, paises: [WORLD, 'ARG'] }, index, model, seats }).config as { paises: string[] };
    expect(escolhidos.paises).toEqual([WORLD, 'ARG']);
  });
});
