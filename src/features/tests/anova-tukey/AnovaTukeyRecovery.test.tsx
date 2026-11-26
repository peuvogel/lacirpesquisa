import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { SessionProvider } from '@/shared/session/SessionProvider';
import { runToResultados } from '@/test/flowHelpers';
import { AnovaTukeyTest } from './AnovaTukeyTest';

vi.mock('chart.js', () => {
  const Chart = vi.fn().mockImplementation(function ChartMock() { return { destroy: vi.fn(), update: vi.fn(), config: { options: {} }, data: {} }; });
  Object.assign(Chart, { register: vi.fn() });
  return { Chart, BarController: {}, LineController: {}, ScatterController: {}, LinearScale: {}, LogarithmicScale: {}, CategoryScale: {},
    PointElement: {}, LineElement: {}, BarElement: {}, Legend: {}, Title: {}, Tooltip: {}, Filler: {} };
});

const falhar = vi.hoisted(() => ({ agora: false }));
vi.mock('./anovaInterpretation', async (original) => {
  const real = await original<typeof import('./anovaInterpretation')>();
  return { ...real, buildAnovaInterpretation: (...args: Parameters<typeof real.buildAnovaInterpretation>) => {
    if (falhar.agora) throw new Error('falha simulada');
    return real.buildAnovaInterpretation(...args);
  } };
});

describe('ANOVA: um cálculo que falhou não deixa o teste travado', () => {
  beforeEach(() => { vi.useFakeTimers({ shouldAdvanceTime: true }); });
  afterEach(() => { vi.useRealTimers(); vi.restoreAllMocks(); });

  it('depois do erro, apagar a tabela e rodar de novo mostra os resultados', async () => {
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
    render(<SessionProvider><AnovaTukeyTest /></SessionProvider>);
    falhar.agora = true;
    await user.click(screen.getByRole('button', { name: 'Usar exemplo' }));
    await vi.advanceTimersByTimeAsync(200);
    await runToResultados(user);
    expect(await screen.findByText('Não foi possível concluir este cálculo')).toBeInTheDocument();
    falhar.agora = false;

    await user.click(screen.getByRole('button', { name: 'Apagar' }));
    const confirmar = screen.queryByRole('button', { name: /Sim|Confirmar|Apagar tabela|Limpar/ });
    if (confirmar) await user.click(confirmar);
    await user.click(screen.getByRole('button', { name: 'Usar exemplo' }));
    await vi.advanceTimersByTimeAsync(200);
    await runToResultados(user);
    expect(screen.queryByText('Não foi possível concluir este cálculo')).not.toBeInTheDocument();
    expect(await screen.findByText('Comparações par a par')).toBeInTheDocument();
  });
});

describe('ANOVA: os dois "Limpar tabela" apagam de verdade e deixam rodar de novo', () => {
  beforeEach(() => { vi.useFakeTimers({ shouldAdvanceTime: true }); });
  afterEach(() => { vi.useRealTimers(); });

  async function carregarERodar(user: ReturnType<typeof userEvent.setup>) {
    await user.click(screen.getByRole('button', { name: 'Usar exemplo' }));
    await vi.advanceTimersByTimeAsync(200);
    return runToResultados(user);
  }

  it('o dos resultados: uma confirmação só, volta para Dados e aceita outro cálculo', async () => {
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
    render(<SessionProvider><AnovaTukeyTest /></SessionProvider>);
    const resultados = await carregarERodar(user);
    await user.click(within(resultados).getByRole('button', { name: 'Limpar tabela' }));
    await user.click(await screen.findByRole('button', { name: 'Sim, limpar' }));
    await vi.advanceTimersByTimeAsync(50);
    expect(screen.queryByRole('button', { name: 'Descartar alterações' })).not.toBeInTheDocument();
    expect(screen.queryByRole('region', { name: 'Resultados' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Analisar dados' })).not.toBeInTheDocument();
    await carregarERodar(user);
    expect(await screen.findByText('Comparações par a par')).toBeInTheDocument();
  });

  it('o do painel de configuração (embaixo de "Analisar dados"): apaga a tabela em vez de só desfazer a confirmação', async () => {
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
    render(<SessionProvider><AnovaTukeyTest /></SessionProvider>);
    await carregarERodar(user);
    const botoes = screen.getAllByRole('button', { name: 'Limpar tabela' });
    const doPainel = botoes.find((b) => !b.closest('section[aria-label="Resultados"]'))!;
    await user.click(doPainel);
    const descartar = screen.queryByRole('button', { name: 'Descartar alterações' });
    if (descartar) await user.click(descartar);
    await vi.advanceTimersByTimeAsync(50);
    expect(screen.queryByRole('button', { name: 'Analisar dados' })).not.toBeInTheDocument();
    expect(screen.queryByRole('region', { name: 'Resultados' })).not.toBeInTheDocument();
    await carregarERodar(user);
    expect(await screen.findByText('Comparações par a par')).toBeInTheDocument();
  });
});
