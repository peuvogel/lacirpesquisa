import { useEffect } from 'react';
import { act, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, expect, it, vi } from 'vitest';
import type { AdvancedTabStore, FamilyDatasetSnapshot } from '@/features/tests/advanced/modules/types';
import { createTableDocument } from '@/shared/data-input/tableDocument';
import { StatisticsSessionProvider, useStatisticsSession, type SessionDataset } from '@/shared/session/StatisticsSessionProvider';
import { isLargeAnalysis } from '@/shared/session/analysisActivity';
import { EstatisticaPage } from './EstatisticaPage';

const mocks = vi.hoisted(() => ({
  hasResults: false,
  busy: false,
  store: undefined as AdvancedTabStore | undefined,
  /** Assinatura da tabela do básico recebida no último encaminhamento ao modo avançado. */
  lastSignature: undefined as string | undefined,
}));

vi.mock('@/features/tests/t-student/TStudentTest', async () => {
  const { useReportAnalysisActivity } = await import('@/shared/session/analysisActivity');
  return {
    TStudentTest: () => {
      useReportAnalysisActivity({ rows: 20_000, columns: 2, busy: mocks.busy, hasResults: mocks.hasResults });
      return <div>Teste t ativo</div>;
    },
  };
});
vi.mock('@/features/tests/correlacao/CorrelacaoTest', () => ({ CorrelacaoTest: () => <div>Correlação ativa</div> }));
vi.mock('@/features/tests/logistica/LogisticaTest', async () => {
  const { usePostDataControls } = await import('@/shared/flow/FlowSteps');
  return {
    LogisticaTest: () => <div><div>Logística binária ativa</div>{usePostDataControls()}</div>,
  };
});
vi.mock('@/features/tests/advanced/AdvancedTestRouter', async () => {
  const { usePostDataControls } = await import('@/shared/flow/FlowSteps');
  return {
    AdvancedTestRouter: ({ testId, handoff, store }: {
      testId?: string;
      handoff?: { testId: string; table?: { rows: string[][] }; signature?: string };
      store?: AdvancedTabStore;
    }) => {
      mocks.store = store;
      if (handoff?.signature) mocks.lastSignature = handoff.signature;
      const controls = usePostDataControls();
      if (!testId) return null;
      const pending = handoff && handoff.testId === testId ? `recebeu ${handoff.table?.rows.length ?? 0} linhas` : 'sem nova tabela';
      return <div><div data-testid="advanced">{testId} · {pending}</div>{controls}</div>;
    },
  };
});

const large: SessionDataset = { headers: ['x', 'y'], rows: Array.from({ length: 20_000 }, (_, i) => [String(i), String(i * 2)]), sourceLabel: 'sintetica.csv', confirmedAt: 10 };

function Seed() {
  const session = useStatisticsSession();
  useEffect(() => { session.setDataset(large); }, [session.setDataset]);
  return <><output data-testid="rows">{session.dataset?.rows.length ?? 0}</output><output data-testid="slots">{Object.keys(session.testSlots).length}</output></>;
}

function renderPage(activeTestId?: string) {
  return render(
    <MemoryRouter initialEntries={[{ pathname: '/', state: activeTestId ? { activeTestId } : null }]}>
      <StatisticsSessionProvider><Seed /><EstatisticaPage /></StatisticsSessionProvider>
    </MemoryRouter>,
  );
}

beforeEach(() => {
  mocks.hasResults = false;
  mocks.busy = false;
  mocks.store = undefined;
  mocks.lastSignature = undefined;
});

it('troca de teste com base grande sem aviso e sem descartar os dados importados', async () => {
  const user = userEvent.setup();
  renderPage();
  await waitFor(() => expect(screen.getByTestId('rows')).toHaveTextContent('20000'));
  await user.click(screen.getByRole('button', { name: /Correlação/i }));
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  expect(screen.getByText('Correlação ativa')).toBeInTheDocument();
  // A base do teste t foi arquivada no próprio slot, não descartada.
  expect(screen.getByTestId('slots')).toHaveTextContent('1');
  await user.click(screen.getByRole('button', { name: 't de Student' }));
  expect(screen.getByText('Teste t ativo')).toBeInTheDocument();
  expect(screen.getByTestId('rows')).toHaveTextContent('20000');
});

it('com resultados na tela, avisa que podem ser perdidos e mantém os dados ao trocar', async () => {
  mocks.hasResults = true;
  const user = userEvent.setup();
  renderPage();
  await waitFor(() => expect(screen.getByTestId('rows')).toHaveTextContent('20000'));

  await user.click(screen.getByRole('button', { name: /Correlação/i }));
  const dialog = screen.getByRole('dialog');
  expect(dialog).toHaveTextContent('Os resultados calculados aqui podem não ser mantidos');
  expect(dialog).toHaveTextContent('Os dados importados continuam disponíveis');
  expect(dialog).not.toHaveTextContent(/importar os dados novamente|descartad/i);

  await user.click(screen.getByRole('button', { name: 'Continuar aqui' }));
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  expect(screen.getByText('Teste t ativo')).toBeInTheDocument();

  await user.click(screen.getByRole('button', { name: /Correlação/i }));
  await user.click(screen.getByRole('button', { name: 'Trocar de análise' }));
  expect(screen.getByText('Correlação ativa')).toBeInTheDocument();
  await user.click(screen.getByRole('button', { name: 't de Student' }));
  expect(screen.getByTestId('rows')).toHaveTextContent('20000');
});

it('com processamento em andamento, avisa que ele será interrompido sem descartar a base', async () => {
  mocks.busy = true;
  const user = userEvent.setup();
  renderPage();
  await waitFor(() => expect(screen.getByTestId('rows')).toHaveTextContent('20000'));
  await user.click(screen.getByRole('button', { name: /Correlação/i }));
  expect(screen.getByRole('dialog')).toHaveTextContent('A análise em andamento será interrompida');
  await user.click(screen.getByRole('button', { name: 'Trocar de análise' }));
  expect(screen.getByText('Correlação ativa')).toBeInTheDocument();
  await user.click(screen.getByRole('button', { name: 't de Student' }));
  expect(screen.getByTestId('rows')).toHaveTextContent('20000');
});

it('alterna logística binária ⇄ multinível com base grande sem pedir nova importação', async () => {
  const user = userEvent.setup();
  renderPage('logistica');
  await waitFor(() => expect(screen.getByText('Logística binária ativa')).toBeInTheDocument());

  await user.click(screen.getByRole('radio', { name: /Multinível/ }));
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  expect(await screen.findByTestId('advanced')).toHaveTextContent('advanced-mixed · recebeu 20000 linhas');
  expect(screen.getByTestId('rows')).toHaveTextContent('20000');

  // O modo multinível abriu a mesma tabela do básico; o workbench marca a origem.
  expect(mocks.lastSignature).toBeTruthy();
  act(() => {
    mocks.store!.familyDatasets.set('logistica', {
      ...advancedFamilyDataset(),
      originSignature: mocks.lastSignature,
    });
  });

  await user.click(screen.getByRole('radio', { name: /Binária/ }));
  expect(screen.getByText('Logística binária ativa')).toBeInTheDocument();
  expect(screen.getByTestId('rows')).toHaveTextContent('20000');

  // Voltar ao multinível com a mesma tabela não a reabre (não zera configuração nem resultados).
  await user.click(screen.getByRole('radio', { name: /Multinível/ }));
  expect(await screen.findByTestId('advanced')).toHaveTextContent('advanced-mixed · sem nova tabela');
});

it('leva para a logística binária a base importada no modo multinível', async () => {
  const user = userEvent.setup();
  renderPage('logistica');
  await waitFor(() => expect(screen.getByText('Logística binária ativa')).toBeInTheDocument());
  await user.click(screen.getByRole('radio', { name: /Multinível/ }));
  await screen.findByTestId('advanced');

  // Nova base importada diretamente no modo multinível (sem origem no básico).
  const imported = createTableDocument(['obito', 'idade', 'hospital'], [['1', '70', 'A'], ['0', '40', 'B'], ['1', '65', 'A']], 'multinivel.csv');
  act(() => {
    mocks.store!.familyDatasets.set('logistica', { ...advancedFamilyDataset(), tableDoc: imported });
  });

  await user.click(screen.getByRole('radio', { name: /Binária/ }));
  expect(screen.getByText('Logística binária ativa')).toBeInTheDocument();
  await waitFor(() => expect(screen.getByTestId('rows')).toHaveTextContent(/^3$/));

  // A base agora é a mesma nos dois modos: voltar ao multinível não a reabre.
  await user.click(screen.getByRole('radio', { name: /Multinível/ }));
  expect(await screen.findByTestId('advanced')).toHaveTextContent('advanced-mixed · sem nova tabela');
});

it('usa limites de linhas, células e tamanho de arquivo para proteger bases grandes', () => {
  expect(isLargeAnalysis({ rows: 20_000, columns: 2 })).toBe(true);
  expect(isLargeAnalysis({ rows: 3000, columns: 60 })).toBe(true);
  expect(isLargeAnalysis({ rows: 12, columns: 2, bytes: 20 * 1024 * 1024 })).toBe(true);
  expect(isLargeAnalysis({ rows: 100, columns: 3 })).toBe(false);
});

function advancedFamilyDataset(): FamilyDatasetSnapshot {
  return {
    source: { file: new File(['obito,idade\n1,70'], 'multinivel.csv', { type: 'text/csv' }) },
    profile: { name: 'multinivel.csv', fingerprint: 'f'.repeat(64), rowsTotal: 1, columns: [] } as unknown as FamilyDatasetSnapshot['profile'],
    rawText: '',
    isExample: false,
  };
}
