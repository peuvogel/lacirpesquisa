import type { AnalysisRecipe } from '@/features/advanced-analysis/recipe';
import { ADVANCED_TESTS, defaultAdvancedRecipe, type AdvancedTestId } from './registry';

const BRAZIL_UFS = ['SP', 'RJ', 'MG', 'ES', 'BA', 'SE', 'AL', 'PE', 'CE', 'MA', 'PA', 'AM', 'PR', 'SC', 'RS', 'GO', 'MT', 'MS'] as const;

const WORLD_COUNTRIES = [
  'Brasil', 'Argentina', 'Chile', 'Colômbia', 'México', 'Peru',
  'Uruguai', 'Estados Unidos', 'Canadá', 'Portugal', 'Espanha', 'França',
  'Alemanha', 'Itália', 'Reino Unido', 'Suécia', 'Noruega', 'Japão',
  'Coreia do Sul', 'Austrália', 'Índia', 'África do Sul', 'Egito', 'Marrocos',
] as const;

const UF_BORDERS: ReadonlyArray<readonly [string, string]> = [
  ['RS', 'SC'], ['SC', 'PR'], ['PR', 'SP'], ['PR', 'MS'],
  ['SP', 'MG'], ['SP', 'RJ'], ['SP', 'MS'], ['RJ', 'MG'], ['RJ', 'ES'],
  ['ES', 'MG'], ['ES', 'BA'], ['MG', 'BA'], ['MG', 'GO'], ['MG', 'MS'],
  ['MS', 'GO'], ['MS', 'MT'], ['MT', 'GO'], ['BA', 'GO'], ['BA', 'SE'],
  ['BA', 'AL'], ['BA', 'PE'], ['SE', 'AL'], ['AL', 'PE'], ['PE', 'CE'],
  ['CE', 'MA'], ['PA', 'AM'], ['PA', 'MA'], ['PA', 'MT'], ['AM', 'MT'],
];

function buildSymmetricUfNeighbors(ufs: readonly string[]): Record<string, string[]> {
  const allowed = new Set(ufs);
  const neighbors = Object.fromEntries(ufs.map((uf) => [uf, [] as string[]]));
  for (const [a, b] of UF_BORDERS) {
    if (!allowed.has(a) || !allowed.has(b)) continue;
    if (!neighbors[a].includes(b)) neighbors[a].push(b);
    if (!neighbors[b].includes(a)) neighbors[b].push(a);
  }
  return neighbors;
}

export function makeAdvancedExample(id: AdvancedTestId): { csv: string; recipe: AnalysisRecipe } {
  const recipe = { ...defaultAdvancedRecipe(id), question: `Dados simulados. ${ADVANCED_TESTS[id].example}` };
  let seed = 6903;
  const uniform = () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 2 ** 32;
  };
  const poisson = (mean: number) => {
    let count = 0;
    let product = uniform();
    const limit = Math.exp(-mean);
    while (product > limit) {
      product *= uniform();
      count += 1;
    }
    return count;
  };
  const month = (index: number) => `${2017 + Math.floor(index / 12)}-${String(index % 12 + 1).padStart(2, '0')}`;
  const numeric = (column: string) => ({ column, kind: 'numeric' as const });
  const categorical = (column: string) => ({ column, kind: 'categorical' as const });
  let headers: string[];
  let rows: Array<Array<string | number>>;
  if (recipe.summary) {
    const plan = recipe.summary;
    if (plan.method === 'prais') {
      const pUfs = BRAZIL_UFS.slice(0, 12);
      headers = ['uf', 'ano', 'obitos', 'populacao'];
      rows = Array.from({ length: pUfs.length * 10 }, (_, i) => {
        const time = Math.floor(i / pUfs.length);
        const ufIndex = i % pUfs.length;
        return [
          pUfs[ufIndex],
          2014 + time,
          55 + 4 * time + ufIndex * 3 + poisson(5 + (ufIndex % 4)),
          200000 + ufIndex * 22000 + 6000 * time,
        ];
      });
      recipe.outcome = 'obitos';
      Object.assign(plan, { x: 'ano', group: 'uf', denominator: 'populacao', multiplier: 100000 });
    } else if (plan.method === 'loess') {
      headers = ['pais', 'ano', 'idh', 'mortalidade'];
      rows = WORLD_COUNTRIES.map((country, i) => {
        const x = 0.48 + i * 0.019;
        return [country, 2021, Number(x.toFixed(3)), Math.round(8 + 46 * x ** 2 + 6 * uniform())];
      });
      recipe.outcome = 'mortalidade';
      Object.assign(plan, { group: 'pais', x: 'idh', time: 'ano', target: 'Brasil', anchorYear: 2021, replicates: 399 });
    } else if (plan.method === 'propensity') {
      headers = ['hospital', 'universitario', 'leitos_basais', 'capital', 'letalidade_pct'];
      rows = Array.from({ length: 100 }, (_, i) => {
        const treated = i % 2;
        const beds = 100 + 4 * Math.floor(i / 2) + Math.floor(25 * uniform()) + 10 * treated;
        const urban = Math.floor(i / 2) % 3 === 1 ? 1 : 0;
        return [`H${i + 1}`, treated, beds, urban, (7 + 0.007 * beds + treated * 1.4 + 2 * uniform()).toFixed(2)];
      });
      recipe.outcome = 'letalidade_pct';
      Object.assign(plan, { group: 'hospital', x: 'universitario', baseline: [
        { name: 'leitos_basais', kind: 'numeric', timing: 'pre-exposure' },
        { name: 'capital', kind: 'binary', timing: 'pre-exposure' },
      ] });
    } else if (plan.method === 'concentration' || plan.method === 'moran' || plan.method === 'spearman') {
      headers = ['uf', 'cobertura_aps', 'cirurgias'];
      rows = BRAZIL_UFS.map((uf, i) => [uf, 46 + 2 * i + poisson(5), 14 + i * 2 + poisson(4)]);
      recipe.outcome = 'cirurgias';
      if (plan.method !== 'spearman') plan.group = 'uf';
      if (plan.method === 'spearman') plan.x = 'cobertura_aps';
      if (plan.method === 'moran') {
        plan.adjacency = {
          version: 'IBGE UFs · exemplo didático',
          grain: 'Unidade da Federação (UF)',
          neighbors: buildSymmetricUfNeighbors(BRAZIL_UFS),
        };
      }
    } else if (plan.method === 'table1') {
      headers = ['fistula', 'idade_anos', 'sexo_masculino', 'urgencia', 'regiao', 'dias_permanencia'];
      const regions = ['Norte', 'Nordeste', 'Sudeste', 'Sul', 'Centro-Oeste'];
      rows = Array.from({ length: 160 }, (_, i) => {
        const exposed = i % 4 === 0 ? 1 : 0;
        return [exposed ? 'Com fístula' : 'Sem fístula', 25 + Math.floor(55 * uniform()) + exposed * 4, Number(uniform() < 0.62),
          Number(uniform() < 0.7 + exposed * 0.15), regions[i % regions.length]!, 3 + poisson(6 + exposed * 5)];
      });
      recipe.outcome = 'idade_anos';
      Object.assign(plan, { group: 'fistula', variables: [
        { name: 'idade_anos', kind: 'numeric' }, { name: 'sexo_masculino', kind: 'categorical' },
        { name: 'urgencia', kind: 'categorical' }, { name: 'regiao', kind: 'categorical' }, { name: 'dias_permanencia', kind: 'numeric' },
      ] });
    } else {
      const binary = plan.method === 'chi-square' || plan.method === 'fisher';
      const groups = plan.method === 'kruskal' || plan.method === 'chi-square' ? 3 : 2;
      headers = ['grupo', 'permanencia', 'obito'];
      rows = Array.from({ length: 90 }, (_, i) => {
        const group = i % groups;
        return [`Grupo ${group + 1}`, 1 + poisson(4 + group * 3), Number(uniform() < (0.13 + 0.17 * group))];
      });
      plan.group = 'grupo';
      recipe.outcome = binary ? 'obito' : 'permanencia';
    }
  } else if (id === 'advanced-series') {
    headers = ['mes', 'internacoes', 'populacao'];
    rows = Array.from({ length: 60 }, (_, i) => [
      month(i), poisson(25 + i * 0.2 + (i >= 30 ? 10 : 0) + 6 * Math.cos(i / 6 * Math.PI)), 50000 + 40 * i,
    ]);
    recipe.outcome = 'internacoes';
    recipe.offset = 'populacao';
    recipe.series = { column: 'mes', unit: 'month', interventions: [month(30)], season: { period: 12, harmonics: 1 } };
    recipe.variance = 'hac';
    recipe.hacLag = 3;
  } else if (id === 'advanced-panel') {
    const panelUfs = BRAZIL_UFS.slice(0, 12);
    headers = ['uf', 'ano', 'cobertura', 'internacoes', 'populacao'];
    rows = Array.from({ length: panelUfs.length * 8 }, (_, i) => {
      const ufIndex = Math.floor(i / 8);
      const year = i % 8;
      const exposure = 45 + 1.2 * ufIndex + 1.6 * year + Math.floor(10 * uniform());
      return [panelUfs[ufIndex], 2016 + year, exposure, poisson(12 + ufIndex * 0.5 + year * 0.6 - exposure * 0.08), 180000 + 25000 * ufIndex];
    });
    recipe.outcome = 'internacoes';
    recipe.offset = 'populacao';
    recipe.predictors = [numeric('cobertura')];
    recipe.fixedEffects = ['uf', 'ano'];
    recipe.variance = 'cluster';
    recipe.cluster = 'uf';
    recipe.figures = { group: 'uf', x: 'cobertura', time: 'ano' };
  } else if (id === 'advanced-dlnm') {
    headers = ['internacoes', 'pm25_lag0', 'pm25_lag1', 'pm25_lag2'];
    rows = Array.from({ length: 300 }, () => {
      const lags = Array.from({ length: 3 }, () => 7 + Math.round(40 * uniform()));
      return [poisson(3 + 0.08 * lags[0] + 0.001 * (lags[1] - 20) ** 2), ...lags];
    });
    recipe.outcome = 'internacoes';
    recipe.distributedLag = { columns: headers.slice(1), exposureKnots: 'quantiles', lagKnots: [0, 1, 2], reference: 'median', contrast: 'p90' };
  } else if (id === 'advanced-cox') {
    headers = ['tempo', 'evento', 'grupo', 'idade'];
    rows = Array.from({ length: 180 }, (_, i) => {
      const group = i % 2;
      const age = Math.floor(30 + uniform() * 50);
      const time = -Math.log(1 - uniform()) / (0.012 + group * 0.01 + age * 0.00008);
      return [Math.max(1, Math.floor(Math.min(time, 65))), Number(time <= 65), group, age];
    });
    recipe.outcome = 'evento';
    recipe.survival = { time: 'tempo', unit: 'dias', origin: 'Alta hospitalar', group: 'grupo' };
    recipe.predictors = [categorical('grupo'), numeric('idade')];
  } else if (id === 'advanced-logistic' || id === 'advanced-gee' || id === 'advanced-mixed') {
    headers = ['hospital', 'idade', 'exposicao', 'obito'];
    const hospitalEffect = Array.from({ length: 36 }, () => 3 * (uniform() - 0.5));
    rows = Array.from({ length: 864 }, (_, i) => {
      const group = Math.floor(i / 24);
      const age = Math.floor(30 + uniform() * 50);
      const exp = i % 2;
      const logit = -2.7 + 0.018 * age + exp * 0.5 + hospitalEffect[group];
      return [`H${group}`, age, exp, Number(uniform() < 1 / (1 + Math.exp(-logit)))];
    });
    recipe.outcome = 'obito';
    recipe.predictors = [categorical('exposicao'), numeric('idade')];
    if (id !== 'advanced-logistic') recipe.cluster = 'hospital';
  } else if (id === 'advanced-binomial' || id === 'advanced-quasi') {
    headers = ['curas', 'casos', 'cobertura'];
    rows = Array.from({ length: 90 }, (_, i) => {
      const count = 20 + i % 50;
      const exposure = 30 + Math.floor(65 * uniform());
      const probability = 0.35 + 0.004 * exposure + 0.2 * (uniform() - 0.5);
      const successes = Array.from({ length: count }, () => Number(uniform() < probability)).reduce((a, b) => a + b);
      return [successes, count, exposure];
    });
    recipe.outcome = 'curas';
    recipe.trials = 'casos';
    recipe.predictors = [numeric('cobertura')];
  } else if (id === 'advanced-linear') {
    const worldSample = WORLD_COUNTRIES.slice(0, 18);
    headers = ['pais', 'ano', 'idh', 'gasto', 'mortalidade'];
    rows = Array.from({ length: worldSample.length * 5 }, (_, i) => {
      const countryIdx = Math.floor(i / 5);
      const yearIdx = i % 5;
      const index = Number((0.52 + countryIdx * 0.02 + 0.04 * uniform()).toFixed(3));
      const spending = Number((150 + countryIdx * 24 + 120 * uniform()).toFixed(1));
      return [
        worldSample[countryIdx],
        2018 + yearIdx,
        index,
        spending,
        (16 + 24 * index - 0.01 * spending + yearIdx * 0.6 + 6 * uniform()).toFixed(2),
      ];
    });
    recipe.outcome = 'mortalidade';
    recipe.predictors = [numeric('idh'), numeric('gasto'), categorical('ano')];
    recipe.figures = { group: 'pais', x: 'idh', time: 'ano' };
  } else {
    const regionalUfs = [
      ['Norte', 'PA'], ['Norte', 'AM'], ['Norte', 'PA'], ['Norte', 'AM'],
      ['Sul', 'PR'], ['Sul', 'SC'], ['Sul', 'RS'], ['Sul', 'PR'],
      ['Nordeste', 'BA'], ['Nordeste', 'PE'], ['Nordeste', 'CE'], ['Nordeste', 'MA'],
    ] as const;
    headers = ['altitude', 'regiao', 'uf', 'ano', 'internacoes', 'pessoas_ano'];
    rows = Array.from({ length: 180 }, (_, i) => {
      const [regiao, uf] = regionalUfs[i % regionalUfs.length];
      const altitude = 20 + Math.floor(980 * uniform());
      const mean = 3 + (i % 3) + 0.000005 * altitude ** 2;
      const dispersion = id === 'advanced-nb' ? -Math.log(1 - uniform()) : 1;
      return [altitude, regiao, uf, 2020 + (i % 4), poisson(mean * dispersion), 11000 + Math.round(5000 * uniform())];
    });
    recipe.outcome = 'internacoes';
    recipe.offset = 'pessoas_ano';
    recipe.predictors = [id === 'advanced-spline'
      ? { ...numeric('altitude'), spline: { knots: [100, 450, 850], reference: 250 } }
      : { ...numeric('altitude'), scale: 100 }, categorical('regiao')];
    recipe.figures = { group: 'uf', x: 'altitude', time: 'ano' };
  }
  return { csv: [headers, ...rows].map((row) => row.join(';')).join('\n'), recipe };
}
