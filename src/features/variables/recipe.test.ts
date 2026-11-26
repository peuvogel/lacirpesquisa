import { describe, expect, it } from 'vitest';
import catalogJson from './catalog.json';
import { indexCatalog } from './catalog';
import { DEFAULT_CALENDAR, DEFAULT_RECIPE_OUTPUT, estimateCollection, monthsInPeriod, recipeAlerts } from './recipe';
import type { CollectionRecipe, VariableCatalog } from './types';

const index = indexCatalog(catalogJson as unknown as VariableCatalog);

function recipe(partial: Partial<CollectionRecipe> & { variaveis: string[] }): CollectionRecipe {
  return {
    versao_receita: 1, catalogo_versao: index.catalog.versao, criada_em: '2026-11-24T12:00:00Z',
    territorio: { selecoes: [{ tipo: 'uf', codigo: 'SE', rotulo: 'Sergipe' }], municipios: ['280030', '280010'], referencia: 'residencia', ufs_busca: ['AL', 'SE', 'BA'], busca_completa: false },
    periodo: { inicio: '2024-01', fim: '2024-03', granularidade: 'mes', base_sih: 'competencia', margem_competencias: 6 },
    saida: { ...DEFAULT_RECIPE_OUTPUT }, calendario: DEFAULT_CALENDAR,
    ...partial,
  };
}

const texts = (r: CollectionRecipe) => recipeAlerts(r, index).map(({ nivel, texto }) => `${nivel}: ${texto}`);

describe('alertas de período e combinação', () => {
  it('SISAB APS antes de 2021 avisa e indica a série AB', () => {
    const alerts = texts(recipe({ variaveis: ['sisab_cobertura_aps_bruta_pct'], periodo: { inicio: '2019-01', fim: '2021-12', granularidade: 'ano', base_sih: 'competencia', margem_competencias: 6 } }));
    expect(alerts.join('\n')).toMatch(/a partir de jan\/2021/);
  });

  it('e-Gestor AB sempre lembra a quebra metodológica e o limite 2008–2020', () => {
    const alerts = texts(recipe({ variaveis: ['sisab_cobertura_ab_pct'], periodo: { inicio: '2018-01', fim: '2022-12', granularidade: 'ano', base_sih: 'competencia', margem_competencias: 6 } }));
    expect(alerts.join('\n')).toMatch(/2008–2020 e tem quebra metodológica/);
  });

  it('VIGITEL avisa sobre 2022, o limite 2006–2024 e as capitais', () => {
    const alerts = texts(recipe({ variaveis: ['vigitel_fumantes_ponderada'], periodo: { inicio: '2020-01', fim: '2025-12', granularidade: 'ano', base_sih: 'competencia', margem_competencias: 6 } }));
    expect(alerts.join('\n')).toMatch(/só existe de 2006 a 2024 e não houve edição em 2022; apenas as 26 capitais/);
  });

  it('PM2,5 e meteorologia fora de 2023–2024 avisam o período validado', () => {
    const alerts = texts(recipe({ variaveis: ['pm25_media_ugm3', 'met_temperatura_media_c'], periodo: { inicio: '2022-01', fim: '2024-12', granularidade: 'dia', base_sih: 'competencia', margem_competencias: 6 } }));
    expect(alerts.filter((a) => /validado pelo LACIR é 2023–2024/.test(a))).toHaveLength(2);
  });

  it('população com lacuna em 2023 avisa que fica vazio', () => {
    const alerts = texts(recipe({ variaveis: ['ibge_populacao'], periodo: { inicio: '2022-01', fim: '2024-12', granularidade: 'ano', base_sih: 'competencia', margem_competencias: 6 } }));
    expect(alerts.join('\n')).toMatch(/sem publicação em 2023/);
  });

  it('microdado com duas fontes de registros é bloqueado', () => {
    const alerts = recipeAlerts(recipe({ variaveis: ['sih_recorte_j86', 'sim_c33_c34_cb'], saida: { ...DEFAULT_RECIPE_OUTPUT, modo: 'microdado', nivel: 'registro' } }), index);
    expect(alerts.some((a) => a.nivel === 'erro' && /única fonte de registros/.test(a.texto))).toBe(true);
  });

  it('internacional com variável municipal: sem erro e sem aviso da aba "mundo" (ela aparece na prévia)', () => {
    const alerts = recipeAlerts(recipe({ variaveis: ['undp_idh', 'ibge_populacao'] }), index);
    expect(alerts.filter((a) => a.nivel === 'erro')).toEqual([]);
    expect(alerts.some((a) => /aba "mundo"/.test(a.texto))).toBe(false);
    // A parte do Brasil continua exigindo território.
    const semTerritorio = recipe({ variaveis: ['undp_idh', 'ibge_populacao'] });
    semTerritorio.territorio = { ...semTerritorio.territorio, municipios: [], selecoes: [] };
    expect(recipeAlerts(semTerritorio, index).some((a) => a.nivel === 'erro' && a.campo === 'territorio')).toBe(true);
    // Só o mundo não pede território.
    const soMundo = recipe({ variaveis: ['undp_idh'] });
    expect(recipeAlerts({ ...soMundo, territorio: { ...soMundo.territorio, municipios: [], selecoes: [] } }, index).filter((a) => a.nivel === 'erro')).toEqual([]);
  });

  it('exige um dia por linha para os novos indicadores binários de calendário agregado', () => {
    const r = recipe({ variaveis: ['cal_fim_de_semana', 'cal_feriado_nacional'] });
    expect(texts(r)).toContain('erro: Para incluir Fim de semana ou Feriado nacional como 0/1, escolha Dia na granularidade de saída ou use Microdado.');
    expect(recipeAlerts({ ...r, periodo: { ...r.periodo, granularidade: 'dia' } }, index).filter((a) => a.nivel === 'erro')).toEqual([]);
    expect(recipeAlerts({ ...r, calendario: { ...r.calendario, indicadores_binarios: undefined } }, index).filter((a) => a.nivel === 'erro')).toEqual([]);
  });

  it('permite indicadores binários no microdado com a data de cada registro', () => {
    const r = recipe({ variaveis: ['sih_recorte_j86', 'cal_fim_de_semana'], saida: { ...DEFAULT_RECIPE_OUTPUT, modo: 'microdado', nivel: 'registro' } });
    expect(recipeAlerts(r, index).filter((a) => a.nivel === 'erro')).toEqual([]);
  });

  it('calendário com variável internacional: calendário na aba dados, mundo na aba "mundo"', () => {
    const alerts = recipeAlerts(recipe({ variaveis: ['undp_idh', 'cal_periodo_covid'] }), index);
    expect(alerts.filter((a) => a.nivel === 'erro')).toEqual([]);
    expect(alerts.some((a) => /aba "mundo"/.test(a.texto))).toBe(false);
  });

  it('SIH por residência avisa as UFs lidas (território + vizinhas)', () => {
    expect(texts(recipe({ variaveis: ['sih_recorte_j86'] })).join('\n')).toMatch(/Serão lidas AL, SE, BA/);
  });

  it('a receita do ponta a ponta (Sergipe, J86, jan–mar/2024) não tem erros', () => {
    const r = recipe({ variaveis: ['sih_recorte_j86', 'ibge_populacao_2022', 'met_temperatura_media_c', 'cal_carnaval'] });
    expect(recipeAlerts(r, index).filter((a) => a.nivel === 'erro')).toEqual([]);
  });
});

describe('estimativa', () => {
  it('conta meses do período', () => {
    expect(monthsInPeriod('2024-01', '2024-03')).toBe(3);
    expect(monthsInPeriod('2023-11', '2024-02')).toBe(4);
  });

  it('estima arquivos do SIH = meses × UFs de busca e uma requisição NASA por município', () => {
    const estimates = estimateCollection(recipe({ variaveis: ['sih_recorte_j86', 'met_temperatura_media_c'] }), index);
    expect(estimates.find((e) => e.fonte === 'sih')?.arquivos).toBe(9);
    expect(estimates.find((e) => e.fonte === 'meteorologia')?.arquivos).toBe(2);
  });
});
