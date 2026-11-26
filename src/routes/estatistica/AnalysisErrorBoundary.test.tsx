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

describe('saída quando o mesmo erro volta', () => {
  it('"Limpar dados e recomeçar" apaga os dados e tenta o módulo de novo', async () => {
    const { render: renderizar, screen: tela } = await import('@testing-library/react');
    const { default: userEvent } = await import('@testing-library/user-event');
    const { AnalysisErrorBoundary } = await import('./AnalysisErrorBoundary');
    let quebrar = true;
    function Modulo() {
      if (quebrar) throw new Error('quebrou');
      return <p>módulo ok</p>;
    }
    const limpar = vi.fn(() => { quebrar = false; });
    const errosDoConsole = vi.spyOn(console, 'error').mockImplementation(() => {});
    renderizar(<AnalysisErrorBoundary resetKey="t" onClearData={limpar}><Modulo /></AnalysisErrorBoundary>);
    expect(tela.getByText(/se o erro voltar, limpe os dados e recomece/)).toBeInTheDocument();
    await userEvent.setup().click(tela.getByRole('button', { name: 'Limpar dados e recomeçar' }));
    expect(limpar).toHaveBeenCalledTimes(1);
    expect(tela.getByText('módulo ok')).toBeInTheDocument();
    errosDoConsole.mockRestore();
  });
});
