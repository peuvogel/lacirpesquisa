import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { StatisticsSessionProvider } from '@/shared/session/StatisticsSessionProvider';
import { StatisticalFigureGallery } from './StatisticalFigureGallery';
import type { StatisticalFigure } from './statisticalFigures';

import { chooseOption } from '@/test/selectMenu';
vi.mock('./ApexFigure', () => ({ ApexFigure: ({ figure, onEdit }: { figure: StatisticalFigure; onEdit?: () => void }) => <div>
  <output aria-label="Valores da figura">{JSON.stringify(figure.series)}</output>
  {onEdit && <button onClick={onEdit}>Editar {figure.figure_id}</button>}
</div> }));
const data = { headers: ['grupo', 'idade', 'custo'], rows: [['A', '10', '5'], ['A', '30', '15'], ['B', '20', '40']], name: 'base', version: 'gallery-test' };

describe('edição dos dados na galeria', () => {
  it('cria, recalcula, troca eixos e exclui um gráfico com colunas reais', async () => {
    const user = userEvent.setup();
    render(<StatisticsSessionProvider><StatisticalFigureGallery figures={[]} data={data} /></StatisticsSessionProvider>);
    await user.click(screen.getByRole('button', { name: /Novo gráfico descritivo/ }));
    expect(screen.getByRole('dialog')).toBeVisible();
    expect(screen.getByRole('combobox', { name: 'Eixo X · variável' })).toHaveValue('grupo');
    await chooseOption(user, screen.getByRole('combobox', { name: 'Tipo de gráfico descritivo' }), 'scatter');
    expect(screen.getByRole('combobox', { name: 'Eixo X · variável' })).toHaveValue('idade');
    expect(screen.getByRole('combobox', { name: 'Eixo Y · variável' })).toHaveValue('custo');
    await waitFor(() => expect(screen.getAllByLabelText('Valores da figura')[0]).toHaveTextContent('"x":10,"y":5'));
    await user.click(screen.getByRole('button', { name: 'Trocar variáveis X e Y' }));
    await waitFor(() => expect(screen.getAllByLabelText('Valores da figura')[0]).toHaveTextContent('"x":5,"y":10'));
    await user.click(screen.getByRole('button', { name: 'Excluir este gráfico' }));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(screen.queryByLabelText('Valores da figura')).not.toBeInTheDocument();
  });
});
