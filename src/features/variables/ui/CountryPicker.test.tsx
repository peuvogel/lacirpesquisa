import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { describe, expect, it } from 'vitest';
import { indexCatalog, loadVariableCatalog, type CatalogIndex } from '../catalog';
import { CountryPicker } from './CountryPicker';

function Picker({ index, initial = [], paisesIniciais = [] }: { index: CatalogIndex; initial?: string[]; paisesIniciais?: string[] }) {
  const [selected, setSelected] = useState(initial);
  const [paises, setPaises] = useState(paisesIniciais);
  return <CountryPicker paises={paises} onChange={setPaises} index={index} selected={selected} onSelectedChange={setSelected} />;
}

describe('países e mundo (passo 2)', () => {
  it('as variáveis internacionais são o contexto do país, sem desfechos de doença (que ficam no passo 1)', async () => {
    const user = userEvent.setup();
    render(<Picker index={indexCatalog(await loadVariableCatalog())} />);
    expect(screen.queryByRole('button', { name: /Causas de morte por CID-10/ })).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: /^Variáveis internacionais/ }));
    const caixa = within(await screen.findByRole('dialog', { name: 'Variáveis internacionais' }));
    const temas = caixa.getAllByRole('checkbox').map((c) => c.textContent?.replace(/\d+$/, ''));
    expect(temas).toEqual(['Todos', 'População (OMS)', 'Desenvolvimento e gasto em saúde (PNUD, Banco Mundial)', 'Tabagismo (OMS)', 'Violência, suicídio e trânsito (OMS, UNODC)', 'Amianto (IBAS)']);
    expect(caixa.queryByRole('checkbox', { name: /Tuberculose/ })).not.toBeInTheDocument();
    expect(caixa.queryByRole('checkbox', { name: /Mortalidade \(OMS/ })).not.toBeInTheDocument();
    await user.click(caixa.getByRole('checkbox', { name: /^Desenvolvimento e gasto em saúde/ }));
    await user.keyboard('{Escape}');
    const escolhidas = within(screen.getByLabelText('Variáveis internacionais escolhidas'));
    expect(escolhidas.getByRole('button', { name: 'Remover Índice de Desenvolvimento Humano' })).toBeInTheDocument();
  });

  it('mostra no máximo 6 países e o resto no "+N", com dica rolável que deixa tirar um país', async () => {
    const user = userEvent.setup();
    const paises = ['ARG', 'CHL', 'URY', 'PRY', 'BOL', 'PER', 'COL', 'ECU', 'VEN'];
    render(<Picker index={indexCatalog(await loadVariableCatalog())} paisesIniciais={paises} />);
    const linha = within(screen.getByLabelText('Países escolhidos'));
    expect(linha.getAllByRole('button', { name: /^Remover / })).toHaveLength(6);
    const mais = linha.getByTestId('chip-overflow-more');
    expect(mais).toHaveTextContent('+3');
    await user.hover(mais);
    const dica = await screen.findByTestId('chip-overflow-peek');
    expect(dica).toHaveTextContent('Colômbia');
    expect(dica).toHaveTextContent('Venezuela');
    await user.click(within(dica).getByRole('button', { name: /^Remover Equador/ }));
    expect(within(screen.getByLabelText('Países escolhidos')).getByTestId('chip-overflow-more')).toHaveTextContent('+2');
  });
});
