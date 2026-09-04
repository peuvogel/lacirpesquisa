import { useState } from 'react';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';

import { AnalysisErrorBoundary } from './AnalysisErrorBoundary';

function ThrowingAnalysis({ enabled }: { enabled: boolean }) {
  if (enabled) throw new Error('unexpected engine failure');
  return <p>Análise alternativa pronta</p>;
}

function BoundaryHarness() {
  const [activeTest, setActiveTest] = useState<'broken' | 'safe'>('broken');

  return (
    <>
      <nav aria-label="Navegação principal">
        <button type="button" onClick={() => setActiveTest('safe')}>
          Abrir outro teste
        </button>
      </nav>
      <textarea aria-label="Dados" defaultValue={'grupo;valor\nA;1'} />
      <AnalysisErrorBoundary resetKey={activeTest}>
        <ThrowingAnalysis enabled={activeTest === 'broken'} />
      </AnalysisErrorBoundary>
    </>
  );
}

describe('AnalysisErrorBoundary', () => {
  it('clears a contained failure when navigation changes the reset key', async () => {
    const user = userEvent.setup();
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    render(<BoundaryHarness />);

    expect(screen.getByRole('alert')).toHaveTextContent('Não foi possível concluir este cálculo');
    expect(screen.getByRole('navigation', { name: 'Navegação principal' })).toBeInTheDocument();
    expect(screen.getByRole('textbox', { name: 'Dados' })).toHaveValue('grupo;valor\nA;1');

    await user.click(screen.getByRole('button', { name: 'Abrir outro teste' }));

    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(screen.getByText('Análise alternativa pronta')).toBeInTheDocument();
    expect(screen.getByRole('textbox', { name: 'Dados' })).toHaveValue('grupo;valor\nA;1');
  });
});
