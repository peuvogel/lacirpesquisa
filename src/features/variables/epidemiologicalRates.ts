import { withDependencies, type CatalogIndex } from './catalog';
import type { CollectionRecipe, EpidemiologicalRateId, SourceId, VariableDefinition } from './types';

export const PERSON_YEARS_COLUMN = 'pessoas_ano_taxas';

interface RateColumn {
  coluna: string;
  rotulo: string;
  numerador: string;
  denominador: string;
  fator: number;
  unidade: string;
  fonte: SourceId;
  agravo?: string;
}

export interface EpidemiologicalRateOption {
  id: EpidemiologicalRateId;
  label: string;
  description: string;
  columns: RateColumn[];
}

function recordCounts(variables: VariableDefinition[], source: SourceId): VariableDefinition[] {
  return variables.filter((v) => v.fonte === source && v.coleta.tipo === 'recorte');
}

export function availableEpidemiologicalRates(recipe: CollectionRecipe, index: CatalogIndex): EpidemiologicalRateOption[] {
  const { saida, territorio, comparacoes } = recipe;
  const variables = withDependencies(recipe.variaveis, index).map((id) => index.byId.get(id)!);
  if (saida.modo !== 'agregado' || saida.estratos.length || variables.some((v) => v.fonte === 'internacional')) return [];
  if (comparacoes?.some((c) => c.grupos.some((g) => g.recortes?.length || g.inicio || g.fim))) return [];

  const hospital = recordCounts(variables, 'sih');
  const deaths = recordCounts(variables, 'sim');
  const notifications = recordCounts(variables, 'sinan');
  const births = recordCounts(variables, 'sinasc');
  const options: EpidemiologicalRateOption[] = [];
  const population = territorio.referencia === 'residencia' && index.byId.has('ibge_populacao');
  const hasSource = (fonte: SourceId) => variables.some((v) => v.fonte === fonte && (v.coleta.tipo === 'campo' || v.coleta.tipo === 'recorte'));
  const denominatorRate = (fonte: SourceId, variable: VariableDefinition | undefined, metric: string): RateColumn => {
    const numerador = variable?.coluna ?? `registros_${fonte}`;
    const fator = saida.taxa_por > 0 ? saida.taxa_por : 100_000;
    return {
      coluna: `taxa_${numerador}_pessoas_ano`, rotulo: variable ? `${metric} · ${variable.rotulo_pt}` : metric,
      numerador, denominador: PERSON_YEARS_COLUMN, fonte, fator,
      unidade: `por ${fator.toLocaleString('pt-BR')} pessoas-ano`,
      ...(typeof variable?.coleta.agravo === 'string' ? { agravo: variable.coleta.agravo } : {}),
    };
  };
  if (population && hasSource('sih') && (recipe.periodo.granularidade !== 'dia' || recipe.periodo.base_sih === 'data-internacao')) {
    options.push({ id: 'internacoes', label: 'Taxa de internações (SIH/SUS)',
      description: 'Internações de residentes no SUS divididas por pessoas-ano (IBGE). Uma internação pode corresponder à mesma pessoa mais de uma vez.',
      columns: (hospital.length ? hospital : [undefined]).map((v) => denominatorRate('sih', v, 'Taxa de internações no SUS')) });
  }
  if (population && hasSource('sim')) {
    options.push({ id: 'mortalidade', label: 'Taxas de mortalidade (SIM)',
      description: 'Óbitos de residentes divididos por pessoas-ano (IBGE). Recortes de qualquer menção geram taxas de óbitos com menção no atestado.',
      columns: (deaths.length ? deaths : [undefined]).map((v) => denominatorRate('sim', v, v?.coleta.mencao === 'qualquer' ? 'Taxa de óbitos com menção' : 'Taxa de mortalidade')) });
  }
  if (population && notifications.length) {
    options.push({ id: 'notificacoes', label: 'Taxa de notificações (SINAN)',
      description: 'Notificações de residentes divididas por pessoas-ano (IBGE). Mede notificações registradas para cada recorte.',
      columns: notifications.map((v) => denominatorRate('sinan', v, 'Taxa de notificações')) });
  }

  const hospitalDeaths = variables.find((v) => v.id === 'sih_obito_hospitalar');
  if (hospitalDeaths && hospital.length <= 1) {
    options.push({ id: 'mortalidade_hospitalar', label: 'Mortalidade hospitalar (SIH/SUS)',
      description: 'Percentual de internações com óbito dentro da coorte do SIH/SUS. Usa as internações da mesma seleção como denominador.',
      columns: [{ coluna: 'mortalidade_hospitalar_pct', rotulo: 'Mortalidade hospitalar na coorte SIH/SUS', numerador: `n_${hospitalDeaths.coluna}`,
        denominador: hospital[0]?.coluna ?? 'registros_sih', fator: 100, unidade: '%', fonte: 'sih' }] });
  }
  const allDeaths = deaths.find((v) => v.id === 'sim_obitos_todos');
  const causes = deaths.filter((v) => v.coleta.mencao === 'basica');
  if (allDeaths && causes.length) {
    options.push({ id: 'mortalidade_proporcional', label: 'Mortalidade proporcional (SIM)',
      description: 'Percentual de óbitos por cada causa básica selecionada entre os óbitos do SIM por todas as causas.',
      columns: causes.map((v) => ({ coluna: `mortalidade_proporcional_${v.coluna}`, rotulo: `Mortalidade proporcional · ${v.rotulo_pt}`,
        numerador: v.coluna, denominador: allDeaths.coluna, fator: 100, unidade: '%', fonte: 'sim' })) });
  }
  const allBirths = births.find((v) => v.id === 'sinasc_nascidos_vivos');
  const anomalies = births.filter((v) => v.coleta.anomalia || v.coleta.idanomal);
  if (allBirths && anomalies.length) {
    options.push({ id: 'prevalencia_ao_nascer', label: 'Prevalência ao nascer (SINASC)',
      description: 'Nascidos vivos com a anomalia registrada por 10 mil nascidos vivos na mesma célula do SINASC.',
      columns: anomalies.map((v) => ({ coluna: `prevalencia_${v.coluna}`, rotulo: `Prevalência ao nascer · ${v.rotulo_pt}`,
        numerador: v.coluna, denominador: allBirths.coluna, fator: 10_000, unidade: 'por 10 mil nascidos vivos', fonte: 'sinasc' })) });
  }
  return options;
}

export function selectedRateColumns(recipe: CollectionRecipe, index: CatalogIndex): RateColumn[] {
  if (!recipe.saida.taxas_epidemiologicas?.length) return [];
  return availableEpidemiologicalRates(recipe, index)
    .filter((option) => recipe.saida.taxas_epidemiologicas?.includes(option.id)).flatMap(({ columns }) => columns);
}

export function collectionVariableIds(recipe: CollectionRecipe, index: CatalogIndex): string[] {
  const withPopulation = selectedRateColumns(recipe, index).some((rate) => rate.denominador === PERSON_YEARS_COLUMN);
  return withDependencies(withPopulation ? [...recipe.variaveis, 'ibge_populacao'] : recipe.variaveis, index);
}
