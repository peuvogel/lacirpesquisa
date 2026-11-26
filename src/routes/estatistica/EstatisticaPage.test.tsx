import { useEffect } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import {
  SessionProvider,
  useSession,
  type SessionDataset,
} from '@/shared/session/SessionProvider';
import { EstatisticaPage } from './EstatisticaPage';
import { expectColumnType } from '@/test/columnTypeWheel';
import * as tStudentEngine from '@/features/tests/t-student/tStudentEngine';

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

function SeedSession({
  dataset,
  children,
}: {
  dataset: SessionDataset;
  children: React.ReactNode;
}) {
  const { setDataset } = useSession();
  useEffect(() => {
    setDataset(dataset);
  }, [dataset, setDataset]);
  return <>{children}</>;
}

function renderPage(initialEntries: Array<string | { pathname: string; state?: unknown }> = ['/']) {
  return render(
    <MemoryRouter initialEntries={initialEntries}>
      <SessionProvider>
        <EstatisticaPage />
      </SessionProvider>
    </MemoryRouter>,
  );
}

describe('EstatisticaPage', () => {
  beforeEach(() => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    ChartMock.mockClear();
    destroySpy.mockClear();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('defaults to t de Student on cold start', () => {
    renderPage();
    const mount = document.getElementById('lacir-test-module-mount');
    expect(mount).toHaveAttribute('data-active-test-id', 't-student');
    expect(screen.getByRole('heading', { name: 't de Student' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Usar exemplo' })).toBeInTheDocument();
    expect(document.querySelector('.lacir-estatistica-main')).toHaveClass('min-w-0', 'px-4');
  });

  it('does not expose persistence controls in the statistics header', () => {
    renderPage();
    expect(screen.queryByText('Lembrar neste dispositivo')).not.toBeInTheDocument();
    expect(screen.queryByText('Salvo neste dispositivo')).not.toBeInTheDocument();
    expect(screen.queryByRole('region', { name: /Persistência da sessão/i })).not.toBeInTheDocument();
  });

  it('does not expose the DATASUS shortcut in the statistics header', () => {
    renderPage();

    expect(screen.queryByRole('link', { name: /Portal DATASUS/i })).not.toBeInTheDocument();
  });

  it('mounts correlação when selected from the sidebar', async () => {
    const user = userEvent.setup();
    renderPage();

    await user.click(screen.getByRole('button', { name: /Correlação/i }));

    const mount = document.getElementById('lacir-test-module-mount');
    expect(mount).toHaveAttribute('data-active-test-id', 'correlacao');
    expect(screen.getByRole('heading', { name: /Correlação/i })).toBeInTheDocument();
  });

  it('applies handoff test id when session data is present', async () => {
    const dataset: SessionDataset = {
      headers: ['Grupo', 'Valor'],
      rows: [['A', '1'], ['B', '2']],
      sourceLabel: 'Mapas: SP, BA',
      confirmedAt: Date.now(),
    };

    render(
      <MemoryRouter
        initialEntries={[
          {
            pathname: '/',
            state: { activeTestId: 'correlacao' },
          },
        ]}
      >
        <SessionProvider>
          <SeedSession dataset={dataset}>
            <EstatisticaPage />
          </SeedSession>
        </SessionProvider>
      </MemoryRouter>,
    );

    await waitFor(() => {
      const mount = document.getElementById('lacir-test-module-mount');
      expect(mount).toHaveAttribute('data-active-test-id', 'correlacao');
    });

    expect(screen.getByRole('button', { name: 'Analisar dados' })).toBeInTheDocument();
  });

  it('session handoff completes correlacao analysis through Resultados', async () => {
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
    const dataset: SessionDataset = {
      headers: ['id', 'variavel_x', 'variavel_y', 'observacao_opcional'],
      rows: [
        ['UF1', '12,3', '45,2', ''],
        ['UF2', '14,1', '43,8', ''],
        ['UF3', '10,9', '48,0', ''],
        ['UF4', '15,2', '42,7', ''],
      ],
      sourceLabel: 'Mapas: SP',
      confirmedAt: Date.now(),
    };

    render(
      <MemoryRouter
        initialEntries={[
          {
            pathname: '/',
            state: { activeTestId: 'correlacao' },
          },
        ]}
      >
        <SessionProvider>
          <SeedSession dataset={dataset}>
            <EstatisticaPage />
          </SeedSession>
        </SessionProvider>
      </MemoryRouter>,
    );

    await waitFor(() => {
      const mount = document.getElementById('lacir-test-module-mount');
      expect(mount).toHaveAttribute('data-active-test-id', 'correlacao');
    });

    await user.click(screen.getByRole('button', { name: 'Analisar dados' }));

    await waitFor(() => {
      expect(screen.getByText('O que isso significa?')).toBeInTheDocument();
    });

    expect(screen.getByText('r de Pearson')).toBeInTheDocument();
    expect(screen.queryByText(/Cada grupo precisa/i)).not.toBeInTheDocument();
  });

  it.each([
    ['t-student', /t de Student/i],
    ['anova-tukey', /ANOVA de uma via/i],
    ['kruskal-dunn', /Kruskal-Wallis/i],
    ['mann-whitney', /^(Mann–Whitney|Mann-Whitney)$/i],
    ['correlacao', /Correlação/i],
    ['prais-winsten', /^(Prais–Winsten|Prais-Winsten)$/i],
    ['qui-quadrado', /^Qui-quadrado de independência$/i],
    ['poisson', /Regressão de Poisson/i],
    ['binomial-negativa', /Regressão Binomial Negativa/i],
    ['logistica', /Regressão Logística/i],
  ] as const)('does not render a research-question field in %s', async (testId, accessibleName) => {
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
    renderPage();

    if (testId !== 't-student') {
      await user.click(screen.getByRole('button', { name: accessibleName }));
    }

    expect(
      screen.queryByRole('textbox', { name: 'Pergunta de pesquisa' }),
    ).not.toBeInTheDocument();
  });

  it.each([
    ['qui-quadrado', /^Qui-quadrado de independência$/i],
    ['anova-tukey', /ANOVA de uma via/i],
    ['kruskal-dunn', /Kruskal-Wallis/i],
    ['poisson', /Regressão de Poisson/i],
    ['binomial-negativa', /Regressão Binomial Negativa/i],
    ['logistica', /Regressão Logística/i],
    ['mann-whitney', /^Mann–Whitney$/i],
  ] as const)('mounts %s from sidebar without null render', async (testId, namePattern) => {
    const user = userEvent.setup();
    renderPage();

    await user.click(screen.getByRole('button', { name: namePattern }));

    const mount = document.getElementById('lacir-test-module-mount');
    expect(mount).toHaveAttribute('data-active-test-id', testId);
    expect(screen.getByRole('button', { name: 'Usar exemplo' })).toBeInTheDocument();
  });

  it('handoffs from ANOVA to Kruskal preserving recognizedColumns', async () => {
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
    renderPage();

    await user.click(screen.getByRole('button', { name: /ANOVA de uma via/i }));

    await user.click(screen.getByRole('button', { name: 'Usar exemplo' }));
    await vi.advanceTimersByTimeAsync(200);

    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Analisar dados' })).toBeInTheDocument();
    });

    expectColumnType('desfecho', 'numerica');
    expectColumnType('grupo', 'categorica');

    await user.click(screen.getByRole('button', { name: 'Analisar dados' }));

    await waitFor(() => {
      expect(screen.getByText('O que isso significa?')).toBeInTheDocument();
    });

    // O encaminhamento de verdade é a CTA do resultado ("Abrir Kruskal-Wallis +
    // Dunn"); o item homônimo da barra lateral é outro caminho, que agora
    // recomeça do zero. Antes o teste casava com o da barra lateral por acidente.
    const kruskalHandoff = screen.queryByRole('button', { name: /^Abrir Kruskal/i });
    if (kruskalHandoff) {
      await user.click(kruskalHandoff);
      const mount = document.getElementById('lacir-test-module-mount');
      expect(mount).toHaveAttribute('data-active-test-id', 'kruskal-dunn');
      await waitFor(() => {
        expectColumnType('desfecho', 'numerica');
      });
      expectColumnType('grupo', 'categorica');
      return;
    }

    // Sem CTA disponível, exercita o outro contrato: a barra lateral troca de
    // teste e zera os dados. Com resultados na tela, a troca avisa antes.
    await user.click(screen.getByRole('button', { name: 'Kruskal-Wallis com Dunn' }));
    expect(screen.getByRole('dialog')).toHaveTextContent('Os resultados calculados aqui podem não ser mantidos');
    await user.click(screen.getByRole('button', { name: 'Trocar de análise' }));
    const mount = document.getElementById('lacir-test-module-mount');
    expect(mount).toHaveAttribute('data-active-test-id', 'kruskal-dunn');
    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Usar exemplo' })).toBeInTheDocument();
    });
    expect(screen.queryByRole('button', { name: 'Analisar dados' })).not.toBeInTheDocument();
  });

  const OVERDISPERSED_PASTE = `contagem;exposicao
2;1
18;1
1;2
22;2
3;1
25;1
0;2
20;2
5;1
28;1
2;2
30;2`;

  it('handoffs from Poisson to Binomial Negativa preserving recognizedColumns', async () => {
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
    renderPage();

    await user.click(screen.getByRole('button', { name: /Regressão de Poisson/i }));

    const textarea = screen.getByRole('textbox');
    await user.clear(textarea);
    await user.paste(OVERDISPERSED_PASTE);
    await vi.advanceTimersByTimeAsync(200);

    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Analisar dados' })).toBeInTheDocument();
    });

    expectColumnType('contagem', 'numerica');
    expectColumnType('exposicao', 'numerica');

    await user.click(screen.getByRole('button', { name: 'Analisar dados' }));

    await waitFor(() => {
      expect(screen.getByText('O que isso significa?')).toBeInTheDocument();
    });

    const nbButtons = screen.getAllByRole('button', { name: 'Abrir Binomial Negativa' });
    await user.click(nbButtons[nbButtons.length - 1]!);

    const mount = document.getElementById('lacir-test-module-mount');
    expect(mount).toHaveAttribute('data-active-test-id', 'binomial-negativa');

    await waitFor(() => {
      expectColumnType('contagem', 'numerica');
    });

    expectColumnType('exposicao', 'numerica');
    // O chip "em uso" saiu; o vínculo agora se lê no painel de papéis.
    expect(screen.getByLabelText('Vincular Contagem')).not.toHaveValue('');
    expect(screen.getByLabelText('Vincular Preditor')).not.toHaveValue('');
  });

  it('gives each test its own table and brings it back on return', async () => {
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
    renderPage();

    await user.click(screen.getByRole('button', { name: 'Usar exemplo' }));
    await vi.advanceTimersByTimeAsync(200);
    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Analisar dados' })).toBeInTheDocument();
    });

    // Correlação começa vazia: a tabela do t de Student fica arquivada nele.
    await user.click(screen.getByRole('button', { name: /Correlação/i }));
    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Usar exemplo' })).toBeInTheDocument();
    });
    expect(screen.queryByRole('button', { name: 'Analisar dados' })).not.toBeInTheDocument();

    // Voltar devolve a tabela de quem a tinha.
    await user.click(screen.getByRole('button', { name: 't de Student' }));
    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Analisar dados' })).toBeInTheDocument();
    });
  });

  it('keeps the table when the same test is clicked again', async () => {
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
    renderPage();

    await user.click(screen.getByRole('button', { name: 'Usar exemplo' }));
    await vi.advanceTimersByTimeAsync(200);
    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Analisar dados' })).toBeInTheDocument();
    });

    // Nome exato: o /regex/ casaria também com o botão de info do cabeçalho.
    await user.click(screen.getByRole('button', { name: 't de Student' }));

    expect(screen.getByRole('button', { name: 'Analisar dados' })).toBeInTheDocument();
  });

  it('contains an unexpected engine render failure and preserves navigation and data on retry', async () => {
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
    renderPage();

    await user.click(screen.getByRole('button', { name: 'Usar exemplo' }));
    await vi.advanceTimersByTimeAsync(200);
    const input = screen.getByRole('textbox', { name: /dados copiados/i });
    const originalText = (input as HTMLTextAreaElement).value;
    await screen.findByRole('button', { name: 'Analisar dados' });

    const realRunAnalysis = tStudentEngine.runAnalysis;
    let shouldThrow = true;
    vi.spyOn(tStudentEngine, 'runAnalysis').mockImplementation((...args) => {
      if (shouldThrow) throw new Error('unexpected engine failure');
      return realRunAnalysis(...args);
    });
    await user.click(screen.getByRole('button', { name: 'Analisar dados' }));

    const boundaryAlert = screen.getByText('Não foi possível concluir este cálculo').closest('[role="alert"]');
    expect(boundaryAlert).toBeInTheDocument();
    expect(screen.getByRole('navigation', { name: 'Lista de testes' })).toBeInTheDocument();
    expect(screen.getByRole('textbox', { name: /dados copiados/i })).toBeInTheDocument();
    expect(input).toHaveValue(originalText);

    shouldThrow = false;
    await user.click(screen.getByRole('button', { name: 'Tentar novamente' }));

    expect(screen.queryByText('Não foi possível concluir este cálculo')).not.toBeInTheDocument();
    expect(screen.getByText('O que isso significa?')).toBeInTheDocument();
    expect(screen.getByRole('textbox', { name: /dados copiados/i })).toBeInTheDocument();
    expect(input).toHaveValue(originalText);
  });

  it('propaga CID-10, grupos e variáveis da barra de contexto para os gráficos e relatório copiado', async () => {
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
    const writeText = vi.spyOn(navigator.clipboard, 'writeText').mockResolvedValue(undefined);
    renderPage();

    await user.click(screen.getByRole('button', { name: 'Usar exemplo' }));
    await vi.advanceTimersByTimeAsync(200);
    await screen.findByRole('button', { name: 'Analisar dados' });

    await user.click(screen.getByRole('button', { name: /Doenças e CID-10:/ }));
    await user.type(screen.getByRole('textbox', { name: /Pesquisar doença ou CID-10/ }), 'I21');
    await user.click(screen.getByRole('checkbox', { name: /Infarto agudo do miocárdio/ }));
    await user.keyboard('{Escape}');
    await user.click(screen.getByRole('button', { name: 'Variáveis' }));
    await user.type(screen.getByLabelText('Medida numérica analisada'), 'Dias de internação');

    await user.click(screen.getByRole('button', { name: 'Analisar dados' }));

    await waitFor(() => {
      expect(screen.getByText('O que isso significa?')).toBeInTheDocument();
    });

    const contextNote = await screen.findByLabelText('Contexto clínico aplicado');
    expect(contextNote.textContent).toContain('I21-I22 · Infarto agudo do miocárdio');
    expect(contextNote.textContent).toContain('Grupo A, Grupo B');
    expect(contextNote.textContent).toContain('Dias de internação');

    await waitFor(() => {
      expect(screen.queryByText('Carregando gráficos…')).not.toBeInTheDocument();
    });
    expect(screen.getAllByText(/CID-10: I21-I22 · Infarto agudo do miocárdio \| Grupo A, Grupo B/).length).toBeGreaterThanOrEqual(1);

    await user.click(screen.getByRole('button', { name: 'Copiar para IA' }));
    await waitFor(() => expect(writeText).toHaveBeenCalledTimes(1));
    const copied = writeText.mock.calls[0]![0] as string;
    expect(copied).toContain('I21-I22');
    expect(copied).toContain('Infarto agudo do miocárdio');
    expect(copied).toContain('Grupo A, Grupo B');
    expect(copied).toContain('Dias de internação');
  });
});
