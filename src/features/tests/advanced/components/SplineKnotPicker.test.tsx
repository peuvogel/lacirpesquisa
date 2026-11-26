import { useState } from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { SplineKnotPicker, suggestHarrellKnots } from './SplineKnotPicker';

function ControlledPicker({ initialKnots = [15, 50, 85], initialRef = 50 }: { initialKnots?: number[]; initialRef?: number }) {
  const [state, setState] = useState({ knots: initialKnots, reference: initialRef });
  const values = Array.from({ length: 40 }, (_, i) => 10 + i * 2.2);
  const pairs = values.map((x) => ({ x, y: x > 55 ? 1 : 0 }));

  return (
    <div>
      <SplineKnotPicker
        columnName="idade"
        values={values}
        pairs={pairs}
        isBinaryOutcome
        knots={state.knots}
        reference={state.reference}
        onChange={setState}
      />
      <output data-testid="knots">{state.knots.join(';')}</output>
      <output data-testid="ref">{state.reference}</output>
    </div>
  );
}

describe('SplineKnotPicker', () => {
  it('sugere nós de Harrell estritamente crescentes entre 3 e 7 nós', () => {
    const values = Array.from({ length: 50 }, (_, i) => 18 + i * 1.4);
    for (const count of [3, 4, 5, 6, 7]) {
      const { knots, reference } = suggestHarrellKnots(values, count);
      expect(knots).toHaveLength(count);
      expect(knots.every((k, i) => i === 0 || k > knots[i - 1]!)).toBe(true);
      expect(reference).toBeGreaterThanOrEqual(18);
    }
  });

  it('permite escolher quantidade de nós (3 a 7), arrastar cada nó e a referência em tempo real', () => {
    render(<ControlledPicker />);

    const svg = screen.getByRole('img', { name: /prévia em tempo real da spline cúbica de idade/i });
    svg.getBoundingClientRect = () => ({
      left: 0,
      top: 0,
      width: 520,
      height: 164,
      right: 520,
      bottom: 164,
      x: 0,
      y: 0,
      toJSON: () => ({}),
    });

    // Arrastar o segundo nó (índice 1, valor inicial 50) para a direita
    const secondKnot = screen.getByRole('slider', { name: /nó 2 de idade/i });
    fireEvent.pointerDown(secondKnot, { pointerId: 1, clientX: 255 });
    fireEvent.pointerMove(svg, { pointerId: 1, clientX: 350 });
    fireEvent.pointerUp(svg, { pointerId: 1, clientX: 350 });

    const afterDrag = screen.getByTestId('knots').textContent!.split(';').map(Number);
    expect(afterDrag).toHaveLength(3);
    expect(afterDrag[1]!).toBeGreaterThan(55);
    expect(afterDrag[1]!).toBeLessThan(afterDrag[2]!);

    // Tentar arrastar o nó 2 além do nó 3 mantém ordem estritamente crescente (clamping)
    fireEvent.pointerDown(screen.getByRole('slider', { name: /nó 2 de idade/i }), { pointerId: 2, clientX: 350 });
    fireEvent.pointerMove(svg, { pointerId: 2, clientX: 500 });
    fireEvent.pointerUp(svg, { pointerId: 2, clientX: 500 });
    const clamped = screen.getByTestId('knots').textContent!.split(';').map(Number);
    expect(clamped[1]!).toBeLessThan(clamped[2]!);

    // Arrastar a referência diretamente pelo losango sem precisar trocar modo
    const refHandle = screen.getByRole('slider', { name: /valor de referência de idade/i });
    fireEvent.pointerDown(refHandle, { pointerId: 3, clientX: 255 });
    fireEvent.pointerMove(svg, { pointerId: 3, clientX: 160 });
    fireEvent.pointerUp(svg, { pointerId: 3, clientX: 160 });
    expect(Number(screen.getByTestId('ref').textContent)).toBeLessThan(45);

    // Trocar quantidade de nós para 5
    fireEvent.click(screen.getByRole('button', { name: '5' }));
    expect(screen.getByTestId('knots').textContent!.split(';')).toHaveLength(5);

    // Limpar e clicar no gráfico para adicionar nós manualmente
    fireEvent.click(screen.getByRole('button', { name: /limpar nós de idade/i }));
    expect(screen.getByTestId('knots').textContent).toBe('');

    fireEvent.click(svg, { clientX: 120 });
    fireEvent.click(svg, { clientX: 280 });
    fireEvent.click(svg, { clientX: 430 });
    const placed = screen.getByTestId('knots').textContent!.split(';').map(Number);
    expect(placed).toHaveLength(3);
    expect(placed[0]!).toBeLessThan(placed[1]!);
    expect(placed[1]!).toBeLessThan(placed[2]!);
  });
});

