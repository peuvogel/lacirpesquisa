/**
 * Campos dos registros individuais (SIH, SIM, Painel Oncologia, SINAN, SINASC) no "Formato da saída" do passo 1, e os
 * campos-chave que já vêm marcados na primeira vez que o formato é aberto: no microdado, as colunas que quase todo
 * estudo usa; no agregado, as médias e somas por linha mais comuns.
 */

/** Fontes de registros individuais e o item do catálogo com os campos de cada uma. */
export const RECORD_FIELDS: ReadonlyArray<{ fonte: string; item: string; label: string }> = [
  { fonte: 'sih', item: 'registro_sih', label: 'Internação (SIH)' },
  { fonte: 'sim', item: 'registro_sim', label: 'Óbito (SIM)' },
  { fonte: 'painel-oncologia', item: 'registro_painel', label: 'Caso oncológico (Painel)' },
  { fonte: 'sinan', item: 'registro_sinan', label: 'Notificação (SINAN)' },
  { fonte: 'sinasc', item: 'registro_sinasc', label: 'Nascimento (SINASC)' },
];

export type OutputMode = 'agregado' | 'microdado';

/** Campos-chave por formato e fonte (ids do catálogo). */
export const KEY_FIELDS: Readonly<Record<OutputMode, Readonly<Record<string, readonly string[]>>>> = {
  microdado: {
    sih: ['sih_data_internacao', 'sih_idade_anos', 'sih_sexo', 'sih_raca_cor', 'sih_codmun6_res', 'sih_cid10_principal', 'sih_procedimento_sigtap', 'sih_dias_permanencia', 'sih_obito_hospitalar', 'sih_uso_uti'],
    sim: ['sim_data_obito', 'sim_idade_anos', 'sim_sexo', 'sim_raca_cor', 'sim_causa_basica', 'sim_codmun6_res'],
    'painel-oncologia': ['po_data_diagnostico', 'po_idade_anos', 'po_sexo_masculino', 'po_estadiamento', 'po_tratamento', 'po_tempo_ate_tratamento_dias', 'po_codmun6_res'],
    sinasc: ['sinasc_data_nascimento', 'sinasc_sexo', 'sinasc_peso_gramas', 'sinasc_gestacao', 'sinasc_codmun6_res'],
  },
  agregado: {
    sih: ['sih_idade_anos', 'sih_dias_permanencia', 'sih_obito_hospitalar', 'sih_uso_uti'],
    sim: ['sim_idade_anos'],
    'painel-oncologia': ['po_idade_anos', 'po_tempo_ate_tratamento_dias', 'po_estadio_avancado'],
    sinasc: ['sinasc_peso_gramas'],
  },
};
