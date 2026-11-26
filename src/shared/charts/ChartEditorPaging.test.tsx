import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { ChartClickEditor } from './ChartClickEditor';
import { figureEditorChart } from './figureAppearance';
import { figure } from './statisticalFigures';

describe('edição com muitas categorias', () => {
  it('pagina e busca 20.000 categorias preservando o índice original ao editar', () => {
    const data = Array.from({ length: 20_000 }, (_, i) => ({ x: `Categoria ${i}`, y: i }));
    const chart = figureEditorChart(figure({ statistic: 'test', source: 'base', version: '1' }, 'large', 'bar', 'Barras', 20_000, {
      descricao: '', exemplo: '', xLabel: 'Grupos', yLabel: 'Valores', series: [{ name: 'N', data }],
    }));
    const onChange = vi.fn();
    render(<ChartClickEditor chart={chart} overrides={{}} onChange={onChange} embedded />);
    expect(screen.getAllByRole('textbox').length).toBeLessThan(40);
    expect(screen.getByDisplayValue('Categoria 0')).toBeInTheDocument();
    expect(screen.queryByDisplayValue('Categoria 32')).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Próxima página de categorias' }));
    fireEvent.change(screen.getByDisplayValue('Categoria 32'), { target: { value: 'Alterada' } });
    expect(onChange.mock.lastCall?.[0].categoryLabels[32]).toBe('Alterada');
    expect(onChange.mock.lastCall?.[0].categoryLabels).toHaveLength(20_000);
    fireEvent.change(screen.getByRole('searchbox', { name: 'Buscar categorias' }), { target: { value: 'Categoria 19999' } });
    fireEvent.change(screen.getAllByDisplayValue('Categoria 19999').find((element) => element.getAttribute('type') === 'text')!, { target: { value: 'Última' } });
    expect(onChange.mock.lastCall?.[0].categoryLabels[19999]).toBe('Última');
    expect(screen.getAllByRole('textbox').length).toBeLessThan(10);
  });
  it('limita os campos de séries em mapas de calor com 20.000 grupos', () => {
    const source = figure({ statistic: 'test', source: 'base', version: '1' }, 'heat', 'heatmap', 'Mapa', 20_000, {
      descricao: '', exemplo: '', xLabel: 'x', yLabel: 'y', series: Array.from({ length: 20_000 }, (_, i) => ({ name: `Grupo ${i}`, data: [{ x: 'A', y: i }] })),
    });
    render(<ChartClickEditor chart={figureEditorChart(source)} overrides={{}} onChange={() => {}} embedded />);
    expect(screen.getAllByRole('textbox').length).toBeLessThan(40);
    fireEvent.change(screen.getByRole('searchbox', { name: 'Buscar séries' }), { target: { value: 'Grupo 19999' } });
    expect(screen.getAllByDisplayValue('Grupo 19999').find((element) => element.getAttribute('type') === 'text')).toBeInTheDocument();
  });
});
