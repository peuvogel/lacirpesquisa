import { describe, expect, it } from 'vitest';
import rawCatalog from './catalog.json';
import { indexCatalog } from './catalog';
import { validateCatalog } from './catalogValidator';
import { blocksFromRecipe, defaultMeasure, diseaseGroupVariables, diseaseOfVariable, diseaseOptions, groupMeasureIssue, groupSlugs, inheritedMeasures, measureOf, withDiseaseGroups } from './diseases';
import type { DiseaseGroup, VariableCatalog } from './types';

const index = indexCatalog(rawCatalog as unknown as VariableCatalog);
const options = diseaseOptions(index);
const byItem = new Map(options.map((d) => [d.item.id, d]));

describe('doenças e desfechos do passo 1', () => {
  it('lista os desfechos de cada doença com a variável principal primeiro', () => {
    const empiema = byItem.get('empiema')!;
    expect(empiema.measures.get('internacoes')?.[0]?.id).toBe('sih_recorte_j86');
    expect(empiema.measures.get('obitos_cb')?.[0]?.id).toBe('sim_j86_cb');
    expect(empiema.measures.get('obitos_qm')?.[0]?.id).toBe('sim_j86_qm');
    expect(byItem.get('cancer_pulmao')?.measures.has('painel')).toBe(true);
    expect(byItem.get('proc_resseccao')?.measures.has('procedimentos')).toBe(true);
    expect(options.some((d) => d.area.tipo === 'contexto')).toBe(false);
    expect(defaultMeasure(byItem.get('mf_pulmao')!)?.fonte).toBe('sinasc');
    expect(diseaseOfVariable(options, 'sih_recorte_j86')?.item.id).toBe('empiema');
  });

  it('acrescenta óbitos no mundo (OMS) com os mesmos CIDs da doença, desmarcado por padrão', () => {
    const empiema = byItem.get('empiema')!;
    expect(empiema.measures.get('obitos_oms')?.map((v) => v.id)).toEqual(['who_obitos_j86']);
    expect(measureOf(index.byId.get('who_obitos_j86')!)).toBe('obitos_oms');
    expect(defaultMeasure(empiema)?.id).toBe('sih_recorte_j86');
    expect(byItem.get('cancer_pulmao')?.measures.get('obitos_oms')?.[0]?.codigos?.cid).toEqual(['C33', 'C34']);
    // Doenças sem causa da OMS com os mesmos códigos ganham uma (CIDs do catálogo); trauma (CIDs S) não tem.
    expect(byItem.get('pectus')?.measures.get('obitos_oms')?.[0]?.codigos?.cid).toEqual(['Q67.6', 'Q67.7']);
    expect(byItem.get('trauma_torax')?.measures.has('obitos_oms')).toBe(false);
    // Um grupo novo nunca herda o desfecho do mundo como padrão.
    expect(inheritedMeasures(['empiema', 'derrame_pleural'], [], options)).toEqual(['internacoes']);
  });

  it('soma os óbitos do mundo de um grupo numa coluna país × ano, sem virar recorte de registros', () => {
    const grupo: DiseaseGroup = { id: 'g1', nome: 'Infecções pleurais', itens: ['empiema', 'derrame_pleural'], medidas: ['obitos_oms'] };
    expect(groupMeasureIssue(grupo, 'obitos_oms', options)).toBe('');
    const [mundo, ...resto] = diseaseGroupVariables([grupo], index);
    expect(resto).toEqual([]);
    expect(mundo).toMatchObject({
      id: 'dg_infeccoes_pleurais_obitos_oms', coluna: 'obitos_oms_infeccoes_pleurais', fonte: 'internacional',
      rotulo_pt: 'Óbitos no mundo: Infecções pleurais (J86, J90), causa básica', coleta: { conector: 'who_mortality', medida: 'obitos', causa: ['J86', 'J90'] },
    });
    expect(mundo!.recorte).toBeUndefined();
  });

  it('agrupa doenças numa coluna por desfecho, com a união dos códigos', () => {
    const grupo: DiseaseGroup = { id: 'g1', nome: 'Infecções pleurais', itens: ['empiema', 'derrame_pleural'], medidas: ['internacoes', 'obitos_cb'] };
    expect(groupMeasureIssue(grupo, 'obitos_cb', options)).toMatch(/Derrame pleural/);
    const [aih, ...resto] = diseaseGroupVariables([grupo], index);
    expect(resto).toEqual([]);
    expect(aih).toMatchObject({
      id: 'dg_infeccoes_pleurais_internacoes', coluna: 'aih_infeccoes_pleurais', fonte: 'sih', recorte: true,
      rotulo_pt: 'Internações: Infecções pleurais (J86, J90)', coleta: { conector: 'sih', tipo: 'recorte', diag: ['J86', 'J90'] },
    });
    const ext = withDiseaseGroups(index, [grupo]);
    expect(ext.byId.get(aih!.id)).toEqual(aih);
    // As colunas de grupo vêm da receita, não de uma área do catálogo; as demais regras valem.
    expect(validateCatalog(ext.catalog).filter(({ message }) => message !== 'variável fora de todas as áreas')).toEqual([]);
  });

  it('soma procedimentos SIGTAP e não mistura fichas diferentes do SINAN', () => {
    const procs: DiseaseGroup = { id: 'g2', nome: 'Cirurgias', itens: ['proc_resseccao', 'proc_traqueal'], medidas: ['procedimentos'] };
    const [v] = diseaseGroupVariables([procs], index);
    expect((v!.coleta.proc as string[]).length).toBeGreaterThan(10);
    expect(v!.codigos?.sigtap?.length).toBe((v!.coleta.proc as string[]).length);
    const sinan: DiseaseGroup = { id: 'g3', nome: 'TB e asbestose', itens: ['tuberculose', 'asbestose'], medidas: ['notificacoes'] };
    expect(groupMeasureIssue(sinan, 'notificacoes', options)).toMatch(/fichas diferentes/);
    expect(diseaseGroupVariables([sinan], index)).toEqual([]);
  });

  it('não repete colunas entre grupos de mesmo nome e converte receitas antigas em linhas', () => {
    const a: DiseaseGroup = { id: 'a', nome: 'Pleura', itens: ['empiema', 'derrame_pleural'], medidas: ['internacoes'] };
    const b: DiseaseGroup = { ...a, id: 'b' };
    expect([...groupSlugs([a, b]).values()]).toEqual(['pleura', 'pleura_2']);
    expect(diseaseGroupVariables([a, b], index).map((v) => v.coluna)).toEqual(['aih_pleura', 'aih_pleura_2']);
    let n = 0;
    const { blocos, outras } = blocksFromRecipe({ variaveis: ['sih_recorte_j86', 'sim_j86_cb', 'altitude_sede_m', 'dg_pleura_internacoes'], grupos_doencas: [a] }, index, () => `x${n += 1}`);
    expect(blocos).toEqual([{ tipo: 'grupo', ...a }, { tipo: 'doenca', id: 'x1', item: 'empiema', variaveis: ['sih_recorte_j86', 'sim_j86_cb'] }]);
    expect(outras).toEqual(['altitude_sede_m']);
  });
});
