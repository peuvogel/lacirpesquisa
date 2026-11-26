import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { TableExportActions } from './TableExportActions';
import {
  tableToClipboardText,
  tableToCsv,
  tableToPlainText,
  tableToSvg,
  type ExportableTable,
} from './tableExports';

const SAMPLE_TABLE: ExportableTable = {
  title: 'Coeficientes da regressão',
  subtitle: 'Modelo logístico · α = 5%',
  filename: 'lacir-coeficientes',
  headers: ['Termo', 'β', 'IC95%', 'p'],
  rows: [
    ['Idade', '0,12', '1,02 a 1,24', '0,018'],
    ['Sexo <F & M>', '-0,45', '0,41 a 0,98', '< 0,001'],
  ],
};

describe('tableExports', () => {
  it('formats CSV, clipboard TSV, plain text, and pure SVG without foreignObject', () => {
    const csv = tableToCsv(SAMPLE_TABLE);
    expect(csv).toContain('"Termo","β","IC95%","p"');
    expect(csv).toContain('"Idade","0,12","1,02 a 1,24","0,018"');

    const tsv = tableToClipboardText(SAMPLE_TABLE);
    expect(tsv.split('\n')).toEqual([
      'Termo\tβ\tIC95%\tp',
      'Idade\t0,12\t1,02 a 1,24\t0,018',
      'Sexo <F & M>\t-0,45\t0,41 a 0,98\t< 0,001',
    ]);

    const plain = tableToPlainText(SAMPLE_TABLE);
    expect(plain).toContain('Coeficientes da regressão');
    expect(plain).toContain('Modelo logístico · α = 5%');
    expect(plain).toContain('Idade');
    expect(plain).toContain('0,018');

    const svg = tableToSvg(SAMPLE_TABLE);
    expect(svg).toContain('<svg xmlns="http://www.w3.org/2000/svg"');
    expect(svg).not.toContain('foreignObject');
    expect(svg).toContain('Coeficientes da regressão');
    expect(svg).toContain('Sexo &lt;F &amp; M&gt;');
    expect(svg).toContain('&lt; 0,001');
  });
});

describe('TableExportActions', () => {
  it('copies table text from the menu and shows PNG, SVG, Texto (.txt), and CSV in the chart-style popover', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, 'clipboard', {
      value: { writeText },
      configurable: true,
    });

    render(<TableExportActions table={SAMPLE_TABLE} />);

    // Nenhum botão "Copiar" solto: copiar a tabela fica dentro do menu.
    expect(screen.queryByRole('button', { name: /Copiar tabela/i })).not.toBeInTheDocument();
    const downloadTrigger = screen.getByRole('button', { name: /Exportar tabela Coeficientes da regressão/i });
    fireEvent.click(downloadTrigger);

    expect(await screen.findByText('Copiar ou baixar')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /Copiar tabela Coeficientes da regressão/i }));
    await waitFor(() => {
      expect(writeText).toHaveBeenCalledWith(tableToClipboardText(SAMPLE_TABLE));
      expect(screen.getByText('Copiado')).toBeInTheDocument();
    });
    expect(screen.getByRole('button', { name: /Imagem PNG/i })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Vetor SVG/i })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Texto \(\.txt\)/i })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Dados CSV/i })).toBeInTheDocument();
  });

  it('renders nothing when table has no rows', () => {
    const { container } = render(
      <TableExportActions table={{ ...SAMPLE_TABLE, rows: [] }} />,
    );
    expect(container.firstChild).toBeNull();
  });
});

