import type { TestId } from '@/features/tests/registry';
import type { AdvancedTestId } from './registry';

export const EXISTING_TEST_FAMILIES = {
  'advanced-poisson': 'poisson',
  'advanced-panel': 'poisson',
  'advanced-spline': 'poisson',
  'advanced-nb': 'binomial-negativa',
  'advanced-logistic': 'logistica',
  'advanced-gee': 'logistica',
  'advanced-mixed': 'logistica',
  'advanced-binomial': 'logistica',
  'advanced-quasi': 'logistica',
  'advanced-kruskal': 'kruskal-dunn',
  'advanced-mann-whitney': 'mann-whitney',
  'advanced-spearman': 'correlacao',
  'advanced-prais': 'prais-winsten',
  'advanced-chi-square': 'qui-quadrado',
  'advanced-fisher': 'qui-quadrado',
} as const satisfies Partial<Record<AdvancedTestId, TestId>>;

export function existingTestFamily(id: AdvancedTestId): TestId | undefined {
  return (EXISTING_TEST_FAMILIES as Partial<Record<AdvancedTestId, TestId>>)[id];
}

interface CalculationOption {
  id: TestId | AdvancedTestId;
  title: string;
  description: string;
  example: string;
}

export const FAMILY_CALCULATIONS: Partial<Record<TestId, CalculationOption[]>> = {
  logistica: [
    { id: 'logistica', title: 'Binária', description: 'Use uma linha por observação, com dois desfechos possíveis.',
      example: 'Em cada internação, registre 1 para óbito e 0 para alta sem óbito.' },
    { id: 'advanced-gee', title: 'GEE', description: 'Estima a associação média na população considerando observações do mesmo grupo.',
      example: 'Compare o óbito em admissões urgentes e eletivas, agrupando as internações por CNES.' },
    { id: 'advanced-mixed', title: 'Multinível', description: 'Permite que cada grupo tenha risco basal próprio. O efeito compara observações no mesmo nível de risco basal.',
      example: 'Hospitais A e B podem ter mortalidades basais diferentes ao estimar a associação entre idade e óbito.' },
    { id: 'advanced-binomial', title: 'Binomial agrupada', description: 'Informe o número de eventos e de observações elegíveis em cada linha.',
      example: 'Para uma unidade com 24 curas em 30 casos, use eventos = 24 e total = 30.' },
    { id: 'advanced-quasi', title: 'Quase-binomial', description: 'Usa eventos e totais por linha e ajusta a incerteza quando a dispersão difere da prevista pela binomial.',
      example: 'Se unidades semelhantes com 100 casos têm 40, 65 e 90 curas, avalie a dispersão além da esperada pela binomial.' },
  ],
  poisson: [
    { id: 'poisson', title: 'Regressão de contagens ou taxas', description: 'Use para modelar a quantidade de eventos. Acrescente um offset para comparar taxas.',
      example: 'Compare o número de internações entre municípios usando a população de cada um como offset.' },
    { id: 'advanced-panel', title: 'Efeitos fixos de painel (PPML)', description: 'Usa as mudanças dentro de unidades acompanhadas ao longo do tempo, com efeito de período opcional.',
      example: 'Use município e ano para estudar se internações mudaram quando a cobertura vacinal aumentou no mesmo município.' },
  ],
  'prais-winsten': [
    { id: 'prais-winsten', title: 'Uma série', description: 'Estima uma tendência para uma sequência de períodos e considera a correlação temporal.',
      example: 'Use uma taxa anual de mortalidade do Brasil para cada ano entre 2015 e 2023.' },
    { id: 'advanced-prais', title: 'Várias séries por grupo', description: 'Estima uma tendência por grupo com uma observação por ano em sequência.',
      example: 'Escolha uf para estimar separadamente a tendência da Bahia e a de Pernambuco.' },
  ],
  'qui-quadrado': [
    { id: 'qui-quadrado', title: 'Qui-quadrado de Pearson', description: 'Compara frequências observadas com as esperadas se duas variáveis categóricas fossem independentes.',
      example: 'Compare uso de UTI sim/não entre hospitais públicos, privados e filantrópicos.' },
    { id: 'advanced-chi-square', title: 'Qui-quadrado por grupos (com filtros)', description: 'Permite filtrar a base, definir a categoria do evento e gerar gráficos descritivos e de contingência.',
      example: 'Avalie se a frequência de UTI difere entre tipos de hospital após filtrar por região ou ano.' },
    { id: 'advanced-fisher', title: 'Exato de Fisher (2 × 2)', description: 'Use para dois grupos e um desfecho binário, especialmente quando as contagens são pequenas.',
      example: 'Compare 1 óbito em 10 internações de um grupo com 4 em 10 do outro.' },
  ],
  'kruskal-dunn': [
    { id: 'kruskal-dunn', title: 'Kruskal–Wallis com Dunn', description: 'Compare três ou mais grupos independentes pelos postos, com comparações par a par de Dunn-Holm.',
      example: 'Compare o tempo de internação entre regiões e veja quais pares diferem.' },
    { id: 'advanced-kruskal', title: 'Kruskal–Wallis por grupos (filtros e gráficos)', description: 'Permite filtrar observações antes da comparação, resumir quantis por grupo e exportar a receita.',
      example: 'Compare permanência entre indicações cirúrgicas filtrando apenas admissões de urgência.' },
  ],
  'mann-whitney': [
    { id: 'mann-whitney', title: 'Mann–Whitney', description: 'Compare dois grupos independentes em formato longo ou em colunas separadas.',
      example: 'Compare o tempo de espera entre rede pública e privada.' },
    { id: 'advanced-mann-whitney', title: 'Mann–Whitney por grupos (método e filtros)', description: 'Configure método exato ou aproximação normal, aplique filtros na base e exporte receita e gráficos.',
      example: 'Compare dias de internação entre dois grupos com controle de continuidade e filtros por período.' },
  ],
  correlacao: [
    { id: 'correlacao', title: 'Pearson ou Spearman', description: 'Escolha Pearson para uma tendência linear ou Spearman para uma tendência pela ordem dos valores.',
      example: 'Use Pearson se os pontos seguem uma reta e Spearman se a mortalidade cai com a renda, mas a queda vai se achatando.' },
    { id: 'advanced-spearman', title: 'Spearman por estrato', description: 'Calcula uma correlação pelos postos em cada grupo indicado.',
      example: 'Relacione renda e mortalidade separadamente no Nordeste e no Sudeste com regiao como grupo.' },
  ],
};

export const EXPANDED_REGRESSION: Partial<Record<TestId, AdvancedTestId>> = {
  logistica: 'advanced-logistic',
  poisson: 'advanced-poisson',
  'binomial-negativa': 'advanced-nb',
};

export function familyCalculation(family: TestId, advancedId?: AdvancedTestId): TestId | AdvancedTestId {
  if (!advancedId) return family;
  if (advancedId === 'advanced-spline' || advancedId === EXPANDED_REGRESSION[family]) return family;
  return FAMILY_CALCULATIONS[family]?.some(({ id }) => id === advancedId) ? advancedId : family;
}
