import { expect } from 'vitest';
import { screen, within } from '@testing-library/react';
import type userEvent from '@testing-library/user-event';

type User = ReturnType<typeof userEvent.setup>;

/**
 * Helpers para o painel padronizado de seleção (SelectMenu). Ele substitui o
 * <select> nativo, então `user.selectOptions` e `toHaveValue` não se aplicam:
 * o gatilho é um botão `role="combobox"` e as opções só existem com o painel
 * aberto. O valor atual fica em `data-value` no gatilho.
 */

/**
 * O Radix rola até o item ativo ao abrir; o jsdom não tem scrollIntoView e há
 * testes que dependem dessa ausência. O stub vale só enquanto o painel está aberto.
 */
async function withScrollIntoView<T>(run: () => Promise<T>): Promise<T> {
  const proto = Element.prototype as unknown as { scrollIntoView?: unknown };
  if (typeof proto.scrollIntoView === 'function') return run();
  proto.scrollIntoView = () => {};
  try {
    return await run();
  } finally {
    delete proto.scrollIntoView;
  }
}

function findOption(listbox: HTMLElement, option: string | RegExp): HTMLElement {
  if (typeof option === 'string') {
    const byValue = Array.from(listbox.querySelectorAll<HTMLElement>('[role="option"]'))
      .find((element) => element.getAttribute('data-value') === option);
    if (byValue) return byValue;
  }
  return within(listbox).getByRole('option', { name: option });
}

/** Abre o painel e escolhe a opção pelo valor ou pelo texto (como `user.selectOptions`). */
export async function chooseOption(user: User, trigger: HTMLElement, option: string | RegExp): Promise<void> {
  await withScrollIntoView(async () => {
    await user.click(trigger);
    const listbox = await screen.findByRole('listbox');
    await user.click(findOption(listbox, option));
  });
}

/** Abre o painel, entrega a lista ao callback e fecha sem escolher. */
export async function withOpenSelect<T>(user: User, trigger: HTMLElement, inspect: (listbox: HTMLElement) => T | Promise<T>): Promise<T> {
  return withScrollIntoView(async () => {
    await user.click(trigger);
    const listbox = await screen.findByRole('listbox');
    const result = await inspect(listbox);
    await user.keyboard('{Escape}');
    return result;
  });
}

/** Abre o painel, lê as opções e fecha sem escolher. */
export async function readOptions(user: User, trigger: HTMLElement): Promise<Array<{ value: string; label: string; disabled: boolean }>> {
  return withOpenSelect(user, trigger, (listbox) => within(listbox).getAllByRole('option').map((element) => ({
    value: element.getAttribute('data-value') ?? '',
    label: element.textContent ?? '',
    disabled: element.hasAttribute('data-disabled'),
  })));
}

export function selectedValue(trigger: HTMLElement): string {
  return trigger.getAttribute('data-value') ?? '';
}

export function expectSelectValue(trigger: HTMLElement, value: string): void {
  expect(trigger).toHaveAttribute('data-value', value);
}
