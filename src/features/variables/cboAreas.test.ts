import { beforeAll, describe, expect, it } from 'vitest';
import rawCatalog from './catalog.json';
import { indexCatalog } from './catalog';
import { CBO_AREAS_SAUDE, CBO_GRUPO, CBO_RAIZ_OUTRAS, CBO_RAIZ_SAUDE, cboGroup, cboTree } from './cboAreas';
import { isSyntheticVariable, loadDatasusTables, searchNodes, syntheticVariable, type DatasusTables } from './datasus';
import type { VariableCatalog } from './types';

const index = indexCatalog(rawCatalog as unknown as VariableCatalog);
let t: DatasusTables;
beforeAll(async () => { t = await loadDatasusTables(); });

describe('ocupações da CBO por área', () => {
  it('separa a saúde das outras ocupações e põe cada ocupação em exatamente um ramo', () => {
    const { roots, children, all } = cboTree(t.sigtap.ocupacoes);
    expect(roots.map((r) => r.label)).toEqual(['Saúde', 'Outras ocupações']);
    const folhas: string[] = [];
    const visitar = (code: string) => {
      for (const n of children.get(code) ?? []) {
        if (n.nivel === 'ocupacao') folhas.push(n.code); else visitar(n.code);
      }
    };
    visitar(CBO_RAIZ_SAUDE);
    const saude = folhas.length;
    visitar(CBO_RAIZ_OUTRAS);
    expect(new Set(folhas).size).toBe(folhas.length);
    expect(folhas.length).toBe(t.sigtap.ocupacoes.length);
    expect(saude).toBeGreaterThan(150);
    // Todas as áreas da saúde existem na tabela do SIGTAP.
    expect(children.get(CBO_RAIZ_SAUDE)!.map((n) => n.label)).toEqual(CBO_AREAS_SAUDE.map((a) => a.rotulo));
    const enfermagem = children.get(`${CBO_GRUPO}enfermagem`)!.map((n) => n.label);
    expect(enfermagem).toEqual(expect.arrayContaining(['Enfermeiro', 'Técnico de enfermagem']));
    // Medicina por especialidade, com Cirurgiões; nenhum médico fica solto em "Outras especialidades".
    const medicina = children.get(`${CBO_GRUPO}medicina`)!;
    expect(medicina.map((n) => n.label)).toEqual(['Cirurgiões', 'Clínica geral e saúde da família', 'Especialidades clínicas', 'Oncologia e radioterapia',
      'Saúde da mulher e da criança', 'Terapia intensiva e anestesia', 'Diagnóstico: imagem, laboratório e patologia', 'Saúde pública, trabalho e perícia',
      'Práticas integrativas', 'Residência médica']);
    const cirurgioes = children.get(`${CBO_GRUPO}med_cirurgioes`)!.map((n) => n.label);
    expect(cirurgioes).toEqual(expect.arrayContaining(['Médico cirurgião torácico', 'Médico cirurgião geral', 'Médico neurocirurgião', 'Médico ortopedista e traumatologista']));
    expect(medicina.flatMap((g) => children.get(g.code)!).length).toBe(t.sigtap.ocupacoes.filter(([c]) => /^(2231|2251|2252|2253)/.test(c)).length);
    expect(children.get(`${CBO_GRUPO}med_residencia`)!.map((n) => n.code)).toEqual(['2231F9']);
    // Busca acha ocupações e áreas.
    expect(searchNodes(all, 'enfermeiro do trabalho')[0]?.code).toBe('223530');
    expect(searchNodes(all, 'fonoaudiologia').map((n) => n.code)).toContain(`${CBO_GRUPO}fonoaudiologia`);
  });

  it('cada área ou subgrupo principal vira uma coluna com a soma das ocupações', () => {
    expect(cboGroup(t.sigtap.ocupacoes, 'medicina')?.codigos).toEqual(expect.arrayContaining(['225125', '2231F9']));
    expect(cboGroup(t.sigtap.ocupacoes, 'sp71')?.rotulo).toBe('Trabalhadores da indústria extrativa e da construção civil');
    expect(cboGroup(t.sigtap.ocupacoes, 'sp22')?.codigos.some((c) => c.startsWith('2251'))).toBe(false);
    expect(cboGroup(t.sigtap.ocupacoes, 'xyz')).toBeNull();
    expect(cboGroup(t.sigtap.ocupacoes, 'med_cirurgioes')).toMatchObject({ rotulo: 'Medicina: Cirurgiões', codigos: expect.arrayContaining(['225240', '225225']) });
    expect(syntheticVariable(t, index, 'cnes_pfg_med_cirurgioes')).toMatchObject({ coluna: 'vinculos_cbo_med_cirurgioes', rotulo_pt: expect.stringMatching(/^Medicina: Cirurgiões \(17 ocupações da CBO\)/) });
    const v = syntheticVariable(t, index, 'cnes_pfg_enfermagem')!;
    expect(isSyntheticVariable('cnes_pfg_enfermagem')).toBe(true);
    expect(v).toMatchObject({ id: 'cnes_pfg_enfermagem', coluna: 'vinculos_cbo_enfermagem', coleta: { conector: 'cnes', arquivo: 'PF', medida: 'linhas' } });
    expect((v.coleta.filtro as Record<string, string[]>).CBO).toEqual(expect.arrayContaining(['223505', '322205']));
    expect(v.id).toMatch(/^[a-z0-9_]+$/);
  });

  it('aceita as ocupações do CBO-SUS com letras no código', () => {
    expect(isSyntheticVariable('cnes_pf_2231f9')).toBe(true);
    expect(syntheticVariable(t, index, 'cnes_pf_2231f9')).toMatchObject({ id: 'cnes_pf_2231f9', coluna: 'vinculos_cbo_2231f9', rotulo_pt: 'Médico residente (CBO 2231F9): vínculos', coleta: { filtro: { CBO: ['2231F9'] } } });
  });
});
