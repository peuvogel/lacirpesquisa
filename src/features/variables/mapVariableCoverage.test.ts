import { describe, expect, it } from 'vitest';
import { indexCatalog, loadVariableCatalog } from './catalog';
import { mapVariableCoverage } from './mapVariableCoverage';

describe('abrangência das variáveis no globo', () => {
  it('conta variáveis municipais, estaduais e de capitais segundo o catálogo', async () => {
    const index = indexCatalog(await loadVariableCatalog());
    const selected = ['sih_codmun6_res', 'ibge_populacao', 'ibge_gini_uf_2022', 'vigitel_entrevistas'];
    const variables = selected.map((id) => index.byId.get(id)!);

    expect(mapVariableCoverage(variables, [])).toMatchObject({ total: 4, ufs: 3, municipios: 2, capitais: 1, brasil: 0, paises: 0, mundo: 0 });
    expect(mapVariableCoverage(variables.slice(0, 2), [])).toMatchObject({ total: 2, ufs: 2, municipios: 2, capitais: 0 });
  });

  it('mantém separados o recorte por país e o total mundial publicável', async () => {
    const index = indexCatalog(await loadVariableCatalog());
    const variables = ['who_obitos_c45', 'wb_gasto_saude_pc_usd'].map((id) => index.byId.get(id)!);

    expect(mapVariableCoverage(variables, [])).toMatchObject({ total: 2, paises: 2, mundo: 0, ufs: 0 });
    expect(mapVariableCoverage(variables, ['BRA', 'WLD'])).toMatchObject({ paises: 2, mundo: 1 });
    expect(mapVariableCoverage(variables, ['WLD'])).toMatchObject({ paises: 0, mundo: 1 });
    expect(mapVariableCoverage(variables.slice(0, 1), ['WLD'])).toMatchObject({ total: 1, paises: 0, mundo: 0 });
  });
});
