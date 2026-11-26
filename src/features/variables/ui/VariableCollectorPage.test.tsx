import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { intersectionObservers } from '@/test/setup';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { VariableCollectorPage } from './VariableCollectorPage';

type User = ReturnType<typeof userEvent.setup>;

const pronta = () => screen.findByRole('heading', { name: '1. Doenças e desfechos' });

/** Abre "Doenças e procedimentos", busca e marca a doença (como faria o usuário). */
async function escolherDoenca(user: User, termo: string, nome: RegExp) {
  await user.click(screen.getByRole('button', { name: /^Doenças e procedimentos/ }));
  const dialog = await screen.findByRole('dialog', { name: 'Doenças e procedimentos' });
  await user.type(within(dialog).getByPlaceholderText(/Doença, sinônimo ou CID/), termo);
  await user.click(within(dialog).getAllByRole('checkbox', { name: nome })[0]!);
  await user.keyboard('{Escape}');
}

async function sergipe(user: User) {
  await user.type(screen.getByLabelText('Buscar município por nome ou código IBGE'), 'SE');
  await user.click(screen.getByRole('button', { name: 'Todos os municípios de Sergipe' }));
}

describe('página do coletor de variáveis', () => {
  it('calendário do período: verde onde todas as variáveis têm dados, amarelo onde falta alguma (e a dica diz qual)', async () => {
    const user = userEvent.setup();
    render(<VariableCollectorPage />);
    await pronta();
    await escolherDoenca(user, 'J86', /Empiema pleural/);
    const desfechos = screen.getByRole('group', { name: 'Desfechos de Empiema pleural' });
    await user.click(within(desfechos).getByRole('button', { name: 'Óbitos (causa básica)' }));
    await user.click(screen.getAllByRole('button', { name: 'Abrir calendário de meses' })[0]!);
    const meses = await screen.findByRole('group', { name: 'Meses de 2024' });
    expect(within(meses).getByRole('button', { name: /^maio de 2024: todas/ })).toHaveAttribute('data-cobertura', 'todas');
    for (let ano = 2024; ano > 2007; ano -= 1) await user.click(screen.getByRole('button', { name: 'Ano anterior' }));
    // 2007: o SIM já tem, o SIH (internações) só começa em 2008.
    const mes = within(screen.getByRole('group', { name: 'Meses de 2007' })).getByRole('button', { name: /^maio de 2007: faltam .*Empiema/ });
    expect(mes).toHaveAttribute('data-cobertura', 'parcial');
    await user.hover(mes);
    const dica = await screen.findByRole('tooltip', {}, { timeout: 2000 });
    expect(within(dica).getByText(/Internações.*Empiema|Empiema.*Internaç/i).closest('li')).toHaveClass('text-red-300');
    expect(dica).toHaveTextContent(/1 de 2 variáveis com dados/);
  });

  it('variável nova fora do período escolhido: borda vermelha ou amarela, lista do que falta e a página rola até o período', async () => {
    const user = userEvent.setup();
    render(<VariableCollectorPage />);
    await pronta();
    const inicio = screen.getByLabelText('Início (mês)');
    const fim = screen.getByLabelText('Fim (mês)');
    await user.clear(inicio); await user.type(inicio, '2000-01{Enter}');
    await user.clear(fim); await user.type(fim, '2005-12{Enter}');
    const periodo = document.querySelector<HTMLElement>('[data-campo="periodo"]')!;
    expect(periodo).not.toHaveAttribute('data-alerta');
    // Internações do SIH só existem a partir de 2008: nenhum dado em 2000–2005.
    await escolherDoenca(user, 'J86', /Empiema pleural/);
    await waitFor(() => expect(periodo).toHaveAttribute('data-alerta', 'nenhuma'));
    expect(within(periodo).getByRole('list', { name: 'Variáveis sem dados em parte do período' })).toHaveTextContent(/sem dados neste período \(só de jan\/2008/);
    await waitFor(() => expect(periodo).toHaveClass('lacir-campo-erro'));
    expect(inicio.parentElement).toHaveAttribute('data-alerta', 'nenhuma');
    // 2005–2010: parte sem dados (amarelo).
    await user.clear(fim); await user.type(fim, '2010-12{Enter}');
    expect(periodo).toHaveAttribute('data-alerta', 'parcial');
    await user.clear(inicio); await user.type(inicio, '2008-01{Enter}');
    expect(periodo).not.toHaveAttribute('data-alerta');
  });

  it('granularidade Dia: início e fim por dia, com calendário de dias e destaque do período', async () => {
    const user = userEvent.setup();
    render(<VariableCollectorPage />);
    await pronta();
    await user.click(within(screen.getByRole('radiogroup', { name: 'Granularidade de saída' })).getByRole('radio', { name: 'Dia' }));
    const inicio = screen.getByLabelText('Início (dia)');
    expect(inicio).toHaveValue('2024-01-01');
    expect(screen.getByLabelText('Fim (dia)')).toHaveValue('2024-12-31');
    await user.clear(inicio); await user.type(inicio, '15/01/2024{Enter}');
    expect(inicio).toHaveValue('2024-01-15');
    await user.click(screen.getAllByRole('button', { name: 'Abrir calendário de dias' })[0]!);
    const dias = await screen.findByRole('group', { name: 'Dias de janeiro de 2024' });
    expect(within(dias).getByRole('button', { name: '10 de janeiro de 2024' })).toHaveAttribute('data-periodo', 'fora');
    expect(within(dias).getByRole('button', { name: '20 de janeiro de 2024' })).toHaveAttribute('data-periodo', 'dentro');
    await user.click(within(dias).getByRole('button', { name: '20 de janeiro de 2024' }));
    expect(inicio).toHaveValue('2024-01-20');
  });

  it('busca do topo acha lugares: escolher "Serrinha (BA)" põe o município no território', async () => {
    const user = userEvent.setup();
    render(<VariableCollectorPage />);
    await pronta();
    await user.type(screen.getByRole('combobox', { name: 'Buscar qualquer variável' }), 'Serrinha');
    const lugares = await screen.findByRole('group', { name: 'Localização' });
    expect(within(lugares).getAllByRole('option').map((o) => o.textContent)[0]).toMatch(/^Serrinha \(BA\)município · BA/);
    await user.click(within(lugares).getAllByRole('option')[0]!);
    expect(screen.getByText(/município/, { selector: 'p[role="status"]' })).toHaveTextContent('1 município · 1 UF · 1 Região de Saúde');
    // E continua achando variáveis.
    const busca = screen.getByRole('combobox', { name: 'Buscar qualquer variável' });
    await user.clear(busca);
    await user.type(busca, 'altitude');
    expect(await screen.findByRole('group', { name: 'Território' })).toHaveTextContent(/Altitude/);
  });

  it('território só Serrinha (BA): a busca acha o município primeiro e a prévia traz só ele; a Região de Saúde tem outro nome', async () => {
    const user = userEvent.setup();
    render(<VariableCollectorPage />);
    await pronta();
    await escolherDoenca(user, 'J86', /Empiema pleural/);
    await user.type(screen.getByLabelText('Buscar município por nome ou código IBGE'), 'Serrinha');
    const lista = screen.getByRole('list', { name: 'Municípios encontrados' });
    expect(within(lista).getAllByRole('button').map((b) => b.textContent)).toEqual(['Serrinha (BA) 293050', 'Serrinha (RN) 241350', 'Serrinha dos Pintos (RN) 241355']);
    await user.click(within(lista).getByRole('button', { name: /^Serrinha \(BA\)/ }));
    expect(screen.getByText(/município/, { selector: 'p[role="status"]' })).toHaveTextContent('1 município · 1 UF · 1 Região de Saúde');

    await user.click(screen.getByRole('button', { name: 'Ver prévia' }));
    const dialog = await screen.findByRole('dialog', { name: 'Prévia da tabela' });
    expect(dialog).toHaveTextContent('Serrinha');
    expect(dialog).not.toHaveTextContent('Araci');
    await user.keyboard('{Escape}');

    // A árvore não mostra "Todos" marcado (o Brasil não foi escolhido) e a região aparece como Região de Saúde.
    await user.click(screen.getByRole('button', { name: /Região, UF ou Região de Saúde/ }));
    const arvore = await screen.findByTestId('topic-tree-scroll');
    expect(within(arvore).getByRole('checkbox', { name: 'Todos' })).toHaveAttribute('aria-checked', 'false');
    await user.type(screen.getByPlaceholderText('Buscar região, UF, Macro ou Região de Saúde…'), 'Serrinha');
    await user.click(within(arvore).getByRole('checkbox', { name: /Região de Saúde Serrinha/ }));
    await user.keyboard('{Escape}');
    expect(screen.getByLabelText('Territórios escolhidos')).toHaveTextContent('Região de Saúde Serrinha (BA)');
    expect(screen.getByText(/municípios/, { selector: 'p[role="status"]' })).toHaveTextContent('19 municípios · 1 UF · 1 Região de Saúde');
  });

  it('começa pelas doenças: acha por sinônimo, marca internações e mostra os outros desfechos', async () => {
    const user = userEvent.setup();
    render(<VariableCollectorPage />);
    await pronta();
    expect(screen.queryByRole('list', { name: 'Variáveis do catálogo' })).not.toBeInTheDocument();
    await escolherDoenca(user, 'piotórax', /Empiema pleural/);
    const desfechos = screen.getByRole('group', { name: 'Desfechos de Empiema pleural' });
    expect(within(desfechos).getByRole('button', { name: 'Internações' })).toHaveAttribute('aria-pressed', 'true');
    await user.click(within(desfechos).getByRole('button', { name: 'Óbitos (causa básica)' }));
    expect(screen.getByLabelText('Variáveis selecionadas').children.length).toBe(2);
    await user.click(within(desfechos).getByRole('button', { name: /Mais recortes/ }));
    expect(within(screen.getByRole('group', { name: 'Recortes específicos de Empiema pleural' })).getByRole('button', { name: /Empiema com fístula \(J86\.0\)/ })).toHaveAttribute('aria-pressed', 'false');
    await user.click(screen.getByRole('button', { name: 'Excluir Empiema pleural' }));
    expect(screen.getByText(/Nenhuma variável selecionada/)).toBeInTheDocument();
    // Ctrl+Z traz a linha de volta, com os mesmos desfechos.
    await user.keyboard('{Control>}z{/Control}');
    expect(screen.getByLabelText('Variáveis selecionadas').children.length).toBe(2);
  });

  it('busca, seleciona, define território, mostra alertas e gera o script com os botões abaixo do terminal', async () => {
    const user = userEvent.setup();
    render(<VariableCollectorPage />);
    expect(screen.getByRole('status')).toHaveTextContent(/Carregando catálogo/);
    await pronta();
    await escolherDoenca(user, 'J86', /Empiema pleural/);
    expect(screen.getByLabelText('Variáveis selecionadas').children.length).toBe(1);

    const generate = screen.getByRole('button', { name: /Gerar comando/ });
    expect(generate).toHaveAttribute('aria-disabled', 'true');
    // Sem território: nenhum aviso na tela; o botão só treme e leva ao campo do território.
    expect(screen.queryByText(/Escolha o território/)).not.toBeInTheDocument();
    // Com algo faltando, o botão treme e o campo do território fica em vermelho.
    await user.click(generate);
    expect(screen.getByRole('button', { name: /Gerar comando/ }).parentElement).toHaveClass('lacir-tremer');
    expect(document.querySelector('[data-campo="territorio"]')).toHaveClass('lacir-campo-erro');
    expect(screen.queryByText('lacir_coleta.py pronto')).not.toBeInTheDocument();
    await sergipe(user);
    expect(screen.getByText(/municípios/, { selector: 'p[role="status"]' })).toHaveTextContent('75 municípios · 1 UF · 7 Regiões de Saúde');

    const pronto = screen.getByRole('button', { name: /Gerar comando/ });
    expect(pronto).not.toHaveAttribute('aria-disabled');
    await user.click(pronto);
    await waitFor(() => expect(screen.getByText('lacir_coleta.py pronto')).toBeInTheDocument(), { timeout: 5000 });
    expect(screen.getByText(/montando conector SIH\/SUS…/)).toBeInTheDocument();
    const sistemas = await screen.findByRole('radiogroup', { name: 'Sistema do comando' });
    expect(within(sistemas).getAllByRole('radio').map((r) => r.textContent)).toEqual(['Windows', 'Mac', 'Linux']);
    expect(screen.getByRole('button', { name: /^Baixar lacir_coleta\.py$/ })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /^Copiar comando$/ })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Copiar para IA/ })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Tutorial de uso/ })).not.toBeInTheDocument();
    expect(screen.getByRole('table', { name: /Estimativa/ })).toHaveTextContent('SIH/SUS');

    await user.click(screen.getByRole('button', { name: 'Tutorial' }));
    const tutorial = await screen.findByRole('dialog', { name: /Tutorial: rodar a coleta/ });
    const nav = within(tutorial).getByRole('navigation', { name: 'Sistema operacional do tutorial' });
    await user.click(within(nav).getByRole('button', { name: 'Windows' }));
    expect(within(tutorial).getByRole('radiogroup', { name: 'Versão do Windows' })).toBeInTheDocument();
    await user.click(within(nav).getByRole('button', { name: 'Linux' }));
    expect(within(tutorial).queryByRole('radiogroup', { name: 'Versão do Windows' })).not.toBeInTheDocument();
    // "Problemas e soluções" fica na aba Ajuda do próprio tutorial (não mais solto embaixo da estimativa).
    expect(screen.queryByRole('region', { name: /^Problemas e soluções/ })).not.toBeInTheDocument();
    await user.click(within(tutorial).getByRole('tab', { name: 'Ajuda' }));
    expect(within(tutorial).getByRole('region', { name: 'Problemas e soluções: Linux' })).toBeInTheDocument();
    await user.click(within(tutorial).getByRole('tab', { name: 'Passo a passo' }));
    expect(within(tutorial).queryByRole('region', { name: /^Problemas e soluções/ })).not.toBeInTheDocument();
  });

  it('soma doenças numa coluna (união dos CIDs) pelo "Somar com", desagrupa e desfaz', async () => {
    const user = userEvent.setup();
    render(<VariableCollectorPage />);
    await pronta();
    await escolherDoenca(user, 'J86', /Empiema pleural/);
    await escolherDoenca(user, 'J90', /Derrame pleural/);
    await user.click(screen.getByRole('button', { name: 'Somar Empiema pleural com…' }));
    const menu = await screen.findByRole('dialog', { name: 'Somar Empiema pleural com' });
    await user.click(within(menu).getByRole('button', { name: 'Derrame pleural' }));
    const grupo = screen.getByRole('listitem', { name: 'Grupo Derrame pleural + Empiema pleural' });
    const nome = within(grupo).getByLabelText('Nome do grupo de doenças');
    await user.clear(nome);
    await user.type(nome, 'Infecções pleurais');
    const desfechos = within(grupo).getByRole('group', { name: 'Desfechos do grupo Infecções pleurais' });
    expect(within(desfechos).getByRole('button', { name: 'Internações' })).toHaveAttribute('aria-pressed', 'true');
    expect(within(desfechos).getByRole('button', { name: 'Óbitos (causa básica)' })).toBeDisabled();
    expect(screen.queryByRole('group', { name: 'Desfechos de Empiema pleural' })).not.toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Brasil inteiro' }));
    await user.click(screen.getByRole('button', { name: 'Ver prévia' }));
    const dialog = await screen.findByRole('dialog', { name: 'Prévia da tabela' });
    expect(dialog).toHaveTextContent('aih_infeccoes_pleurais');
    expect(dialog).not.toHaveTextContent('aih_j86_empiema');
    await user.keyboard('{Escape}');

    await user.click(within(grupo).getByRole('button', { name: 'Desagrupar Infecções pleurais' }));
    expect(screen.getByRole('group', { name: 'Desfechos de Empiema pleural' })).toBeInTheDocument();
    await user.keyboard('{Control>}z{/Control}');
    expect(screen.getByRole('listitem', { name: 'Grupo Infecções pleurais' })).toBeInTheDocument();
  });

  it('arrasta uma doença sobre outra para somar, duplica e exclui linhas', async () => {
    const user = userEvent.setup();
    render(<VariableCollectorPage />);
    await pronta();
    await escolherDoenca(user, 'J86', /Empiema pleural/);
    await escolherDoenca(user, 'J90', /Derrame pleural/);
    const lista = screen.getByRole('list', { name: 'Doenças escolhidas' });
    const empiema = within(lista).getByRole('listitem', { name: 'Empiema pleural' });
    const derrame = within(lista).getByRole('listitem', { name: 'Derrame pleural' });
    const dataTransfer = { setData: () => {}, getData: () => '', effectAllowed: '', dropEffect: '' };
    fireEvent.dragStart(empiema, { dataTransfer });
    fireEvent.dragOver(derrame, { dataTransfer });
    fireEvent.drop(derrame, { dataTransfer });
    expect(within(lista).getAllByRole('listitem').map((li) => li.getAttribute('aria-label'))).toEqual(['Grupo Derrame pleural + Empiema pleural']);

    await user.click(screen.getByRole('button', { name: 'Duplicar Derrame pleural + Empiema pleural' }));
    expect(within(lista).getAllByRole('listitem')).toHaveLength(2);
    expect(within(lista).getByRole('listitem', { name: 'Grupo Derrame pleural + Empiema pleural (cópia)' })).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Excluir Derrame pleural + Empiema pleural (cópia)' }));
    expect(within(lista).getAllByRole('listitem')).toHaveLength(1);
    await user.click(screen.getByRole('button', { name: 'Desfazer' }));
    expect(within(lista).getAllByRole('listitem')).toHaveLength(2);
  });

  it('escolhe o formato no passo 1 e, no microdado, os campos de cada registro', async () => {
    const user = userEvent.setup();
    render(<VariableCollectorPage />);
    await pronta();
    await escolherDoenca(user, 'J86', /Empiema pleural/);
    const formato = screen.getByRole('radiogroup', { name: 'Formato da saída' });
    expect(screen.getByRole('heading', { name: '1. Doenças e desfechos' }).closest('section')).toContainElement(formato);
    // As duas badges: clicar escolhe o formato e abre a grade de campos dele, com os campos-chave já marcados.
    expect(screen.queryByRole('group', { name: 'Campos de cada registro' })).not.toBeInTheDocument();
    const microdado = within(formato).getByRole('radio', { name: /^Microdado/ });
    await user.click(microdado);
    expect(microdado).toHaveAttribute('aria-checked', 'true');
    expect(microdado).toHaveAttribute('aria-expanded', 'true');
    const campos = screen.getByRole('group', { name: 'Campos de cada registro' });
    const sih = within(campos).getByRole('group', { name: 'Internação (SIH)' });
    expect(sih.className).toMatch(/grid-rows-3/);
    expect(within(sih).getByRole('checkbox', { name: 'Idade (anos)' })).toHaveAttribute('aria-checked', 'true');
    expect(within(sih).getByRole('checkbox', { name: 'CID-10 principal' })).toHaveAttribute('aria-checked', 'true');
    expect(within(sih).getByRole('checkbox', { name: 'Diárias de UTI' })).toHaveAttribute('aria-checked', 'false');
    await user.click(within(sih).getByRole('checkbox', { name: 'Diárias de UTI' }));
    expect(within(sih).getByRole('checkbox', { name: 'Diárias de UTI' })).toHaveAttribute('aria-checked', 'true');
    // Agregado mostra só o que agrega (médias e somas), também com os campos-chave.
    await user.click(within(formato).getByRole('radio', { name: /^Agregado/ }));
    const medidas = screen.getByRole('group', { name: 'Medidas por linha' });
    expect(within(medidas).queryByRole('checkbox', { name: 'Sexo' })).not.toBeInTheDocument();
    expect(within(medidas).getByRole('checkbox', { name: 'Permanência (dias)' })).toHaveAttribute('aria-checked', 'true');
    // Clicar de novo no formato ativo recolhe a grade.
    await user.click(within(formato).getByRole('radio', { name: /^Agregado/ }));
    expect(within(formato).getByRole('radio', { name: /^Agregado/ })).toHaveAttribute('aria-expanded', 'false');
    await user.click(within(formato).getByRole('radio', { name: /^Microdado/ }));
    await user.click(screen.getByRole('button', { name: 'Brasil inteiro' }));
    await user.click(screen.getByRole('button', { name: 'Ver prévia' }));
    expect(await screen.findByRole('dialog', { name: 'Prévia da tabela' })).toHaveTextContent('idade_anos');
  });

  it('busca no topo separa os resultados por tipo e tem um filtro discreto', async () => {
    const user = userEvent.setup();
    render(<VariableCollectorPage />);
    await pronta();
    const combo = screen.getByRole('combobox', { name: 'Buscar qualquer variável' });
    await user.type(combo, 'amianto');
    const results = await screen.findByRole('listbox', { name: 'Variáveis encontradas' });
    expect(within(results).getByRole('group', { name: 'Doenças e desfechos' })).toBeInTheDocument();
    expect(within(results).getByRole('group', { name: 'Território' })).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Filtrar a busca' }));
    const filtro = await screen.findByRole('dialog', { name: 'Filtrar a busca' });
    await user.click(within(within(filtro).getByRole('group', { name: 'Tipo' })).getByRole('button', { name: 'Território' }));
    await user.keyboard('{Escape}');
    const filtrados = await screen.findByRole('listbox', { name: 'Variáveis encontradas' });
    expect(within(filtrados).getAllByRole('group').map((g) => g.getAttribute('aria-label'))).toEqual(['Território']);
    expect(screen.getByRole('button', { name: 'Filtrar a busca (1 ativos)' })).toBeInTheDocument();

    await user.clear(combo);
    await user.type(combo, 'xyzinexistente');
    expect(await screen.findByText(/Nenhuma variável para “xyzinexistente” com esses filtros/)).toBeInTheDocument();
  });

  it('busca qualquer variável no canto superior direito e marca direto dali (setas + Enter ou clique)', async () => {
    const user = userEvent.setup();
    render(<VariableCollectorPage />);
    await pronta();
    const combo = screen.getByRole('combobox', { name: 'Buscar qualquer variável' });
    await user.type(combo, 'empiema');
    const listbox = await screen.findByRole('listbox', { name: 'Variáveis encontradas' });
    expect(within(listbox).getAllByRole('option').length).toBeGreaterThan(0);
    await user.keyboard('{ArrowDown}{Enter}');
    // Os resultados fecham e a variável chega na linha da doença (a sequência de chegada roda antes de marcar).
    await waitFor(() => expect(screen.queryByRole('listbox', { name: 'Variáveis encontradas' })).not.toBeInTheDocument());
    await waitFor(() => expect(screen.getByLabelText('Variáveis selecionadas').children.length).toBe(1));
    expect(screen.getByRole('list', { name: 'Doenças escolhidas' }).children.length).toBe(1);
  });

  describe('adicionar pela busca mostra a variável chegando no painel dela', () => {
    const original = Element.prototype.scrollIntoView;
    afterEach(() => { Element.prototype.scrollIntoView = original; });

    it('território: rola até a caixa, abre a árvore, marca ali e o campo anima a marcação', async () => {
      const rolagens: Element[] = [];
      Element.prototype.scrollIntoView = vi.fn(function (this: Element) { rolagens.push(this); });
      const user = userEvent.setup();
      render(<VariableCollectorPage />);
      await pronta();
      const combo = screen.getByRole('combobox', { name: 'Buscar qualquer variável' });
      await user.type(combo, 'temperatura média do ar');
      const lista = await screen.findByRole('listbox', { name: 'Variáveis encontradas' });
      await user.click(within(within(lista).getByRole('group', { name: 'Território' })).getAllByRole('option')[0]!);
      const territorio = screen.getByRole('group', { name: /Variáveis do território/ });
      await waitFor(() => expect(within(territorio).getByLabelText('Variáveis do território escolhidas')).toHaveTextContent(/Temperatura média/));
      // A tela foi até o campo do território, e o campo mostra a caixinha sendo marcada antes de virar pílula.
      expect(rolagens.some((el) => territorio.contains(el))).toBe(true);
      expect(within(territorio).getByTestId('filter-trigger-mark')).toBeInTheDocument();
    });

    it('campo de registro: abre a grade do formato da saída e marca só a caixa dele', async () => {
      const user = userEvent.setup();
      render(<VariableCollectorPage />);
      await pronta();
      await escolherDoenca(user, 'J86', /Empiema pleural/);
      // Microdado escolhido e grade recolhida (os campos-chave entram na 1ª abertura; aqui tiramos todos).
      const formato = screen.getByRole('radiogroup', { name: 'Formato da saída' });
      await user.click(within(formato).getByRole('radio', { name: /^Microdado/ }));
      const grade = screen.getByRole('group', { name: 'Campos de cada registro' });
      for (const caixa of within(grade).getAllByRole('checkbox', { checked: true })) await user.click(caixa);
      await user.click(within(formato).getByRole('radio', { name: /^Microdado/ }));
      expect(within(formato).getByRole('radio', { name: /^Microdado/ })).toHaveAttribute('aria-expanded', 'false');
      const combo = screen.getByRole('combobox', { name: 'Buscar qualquer variável' });
      await user.type(combo, 'diarias de uti');
      const lista = await screen.findByRole('listbox', { name: 'Variáveis encontradas' });
      await user.click(within(within(lista).getByRole('group', { name: 'Campos dos registros' })).getAllByRole('option')[0]!);
      await waitFor(() => expect(within(screen.getByRole('group', { name: 'Campos de cada registro' })).getByRole('checkbox', { name: 'Diárias de UTI' })).toHaveAttribute('aria-checked', 'true'));
      expect(within(formato).getByRole('radio', { name: /^Microdado/ })).toHaveAttribute('aria-expanded', 'true');
      expect(within(screen.getByRole('group', { name: 'Campos de cada registro' })).getAllByRole('checkbox', { checked: true })).toHaveLength(1);
    });

    it('doença já na lista: o desfecho acende na própria linha, sem criar outra', async () => {
      const user = userEvent.setup();
      render(<VariableCollectorPage />);
      await pronta();
      await escolherDoenca(user, 'J86', /Empiema pleural/);
      const combo = screen.getByRole('combobox', { name: 'Buscar qualquer variável' });
      await user.type(combo, 'empiema óbitos causa básica');
      const lista = await screen.findByRole('listbox', { name: 'Variáveis encontradas' });
      const opcao = within(within(lista).getByRole('group', { name: 'Doenças e desfechos' })).getAllByRole('option')
        .find((o) => o.getAttribute('aria-selected') === 'false' && /Óbitos/.test(o.textContent ?? '') && /SIM/.test(o.textContent ?? ''));
      expect(opcao).toBeDefined();
      await user.click(opcao!);
      const linha = screen.getByRole('listitem', { name: 'Empiema pleural' });
      await waitFor(() => expect(within(linha).getByRole('button', { name: 'Óbitos (causa básica)' })).toHaveAttribute('aria-pressed', 'true'));
      expect(screen.getByRole('list', { name: 'Doenças escolhidas' }).children.length).toBe(1);
      await waitFor(() => expect(within(linha).getByRole('button', { name: 'Óbitos (causa básica)' })).toHaveClass('lacir-chegou'));
    });

    it('calendário: rola até o chip, marca, realça e mostra que fim de semana (0/1) pede Dia', async () => {
      const user = userEvent.setup();
      render(<VariableCollectorPage />);
      await pronta();
      const combo = screen.getByRole('combobox', { name: 'Buscar qualquer variável' });
      await user.type(combo, 'fim de semana');
      const lista = await screen.findByRole('listbox', { name: 'Variáveis encontradas' });
      await user.click(within(within(lista).getByRole('group', { name: 'Calendário' })).getAllByRole('option')[0]!);
      const chip = await waitFor(() => {
        const b = document.querySelector<HTMLElement>('[data-vid="cal_fim_de_semana"]')!;
        expect(b).toHaveAttribute('aria-pressed', 'true');
        return b;
      });
      await waitFor(() => expect(chip).toHaveClass('lacir-chegou'));
      expect(await screen.findByText(/precisa de uma linha por dia: escolha Dia/)).toBeInTheDocument();
    });

    it('variável sem painel próprio vai para "Variáveis selecionadas", em primeiro e à vista', async () => {
      const user = userEvent.setup();
      render(<VariableCollectorPage />);
      await pronta();
      await escolherDoenca(user, 'J86', /Empiema pleural/);
      const combo = screen.getByRole('combobox', { name: 'Buscar qualquer variável' });
      await user.type(combo, 'municipio de residencia');
      const lista = await screen.findByRole('listbox', { name: 'Variáveis encontradas' });
      const campos = within(lista).queryByRole('group', { name: 'Campos dos registros' });
      // Campo que não existe no formato atual (agregado não agrega o município): cai no rodapé, em primeiro lugar.
      expect(campos).not.toBeNull();
      const opcao = within(campos!).getAllByRole('option').find((o) => /Município de residência/.test(o.textContent ?? ''));
      expect(opcao).toBeDefined();
      await user.click(opcao!);
      await waitFor(() => expect(screen.getByLabelText('Variáveis selecionadas').firstElementChild).toHaveTextContent(/Município de residência/));
    });
  });

  it('monta grupos arrastáveis (doença, território e período), várias comparações, e os grupos entram na receita', async () => {
    const user = userEvent.setup();
    render(<VariableCollectorPage />);
    await pronta();
    await escolherDoenca(user, 'J86', /Empiema pleural/);
    await escolherDoenca(user, 'traumatismos', /Traumatismos do tórax/);

    const paletteVars = screen.getByRole('list', { name: 'Variáveis arrastáveis' });
    expect(paletteVars).toHaveTextContent('Empiema pleural (J86)');
    expect(paletteVars).toHaveTextContent('Trauma torácico');

    await user.click(screen.getByRole('button', { name: /1 grupo por doença\/variável/ }));
    const groupAName = screen.getByLabelText('Nome do grupo A');
    await user.clear(groupAName);
    await user.type(groupAName, 'Empiema 2024');

    await user.click(screen.getByRole('button', { name: 'Duplicar Empiema 2024' }));
    const groupCName = screen.getByLabelText('Nome do grupo C');
    await user.clear(groupCName);
    await user.type(groupCName, 'Empiema Nordeste');
    await user.click(screen.getByRole('button', { name: 'Adicionar território Nordeste ao grupo ativo' }));

    await user.click(screen.getByRole('button', { name: /Nova comparação/ }));
    const cmp2Name = screen.getByLabelText('Nome da comparação 2');
    await user.clear(cmp2Name);
    await user.type(cmp2Name, 'Brasil vs Nordeste');
    const cmp2Card = screen.getByRole('article', { name: 'Brasil vs Nordeste' });
    await user.click(within(cmp2Card).getByRole('button', { name: 'Empiema Nordeste' }));
    expect(cmp2Card).toHaveTextContent(/Empiema 2024.*vs.*Empiema Nordeste/);
    // Cada comparação pronta mostra a aba que vai ganhar na planilha e uma mini prévia dela.
    expect(cmp2Card).toHaveTextContent('aba Brasil vs Nordeste');
    const mini = within(cmp2Card).getByRole('table', { name: 'Prévia da aba Brasil vs Nordeste' });
    expect(within(mini).getByRole('columnheader', { name: 'grupo_brasil_vs_nordeste' })).toBeInTheDocument();
    expect(screen.queryByText(/Prévia das colunas no CSV/)).not.toBeInTheDocument();
  });

  it('gera o comando num botão centralizado, sem caixa nem título, e a prévia mostra uma aba por comparação', async () => {
    const user = userEvent.setup();
    render(<VariableCollectorPage />);
    await pronta();
    expect(screen.queryByRole('heading', { name: /Gerar o comando de coleta/ })).not.toBeInTheDocument();
    expect(screen.queryByText(/O site só monta a receita/)).not.toBeInTheDocument();
    await escolherDoenca(user, 'J86', /Empiema pleural/);
    await escolherDoenca(user, 'traumatismos', /Traumatismos do tórax/);
    await sergipe(user);
    await user.click(screen.getByRole('button', { name: /1 grupo por doença\/variável/ }));
    await user.click(screen.getByRole('button', { name: 'Ver prévia' }));
    const dialog = await screen.findByRole('dialog', { name: 'Prévia da tabela' });
    const abas = within(dialog).getByRole('tablist', { name: 'Abas da planilha' });
    expect(within(abas).getAllByRole('tab').map((tab) => tab.textContent)).toEqual(['dados', expect.stringMatching(/vs/)]);
    expect(within(dialog).getByRole('group', { name: 'Prévia da aba dados' })).not.toHaveTextContent('grupo_');
    await user.click(within(abas).getAllByRole('tab')[1]!);
    expect(within(dialog).getByRole('group', { name: /^Prévia da aba .*vs/ })).toHaveTextContent('n_registros_grupo');
  });

  it('escolhe variáveis do território numa caixa só, organizada por tema e grupo (como "Área e patologia")', async () => {
    const user = userEvent.setup();
    render(<VariableCollectorPage />);
    await pronta();
    await user.click(screen.getByRole('button', { name: /Variáveis do território:/ }));
    const dialog = await screen.findByRole('dialog', { name: 'Variáveis do território' });
    const search = within(dialog).getByPlaceholderText(/temperatura, leitos de UTI/);
    await user.type(search, 'altitude');
    await user.click(within(dialog).getAllByRole('button', { name: /Altitude/i })[0]!);
    await user.keyboard('{Escape}');
    expect(screen.getByRole('group', { name: 'Fim de semana e feriados' })).toBeInTheDocument();
    // Sem exposições nem taxas antigas, não há coluna calculada a escolher: o passo 4 some e os seguintes sobem.
    expect(screen.queryByRole('group', { name: 'Colunas calculadas' })).not.toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: '4. Saída e estratificação' })).not.toBeInTheDocument();
    expect(screen.getByRole('heading', { name: /^4\. Comparar grupos/ })).toBeInTheDocument();
  });

  it('ajusta o calendário pela engrenagem do canto: sexta como fim de semana e harmônicos', async () => {
    const user = userEvent.setup();
    render(<VariableCollectorPage />);
    await pronta();
    expect(screen.queryByText(/Ajustes do calendário: janela de feriado/)).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Ajustes do calendário' }));
    const painel = await screen.findByRole('dialog', { name: 'Ajustes do calendário' });
    const sexta = within(painel).getByRole('radio', { name: 'Sexta, sábado e domingo' });
    await user.click(sexta);
    expect(sexta).toHaveAttribute('aria-checked', 'true');
    await user.click(within(painel).getByRole('button', { name: 'Aumentar Número de harmônicos K' }));
    expect(within(painel).getByRole('group', { name: 'Número de harmônicos K' })).toHaveTextContent('3');
  });

  it('mostra o ajuste do K ao lado dos harmônicos quando eles estão marcados', async () => {
    const user = userEvent.setup();
    render(<VariableCollectorPage />);
    await pronta();
    expect(screen.queryByRole('group', { name: 'Harmônicos sazonais (K)' })).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: /Harmônicos sazonais/ }));
    const k = screen.getByRole('group', { name: 'Harmônicos sazonais (K)' });
    expect(k).toHaveTextContent('2');
    await user.click(within(k).getByRole('button', { name: 'Aumentar Harmônicos sazonais (K)' }));
    expect(k).toHaveTextContent('3');
  });

  it('harmônicos marcados: só o badge, o − K + e o gráfico (sem texto); a explicação vem no hover, sem gráfico', async () => {
    const user = userEvent.setup();
    render(<VariableCollectorPage />);
    await pronta();
    expect(screen.queryByRole('group', { name: 'Gráfico dos harmônicos sazonais' })).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: /Harmônicos sazonais/ }));
    const grafico = await screen.findByRole('group', { name: 'Gráfico dos harmônicos sazonais' });
    expect(within(grafico).getByRole('img', { name: /Com K = 2/ })).toBeInTheDocument();
    expect(within(grafico).queryByRole('radiogroup')).not.toBeInTheDocument();
    expect(grafico).not.toHaveTextContent(/colunas|ondas|Cada K/);
    await user.click(within(screen.getByRole('group', { name: 'Harmônicos sazonais (K)' })).getByRole('button', { name: 'Aumentar Harmônicos sazonais (K)' }));
    expect(within(grafico).getByRole('img', { name: /Com K = 3/ })).toBeInTheDocument();
    await user.hover(screen.getByRole('button', { name: /^Harmônicos sazonais/ }));
    const dica = await screen.findByRole('tooltip', {}, { timeout: 2500 });
    expect(dica).toHaveTextContent(/K = 3 gera 6 colunas/);
    expect(within(dica).queryByRole('img')).not.toBeInTheDocument();
  });

  it('explica as opções ao passar o mouse, com atraso (ex.: residência × ocorrência, natureza jurídica)', async () => {
    const user = userEvent.setup();
    render(<VariableCollectorPage />);
    const residencia = await screen.findByRole('radio', { name: 'Residência (padrão)' });
    await user.hover(residencia);
    expect(screen.queryByRole('tooltip')).not.toBeInTheDocument();
    expect(await screen.findByRole('tooltip', {}, { timeout: 2500 })).toHaveTextContent('Conta cada caso no município onde a pessoa mora.');
    await user.unhover(residencia);
    await user.hover(screen.getByRole('radio', { name: 'Ocorrência / internação' }));
    await waitFor(() => expect(screen.getByRole('tooltip')).toHaveTextContent(/onde ele aconteceu/), { timeout: 2500 });
  });

  it('mostra fim de semana e feriado como 0/1 na prévia diária', async () => {
    const user = userEvent.setup();
    render(<VariableCollectorPage />);
    const calendar = await screen.findByRole('group', { name: 'Fim de semana e feriados' });
    expect(within(calendar).getAllByRole('button').map((button) => button.textContent)).toEqual(['Fim de semana (0/1)', 'Feriado nacional (0/1)']);
    // Com Mês (padrão), o clique não marca: Mês fica vermelho, Dia verde e uma frase diz o que fazer.
    await user.click(within(calendar).getByRole('button', { name: 'Fim de semana (0/1)' }));
    expect(within(calendar).getByRole('button', { name: 'Fim de semana (0/1)' })).toHaveAttribute('aria-pressed', 'false');
    const granularidade = screen.getByRole('radiogroup', { name: 'Granularidade de saída' });
    expect(within(granularidade).getByRole('radio', { name: 'Mês' })).toHaveAttribute('data-marca', 'erro');
    expect(within(granularidade).getByRole('radio', { name: 'Dia' })).toHaveAttribute('data-marca', 'ok');
    expect(screen.getByText(/precisa de uma linha por dia: escolha Dia/)).toBeInTheDocument();
    await user.click(screen.getByRole('radio', { name: 'Dia' }));
    expect(within(granularidade).getByRole('radio', { name: 'Mês' })).not.toHaveAttribute('data-marca');
    await user.click(within(calendar).getByRole('button', { name: 'Fim de semana (0/1)' }));
    await user.click(within(calendar).getByRole('button', { name: 'Feriado nacional (0/1)' }));
    expect(within(calendar).getByRole('button', { name: 'Fim de semana (0/1)' })).toHaveAttribute('aria-pressed', 'true');
    await user.click(screen.getByRole('button', { name: 'Ver prévia' }));
    const preview = await screen.findByRole('dialog', { name: 'Prévia da tabela' });
    expect(preview).toHaveTextContent('fim_de_semana');
    expect(preview).toHaveTextContent('feriado_nacional');
    expect(preview).not.toHaveTextContent('dias_fim_de_semana');
  });

  it('explica cada granularidade e mostra duas linhas de exemplo no tooltip', async () => {
    const user = userEvent.setup();
    render(<VariableCollectorPage />);
    const granularidade = await screen.findByRole('radiogroup', { name: 'Granularidade de saída' });
    for (const [name, period] of [['Dia', '2024-01-02'], ['Mês', '2024-02'], ['Ano', '2025']] as const) {
      const option = within(granularidade).getByRole('radio', { name });
      await user.hover(option);
      const table = await waitFor(() => {
        const hint = screen.getByRole('tooltip');
        const example = within(hint).getByRole('table', { name: 'Exemplo ilustrativo' });
        expect(within(example).getByRole('cell', { name: period })).toBeInTheDocument();
        return example;
      }, { timeout: 2500 });
      expect(within(table).getAllByRole('row')).toHaveLength(3);
      await user.unhover(option);
    }
  });

  it('mostra exemplos de tabela nos tooltips de agregado e microdado', async () => {
    const user = userEvent.setup();
    render(<VariableCollectorPage />);
    const formats = await screen.findByRole('radiogroup', { name: 'Formato da saída' });
    for (const [name, sample] of [[/^Agregado/, '2024-03'], [/^Microdado/, '2024-03-05']] as const) {
      const option = within(formats).getByRole('radio', { name });
      await user.hover(option);
      await waitFor(() => {
        const hint = screen.getByRole('tooltip');
        const example = within(hint).getByRole('table', { name: 'Exemplo ilustrativo' });
        expect(within(example).getByRole('cell', { name: sample })).toBeInTheDocument();
      }, { timeout: 2500 });
      await user.unhover(option);
    }
  });

  it('oferece taxas epidemiológicas compatíveis e as inclui na prévia', async () => {
    const user = userEvent.setup();
    render(<VariableCollectorPage />);
    await pronta();
    expect(screen.queryByRole('group', { name: 'Taxas epidemiológicas' })).not.toBeInTheDocument();
    await escolherDoenca(user, 'J86', /Empiema pleural/);
    await user.click(screen.getByRole('button', { name: 'Brasil inteiro' }));
    // Saída e estratificação ficam no Formato da saída do passo 1 (não há mais passo 4).
    expect(screen.queryByRole('heading', { name: /Saída e estratificação/ })).not.toBeInTheDocument();
    await user.click(within(screen.getByRole('radiogroup', { name: 'Formato da saída' })).getByRole('radio', { name: /^Agregado/ }));
    const rates = await screen.findByRole('group', { name: 'Taxas epidemiológicas' });
    const firstRate = within(rates).getAllByRole('button')[0]!;
    await user.click(firstRate);
    expect(firstRate).toHaveAttribute('aria-pressed', 'true');
    await user.click(screen.getByRole('button', { name: 'Ver prévia' }));
    const preview = await screen.findByRole('dialog', { name: 'Prévia da tabela' });
    expect(preview).toHaveTextContent(/taxa|pessoas_ano/);
  });

  it('faixas etárias: no microdado ficam no grupo Internação (SIH); no agregado, junto do estrato; e vão para a prévia', async () => {
    const user = userEvent.setup();
    render(<VariableCollectorPage />);
    await pronta();
    await escolherDoenca(user, 'J86', /Empiema pleural/);
    await user.click(screen.getByRole('button', { name: 'Brasil inteiro' }));
    await user.click(within(screen.getByRole('radiogroup', { name: 'Formato da saída' })).getByRole('radio', { name: /^Microdado/ }));
    const faixa = await screen.findByRole('checkbox', { name: 'Faixa etária (coluna)' });
    await user.click(faixa);
    expect(faixa).toHaveAttribute('aria-checked', 'true');
    // Ligar a coluna marca a idade (o script calcula a faixa a partir dela).
    expect(within(screen.getByRole('group', { name: 'Internação (SIH)' })).getByRole('checkbox', { name: 'Idade (anos)' })).toHaveAttribute('aria-checked', 'true');
    const faixas = screen.getByRole('list', { name: 'Faixas etárias da coleta' });
    expect(faixas).toHaveTextContent('0-1415-2930-4445-5960-7475+');
    await user.click(within(screen.getByRole('radiogroup', { name: 'Modelos de faixas etárias' })).getByRole('radio', { name: 'De 10 em 10' }));
    expect(faixas).toHaveTextContent('0-910-19');
    await user.type(screen.getByLabelText('Cortar numa idade'), '18{Enter}');
    expect(faixas).toHaveTextContent('10-1718-19');
    await user.click(screen.getByRole('button', { name: 'Ver prévia' }));
    expect(await screen.findByRole('dialog', { name: 'Prévia da tabela' })).toHaveTextContent('faixa_etaria');
    await user.keyboard('{Escape}');
    // No agregado, a faixa etária é um estrato, com o mesmo editor.
    await user.click(within(screen.getByRole('radiogroup', { name: 'Formato da saída' })).getByRole('radio', { name: /^Agregado/ }));
    const estratos = await screen.findByRole('group', { name: 'Estratos' });
    expect(within(estratos).getByRole('button', { name: 'Faixa etária' })).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByRole('list', { name: 'Faixas etárias da coleta' })).toHaveTextContent('10-1718-19');
  });

  it('escolhe países, o total mundial e variáveis internacionais nas caixas de checkbox', async () => {
    const user = userEvent.setup();
    render(<VariableCollectorPage />);
    await pronta();
    await user.click(screen.getByRole('button', { name: /^Países:/ }));
    const dialog = await screen.findByRole('dialog', { name: 'Países' });
    await user.click(within(dialog).getByRole('checkbox', { name: /Mundo \(total mundial\)/ }));
    await user.keyboard('{Escape}');
    expect(screen.getByLabelText('Países escolhidos')).toHaveTextContent('Mundo');

    await user.click(screen.getByRole('button', { name: /^Variáveis internacionais:/ }));
    const varsDialog = await screen.findByRole('dialog', { name: 'Variáveis internacionais' });
    const search = within(varsDialog).getByPlaceholderText(/população, IDH/);
    await user.type(search, 'IDH');
    await user.click(within(varsDialog).getByRole('checkbox', { name: /Índice de Desenvolvimento Humano/ }));
    await user.keyboard('{Escape}');
    expect(screen.getByLabelText('Variáveis internacionais escolhidas')).toHaveTextContent('Índice de Desenvolvimento Humano');
  });

  it('mostra a prévia da tabela (colunas e primeiras linhas) num modal discreto, sem rodar nada', async () => {
    const user = userEvent.setup();
    render(<VariableCollectorPage />);
    await pronta();
    await escolherDoenca(user, 'J86', /Empiema pleural/);
    await sergipe(user);
    await user.click(screen.getByRole('button', { name: 'Ver prévia' }));
    const dialog = await screen.findByRole('dialog', { name: 'Prévia da tabela' });
    expect(dialog).toHaveTextContent('aih_j86_empiema');
  });

  it('na prévia, tira e renomeia colunas, e Ctrl+Z desfaz', async () => {
    const user = userEvent.setup();
    render(<VariableCollectorPage />);
    await pronta();
    await escolherDoenca(user, 'J86', /Empiema pleural/);
    await sergipe(user);
    await user.click(screen.getByRole('button', { name: 'Ver prévia' }));
    const dialog = await screen.findByRole('dialog', { name: 'Prévia da tabela' });

    await user.click(within(dialog).getByRole('button', { name: 'Renomear a coluna aih_j86_empiema' }));
    const input = within(dialog).getByLabelText('Novo nome da coluna aih_j86_empiema');
    await user.clear(input);
    await user.type(input, 'casos_empiema{Enter}');
    expect(within(dialog).getByRole('button', { name: 'Renomear a coluna casos_empiema' })).toBeInTheDocument();

    await user.click(within(dialog).getByRole('button', { name: 'Tirar a coluna casos_empiema' }));
    expect(within(dialog).getByLabelText('Colunas tiradas')).toHaveTextContent('casos_empiema');

    await user.keyboard('{Control>}z{/Control}');
    expect(within(dialog).getByRole('button', { name: 'Renomear a coluna casos_empiema' })).toBeInTheDocument();
  });

  it('recomeça do zero pelo ícone do canto, só depois de confirmar', async () => {
    const user = userEvent.setup();
    render(<VariableCollectorPage />);
    await pronta();
    await escolherDoenca(user, 'J86', /Empiema pleural/);
    expect(screen.getByLabelText('Variáveis selecionadas').children.length).toBe(1);

    await user.click(screen.getByRole('button', { name: 'Recomeçar do zero' }));
    const dialog = await screen.findByRole('dialog');
    await user.click(within(dialog).getByRole('button', { name: 'Cancelar' }));
    expect(screen.getByLabelText('Variáveis selecionadas').children.length).toBe(1);

    await user.click(screen.getByRole('button', { name: 'Recomeçar do zero' }));
    const dialog2 = await screen.findByRole('dialog');
    await user.click(within(dialog2).getByRole('button', { name: 'Sim, recomeçar' }));
    expect(screen.getByText(/Nenhuma variável selecionada/)).toBeInTheDocument();
  });

  it('escolhe no território a granularidade das linhas e sempre busca em todas as UFs', async () => {
    const user = userEvent.setup();
    render(<VariableCollectorPage />);
    await pronta();
    const linhas = screen.getByRole('radiogroup', { name: 'Linhas da tabela por' });
    const uf = within(linhas).getByRole('radio', { name: 'Estado (UF)' });
    await user.click(uf);
    expect(uf).toHaveAttribute('aria-checked', 'true');
  });

  it('explica cada opção de "Linhas da tabela por" com uma prévia da tabela', async () => {
    const user = userEvent.setup();
    render(<VariableCollectorPage />);
    await pronta();
    const linhas = screen.getByRole('radiogroup', { name: 'Linhas da tabela por' });
    for (const [name, header] of [['Município', 'Município'], ['Região de Saúde', 'Região de Saúde'], ['Macro de Saúde', 'Macro de Saúde'],
      ['Estado (UF)', 'UF'], ['Macrorregião', 'Macrorregião'], ['Total do território', 'Território']] as const) {
      const option = within(linhas).getByRole('radio', { name });
      await user.hover(option);
      await waitFor(() => {
        const example = within(screen.getByRole('tooltip')).getByRole('table', { name: 'Exemplo ilustrativo' });
        expect(within(example).getByRole('columnheader', { name: header })).toBeInTheDocument();
      }, { timeout: 2500 });
      await user.unhover(option);
    }
  });

  it('óbitos no mundo (OMS) ficam na linha da doença, desmarcados, e vão para a aba "mundo"', async () => {
    const user = userEvent.setup();
    render(<VariableCollectorPage />);
    await pronta();
    await escolherDoenca(user, 'J86', /Empiema pleural/);
    const linha = screen.getByRole('listitem', { name: 'Empiema pleural' });
    // Origem do dado no subtítulo: área, CIDs e fontes (OMS só quando o desfecho do mundo estiver marcado).
    const origem = linha.querySelector('[data-origem]')!;
    expect(origem).toHaveTextContent(/CID J86/);
    expect(origem).toHaveTextContent(/SIH/);
    expect(origem).not.toHaveTextContent(/OMS/);
    const mundo = within(linha).getByRole('button', { name: 'Óbitos no mundo (OMS)' });
    expect(mundo).toHaveAttribute('aria-pressed', 'false');
    await user.click(mundo);
    expect(mundo).toHaveAttribute('aria-pressed', 'true');
    expect(origem).toHaveTextContent(/OMS/);
    await sergipe(user);
    // Brasil e mundo juntos não são mais erro: o botão continua liberado.
    expect(screen.getByRole('button', { name: /Gerar comando/ })).not.toHaveAttribute('aria-disabled');
    await user.click(screen.getByRole('button', { name: 'Ver prévia' }));
    const dialog = await screen.findByRole('dialog', { name: 'Prévia da tabela' });
    expect(within(dialog).getByRole('tab', { name: /mundo/ })).toBeInTheDocument();
  });

  it('ligar "Óbitos no mundo" abre a margem: taxa padronizada, linhas por continente e mundo, sexo e quem fica sem dado', async () => {
    const user = userEvent.setup();
    render(<VariableCollectorPage />);
    await pronta();
    await escolherDoenca(user, 'J86', /Empiema pleural/);
    const linha = screen.getByRole('listitem', { name: 'Empiema pleural' });
    expect(within(linha).queryByRole('group', { name: /Opções de óbitos no mundo/ })).not.toBeInTheDocument();
    await user.click(within(linha).getByRole('button', { name: 'Óbitos no mundo (OMS)' }));
    const margem = within(linha).getByRole('group', { name: 'Opções de óbitos no mundo: Empiema pleural' });
    expect(within(margem).getByRole('button', { name: 'Óbitos' })).toHaveAttribute('aria-pressed', 'true');
    await user.click(within(margem).getByRole('button', { name: 'Taxa padronizada (/100 mil)' }));
    const linhas = within(margem).getByRole('group', { name: 'Linhas da aba mundo' });
    expect(within(linhas).getByRole('button', { name: 'Por país' })).toHaveAttribute('aria-pressed', 'true');
    await user.click(within(linhas).getByRole('button', { name: 'Por continente' }));
    await user.click(within(linhas).getByRole('button', { name: 'Mundo todo' }));
    // Ao menos um tipo de linha fica marcado.
    await user.click(within(linhas).getByRole('button', { name: 'Por país' }));
    await user.click(within(linhas).getByRole('button', { name: 'Por continente' }));
    await user.click(within(linhas).getByRole('button', { name: 'Mundo todo' }));
    expect(within(linhas).getByRole('button', { name: 'Mundo todo' })).toHaveAttribute('aria-pressed', 'true');
    await user.click(within(linhas).getByRole('button', { name: 'Por continente' }));
    await user.click(within(margem).getByRole('button', { name: 'Por sexo' }));
    // Quantos países ficam sem dado da OMS no período (tabela de cobertura carregada à parte).
    const cobertura = await within(margem).findByText(/países com dado da OMS em 2024/);
    expect(cobertura).toHaveTextContent(/\d+ de \d+ países com dado da OMS em 2024 · \d+% faltantes/);
    // Incompleto: o chip fica cinza (não o branco de ligado) e a margem mostra a situação e a prévia da aba mundo.
    expect(within(linha).getByRole('button', { name: 'Óbitos no mundo (OMS)' })).toHaveAttribute('data-cobertura', 'incompleta');
    expect(within(margem).getByText('incompleto')).toBeInTheDocument();
    expect(within(margem).getByLabelText(/^\d+% faltantes: /)).toBeInTheDocument();
    const mini = within(margem).getByRole('table', { name: 'Prévia da aba mundo' });
    expect(mini).toHaveTextContent('situacao_oms');
    // Só continente e mundo (por país foi desligado): a prévia mostra essas linhas e as colunas de sexo.
    expect(mini).toHaveTextContent('América do Sul');
    expect(mini).toHaveTextContent('Mundo');
    expect(mini).toHaveTextContent('obitos_oms_j86_masc');
    expect(mini).not.toHaveTextContent('Brasil');
    await sergipe(user);
    await user.click(screen.getByRole('button', { name: 'Ver prévia' }));
    const dialog = await screen.findByRole('dialog', { name: 'Prévia da tabela' });
    await user.click(within(dialog).getByRole('tab', { name: /mundo/ }));
    for (const coluna of ['nivel', 'situacao_oms', 'paises_com_dado_oms', 'obitos_oms_j86', 'obitos_oms_j86_masc', 'taxa_oms_j86', 'taxa_oms_j86_fem']) {
      expect(dialog).toHaveTextContent(coluna);
    }
    expect(dialog).toHaveTextContent('Mundo (soma dos países que reportaram à OMS)');
    // Desligar o chip do mundo tira óbitos e taxa da linha e fecha a margem.
    await user.keyboard('{Escape}');
    await user.click(within(linha).getByRole('button', { name: 'Óbitos no mundo (OMS)' }));
    expect(within(linha).getByRole('button', { name: 'Óbitos no mundo (OMS)' })).toHaveAttribute('aria-pressed', 'false');
    expect(screen.getByLabelText('Variáveis selecionadas').textContent).not.toMatch(/OMS/);
  });

  it('os campos dos registros só aparecem para as fontes dos desfechos marcados (nada antes de escolher doenças)', async () => {
    const user = userEvent.setup();
    render(<VariableCollectorPage />);
    await pronta();
    const formato = screen.getByRole('radiogroup', { name: 'Formato da saída' });
    await user.click(within(formato).getByRole('radio', { name: /^Microdado/ }));
    const grade = screen.getByRole('group', { name: 'Campos de cada registro' });
    expect(within(grade).queryAllByRole('checkbox')).toHaveLength(0);
    expect(grade).toHaveTextContent(/Escolha as doenças e os desfechos acima/);
    // Empiema com Internações marcado: só os campos do SIH (nada de SIM, Painel, SINAN ou SINASC).
    await escolherDoenca(user, 'J86', /Empiema pleural/);
    const comSih = screen.getByRole('group', { name: 'Campos de cada registro' });
    expect(within(comSih).getByRole('group', { name: 'Internação (SIH)' })).toBeInTheDocument();
    for (const outra of ['Óbito (SIM)', 'Caso oncológico (Painel)', 'Notificação (SINAN)', 'Nascimento (SINASC)']) {
      expect(within(comSih).queryByRole('group', { name: outra })).not.toBeInTheDocument();
    }
    expect(within(comSih).getByRole('checkbox', { name: 'Idade (anos)' })).toHaveAttribute('aria-checked', 'true');
    // Doença oncológica: o Painel só aparece quando o desfecho do Painel é marcado.
    await escolherDoenca(user, 'mesotelioma', /^Mesotelioma/);
    const meso = screen.getByRole('listitem', { name: 'Mesotelioma' });
    const casos = within(meso).queryByRole('button', { name: 'Casos (Painel)' });
    expect(casos).not.toBeNull();
    expect(within(screen.getByRole('group', { name: 'Campos de cada registro' })).queryByRole('group', { name: 'Caso oncológico (Painel)' })).not.toBeInTheDocument();
    await user.click(casos!);
    expect(within(screen.getByRole('group', { name: 'Campos de cada registro' })).getByRole('group', { name: 'Caso oncológico (Painel)' })).toBeInTheDocument();
    // Sem nenhum desfecho do SIH (tira o empiema e desmarca as internações do mesotelioma), os campos do SIH saem.
    await user.click(screen.getByRole('button', { name: 'Excluir Empiema pleural' }));
    await user.click(within(screen.getByRole('listitem', { name: 'Mesotelioma' })).getByRole('button', { name: 'Internações' }));
    expect(screen.queryByRole('group', { name: 'Internação (SIH)' })).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Brasil inteiro' }));
    await user.click(screen.getByRole('button', { name: 'Ver prévia' }));
    const previa = await screen.findByRole('dialog', { name: 'Prévia da tabela' });
    expect(previa).not.toHaveTextContent('uso_uti');
    expect(previa).not.toHaveTextContent('dias_permanencia');
    expect(previa).toHaveTextContent('idade_anos');
  });

  it('os ícones de ação usam a dica do projeto (sem title nativo) e o formato vira duas badges', async () => {
    const user = userEvent.setup();
    render(<VariableCollectorPage />);
    await pronta();
    await escolherDoenca(user, 'J86', /Empiema pleural/);
    for (const name of ['Duplicar Empiema pleural', 'Excluir Empiema pleural']) {
      const botao = screen.getByRole('button', { name });
      expect(botao).not.toHaveAttribute('title');
      expect(botao.className).not.toMatch(/hover:bg-/);
    }
    const formato = screen.getByRole('radiogroup', { name: 'Formato da saída' });
    const radios = within(formato).getAllByRole('radio');
    expect(radios.map((r) => r.getAttribute('aria-checked'))).toEqual(['true', 'false']);
    await user.click(radios[1]!);
    expect(radios.map((r) => r.getAttribute('aria-checked'))).toEqual(['false', 'true']);
  });

  it('no microdado, "Linhas da tabela por" continua visível e explica que cada linha é um registro', async () => {
    const user = userEvent.setup();
    render(<VariableCollectorPage />);
    await pronta();
    await escolherDoenca(user, 'J86', /Empiema pleural/);
    await user.click(within(screen.getByRole('radiogroup', { name: 'Formato da saída' })).getByRole('radio', { name: /^Microdado/ }));
    const linhas = screen.getByRole('radiogroup', { name: 'Linhas da tabela por' });
    expect(within(linhas).getByRole('radio', { name: 'Município' })).toHaveAttribute('aria-checked', 'true');
    expect(screen.getByText(/No microdado, cada linha é um registro/)).toBeInTheDocument();
    await user.click(within(linhas).getByRole('radio', { name: 'Região de Saúde' }));
    await user.click(screen.getByRole('button', { name: 'Brasil inteiro' }));
    await user.click(screen.getByRole('button', { name: 'Ver prévia' }));
    expect(await screen.findByRole('dialog', { name: 'Prévia da tabela' })).toHaveTextContent('cod_regiao_saude');
  });

  it('vai além da cirurgia torácica: qualquer CID-10, agravo do SINAN e procedimento do SIGTAP viram linhas', async () => {
    const user = userEvent.setup();
    render(<VariableCollectorPage />);
    await pronta();
    // CID-10 completa: o grupo S20–S29 inteiro vira uma linha; lesões não têm óbito por causa básica nem dado da OMS.
    const cid = await waitFor(() => {
      const b = screen.getByRole('button', { name: /^CID-10 completa \(todas as doenças\)/ });
      expect(b.getAttribute('aria-label')).not.toMatch(/carregando/);
      return b;
    }, { timeout: 5000 });
    await user.click(cid);
    const caixa = await screen.findByRole('dialog', { name: 'CID-10 completa (todas as doenças)' });
    await user.type(within(caixa).getByRole('searchbox', { name: /^Buscar em CID-10/ }), 'S20-S29');
    await user.click(await within(caixa).findByRole('checkbox', { name: /^S20-S29 Traumatismos do tórax/ }));
    await user.keyboard('{Escape}');
    const trauma = screen.getByRole('listitem', { name: 'Traumatismos do tórax' });
    const desfechos = within(trauma).getByRole('group', { name: 'Desfechos de Traumatismos do tórax' });
    expect(within(desfechos).getByRole('button', { name: 'Internações' })).toHaveAttribute('aria-pressed', 'true');
    expect(within(desfechos).queryByRole('button', { name: 'Óbitos (causa básica)' })).not.toBeInTheDocument();
    expect(within(desfechos).getByRole('button', { name: 'Óbitos (qualquer menção)' })).toBeInTheDocument();
    expect(within(desfechos).queryByRole('button', { name: 'Óbitos no mundo (OMS)' })).not.toBeInTheDocument();
    expect(trauma.querySelector('[data-origem]')).toHaveTextContent(/CID S20–S29/);
    // Agravo do SINAN pela lista pronta.
    await escolherDoenca(user, 'dengue', /^Dengue/);
    const dengue = screen.getByRole('listitem', { name: 'Dengue' });
    expect(within(dengue).getByRole('button', { name: 'Notificações' })).toHaveAttribute('aria-pressed', 'true');
    // Usar a lista pronta não apaga a linha que veio da CID-10 completa.
    expect(screen.getByRole('listitem', { name: 'Traumatismos do tórax' })).toBeInTheDocument();
    // Procedimentos do SIGTAP: um subgrupo inteiro.
    await user.click(screen.getByRole('button', { name: /^Procedimentos do SUS \(SIGTAP\)/ }));
    const sigtap = await screen.findByRole('dialog', { name: 'Procedimentos do SUS (SIGTAP)' });
    await user.type(within(sigtap).getByRole('searchbox'), '0412');
    await user.click(await within(sigtap).findByRole('checkbox', { name: /^0412 Cirurgia torácica/ }));
    await user.keyboard('{Escape}');
    expect(within(screen.getByRole('listitem', { name: /Cirurgia torácica \(SIGTAP 0412\)/ })).getByRole('button', { name: 'Internações (procedimento)' })).toHaveAttribute('aria-pressed', 'true');
    await user.click(screen.getByRole('button', { name: 'Brasil inteiro' }));
    await user.click(screen.getByRole('button', { name: 'Ver prévia' }));
    const previa = await screen.findByRole('dialog', { name: 'Prévia da tabela' });
    for (const coluna of ['aih_cid_s20_a_s29', 'notificacoes_deng', 'aih_proc_sigtap_0412']) expect(previa).toHaveTextContent(coluna);
  });

  it('no território, a rede de saúde do CNES tem uma badge por tipo e aceita qualquer ocupação (CBO), área, serviço ou habilitação', async () => {
    const user = userEvent.setup();
    render(<VariableCollectorPage />);
    await pronta();
    const rede = screen.getByRole('group', { name: /Rede de saúde \(CNES\)/ });
    const profissionais = await waitFor(() => {
      const b = within(rede).getByRole('button', { name: /^Profissionais \(CBO\):/ });
      expect(b).toBeEnabled();
      return b;
    }, { timeout: 5000 });
    for (const nome of ['Leitos', 'Leitos SUS', 'Equipamentos', 'Tipos de estabelecimento', 'Serviços especializados', 'Habilitações']) {
      expect(within(rede).getByRole('button', { name: `${nome}: ${nome}` })).toBeInTheDocument();
    }
    await user.click(profissionais);
    let caixa = await screen.findByRole('dialog', { name: 'Profissionais (CBO)' });
    // A saúde já vem aberta, separada das outras ocupações; uma área inteira vira uma coluna só.
    expect(within(caixa).getByRole('button', { name: 'Outras ocupações' })).toHaveAttribute('aria-expanded', 'false');
    await user.click(within(caixa).getByRole('checkbox', { name: 'Enfermagem' }));
    await user.type(within(caixa).getByRole('searchbox'), 'enfermeiro do trabalho');
    await user.click(await within(caixa).findByRole('checkbox', { name: /Enfermeiro do trabalho/ }));
    await user.keyboard('{Escape}');
    await user.click(within(rede).getByRole('button', { name: /^Habilitações:/ }));
    caixa = await screen.findByRole('dialog', { name: 'Habilitações' });
    await user.type(within(caixa).getByRole('searchbox'), '0616');
    await user.click(await within(caixa).findByRole('checkbox', { name: /^0616/ }));
    await user.keyboard('{Escape}');
    await user.click(within(rede).getByRole('button', { name: /^Leitos SUS:/ }));
    caixa = await screen.findByRole('dialog', { name: 'Leitos SUS' });
    await user.type(within(caixa).getByRole('searchbox'), 'uti adulto');
    await user.click(await within(caixa).findByRole('checkbox', { name: /^74 / }));
    await user.keyboard('{Escape}');
    // Equipamentos: um tipo inteiro (diagnóstico por imagem) ou um equipamento dentro dele, abrindo o tipo no lugar.
    await user.click(within(rede).getByRole('button', { name: /^Equipamentos:/ }));
    caixa = await screen.findByRole('dialog', { name: 'Equipamentos' });
    await user.click(within(caixa).getByRole('checkbox', { name: /^01 Equipamentos de Diagnostico por Imagem/ }));
    await user.click(within(caixa).getByRole('button', { name: /^Expandir 01 / }));
    await user.click(await within(caixa).findByRole('checkbox', { name: /^0111 Tomografo Computadorizado/ }));
    await user.keyboard('{Escape}');
    // O que foi marcado aparece no próprio campo, sem abrir: o primeiro e o "+N".
    const equipamentos = within(rede).getByRole('button', { name: /^Equipamentos: 01 · Equipamentos de Diagnostico por Imagem, 0111 · Tomografo Computadorizado$/ });
    expect(equipamentos).toHaveTextContent('Equipamentos01 · Equipamentos de Diagnostico por Imagem+1');
    expect(within(equipamentos).getByTestId('filter-trigger-more')).toHaveTextContent('+1');
    const escolhidas = screen.getByLabelText('Rede de saúde escolhida');
    expect(within(escolhidas).getByText('Enfermagem (área inteira)')).toBeInTheDocument();
    expect(within(escolhidas).getByText(/^\d{6} · Enfermeiro do trabalho$/)).toBeInTheDocument();
    expect(within(escolhidas).getByText(/^0616 · /)).toBeInTheDocument();
    expect(within(escolhidas).getByText(/^74 · UTI ADULTO/)).toBeInTheDocument();
    expect(within(escolhidas).getByText('01 · Equipamentos de Diagnostico por Imagem')).toBeInTheDocument();
    expect(within(escolhidas).getByText('0111 · Tomografo Computadorizado')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Brasil inteiro' }));
    await user.click(screen.getByRole('button', { name: 'Ver prévia' }));
    const previa = await screen.findByRole('dialog', { name: 'Prévia da tabela' });
    for (const coluna of ['vinculos_cbo_enfermagem', 'leitos_74_sus', 'equipamentos_tipo_01']) expect(previa).toHaveTextContent(coluna);
  });

  it('ao descer a página, a busca vai para o canto como uma lupa e abre ali mesmo', async () => {
    const user = userEvent.setup();
    render(<VariableCollectorPage />);
    await pronta();
    const busca = screen.getByRole('combobox', { name: 'Buscar qualquer variável' });
    const cabecalho = busca.closest('header')!;
    const observador = intersectionObservers.find((o) => o.elements.includes(cabecalho))!;
    act(() => observador.callback([{ isIntersecting: false, target: cabecalho } as unknown as IntersectionObserverEntry], observador.instance));
    const lupa = screen.getByRole('button', { name: 'Buscar qualquer variável (atalho /)' });
    expect(busca.closest('[data-busca-flutuante]')).toHaveAttribute('data-busca-flutuante', 'lupa');
    await user.click(lupa);
    expect(busca.closest('[data-busca-flutuante]')).toHaveAttribute('data-busca-flutuante', 'aberta');
    expect(busca).toHaveFocus();
    await user.keyboard('{Escape}');
    expect(busca.closest('[data-busca-flutuante]')).toHaveAttribute('data-busca-flutuante', 'lupa');
    // Voltando ao topo, a busca volta para o cabeçalho.
    act(() => observador.callback([{ isIntersecting: true, target: cabecalho } as unknown as IntersectionObserverEntry], observador.instance));
    expect(busca.closest('[data-busca-flutuante]')).toBeNull();
  });

  it('mostra as variáveis do território logo depois da escolha do território', async () => {
    render(<VariableCollectorPage />);
    await pronta();
    const variaveis = screen.getByRole('group', { name: /Variáveis do território/ });
    const referencia = screen.getByRole('radiogroup', { name: 'Referência do evento' });
    const paises = screen.getByRole('group', { name: /Países e mundo/ });
    expect(variaveis.compareDocumentPosition(referencia) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(variaveis.compareDocumentPosition(paises) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });
});
