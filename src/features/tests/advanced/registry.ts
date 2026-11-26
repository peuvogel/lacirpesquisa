import { Activity, BarChart3, Binary, ChartScatter, Clock, Grid3x3, MapPin, Scale, Sigma, Table2, TrendingUp } from 'lucide-react';
import type { AnalysisRecipe } from '@/features/advanced-analysis/recipe';
import type { SummaryPlan } from '@/features/advanced-analysis/summary';

export const SIDEBAR_GROUPS = [
  'Comparação de médias',
  'Frequências e proporções',
  'Associação',
  'Séries temporais',
  'Regressões e GLM',
  'Sobrevivência',
  'Espacial e desigualdade',
  'Inferência causal',
] as const;

export type SidebarGroup = (typeof SIDEBAR_GROUPS)[number];

export const ADVANCED_TESTS = {
  'advanced-poisson': { title: 'Poisson ajustada', group: 'Regressões e GLM', icon: Sigma, model: 'poisson',
    detail: 'Estima como uma exposição se associa ao número de eventos após o ajuste por outras variáveis. Com um denominador de população ou tempo, estima razões de taxas.',
    example: 'Compare a taxa de internações entre municípios, ajustando por região.' },
  'advanced-nb': { title: 'Binomial negativa ajustada', group: 'Regressões e GLM', icon: Sigma, model: 'negative-binomial',
    detail: 'Modela contagens quando a variabilidade supera a prevista pela Poisson. A dispersão é estimada na mesma regressão.',
    example: 'Estime a diferença nas taxas de pneumotórax entre faixas de altitude.' },
  'advanced-binomial': { title: 'Binomial agrupada', group: 'Regressões e GLM', icon: Binary, model: 'binomial',
    detail: 'Cada linha tem uma contagem de eventos e um total de tentativas. Compara a chance de evento entre exposições.',
    example: 'Compare a chance de cura em municípios com coberturas diferentes, usando curas e casos encerrados.' },
  'advanced-quasi': { title: 'Quase-binomial', group: 'Regressões e GLM', icon: Binary, model: 'quasi-binomial',
    detail: 'Ajusta proporções com seus denominadores. Estima um fator de dispersão para ampliar ou reduzir os erros-padrão conforme a variabilidade observada.',
    example: 'Modele a letalidade hospitalar quando as proporções variam mais do que prevê a binomial.' },
  'advanced-logistic': { title: 'Logística ajustada', group: 'Regressões e GLM', icon: Binary, model: 'logistic',
    detail: 'Usa um desfecho binário, codificado como 0 ou 1. Os odds ratios medem mudanças na chance do evento para um mesmo perfil de ajustes.',
    example: 'Compare óbitos hospitalares por tipo de lesão, ajustando por idade e sexo.' },
  'advanced-gee': { title: 'Logística GEE', group: 'Regressões e GLM', icon: Binary, model: 'logistic-gee',
    detail: 'Estima a associação média na população quando observações do mesmo grupo são correlacionadas. Informe a coluna que identifica o grupo.',
    example: 'Estime a associação média entre internação no fim de semana e óbito em pacientes agrupados por hospital.' },
  'advanced-mixed': { title: 'Logística multinível', group: 'Regressões e GLM', icon: Binary, model: 'logistic-mixed',
    detail: 'Estima um intercepto aleatório por grupo. Os odds ratios comparam observações que compartilham o mesmo intercepto do grupo.',
    example: 'Estime a associação com óbito considerando que hospitais têm riscos basais diferentes.' },
  'advanced-linear': { title: 'Regressão linear', group: 'Regressões e GLM', icon: TrendingUp, model: 'linear',
    detail: 'Estima a mudança média em um desfecho numérico por unidade da exposição. Com log do desfecho, a exponenciação do coeficiente dá uma razão na escala original.',
    example: 'Compare taxas de mortalidade entre países, ajustando por ano e por indicadores de saúde.' },
  'advanced-panel': { title: 'Poisson de painel (PPML)', group: 'Regressões e GLM', icon: Grid3x3, model: 'poisson',
    detail: 'Absorve efeitos fixos das unidades e dos períodos. A estimativa usa a variação que resta depois desses ajustes.',
    example: 'Acompanhe a cobertura de atenção primária e internações nos mesmos municípios ao longo dos anos.' },
  'advanced-series': { title: 'Série temporal interrompida', group: 'Séries temporais', icon: TrendingUp, model: 'poisson',
    detail: 'Estima a tendência antes de uma data e as mudanças de nível e inclinação a partir dela. Informe a unidade temporal e os pontos de intervenção.',
    example: 'Avalie uma mudança nas internações mensais após a introdução de um programa.' },
  'advanced-spline': { title: 'Splines cúbicas restritas', group: 'Regressões e GLM', icon: TrendingUp, model: 'poisson',
    detail: 'Modelam uma curva para uma exposição contínua. Os nós definem regiões de flexibilidade e a referência é o ponto onde a razão vale 1.',
    example: 'Investigue se a associação entre altitude e internação é curva.' },
  'advanced-dlnm': { title: 'Defasagens não lineares (DLNM)', group: 'Séries temporais', icon: Clock, model: 'poisson',
    detail: 'Estima como a associação varia com a intensidade da exposição e com o tempo desde a exposição. As colunas de lag devem estar ordenadas a partir do dia atual.',
    example: 'Relacione PM2,5 hoje e nos últimos dias com internações de hoje.' },
  'advanced-cox': { title: 'Kaplan–Meier, log-rank e Cox', group: 'Sobrevivência', icon: Activity, model: 'cox',
    detail: 'Kaplan–Meier estima a probabilidade de seguir sem o evento. Log-rank compara curvas entre grupos e Cox estima razões de risco instantâneo ajustadas.',
    example: 'Compare tempo até reinternação entre grupos. Quem encerra o seguimento sem evento é censurado.' },
  'advanced-prais': { title: 'Prais–Winsten por grupo', group: 'Séries temporais', icon: TrendingUp, model: 'summary', summary: 'prais',
    detail: 'Estima a tendência em períodos consecutivos e considera a correlação entre observações vizinhas. Na escala log, a tendência é expressa como variação percentual por período.',
    example: 'Calcule a tendência anual de mortalidade em várias UFs com uma única base.' },
  'advanced-loess': { title: 'LOESS e bootstrap', group: 'Associação', icon: ChartScatter, model: 'summary', summary: 'loess',
    detail: 'Ajusta uma reta local em torno de cada valor de exposição para montar uma curva suave. O bootstrap reamostra unidades para calcular a incerteza no resíduo da unidade escolhida.',
    example: 'Compare a mortalidade observada de um país com a esperada para seu IDH.' },
  'advanced-concentration': { title: 'Gini, HHI e Lorenz', group: 'Espacial e desigualdade', icon: BarChart3, model: 'summary', summary: 'concentration',
    detail: 'A curva de Lorenz mostra quanto da oferta se acumula ao ordenar as unidades da menor para a maior. Gini e HHI resumem a desigualdade e a concentração das participações.',
    example: 'Veja quanto das cirurgias se concentra em poucas regiões de saúde.' },
  'advanced-moran': { title: 'Moran global e local', group: 'Espacial e desigualdade', icon: MapPin, model: 'summary', summary: 'moran',
    detail: 'O índice global mede se valores mais parecidos são vizinhos. O índice local avalia a associação em cada unidade usando a mesma vizinhança.',
    example: 'Investigue agrupamentos regionais de baixa oferta cirúrgica com uma vizinhança validada.' },
  'advanced-propensity': { title: 'Pareamento por propensão', group: 'Inferência causal', icon: Scale, model: 'summary', summary: 'propensity',
    detail: 'Estima a probabilidade de exposição com características anteriores à exposição. Forma pares de hospitais com escores próximos e mostra o equilíbrio das características antes e depois.',
    example: 'Compare a letalidade entre hospitais expostos e seus controles pareados. Cada hospital tem o mesmo peso na comparação.' },
  'advanced-fisher': { title: 'Fisher exato (2 × 2)', group: 'Frequências e proporções', icon: Grid3x3, model: 'summary', summary: 'fisher',
    detail: 'Calcula a probabilidade exata da associação em uma tabela com dois grupos e um desfecho 0/1, condicionando pelas margens.',
    example: 'Compare ocorrência de óbito entre duas indicações cirúrgicas com poucos eventos.' },
  'advanced-chi-square': { title: 'Qui-quadrado por grupos', group: 'Frequências e proporções', icon: Grid3x3, model: 'summary', summary: 'chi-square',
    detail: 'Compara as contagens observadas de um evento em grupos com as contagens esperadas sob independência.',
    example: 'Verifique se a frequência de UTI difere conforme o tipo de procedimento.' },
  'advanced-kruskal': { title: 'Kruskal–Wallis por grupos', group: 'Comparação de médias', icon: BarChart3, model: 'summary', summary: 'kruskal',
    detail: 'Usa a ordem dos valores para investigar diferenças de distribuição entre grupos independentes.',
    example: 'Compare dias de internação em três indicações cirúrgicas.' },
  'advanced-mann-whitney': { title: 'Mann–Whitney por grupos', group: 'Comparação de médias', icon: BarChart3, model: 'summary', summary: 'mann-whitney',
    detail: 'Usa postos para comparar duas distribuições e estima a tendência de um grupo ter valores maiores que o outro.',
    example: 'Compare dias de internação entre pacientes com e sem fístula.' },
  'advanced-spearman': { title: 'Spearman por grupos', group: 'Associação', icon: ChartScatter, model: 'summary', summary: 'spearman',
    detail: 'Correlaciona a ordem dos valores de duas variáveis. Detecta associações crescentes ou decrescentes mesmo quando a relação não é linear.',
    example: 'Relacione cobertura de APS e cirurgias por habitante em regiões de saúde.' },
  'advanced-table1': { title: 'Tabela 1 por grupo', group: 'Frequências e proporções', icon: Table2, model: 'summary', summary: 'table1',
    detail: 'Monta a tabela de características da amostra por grupo de comparação: média (DP), mediana [P25–P75] e n (%), com p e diferença média padronizada.',
    example: 'Descreva idade, sexo, urgência e uso de UTI das internações com e sem fístula broncopleural.' },
  'advanced-describe': { title: 'Resumo por grupo e taxas', group: 'Frequências e proporções', icon: BarChart3, model: 'summary', summary: 'describe',
    detail: 'Resume o tamanho e a distribuição dos grupos. Com denominadores, calcula a taxa dividindo a soma dos eventos pela soma dos denominadores.',
    example: 'Compare taxas anuais de mortalidade por 100 mil habitantes.' },
} as const satisfies Record<string, {
  title: string; group: SidebarGroup; icon: typeof Sigma; model: AnalysisRecipe['model']; summary?: SummaryPlan['method']; detail: string; example: string;
}>;

export type AdvancedTestId = keyof typeof ADVANCED_TESTS;
export const advancedTestIds = Object.keys(ADVANCED_TESTS) as AdvancedTestId[];

export function isAdvancedTestAvailable(id: string): id is AdvancedTestId {
  return id in ADVANCED_TESTS;
}

export function getAdvancedTestById(id: AdvancedTestId): (typeof ADVANCED_TESTS)[AdvancedTestId];
export function getAdvancedTestById(id: string): (typeof ADVANCED_TESTS)[AdvancedTestId] | undefined;
export function getAdvancedTestById(id: string) {
  return isAdvancedTestAvailable(id) ? ADVANCED_TESTS[id] : undefined;
}

export function advancedTestForRecipe(recipe: AnalysisRecipe): AdvancedTestId {
  if (recipe.summary) return `advanced-${recipe.summary.method}`;
  if (recipe.distributedLag) return 'advanced-dlnm';
  if (recipe.fixedEffects) return 'advanced-panel';
  if (recipe.series) return 'advanced-series';
  switch (recipe.model) {
    case 'poisson': return 'advanced-poisson';
    case 'negative-binomial': return 'advanced-nb';
    case 'binomial': return 'advanced-binomial';
    case 'quasi-binomial': return 'advanced-quasi';
    case 'logistic': return 'advanced-logistic';
    case 'logistic-gee': return 'advanced-gee';
    case 'logistic-mixed': return 'advanced-mixed';
    case 'linear': return 'advanced-linear';
    case 'cox': return 'advanced-cox';
    case 'summary': return 'advanced-describe';
  }
}

export function defaultAdvancedRecipe(id: AdvancedTestId): AnalysisRecipe {
  const test = ADVANCED_TESTS[id];
  const model = test.model;
  const summary = 'summary' in test ? {
    method: test.summary,
    ...(test.summary === 'loess' ? { span: 0.75, replicates: 999, seed: 2027 } : {}),
    ...(test.summary === 'moran' ? { permutations: 999, seed: 2027 } : {}),
  } : undefined;
  return {
    version: 1, fingerprint: '', question: '', model, outcome: '', predictors: [], summary,
    variance: model === 'logistic-gee' ? 'cluster' : 'model', interactions: [], filters: [],
    survival: model === 'cox' ? { time: '', origin: '', unit: 'dias' } : undefined,
    fixedEffects: id === 'advanced-panel' ? [''] : undefined,
    series: id === 'advanced-series' ? { unit: 'month', column: '', interventions: [] } : undefined,
    distributedLag: id === 'advanced-dlnm' ? { columns: [], exposureKnots: 'quantiles', lagKnots: [0, 1, 2], reference: 'median', contrast: 'p90' } : undefined,
  };
}
