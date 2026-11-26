import { useState } from 'react';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { expect, it, vi } from 'vitest';
import { chooseOption, expectSelectValue, readOptions, withOpenSelect } from '@/test/selectMenu';
import { SelectMenu } from './select-menu';

it('abre o painel padronizado (não o do navegador) e devolve o valor como um <select>', async () => {
  const user = userEvent.setup();
  const onChange = vi.fn();
  function Harness() {
    const [value, setValue] = useState('');
    return (
      <>
        <label htmlFor="cor">Cor</label>
        <SelectMenu id="cor" value={value} onChange={(event) => { onChange(event.target.value); setValue(event.currentTarget.value); }}>
          <option value="">Selecione</option>
          <option value="a">Azul</option>
          <option value="v" disabled>Verde</option>
          <optgroup label="Quentes">
            <option value="r">Vermelho</option>
          </optgroup>
        </SelectMenu>
      </>
    );
  }
  render(<Harness />);

  const trigger = screen.getByLabelText('Cor');
  expect(document.querySelector('select')).toBeNull();
  expect(trigger).toHaveRole('combobox');
  expect(trigger).toHaveTextContent('Selecione');
  expectSelectValue(trigger, '');

  const options = await readOptions(user, trigger);
  expect(options.map(({ label }) => label)).toEqual(['Selecione', 'Azul', 'Verde', 'Vermelho']);
  expect(options.find(({ value }) => value === 'v')?.disabled).toBe(true);
  await withOpenSelect(user, trigger, (listbox) => expect(within(listbox).getByText('Quentes')).toBeInTheDocument());

  await chooseOption(user, trigger, 'r');
  expect(onChange).toHaveBeenLastCalledWith('r');
  expect(trigger).toHaveTextContent('Vermelho');
  expectSelectValue(trigger, 'r');

  await chooseOption(user, trigger, 'Selecione');
  expect(onChange).toHaveBeenLastCalledWith('');
  expectSelectValue(trigger, '');
});

it('sem valor correspondente mostra a primeira opção válida, como o <select> nativo', () => {
  render(
    <SelectMenu aria-label="Modo" value="inexistente">
      <option value="x" disabled>Desativada</option>
      <option value="y">Primeira válida</option>
    </SelectMenu>,
  );
  expect(screen.getByRole('combobox', { name: 'Modo' })).toHaveTextContent('Primeira válida');
});

it('funciona sem controle externo a partir de defaultValue', async () => {
  const user = userEvent.setup();
  render(
    <SelectMenu aria-label="Eixo" defaultValue="y">
      <option value="x">Vertical</option>
      <option value="y">Horizontal</option>
    </SelectMenu>,
  );
  const trigger = screen.getByRole('combobox', { name: 'Eixo' });
  expect(trigger).toHaveTextContent('Horizontal');
  await chooseOption(user, trigger, 'Vertical');
  expect(trigger).toHaveTextContent('Vertical');
});
