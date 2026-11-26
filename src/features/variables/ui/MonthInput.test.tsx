import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { describe, expect, it } from 'vitest';
import { MonthInput, monthLabel, normalizeMonth } from './MonthInput';

function Campo({ inicial = '2024-03', min, max }: { inicial?: string; min?: string; max?: string }) {
  const [v, setV] = useState(inicial);
  return <><MonthInput ariaLabel="Início" value={v} onChange={setV} min={min} max={max} descreve={(m) => `Dados a partir de ${m}`} /><output>{v}</output></>;
}

describe('campo de mês', () => {
  it('entende o mês escrito de vários jeitos', () => {
    for (const texto of ['2024-1', '2024-01', '2024/1', '1/2024', '01-2024', '202401', 'jan 2024', 'janeiro de 2024', 'Jan/2024']) expect(normalizeMonth(texto)).toBe('2024-01');
    for (const texto of ['2024-13', '2024', 'abc', '13/2024']) expect(normalizeMonth(texto)).toBeNull();
    expect(monthLabel('2024-03')).toBe('março de 2024');
  });

  it('corrige "2024-1" para "2024-01" ao sair do campo, anda com as setas e encosta no limite', async () => {
    const user = userEvent.setup();
    render(<Campo min="2008-01" max="2026-12" />);
    const campo = screen.getByRole('textbox', { name: 'Início' });
    await user.clear(campo);
    await user.type(campo, '2024-1');
    await user.tab();
    expect(campo).toHaveValue('2024-01');
    expect(screen.getByRole('status')).toHaveTextContent('2024-01');
    await user.click(campo);
    await user.keyboard('{ArrowDown}');
    expect(screen.getByRole('status')).toHaveTextContent('2023-12');
    await user.clear(campo);
    await user.type(campo, '1990-5{Enter}');
    expect(campo).toHaveValue('2008-01');
    // Texto que não é data volta ao valor anterior.
    await user.clear(campo);
    await user.type(campo, 'qualquer coisa');
    await user.tab();
    expect(campo).toHaveValue('2008-01');
  });

  it('o hover diz o que a data significa e o calendário escolhe o mês', async () => {
    const user = userEvent.setup();
    render(<Campo />);
    await user.hover(screen.getByRole('textbox', { name: 'Início' }));
    await waitFor(() => expect(screen.getByRole('tooltip')).toHaveTextContent('Dados a partir de março de 2024'), { timeout: 2500 });
    await user.click(screen.getByRole('button', { name: 'Abrir calendário de meses' }));
    await user.click(await screen.findByRole('button', { name: 'agosto de 2024' }));
    expect(screen.getByRole('status')).toHaveTextContent('2024-08');
  });
});
