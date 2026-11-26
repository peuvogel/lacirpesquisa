import { StrictMode } from 'react';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, expect, it, vi } from 'vitest';
import type { AnalysisRecipe } from '@/features/advanced-analysis/recipe';
import { openDataset, preflightAnalysis } from '@/features/advanced-analysis/workerClient';
import { selectWheelOption } from '@/test/wheelPicker';
import { AdvancedAnalysis } from './AdvancedTestRouter';

import { chooseOption } from '@/test/selectMenu';
const defaultProfile = {
  name: 'dados.csv',
  rowsTotal: 2,
  emptyRows: 0,
  fingerprint: 'a'.repeat(64),
  previewRows: [['0', '0'], ['1', '1']],
  columns: [
    { name: 'desfecho', kind: 'numeric' as const, missing: 0 },
    { name: 'exposição', kind: 'categorical' as const, missing: 0 },
  ],
  columnStats: {
    desfecho: { nonMissing: 2, numericCount: 2, integerCount: 2, nonNegativeCount: 2, positiveCount: 1, binary01Count: 2, distinctCount: 2, min: 0, max: 1, exact: true },
    exposição: { nonMissing: 2, numericCount: 2, integerCount: 2, nonNegativeCount: 2, positiveCount: 1, binary01Count: 2, distinctCount: 2, min: 0, max: 1, exact: true },
  },
};

vi.mock('@/features/advanced-analysis/workerClient', () => ({
  openDataset: vi.fn(),
  preflightAnalysis: vi.fn(),
  joinDataset: vi.fn(),
  prepareEnvironment: vi.fn(),
  runAnalysis: vi.fn().mockImplementation(async (_source: unknown, recipe: AnalysisRecipe) => ({
    version: 1, engine: 'LACIR Sobrevivência 1.0', executedAt: '', dataName: 'dados.csv', recipe,
    cohort: { imported: 2, analyzed: 2, events: 1, empty: 0, missing: 0, filtered: 0 },
    missingPolicy: 'complete-cases', formula: 'Surv(exposição, desfecho) ~ 1', references: {},
    result: { coefficients: [], covariance: [], confidenceCritical: 1.96, warnings: [], survival: {
      ties: 'efron', censored: 1, curves: [{ label: 'Coorte', total: 2,
        points: [{ time: 0, atRisk: 2, survival: 1, events: 0, censored: 1, ci95: [1, 1] }] }],
    } },
  })),
}));

vi.mock('@/shared/charts/ChartCanvas', () => ({
  ChartCanvas: ({ ariaLabel }: { ariaLabel: string }) => <div role="img" aria-label={ariaLabel} />,
}));

beforeEach(() => {
  vi.mocked(openDataset).mockReset().mockResolvedValue(defaultProfile);
  vi.mocked(preflightAnalysis).mockReset().mockResolvedValue(undefined);
});

it('bloqueia execução e exportação ao editar uma faixa para um valor inválido', async () => {
  const user = userEvent.setup();
  render(<AdvancedAnalysis testId="advanced-logistic" onSelectTest={vi.fn()} />);
  await user.upload(screen.getByLabelText(/selecionar arquivo de dados/i), new File(['desfecho,exposição\n0,0\n1,1'], 'dados.csv'));
  await chooseOption(user, await screen.findByLabelText('Desfecho'), 'desfecho');
  await user.click(within(screen.getByRole('radiogroup', { name: 'Papel de exposição' })).getByRole('radio', { name: 'Exposição' }));
  const input = screen.getByRole('textbox', { name: /limites de faixas numéricas/i });
  await user.type(input, '0; 2');
  await user.tab();
  expect(screen.getByRole('button', { name: 'Analisar dados' })).toBeEnabled();
  await user.clear(input);
  await user.type(input, '0; x');
  await user.tab();
  expect(screen.getByRole('button', { name: 'Analisar dados' })).toBeDisabled();
  expect(screen.getByRole('button', { name: 'Salvar receita JSON' })).toBeDisabled();
  expect(screen.getByRole('alert')).toHaveTextContent(/limites numéricos crescentes/i);
});

it('avisa imediatamente sobre origem faltante no Cox e habilita Analisar dados ao preencher', async () => {
  const user = userEvent.setup();
  render(<AdvancedAnalysis testId="advanced-cox" onSelectTest={vi.fn()} />);
  await user.upload(screen.getByLabelText(/selecionar arquivo de dados/i), new File(['desfecho,exposição\n0,0\n1,1'], 'dados.csv'));
  await chooseOption(user, await screen.findByLabelText('Indicador de evento (1) ou censura (0)'), 'desfecho');
  await chooseOption(user, screen.getByLabelText('Tempo de seguimento'), 'exposição');

  const runButton = screen.getByRole('button', { name: 'Analisar dados' });
  expect(runButton).toBeDisabled();
  expect(screen.getByRole('alert')).toHaveTextContent(/origem/);
  expect(screen.getByLabelText('Origem do seguimento')).toHaveAttribute('aria-invalid', 'true');

  await user.type(screen.getByLabelText('Origem do seguimento'), 'alta');
  expect(runButton).toBeEnabled();
  expect(screen.queryByRole('alert')).not.toBeInTheDocument();

  await user.click(runButton);
  expect(await screen.findByRole('heading', { name: 'Curvas de Kaplan–Meier' })).toBeVisible();
  expect(screen.getByRole('button', { name: 'Curvas CSV' })).toBeEnabled();
  expect(screen.queryByRole('button', { name: 'Coeficientes CSV' })).not.toBeInTheDocument();
});

it('abre os dados transferidos com bindings preenchidos em StrictMode e mantém o formulário ao trocar de família', async () => {
  const handoff = {
    id: 1,
    testId: 'advanced-logistic' as const,
    table: { headers: ['desfecho', 'exposição'], rows: [['0', '0'], ['1', '1']] },
    bindings: {
      outcome: 'desfecho',
      predictors: [{ column: 'exposição', kind: 'numeric' as const, role: 'exposure' as const }],
    },
  };
  const view = render(<StrictMode><AdvancedAnalysis testId="advanced-logistic" onSelectTest={vi.fn()} handoff={handoff} /></StrictMode>);
  expect(await screen.findByLabelText('Desfecho')).toHaveValue('desfecho');
  await waitFor(() => {
    expect(screen.getByRole('button', { name: 'Remover exposição' })).toBeVisible();
    expect(screen.getByRole('button', { name: 'Analisar dados' })).toBeEnabled();
  });

  view.rerender(<StrictMode><AdvancedAnalysis testId="advanced-cox" onSelectTest={vi.fn()} handoff={handoff} /></StrictMode>);
  expect(screen.queryByRole('heading', { name: 'Modelo e variáveis' })).not.toBeInTheDocument();

  view.rerender(<StrictMode><AdvancedAnalysis testId="advanced-logistic" onSelectTest={vi.fn()} handoff={handoff} /></StrictMode>);
  expect(await screen.findByLabelText('Desfecho')).toHaveValue('desfecho');
});

it('informa imediatamente quando uma coluna incompatível impede a execução', async () => {
  vi.mocked(openDataset).mockResolvedValueOnce({
    name: 'incompat.csv',
    rowsTotal: 3,
    emptyRows: 0,
    fingerprint: 'b'.repeat(64),
    previewRows: [['texto', '1'], ['outro', '2'], ['mais', '3']],
    columns: [
      { name: 'desfecho', kind: 'categorical', missing: 0 },
      { name: 'exposição', kind: 'numeric', missing: 0 },
    ],
    columnStats: {
      desfecho: { nonMissing: 3, numericCount: 0, integerCount: 0, nonNegativeCount: 0, positiveCount: 0, binary01Count: 0, distinctCount: 3, exact: true },
      exposição: { nonMissing: 3, numericCount: 3, integerCount: 3, nonNegativeCount: 3, positiveCount: 3, binary01Count: 1, distinctCount: 3, min: 1, max: 3, exact: true },
    },
  });

  const user = userEvent.setup();
  render(<AdvancedAnalysis testId="advanced-poisson" onSelectTest={vi.fn()} />);
  await user.upload(screen.getByLabelText(/selecionar arquivo de dados/i), new File(['desfecho,exposição\ntexto,1\noutro,2\nmais,3'], 'incompat.csv'));
  const outcomeList = await screen.findByRole('listbox', { name: 'Seleção visual de Desfecho' });
  const catOption = within(outcomeList).getByRole('option', { name: /desfecho/i });
  const numOption = within(outcomeList).getByRole('option', { name: /exposição/i });

  expect(catOption).toBeDisabled();
  expect(catOption).toHaveTextContent(/requer numérica/i);
  expect(numOption).toBeEnabled();
  expect(screen.getByRole('button', { name: 'Analisar dados' })).toBeDisabled();
});

it('omite seletor redundante de Tipo e faixas numéricas para coluna puramente categórica na logística multinível', async () => {
  vi.mocked(openDataset).mockResolvedValueOnce({
    name: 'multinivel.csv',
    rowsTotal: 4,
    emptyRows: 0,
    fingerprint: 'e'.repeat(64),
    previewRows: [
      ['0', 'H1', 'Sim', '12'],
      ['1', 'H1', 'Não', '35'],
      ['0', 'H2', 'Sim', '18'],
      ['1', 'H2', 'Não', '42'],
    ],
    columns: [
      { name: 'obito', kind: 'numeric', missing: 0 },
      { name: 'hospital', kind: 'categorical', missing: 0 },
      { name: 'internacao_fora_municipio', kind: 'categorical', missing: 0 },
      { name: 'distancia_km', kind: 'numeric', missing: 0 },
    ],
    columnStats: {
      obito: { nonMissing: 4, numericCount: 4, integerCount: 4, nonNegativeCount: 4, positiveCount: 2, binary01Count: 4, distinctCount: 2, min: 0, max: 1, exact: true },
      hospital: { nonMissing: 4, numericCount: 0, integerCount: 0, nonNegativeCount: 0, positiveCount: 0, binary01Count: 0, distinctCount: 2, exact: true },
      internacao_fora_municipio: { nonMissing: 4, numericCount: 0, integerCount: 0, nonNegativeCount: 0, positiveCount: 0, binary01Count: 0, distinctCount: 2, exact: true },
      distancia_km: { nonMissing: 4, numericCount: 4, integerCount: 4, nonNegativeCount: 4, positiveCount: 4, binary01Count: 0, distinctCount: 4, min: 12, max: 42, exact: true },
    },
  });

  const user = userEvent.setup();
  render(<AdvancedAnalysis testId="advanced-mixed" onSelectTest={vi.fn()} />);
  await user.upload(screen.getByLabelText(/selecionar arquivo de dados/i), new File(['obito,hospital,internacao_fora_municipio,distancia_km\n0,H1,Sim,12'], 'multinivel.csv'));

  await user.click(within(await screen.findByRole('radiogroup', { name: 'Papel de internacao_fora_municipio' })).getByRole('radio', { name: 'Exposição' }));
  expect(screen.queryByRole('radiogroup', { name: 'Tipo' })).not.toBeInTheDocument();
  expect(screen.queryByRole('textbox', { name: /limites de faixas numéricas/i })).not.toBeInTheDocument();
  expect(screen.getByLabelText('Categoria de referência')).toBeVisible();
});

it('desabilita log natural (ln) quando a coluna possui valores menores ou iguais a zero', async () => {
  vi.mocked(openDataset).mockResolvedValueOnce({
    name: 'zeros.csv',
    rowsTotal: 3,
    emptyRows: 0,
    fingerprint: 'f'.repeat(64),
    previewRows: [
      ['0', '0', '5'],
      ['10', '1', '12'],
      ['25', '2', '30'],
    ],
    columns: [
      { name: 'desfecho_zero', kind: 'numeric', missing: 0 },
      { name: 'preditor_zero', kind: 'numeric', missing: 0 },
      { name: 'preditor_positivo', kind: 'numeric', missing: 0 },
    ],
    columnStats: {
      desfecho_zero: { nonMissing: 3, numericCount: 3, integerCount: 3, nonNegativeCount: 3, positiveCount: 2, binary01Count: 1, distinctCount: 3, min: 0, max: 25, exact: true },
      preditor_zero: { nonMissing: 3, numericCount: 3, integerCount: 3, nonNegativeCount: 3, positiveCount: 2, binary01Count: 2, distinctCount: 3, min: 0, max: 2, exact: true },
      preditor_positivo: { nonMissing: 3, numericCount: 3, integerCount: 3, nonNegativeCount: 3, positiveCount: 3, binary01Count: 0, distinctCount: 3, min: 5, max: 30, exact: true },
    },
  });

  const user = userEvent.setup();
  render(<AdvancedAnalysis testId="advanced-linear" onSelectTest={vi.fn()} />);
  await user.upload(screen.getByLabelText(/selecionar arquivo de dados/i), new File(['desfecho_zero,preditor_zero,preditor_positivo\n0,0,5'], 'zeros.csv'));

  await chooseOption(user, await screen.findByLabelText('Desfecho'), 'desfecho_zero');
  expect(screen.getByRole('checkbox', { name: /log natural do desfecho/i })).toBeDisabled();

  await user.click(within(screen.getByRole('radiogroup', { name: 'Papel de preditor_zero' })).getByRole('radio', { name: 'Exposição' }));
  await user.click(within(screen.getByRole('radiogroup', { name: 'Papel de preditor_positivo' })).getByRole('radio', { name: 'Ajuste' }));

  const lnCheckboxes = screen.getAllByRole('checkbox', { name: /aplicar log natural/i });
  expect(lnCheckboxes[0]).toBeDisabled();
  expect(lnCheckboxes[1]).toBeEnabled();
});

it('preserva a base carregada ao navegar para um módulo avançado irmão da mesma família', async () => {
  const user = userEvent.setup();
  const view = render(<StrictMode><AdvancedAnalysis testId="advanced-poisson" onSelectTest={vi.fn()} /></StrictMode>);
  await user.upload(screen.getByLabelText(/selecionar arquivo de dados/i), new File(['desfecho,exposição\n0,0\n1,1'], 'dados.csv'));
  expect(await screen.findByLabelText('Desfecho')).toBeVisible();
  expect(screen.queryByRole('button', { name: /rodar análise/i })).not.toBeInTheDocument();

  view.rerender(<StrictMode><AdvancedAnalysis testId="advanced-panel" onSelectTest={vi.fn()} /></StrictMode>);
  expect(await screen.findByLabelText('Primeiro efeito fixo')).toBeVisible();
  expect(screen.getByRole('button', { name: 'Analisar dados' })).toBeDisabled();
});

it('carrega o exemplo sem exibir badge de exemplo com dados simulados', async () => {
  const user = userEvent.setup();
  render(<AdvancedAnalysis testId="advanced-logistic" onSelectTest={vi.fn()} />);
  await user.click(screen.getByRole('button', { name: 'Usar exemplo' }));
  await waitFor(() => {
    expect(screen.getByLabelText('Desfecho')).toBeVisible();
  });
  expect(screen.queryByText(/exemplo com dados simulados/i)).not.toBeInTheDocument();
});

it('exibe Revise as colunas antes de analisar sem duplicar Analisar dados e valida mudanças de tipo ou inclusão', async () => {
  const user = userEvent.setup();
  render(<AdvancedAnalysis testId="advanced-poisson" onSelectTest={vi.fn()} />);
  await user.upload(screen.getByLabelText(/selecionar arquivo de dados/i), new File(['desfecho,exposição\n0,0\n1,1'], 'dados.csv'));

  expect(await screen.findByRole('heading', { name: 'Revise as colunas antes de analisar' })).toBeVisible();
  expect(screen.getAllByRole('button', { name: 'Analisar dados' })).toHaveLength(1);
  expect(screen.getByRole('listbox', { name: 'Tipo da coluna desfecho' })).toBeVisible();

  await chooseOption(user, screen.getByLabelText('Desfecho'), 'desfecho');
  await user.click(within(screen.getByRole('radiogroup', { name: 'Papel de exposição' })).getByRole('radio', { name: 'Exposição' }));
  expect(screen.getByRole('button', { name: 'Analisar dados' })).toBeEnabled();

  await user.click(screen.getByRole('button', { name: 'Destravar o tipo da coluna desfecho' }));
  await selectWheelOption(user, 'Tipo da coluna desfecho', 'Categórica');

  expect(screen.getByRole('alert')).toHaveTextContent(/não numérica/i);
  expect(screen.getByRole('button', { name: 'Analisar dados' })).toBeDisabled();

  await user.click(screen.getByRole('button', { name: 'Redefinir tipos das colunas' }));
  await waitFor(() => {
    expect(screen.getByRole('button', { name: 'Analisar dados' })).toBeEnabled();
  });

  await user.click(screen.getByRole('checkbox', { name: 'Incluir coluna exposição na análise' }));
  expect(within(screen.getByLabelText('Desfecho')).queryByRole('option', { name: 'exposição' })).not.toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Analisar dados' })).toBeDisabled();
});

it('acompanha renomeação de cabeçalhos no Moran com estado intermediário vazio e Ctrl+Z', async () => {
  const user = userEvent.setup();
  const moranProfile = {
    name: 'moran.csv',
    rowsTotal: 18,
    emptyRows: 0,
    fingerprint: 'c'.repeat(64),
    previewRows: [['SP', '55', '10'], ['RJ', '60', '14'], ['MG', '70', '18']],
    columns: [
      { name: 'uf', kind: 'categorical' as const, missing: 0 },
      { name: 'cobertura_aps', kind: 'numeric' as const, missing: 0 },
      { name: 'cirurgias', kind: 'numeric' as const, missing: 0 },
    ],
    columnStats: {
      uf: { nonMissing: 18, numericCount: 0, integerCount: 0, nonNegativeCount: 0, positiveCount: 0, binary01Count: 0, distinctCount: 18, exact: true },
      cobertura_aps: { nonMissing: 18, numericCount: 18, integerCount: 18, nonNegativeCount: 18, positiveCount: 18, binary01Count: 0, distinctCount: 15, min: 46, max: 90, exact: true },
      cirurgias: { nonMissing: 18, numericCount: 18, integerCount: 18, nonNegativeCount: 18, positiveCount: 18, binary01Count: 0, distinctCount: 15, min: 14, max: 55, exact: true },
    },
  };
  vi.mocked(openDataset).mockResolvedValueOnce(moranProfile);

  render(<AdvancedAnalysis testId="advanced-moran" onSelectTest={vi.fn()} />);
  await user.click(screen.getByRole('button', { name: 'Usar exemplo' }));
  expect(await screen.findByLabelText('Desfecho')).toHaveValue('cirurgias');
  expect(screen.getByLabelText('Identificador da unidade')).toHaveValue('uf');

  // Limpar o cabeçalho (estado intermediário inválido) e digitar novo nome.
  const ufInput = screen.getByLabelText('Nome da coluna 1');
  await user.clear(ufInput);
  expect(screen.getByRole('alert')).toHaveTextContent(/preencha o nome de todas as colunas/i);
  await user.type(ufInput, 'uf2');

  const outcomeInput = screen.getByLabelText('Nome da coluna 3');
  await user.clear(outcomeInput);
  await user.type(outcomeInput, 'taxa');

  expect(screen.getByLabelText('Identificador da unidade')).toHaveValue('uf2');
  expect(screen.getByLabelText('Desfecho')).toHaveValue('taxa');
  expect(screen.queryByText(/não foi encontrada na base atual/i)).not.toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Analisar dados' })).toBeEnabled();

  // Desfazer via Ctrl+Z (fora de input) mantém tabela e receita sincronizadas.
  screen.getByRole('button', { name: 'Analisar dados' }).focus();
  await user.keyboard('{Control>}z{/Control}');
  expect(screen.getByLabelText('Desfecho')).toHaveValue('tax');
});

it('acompanha renomeação de cabeçalhos em Cox (sobrevivência e exposição)', async () => {
  const user = userEvent.setup();
  const coxProfile = {
    name: 'cox.csv',
    rowsTotal: 4,
    emptyRows: 0,
    fingerprint: 'd'.repeat(64),
    previewRows: [['10', '1', 'A'], ['20', '0', 'B'], ['15', '1', 'A'], ['25', '0', 'B']],
    columns: [
      { name: 'tempo', kind: 'numeric' as const, missing: 0 },
      { name: 'evento', kind: 'numeric' as const, missing: 0 },
      { name: 'grupo', kind: 'categorical' as const, missing: 0 },
    ],
    columnStats: {
      tempo: { nonMissing: 4, numericCount: 4, integerCount: 4, nonNegativeCount: 4, positiveCount: 4, binary01Count: 0, distinctCount: 4, min: 10, max: 25, exact: true },
      evento: { nonMissing: 4, numericCount: 4, integerCount: 4, nonNegativeCount: 4, positiveCount: 2, binary01Count: 4, distinctCount: 2, min: 0, max: 1, exact: true },
      grupo: { nonMissing: 4, numericCount: 0, integerCount: 0, nonNegativeCount: 0, positiveCount: 0, binary01Count: 0, distinctCount: 2, exact: true },
    },
  };
  vi.mocked(openDataset).mockResolvedValueOnce(coxProfile);
  render(<AdvancedAnalysis testId="advanced-cox" onSelectTest={vi.fn()} />);
  await user.upload(
    screen.getByLabelText(/selecionar arquivo de dados/i),
    new File(['tempo,evento,grupo\n10,1,A\n20,0,B\n15,1,A\n25,0,B'], 'cox.csv'),
  );
  await chooseOption(user, await screen.findByLabelText('Indicador de evento (1) ou censura (0)'), 'evento');
  await chooseOption(user, screen.getByLabelText('Tempo de seguimento'), 'tempo');
  await user.type(screen.getByLabelText('Origem do seguimento'), 'alta');
  await chooseOption(user, screen.getByLabelText('Grupo para Kaplan–Meier e log-rank (opcional)'), 'grupo');
  await user.click(within(screen.getByRole('radiogroup', { name: 'Papel de grupo' })).getByRole('radio', { name: 'Exposição' }));
  expect(screen.getByRole('button', { name: 'Analisar dados' })).toBeEnabled();

  await user.clear(screen.getByLabelText('Nome da coluna 1'));
  await user.type(screen.getByLabelText('Nome da coluna 1'), 'dias');
  await user.clear(screen.getByLabelText('Nome da coluna 2'));
  await user.type(screen.getByLabelText('Nome da coluna 2'), 'ob');
  await user.clear(screen.getByLabelText('Nome da coluna 3'));
  await user.type(screen.getByLabelText('Nome da coluna 3'), 'grp');

  expect(screen.getByLabelText('Indicador de evento (1) ou censura (0)')).toHaveValue('ob');
  expect(screen.getByLabelText('Tempo de seguimento')).toHaveValue('dias');
  expect(screen.getByLabelText('Grupo para Kaplan–Meier e log-rank (opcional)')).toHaveValue('grp');
  expect(screen.getByRole('button', { name: 'Remover grp' })).toBeVisible();
  expect(screen.getByRole('button', { name: 'Analisar dados' })).toBeEnabled();
});

it('sincroniza colunas de defasagem no DLNM ao renomear títulos da tabela', async () => {
  const user = userEvent.setup();
  const dlnmProfile = {
    name: 'dlnm.csv',
    rowsTotal: 3,
    emptyRows: 0,
    fingerprint: 'e'.repeat(64),
    previewRows: [['3', '10', '12', '14'], ['5', '15', '18', '20'], ['4', '11', '13', '16']],
    columns: [
      { name: 'internacoes', kind: 'numeric' as const, missing: 0 },
      { name: 'pm25_lag0', kind: 'numeric' as const, missing: 0 },
      { name: 'pm25_lag1', kind: 'numeric' as const, missing: 0 },
      { name: 'pm25_lag2', kind: 'numeric' as const, missing: 0 },
    ],
    columnStats: {
      internacoes: { nonMissing: 3, numericCount: 3, integerCount: 3, nonNegativeCount: 3, positiveCount: 3, binary01Count: 0, distinctCount: 3, min: 3, max: 5, exact: true },
      pm25_lag0: { nonMissing: 3, numericCount: 3, integerCount: 3, nonNegativeCount: 3, positiveCount: 3, binary01Count: 0, distinctCount: 3, min: 10, max: 15, exact: true },
      pm25_lag1: { nonMissing: 3, numericCount: 3, integerCount: 3, nonNegativeCount: 3, positiveCount: 3, binary01Count: 0, distinctCount: 3, min: 12, max: 18, exact: true },
      pm25_lag2: { nonMissing: 3, numericCount: 3, integerCount: 3, nonNegativeCount: 3, positiveCount: 3, binary01Count: 0, distinctCount: 3, min: 14, max: 20, exact: true },
    },
  };
  vi.mocked(openDataset).mockResolvedValueOnce(dlnmProfile);

  render(<AdvancedAnalysis testId="advanced-dlnm" onSelectTest={vi.fn()} />);
  await user.upload(
    screen.getByLabelText(/selecionar arquivo de dados/i),
    new File(['internacoes,pm25_lag0,pm25_lag1,pm25_lag2\n3,10,12,14\n5,15,18,20\n4,11,13,16'], 'dlnm.csv'),
  );
  await chooseOption(user, await screen.findByLabelText('Desfecho'), 'internacoes');
  const lagInput = screen.getByRole('textbox', { name: 'Colunas da exposição, da defasagem 0 à última' });
  await user.type(lagInput, 'pm25_lag0; pm25_lag1; pm25_lag2');

  await user.clear(screen.getByLabelText('Nome da coluna 2'));
  await user.type(screen.getByLabelText('Nome da coluna 2'), 'lag_a');

  expect(lagInput).toHaveValue('lag_a; pm25_lag1; pm25_lag2');
  expect(screen.getByRole('button', { name: 'Analisar dados' })).toBeEnabled();
});
