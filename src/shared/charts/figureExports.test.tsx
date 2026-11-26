import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { ApexFigure } from './ApexFigure';
import { figureSvg } from './figureExports';
import type { StatisticalFigure } from './statisticalFigures';

const barFigure: StatisticalFigure = {
  figure_id: 'desfecho-por-grupo',
  titulo: 'Desfecho por grupo',
  descricao: 'Comparação por grupo',
  exemplo: 'Exemplo',
  unidade: 'casos',
  grupo: 'grupo',
  dados_origem: ['grupo', 'desfecho'],
  estatistica_id: 'teste',
  nota_metodologica: 'Nota',
  data_version: '1',
  tipo_apexcharts: 'bar',
  xLabel: 'Grupo',
  yLabel: 'Desfecho',
  n: 36,
  fonte: 'Base de teste',
  series: [
    {
      name: 'Desfecho',
      data: [
        { x: 'A', y: 12 },
        { x: 'B', y: 24 },
      ],
    },
  ],
};

describe('ApexFigure export menu', () => {
  it('oferece somente PNG, SVG e JPEG em alta resolução no menu Baixar gráfico', () => {
    render(<ApexFigure figure={barFigure} />);

    fireEvent.click(screen.getByRole('button', { name: 'Exportar Desfecho por grupo' }));

    expect(screen.getByText('Baixar gráfico')).toBeVisible();
    expect(screen.getByRole('button', { name: /Imagem PNG/i })).toBeVisible();
    expect(screen.getByRole('button', { name: /Vetor SVG/i })).toBeVisible();
    expect(screen.getByRole('button', { name: /Imagem JPEG/i })).toBeVisible();
    expect(screen.queryByText(/Dados CSV/i)).toBeNull();
    expect(screen.queryByText(/Figura JSON/i)).toBeNull();
  });

  it('arredonda a prévia por padrão, permite desativar cantos arredondados e reflete isso no SVG exportado', () => {
    const { container, rerender } = render(<ApexFigure figure={barFigure} />);
    expect(container.querySelector('.lacir-figure__plot')).not.toHaveClass('lacir-figure__plot--square');

    rerender(<ApexFigure figure={barFigure} appearance={{ exportRoundedCorners: false }} />);
    expect(container.querySelector('.lacir-figure__plot')).toHaveClass('lacir-figure__plot--square');

    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    const roundedXml = figureSvg(svg, 'Desfecho por grupo', [], undefined, true);
    const squareXml = figureSvg(svg, 'Desfecho por grupo', [], undefined, false);
    expect(roundedXml).toContain('clipPath');
    expect(roundedXml).toContain('rx="14"');
    expect(squareXml).not.toContain('clipPath');
    expect(squareXml).not.toContain('rx="14"');
  });
});
