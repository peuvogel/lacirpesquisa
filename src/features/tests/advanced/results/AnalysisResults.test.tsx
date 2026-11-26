import { useEffect, useRef } from 'react';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import type { AnalysisRun } from '@/features/advanced-analysis/recipe';
import { StatisticsSessionProvider } from '@/shared/session/StatisticsSessionProvider';
import { useStudyContext } from '@/features/tests/shared/studyContext';
import { AnalysisResults } from './AnalysisResults';

vi.mock('@/shared/charts/ChartCanvas', () => ({
  ChartCanvas: ({ ariaLabel }: { ariaLabel: string }) => <div role="img" aria-label={ariaLabel} />,
}));

vi.mock('@/shared/charts/StatisticalFigureGallery', () => ({
  StatisticalFigureGallery: ({ contextSubtitle }: { contextSubtitle?: string }) => (
    <div data-testid="figure-gallery" data-context-subtitle={contextSubtitle ?? ''} />
  ),
}));

const regressionRun: AnalysisRun = {
  version: 1,
  engine: 'LACIR GLM 1.0',
  executedAt: '2026-11-19T12:00:00.000Z',
  dataName: 'cohorte.csv',
  recipe: {
    version: 1,
    question: 'Exposição aumenta risco de óbito?',
    studyId: 'advanced-logistic',
    model: 'logistic',
    outcome: 'obito',
    variance: 'hc0',
    predictors: [{ column: 'exposicao', kind: 'numeric', role: 'exposure' }],
    interactions: [],
    filters: [],
    fingerprint: 'b'.repeat(64),
  },
  cohort: { imported: 120, analyzed: 112, events: 24, empty: 2, missing: 6, filtered: 0 },
  missingPolicy: 'complete-cases',
  formula: 'obito ~ exposicao',
  references: {},
  result: {
    coefficients: [
      { term: '(Intercept)', beta: -1.8, se: 0.3, p: 0.0001, ci95: [-2.39, -1.21] },
      { term: 'exposicao', beta: 0.65, se: 0.18, p: 0.0003, ci95: [0.3, 1.0] },
    ],
    covariance: [
      [0.09, 0],
      [0, 0.0324],
    ],
    confidenceCritical: 1.96,
    warnings: [],
    deviance: 98.4,
    dispersion: 1.02,
    dfResid: 110,
    observedZeros: 88,
    expectedZeros: 87.9,
    predictions: [],
  },
};

describe('AnalysisResults', () => {
  it('usa α da receita na tabela e copia a execução completa para IA', async () => {
    const user = userEvent.setup();
    const writeText = vi.spyOn(navigator.clipboard, 'writeText').mockResolvedValue(undefined);
    const run = { ...regressionRun, recipe: { ...regressionRun.recipe, alpha: 0.01 },
      result: { ...regressionRun.result, coefficients: regressionRun.result.coefficients.map((coefficient) => ({ ...coefficient, p: 0.03 })) } };
    const { container } = render(<AnalysisResults run={run} />);
    expect(container.querySelector('table [data-significant="true"]')).toBeNull();
    expect(screen.getByText(/não atende ao limiar de significância escolhido/)).toBeVisible();
    await user.click(screen.getByRole('button', { name: 'Copiar para IA' }));
    const copied = writeText.mock.calls.at(-1)![0];
    expect(copied).toContain('"alpha": 0.01');
    expect(copied).toContain('"covariance"');
    expect(copied).toContain('"missingPolicy": "complete-cases"');
    expect(copied).toContain('"ci95"');
  });
  it('exibe cards de métricas, interpretação em português e botão Copiar tudo com relatório completo', async () => {
    const user = userEvent.setup();
    const writeText = vi.spyOn(navigator.clipboard, 'writeText').mockResolvedValue(undefined);
    render(<AnalysisResults run={regressionRun} />);

    expect(screen.getByRole('heading', { name: 'Resultado da análise' })).toBeVisible();
    expect(screen.getByRole('article', { name: 'Odds ratio · exposicao' })).toBeVisible();
    expect(screen.getByRole('article', { name: 'Observações analisadas' })).toBeVisible();
    expect(screen.queryByRole('article', { name: 'Fora dos filtros' })).not.toBeInTheDocument();
    expect(screen.queryByRole('article', { name: 'Linhas vazias' })).not.toBeInTheDocument();
    expect(screen.queryByRole('article', { name: 'Dados ausentes' })).not.toBeInTheDocument();
    expect(screen.queryByRole('article', { name: 'Observações carregadas' })).not.toBeInTheDocument();
    expect(screen.getByText(/Triagem da amostra: 120 carregadas · 2 linhas vazias · 6 dados ausentes · 112 analisadas/i)).toBeVisible();
    expect(screen.getByRole('heading', { name: 'O que isso significa?' })).toBeVisible();
    expect(screen.getByText(/Foram analisadas 112 de 120 observações/i)).toBeVisible();
    expect(screen.getByText(/Para exposicao, estimou-se/i)).toBeVisible();

    const copyBtn = screen.getByRole('button', { name: 'Copiar para IA' });
    await user.click(copyBtn);

    await waitFor(() => expect(writeText).toHaveBeenCalledTimes(1));
    const copied = writeText.mock.calls[0][0] as string;
    expect(copied).toContain('Logística binária — Resultado da análise');
    expect(copied).toContain('Odds ratio · exposicao');
    expect(copied).toContain('Fórmula: obito ~ exposicao');
    expect(copied).toContain('Coeficientes estimados');
    expect(copied).toContain('Interpretação');
    expect(await screen.findByRole('button', { name: 'Copiado' })).toBeInTheDocument();
  });

  it('exibe resumo tabular, interpretação e permite copiar resultados em procedimentos resumidos', async () => {
    const user = userEvent.setup();
    const writeText = vi.spyOn(navigator.clipboard, 'writeText').mockResolvedValue(undefined);
    const summaryRun: AnalysisRun = {
      version: 1,
      engine: 'LACIR Espacial 1.0',
      executedAt: '2026-11-19T12:00:00.000Z',
      dataName: 'ufs.csv',
      recipe: {
        version: 1,
        question: 'Autocorrelação espacial entre estados',
        studyId: 'advanced-moran',
        model: 'poisson',
        outcome: 'cirurgias',
        variance: 'model',
        predictors: [],
        interactions: [],
        filters: [],
        summary: { method: 'moran', group: 'uf', permutations: 999, seed: 2027 },
        fingerprint: 'c'.repeat(64),
      },
      cohort: { imported: 18, analyzed: 18, events: null, empty: 0, missing: 0, filtered: 0 },
      missingPolicy: 'complete-cases',
      formula: 'I de Moran(cirurgias | uf)',
      references: {},
      result: {
        coefficients: [],
        covariance: [],
        confidenceCritical: 0,
        warnings: [],
        tabulation: {
          tables: [
            {
              title: 'Moran global · UF · v1',
              columns: ['Unidades', 'I de Moran', 'I esperado', 'p por permutação', 'Permutações'],
              rows: [[18, 0.412, -0.059, 0.004, 999]],
            },
          ],
        },
      },
    };

    render(<AnalysisResults run={summaryRun} />);

    expect(screen.getByRole('article', { name: 'I de Moran' })).toBeVisible();
    expect(screen.getByRole('heading', { name: 'O que isso significa?' })).toBeVisible();

    await user.click(screen.getByRole('button', { name: 'Copiar para IA' }));
    await waitFor(() => expect(writeText).toHaveBeenCalledTimes(1));
    const copied = writeText.mock.calls[0][0] as string;
    expect(copied).toContain('Moran global · UF · v1');
    expect(copied).toContain('0,412');
  });

  it('injeta CID-10 e variáveis da sessão nos gráficos e no relatório copiado', async () => {
    const user = userEvent.setup();
    const writeText = vi.spyOn(navigator.clipboard, 'writeText').mockResolvedValue(undefined);

    function SeededResults() {
      const [, setCtx] = useStudyContext('logistica');
      const seeded = useRef(false);
      useEffect(() => {
        if (seeded.current) return;
        seeded.current = true;
        setCtx({
          cids: [{ code: 'I21-I22', label: 'Infarto agudo do miocárdio' }],
          groupsLabel: 'Internados com IAM',
          variablesLabel: 'Óbito hospitalar ~ idade + sexo',
          studyNote: 'SIH/SUS 2024',
        });
      }, [setCtx]);
      return <AnalysisResults run={{
        ...regressionRun,
        figures: [{
          figure_id: 'model-coefficients',
          tipo_apexcharts: 'bar',
          titulo: 'Associações estimadas',
          descricao: 'Descrição',
          exemplo: 'Exemplo',
          unidade: 'OR',
          grupo: 'exposicao',
          dados_origem: ['exposicao'],
          estatistica_id: 'advanced-logistic',
          n: 112,
          nota_metodologica: 'Nota',
          fonte: 'cohorte.csv',
          data_version: '1',
          xLabel: 'Termo',
          yLabel: 'OR',
          series: [{ name: 'OR', data: [{ x: 'exposicao', y: 1.92 }] }],
        }],
      }} />;
    }

    render(
      <StatisticsSessionProvider>
        <SeededResults />
      </StatisticsSessionProvider>,
    );

    const gallery = await screen.findByTestId('figure-gallery');
    await waitFor(() => {
      expect(gallery.getAttribute('data-context-subtitle')).toContain('I21-I22 · Infarto agudo do miocárdio');
      expect(gallery.getAttribute('data-context-subtitle')).toContain('Internados com IAM');
    });
    expect(screen.getByText('I21-I22 · Infarto agudo do miocárdio')).toBeVisible();

    await user.click(screen.getByRole('button', { name: 'Copiar para IA' }));
    await waitFor(() => expect(writeText).toHaveBeenCalledTimes(1));
    const copied = writeText.mock.calls[0]![0] as string;
    expect(copied).toContain('I21-I22 · Infarto agudo do miocárdio');
    expect(copied).toContain('Internados com IAM');
    expect(copied).toContain('SIH/SUS 2024');
  });
});
