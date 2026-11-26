import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { GeneralResultsCopyBox } from '@/routes/estatistica/GeneralResultsCopyBox';
import { InterpretationText } from '@/routes/estatistica/InterpretationText';
import { CopyButton, CopyableRow, copyToClipboardWithMeta } from './CopyButton';

describe('CopyButton e CopyableRow', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    vi.useRealTimers();
  });

  it('copia com navigator.clipboard e volta ao ícone padrão após 2s', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
    const writeText = vi.spyOn(navigator.clipboard, 'writeText').mockResolvedValue(undefined);

    render(<CopyButton value="r = 0,85 · p < 0,001" copyLabel="Copiar resumo" />);
    const button = screen.getByRole('button', { name: 'Copiar resumo' });

    await user.click(button);
    await waitFor(() => expect(writeText).toHaveBeenCalledWith('r = 0,85 · p < 0,001'));
    expect(button).toHaveAttribute('data-copied', 'true');

    await act(async () => {
      vi.advanceTimersByTime(2100);
    });
    expect(button).toHaveAttribute('data-copied', 'false');
  });

  it('usa fallback legado de execCommand quando clipboard API falha', async () => {
    vi.spyOn(navigator.clipboard, 'writeText').mockRejectedValue(new Error('denied'));
    Object.defineProperty(document, 'execCommand', {
      configurable: true,
      value: vi.fn().mockReturnValue(true),
    });
    const execSpy = vi.spyOn(document, 'execCommand').mockReturnValue(true);

    const ok = await copyToClipboardWithMeta('Texto de teste legado');
    expect(ok).toBe(true);
    expect(execSpy).toHaveBeenCalledWith('copy');
  });

  it('renderiza resultados gerais e interpretação dentro da caixa copiável Cult UI', async () => {
    const writeText = vi.spyOn(navigator.clipboard, 'writeText').mockResolvedValue(undefined);

    render(
      <div>
        <GeneralResultsCopyBox
          title="t de Student"
          subtitle="CID-10: I21-I22"
          metrics={[{ label: 't', value: '-4,12', hint: 'p < 0,001' }]}
          copyText={'t de Student\nCID-10: I21-I22\nt: -4,12 (p < 0,001)'}
        >
          <div>Métrica t = -4,12</div>
        </GeneralResultsCopyBox>
        <InterpretationText paragraphs={['Diferença significativa entre os grupos.']} />
        <CopyableRow value="linha avulsa">
          <span>Conteúdo</span>
        </CopyableRow>
      </div>,
    );

    const generalBtn = screen.getByRole('button', { name: 'Copiar resultados gerais' });
    fireEvent.click(generalBtn);
    await waitFor(() =>
      expect(writeText).toHaveBeenCalledWith('t de Student\nCID-10: I21-I22\nt: -4,12 (p < 0,001)'),
    );

    const interpBtn = screen.getByRole('button', { name: 'Copiar interpretação dos resultados' });
    fireEvent.click(interpBtn);
    await waitFor(() =>
      expect(writeText).toHaveBeenCalledWith('Diferença significativa entre os grupos.'),
    );
  });
});
