import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import type { AnalysisTerminalEntry } from '@/features/advanced-analysis/workerProtocol';
import { TerminalText } from './TerminalText';

const sampleEntries: AnalysisTerminalEntry[] = [
  { id: 1, kind: 'command', text: 'lacir run --model logistic --n 12500 --splines 2' },
  { id: 2, kind: 'step', text: 'compile.design(obito ~ spline(idade) + sexo)', detail: 'X[12500 × 9]' },
  { id: 3, kind: 'iter', text: 'irls.step(iter=1) -> deviance=4120.55, max|Δβ|=4.1e-1' },
  { id: 4, kind: 'ok', text: 'Modelo estimado (LACIR GLM 1.0)', detail: '320 ms' },
];

describe('TerminalText', () => {
  it('renderiza comandos, passos e iterações em tempo real com estado aberto e cursor ativo', () => {
    const { container } = render(
      <TerminalText
        open
        entries={sampleEntries.slice(0, 3)}
        status="running"
        elapsedMs={420}
      />,
    );

    const wrapper = container.querySelector('[data-slot="terminal-text"]');
    expect(wrapper).toHaveAttribute('data-state', 'open');
    expect(screen.getByText('lacir run --model logistic --n 12500 --splines 2')).toBeVisible();
    expect(screen.getByText('X[12500 × 9]')).toBeVisible();
    expect(screen.getByText(/irls\.step\(iter=1\)/)).toBeVisible();
    expect(screen.getByText('executando')).toBeVisible();
    expect(screen.getByText('420 ms')).toBeVisible();
    expect(container.querySelector('.lacir-term-caret')).not.toBeNull();
  });

  it('oculta cursor ao concluir, permite fechar manualmente e anima fechamento via data-state', () => {
    const onDismiss = vi.fn();
    const { container, rerender } = render(
      <TerminalText
        open
        entries={sampleEntries}
        status="done"
        elapsedMs={1350}
        onDismiss={onDismiss}
      />,
    );

    expect(screen.getByText('concluído')).toBeVisible();
    expect(screen.getByText('1,35 s')).toBeVisible();
    expect(container.querySelector('.lacir-term-caret')).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: /fechar terminal de execução/i }));
    expect(onDismiss).toHaveBeenCalledTimes(1);

    rerender(
      <TerminalText
        open={false}
        entries={sampleEntries}
        status="done"
        elapsedMs={1350}
        onDismiss={onDismiss}
      />,
    );
    expect(container.querySelector('[data-slot="terminal-text"]')).toHaveAttribute('data-state', 'closed');
  });
});

