import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { ModeChoiceCard } from '@/features/tests/shared/ModeChoiceCard';
import { AnalysisInfo } from '@/shared/info/AnalysisInfo';
import { FamilyAnalysisOptions } from './FamilyAnalysisOptions';
import { AnalysisField } from './formControls';
import { METRIC_HELP } from '@/shared/info/fieldHelp';

describe('ajuda dos controles de análise', () => {
  it('explica com exemplos cada erro-padrão oferecido pelo campo', async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    render(<AnalysisField label="Erros-padrão">
      <select value="model" onChange={onChange}>
        <option value="model">Do modelo</option>
        <option value="hc0">Robustos (HC0)</option>
        <option value="cluster">Robustos por agrupamento (HC0)</option>
      </select>
    </AnalysisField>);

    const trigger = screen.getByRole('button', { name: 'Informações sobre Erros-padrão' });
    trigger.focus();
    await user.keyboard('{Enter}');
    const help = await screen.findByRole('dialog', { name: 'Erros-padrão' });
    expect(within(help).getByText(/30 municípios observados uma vez/)).toBeVisible();
    expect(within(help).getByText(/maior entre pacientes idosos/)).toBeVisible();
    expect(within(help).getByText(/selecione cnes para agrupar/)).toBeVisible();
    expect(within(help).queryByText(/defasagem 3/)).not.toBeInTheDocument();
    expect(onChange).not.toHaveBeenCalled();
    await user.keyboard('{Escape}');
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(trigger).toHaveFocus();
  });

  it('distingue as opções de correlação GEE do valor exibido nos resultados', async () => {
    const user = userEvent.setup();
    render(<>
      <AnalysisField label="Correlação de trabalho">
        <select defaultValue="exchangeable">
          <option value="exchangeable">Permutável</option>
          <option value="independence">Independência</option>
        </select>
      </AnalysisField>
      <AnalysisInfo title="Correlação de trabalho" detail={METRIC_HELP['Correlação de trabalho']} />
    </>);
    const [fieldHelp, metricHelp] = screen.getAllByRole('button', { name: 'Informações sobre Correlação de trabalho' });
    await user.click(fieldHelp);
    const options = await screen.findByRole('dialog');
    expect(within(options).getByText(/pares A–B, A–C e B–C/)).toBeVisible();
    expect(within(options).getByText(/mantenha o cnes na estimação/)).toBeVisible();
    await user.keyboard('{Escape}');
    await user.click(metricHelp);
    const metric = await screen.findByRole('dialog');
    expect(within(metric).getByText(/mesmo 0,12 a qualquer par/)).toBeVisible();
    expect(within(metric).queryByText(/mantenha o cnes/)).not.toBeInTheDocument();
  });

  it('mostra exemplos para todos os tipos de cálculo sem trocar a seleção', async () => {
    const user = userEvent.setup();
    const onSelect = vi.fn();
    render(<FamilyAnalysisOptions family="logistica" busy={false} onSelect={onSelect} onExpand={vi.fn()} />);
    await user.click(screen.getByRole('button', { name: 'Informações sobre Tipo de cálculo' }));
    const help = await screen.findByRole('dialog', { name: 'Tipo de cálculo' });
    expect(within(help).getByText(/1 para óbito e 0 para alta/)).toBeVisible();
    expect(within(help).getByText(/admissões urgentes e eletivas/)).toBeVisible();
    expect(within(help).getByText(/Hospitais A e B podem ter mortalidades basais diferentes/)).toBeVisible();
    expect(within(help).getByText(/24 curas em 30 casos/)).toBeVisible();
    expect(within(help).getByText(/40, 65 e 90 curas/)).toBeVisible();
    expect(onSelect).not.toHaveBeenCalled();
    await user.keyboard('{Escape}');
    await user.click(screen.getByRole('radio', { name: 'GEE' }));
    expect(onSelect).toHaveBeenCalledWith('advanced-gee');
  });

  it('explica as duas escalas do preditor e dá um exemplo concreto para o controle de spline', async () => {
    const user = userEvent.setup();
    render(<>
      <AnalysisInfo title="Aplicar log natural" />
      <AnalysisInfo title="Nós da spline (separados por ponto e vírgula)" />
    </>);
    await user.click(screen.getByRole('button', { name: 'Informações sobre Aplicar log natural' }));
    const transform = await screen.findByRole('dialog');
    expect(within(transform).getByText(/mesmo aumento de R\$ 500/)).toBeVisible();
    expect(within(transform).getByText(/são ambos uma duplicação/)).toBeVisible();
    await user.keyboard('{Escape}');
    await user.click(screen.getByRole('button', { name: /Informações sobre Nós da spline/ }));
    expect(await screen.findByText(/10; 30; 50/)).toBeVisible();
  });

  it('mostra exemplos distintos para modos do teste no mesmo i', async () => {
    const user = userEvent.setup();
    render(<ModeChoiceCard groupLabel="Coeficiente" value="pearson" onChange={vi.fn()} options={[
      { id: 'pearson', title: 'Pearson', description: 'Mede associação linear.' },
      { id: 'spearman', title: 'Spearman', description: 'Mede associação por postos.' },
    ]} />);
    await user.click(screen.getByRole('button', { name: 'Sobre as opções de coeficiente' }));
    const help = await screen.findByRole('dialog', { name: 'Opções de coeficiente' });
    expect(within(help).getByText(/y vale 2, 4, 6/)).toBeVisible();
    expect(within(help).getByText(/y vale 2, 5, 6/)).toBeVisible();
  });
});
