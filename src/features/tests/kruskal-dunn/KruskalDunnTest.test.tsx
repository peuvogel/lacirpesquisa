import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { SessionProvider } from '@/shared/session/SessionProvider';
import { runToResultados } from '@/test/flowHelpers';
import { KruskalDunnTest } from './KruskalDunnTest';
import * as kruskalInterpretation from './kruskalInterpretation';
import { selectColumnType } from '@/test/columnTypeWheel';

const { ChartMock, destroySpy } = vi.hoisted(() => {
  const destroySpy = vi.fn();
  const ChartConstructorSpy = vi.fn().mockImplementation(function ChartConstructorMock() {
    return { destroy: destroySpy, update: vi.fn(), config: { options: {} }, data: {} };
  });
  const ChartMock = ChartConstructorSpy as unknown as typeof ChartConstructorSpy & {
    register: ReturnType<typeof vi.fn>;
  };
  ChartMock.register = vi.fn();
  return { ChartMock, destroySpy };
});

vi.mock('chart.js', () => ({
  Chart: ChartMock,
  BarController: {},
  LineController: {},
  ScatterController: {},
  LinearScale: {},
  LogarithmicScale: {},
  CategoryScale: {},
  PointElement: {},
  LineElement: {},
  BarElement: {},
  Legend: {},
  Title: {},
  Tooltip: {},
  Filler: {},
}));

function renderKruskal(onNavigateTest?: (testId: string) => void) {
  return render(
    <SessionProvider>
      <KruskalDunnTest onNavigateTest={onNavigateTest} />
    </SessionProvider>,
  );
}

describe('KruskalDunnTest', () => {
  beforeEach(() => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    ChartMock.mockClear();
    destroySpy.mockClear();
  });

  afterEach(() => {
    vi.useRealTimers();
  });


  it('runs exemplo flow through Resultados with interpretation and PNG export', async () => {
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
    renderKruskal();

    await user.click(screen.getByRole('button', { name: 'Usar exemplo' }));
    await vi.advanceTimersByTimeAsync(200);

    await runToResultados(user);

    expect(screen.getByText('O que isso significa?')).toBeInTheDocument();
    expect((await screen.findAllByRole('button', { name: 'Escolher gráficos' })).length).toBeGreaterThan(0);
    expect(screen.getByText('Comparações par a par')).toBeInTheDocument();
    expect(screen.getByRole('columnheader', { name: 'Contraste' })).toBeInTheDocument();
    expect(screen.getByRole('columnheader', { name: 'p ajustado' })).toBeInTheDocument();
    expect(screen.queryByText('Outras visualizações e personalização')).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Escolher gráficos' }));
    expect(screen.getByRole('checkbox', { name: 'Heatmap de comparações entre grupos' })).toBeInTheDocument();

    const prose = screen.getAllByText(/O teste de Kruskal-Wallis/i);
    expect(prose.length).toBeGreaterThan(0);
    prose.forEach((node) => {
      expect(node.textContent ?? '').not.toMatch(/<[^>]+>/);
    });
    expect(screen.queryByText(/Pergunta analisada:/i)).not.toBeInTheDocument();
  });

  it('shows assumption nudge strip with rank-alternative info', async () => {
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
    renderKruskal();

    await user.click(screen.getByRole('button', { name: 'Usar exemplo' }));
    await vi.advanceTimersByTimeAsync(200);

    await runToResultados(user);

    await waitFor(() => {
      expect(screen.getByText('Comparações par a par')).toBeInTheDocument();
    });

    // Os pressupostos agora moram no "i" ao lado do cabeçalho par a par.
    await user.click(screen.getByTestId('assumption-nudge-info'));
    expect(
      await screen.findByText(
        /Kruskal-Wallis compara grupos pelos postos \(ranks\), alternativa não paramétrica/i,
      ),
    ).toBeInTheDocument();
  });

  it('shows soft reset alert when column roles change after confirm', async () => {
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
    renderKruskal();

    await user.click(screen.getByRole('button', { name: 'Usar exemplo' }));
    await vi.advanceTimersByTimeAsync(200);

    await runToResultados(user);

    await selectColumnType(user, 'desfecho', 'categorica');

    expect(screen.getByText('Análise anterior invalidada.')).toBeInTheDocument();
  });

  it('keeps decimal alpha 0.1 for the interpretation and shows 10%', async () => {
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
    const interpretation = vi.spyOn(kruskalInterpretation, 'buildKruskalInterpretation');
    renderKruskal();
    await user.click(screen.getByRole('button', { name: 'Usar exemplo' }));
    await vi.advanceTimersByTimeAsync(200);
    await screen.findByRole('button', { name: 'Analisar dados' });

    await user.click(screen.getByRole('button', { name: /desbloquear/i }));
    await user.click(screen.getByRole('option', { name: '10,0' }));
    expect(screen.getByText(/10%/)).toBeInTheDocument();
    await runToResultados(user);

    expect(interpretation.mock.calls.at(-1)?.[1]).toBe(0.1);
  });
});
