import { describe, expect, it } from 'vitest';
import { profileUfColumn } from '@/geo/brazilianUf';
import type { DatasetColumn } from '@/features/advanced-analysis/dataset';
import type { AnalysisRecipe } from '@/features/advanced-analysis/recipe';
import { defaultAdvancedRecipe } from '@/features/tests/advanced/registry';
import {
  buildDeterministicResearchQuestion,
  getResearchQuestionOverflows,
} from './researchQuestion';
import type { StudyContext } from './studyContext';

const sampleUfs = ['SP', 'RJ', 'MG', 'BA', 'RS', 'PR', 'SC', 'PE', 'CE', 'PA', 'MA', 'GO', 'MT', 'MS', 'ES', 'AM', 'AL', 'SE'];

const baseColumns: DatasetColumn[] = [
  { name: 'uf', kind: 'categorical', missing: 0, geography: profileUfColumn('uf', sampleUfs.map((u) => [u]), 0) },
  { name: 'cobertura_aps', kind: 'numeric', missing: 0 },
  { name: 'cirurgias', kind: 'numeric', missing: 0 },
  { name: 'populacao', kind: 'numeric', missing: 0 },
  { name: 'ano', kind: 'numeric', missing: 0 },
];

describe('buildDeterministicResearchQuestion', () => {
  it('monta pergunta ajustada com múltiplos ajustes e exposição na regressão linear', () => {
    const recipe: AnalysisRecipe = {
      ...defaultAdvancedRecipe('advanced-linear'),
      outcome: 'cirurgias',
      predictors: [
        { column: 'cobertura_aps', kind: 'numeric', role: 'exposure' },
        { column: 'populacao', kind: 'numeric', role: 'adjustment' },
        { column: 'ano', kind: 'numeric', role: 'adjustment' },
      ],
    };
    const question = buildDeterministicResearchQuestion({
      testId: 'advanced-linear',
      recipe,
      columns: baseColumns,
    });
    expect(question).toContain('Quando ajustamos por população e ano');
    expect(question).toContain('média de cirurgias');
    expect(question).toContain('cobertura de APS');
    expect(question).toContain('nas 18 UFs analisadas');
    expect(question.endsWith('?')).toBe(true);
  });

  it('incorpora CID-10, local e período na concentração Gini/HHI', () => {
    const recipe: AnalysisRecipe = {
      ...defaultAdvancedRecipe('advanced-concentration'),
      outcome: 'cirurgias',
      summary: { method: 'concentration', group: 'uf' },
    };
    const studyContext: StudyContext = {
      cids: [{ code: 'I21', label: 'Infarto agudo do miocárdio' }],
      studyNote: 'em 2023',
    };
    const question = buildDeterministicResearchQuestion({
      testId: 'advanced-concentration',
      recipe,
      columns: baseColumns,
      studyContext,
    });
    expect(question).toContain('desigualdade e concentração de cirurgias por Infarto agudo do miocárdio (I21)');
    expect(question).toContain('entre as UFs');
    expect(question).toContain('em 2023');
    expect(question.endsWith('?')).toBe(true);
  });

  it('monta pergunta para Poisson com offset, logística e série temporal interrompida', () => {
    const poissonQ = buildDeterministicResearchQuestion({
      testId: 'advanced-poisson',
      recipe: {
        ...defaultAdvancedRecipe('advanced-poisson'),
        outcome: 'internacoes',
        offset: 'populacao',
        predictors: [{ column: 'cobertura_aps', kind: 'numeric', role: 'exposure' }],
      },
      columns: baseColumns,
    });
    expect(poissonQ).toContain('taxa de internações (ponderada por população)');
    expect(poissonQ).toContain('cobertura de APS');

    const itsQ = buildDeterministicResearchQuestion({
      testId: 'advanced-series',
      recipe: {
        ...defaultAdvancedRecipe('advanced-series'),
        outcome: 'internacoes',
        series: { column: 'mes', unit: 'month', interventions: ['2020-07'] },
      },
      columns: baseColumns,
    });
    expect(itsQ).toContain('mudança de nível ou tendência em internações após 2020-07');
  });

  it('agrupa mais de 3 CIDs ou locais com +X e expõe os restantes para tooltip', () => {
    const studyContext: StudyContext = {
      cids: [
        { code: 'A03', label: 'Shiguelose' },
        { code: 'I21', label: 'Infarto agudo do miocárdio' },
        { code: 'J45', label: 'Asma' },
        { code: 'G45', label: 'Acidente vascular cerebral transitório' },
        { code: 'J18', label: 'Pneumonia' },
      ],
      groupsLabel: 'São Paulo, Rio de Janeiro, Minas Gerais, Bahia, Paraná',
    };
    const recipe: AnalysisRecipe = {
      ...defaultAdvancedRecipe('advanced-linear'),
      outcome: 'cirurgias',
      predictors: [{ column: 'cobertura_aps', kind: 'numeric', role: 'exposure' }],
    };

    const question = buildDeterministicResearchQuestion({
      testId: 'advanced-linear',
      recipe,
      columns: baseColumns,
      studyContext,
    });
    const overflows = getResearchQuestionOverflows(studyContext);

    expect(question).toContain('Shiguelose (A03), Infarto agudo do miocárdio (I21), Asma (J45) +2');
    expect(question).toContain('em São Paulo, Rio de Janeiro, Minas Gerais +2');
    expect(overflows.cid?.marker).toBe('+2');
    expect(overflows.cid?.items).toEqual([
      'G45 · Acidente vascular cerebral transitório',
      'J18 · Pneumonia',
    ]);
    expect(overflows.groups?.marker).toBe('+2');
    expect(overflows.groups?.items).toEqual(['Bahia', 'Paraná']);
  });
});
