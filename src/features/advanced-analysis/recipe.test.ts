import { describe, expect, it } from 'vitest';
import { profileTable } from './dataset';
import { compileRecipe, parseRecipe, parseRecipeCollection, remapRecipeColumns, type AnalysisRecipe } from './recipe';

const dataset = profileTable(['mortes', 'hospital', 'expo', 'idade', 'pop'], [
  ['1', '001', 'sim', '40', '100'], ['0', '002', 'não', '50', '200'],
  ['5', '001', 'sim', '60', '400'], ['2', '002', 'não', '', '500'],
]);
const fingerprint = 'a'.repeat(64);
const recipe: AnalysisRecipe = {
  version: 1, fingerprint, question: 'Mortalidade e exposição', model: 'poisson', outcome: 'mortes',
  predictors: [{ column: 'expo', kind: 'categorical', reference: 'não' }, { column: 'idade', kind: 'numeric', scale: 10 }],
  offset: 'pop', cluster: 'hospital', variance: 'cluster', interactions: [['expo', 'idade']], filters: [],
};

describe('receita de análise', () => {
  it('materializa offset, referências, cluster, interação e exclusões auditáveis', () => {
    const result = compileRecipe(recipe, dataset, fingerprint);
    expect(result.input.matrix).toEqual([[1, 1, 4, 4], [1, 0, 5, 0], [1, 1, 6, 6]]);
    expect(result.input.offset).toEqual([Math.log(100), Math.log(200), Math.log(400)]);
    expect(result.input.clusters).toEqual(['001', '002', '001']);
    const { attrition, ...counts } = result.cohort;
    expect(counts).toEqual({ imported: 4, empty: 0, filtered: 0, missing: 1, analyzed: 3, events: 6 });
    expect(attrition?.filters).toEqual([]);
    expect(attrition?.missing.reduce((sum, { excluded }) => sum + excluded, 0)).toBe(1);
  });

  it('registra a atrição por filtro e por variável ausente na ordem de aplicação', () => {
    const result = compileRecipe({ ...recipe, filters: [{ column: 'idade', atMost: 50 }] }, dataset, fingerprint);
    expect(result.cohort.filtered + result.cohort.missing + result.cohort.analyzed).toBe(result.cohort.imported);
    expect(result.cohort.attrition?.filters).toEqual([result.cohort.filtered]);
    expect(result.cohort.attrition?.missing.reduce((sum, { excluded }) => sum + excluded, 0)).toBe(result.cohort.missing);
  });

  it('exige confirmação para vincular outro arquivo e bloqueia offset não positivo', () => {
    expect(() => compileRecipe(recipe, dataset, 'b'.repeat(64))).toThrow(/arquivo diferente/);
    const changed = profileTable(dataset.columns.map((column) => column.name), [...dataset.rows, ['3', '003', 'não', '70', '0']]);
    expect(() => compileRecipe(recipe, changed, fingerprint)).toThrow(/offset .*positivo/i);
  });

  it('aceita uma execução histórica sem confiar no resultado importado', () => {
    expect(parseRecipe(JSON.stringify({ recipe, result: { p: 'inventado' } }))).toEqual(recipe);
    expect(() => parseRecipe(JSON.stringify({ ...recipe, version: 2 }))).toThrow(/versão/i);
    expect(() => parseRecipe(JSON.stringify({ ...recipe, model: ['poisson'] }))).toThrow(/modelo/i);
  });

  it('rejeita campos que apareceriam na fórmula mas não entrariam no cálculo', () => {
    expect(() => parseRecipe(JSON.stringify({ ...recipe, trials: 'pop' }))).toThrow(/binomial agrupada/i);
    expect(() => parseRecipe(JSON.stringify({ ...recipe, predictors: [{ column: 'expo', kind: 'categorical', transform: 'log' }] }))).toThrow(/categórica/i);
  });

  it('permite salvar múltiplas análises pré-configuradas e recodificar faixas numéricas com referência explícita', () => {
    const grouped: AnalysisRecipe = { ...recipe, predictors: [{ column: 'idade', kind: 'categorical', cutpoints: [40, 50], reference: '≤ 40' }], interactions: [] };
    const variants = parseRecipeCollection(JSON.stringify({ version: 1, analyses: [{ label: 'Faixas', recipe: grouped }] }));
    expect(variants).toHaveLength(1);
    expect(compileRecipe(variants[0].recipe, dataset, fingerprint).input.matrix).toEqual([[1, 0, 0], [1, 1, 0], [1, 0, 1]]);
    expect(() => parseRecipe(JSON.stringify({ ...grouped, predictors: [{ ...grouped.predictors[0], cutpoints: [40, 40] }] }))).toThrow(/crescentes/);
  });

  it('exclui por inteiro o estrato com uma covariável ausente e contabiliza as observações restantes', () => {
    const stratified = parseRecipe(JSON.stringify({
      ...recipe, predictors: [{ column: 'idade', kind: 'numeric' }], interactions: [],
      fixedEffects: ['hospital'], completeStrata: true,
    }));
    const result = compileRecipe(stratified, dataset, fingerprint);
    expect(result.input.y).toEqual([1, 5]);
    expect(result.cohort).toMatchObject({ missing: 1, incompleteStrata: 1, excludedWithStrata: 1, analyzed: 2 });
    expect(() => parseRecipe(JSON.stringify({ ...stratified, fixedEffects: ['hospital', 'expo'] }))).toThrow(/estrato completo/);
  });

  it('re-mapeia todas as referências de colunas da receita e preserva referência quando nada muda', () => {
    const complex: AnalysisRecipe = {
      ...recipe,
      trials: 'n_total',
      fixedEffects: ['uf', 'ano'],
      survival: { time: 'tempo', origin: 'alta', unit: 'dias', group: 'uf' },
      series: { column: 'ano', unit: 'year', group: 'uf', interventions: ['2020'] },
      distributedLag: { columns: ['pm_d0', 'pm_d1', 'pm_d2'], exposureKnots: 'quantiles', lagKnots: [0, 1, 2], reference: 'median', contrast: 'p90' },
      filters: [{ column: 'uf', equals: 'SP' }, { column: 'idade', atLeast: 18 }],
      figures: { group: 'uf', x: 'expo', time: 'ano' },
      summary: {
        method: 'propensity',
        group: 'uf',
        x: 'expo',
        denominator: 'pop',
        time: 'ano',
        baseline: [{ name: 'idade', kind: 'numeric', timing: 'pre-exposure' }],
      },
    };

    expect(remapRecipeColumns(complex, new Map())).toBe(complex);
    expect(remapRecipeColumns(complex, new Map([['nao_usada', 'outra']]))).toBe(complex);

    const mapped = remapRecipeColumns(complex, new Map([
      ['mortes', 'obitos'],
      ['pop', 'populacao'],
      ['hospital', 'cnes'],
      ['n_total', 'casos'],
      ['expo', 'exposicao'],
      ['idade', 'faixa_etaria'],
      ['uf', 'estado'],
      ['ano', 'periodo'],
      ['tempo', 'dias_seg'],
      ['pm_d0', 'pol_d0'],
    ]));

    expect(mapped.outcome).toBe('obitos');
    expect(mapped.offset).toBe('populacao');
    expect(mapped.cluster).toBe('cnes');
    expect(mapped.trials).toBe('casos');
    expect(mapped.predictors.map((p) => p.column)).toEqual(['exposicao', 'faixa_etaria']);
    expect(mapped.interactions).toEqual([['exposicao', 'faixa_etaria']]);
    expect(mapped.fixedEffects).toEqual(['estado', 'periodo']);
    expect(mapped.survival).toEqual({ time: 'dias_seg', origin: 'alta', unit: 'dias', group: 'estado' });
    expect(mapped.series).toEqual({ column: 'periodo', unit: 'year', group: 'estado', interventions: ['2020'] });
    expect(mapped.distributedLag?.columns).toEqual(['pol_d0', 'pm_d1', 'pm_d2']);
    expect(mapped.filters).toEqual([{ column: 'estado', equals: 'SP' }, { column: 'faixa_etaria', atLeast: 18 }]);
    expect(mapped.figures).toEqual({ group: 'estado', x: 'exposicao', time: 'periodo' });
    expect(mapped.summary).toMatchObject({
      group: 'estado',
      x: 'exposicao',
      denominator: 'populacao',
      time: 'periodo',
      baseline: [{ name: 'faixa_etaria', kind: 'numeric', timing: 'pre-exposure' }],
    });
  });

  it('permite modelos nativos com mais de 48 categorias, parâmetros, interações e itens de filtro sem teto artificial', async () => {
    const { fitLinear } = await import('./models');
    const categoryCount = 60;
    const rows: string[][] = [];
    for (let rep = 0; rep < 4; rep += 1) {
      for (let c = 0; c < categoryCount; c += 1) {
        const idade = 20 + rep * 10 + (c % 5);
        const y = 10 + c * 0.25 + idade * 0.15 + (rep % 2) * 0.3;
        rows.push([String(y), `cat_${String(c).padStart(2, '0')}`, String(idade)]);
      }
    }
    const wideTable = profileTable(['desfecho', 'municipio', 'idade'], rows);
    const wideRecipe = parseRecipe(JSON.stringify({
      version: 1,
      fingerprint,
      question: 'Teste sem limite de 48 parâmetros',
      model: 'linear',
      outcome: 'desfecho',
      variance: 'model',
      predictors: [
        { column: 'municipio', kind: 'categorical' },
        { column: 'idade', kind: 'numeric' },
      ],
      interactions: [['municipio', 'idade']],
      filters: [{
        column: 'municipio',
        oneOf: Array.from({ length: categoryCount }, (_, c) => `cat_${String(c).padStart(2, '0')}`),
      }],
    }));

    const compiled = compileRecipe(wideRecipe, wideTable, fingerprint);
    // 1 intercept + 59 category contrasts + 1 numeric + 59 interaction terms = 120 parameters (> 48)
    expect(compiled.input.terms).toHaveLength(120);
    expect(compiled.input.matrix).toHaveLength(240);

    const fitted = fitLinear(compiled.input);
    expect(fitted.coefficients).toHaveLength(120);
    expect(fitted.coefficients.every((coef) => Number.isFinite(coef.beta) && Number.isFinite(coef.se))).toBe(true);
  });

  it('permite escolher na interação se cada variável entra como numérica ou categórica', () => {
    const table = profileTable(
      ['desfecho', 'grupo', 'ano_internacao'],
      [
        ['10', 'A', '2020'],
        ['12', 'B', '2020'],
        ['15', 'A', '2021'],
        ['19', 'B', '2021'],
        ['21', 'A', '2022'],
        ['26', 'B', '2022'],
      ],
    );

    const asCategorical = parseRecipe(JSON.stringify({
      version: 1,
      fingerprint,
      question: 'Interação categórica',
      model: 'linear',
      outcome: 'desfecho',
      variance: 'model',
      predictors: [
        { column: 'grupo', kind: 'categorical' },
        { column: 'ano_internacao', kind: 'numeric' },
      ],
      interactions: [['grupo', 'ano_internacao']],
      interactionKinds: [['categorical', 'categorical']],
      filters: [],
    }));
    const compiledCat = compileRecipe(asCategorical, table, fingerprint);
    expect(compiledCat.input.terms).toEqual([
      '(Intercept)',
      'grupo [B]',
      'ano_internacao',
      'grupo [B] × ano_internacao [2021]',
      'grupo [B] × ano_internacao [2022]',
    ]);
    expect(compiledCat.formula).toContain('ano_internacao (cat.)');

    const asNumeric = parseRecipe(JSON.stringify({
      version: 1,
      fingerprint,
      question: 'Interação numérica',
      model: 'linear',
      outcome: 'desfecho',
      variance: 'model',
      predictors: [
        { column: 'grupo', kind: 'categorical' },
        { column: 'ano_internacao', kind: 'categorical' },
      ],
      interactions: [['grupo', 'ano_internacao']],
      interactionKinds: [['categorical', 'numeric']],
      filters: [],
    }));
    const compiledNum = compileRecipe(asNumeric, table, fingerprint);
    expect(compiledNum.input.terms).toEqual([
      '(Intercept)',
      'grupo [B]',
      'ano_internacao [2021]',
      'ano_internacao [2022]',
      'grupo [B] × ano_internacao',
    ]);
    expect(compiledNum.formula).toContain('ano_internacao (num.)');
  });
});
