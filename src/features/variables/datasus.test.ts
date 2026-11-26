import { beforeAll, describe, expect, it } from 'vitest';
import rawCatalog from './catalog.json';
import { indexCatalog } from './catalog';
import { validateCatalog } from './catalogValidator';
import { cidFromKey, cidIndex, cidKey, cidVariable, isSyntheticVariable, loadDatasusTables, searchNodes, sigtapIndex, sigtapVariable, syntheticVariable, tableItem, withDatasus, type DatasusTables } from './datasus';
import { defaultMeasure, diseaseGroupVariables, diseaseOptions, measureOf } from './diseases';
import type { VariableCatalog } from './types';

const index = indexCatalog(rawCatalog as unknown as VariableCatalog);
let t: DatasusTables;
beforeAll(async () => { t = await loadDatasusTables(); });

describe('CID-10 completa (DATASUS)', () => {
  it('tem a árvore oficial: 22 capítulos, grupos, categorias e subcategorias, com busca por código ou nome', () => {
    const ci = cidIndex(t.cid10);
    expect(ci.chapters).toHaveLength(22);
    expect(ci.byCode.get('J86')?.label).toBe('Piotórax');
    expect(ci.byCode.get('J86.0')?.nivel).toBe('subcategoria');
    expect(ci.children.get('S20-S29')?.map((n) => n.code)).toEqual(['S20', 'S21', 'S22', 'S23', 'S24', 'S25', 'S26', 'S27', 'S28', 'S29']);
    expect(ci.children.get('A00-B99')?.[0]?.code).toBe('A00-A09');
    expect(searchNodes(ci.all, 'j860')[0]?.code).toBe('J86.0');
    expect(searchNodes(ci.all, 'infarto agudo')[0]?.code).toBe('I21');
    expect(t.cid10.fonte.url).toMatch(/^http:\/\/www2\.datasus\.gov\.br\/cid10\//);
  });

  it('gera os desfechos certos para cada código (e só os que existem)', () => {
    const v = (code: string, m: Parameters<typeof cidVariable>[3]) => cidVariable(t, index, code, m);
    expect(v('J86', 'internacoes')).toMatchObject({ id: 'cid_j86_internacoes', coluna: 'aih_cid_j86', fonte: 'sih', recorte: true, coleta: { conector: 'sih', tipo: 'recorte', diag: ['J86'], campos_diag: 'principal' } });
    expect(v('J86', 'obitos_cb')?.coleta).toMatchObject({ conector: 'sim', causa: ['J86'], mencao: 'basica' });
    expect(v('J86', 'obitos_oms')).toMatchObject({ id: 'cid_j86_obitos_oms', fonte: 'internacional', coleta: { conector: 'who_mortality', causa: ['J86'], medida: 'obitos' } });
    // Lesões não são causa básica (a causa básica é a causa externa) e a OMS não as publica.
    expect(v('S20-S29', 'obitos_cb')).toBeNull();
    expect(v('S20-S29', 'obitos_oms')).toBeNull();
    expect(v('S20-S29', 'obitos_qm')?.coleta).toMatchObject({ causa: ['S20-S29'], mencao: 'qualquer' });
    // Categoria de manifestação (asterisco): internações por qualquer diagnóstico, sem causa básica.
    const asterisco = t.cid10.categorias.find(([, , c]) => c === '*')![0];
    expect(v(asterisco, 'internacoes')?.coleta.campos_diag).toBe('qualquer');
    expect(v(asterisco, 'obitos_cb')).toBeNull();
    // Painel só para neoplasia maligna com 3 caracteres; SINASC só para malformações (capítulo Q).
    expect(v('C34', 'painel')?.coleta).toMatchObject({ conector: 'painel', diag: ['C34'] });
    expect(v('C34.1', 'painel')).toBeNull();
    expect(v('D10', 'painel')).toBeNull();
    expect(v('Q33', 'nascidos')?.coleta).toMatchObject({ conector: 'sinasc', anomalia: ['Q33'] });
    expect(v('J86', 'nascidos')).toBeNull();
  });

  it('recria qualquer variável a partir do id (receita reaberta, prévia e script)', () => {
    expect(cidKey('A15-A19')).toBe('a15_a_a19');
    expect(cidFromKey('a15_a_a19')).toBe('A15-A19');
    expect(cidFromKey('j860')).toBe('J86.0');
    for (const id of ['cid_a15_a_a19_internacoes', 'cid_j860_obitos_qm', 'sigtap_0412_internacoes', 'cnes_pf_225240', 'cnes_sr_108', 'cnes_hb_0616']) {
      expect(isSyntheticVariable(id)).toBe(true);
      expect(syntheticVariable(t, index, id)?.id).toBe(id);
    }
    expect(isSyntheticVariable('sih_recorte_j86')).toBe(false);
    expect(syntheticVariable(t, index, 'cid_z99_a_z99_internacoes')).toBeNull();
  });
});

describe('SIGTAP e CNES', () => {
  it('internações por procedimento só com o que pode ser principal da AIH', () => {
    const si = sigtapIndex(t.sigtap);
    expect(si.roots.every((n) => si.aihUnder(n.code).length > 0)).toBe(true);
    const v = sigtapVariable(t, index, '0412')!;
    expect(v).toMatchObject({ id: 'sigtap_0412_internacoes', fonte: 'sih', recorte: true });
    const procs = v.coleta.proc as string[];
    expect(procs.length).toBeGreaterThan(10);
    expect(procs.every((p) => p.startsWith('0412'))).toBe(true);
    expect(measureOf(v)).toBe('procedimentos');
    // Procedimento só ambulatorial (BPA) não vira internação.
    expect(sigtapVariable(t, index, '0101010010')).toBeNull();
  });

  it('profissionais por CBO, serviços (SERV_ESP) e habilitações (SGRUPHAB) com os nomes do SIGTAP', () => {
    expect(syntheticVariable(t, index, 'cnes_pf_225240')).toMatchObject({ rotulo_pt: 'Médico cirurgião torácico (CBO 225240): vínculos', coleta: { conector: 'cnes', arquivo: 'PF', medida: 'linhas', filtro: { CBO: ['225240'] } } });
    expect(syntheticVariable(t, index, 'cnes_sr_108')?.coleta).toMatchObject({ arquivo: 'SR', medida: 'cnes_distintos', filtro: { SERV_ESP: ['108'] } });
    expect(syntheticVariable(t, index, 'cnes_hb_0616')?.coleta).toMatchObject({ arquivo: 'HB', filtro: { SGRUPHAB: ['0616'] } });
    expect(syntheticVariable(t, index, 'cnes_pf_000000')).toBeNull();
  });

  it('leitos por especialidade, equipamentos (um a um ou por tipo) e tipos de estabelecimento com os nomes do TabWin do CNES', () => {
    expect(t.cnes.leitos).toHaveLength(70);
    // UTI adulto tipo II (74) bate com o leito do catálogo curado; o conector compara CODLEITO sem zero à esquerda.
    expect(syntheticVariable(t, index, 'cnes_ltsus_74')?.coleta).toMatchObject({ arquivo: 'LT', medida: 'soma', campo_valor: 'QT_SUS', filtro: { CODLEITO: ['74'] } });
    expect(syntheticVariable(t, index, 'cnes_lt_01')?.coleta).toMatchObject({ campo_valor: 'QT_EXIST', filtro: { CODLEITO: ['1'] } });
    expect(syntheticVariable(t, index, 'cnes_eq_0111')).toMatchObject({ rotulo_pt: 'Equipamentos existentes: Tomografo Computadorizado (0111)', coleta: { arquivo: 'EQ', filtro: { COD_EQUIP_4D: ['0111'] } } });
    const imagem = syntheticVariable(t, index, 'cnes_eqt_01')!;
    expect((imagem.coleta.filtro as { COD_EQUIP_4D: string[] }).COD_EQUIP_4D).toEqual(expect.arrayContaining(['0111', '0126', '0130']));
    expect(syntheticVariable(t, index, 'cnes_st_05')).toMatchObject({ rotulo_pt: 'Estabelecimentos do tipo 05: HOSPITAL GERAL', coleta: { arquivo: 'ST', medida: 'cnes_distintos', filtro: { TP_UNID: ['05'] } } });
    for (const id of ['cnes_lt_74', 'cnes_ltsus_74', 'cnes_eq_0111', 'cnes_eqt_01', 'cnes_st_05']) expect(isSyntheticVariable(id)).toBe(true);
    expect(syntheticVariable(t, index, 'cnes_eqt_99')).toBeNull();
  });
});

describe('índice com as tabelas', () => {
  it('as linhas da CID-10 completa e do SIGTAP viram doenças com desfechos e podem ser somadas', () => {
    const ext = withDatasus(index, t, ['cid:J86', 'cid:J90', 'sigtap:0412', 'cid:S20-S29'], ['cnes_pf_225240', 'cnes_ltsus_74', 'cnes_eqt_01', 'cnes_st_05']);
    const opts = diseaseOptions(ext);
    const j86 = opts.find((d) => d.item.id === 'cid:J86')!;
    expect([...j86.measures.keys()]).toEqual(expect.arrayContaining(['internacoes', 'obitos_cb', 'obitos_qm', 'obitos_oms']));
    expect(defaultMeasure(j86)?.id).toBe('cid_j86_internacoes');
    expect(opts.find((d) => d.item.id === 'cid:S20-S29')?.measures.has('obitos_cb')).toBe(false);
    expect(defaultMeasure(opts.find((d) => d.item.id === 'sigtap:0412')!)?.id).toBe('sigtap_0412_internacoes');
    expect(ext.byId.get('cnes_pf_225240')?.coleta.arquivo).toBe('PF');
    const [grupo] = diseaseGroupVariables([{ id: 'g', nome: 'Pleura', itens: ['cid:J86', 'cid:J90'], medidas: ['internacoes'] }], ext);
    expect(grupo?.coleta).toMatchObject({ conector: 'sih', diag: ['J86', 'J90'] });
    // Todas as variáveis geradas passam no validador do catálogo.
    const problemas = validateCatalog(ext.catalog).filter(({ message }) => message !== 'variável fora de todas as áreas');
    expect(problemas).toEqual([]);
    expect(tableItem(t, index, 'cid:XYZ')).toBeNull();
  });

  it('todos os agravos do SINAN entram como área própria, sem repetir tuberculose e pneumoconioses', () => {
    const area = index.catalog.areas.find((a) => a.id === 'sinan')!;
    expect(area.tipo).toBe('agravos');
    expect(area.itens.length).toBe(53);
    expect(area.itens.some((i) => i.id === 'sinan:TUBE' || i.id === 'sinan:PNEU')).toBe(false);
    const dengue = index.byId.get('sinan_deng_notificacoes')!;
    expect(dengue).toMatchObject({ rotulo_pt: 'Notificações: Dengue', coleta: { conector: 'sinan', agravo: 'DENG', tipo: 'recorte', regra: 'todos' } });
    expect(measureOf(dengue)).toBe('notificacoes');
    expect(validateCatalog(index.catalog)).toEqual([]);
  });
});
