import { useState } from 'react';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import {
  analyzeSeriesTimeColumns,
  detectSeriesTimeUnit,
  type SeriesPlan,
} from '@/features/advanced-analysis/timeSeries';
import { selectWheelOption } from '@/test/wheelPicker';
import { HarmonicWavePreview } from './HarmonicWavePreview';
import { SeriesDesign } from './SeriesDesign';

import { chooseOption } from '@/test/selectMenu';
function ControlledSeriesDesign() {
  const [plan, setPlan] = useState<SeriesPlan | undefined>({
    column: 'mes',
    unit: 'month',
    interventions: ['2020-03'],
    season: { period: 12, harmonics: 1 },
  });
  return (
    <SeriesDesign
      columns={[
        { name: 'mes', kind: 'categorical', missing: 0 },
        { name: 'obitos', kind: 'numeric', missing: 0 },
      ]}
      plan={plan}
      onChange={setPlan}
    />
  );
}

describe('HarmonicWavePreview', () => {
  it('reage em tempo real ao girar a roleta de harmônicos no SeriesDesign sem exibir cabeçalho ou badges redundantes', async () => {
    const user = userEvent.setup();
    const { container } = render(<ControlledSeriesDesign />);

    const initialWaveD = screen.getByTestId('harmonic-composite-wave').getAttribute('d');
    expect(initialWaveD).toMatch(/^M/);
    expect(screen.queryByText(/Onda senoidal em tempo real/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/termos \(sen\/cos\)/i)).not.toBeInTheDocument();
    expect(screen.queryByText('1×')).not.toBeInTheDocument();
    expect(container.querySelector('[data-harmonics="1"]')).toBeTruthy();

    await selectWheelOption(user, 'Número de harmônicos', '4');

    expect(container.querySelector('[data-harmonics="4"]')).toBeTruthy();

    await waitFor(() => {
      const updatedWaveD = screen.getByTestId('harmonic-composite-wave').getAttribute('d');
      expect(updatedWaveD).toBeTruthy();
      expect(updatedWaveD).not.toBe(initialWaveD);
      const layer4Opacity = Number(
        container.querySelector('[data-harmonic-layer="4"]')?.getAttribute('opacity') ?? '0',
      );
      expect(layer4Opacity).toBeGreaterThan(0.05);
    });
  });

  it('sinaliza ciclo curto em tempo real e atualiza a geometria mesmo pausado', async () => {
    const user = userEvent.setup();
    const view = render(<HarmonicWavePreview harmonics={2} period={12} unit="month" />);

    await user.click(screen.getByRole('button', { name: 'Pausar animação da onda' }));
    const pausedWaveD = screen.getByTestId('harmonic-composite-wave').getAttribute('d');

    view.rerender(<HarmonicWavePreview harmonics={5} period={8} unit="month" />);
    expect(view.container.querySelector('[data-harmonics="5"]')).toBeTruthy();
    expect(screen.getByText(/Ciclo curto: precisa ser maior que 10 para 5 harmônicos/i)).toBeVisible();
    expect(screen.getByTestId('harmonic-composite-wave').getAttribute('d')).not.toBe(pausedWaveD);
  });

  it('reconhece automaticamente Unidade de tempo (Ano, Mês, Dia) pela tabela, recomenda coluna e trava com cadeado', async () => {
    const user = userEvent.setup();

    expect(detectSeriesTimeUnit('ano', ['2018', '2019', '2020'])).toMatchObject({
      unit: 'year',
      unitLabel: 'Ano',
      confidence: 'high',
      shouldLock: true,
      compatibleUnits: ['year'],
    });
    expect(detectSeriesTimeUnit('competencia', ['01/2020', '02/2020', '03/2020'])).toMatchObject({
      unit: 'month',
      unitLabel: 'Mês',
      confidence: 'high',
      shouldLock: true,
    });
    expect(detectSeriesTimeUnit('data', ['2020-01-01', '2020-02-01', '2020-03-01'])).toMatchObject({
      unit: 'month',
      unitLabel: 'Mês',
      confidence: 'high',
      shouldLock: true,
    });
    expect(detectSeriesTimeUnit('dt_inter', ['2020-03-01', '2020-03-02', '2020-03-03'])).toMatchObject({
      unit: 'day',
      unitLabel: 'Dia',
      confidence: 'high',
      shouldLock: true,
    });

    const columns = [
      { name: 'competencia', kind: 'categorical' as const, missing: 0 },
      { name: 'ano_ref', kind: 'numeric' as const, missing: 0 },
      { name: 'dt_diaria', kind: 'date' as const, missing: 0 },
      { name: 'internacoes', kind: 'numeric' as const, missing: 0 },
    ];
    const rows = [
      ['2021-01', '2021', '2021-01-01', '120'],
      ['2021-02', '2022', '2021-01-02', '135'],
      ['2021-03', '2023', '2021-01-03', '150'],
    ];

    const tableAnalysis = analyzeSeriesTimeColumns(columns, rows);
    expect(tableAnalysis.byColumn.competencia?.unit).toBe('month');
    expect(tableAnalysis.byColumn.ano_ref?.unit).toBe('year');
    expect(tableAnalysis.byColumn.dt_diaria?.unit).toBe('day');

    function InteractiveSeries() {
      const [plan, setPlan] = useState<SeriesPlan | undefined>({
        column: '',
        unit: 'day',
        interventions: [],
      });
      return <SeriesDesign required columns={columns} rows={rows} plan={plan} onChange={setPlan} />;
    }

    render(<InteractiveSeries />);

    // Mesmo antes de selecionar a coluna manualmente, Unidade de tempo já reconhece a melhor coluna da tabela ('competencia' → Mês) e tranca o cadeado
    expect(screen.getByText(/Coluna temporal identificada:/i)).toBeVisible();
    expect(screen.getByTestId('series-unit-detection-badge')).toHaveAttribute('data-detected-unit', 'month');
    expect(screen.getByTestId('series-unit-detection-badge')).toHaveAttribute('data-unit-locked', 'true');

    // Selecionar 'ano_ref' deve reconhecer Ano automaticamente e trancar o cadeado
    await chooseOption(user, screen.getByLabelText('Coluna de tempo'), 'ano_ref');
    const badge = screen.getByTestId('series-unit-detection-badge');
    expect(badge).toHaveAttribute('data-detected-unit', 'year');
    expect(badge).toHaveAttribute('data-unit-locked', 'true');

    const unitRadiogroup = screen.getByRole('radiogroup', { name: 'Unidade de tempo' });
    expect(within(unitRadiogroup).getByRole('radio', { name: 'Ano' })).toHaveAttribute('aria-checked', 'true');
    expect(within(unitRadiogroup).getByRole('radio', { name: 'Mês' })).toBeDisabled();

    // Destrancar o cadeado e trocar manualmente para Mês (incompatível com AAAA) exibe alerta e botão de correção
    await user.click(screen.getByRole('button', { name: 'Desbloquear Unidade de tempo' }));
    expect(within(unitRadiogroup).getByRole('radio', { name: 'Mês' })).toBeEnabled();
    await user.click(within(unitRadiogroup).getByRole('radio', { name: 'Mês' }));

    const alert = screen.getByTestId('series-unit-recommendation-alert');
    expect(alert).toHaveAttribute('data-recommended-unit', 'year');
    expect(alert).toHaveTextContent(/Incompatível com a tabela/i);

    await user.click(within(alert).getByRole('button', { name: 'Usar Ano' }));
    expect(within(unitRadiogroup).getByRole('radio', { name: 'Ano' })).toHaveAttribute('aria-checked', 'true');
    expect(screen.getByTestId('series-unit-detection-badge')).toHaveAttribute('data-unit-locked', 'true');

    // Trocar para 'dt_diaria' reconhece Dia automaticamente e tranca o cadeado
    await chooseOption(user, screen.getByLabelText('Coluna de tempo'), 'dt_diaria');
    expect(screen.getByTestId('series-unit-detection-badge')).toHaveAttribute('data-detected-unit', 'day');
    expect(within(unitRadiogroup).getByRole('radio', { name: 'Dia' })).toHaveAttribute('aria-checked', 'true');
  });
});
