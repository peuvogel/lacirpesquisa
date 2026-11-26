import { describe, expect, it, vi } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

import { useState } from 'react';

import {
  createTableDocument,
  setTableColumnType,
  setTableRoleBinding,
  type TableDocument,
} from '@/shared/data-input/tableDocument';
import { chooseOption, expectSelectValue, readOptions, selectedValue } from '@/test/selectMenu';
import { TABULAR_OPTIONS as logisticaOptions } from '@/features/tests/logistica/logisticaConfig';
import { RoleBindingPanel } from './RoleBindingPanel';
import { roleExample, roleHelp, roleLabel } from './roleHelp';

const tStudentOptions = {
  aliases: { grupo_a: ['grupo_a'], grupo_b: ['grupo_b'] },
  requiredKeys: ['grupo_a', 'grupo_b'],
  numericKeys: ['grupo_a', 'grupo_b'],
};

const poissonOptions = {
  aliases: { contagem: ['casos'], preditor: ['ano'], offset_exposure: ['populacao'] },
  requiredKeys: ['contagem', 'preditor'],
  numericKeys: ['contagem', 'preditor', 'offset_exposure'],
};

function renderPanel() {
  const document = createTableDocument(
    ['casos', 'ano', 'populacao'],
    [['10', '2020', '1000']],
    'colado',
    () => 'doc-roles',
  );
  return render(
    <RoleBindingPanel
      document={document}
      testId="poisson"
      tabularOptions={poissonOptions}
      onDocumentChange={vi.fn()}
    />,
  );
}

describe('roleLabel', () => {
  it('renders known roles capitalised and accented', () => {
    expect(roleLabel('preditor')).toBe('Preditor');
    expect(roleLabel('offset_exposure')).toBe('Exposição (offset)');
    expect(roleLabel('desfecho_binario')).toBe('Desfecho binário');
    expect(roleLabel('variavel_x')).toBe('Variável X');
  });

  it('capitalises an unknown role instead of leaving it bare', () => {
    expect(roleLabel('alguma_coisa')).toBe('Alguma coisa');
  });
});

describe('roleHelp', () => {
  it('prefers the per-test wording when the role changes meaning', () => {
    expect(roleHelp('prais-winsten', 'variavel_y')).not.toBe(roleHelp('correlacao', 'variavel_y'));
  });

  it('falls back to the generic wording for a test without an override', () => {
    expect(roleHelp('correlacao', 'id')).toBe(roleHelp('t-student', 'id'));
  });
});

describe('roleExample', () => {
  it('prefers the per-test example when the role changes meaning', () => {
    expect(roleExample('correlacao', 'variavel_y')).not.toBe(
      roleExample('prais-winsten', 'variavel_y'),
    );
  });

  it('falls back to the generic example for a test without an override', () => {
    expect(roleExample('correlacao', 'id')).toBe(roleExample('t-student', 'id'));
  });

  it('has nothing to show for a role nobody wrote about', () => {
    expect(roleExample('poisson', 'alguma_coisa')).toBeUndefined();
  });
});

describe('RoleBindingPanel', () => {
  it('links a missing required role to a stable corrective error', () => {
    const initial = createTableDocument(
      ['casos', 'ano', 'populacao'],
      [['10', '2020', '1000']],
      'colado',
      () => 'doc-missing-role',
    );
    const table = setTableRoleBinding(initial, 'poisson', 'contagem', null);
    const view = render(
      <RoleBindingPanel
        document={table}
        testId="poisson"
        tabularOptions={poissonOptions}
        onDocumentChange={vi.fn()}
      />,
    );

    const control = screen.getByLabelText('Vincular Contagem');
    const errorId = control.getAttribute('aria-describedby');
    expect(control).toHaveAttribute('aria-invalid', 'true');
    expect(errorId).toBeTruthy();
    expect(document.getElementById(errorId!)).toHaveAttribute('role', 'alert');

    view.rerender(
      <RoleBindingPanel
        document={table}
        testId="poisson"
        tabularOptions={poissonOptions}
        onDocumentChange={vi.fn()}
      />,
    );
    expect(screen.getByLabelText('Vincular Contagem')).toHaveAttribute('aria-describedby', errorId);
  });

  it('links an explicitly incompatible numeric role to a corrective error', () => {
    const initial = createTableDocument(
      ['casos', 'ano'],
      [['dez', '2020']],
      'colado',
      () => 'doc-wrong-type',
    );
    const typed = setTableColumnType(initial, initial.columns[0]!.id, 'categorica');
    const table = setTableRoleBinding(typed, 'poisson', 'contagem', typed.columns[0]!.id);
    render(
      <RoleBindingPanel
        document={table}
        testId="poisson"
        tabularOptions={poissonOptions}
        onDocumentChange={vi.fn()}
      />,
    );

    const control = screen.getByLabelText('Vincular Contagem');
    const errorId = control.getAttribute('aria-describedby');
    expect(control).toHaveAttribute('aria-invalid', 'true');
    expect(errorId).toBeTruthy();
    expect(document.getElementById(errorId!)).toHaveTextContent(/valores incompatíveis/i);
  });

  it('does not mark valid missing observations as incompatible', () => {
    const table = createTableDocument(
      ['grupo_a', 'grupo_b'],
      [['1', '2'], ['', '3'], ['3', '4']],
      'colado',
      () => 'doc-valid-missing',
    );
    render(
      <RoleBindingPanel
        document={table}
        testId="t-student"
        tabularOptions={tStudentOptions}
        onDocumentChange={vi.fn()}
      />,
    );

    expect(screen.getByLabelText('Vincular Grupo A')).not.toHaveAttribute('aria-invalid', 'true');
    expect(screen.getByLabelText('Vincular Grupo B')).not.toHaveAttribute('aria-invalid', 'true');
  });

  it('labels each selector with the friendly role name', () => {
    renderPanel();

    expect(screen.getByLabelText('Vincular Contagem')).toBeInTheDocument();
    expect(screen.getByLabelText('Vincular Preditor')).toBeInTheDocument();
    expect(screen.getByLabelText('Vincular Exposição (offset)')).toBeInTheDocument();
  });

  it('explains every role of the current test behind the info button', async () => {
    const user = userEvent.setup();
    renderPanel();

    expect(screen.queryByText(roleHelp('poisson', 'contagem'))).not.toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'O que significa cada papel' }));

    expect(await screen.findByText(roleHelp('poisson', 'contagem'))).toBeInTheDocument();
    expect(screen.getByText(roleHelp('poisson', 'preditor'))).toBeInTheDocument();
    expect(screen.getByText(roleHelp('poisson', 'offset_exposure'))).toBeInTheDocument();
  });

  it('shows a concrete example next to each definition', async () => {
    const user = userEvent.setup();
    renderPanel();

    await user.click(screen.getByRole('button', { name: 'O que significa cada papel' }));

    expect(await screen.findByText(roleExample('poisson', 'contagem')!)).toBeInTheDocument();
    expect(screen.getByText(roleExample('poisson', 'offset_exposure')!)).toBeInTheDocument();
  });

  it('restores every role to auto-detection, and offers that only when there is something to undo', async () => {
    const user = userEvent.setup();

    function Harness() {
      const [document, setDocument] = useState<TableDocument>(() => createTableDocument(
        ['casos', 'ano', 'populacao'],
        [['10', '2020', '1000']],
        'colado',
        () => 'doc-roles',
      ));
      return (
        <RoleBindingPanel
          document={document}
          testId="poisson"
          tabularOptions={poissonOptions}
          onDocumentChange={setDocument}
        />
      );
    }

    render(<Harness />);
    const restore = screen.getByRole('button', {
      name: 'Restaurar papéis para a detecção automática',
    });
    // Nada escolhido à mão ainda: não há padrão a restaurar.
    expect(restore).toBeDisabled();

    const suggested = selectedValue(screen.getByLabelText('Vincular Contagem'));
    await chooseOption(user, screen.getByLabelText('Vincular Contagem'), 'doc-roles-col-2');
    expectSelectValue(screen.getByLabelText('Vincular Contagem'), 'doc-roles-col-2');
    expect(restore).toBeEnabled();

    await user.click(restore);
    // De volta à sugestão automática — e não à ausência de escolha.
    expectSelectValue(screen.getByLabelText('Vincular Contagem'), suggested);
    expect(restore).toBeDisabled();
  });
  it('bloqueia no desfecho binário as colunas importadas que não são binárias', async () => {
    const user = userEvent.setup();
    const table = createTableDocument(
      ['desfecho', 'obito', 'idade'],
      [['Norte', '1', '70'], ['Sul', '0', '40'], ['Nordeste', '1', '65'], ['Sudeste', '0', '52']],
      'colado',
      () => 'doc-binary',
    );
    render(
      <RoleBindingPanel
        document={table}
        testId="logistica"
        tabularOptions={logisticaOptions}
        onDocumentChange={vi.fn()}
      />,
    );

    // "desfecho" casa pelo nome, mas tem quatro regiões: não é sugerido. A única
    // coluna 0/1 livre ("obito") assume o papel.
    const control = screen.getByLabelText('Vincular Desfecho binário');
    expectSelectValue(control, 'doc-binary-col-2');
    expect(control).not.toHaveAttribute('aria-invalid', 'true');

    const options = await readOptions(user, control);
    expect(options.find(({ value }) => value === 'doc-binary-col-1')).toEqual(expect.objectContaining({
      disabled: true,
      label: expect.stringMatching(/desfecho · coluna 1 — mais de dois valores/),
    }));
    expect(options.find(({ value }) => value === 'doc-binary-col-3')).toEqual(expect.objectContaining({
      disabled: true,
      label: expect.stringMatching(/mais de dois valores/),
    }));
    expect(options.find(({ value }) => value === 'doc-binary-col-2')?.disabled).toBe(false);
    const quickPick = screen.getByRole('listbox', { name: 'Escolha rápida de Desfecho binário' });
    expect(within(quickPick).getByRole('option', { name: /^desfecho/ })).toHaveAttribute('aria-disabled', 'true');
  });

  it('explica o erro quando um vínculo antigo aponta para coluna não binária', () => {
    const initial = createTableDocument(
      ['regiao', 'idade'],
      [['Norte', '70'], ['Sul', '40'], ['Nordeste', '65']],
      'colado',
      () => 'doc-old-binding',
    );
    const table = setTableRoleBinding(initial, 'logistica', 'desfecho_binario', initial.columns[0]!.id);
    render(
      <RoleBindingPanel
        document={table}
        testId="logistica"
        tabularOptions={logisticaOptions}
        onDocumentChange={vi.fn()}
      />,
    );
    const control = screen.getByLabelText('Vincular Desfecho binário');
    expect(control).toHaveAttribute('aria-invalid', 'true');
    expect(document.getElementById(control.getAttribute('aria-describedby')!))
      .toHaveTextContent(/não serve: mais de dois valores.*0\/1 ou dois rótulos/);
  });
});
