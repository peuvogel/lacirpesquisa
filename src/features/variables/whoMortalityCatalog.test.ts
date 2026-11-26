import { describe, expect, it } from 'vitest';
import rawCatalog from './catalog.json';
import { indexCatalog, searchVariables } from './catalog';
import { buildTablePreview } from './preview';
import { DEFAULT_CALENDAR, DEFAULT_RECIPE_OUTPUT, estimateCollection, recipeAlerts } from './recipe';
import { generateScript } from './scriptGenerator';
import { loadTerritoryModel } from './territorySelection';
import type { CollectionRecipe, VariableCatalog } from './types';
import { WHO_MORTALITY_FIRST_YEAR, matchesWhoCauseCode } from './whoMortalityCatalog';

const index = indexCatalog(rawCatalog as unknown as VariableCatalog);
const byCode = new Map(index.whoMortality.map((entry) => [entry.code, entry]));

describe('causas de óbito publicadas pela OMS', () => {
  it('indexa capítulos e subcategorias publicadas, sem duplicar identificadores', () => {
    const entries = index.whoMortality;
    expect(entries.length).toBeGreaterThan(11_000);
    expect(new Set(entries.map(({ variable }) => variable.id)).size).toBe(entries.length);
    expect(new Set(entries.map(({ variable }) => variable.coluna)).size).toBe(entries.length);
    expect(WHO_MORTALITY_FIRST_YEAR).toBe(1988);
    expect(byCode.get('I21')).toMatchObject({ label: 'Infarto agudo do miocárdio', chapter: 'Doenças do aparelho circulatório' });
    expect(byCode.get('U07.1')?.variable.coleta).toMatchObject({ causa: ['U07.1'] });
    expect(byCode.get('AAA')?.label).toBe('todas as causas');
  });

  it('sincroniza CIDs do SIM com a OMS sem misturar categorias e subcategorias', () => {
    expect(matchesWhoCauseCode('C45.0', 'C45')).toBe(true);
    expect(matchesWhoCauseCode('C45.1', 'C45.0')).toBe(false);
    expect(matchesWhoCauseCode('Y08.9', 'X85–Y09')).toBe(true);
    const results = searchVariables(index, 'C45.0').map(({ id }) => id);
    expect(results).toEqual(expect.arrayContaining(['sim_c450_cb', 'who_obitos_c450']));
    expect(byCode.get('C45')?.variable.id).toBe('who_obitos_c45');
    expect(byCode.get('C33, C34')?.variable.id).toBe('who_obitos_c33_c34');
    expect(index.whoMortality.some(({ chapter, code }) => chapter === 'Recortes do DATASUS' && code === 'X85–Y09')).toBe(true);
  });

  it('mantém as colunas da OMS na prévia e estima o ZIP uma vez por período', async () => {
    const model = await loadTerritoryModel();
    const variaveis = ['who_obitos_i21', 'who_obitos_c450', 'who_obitos_u071'];
    const recipe: CollectionRecipe = {
      versao_receita: 1, catalogo_versao: index.catalog.versao, criada_em: '2026-11-25T12:00:00Z', variaveis,
      territorio: { selecoes: [], municipios: [], referencia: 'residencia', ufs_busca: [], busca_completa: true },
      periodo: { inicio: '2021-01', fim: '2024-12', granularidade: 'ano', base_sih: 'competencia', margem_competencias: 0 },
      calendario: DEFAULT_CALENDAR, saida: DEFAULT_RECIPE_OUTPUT, paises: ['BRA', 'PRT'],
    };
    expect(recipeAlerts(recipe, index).filter(({ nivel }) => nivel === 'erro')).toEqual([]);
    expect(recipeAlerts({ ...recipe, paises: ['WLD'] }, index).some(({ nivel }) => nivel === 'erro')).toBe(true);
    expect(estimateCollection(recipe, index)).toMatchObject([{ arquivos: 2, mb: 6.8 }]);
    const result = generateScript({ recipe, index, model });
    expect(result.blocks).toContain('conector:internacional');
    expect(result.config.paises).toEqual(['BRA', 'PRT']);
    expect(buildTablePreview(recipe, index, model).headers).toEqual(['iso3', 'pais', 'ano', 'situacao_oms', 'obitos_oms_i21', 'obitos_oms_c450', 'obitos_oms_u071']);
  });
});
