import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, expect, it, vi } from 'vitest';
import { openDataset, preflightAnalysis } from '@/features/advanced-analysis/workerClient';
import type { AnalysisSource } from '@/features/advanced-analysis/workerProtocol';
import { EstatisticaPage } from '@/routes/estatistica/EstatisticaPage';
import { StatisticsSessionProvider } from '@/shared/session/StatisticsSessionProvider';
import { readOptions } from '@/test/selectMenu';
import { AdvancedTestRouter } from './AdvancedTestRouter';
import type { AdvancedHandoff, AdvancedTabStore } from './modules/types';

vi.mock('@/features/advanced-analysis/workerClient', () => ({
  openDataset: vi.fn(),
  preflightAnalysis: vi.fn(),
  joinDataset: vi.fn(),
  prepareEnvironment: vi.fn(),
  runAnalysis: vi.fn(),
}));

vi.mock('@/shared/charts/ChartCanvas', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/shared/charts/ChartCanvas')>()),
  ChartCanvas: ({ ariaLabel }: { ariaLabel: string }) => <div role="img" aria-label={ariaLabel} />,
}));

/** Perfil mínimo calculado do próprio CSV, como o worker faria. */
async function profileFrom(source: AnalysisSource) {
  const text = await source.file.text();
  const [header, ...lines] = text.trim().split(/\r?\n/);
  const names = header!.split(',').map((name) => name.replace(/^"|"$/g, ''));
  const rows = lines.map((line) => line.split(',').map((cell) => cell.replace(/^"|"$/g, '')));
  const columns = names.map((name, index) => ({
    name,
    kind: rows.every((row) => row[index] !== '' && Number.isFinite(Number(row[index]))) ? 'numeric' as const : 'categorical' as const,
    missing: 0,
  }));
  return {
    name: source.file.name,
    rowsTotal: rows.length,
    emptyRows: 0,
    fingerprint: text.length.toString(16).padStart(8, '0') + names.join('-'),
    previewRows: rows.slice(0, 5),
    columns,
    columnStats: Object.fromEntries(columns.map(({ name }, index) => {
      const values = rows.map((row) => Number(row[index]));
      return [name, {
        nonMissing: rows.length, numericCount: values.filter(Number.isFinite).length, integerCount: rows.length,
        nonNegativeCount: rows.length, positiveCount: rows.length, binary01Count: values.every((v) => v === 0 || v === 1) ? rows.length : 0,
        distinctCount: new Set(rows.map((row) => row[index])).size, min: 0, max: 1, exact: true,
      }];
    })),
  };
}

beforeEach(() => {
  vi.mocked(openDataset).mockReset().mockImplementation(async (source) => profileFrom(source));
  vi.mocked(preflightAnalysis).mockReset().mockResolvedValue(undefined);
});

function newStore(): AdvancedTabStore {
  return { tabs: new Map(), familyDatasets: new Map() };
}

function handoff(id: number, headers: string[], rows: string[][], signature: string): AdvancedHandoff {
  return { id, testId: 'advanced-mixed', table: { headers, rows }, signature };
}

async function outcomeOptions(user: ReturnType<typeof userEvent.setup>): Promise<string[]> {
  return (await readOptions(user, screen.getByLabelText('Desfecho'))).map(({ label }) => label);
}

it('marca a base vinda do modo básico e a mantém ao trocar entre cálculos da mesma família', async () => {
  const user = userEvent.setup();
  const store = newStore();
  const first = handoff(1, ['obito', 'idade'], [['1', '70'], ['0', '40']], 'tabela-a:0');
  const { rerender } = render(<AdvancedTestRouter testId="advanced-mixed" onSelectTest={vi.fn()} handoff={first} store={store} />);
  await screen.findByLabelText('Desfecho');
  await waitFor(() => expect(store.familyDatasets.get('logistica')?.originSignature).toBe('tabela-a:0'));

  // Multinível → GEE: a base acompanha a troca, sem nova leitura.
  rerender(<AdvancedTestRouter testId="advanced-gee" onSelectTest={vi.fn()} handoff={first} store={store} />);
  await waitFor(() => expect(document.querySelector('[data-active-advanced-test]')).toHaveAttribute('data-active-advanced-test', 'advanced-gee'));
  expect((await outcomeOptions(user)).join(' ')).toContain('obito');
  expect(openDataset).toHaveBeenCalledTimes(1);
  expect(store.familyDatasets.get('logistica')?.originSignature).toBe('tabela-a:0');
});

it('não restaura numa aba a base antiga quando a família já recebeu outra', async () => {
  const user = userEvent.setup();
  const store = newStore();
  const first = handoff(1, ['obito', 'idade'], [['1', '70'], ['0', '40']], 'tabela-a:0');
  const { rerender } = render(<AdvancedTestRouter testId="advanced-mixed" onSelectTest={vi.fn()} handoff={first} store={store} />);
  await screen.findByLabelText('Desfecho');
  rerender(<AdvancedTestRouter testId="advanced-gee" onSelectTest={vi.fn()} handoff={first} store={store} />);
  await waitFor(async () => expect((await outcomeOptions(user)).join(' ')).toContain('obito'));

  // De volta ao multinível, chega uma tabela nova do modo básico.
  rerender(<AdvancedTestRouter testId="advanced-mixed" onSelectTest={vi.fn()} handoff={first} store={store} />);
  const second = handoff(2, ['reinternacao', 'hospital'], [['1', 'A'], ['0', 'B']], 'tabela-b:0');
  rerender(<AdvancedTestRouter testId="advanced-mixed" onSelectTest={vi.fn()} handoff={second} store={store} />);
  await waitFor(async () => expect((await outcomeOptions(user)).join(' ')).toContain('reinternacao'));

  // A aba GEE guardava a tabela antiga; agora abre a mais recente da família.
  rerender(<AdvancedTestRouter testId="advanced-gee" onSelectTest={vi.fn()} handoff={second} store={store} />);
  await waitFor(() => expect(document.querySelector('[data-active-advanced-test]')).toHaveAttribute('data-active-advanced-test', 'advanced-gee'));
  await waitFor(async () => expect((await outcomeOptions(user)).join(' ')).toContain('reinternacao'));
  expect((await outcomeOptions(user)).join(' ')).not.toContain('obito');
});

it('alterna logística binária ⇄ multinível na página sem reimportar nem reabrir a base', async () => {
  const user = userEvent.setup();
  render(<MemoryRouter><StatisticsSessionProvider><EstatisticaPage /></StatisticsSessionProvider></MemoryRouter>);
  await user.click(screen.getByRole('button', { name: 'Regressão Logística' }));
  await user.click(screen.getByRole('button', { name: 'Usar exemplo' }));

  await user.click(within(await screen.findByRole('radiogroup', { name: 'Tipo de cálculo' })).getByRole('radio', { name: 'Multinível' }));
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  await screen.findByLabelText('Desfecho');
  expect((await outcomeOptions(user)).join(' ')).toContain('desfecho_binario');
  expect(openDataset).toHaveBeenCalledTimes(1);

  await user.click(within(screen.getByRole('radiogroup', { name: 'Tipo de cálculo' })).getByRole('radio', { name: 'Binária' }));
  expect(document.querySelector('[data-active-advanced-test]')).not.toBeInTheDocument();
  expect(screen.getByDisplayValue('desfecho_binario')).toBeInTheDocument();
  expect(screen.getByText(/Mostrando 12 de 12 linhas/)).toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Analisar dados' })).toBeInTheDocument();

  // Voltar ao multinível encontra a mesma base já aberta: nada é relido.
  await user.click(within(screen.getByRole('radiogroup', { name: 'Tipo de cálculo' })).getByRole('radio', { name: 'Multinível' }));
  await screen.findByLabelText('Desfecho');
  expect((await outcomeOptions(user)).join(' ')).toContain('desfecho_binario');
  expect(openDataset).toHaveBeenCalledTimes(1);
}, 20000);

it('depois de rodar a binária, avisa sobre os resultados e troca para multinível mantendo os dados', async () => {
  const user = userEvent.setup();
  render(<MemoryRouter><StatisticsSessionProvider><EstatisticaPage /></StatisticsSessionProvider></MemoryRouter>);
  await user.click(screen.getByRole('button', { name: 'Regressão Logística' }));
  await user.click(screen.getByRole('button', { name: 'Usar exemplo' }));
  await user.click(await screen.findByRole('button', { name: 'Analisar dados' }));
  await screen.findByText('O que isso significa?');

  await user.click(within(screen.getByRole('radiogroup', { name: 'Tipo de cálculo' })).getByRole('radio', { name: 'Multinível' }));
  const dialog = screen.getByRole('dialog');
  expect(dialog).toHaveTextContent('Os resultados calculados aqui podem não ser mantidos');
  expect(dialog).toHaveTextContent('Os dados importados continuam disponíveis');

  // Desistir mantém tudo como estava.
  await user.click(screen.getByRole('button', { name: 'Continuar aqui' }));
  expect(screen.getByText('O que isso significa?')).toBeInTheDocument();

  await user.click(within(screen.getByRole('radiogroup', { name: 'Tipo de cálculo' })).getByRole('radio', { name: 'Multinível' }));
  await user.click(screen.getByRole('button', { name: 'Trocar de análise' }));
  await screen.findByLabelText('Desfecho');
  expect((await outcomeOptions(user)).join(' ')).toContain('desfecho_binario');

  // Sem resultados no multinível, voltar é livre e a binária reencontra a base e o resultado.
  await user.click(within(screen.getByRole('radiogroup', { name: 'Tipo de cálculo' })).getByRole('radio', { name: 'Binária' }));
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  expect(screen.getByDisplayValue('desfecho_binario')).toBeInTheDocument();
  expect(await screen.findByText('O que isso significa?')).toBeInTheDocument();
}, 20000);
