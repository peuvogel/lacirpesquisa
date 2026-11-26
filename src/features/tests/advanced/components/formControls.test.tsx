import { useState } from 'react';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { AnalysisField } from './formControls';

function LockedChoice() {
  const [value, setValue] = useState('model');
  return <AnalysisField label="Erros-padrão" segmented lockable><select value={value} onChange={(e) => setValue(e.currentTarget.value)}>
    <option value="model">Do modelo</option><option value="hc0">Robustos (HC0)</option>
  </select></AnalysisField>;
}
describe('controles dos novos testes', () => {
  it('preserva o parâmetro ao destravar e permite escolher o segmento pelo teclado', async () => {
    const user = userEvent.setup(); render(<LockedChoice />);
    expect(screen.getByRole('radio', { name: 'Robustos (HC0)' })).toBeDisabled();
    await user.click(screen.getByRole('button', { name: 'Desbloquear Erros-padrão' }));
    const original = screen.getByRole('radio', { name: 'Do modelo' });
    expect(original).toHaveAttribute('aria-checked', 'true');
    original.focus(); await user.keyboard('{ArrowRight}');
    expect(screen.getByRole('radio', { name: 'Robustos (HC0)' })).toHaveAttribute('aria-checked', 'true');
    await user.click(screen.getByRole('button', { name: 'Bloquear Erros-padrão' }));
    expect(screen.getByRole('radio', { name: 'Robustos (HC0)' })).toBeDisabled();
  });
  it('mantém a ajuda disponível quando o valor numérico está bloqueado', async () => {
    const user = userEvent.setup(); render(<AnalysisField label="Defasagem máxima HAC" lockable><input type="number" value="3" readOnly /></AnalysisField>);
    expect(screen.getByRole('spinbutton')).toBeDisabled();
    await user.click(screen.getByRole('button', { name: 'Informações sobre Defasagem máxima HAC' }));
    expect(await screen.findByRole('dialog', { name: 'Defasagem máxima HAC' })).toBeVisible();
  });
});
