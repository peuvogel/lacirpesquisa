import { fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { BasicAnalysisRunner } from './BasicAnalysisRunner';
const input = { headers: ['x', 'y'], rows: Array.from({ length: 20_000 }, () => ['1', '2']), recognizedColumns: {} };
afterEach(() => vi.unstubAllGlobals());
describe('análise básica em segundo plano', () => {
  it('envia todas as 20.000 linhas ao worker e permite cancelar e reiniciar sem bloquear a tela', () => {
    const postMessage = vi.fn(); const terminate = vi.fn();
    vi.stubGlobal('Worker', vi.fn(function () { return { postMessage, terminate }; }));
    const { unmount } = render(<BasicAnalysisRunner testId="correlacao" input={input} alpha={0.05}>{() => <p>Resultado</p>}</BasicAnalysisRunner>);
    expect(postMessage.mock.calls[0][0].input.rows).toHaveLength(20_000);
    expect(screen.getByText(/20.000 observações/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Cancelar análise' }));
    expect(terminate).toHaveBeenCalled();
    expect(screen.getByText('cancelado')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Tentar novamente' }));
    expect(postMessage).toHaveBeenCalledTimes(2);
    unmount();
    expect(terminate.mock.calls.length).toBeGreaterThanOrEqual(2);
  });
  it('informa incompatibilidade sem executar a base grande na thread da interface', () => {
    vi.stubGlobal('Worker', undefined);
    render(<BasicAnalysisRunner testId="correlacao" input={input} alpha={0.05}>{() => <p>Resultado</p>}</BasicAnalysisRunner>);
    expect(screen.getByRole('alert')).toHaveTextContent(/Atualize o navegador/);
    expect(screen.queryByText('Resultado')).not.toBeInTheDocument();
  });
});
