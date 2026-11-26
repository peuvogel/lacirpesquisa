import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { beforeAll, describe, expect, it } from 'vitest';
import catalogJson from './catalog.json';
import { indexCatalog } from './catalog';
import { applyComparisons, newComparison } from './comparisons';
import { buildTablePreview, buildWorkbookPreview } from './preview';
import { withDiseaseGroups } from './diseases';
import { loadDatasusTables, withDatasus, type DatasusTables } from './datasus';
import { DEFAULT_CALENDAR, DEFAULT_RECIPE_OUTPUT } from './recipe';
import { generateScript, loadSeats } from './scriptGenerator';
import { loadTerritoryModel, resolveTerritory, ufsDeBusca, type TerritoryModel } from './territorySelection';
import type { CollectionRecipe, VariableCatalog } from './types';

const index = indexCatalog(catalogJson as unknown as VariableCatalog);
let model: TerritoryModel;
let seats: Record<string, [number, number]>;
let tables: DatasusTables;
beforeAll(async () => { [model, seats, tables] = await Promise.all([loadTerritoryModel(), loadSeats(), loadDatasusTables()]); });

const SE = { tipo: 'uf' as const, codigo: 'SE', rotulo: 'Sergipe' };
function recipe(variaveis: string[], partial: Partial<CollectionRecipe> = {}): CollectionRecipe {
  const resolved = resolveTerritory([SE], model);
  return {
    versao_receita: 1, catalogo_versao: index.catalog.versao, criada_em: '2026-11-24T12:00:00.000Z', variaveis,
    territorio: { selecoes: [SE], municipios: resolved.municipios, referencia: 'residencia', ufs_busca: ufsDeBusca(resolved.ufs, model, false), busca_completa: false },
    periodo: { inicio: '2024-01', fim: '2024-03', granularidade: 'mes', base_sih: 'competencia', margem_competencias: 0 },
    saida: { ...DEFAULT_RECIPE_OUTPUT, lags: [1], media_movel: 3 }, calendario: DEFAULT_CALENDAR, ...partial,
  };
}

const grupoPleural = [{ id: 'g1', nome: 'Infecções pleurais', itens: ['empiema', 'derrame_pleural'], medidas: ['internacoes' as const] }];

const CENARIOS: Array<[string, CollectionRecipe | (() => CollectionRecipe)]> = [
  ['doenças agrupadas numa coluna (passo 1)', () => recipe(['dg_infeccoes_pleurais_internacoes', 'sih_recorte_j93'], { grupos_doencas: grupoPleural })],
  ['taxas de internações, mortalidade e notificações com população vinculada', () => {
    const r = recipe(['sih_recorte_j61', 'sim_c450_cb', 'sim_c450_qm', 'sinan_pneu_asbestose']);
    r.saida.taxas_epidemiologicas = ['internacoes', 'mortalidade', 'notificacoes'];
    return r;
  }],
  ['agregado com taxa, clima, lags, média móvel e calendário de receita anterior', () => recipe(['sih_recorte_j86', 'sih_idade_anos', 'met_temperatura_media_c', 'deriv_taxa', 'deriv_lags', 'deriv_media_movel', 'cal_carnaval', 'cal_fim_de_semana', 'cal_harmonicos', 'cnes_tomografos'], {
    calendario: { ...DEFAULT_CALENDAR, indicadores_binarios: undefined },
  })],
  ['apenas calendário diário, sem território', () => {
    const r = recipe(['cal_fim_de_semana', 'cal_feriado_nacional']);
    r.periodo.granularidade = 'dia';
    r.territorio = { ...r.territorio, selecoes: [], municipios: [] };
    return r;
  }],
  ['agregado com notificações e nascidos vivos em fontes distintas', () => recipe(['sinasc_nascidos_vivos', 'sinan_pneu_asbestose'])],
  ['agregado por Região de Saúde, anual, com estratos e grupos', () => {
    const r = recipe(['sih_recorte_j86', 'sih_recorte_s20_s29', 'ibge_populacao'], { periodo: { inicio: '2020-01', fim: '2023-12', granularidade: 'ano', base_sih: 'competencia', margem_competencias: 0 } });
    r.saida = { ...r.saida, nivel: 'regiao-saude', estratos: ['sexo'] };
    r.comparacoes = [newComparison('doencas', { recortes: ['sih_recorte_j86', 'sih_recorte_s20_s29'], periodo: r.periodo, picks: [] }, model)];
    return applyComparisons(r, model, index);
  }],
  ['violência local pelo critério do Atlas da Violência, por UF, com taxa', () => {
    const r = recipe(['sim_homicidios_atlas_cb', 'sim_mvci_cb', 'sim_causas_externas_cb', 'ibge_populacao', 'deriv_taxa'], { periodo: { inicio: '2020-01', fim: '2023-12', granularidade: 'ano', base_sih: 'competencia', margem_competencias: 0 } });
    r.saida = { ...r.saida, nivel: 'uf' };
    return r;
  }],
  ['violência global por país (OMS e UNODC)', () => {
    const r = recipe(['who_gho_homicidios_100k', 'wb_homicidios_unodc_100k', 'who_gho_suicidio_padronizado', 'who_gho_transito_100k'], { periodo: { inicio: '2015-01', fim: '2021-12', granularidade: 'ano', base_sih: 'competencia', margem_competencias: 0 } });
    r.territorio = { ...r.territorio, selecoes: [], municipios: [] };
    r.paises = ['BRA', 'MEX', 'WLD'];
    return r;
  }],
  ['agregado com colunas tiradas e renomeadas na prévia', () => {
    const r = recipe(['sih_recorte_j86', 'ibge_populacao', 'deriv_taxa']);
    r.saida = { ...r.saida, colunas_excluidas: ['ano', 'mes', 'pessoas_ano', 'codmun6'], colunas_renomeadas: { aih_j86_empiema: 'empiema', taxa_aih_j86_empiema: 'taxa_empiema' } };
    return r;
  }],
  ['Brasil e mundo: óbitos de empiema no SIH e na OMS, com aba mundo', () => {
    const r = recipe(['sih_recorte_j86', 'sim_j86_cb', 'who_obitos_j86', 'who_gho_homicidios_100k'], { periodo: { inicio: '2019-01', fim: '2021-12', granularidade: 'ano', base_sih: 'competencia', margem_competencias: 0 } });
    r.paises = ['BRA', 'ARG'];
    return r;
  }],
  ['microdado do SIH com as colunas da Região de Saúde de cada registro', () => {
    const r = recipe(['sih_recorte_j86', 'sih_idade_anos']);
    r.saida = { ...r.saida, modo: 'microdado', nivel: 'regiao-saude' };
    return r;
  }],
  ['todo o DATASUS: CID-10 completa, SIGTAP, SINAN (dengue) e CNES (CBO, serviço e habilitação)', () => recipe([
    'cid_s20_a_s29_internacoes', 'cid_i21_obitos_cb', 'cid_c34_painel', 'sigtap_0412_internacoes', 'sinan_deng_notificacoes',
    'cnes_pf_225240', 'cnes_sr_108', 'cnes_hb_0616', 'cnes_ltsus_74', 'cnes_eq_0111', 'cnes_eqt_01', 'cnes_st_05',
  ], { periodo: { inicio: '2023-01', fim: '2023-12', granularidade: 'ano', base_sih: 'competencia', margem_competencias: 0 } })],
  ['microdado do SIH com faixa etária e calendário', () => {
    const r = recipe(['sih_recorte_j86', 'sih_idade_anos', 'sih_data_internacao', 'altitude_sede_m', 'cal_fim_de_semana']);
    r.saida = { ...r.saida, modo: 'microdado', nivel: 'registro', estratos: ['faixa_etaria'] };
    return r;
  }],
];

describe('prévia da tabela', () => {
  it('mostra taxas epidemiológicas com as respectivas contagens e a população automática', () => {
    const r = recipe(['sih_recorte_j61', 'sim_c450_cb', 'sim_c450_qm', 'sinan_pneu_asbestose']);
    r.saida.taxas_epidemiologicas = ['internacoes', 'mortalidade', 'notificacoes'];
    const p = buildTablePreview(r, index, model);
    expect(p.headers).toEqual(expect.arrayContaining([
      'populacao', 'pessoas_ano_taxas', 'taxa_aih_j61_asbestose_pessoas_ano', 'taxa_obitos_c450_mesotelioma_pleural_cb_pessoas_ano',
      'taxa_obitos_c450_mesotelioma_pleural_qm_pessoas_ano', 'taxa_asbestose_notificacoes_pessoas_ano',
    ]));
    const colunas = generateScript({ recipe: r, index, model }).config.taxas_epidemiologicas as Array<{ rotulo: string }>;
    expect(colunas.some((c) => c.rotulo.includes('menção'))).toBe(true);
    r.saida.estratos = ['sexo'];
    expect(buildTablePreview(r, index, model).headers).not.toContain('pessoas_ano_taxas');
  });
  it('mostra as chaves reais das linhas e conta as linhas previstas', () => {
    const r = recipe(['sih_recorte_j86', 'deriv_taxa']);
    const p = buildTablePreview(r, index, model);
    expect(p.headers.slice(0, 6)).toEqual(['codmun6', 'municipio', 'uf', 'data_mes', 'ano', 'mes']);
    expect(p.totalRows).toBe(75 * 3);
    expect(p.rows[0]!.slice(0, 6)).toEqual(['280010', 'Amparo do São Francisco', 'SE', '2024-01-01', '2024', '1']);
    expect(p.rows[0]!.at(-1)).toBe('…');
    expect(p.headers).toEqual(expect.arrayContaining(['aih_j86_empiema', 'pessoas_ano', 'taxa_aih_j86_empiema']));
  });

  it('mostra a unidade de medida no cabeçalho, mesmo quando o rótulo já a traz', () => {
    const p = buildTablePreview(recipe(['altitude_sede_m', 'met_temperatura_media_c']), index, model);
    const unidade = (coluna: string) => p.colunas.find((c) => c.original === coluna)?.unidade;
    expect(unidade('altitude_sede_m')).toBe('m');
    expect(unidade('temperatura_media_c')).toBe('°C');
  });

  it('aplica as edições da prévia e protege a chave da linha', () => {
    const r = recipe(['sih_recorte_j86', 'deriv_taxa']);
    r.saida = { ...r.saida, colunas_excluidas: ['codmun6', 'ano', 'mes'], colunas_renomeadas: { aih_j86_empiema: 'empiema' } };
    const p = buildTablePreview(r, index, model);
    expect(p.headers.slice(0, 5)).toEqual(['codmun6', 'municipio', 'uf', 'data_mes', 'empiema']);
    expect(p.removidas.map((c) => c.original)).toEqual(['ano', 'mes']);
    expect(p.colunas.find((c) => c.original === 'codmun6')?.protegida).toBe(true);
    expect(p.rows[0]!.length).toBe(p.headers.length);
  });

  it('Brasil e mundo: a aba dados fica com o Brasil e a aba mundo com país × ano', () => {
    const r = recipe(['sih_recorte_j86', 'who_obitos_j86'], { paises: ['BRA', 'ARG'] });
    const abas = buildWorkbookPreview(r, index, model);
    expect(abas.map((a) => [a.aba, a.csv])).toEqual([['dados', 'dados.csv'], ['mundo', 'mundo.csv']]);
    expect(abas[0]!.preview.headers).toContain('aih_j86_empiema');
    expect(abas[0]!.preview.headers).not.toContain('obitos_oms_j86');
    expect(abas[0]!.preview.nota).toMatch(/aba mundo/);
    expect(abas[1]!.preview.headers).toEqual(['iso3', 'pais', 'ano', 'situacao_oms', 'obitos_oms_j86']);
    expect(abas[1]!.preview.colunas.find((c) => c.original === 'iso3')?.protegida).toBe(true);
    // Só mundo: continua tudo na aba dados.
    expect(buildWorkbookPreview(recipe(['who_obitos_j86'], { paises: ['BRA'] }), index, model).map((a) => a.aba)).toEqual(['dados']);
  });

  it('microdado: de Região de Saúde para cima cada registro ganha as colunas da sua região', () => {
    const r = recipe(['sih_recorte_j86', 'sih_idade_anos']);
    r.saida = { ...r.saida, modo: 'microdado', nivel: 'regiao-saude' };
    expect(buildTablePreview(r, index, model).headers.slice(0, 4)).toEqual(['idade_anos', 'cod_regiao_saude', 'nome_regiao_saude', 'uf']);
    r.saida = { ...r.saida, nivel: 'municipio' };
    expect(buildTablePreview(r, index, model).headers).not.toContain('codmun6');
    r.saida = { ...r.saida, nivel: 'macrorregiao' };
    expect(buildTablePreview(r, index, model).headers.slice(0, 2)).toEqual(['idade_anos', 'macrorregiao']);
  });

  it('prevê datas e indicadores binários sem colunas de território numa coleta só de calendário', () => {
    const r = recipe(['cal_fim_de_semana', 'cal_feriado_nacional']);
    r.periodo.granularidade = 'dia';
    r.territorio = { ...r.territorio, selecoes: [], municipios: [] };
    const p = buildTablePreview(r, index, model);
    expect(p.headers).toEqual(['data', 'ano', 'mes', 'fim_de_semana', 'feriado_nacional']);
    expect(p.rows[0]).toEqual(['2024-01-01', '2024', '1', '…', '…']);
    expect(p.totalRows).toBe(91);
  });

  const temUv = (() => { try { execFileSync('uv', ['--version'], { stdio: 'ignore' }); return true; } catch { return false; } })();
  describe.skipIf(!temUv)('confere com o cabeçalho gravado pelo script Python', () => {
    it.each(CENARIOS)('%s', (_, build) => {
      const r = typeof build === 'function' ? build() : build;
      const idx = withDiseaseGroups(withDatasus(index, tables, [], r.variaveis), r.grupos_doencas);
      const out = generateScript({ recipe: r, index: idx, model, seats, now: new Date('2026-11-24T12:00:00Z') });
      const dir = mkdtempSync(join(tmpdir(), 'lacir-previa-'));
      try {
        const script = join(dir, 'lacir_coleta.py');
        writeFileSync(script, out.script);
        const saida = execFileSync('uv', ['run', '--quiet', '--offline', '--no-project', '--with', 'openpyxl==3.1.5', 'python', join(__dirname, 'collector', 'cabecalho_previsto.py'), script], { encoding: 'utf-8' });
        const [dados, ...abas] = buildWorkbookPreview(r, idx, model);
        expect({ dados: dados!.preview.headers, abas: abas.map((s) => [s.aba, s.preview.headers]) }).toEqual(JSON.parse(saida));
      } finally { rmSync(dir, { recursive: true, force: true }); }
    }, 60_000);
  });
});
