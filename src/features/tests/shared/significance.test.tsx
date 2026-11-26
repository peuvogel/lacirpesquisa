import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { PValue, isSignificant } from './significance';
describe('decisão de significância sem arredondar p', () => {
  it('usa α escolhido, inclusive no limite, p nulo e resultados ausentes', () => {
    expect(isSignificant(0.03, 0.01)).toBe(false);
    expect(isSignificant(0.03, 0.05)).toBe(true);
    expect(isSignificant(0.05, 0.05)).toBe(false);
    expect(isSignificant(0.049999999, 0.05)).toBe(true);
    expect(isSignificant(0, 0.001)).toBe(true);
    for (const p of [NaN, Infinity, null, undefined, -0.1, 2]) expect(isSignificant(p, 0.05)).toBe(false);
  });
  it('atualiza a cor quando α muda, mesmo que o texto arredondado não mude', () => {
    const { rerender } = render(<PValue value={0.030000001} alpha={0.05} />);
    expect(screen.getByText('0,0300')).toHaveAttribute('data-significant', 'true');
    rerender(<PValue value={0.030000001} alpha={0.01} />);
    expect(screen.getByText('0,0300')).not.toHaveAttribute('data-significant');
  });
});
