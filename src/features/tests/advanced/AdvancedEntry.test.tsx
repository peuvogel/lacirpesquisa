import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { expect, it } from 'vitest';
import { StatisticsSessionProvider } from '@/shared/session/StatisticsSessionProvider';
import { EstatisticaPage } from '@/routes/estatistica/EstatisticaPage';

function renderPage() {
  return render(<MemoryRouter><StatisticsSessionProvider><EstatisticaPage /></StatisticsSessionProvider></MemoryRouter>);
}

it('mantém uma entrada por família e abre GEE dentro da regressão logística', async () => {
  const user = userEvent.setup();
  renderPage();
  const sidebar = screen.getByRole('complementary', { name: 'Testes disponíveis' });
  for (const name of ['Logística ajustada', 'Logística GEE', 'Logística multinível', 'Kruskal–Wallis por grupos',
    'Mann–Whitney por grupos', 'Poisson ajustada', 'Poisson de painel (PPML)', 'Fisher exato (2 × 2)']) {
    expect(within(sidebar).queryByRole('button', { name })).not.toBeInTheDocument();
  }
  expect(within(sidebar).queryByRole('heading', { name: 'Análise avançada' })).not.toBeInTheDocument();

  for (const [category, tests] of [
    ['Comparação de médias', ['t de Student', 'Mann–Whitney', 'ANOVA de uma via com Tukey', 'Kruskal-Wallis com Dunn']],
    ['Frequências e proporções', ['Qui-quadrado de independência', 'Resumo por grupo e taxas']],
    ['Associação', ['Correlação de Pearson / Spearman', 'LOESS e bootstrap']],
    ['Séries temporais', ['Prais-Winsten', 'Série temporal interrompida', 'Defasagens não lineares (DLNM)']],
    ['Regressões e GLM', ['Regressão de Poisson', 'Regressão Binomial Negativa', 'Regressão Logística', 'Regressão linear']],
    ['Sobrevivência', ['Kaplan–Meier, log-rank e Cox']],
    ['Espacial e desigualdade', ['Gini, HHI e Lorenz', 'Moran global e local']],
    ['Inferência causal', ['Pareamento por propensão']],
  ] as const) {
    const section = within(sidebar).getByRole('region', { name: category });
    expect(within(section).getByRole('heading', { name: category })).toBeVisible();
    for (const label of tests) {
      expect(within(section).getByRole('button', { name: label })).toBeVisible();
    }
  }

  await user.click(within(sidebar).getByRole('button', { name: 'Kaplan–Meier, log-rank e Cox' }));
  expect(await screen.findByRole('heading', { name: 'Kaplan–Meier, log-rank e Cox' })).toBeVisible();
  expect(within(sidebar).getByRole('button', { name: 'Kaplan–Meier, log-rank e Cox' })).toHaveAttribute('aria-current', 'true');

  await user.click(within(sidebar).getByRole('button', { name: 'Regressão Logística' }));
  expect(screen.queryByRole('radiogroup', { name: 'Tipo de cálculo' })).not.toBeInTheDocument();
  await user.click(screen.getByRole('button', { name: 'Usar exemplo' }));
  const calcGroup = await screen.findByRole('radiogroup', { name: 'Tipo de cálculo' });
  expect(screen.getAllByRole('table').every((table) => Boolean(table.compareDocumentPosition(calcGroup) & Node.DOCUMENT_POSITION_FOLLOWING))).toBe(true);
  await user.click(within(calcGroup).getByRole('radio', { name: 'GEE' }));
  await waitFor(() => expect(document.querySelector('[data-active-advanced-test]')).toHaveAttribute('data-active-advanced-test', 'advanced-gee'), { timeout: 4000 });
  expect(screen.getByRole('heading', { name: 'Regressão Logística' })).toBeVisible();
  expect(within(sidebar).getByRole('button', { name: 'Regressão Logística' })).toHaveAttribute('aria-current', 'true');
  // "Tipo de cálculo" fica desabilitado enquanto o GEE carrega; em máquina lenta (CI) o clique cairia nesse intervalo.
  const binaria = within(screen.getByRole('radiogroup', { name: 'Tipo de cálculo' })).getByRole('radio', { name: 'Binária' });
  await waitFor(() => expect(binaria).toBeEnabled(), { timeout: 4000 });
  await user.click(binaria);
  await waitFor(() => expect(document.querySelector('[data-active-advanced-test]')).not.toBeInTheDocument(), { timeout: 4000 });
}, 15000);

it('oferece painel na mesma aba Poisson e Fisher na mesma aba de contingência após carregar dados', async () => {
  const user = userEvent.setup();
  renderPage();
  await user.click(screen.getByRole('button', { name: 'Regressão de Poisson' }));
  expect(screen.queryByRole('radiogroup', { name: 'Tipo de cálculo' })).not.toBeInTheDocument();
  await user.click(screen.getByRole('button', { name: 'Usar exemplo' }));
  const poissonCalc = await screen.findByRole('radiogroup', { name: 'Tipo de cálculo' });
  expect(screen.getAllByRole('table').every((table) => Boolean(table.compareDocumentPosition(poissonCalc) & Node.DOCUMENT_POSITION_FOLLOWING))).toBe(true);
  await user.click(within(poissonCalc).getByRole('radio', { name: 'Efeitos fixos de painel (PPML)' }));
  await waitFor(() => expect(document.querySelector('[data-active-advanced-test]')).toHaveAttribute('data-active-advanced-test', 'advanced-panel'), { timeout: 4000 });
  await user.click(screen.getByRole('button', { name: 'Qui-quadrado de independência' }));
  expect(screen.queryByRole('radiogroup', { name: 'Tipo de cálculo' })).not.toBeInTheDocument();
  await user.click(screen.getByRole('button', { name: 'Usar exemplo' }));
  const chiCalc = await screen.findByRole('radiogroup', { name: 'Tipo de cálculo' });
  expect(screen.getAllByRole('table').every((table) => Boolean(table.compareDocumentPosition(chiCalc) & Node.DOCUMENT_POSITION_FOLLOWING))).toBe(true);
  await user.click(within(chiCalc).getByRole('radio', { name: 'Exato de Fisher (2 × 2)' }));
  await waitFor(() => expect(document.querySelector('[data-active-advanced-test]')).toHaveAttribute('data-active-advanced-test', 'advanced-fisher'), { timeout: 4000 });
}, 15000);

it('exibe variações avançadas nas famílias de Kruskal–Wallis, Mann–Whitney e Qui-quadrado sem poluir a barra lateral', async () => {
  const user = userEvent.setup();
  renderPage();

  await user.click(screen.getByRole('button', { name: 'Kruskal-Wallis com Dunn' }));
  expect(screen.queryByRole('radiogroup', { name: 'Tipo de cálculo' })).not.toBeInTheDocument();
  await user.click(screen.getByRole('button', { name: 'Usar exemplo' }));
  const kruskalCalc = await screen.findByRole('radiogroup', { name: 'Tipo de cálculo' });
  expect(screen.getAllByRole('table').every((table) => Boolean(table.compareDocumentPosition(kruskalCalc) & Node.DOCUMENT_POSITION_FOLLOWING))).toBe(true);
  await user.click(within(kruskalCalc).getByRole('radio', { name: 'Kruskal–Wallis por grupos (filtros e gráficos)' }));
  await waitFor(() => expect(document.querySelector('[data-active-advanced-test]')).toHaveAttribute('data-active-advanced-test', 'advanced-kruskal'), { timeout: 4000 });

  await user.click(screen.getByRole('button', { name: 'Mann–Whitney' }));
  expect(screen.queryByRole('radiogroup', { name: 'Tipo de cálculo' })).not.toBeInTheDocument();
  await user.click(screen.getByRole('button', { name: 'Usar exemplo' }));
  const mwCalc = await screen.findByRole('radiogroup', { name: 'Tipo de cálculo' });
  expect(screen.getAllByRole('table').every((table) => Boolean(table.compareDocumentPosition(mwCalc) & Node.DOCUMENT_POSITION_FOLLOWING))).toBe(true);
  await user.click(within(mwCalc).getByRole('radio', { name: 'Mann–Whitney por grupos (método e filtros)' }));
  await waitFor(() => expect(document.querySelector('[data-active-advanced-test]')).toHaveAttribute('data-active-advanced-test', 'advanced-mann-whitney'), { timeout: 4000 });

  await user.click(screen.getByRole('button', { name: 'Qui-quadrado de independência' }));
  expect(screen.queryByRole('radiogroup', { name: 'Tipo de cálculo' })).not.toBeInTheDocument();
  await user.click(screen.getByRole('button', { name: 'Usar exemplo' }));
  const chiGroupCalc = await screen.findByRole('radiogroup', { name: 'Tipo de cálculo' });
  expect(screen.getAllByRole('table').every((table) => Boolean(table.compareDocumentPosition(chiGroupCalc) & Node.DOCUMENT_POSITION_FOLLOWING))).toBe(true);
  await user.click(within(chiGroupCalc).getByRole('radio', { name: 'Qui-quadrado por grupos (com filtros)' }));
  await waitFor(() => expect(document.querySelector('[data-active-advanced-test]')).toHaveAttribute('data-active-advanced-test', 'advanced-chi-square'), { timeout: 4000 });
}, 15000);
