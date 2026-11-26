import { describe, expect, it } from 'vitest';
import rawCatalog from './catalog.json';
import { indexCatalog } from './catalog';
import { validateCatalog } from './catalogValidator';
import { buildInternationalGroups, buildTerritoryTree, shortTerritoryLabel } from './territoryVariables';
import type { VariableCatalog } from './types';

const index = indexCatalog(rawCatalog as unknown as VariableCatalog);

describe('variáveis de violência e nomes das causas da OMS', () => {
  it('nomeia as causas da OMS pela doença, sem código no lugar do nome', () => {
    expect(validateCatalog(index.catalog)).toEqual([]);
    expect(index.byId.get('who_obitos_c33_c34')?.rotulo_pt).toBe('Óbitos por câncer de traqueia, brônquios e pulmão (OMS)');
    expect(index.byId.get('who_obitos_c45')?.rotulo_pt).toBe('Óbitos por mesotelioma (OMS)');
    for (const variable of index.catalog.variaveis.filter(({ fonte }) => fonte === 'internacional')) {
      expect(variable.rotulo_pt).not.toMatch(/\bpor [A-Z]\d{2}/);
    }
    const pulmao = index.whoMortality.find(({ code }) => code === 'C33, C34');
    expect(pulmao?.label).toMatch(/^\p{L}+ de traqueia, brônquios e pulmão$/u);
  });

  it('as variáveis internacionais do passo 2 são o contexto do país; desfechos de doença ficam no passo 1', () => {
    const grupos = buildInternationalGroups(index);
    const ids = grupos.flatMap(({ variables }) => variables.map(({ id }) => id));
    for (const doenca of ['who_obitos_c33_c34', 'who_obitos_c45', 'who_taxa_padronizada_c33_c34', 'who_tb_incidencia_100k', 'who_tb_mortalidade_100k']) expect(ids).not.toContain(doenca);
    expect(grupos.map(({ id }) => id)).toEqual(['populacao', 'desenvolvimento', 'tabagismo', 'violencia', 'amianto']);
    expect(ids).toEqual(expect.arrayContaining(['who_populacao', 'undp_idh', 'wb_gasto_saude_pc_usd', 'who_gho_tabagismo_padronizado', 'ibas_banimento_amianto']));
    const violencia = buildInternationalGroups(index).find(({ id }) => id === 'violencia');
    expect(violencia?.variables.map(({ id }) => id)).toEqual(['wb_homicidios_unodc_100k', 'who_gho_homicidios_100k', 'who_gho_suicidio_padronizado', 'who_gho_transito_100k']);
  });

  it('organiza a violência local (SIM, critério do Atlas da Violência) nas variáveis do território', () => {
    const tema = buildTerritoryTree(index).find(({ id }) => id === 'violencia');
    expect(tema?.groups.map(({ id }) => id)).toEqual(['homicidios', 'indeterminadas', 'outras_externas']);
    const homicidios = index.byId.get('sim_homicidios_atlas_cb')!;
    expect(homicidios.coleta).toMatchObject({ conector: 'sim', tipo: 'recorte', causa: ['X85-Y09', 'Y35-Y36'], mencao: 'basica' });
    expect(shortTerritoryLabel(homicidios)).toBe('Homicídios, critério do Atlas da Violência (X85–Y09, Y35–Y36)');
    expect(index.byId.get('sim_mvci_cb')?.coleta.causa).toEqual(['Y10-Y34']);
    // Os mesmos recortes ganham o equivalente mundial no seletor da OMS.
    expect(index.whoMortality.some(({ code, chapter }) => chapter === 'Recortes do DATASUS' && code === 'X85–Y09, Y35–Y36')).toBe(true);
  });
});
