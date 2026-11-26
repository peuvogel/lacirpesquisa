import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import type { DatasetProfile } from '@/features/advanced-analysis/dataset';
import { selectWheelOption } from '@/test/wheelPicker';
import { IdentifiedGeographyPanel } from './IdentifiedGeographyPanel';
import { JoinStep } from './JoinStep';
import { WheelField } from './WheelField';

import { chooseOption } from '@/test/selectMenu';
const leftProfile: DatasetProfile = {
  name: 'principal.csv',
  rowsTotal: 10,
  emptyRows: 0,
  fingerprint: 'd'.repeat(64),
  previewRows: [['SP', '12']],
  columns: [
    { name: 'uf', kind: 'categorical', missing: 0, geography: { kind: 'uf', evidence: 'header', matched: 10, unknown: 0, ambiguous: 0, states: ['SP'] } },
    { name: 'internacoes', kind: 'numeric', missing: 0 },
  ],
  columnStats: {},
};

const rightProfile: DatasetProfile = {
  name: 'auxiliar.csv',
  rowsTotal: 10,
  emptyRows: 0,
  fingerprint: 'e'.repeat(64),
  previewRows: [['SP', '11000000', '72']],
  columns: [
    { name: 'uf_aux', kind: 'categorical', missing: 0, geography: { kind: 'uf', evidence: 'header', matched: 10, unknown: 0, ambiguous: 0, states: ['SP'] } },
    { name: 'populacao', kind: 'numeric', missing: 0 },
    { name: 'cobertura', kind: 'numeric', missing: 0 },
  ],
  columnStats: {},
};

describe('WheelField', () => {
  it('alterna opções pela roleta e respeita o estado bloqueado', async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();

    render(
      <WheelField
        lockable
        label="Permutações"
        options={[
          { value: '199', label: '199' },
          { value: '999', label: '999', className: 'text-teal-400 font-extrabold' },
          { value: '1999', label: '1999' },
        ]}
        value="999"
        readout="999 permutações"
        onChange={onChange}
      />,
    );

    expect(screen.getByText('999 permutações')).toBeVisible();
    await selectWheelOption(user, 'Permutações', '1999');
    expect(onChange).toHaveBeenCalledWith('1999');

    await user.click(screen.getByRole('button', { name: 'Bloquear Permutações' }));
    expect(screen.getByRole('button', { name: 'Desbloquear Permutações' })).toHaveAttribute('aria-pressed', 'true');
  });
});

describe('JoinStep', () => {
  it('usa checkbox sem acordeão para abrir a área de base auxiliar e permite selecionar colunas', async () => {
    const user = userEvent.setup();
    const onLoad = vi.fn();
    const onJoin = vi.fn();
    const onClearAuxiliary = vi.fn();

    const view = render(
      <JoinStep
        left={leftProfile}
        disabled={false}
        onLoad={onLoad}
        onJoin={onJoin}
        onClearAuxiliary={onClearAuxiliary}
      />,
    );

    expect(view.container.querySelector('details')).toBeNull();
    const toggle = screen.getByRole('checkbox', { name: 'Cruzar com outra base' });
    expect(toggle).not.toBeChecked();
    expect(screen.queryByText(/Arraste um CSV, TSV, TXT, XLSX ou Parquet auxiliar/i)).not.toBeInTheDocument();

    await user.click(screen.getByText('Cruzar com outra base'));
    expect(toggle).toBeChecked();
    expect(screen.getByText(/Arraste um CSV, TSV, TXT, XLSX ou Parquet auxiliar/i)).toBeVisible();

    const fileInput = view.container.querySelector('input[type="file"]') as HTMLInputElement;
    await user.upload(fileInput, new File(['uf_aux;populacao\nSP;1000'], 'auxiliar.csv'));
    expect(onLoad).toHaveBeenCalledTimes(1);

    view.rerender(
      <JoinStep
        left={leftProfile}
        right={rightProfile}
        disabled={false}
        onLoad={onLoad}
        onJoin={onJoin}
        onClearAuxiliary={onClearAuxiliary}
      />,
    );

    expect(screen.getByText('auxiliar.csv')).toBeVisible();
    expect(screen.getByText(/10 observações · 3 colunas/i)).toBeVisible();

    await chooseOption(user, screen.getByLabelText('Chave 1 na base principal'), 'uf');
    await chooseOption(user, screen.getByLabelText('Chave 1 na base auxiliar'), 'uf_aux');
    await user.click(screen.getByRole('button', { name: 'Selecionar todas' }));

    const applyButton = screen.getByRole('button', { name: 'Cruzar bases' });
    expect(applyButton).toBeEnabled();
    await user.click(applyButton);

    expect(onJoin).toHaveBeenCalledWith({
      keys: [{ left: 'uf', right: 'uf_aux', format: 'uf' }],
      columns: ['uf_aux', 'populacao', 'cobertura'],
    });

    await user.click(toggle);
    expect(toggle).not.toBeChecked();
    expect(onClearAuxiliary).toHaveBeenCalledTimes(1);
    expect(screen.queryByText(/As linhas da base principal são preservadas/i)).not.toBeInTheDocument();
  });
});

describe('IdentifiedGeographyPanel', () => {
  it('exibe Estados identificados sempre aberto com o mapa do Brasil/municípios à direita sem acordeão', async () => {
    const user = userEvent.setup();
    const ufProfile: DatasetProfile = {
      name: 'estados.csv',
      rowsTotal: 2,
      emptyRows: 0,
      fingerprint: 'f'.repeat(64),
      previewRows: [['BA'], ['SP']],
      columns: [
        {
          name: 'Estado',
          kind: 'categorical',
          missing: 0,
          geography: { kind: 'uf', evidence: 'header', matched: 2, unknown: 0, ambiguous: 0, states: ['BA', 'SP'] },
        },
      ],
      columnStats: {},
    };

    const view = render(<IdentifiedGeographyPanel profile={ufProfile} rows={ufProfile.previewRows} />);
    expect(view.container.querySelector('details')).toBeNull();
    expect(screen.getByRole('heading', { name: 'Estados identificados' })).toBeVisible();
    expect(screen.getByText('2 reconhecidos · 0 sem correspondência · 0 ambíguos')).toBeVisible();
    expect(screen.getByRole('img', { name: 'Mapa do Brasil com estados identificados' })).toBeVisible();

    await user.click(screen.getByRole('button', { name: 'BA · Bahia · IBGE 29' }));
    expect(await screen.findByRole('img', { name: 'Mapa de municípios de Bahia (BA)' })).toBeVisible();
    expect(await screen.findByRole('button', { name: /Salvador · IBGE 2927408/i })).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Brasil' }));
    expect(screen.getByRole('img', { name: 'Mapa do Brasil com estados identificados' })).toBeVisible();
  });

  it('reconhece municípios IBGE (6 e 7 dígitos) e permite abrir o mapa municipal diretamente', async () => {
    const user = userEvent.setup();
    const muniProfile: DatasetProfile = {
      name: 'municipios.csv',
      rowsTotal: 2,
      emptyRows: 0,
      fingerprint: 'a'.repeat(64),
      previewRows: [['292740', '10'], ['2910800', '15']],
      columns: [
        { name: 'codmun6', kind: 'identifier', missing: 0 },
        { name: 'internacoes', kind: 'numeric', missing: 0 },
      ],
      columnStats: {},
    };

    render(<IdentifiedGeographyPanel profile={muniProfile} rows={muniProfile.previewRows} />);
    expect(screen.getByRole('heading', { name: 'Municípios identificados' })).toBeVisible();
    expect(screen.getByText(/Salvador · BA · IBGE 2927408/i)).toBeVisible();
    expect(screen.getByText(/Feira de Santana · BA · IBGE 2910800/i)).toBeVisible();

    await user.click(screen.getByRole('button', { name: /Salvador · BA · IBGE 2927408/i }));
    expect(await screen.findByRole('img', { name: 'Mapa de municípios de Bahia (BA)' })).toBeVisible();
  });
});
