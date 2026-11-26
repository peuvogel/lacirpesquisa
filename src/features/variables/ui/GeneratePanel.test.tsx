import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { DEFAULT_CALENDAR, DEFAULT_RECIPE_OUTPUT } from '../recipe';
import type { CollectionRecipe } from '../types';
import { GeneratePanel, type GeneratedBundle } from './GeneratePanel';

const recipe: CollectionRecipe = {
  versao_receita: 1, catalogo_versao: 'x', criada_em: '2026-11-26T00:00:00.000Z', variaveis: ['ibge_populacao'],
  territorio: { selecoes: [], municipios: ['293050'], referencia: 'residencia', ufs_busca: [], busca_completa: true },
  periodo: { inicio: '2024-01', fim: '2024-12', granularidade: 'ano', base_sih: 'competencia', margem_competencias: 0 },
  saida: { ...DEFAULT_RECIPE_OUTPUT }, calendario: DEFAULT_CALENDAR,
};

const bundle = (pacote: GeneratedBundle['pacote']): GeneratedBundle => ({
  out: { script: '# LACIR\n# /// script\nprint(1)\n# ///\n', config: { variaveis: [] }, dependencies: ['openpyxl==3.1.5'], requiresPython: '>=3.10,<3.13', blocks: [], bytes: 40, estimateMb: 5 },
  pacote, estimates: [], municipios: 1, ufsBusca: [], catalogVersion: 'x',
  resumo: { territorio: 'Serrinha (BA)', periodo: '2024', saida: 'agregado por municipio' },
});

describe('painel de gerar o comando', () => {
  it('com o pacote publicado, mostra e copia a linha curta do uvx e o tutorial fala do pacote', async () => {
    const user = userEvent.setup();
    render(<GeneratePanel recipe={recipe} disabled={false} onGenerate={async () => bundle({ ok: true, versao: '1.0.0', receita: 'L1abcDEF-_', pyarrow: false, json: '{}' })} />);
    await user.click(screen.getByRole('button', { name: /Gerar comando de coleta/ }));
    const comando = await screen.findByLabelText('Comando que vai ser copiado', {}, { timeout: 5000 });
    expect(comando.textContent).toMatch(/uvx --python 3\.12 lacir-coletor@1\.0\.0 L1abcDEF-_$/);
    expect(comando.textContent).not.toContain('\n');
    await waitFor(() => expect(screen.getByText('comando curto pronto')).toBeInTheDocument());
    await user.click(screen.getByRole('button', { name: 'Tutorial' }));
    const tutorial = await screen.findByRole('dialog', { name: /Tutorial: rodar a coleta/ });
    expect(within(tutorial).getByText(/baixa o pacote/)).toBeInTheDocument();
    expect(within(tutorial).queryByText(/a tela é limpa/)).not.toBeInTheDocument();
  });

  it('sem pacote publicado, copiar e baixar são botões separados e o comando copiado leva o script (funciona sozinho)', async () => {
    const user = userEvent.setup();
    render(<GeneratePanel recipe={recipe} disabled={false} onGenerate={async () => bundle(null)} />);
    await user.click(screen.getByRole('button', { name: /Gerar comando de coleta/ }));
    expect(await screen.findByRole('button', { name: /^Copiar comando$/ }, { timeout: 5000 })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /^Baixar lacir_coleta\.py$/ })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /e copiar comando/ })).not.toBeInTheDocument();
    expect(screen.queryByLabelText('Comando que vai ser copiado')).not.toBeInTheDocument();
    expect(screen.queryByText('comando curto pronto')).not.toBeInTheDocument();
  });

  it('tutorial: colar (com o terminal em branco e a coleta como ela é), baixar o arquivo, parar com Ctrl+C e imagens dos erros', async () => {
    const user = userEvent.setup();
    render(<GeneratePanel recipe={recipe} disabled={false} onGenerate={async () => bundle(null)} />);
    await user.click(screen.getByRole('button', { name: /Gerar comando de coleta/ }));
    await user.click(await screen.findByRole('button', { name: 'Tutorial' }, { timeout: 5000 }));
    const tutorial = await screen.findByRole('dialog', { name: /Tutorial: rodar a coleta/ });
    await user.click(within(within(tutorial).getByRole('navigation', { name: 'Sistema operacional do tutorial' })).getByRole('button', { name: 'Mac' }));
    expect(within(tutorial).getByRole('img', { name: /fica um tempo sem mostrar nada/ })).toBeInTheDocument();
    expect(within(tutorial).getByRole('img', { name: 'A coleta em andamento no terminal' })).toHaveTextContent('control+C para parar ou cancelar');
    expect(within(tutorial).getByRole('img', { name: 'Menu depois de apertar Ctrl+C' })).toHaveTextContent('[3] Cancelar e apagar esta coleta');
    await user.click(within(tutorial).getByRole('radio', { name: 'Baixar lacir_coleta.py' }));
    expect(within(tutorial).getByRole('heading', { name: /Baixar o script/ })).toBeInTheDocument();
    expect(within(tutorial).getByRole('img', { name: 'Linha que roda o script baixado' })).toHaveTextContent(/ls -t lacir_coleta\*\.py/);
    expect(within(tutorial).queryByRole('img', { name: /fica um tempo sem mostrar nada/ })).not.toBeInTheDocument();
    await user.click(within(tutorial).getByRole('tab', { name: 'Ajuda' }));
    const ftp = within(tutorial).getByText(/Fica em "conectando…"/);
    await user.click(ftp);
    expect(within(tutorial).getByRole('img', { name: /Como aparece na tela: Fica em "conectando/ })).toHaveTextContent('ESTA REDE BLOQUEIA O DATASUS');
  });
});
