import { fireEvent, render, screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import type { DatasetProfile } from '@/features/advanced-analysis/dataset';
import { profileUfColumn } from '@/geo/brazilianUf';
import { ColumnPreviewTable } from '@/routes/estatistica/ColumnPreviewTable';
import { IdentifiedGeographyPanel } from './IdentifiedGeographyPanel';

describe('IdentifiedGeographyPanel e tooltip de variáveis coletadas', () => {
  const rows = [
    ['SP', '2010', '65', ''],
    ['SP', '2012', '70', '120'],
    ['SP', '2025', '88', '240'],
    ['BA', '2015', '72', '95'],
    ['BA', '2020', '', '110'],
  ];

  const profile: DatasetProfile = {
    name: 'painel-uf.csv',
    rowsTotal: rows.length,
    emptyRows: 0,
    fingerprint: 'f'.repeat(64),
    previewRows: rows,
    columns: [
      { name: 'uf', kind: 'categorical', missing: 0, geography: profileUfColumn('uf', rows, 0) },
      { name: 'ano', kind: 'numeric', missing: 0 },
      { name: 'cobertura_aps', kind: 'numeric', missing: 1 },
      { name: 'internacoes', kind: 'numeric', missing: 1 },
    ],
  };

  it('mostra tooltip no hover de cada estado com as variáveis coletadas e seus respectivos períodos', () => {
    const { container } = render(<IdentifiedGeographyPanel profile={profile} rows={rows} />);

    // Sem <title> nativo dentro do SVG para evitar tooltip duplicada do navegador
    expect(container.querySelectorAll('svg title')).toHaveLength(0);

    const spPath = screen.getByRole('button', { name: /São Paulo \(SP\) — na base/i });
    fireEvent.mouseEnter(spPath, { clientX: 120, clientY: 120 });

    const tooltip = screen.getByRole('tooltip');
    expect(tooltip).toHaveTextContent('SP · São Paulo');
    expect(tooltip).toHaveTextContent('cobertura_aps');
    expect(tooltip).toHaveTextContent('2010–2025');
    expect(tooltip).toHaveTextContent('internacoes');
    expect(tooltip).toHaveTextContent('2012–2025');

    const baPath = screen.getByRole('button', { name: /Bahia \(BA\) — na base/i });
    fireEvent.mouseEnter(baPath, { clientX: 140, clientY: 100 });
    expect(tooltip).toHaveTextContent('BA · Bahia');
    expect(tooltip).toHaveTextContent('cobertura_aps');
    expect(tooltip).toHaveTextContent('2015');
    expect(tooltip).toHaveTextContent('2015–2020');

    const acPath = screen.getByRole('button', { name: /Acre \(AC\)\. Clique para ver municípios/i });
    fireEvent.mouseEnter(acPath, { clientX: 50, clientY: 80 });
    expect(tooltip).toHaveTextContent('AC · Acre');
    expect(tooltip).toHaveTextContent(/sem registros/i);
  });

  it('troca o mapa plano pelo globo (o mesmo do coletor), com as UFs da base', async () => {
    render(<IdentifiedGeographyPanel profile={profile} rows={rows} />);
    const vista = screen.getByRole('group', { name: 'Visualização do mapa' });
    expect(within(vista).getByRole('button', { name: 'Mapa plano' })).toHaveAttribute('aria-pressed', 'true');
    fireEvent.click(within(vista).getByRole('button', { name: 'Globo' }));
    expect(within(vista).getByRole('button', { name: 'Globo' })).toHaveAttribute('aria-pressed', 'true');
    expect(await screen.findByRole('region', { name: 'Globo do Brasil com os estados e municípios da base' }, { timeout: 5000 })).toBeInTheDocument();
    expect(screen.queryByRole('group', { name: /filtrar mapa por região do brasil/i })).not.toBeInTheDocument();
    expect(screen.getByText(/Mapa · Brasil \(2 UFs na base\)/)).toBeInTheDocument();
  });

  it('exibe Estados identificados automaticamente em ColumnPreviewTable (testes básicos) apenas quando há UFs na base', () => {
    const { rerender } = render(
      <ColumnPreviewTable
        headers={['uf', 'ano', 'cobertura_aps', 'internacoes']}
        bodyRows={rows}
        showActions
      />,
    );

    const geoSection = screen.getByRole('region', { name: 'Estados identificados' });
    expect(within(geoSection).getByRole('img', { name: 'Mapa do Brasil com estados identificados' })).toBeVisible();

    rerender(
      <ColumnPreviewTable
        headers={['grupo', 'valor']}
        bodyRows={[['Controle', '10'], ['Intervenção', '20']]}
        showActions
      />,
    );

    expect(screen.queryByRole('region', { name: 'Estados identificados' })).not.toBeInTheDocument();
  });

  it('permite dividir e filtrar o mapa por regiões do Brasil (Norte, Nordeste, Centro-Oeste, Sudeste e Sul)', () => {
    render(<IdentifiedGeographyPanel profile={profile} rows={rows} />);

    // Alterna para visão "Por regiões"
    fireEvent.click(screen.getByRole('button', { name: 'Por regiões' }));
    expect(screen.getByRole('img', { name: 'Mapa do Brasil dividido por regiões' })).toBeVisible();
    expect(screen.getByText(/2 regiões na base/)).toBeVisible();

    // Hover na Região Sudeste agrega as variáveis e UFs da região
    const sePath = screen.getAllByRole('button', { name: /Região Sudeste/i })[0]!;
    fireEvent.mouseEnter(sePath, { clientX: 120, clientY: 120 });
    const tooltip = screen.getByRole('tooltip');
    expect(tooltip).toHaveTextContent('Região Sudeste');
    expect(tooltip).toHaveTextContent('1/4 UFs');
    expect(tooltip).toHaveTextContent('UFs: SP');
    expect(tooltip).toHaveTextContent('cobertura_aps');
    expect(tooltip).toHaveTextContent('2010–2025');

    // Filtra diretamente para a região Nordeste pelos atalhos de região
    const regionFilterGroup = screen.getByRole('group', { name: /filtrar mapa por região do brasil/i });
    fireEvent.click(within(regionFilterGroup).getByRole('button', { name: /Nordeste/i }));
    expect(screen.getByRole('img', { name: /Mapa da região Nordeste/i })).toBeVisible();
    expect(screen.getByRole('button', { name: /Bahia \(BA\) — na base/i })).toBeVisible();

    // Seleciona região e Brasil inteiro pelo modal de árvore (Mneuma)
    const trigger = screen.getByRole('button', { name: /Visualizar Brasil, região ou municípios de uma UF/i });
    fireEvent.click(trigger);
    const dialog = screen.getByRole('dialog', { name: /Visualizar Brasil, região ou municípios de uma UF/i });
    expect(dialog).toBeVisible();
    fireEvent.click(within(dialog).getByText('Região Sudeste'));
    expect(screen.getByRole('img', { name: /Mapa da região Sudeste/i })).toBeVisible();

    fireEvent.click(screen.getByRole('button', { name: /Visualizar Brasil, região ou municípios de uma UF/i }));
    const dialogReset = screen.getByRole('dialog', { name: /Visualizar Brasil, região ou municípios de uma UF/i });
    fireEvent.click(within(dialogReset).getByText('Brasil inteiro'));
    expect(screen.getByRole('img', { name: 'Mapa do Brasil dividido por regiões' })).toBeVisible();
  });
});

