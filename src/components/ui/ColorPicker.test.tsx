import React from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { ColorPicker, hexToHsl, hslToHex, normalizeToHex } from './ColorPicker';

describe('ColorPicker', () => {
  it('converte entre HSL e HEX com segurança', () => {
    expect(hslToHex(0, 100, 50)).toBe('#ff0000');
    expect(hexToHsl('#ff0000')).toEqual([0, 100, 50]);
    expect(normalizeToHex('#ABC')).toBe('#aabbcc');
    expect(normalizeToHex('hsl(120, 50%, 50%)')).toBe('#40bf40');
    expect(normalizeToHex('cor-invalida')).toBeNull();
  });

  it('permite digitar código HEX de 6 dígitos sem truncar em #RGB em componente controlado', async () => {
    const user = userEvent.setup();
    function Controlled() {
      const [hex, setHex] = React.useState('#bbf7d0');
      return <ColorPicker color={hex} ariaLabel="Cor controlada" onChange={setHex} />;
    }

    render(<Controlled />);
    await user.click(screen.getByRole('button', { name: 'Cor controlada' }));

    const hexInput = await screen.findByLabelText('Código da cor');
    await user.clear(hexInput);
    await user.type(hexInput, '#10b981');
    expect(hexInput).toHaveValue('#10b981');
    expect(screen.getByRole('button', { name: 'Cor controlada' })).toHaveAttribute('data-color', '#10b981');
  });

  it('abre popover, aceita HEX/HSL, ajusta matiz/saturação/luminosidade e aplica presets', async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();

    render(<ColorPicker color="#008ffb" ariaLabel="Cor da série" onChange={onChange} />);
    await user.click(screen.getByRole('button', { name: 'Cor da série' }));

    const hexInput = await screen.findByLabelText('Código da cor');
    fireEvent.change(hexInput, { target: { value: 'hsl(150, 60%, 40%)' } });
    expect(onChange).toHaveBeenLastCalledWith(hslToHex(150, 60, 40));

    fireEvent.change(screen.getByRole('slider', { name: 'Matiz (Hue)' }), { target: { value: '30' } });
    expect(onChange).toHaveBeenLastCalledWith(hslToHex(30, 60, 40));

    fireEvent.change(screen.getByRole('slider', { name: 'Saturação' }), { target: { value: '80' } });
    expect(onChange).toHaveBeenLastCalledWith(hslToHex(30, 80, 40));

    fireEvent.change(screen.getByRole('slider', { name: 'Luminosidade' }), { target: { value: '60' } });
    expect(onChange).toHaveBeenLastCalledWith(hslToHex(30, 80, 60));

    await user.click(screen.getByRole('button', { name: 'Cor predefinida #EF4444' }));
    expect(onChange).toHaveBeenLastCalledWith('#ef4444');
  });
});
