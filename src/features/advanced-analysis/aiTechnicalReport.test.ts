import { describe, expect, it } from 'vitest';
import { formatAiReport } from '@/routes/estatistica/resultReport';
import { buildAiTechnicalReport, describeModel, describeVariance } from './aiTechnicalReport';
import { profileTable } from './dataset';
import { parseRecipe, type AnalysisRun } from './recipe';
import { summarizeDataset } from './summary';

const run = {
  version: 1, engine: 'LACIR Estatística 1.0', executedAt: '2026-11-24T12:00:00.000Z', dataName: 'dados.xlsx', formula: 'obito ~ fim_de_semana + idade',
  missingPolicy: 'complete-cases', references: { regiao: 'Sudeste' },
  recipe: { version: 1, fingerprint: 'f'.repeat(64), question: 'Fim de semana e óbito', model: 'logistic-gee', geeCorrelation: 'exchangeable', outcome: 'obito',
    variance: 'cluster', cluster: 'cnes', interactions: [['fim_de_semana', 'urgencia']], filters: [{ column: 'urgencia', equals: '1' }],
    predictors: [{ column: 'fim_de_semana', kind: 'numeric', role: 'exposure' }, { column: 'idade', kind: 'numeric', scale: 10 },
      { column: 'regiao', kind: 'categorical' }, { column: 'distancia', kind: 'numeric', spline: { knots: [0, 10, 50], reference: 0 } }] },
  cohort: { imported: 1000, empty: 2, filtered: 100, missing: 40, analyzed: 860, events: 30, attrition: { filters: [100], missing: [{ column: 'idade', excluded: 40 }] } },
  result: { coefficients: [{ term: '(Intercept)', beta: -3, se: 0.2, p: 1e-9, ci95: [-3.4, -2.6] }, { term: 'fim_de_semana', beta: 0.27, se: 0.1, p: 0.006, ci95: [0.07, 0.47] }],
    covariance: [[0.04, 0], [0, 0.01]], confidenceCritical: 1.96, warnings: ['aviso de teste'], predictions: [], deviance: 500, dispersion: 1.02,
    observedZeros: 830, expectedZeros: 829, dfResid: 858, clusters: 120, gee: { correlation: 'exchangeable', alpha: 0.03, singletonGroups: 4, pairs: 9000 } },
} as unknown as AnalysisRun;

describe('relatório técnico em inglês para IA', () => {
  it('documenta dados, atrição, especificação, justificativa, resultados, checklist e auditoria', () => {
    const text = buildAiTechnicalReport(run, { alpha: 0.01, onScreenSummary: 'Resumo em português', interpretation: ['Interpretação em português.'] });
    expect(text).toContain('# STATISTICAL ANALYSIS DOSSIER FOR AI REVIEW');
    expect(text).toContain('filter 1: keep urgencia == "1" → excluded 100');
    expect(text).toContain('first missing variable = idade: 40');
    expect(text).toContain('ANALYSED: 860; events/outcome total = 30');
    expect(text).toContain('Logistic GEE');
    expect(text).toContain('population-averaged (marginal) odds ratio');
    expect(text).toContain('Robust sandwich variance clustered by cnes (G = 120 clusters)');
    expect(text).toContain('MAIN EXPOSURE');
    expect(text).toContain('divided by 10 (effect per 10 units)');
    expect(text).toContain('reference level = "Sudeste"');
    expect(text).toContain('restricted cubic spline, knots [0, 10, 50]');
    expect(text).toContain('Interactions: fim_de_semana × urgencia');
    expect(text).toContain('## 5. Why this approach was chosen');
    expect(text).toContain('| fim_de_semana | 0.27 | 0.1 | 1.30996 |');
    expect(text).toContain('Events per parameter (EPV): 30 events / 1 parameters');
    expect(text).toContain('GEE: exchangeable working correlation');
    expect(text).toContain('aviso de teste');
    expect(text).toContain('Resumo em português');
    const audit = JSON.parse(text.slice(text.indexOf('{\n  "version"')));
    expect(audit.alpha).toBe(0.01);
    expect(audit.result.covariance).toEqual([[0.04, 0], [0, 0.01]]);
  });

  it('explica cada procedimento descritivo e a variância usada', () => {
    const table1 = parseRecipe(JSON.stringify({ version: 1, fingerprint: '', question: '', model: 'summary', outcome: 'idade', variance: 'model', predictors: [], interactions: [], filters: [],
      summary: { method: 'table1', group: 'g', variables: [{ name: 'idade', kind: 'numeric' }] } }));
    expect(describeModel(table1).computes.join(' ')).toContain('standardized mean difference');
    const out = summarizeDataset(table1, profileTable(['g', 'idade'], [['A', '1'], ['A', '3'], ['B', '5'], ['B', '6']]), '');
    const text = buildAiTechnicalReport({ ...run, recipe: table1, cohort: out.cohort, result: out.result, figures: out.figures, formula: 'Tabela 1' } as AnalysisRun);
    expect(text).toContain('Table 1 (baseline characteristics by group)');
    expect(text).toContain('#### Tabela 1 — Características segundo g');
    expect(describeVariance({ ...run.recipe, model: 'poisson', variance: 'hac', hacLag: 3 }, run.result)).toContain('Bartlett kernel, maximum lag 3');
    expect(describeModel({ ...run.recipe, model: 'poisson', fixedEffects: ['codmun6', 'ano'], offset: 'pop' }).name).toContain('PPML');
  });

  it('os testes básicos recebem método em inglês e mantêm a auditoria JSON como primeira chave', () => {
    const text = formatAiReport('Regressão Binomial Negativa: resultados\n\nResultados', { alpha: 0.05, theta: 1.2 });
    expect(text).toContain('METHOD: Negative binomial regression (NB2)');
    expect(text).toContain('WHY THIS METHOD');
    expect(JSON.parse(text.slice(text.indexOf('{'))).theta).toBe(1.2);
    expect(formatAiReport('t de Student: resultados', {})).toContain('Welch');
  });
});
