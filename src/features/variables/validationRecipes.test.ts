/**
 * Gera os scripts usados na validação dos pacotes contra os dados.xlsx dos estudos (amostra pequena: Sergipe).
 * Só roda com LACIR_VALIDACAO_OUT=<pasta>; no uso normal fica pulado.
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import catalogJson from './catalog.json';
import { indexCatalog } from './catalog';
import { DEFAULT_CALENDAR, DEFAULT_RECIPE_OUTPUT } from './recipe';
import { applyComparisons } from './comparisons';
import { withDiseaseGroups } from './diseases';
import { generateScript, loadSeats } from './scriptGenerator';
import { loadTerritoryModel, resolveTerritory, ufsDeBusca } from './territorySelection';
import type { CollectionRecipe, TerritoryPick, VariableCatalog } from './types';

const out = process.env.LACIR_VALIDACAO_OUT;

describe.skipIf(!out)('scripts de validação dos pacotes (Sergipe)', () => {
  it('gera A (SIH microdado), B (área municipal) e C (internacional)', async () => {
    const index = indexCatalog(catalogJson as unknown as VariableCatalog);
    const [model, seats] = await Promise.all([loadTerritoryModel(), loadSeats()]);
    const se: TerritoryPick[] = [{ tipo: 'uf', codigo: 'SE', rotulo: 'Sergipe' }];
    const resolved = resolveTerritory(se, model);
    const base = (variaveis: string[], periodo: CollectionRecipe['periodo'], saida: Partial<CollectionRecipe['saida']>, picks = se): CollectionRecipe => ({
      versao_receita: 1, catalogo_versao: index.catalog.versao, criada_em: '2026-11-24T13:00:00.000Z', variaveis,
      territorio: { selecoes: picks, municipios: picks.length ? resolved.municipios : [], referencia: 'residencia', ufs_busca: picks.length ? ufsDeBusca(resolved.ufs, model, false) : [], busca_completa: false },
      periodo, saida: { ...DEFAULT_RECIPE_OUTPUT, ...saida }, calendario: DEFAULT_CALENDAR,
    });
    const recipes: Record<string, CollectionRecipe> = {
      A: base(['sih_proc_resseccao_pulmonar', 'sih_proc_parede_toracica', 'sih_proc_toracicos_maiores', 'sih_recorte_s223_s225', 'sih_recorte_j86', 'sih_recorte_s271', 'sih_recorte_s272',
        'sih_recorte_j942', 'sih_recorte_s20_s29', 'sih_proc_timectomia', 'sih_ano_competencia', 'sih_mes_competencia', 'sih_codmun6_res', 'sih_uf_internacao', 'sih_obito_hospitalar',
        'sih_idade_anos', 'sih_dias_permanencia', 'sih_procedimento_sigtap', 'sih_cid10_principal', 'cnes_hospital_universitario_federal'],
        { inicio: '2024-01', fim: '2024-03', granularidade: 'mes', base_sih: 'competencia', margem_competencias: 0 }, { modo: 'microdado', nivel: 'registro' }),
      B: base(['ibge_populacao', 'ibge_populacao_2022', 'censo2022_renda_pc_media_2022', 'censo2022_renda_pc_mediana_2022', 'censo2022_saneamento_rede_pct', 'censo2022_media_moradores',
        'censo2022_dom_mais2_mor_dorm_pct', 'cempre_unidades_locais_b', 'cempre_pessoal_ocupado_b', 'cempre_unidades_locais_total', 'cempre_unidades_locais_0810', 'cempre_unidades_locais_0899',
        'altitude_sede_m', 'sisab_cobertura_aps_bruta_pct', 'sisab_cobertura_aps_truncada_pct', 'sim_x85_y09_cb', 'sim_x93_x95_cb', 'sim_c45_cb', 'sim_c33_c34_cb', 'cnes_cbo225240_vinculos'],
        { inicio: '2022-01', fim: '2024-12', granularidade: 'ano', base_sih: 'competencia', margem_competencias: 0 }, { modo: 'agregado', nivel: 'municipio', cnes_mes: 6 }),
      C: base(['who_gho_tabagismo_padronizado', 'wb_gasto_saude_pc_usd', 'undp_idh', 'who_tb_incidencia_100k', 'who_tb_mortalidade_100k'],
        { inicio: '2015-01', fim: '2020-12', granularidade: 'ano', base_sih: 'competencia', margem_competencias: 0 }, { modo: 'agregado', nivel: 'brasil' }, []),
      // Violência local pelo critério do Atlas da Violência (SIM) e violência global (OMS e UNODC).
      D: base(['sim_homicidios_atlas_cb', 'sim_x85_y09_cb', 'sim_x93_x95_cb', 'sim_mvci_cb', 'sim_suicidios_cb', 'sim_transporte_terrestre_cb', 'sim_causas_externas_cb'],
        { inicio: '2023-01', fim: '2023-12', granularidade: 'ano', base_sih: 'competencia', margem_competencias: 0 }, { modo: 'agregado', nivel: 'uf' }),
      E: { ...base(['who_gho_homicidios_100k', 'wb_homicidios_unodc_100k', 'who_gho_suicidio_padronizado', 'who_gho_transito_100k'],
        { inicio: '2018-01', fim: '2021-12', granularidade: 'ano', base_sih: 'competencia', margem_competencias: 0 }, { modo: 'agregado', nivel: 'brasil' }, []), paises: ['BRA', 'MEX', 'WLD'] },
    };
    // F: a mesma violência local com duas comparações (cada uma vira uma aba da planilha).
    const aracaju = { tipo: 'municipio' as const, codigo: '280030', rotulo: 'Aracaju (SE)' };
    const interior = { tipo: 'municipio' as const, codigo: '280030', rotulo: 'Aracaju (SE)', excluir: true };
    const f = base(['sim_homicidios_atlas_cb', 'sim_suicidios_cb'], { inicio: '2023-01', fim: '2023-12', granularidade: 'ano', base_sih: 'competencia', margem_competencias: 0 }, { modo: 'agregado', nivel: 'uf' });
    recipes.F = applyComparisons({ ...f, comparacoes: [
      { id: 'c1', nome: 'Homicídio vs suicídio', tipo: 'doencas', coluna: 'grupo_homicidio_vs_suicidio', grupos: [
        { id: 'a', nome: 'Homicídio', recortes: ['sim_homicidios_atlas_cb'] }, { id: 'b', nome: 'Suicídio', recortes: ['sim_suicidios_cb'] }] },
      { id: 'c2', nome: 'Capital vs interior', tipo: 'territorio', coluna: 'grupo_capital_vs_interior', grupos: [
        { id: 'c', nome: 'Aracaju', selecoes: [aracaju] }, { id: 'd', nome: 'Interior', selecoes: [...se, interior] }] },
    ] }, model, index);
    // G: doenças agrupadas numa coluna (passo 1): câncer de pulmão + mesotelioma, óbitos por causa básica.
    const grupos = [{ id: 'g', nome: 'Pulmão e pleura', itens: ['cancer_pulmao', 'mesotelioma'], medidas: ['obitos_cb' as const] }];
    recipes.G = { ...base(['sim_c33_c34_cb', 'sim_c45_cb', 'dg_pulmao_e_pleura_obitos_cb'], { inicio: '2023-01', fim: '2023-12', granularidade: 'ano', base_sih: 'competencia', margem_competencias: 0 }, { modo: 'agregado', nivel: 'uf' }), grupos_doencas: grupos };
    mkdirSync(out!, { recursive: true });
    for (const [name, recipe] of Object.entries(recipes)) {
      const script = generateScript({ recipe, index: withDiseaseGroups(index, recipe.grupos_doencas), model, seats }).script;
      writeFileSync(join(out!, `validacao_${name}.py`), script);
      expect(script.length).toBeGreaterThan(1000);
    }
  });
});
