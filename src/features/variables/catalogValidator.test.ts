import { describe, expect, it } from 'vitest';
import catalogJson from './catalog.json';
import { indexCatalog, matchesQuery, searchableText, searchVariables, withDependencies } from './catalog';
import { validateCatalog } from './catalogValidator';
import type { VariableCatalog } from './types';

const catalog = catalogJson as unknown as VariableCatalog;

describe('catálogo de variáveis', () => {
  it('passa no validador (ids únicos, períodos, dependências e origem completa)', () => {
    expect(validateCatalog(catalog)).toEqual([]);
  });

  it('preenche fonte_primaria e ferramenta_extracao em todas as variáveis', () => {
    for (const variable of catalog.variaveis) {
      expect(variable.fonte_primaria.length, variable.id).toBeGreaterThan(5);
      expect(variable.ferramenta_extracao.length, variable.id).toBeGreaterThan(5);
    }
  });

  it('não cita estudos internos nem títulos de pesquisa no catálogo público', () => {
    const text = JSON.stringify(catalog);
    expect(text).not.toMatch(/"estudos"/);
    expect(text).not.toMatch(/\b0\d{2}-[a-z]+-[a-z-]+/);
  });

  it('mantém o número da AIH reservado à deduplicação sem oferecer uma variável de exportação', () => {
    expect(catalog.variaveis.some((variable) => variable.coluna === 'n_aih' || variable.coleta.campo === 'n_aih')).toBe(false);
  });

  it('cobre as fontes exigidas pela missão', () => {
    const sources = new Set(catalog.variaveis.map(({ fonte }) => fonte));
    for (const id of ['sih', 'sim', 'sinan', 'sinasc', 'cnes', 'painel-oncologia', 'sisab', 'ibge', 'vigitel', 'inpe', 'pm25', 'meteorologia', 'mineracao', 'internacional', 'calendario']) {
      expect(sources.has(id as never), id).toBe(true);
    }
  });

  it('mantém as listas SIGTAP exatas dos conectores', () => {
    const index = indexCatalog(catalog);
    expect(index.byId.get('sih_proc_resseccao_pulmonar')?.codigos?.sigtap).toHaveLength(10);
    expect(index.byId.get('sih_proc_parede_toracica')?.codigos?.sigtap).toHaveLength(16);
    expect(index.byId.get('sih_proc_traqueal')?.codigos?.sigtap).toHaveLength(7);
    expect(index.byId.get('sih_proc_timectomia')?.codigos?.sigtap).toEqual(['0412020068', '0416110088']);
    expect(index.byId.get('sih_proc_toracicos_maiores')?.codigos?.sigtap).toHaveLength(73);
    expect(index.byId.get('sih_proc_toracicos_todos')?.codigos?.sigtap).toHaveLength(81);
    expect(index.byId.get('sih_proc_toracicos_maiores')?.codigos?.sigtap).not.toContain('0412040166');
    expect(index.byId.get('cnes_tomografos')?.codigos?.outros?.COD_EQUIP_4D).toEqual(['0111', '0126', '0127', '0128', '0129', '0130']);
    expect(index.byId.get('cnes_leitos_uti_adulto_sus')?.codigos?.outros?.CODLEITO).toEqual(['61', '74', '75', '76']);
    expect(index.byId.get('cnes_hospital_universitario_federal')?.codigos?.cnes).toHaveLength(54);
  });

  it('registra que renda municipal vem da tabela 10295 e que Gini não é municipal', () => {
    const index = indexCatalog(catalog);
    expect(index.byId.get('censo2022_renda_pc_media_2022')?.coleta).toMatchObject({ tabela: '10295', variavel: '13431' });
    expect(index.byId.get('ibge_gini_uf_2022')?.niveis_geograficos).not.toContain('municipio');
  });

  it('acrescenta dependências declaradas em exige', () => {
    const index = indexCatalog(catalog);
    expect(withDependencies(['deriv_taxa'], index)).toEqual(['deriv_taxa', 'ibge_populacao']);
    expect(withDependencies(['met_temperatura_media_c'], index)).toContain('geo_sede_lat');
  });

  it('busca por rótulo, código CID sem ponto e procedimento', () => {
    const index = indexCatalog(catalog);
    const find = (query: string) => catalog.variaveis.filter((variable) => matchesQuery(searchableText(variable, index.sourceById.get(variable.fonte)), query)).map(({ id }) => id);
    expect(find('empiema')).toContain('sih_recorte_j86');
    expect(find('J860')).toContain('sih_recorte_j860');
    expect(find('0412020068')).toContain('sih_proc_timectomia');
    expect(find('fumantes vigitel')).toContain('vigitel_fumantes_ponderada');
  });

  it('acha sinônimos e erros de digitação e deixa o assunto pedido antes dos relacionados', () => {
    const index = indexCatalog(catalog);
    const ids = (query: string) => searchVariables(index, query).map(({ id }) => id);
    for (const query of ['mezotelioma', 'mesoteliomaa', 'mesothelioma']) {
      const results = ids(query);
      expect(results[0]).toMatch(/c45/);
      expect(results).toContain('sih_recorte_j61');
      expect(results).toContain('sinan_pneu_exposicao_asbesto');
      expect(results).toContain('cfem_amianto_valor');
    }
    expect(ids('avestose')[0]).toMatch(/j61|asbestose/);
    expect(ids('avestose')).toContain('sim_c45_cb');
    expect(ids('amiatno')).toContain('sim_j920_qm');
    expect(ids('crisolita')).toContain('cfem_amianto_quantidade');
    expect(ids('costaela quebrada')).toContain('sih_recorte_s223_s225');
    expect(ids('mesotelioma asbestose')).toEqual(expect.arrayContaining(['sim_c45_cb', 'sih_recorte_j61']));
  });

  it('mantém o filtro por sistema e a precisão dos códigos na busca de doenças relacionadas', () => {
    const index = indexCatalog(catalog);
    const ids = (query: string) => searchVariables(index, query).map(({ id }) => id);
    expect(ids('mesotelioma SINAN')).toContain('sinan_pneu_asbestose');
    expect(ids('mesotelioma SINAN')).not.toContain('sih_recorte_c45');
    expect(ids('C45.0')[0]).toMatch(/c450/);
    expect(ids('J920')).toContain('sih_recorte_j920');
    expect(ids('J920')).not.toContain('sim_j61_cb');
    expect(ids('J921')).toEqual([]);
    expect(ids('xyzinexistente')).toEqual([]);
  });

  it('entende expressões em português e códigos formatados sem duplicar as variáveis', () => {
    const index = indexCatalog(catalog);
    const ids = (query: string) => searchVariables(index, query).map(({ id }) => id);
    const deaths = ids('óbitos por mesotelioma');
    expect(deaths).toEqual(expect.arrayContaining(['sim_c45_cb', 'sim_c450_cb', 'who_obitos_c45']));
    expect(deaths).not.toContain('sih_recorte_c45');
    expect(new Set(deaths).size).toBe(deaths.length);
    expect(ids('empiema sem fístula')).toContain('sih_recorte_j869');
    expect(ids('empiema sem fístula')).not.toContain('sih_recorte_j860');
    expect(ids('CID-10: C45.0')[0]).toMatch(/c450/);
    expect(ids('SIGTAP 04.12.02.006-8')).toContain('sih_proc_timectomia');
  });
});
