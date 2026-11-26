import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import type { DatasetColumn } from '@/features/advanced-analysis/dataset';
import { ColumnChoicePoll } from './ColumnChoicePoll';

function makeColumns(count: number): DatasetColumn[] {
  return Array.from({ length: count }, (_, idx) => ({
    name: idx === 0
      ? 'internacao_fora_municipio_residencia_sus'
      : `variavel_clinica_longa_${idx + 1}`,
    kind: idx % 2 === 0 ? 'categorical' : 'numeric',
    nonMissing: 100,
    missing: idx === 2 ? 4 : 0,
    distinct: 10,
    sample: ['1'],
  }));
}

describe('ColumnChoicePoll', () => {
  it('omits the filter bar for small tables and shows full name tooltips', () => {
    const onChange = vi.fn();
    render(
      <ColumnChoicePoll
        compact
        columns={makeColumns(3)}
        value="internacao_fora_municipio_residencia_sus"
        ariaLabel="Seleção visual de Desfecho"
        onChange={onChange}
      />,
    );

    expect(screen.queryByRole('searchbox')).toBeNull();
    const option = screen.getByRole('option', { name: /internacao_fora_municipio_residencia_sus/i });
    expect(option).toHaveAttribute('title', 'internacao_fora_municipio_residencia_sus');
    expect(option).toHaveAttribute('aria-selected', 'true');
  });

  it('renders an inline filter bar for wide tables (>6 variables) and preserves selected visibility', () => {
    const onChange = vi.fn();
    render(
      <ColumnChoicePoll
        compact
        columns={makeColumns(12)}
        value="internacao_fora_municipio_residencia_sus"
        ariaLabel="Seleção visual de Desfecho"
        onChange={onChange}
      />,
    );

    const search = screen.getByRole('searchbox', { name: /filtrar opções em seleção visual de desfecho/i });
    expect(screen.getByText('12 de 12')).toBeInTheDocument();

    fireEvent.change(search, { target: { value: 'longa_10' } });
    expect(screen.getByText('1 de 12')).toBeInTheDocument();
    expect(screen.getByText(/Selecionada:/)).toBeInTheDocument();

    fireEvent.click(screen.getByRole('option', { name: /variavel_clinica_longa_10/i }));
    expect(onChange).toHaveBeenCalledWith('variavel_clinica_longa_10');
  });
});

