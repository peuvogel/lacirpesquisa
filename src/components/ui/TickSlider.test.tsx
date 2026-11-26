import { useState } from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { SummaryDesign } from '@/features/tests/advanced/design/SummaryDesign';
import { TickSlider, snapTickValue } from './TickSlider';

function ControlledDecimalSlider() {
  const [val, setVal] = useState(0.35);
  return (
    <TickSlider
      label="Fração de suavização"
      min={0.3}
      max={1}
      step={0.05}
      majorEvery={0.15}
      value={val}
      onChange={setVal}
    />
  );
}

describe('TickSlider', () => {
  it('ajusta decimais pequenos sem deriva de ponto flutuante e formata em pt-BR', () => {
    expect(snapTickValue(0.35000000000000003, 0.3, 1, 0.05)).toBe(0.35);
    expect(snapTickValue(1.49, 0, 8, 0.5)).toBe(1.5);

    render(<ControlledDecimalSlider />);
    const slider = screen.getByRole('slider', { name: 'Fração de suavização' });
    expect(screen.getByRole('status')).toHaveTextContent('0,35');

    fireEvent.change(slider, { target: { value: '0.75' } });
    expect(screen.getByRole('status')).toHaveTextContent('0,75');
  });

  it('respeita estado bloqueável quando lockable=true', async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();

    render(
      <TickSlider
        lockable
        defaultLocked
        label="Espessura"
        min={0}
        max={8}
        step={0.5}
        unit="px"
        value={1.5}
        onChange={onChange}
      />,
    );

    const slider = screen.getByRole('slider', { name: 'Espessura' });
    expect(slider).toBeDisabled();
    expect(screen.getByText('1,5 px')).toBeVisible();

    await user.click(screen.getByRole('button', { name: 'Desbloquear Espessura' }));
    expect(slider).toBeEnabled();
    fireEvent.change(slider, { target: { value: '2.5' } });
    expect(onChange).toHaveBeenCalledWith(2.5);
  });

  it('regula a fração de vizinhos do LOESS em SummaryDesign com decimais precisos', () => {
    const onChange = vi.fn();
    render(
      <SummaryDesign
        columns={[
          { name: 'uf', kind: 'categorical', missing: 0 },
          { name: 'ano', kind: 'numeric', missing: 0 },
          { name: 'taxa', kind: 'numeric', missing: 0 },
        ]}
        plan={{
          method: 'loess',
          group: 'uf',
          x: 'taxa',
          time: 'ano',
          target: 'SP',
          span: 0.75,
          replicates: 999,
          seed: 42,
        }}
        onChange={onChange}
      />,
    );

    const spanSlider = screen.getByRole('slider', { name: 'Fração de vizinhos do LOESS' });
    expect(screen.getByRole('status')).toHaveTextContent('0,75');
    fireEvent.change(spanSlider, { target: { value: '0.45' } });
    expect(onChange).toHaveBeenCalledWith(expect.objectContaining({ span: 0.45 }));
  });
});
