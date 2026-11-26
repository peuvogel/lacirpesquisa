import { useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type ApexCharts from 'apexcharts';
import { useFigureDirectEditing, type FigureDrawingRequest } from './useFigureDirectEditing';
import { figure } from './statisticalFigures';
import type { FigureAppearance } from './figureAppearance';
const source = figure({ statistic: 'teste', source: 'base', version: '1' }, 'id', 'scatter', 'Resultado', 2, {
  descricao: '', exemplo: '', xLabel: 'x', yLabel: 'y', series: [{ name: 'Grupo', data: [{ x: 0, y: 0 }, { x: 10, y: 10 }] }],
});
function Harness({ editing = true, initial = {}, onExport, drawingRequest }: { editing?: boolean; initial?: FigureAppearance; onExport?: () => void; drawingRequest?: FigureDrawingRequest }) {
  const root = useRef<HTMLDivElement>(null);
  const chart = useRef({ getState: () => ({ labels: [], isXNumeric: true, minX: 0, maxX: 10 }) } as unknown as ApexCharts);
  const [appearance, onChange] = useState(initial);
  const direct = useFigureDirectEditing({ figure: source, source, appearance, onChange: editing ? onChange : undefined, root, chart, ready: true, drawingRequest });
  return <div ref={root} onClickCapture={direct.click} onPointerDownCapture={direct.pointerDown} onPointerMove={direct.pointerMove} onPointerUp={direct.pointerUp} onPointerCancel={direct.pointerCancel}>
    <h3>Resultado</h3><svg><g data-testid="plot" className="apexcharts-grid" /><text className="apexcharts-yaxis-label">0</text><text className="apexcharts-yaxis-label">10</text></svg>
    {onExport && createPortal(<button onClick={onExport}>Exportar imagem</button>, document.body)}
    {direct.overlay}{direct.hint}<output data-testid="saved">{JSON.stringify(appearance)}</output>
  </div>;
}
const saved = () => JSON.parse(screen.getByTestId('saved').textContent!);
beforeEach(() => {
  vi.stubGlobal('PointerEvent', MouseEvent);
  vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function(this: Element) {
    return this.classList.contains('apexcharts-grid') ? { left: 100, top: 100, width: 300, height: 200, right: 400, bottom: 300, x: 100, y: 100, toJSON() {} }
      : { left: 0, top: 0, width: 600, height: 450, right: 600, bottom: 450, x: 0, y: 0, toJSON() {} };
  });
  Element.prototype.setPointerCapture = vi.fn(); Element.prototype.releasePointerCapture = vi.fn();
});
afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); });
describe('edição direta somente no modo Editar', () => {
  it('mostra a coordenada antes de confirmar uma linha solicitada pelo painel', () => {
    render(<Harness drawingRequest={{ id: 'new-line', kind: 'line', axis: 'y' }} />);
    fireEvent.pointerMove(screen.getByTestId('plot'), { clientX: 250, clientY: 150 });
    expect(screen.getByLabelText('Coordenada da marcação')).toHaveTextContent('Eixo Y · 7,5');
    expect(saved().guides).toBeUndefined();
    fireEvent.click(screen.getByTestId('plot'), { clientX: 250, clientY: 150 });
    expect(saved().guides[0]).toMatchObject({ axis: 'y', from: '7.5' });
    expect(screen.queryByLabelText('Coordenada da marcação')).not.toBeInTheDocument();
  });
  it('cria uma faixa com dois cliques e mostra os limites durante a escolha', () => {
    render(<Harness drawingRequest={{ id: 'new-band', kind: 'band', axis: 'y' }} />);
    const plot = screen.getByTestId('plot');
    fireEvent.pointerDown(plot, { button: 0, clientX: 250, clientY: 260 });
    fireEvent.pointerUp(plot, { clientX: 250, clientY: 260 });
    expect(saved().guides).toBeUndefined();
    fireEvent.pointerMove(plot, { clientX: 250, clientY: 140 });
    expect(screen.getByLabelText('Coordenada da marcação')).toHaveTextContent('Eixo Y · 8 → 2');
    fireEvent.pointerDown(plot, { button: 0, clientX: 250, clientY: 140 });
    fireEvent.pointerUp(plot, { clientX: 250, clientY: 140 });
    expect(saved().guides).toHaveLength(1);
    expect(saved().guides[0]).toMatchObject({ kind: 'band', axis: 'y', from: '8', to: '2' });
    expect(screen.getByRole('button', { name: 'Selecionar' })).toHaveAttribute('aria-pressed', 'true');
  });
  it('permite usar o menu de exportação em portal sem criar marcações no gráfico', () => {
    const onExport = vi.fn(); render(<Harness onExport={onExport} />);
    fireEvent.click(screen.getByRole('button', { name: 'Exportar imagem' }), { clientX: 250, clientY: 150 });
    expect(onExport).toHaveBeenCalledOnce();
    expect(saved().guides).toBeUndefined();
  });
  it('cria uma linha nas coordenadas reais e permite movê-la', () => {
    const { container } = render(<Harness />);
    fireEvent.click(screen.getByRole('button', { name: 'Adicionar linha' }));
    fireEvent.click(screen.getByTestId('plot'), { clientX: 250, clientY: 150 });
    expect(saved().guides[0].from).toBe('7.5');
    expect(screen.getByRole('button', { name: 'Selecionar' })).toHaveAttribute('aria-pressed', 'true');
    fireEvent.click(screen.getByTestId('plot'), { clientX: 250, clientY: 170 });
    expect(saved().guides).toHaveLength(1);
    const handle = container.querySelector('[data-guide-handle]')!;
    fireEvent.pointerDown(handle, { button: 0, pointerId: 1, clientX: 250, clientY: 150 });
    fireEvent.pointerUp(handle, { pointerId: 1, clientX: 250, clientY: 190 });
    expect(saved().guides[0].from).toBe('5.5');
  });
  it('cancela o desenho com Escape sem inserir uma linha', () => {
    render(<Harness />);
    fireEvent.click(screen.getByRole('button', { name: 'Adicionar linha' }));
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(screen.getByRole('button', { name: 'Selecionar' })).toHaveAttribute('aria-pressed', 'true');
    fireEvent.click(screen.getByTestId('plot'), { clientX: 250, clientY: 150 });
    expect(saved().guides).toBeUndefined();
  });
  it('seleciona uma faixa pelo fundo e permite mudar sua cor e apagá-la', () => {
    render(<Harness initial={{ guides: [{ id: 'faixa', kind: 'band', axis: 'y', from: '2', to: '8', color: '#775dd0', label: 'Intervalo', dashed: false, opacity: .2 }] }} />);
    fireEvent.click(screen.getByTestId('plot'), { clientX: 250, clientY: 180 });
    fireEvent.change(screen.getByLabelText('Cor da marcação selecionada'), { target: { value: '#ff0000' } });
    expect(saved().guides[0].color).toBe('#ff0000');
    fireEvent.click(screen.getByRole('button', { name: 'Apagar' }));
    expect(saved().guides).toEqual([]);
  });
  it('edita o título por clique, conservando os dados, e mantém a visualização normal sem ferramentas', () => {
    const { rerender } = render(<Harness />);
    fireEvent.click(screen.getByRole('heading', { name: 'Resultado' }));
    fireEvent.change(screen.getByRole('textbox', { name: 'Editar texto diretamente no gráfico' }), { target: { value: 'Novo título' } });
    fireEvent.keyDown(screen.getByRole('textbox', { name: 'Editar texto diretamente no gráfico' }), { key: 'Enter' });
    expect(saved().title).toBe('Novo título');
    expect(source.series[0].data).toEqual([{ x: 0, y: 0 }, { x: 10, y: 10 }]);
    rerender(<Harness editing={false} />);
    fireEvent.click(screen.getByTestId('plot'), { clientX: 250, clientY: 150 });
    expect(saved().guides).toBeUndefined();
    expect(screen.queryByLabelText('Direção da marcação no gráfico')).not.toBeInTheDocument();
    expect(screen.queryByLabelText('Cor do elemento selecionado')).not.toBeInTheDocument();
  });
});


it('não cria marcações ao clicar no modo de seleção', () => {
  render(<Harness />);
  fireEvent.click(screen.getByTestId('plot'), { clientX: 250, clientY: 150 });
  expect(saved().guides).toBeUndefined();
});

it('pinta uma faixa pelo interior do gráfico, para na vizinha e ignora o clique do fim do arraste', () => {
  const { container } = render(<Harness initial={{ guides: [{ id: 'old', kind: 'band', axis: 'y', from: '0', to: '4', label: 'Vizinha', color: '#ff0000', opacity: .2, dashed: false }] }} />);
  fireEvent.click(screen.getByRole('button', { name: 'Pintar área' }));
  const plot = screen.getByTestId('plot');
  fireEvent.pointerDown(plot, { button: 0, pointerId: 1, clientX: 250, clientY: 120 });
  fireEvent.pointerMove(plot, { pointerId: 1, clientX: 250, clientY: 280 });
  expect(container.querySelector('.lacir-plot-drag-preview')).not.toBeNull();
  fireEvent.pointerUp(plot, { pointerId: 1, clientX: 250, clientY: 280 });
  expect(saved().guides).toHaveLength(2);
  expect(saved().guides[1]).toMatchObject({ from: '9', to: '4', kind: 'band' });
  fireEvent.click(plot, { clientX: 250, clientY: 280 });
  expect(saved().guides).toHaveLength(2);
  fireEvent.click(screen.getByRole('button', { name: 'Selecionar' }));
  fireEvent.click(plot, { clientX: 250, clientY: 290 });
  expect(screen.getByRole('group', { name: 'Editar marcação selecionada' })).toHaveTextContent('Vizinha');
});

it('cancela um arraste sem gravar uma faixa e permite o próximo clique', () => {
  const { container } = render(<Harness />);
  fireEvent.click(screen.getByRole('button', { name: 'Pintar área' }));
  fireEvent.pointerDown(screen.getByTestId('plot'), { button: 0, pointerId: 1, clientX: 250, clientY: 120 });
  fireEvent.pointerMove(screen.getByTestId('plot'), { pointerId: 1, clientX: 250, clientY: 180 });
  fireEvent.pointerCancel(screen.getByTestId('plot'), { pointerId: 1 });
  expect(container.querySelector('.lacir-plot-drag-preview')).toBeNull();
  expect(saved().guides).toBeUndefined();
  fireEvent.click(screen.getByRole('button', { name: 'Adicionar linha' }));
  fireEvent.click(screen.getByTestId('plot'), { clientX: 250, clientY: 200 });
  expect(saved().guides[0]).toMatchObject({ kind: 'line', from: '5' });
});
