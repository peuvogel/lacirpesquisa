import { useState } from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { FigureGuidesEditor } from './FigureGuidesEditor';
import { figure } from './statisticalFigures';
import type { FigureAppearance } from './figureAppearance';
import userEvent from '@testing-library/user-event';
import { chooseOption } from '@/test/selectMenu';

const source = figure({ statistic: 'teste', source: 'base', version: '1' }, 'id', 'scatter', 'Resultado', 2, {
  descricao: '', exemplo: '', xLabel: 'x', yLabel: 'y', series: [{ name: 'Grupo', data: [{ x: 10, y: 120 }, { x: 20, y: 190 }] }],
});
function Harness() {
  const [value, onChange] = useState<FigureAppearance>({});
  return <><FigureGuidesEditor figure={source} value={value} onChange={onChange} /><output data-testid="guides">{JSON.stringify(value.guides ?? [])}</output></>;
}
describe('inserção de marcações', () => {
  it('ativa a escolha no gráfico com a direção escolhida sem inserir uma faixa antecipadamente', async () => {
    const user = userEvent.setup();
    const onChange = vi.fn(); const onDraw = vi.fn();
    render(<FigureGuidesEditor figure={source} value={{}} onChange={onChange} onDraw={onDraw} />);
    fireEvent.click(screen.getByRole('button', { name: 'Adicionar faixa' }));
    fireEvent.click(screen.getByRole('button', { name: 'No gráfico' }));
    await chooseOption(user, screen.getByRole('combobox', { name: 'Direção da nova marcação' }), 'x');
    fireEvent.click(screen.getByRole('button', { name: 'Posicionar na prévia' }));
    expect(onDraw).toHaveBeenCalledWith('band', 'x');
    expect(onChange).not.toHaveBeenCalled();
  });
  it('permite conferir o valor antes de inserir e impede linhas duplicadas', () => {
    render(<Harness />);
    fireEvent.click(screen.getByRole('button', { name: 'Adicionar linha' }));
    expect(screen.getByTestId('guides')).toHaveTextContent('[]');
    expect(screen.getByRole('textbox', { name: 'Valor da nova linha' })).toHaveValue('155');
    fireEvent.change(screen.getByRole('textbox', { name: 'Valor da nova linha' }), { target: { value: '160' } });
    fireEvent.click(screen.getByRole('button', { name: 'Inserir linha' }));
    expect(JSON.parse(screen.getByTestId('guides').textContent!)).toMatchObject([{ kind: 'line', axis: 'y', from: '160' }]);
    fireEvent.click(screen.getByRole('button', { name: 'Adicionar linha' }));
    fireEvent.change(screen.getByRole('textbox', { name: 'Valor da nova linha' }), { target: { value: '160,0' } });
    expect(screen.getByRole('button', { name: 'Inserir linha' })).toBeDisabled();
    fireEvent.click(screen.getByRole('button', { name: 'Cancelar' }));
    expect(JSON.parse(screen.getByTestId('guides').textContent!)).toHaveLength(1);
  });
  it('recalcula a sugestão ao escolher um eixo e rejeita valores inválidos', async () => {
    const user = userEvent.setup();
    render(<Harness />);
    fireEvent.click(screen.getByRole('button', { name: 'Adicionar linha' }));
    await chooseOption(user, screen.getByRole('combobox', { name: 'Direção da nova marcação' }), 'x');
    expect(screen.getByRole('textbox', { name: 'Valor da nova linha' })).toHaveValue('15');
    fireEvent.change(screen.getByRole('textbox', { name: 'Valor da nova linha' }), { target: { value: 'inválido' } });
    expect(screen.getByRole('button', { name: 'Inserir linha' })).toBeDisabled();
    fireEvent.change(screen.getByRole('textbox', { name: 'Valor da nova linha' }), { target: { value: '18' } });
    fireEvent.click(screen.getByRole('button', { name: 'Inserir linha' }));
    expect(JSON.parse(screen.getByTestId('guides').textContent!)).toMatchObject([{ axis: 'x', from: '18' }]);
  });
});
