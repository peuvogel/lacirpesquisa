import { useState } from 'react';
import { fireEvent, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { StudyContextBar } from './StudyContextBar';
import { EMPTY_STUDY_CONTEXT, formatStudyContextSubtitle, type StudyContext } from './studyContext';
import { BRAZIL_UF_OPTIONS, WORLD_COUNTRY_OPTIONS, detectTableStudyContext } from './studyContextCatalog';

function ControlledBar({
  testKey,
  columns,
  rows,
  embedded,
  initial = EMPTY_STUDY_CONTEXT,
  detectedCids,
}: {
  testKey: string;
  columns?: string[];
  rows?: string[][];
  embedded?: boolean;
  initial?: StudyContext;
  detectedCids?: StudyContext['cids'];
}) {
  const [ctx, setCtx] = useState<StudyContext>(initial);
  return (
    <div>
      <StudyContextBar
        testKey={testKey}
        value={ctx}
        onChange={setCtx}
        columns={columns}
        rows={rows}
        embedded={embedded}
        detectedCids={detectedCids}
      />
      <p data-testid="summary">{formatStudyContextSubtitle(ctx)}</p>
    </div>
  );
}

describe('StudyContextBar', () => {
  it('seleciona e desmarca CIDs na árvore do filtro sem fechar a busca', async () => {
    const user = userEvent.setup();
    render(<ControlledBar testKey="t-student" />);
    await user.click(screen.getByRole('button', { name: /Doenças e CID-10:/ }));
    const input = screen.getByRole('textbox', { name: /Pesquisar doença ou CID-10/ });
    await user.type(input, 'I21');
    await user.click(screen.getByRole('checkbox', { name: /Infarto agudo do miocárdio/ }));
    expect(screen.getByTestId('summary')).toHaveTextContent('I21-I22 · Infarto agudo do miocárdio');
    expect(input).toHaveValue('I21');
    expect(screen.getByRole('checkbox', { name: /Infarto agudo do miocárdio/ })).toHaveAttribute('aria-checked', 'true');
    await user.click(screen.getByRole('checkbox', { name: /Infarto agudo do miocárdio/ }));
    expect(screen.getByTestId('summary')).not.toHaveTextContent('Infarto agudo do miocárdio');
  });

  it('adapta rótulos e sugestões de colunas conforme o teste ativo', async () => {
    const user = userEvent.setup();
    render(<ControlledBar testKey="advanced-cox" columns={['tempo', 'evento', 'grupo']} />);

    await user.click(screen.getByRole('button', { name: 'Variáveis' }));
    expect(screen.getByRole('button', { name: /Grupos \/ braços de seguimento:/ })).toBeVisible();
    expect(screen.getByLabelText('Evento, tempo e covariáveis')).toBeVisible();

    await user.click(screen.getByRole('button', { name: '+ evento' }));
    expect(screen.getByTestId('summary').textContent).toContain('evento');
  });

  it('usa a árvore original para selecionar estados, países e períodos', async () => {
    const user = userEvent.setup();
    expect(BRAZIL_UF_OPTIONS).toHaveLength(27);
    expect(WORLD_COUNTRY_OPTIONS.length).toBeGreaterThan(200);
    render(<ControlledBar testKey="advanced-linear" embedded />);
    await user.click(screen.getByRole('button', { name: /Unidades \/ países \/ estratos:/ }));
    await user.click(screen.getByRole('button', { name: 'Expandir Estados do Brasil (27)' }));
    await user.click(screen.getByRole('checkbox', { name: /São Paulo/ }));
    const search = screen.getByRole('textbox', { name: 'Pesquisar grupos ou locais…' });
    await user.type(search, 'Portugal');
    await user.click(screen.getByRole('checkbox', { name: /Portugal/ }));
    expect(screen.getByTestId('summary')).toHaveTextContent('São Paulo, Portugal');
    await user.keyboard('{Escape}');
    await user.click(screen.getByRole('button', { name: /Anos:/ }));
    await user.type(screen.getByRole('textbox', { name: 'Pesquisar ano…' }), '2020');
    await user.click(screen.getByRole('checkbox', { name: /2020/ }));
    expect(screen.getByTestId('summary')).toHaveTextContent('2020');
  });

  it('preenche grupos e anos automaticamente, permite seleção parcial e respeita Limpar contexto', async () => {
    const user = userEvent.setup();
    const rows = [['SP', '2010', '120'], ['RJ', '2015', '140'], ['MG', '2018', '110'], ['BA', '2021', '95'], ['RS', '2025', '130']];
    render(<ControlledBar testKey="advanced-linear" embedded columns={['uf', 'ano', 'internacoes']} rows={rows} />);
    expect(screen.getByTestId('summary')).toHaveTextContent('Brasil (5 UFs)');
    expect(screen.getByTestId('summary')).toHaveTextContent('2010–2025');
    await user.click(screen.getByRole('button', { name: /Unidades \/ países \/ estratos:/ }));
    expect(screen.getByRole('checkbox', { name: /Brasil \(5 UFs\)/ })).toHaveAttribute('aria-checked', 'true');
    await user.click(screen.getByRole('button', { name: 'Expandir Brasil (5 UFs)' }));
    await user.click(screen.getByRole('checkbox', { name: /São Paulo/ }));
    expect(screen.getByRole('checkbox', { name: /Brasil \(5 UFs\)/ })).toHaveAttribute('aria-checked', 'mixed');
    expect(screen.getByTestId('summary')).not.toHaveTextContent('São Paulo');
    await user.keyboard('{Escape}');
    await user.click(screen.getByRole('button', { name: 'Limpar contexto' }));
    expect(screen.getByTestId('summary')).toBeEmptyDOMElement();
    await user.click(screen.getByRole('button', { name: /Unidades \/ países \/ estratos:/ }));
    expect(screen.getByRole('checkbox', { name: /Brasil \(5 UFs\)/ })).toHaveAttribute('aria-checked', 'false');
  });

  it('detecta países e intervalo mensal de datas na tabela', () => {
    const detected = detectTableStudyContext({
      headers: ['pais', 'competencia', 'mortalidade'],
      rows: [
        ['Brazil', '2019-01', '12.4'],
        ['Argentina', '2021-06', '10.1'],
        ['Chile', '2024-12', '8.7'],
      ],
    });

    expect(detected.groupsLabel).toBe('Argentina, Brasil, Chile');
    expect(detected.studyNote).toBe('2019–2024');
    expect(detected.periodOptions.some((opt) => opt.label === '2019-01–2024-12')).toBe(true);
  });

  it('resume as doenças no gatilho e mostra as restantes como no filtro de tópicos', async () => {
    const user = userEvent.setup();
    const cids = [
      { code: 'A03', label: 'Shiguelose' }, { code: 'I21', label: 'Infarto' },
      { code: 'J45', label: 'Asma' }, { code: 'J18', label: 'Pneumonia' }, { code: 'G45', label: 'AVC transitório' },
    ];
    render(<ControlledBar testKey="advanced-linear" embedded initial={{ cids }} />);
    const more = screen.getByTestId('filter-trigger-more');
    expect(more).toHaveTextContent('+4');
    await user.hover(more);
    const tooltip = screen.getByRole('tooltip');
    expect(tooltip).toHaveTextContent('J18 · Pneumonia');
    expect(tooltip).toHaveTextContent('J45 · Asma');
  });
});


it('preenche CIDs da tabela, preserva escolhas manuais e atualiza somente os automáticos', async () => {
  const user = userEvent.setup();
  const initial: StudyContext = { cids: [{ code: 'E11', label: 'Escolha manual' }] };
  const { rerender } = render(<ControlledBar testKey="advanced-linear" initial={initial} columns={['cid10_principal']} rows={ [['I219'], ['I21.9']] } />);
  expect(screen.getByTestId('summary')).toHaveTextContent('I21.9');
  expect(screen.getByTestId('summary')).toHaveTextContent('Escolha manual');
  rerender(<ControlledBar testKey="advanced-linear" initial={initial} columns={['DIAG_PRINC']} rows={ [['C349']] } />);
  expect(screen.getByTestId('summary')).toHaveTextContent('C34.9');
  expect(screen.getByTestId('summary')).not.toHaveTextContent('I21.9');
  expect(screen.getByTestId('summary')).toHaveTextContent('Escolha manual');
  await user.click(screen.getByRole('button', { name: 'Limpar contexto' }));
  expect(screen.getByTestId('summary')).toBeEmptyDOMElement();
  rerender(<ControlledBar testKey="advanced-linear" initial={initial} columns={['DIAG_PRINC']} rows={ [['C349']] } />);
  expect(screen.getByTestId('summary')).toBeEmptyDOMElement();
});

it('usa os CIDs da inspeção completa quando a prévia contém só 12 linhas', () => {
  render(<ControlledBar testKey="advanced-linear" columns={['cid10_principal']} rows={ [['I219']] }
    detectedCids={[{ code: 'I21.9', label: 'Infarto', origin: 'table', count: 19999, sourceColumn: 'cid10_principal' }, { code: 'C34.9', label: 'Neoplasia', origin: 'table', count: 1, sourceColumn: 'cid10_principal' }]} />);
  expect(screen.getByTestId('summary')).toHaveTextContent('C34.9');
  expect(screen.getByTestId('summary')).toHaveTextContent('I21.9');
});


it('abre uma lista grande de CIDs com poucos campos e permite buscar o último código', () => {
  const cids = Array.from({ length: 20_000 }, (_, i) => ({ code: `${String.fromCharCode(65 + Math.floor(i / 10000))}${String(Math.floor(i / 100) % 100).padStart(2, '0')}.${String(i % 100).padStart(2, '0')}`, label: `Condição ${i}` }));
  render(<ControlledBar testKey="advanced-linear" initial={{ cids }} />);
  fireEvent.click(screen.getByRole('button', { name: /Doenças e CID-10:/ }));
  expect(screen.getAllByRole('checkbox').length).toBeLessThan(50);
  fireEvent.change(screen.getByRole('textbox', { name: /Pesquisar doença ou CID-10/ }), { target: { value: 'Condição 19999' } });
  expect(screen.getByRole('checkbox', { name: /Condição 19999/ })).toBeInTheDocument();
});
