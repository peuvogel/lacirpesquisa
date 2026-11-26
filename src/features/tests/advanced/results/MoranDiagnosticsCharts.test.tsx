import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { profileTable } from '@/features/advanced-analysis/dataset';
import { computeMoranGlobalZScore, fitMoran } from '@/features/advanced-analysis/spatial';
import { summarizeDataset } from '@/features/advanced-analysis/summary';
import golden from '@/features/advanced-analysis/testData/spatial-r.json';
import { makeAdvancedExample } from '../examples';
import { MoranDiagnosticsCharts } from './MoranDiagnosticsCharts';

import { chooseOption } from '@/test/selectMenu';
describe('MoranDiagnosticsCharts e Z-score analítico de Moran', () => {
  it('calcula variância e escore Z de Moran Global corretamente e retorna null para n=2 degenerado', () => {
    const clusteredFit = fitMoran(golden.observations, golden.adjacency, golden.config);
    const inference = computeMoranGlobalZScore(clusteredFit);
    expect(inference).not.toBeNull();
    expect(inference!.variance).toBeGreaterThan(0);
    expect(inference!.zScore).toBeGreaterThan(1.96);
    expect(inference!.regime).toBe('clustered');
    expect(inference!.pNormalTwoSided).toBeLessThan(0.05);

    const degenerate = fitMoran(
      [{ id: 'a', value: 1 }, { id: 'b', value: 2 }],
      { grain: 'municipio', version: 'v1', neighbors: { a: ['b'], b: ['a'] } },
      { permutations: 0 },
    );
    expect(computeMoranGlobalZScore(degenerate)).toBeNull();
  });

  it('produz tabulation.moran completo e renderiza Dispersão de Moran (GeoDa) e Curva Crítica (ArcGIS)', async () => {
    const user = userEvent.setup();
    const { csv, recipe } = makeAdvancedExample('advanced-moran');
    const lines = csv.trim().split('\n');
    const headers = lines[0]!.split(';');
    const rows = lines.slice(1).map((line) => line.split(';'));
    const data = profileTable(headers, rows);
    const fingerprint = 'd'.repeat(64);

    const run = summarizeDataset({ ...recipe, fingerprint }, data, fingerprint, 'moran.csv');
    const moran = run.result.tabulation.moran;
    expect(moran).toBeDefined();
    expect(moran!.points.length).toBeGreaterThan(10);
    expect(moran!.sdZ).toBeCloseTo(1, 3);
    expect(run.figures.some((f) => f.figure_id === 'summary-curve')).toBe(false);

    render(<MoranDiagnosticsCharts moran={moran!} contextSubtitle="CID-10 I21 · UFs" />);

    const scatterCard = screen.getByRole('article', { name: /Dispersão de Moran: cirurgias/i });
    const curveCard = screen.getByRole('article', { name: /Autocorrelação espacial global/i });
    expect(scatterCard).toBeVisible();
    expect(curveCard).toBeVisible();

    // Legenda GeoDa com os 5 grupos
    const legendGroup = within(scatterCard).getByRole('group', { name: 'Legenda dos quadrantes LISA' });
    expect(within(legendGroup).getByRole('button', { name: /Não significativo/ })).toBeVisible();
    expect(within(legendGroup).getByRole('button', { name: /Alto–Alto/ })).toBeVisible();
    expect(within(legendGroup).getByRole('button', { name: /Baixo–Baixo/ })).toBeVisible();
    expect(within(legendGroup).getByRole('button', { name: /Baixo–Alto/ })).toBeVisible();
    expect(within(legendGroup).getByRole('button', { name: /Alto–Baixo/ })).toBeVisible();

    // Trocar filtro para todos os quadrantes reclassifica pontos sem corte de p
    const sigSelect = within(scatterCard).getByLabelText('Critério de significância LISA');
    await chooseOption(user, sigSelect, 'all');
    expect(within(legendGroup).getByRole('button', { name: /Não significativo \(0\)/ })).toBeInTheDocument();

    // Curva crítica ArcGIS com regimes e tabela
    expect(within(curveCard).getByText('(Aleatório)')).toBeInTheDocument();
    expect(within(curveCard).getByText('Disperso')).toBeInTheDocument();
    expect(within(curveCard).getByText('Aleatório')).toBeInTheDocument();
    expect(within(curveCard).getAllByText('Agrupado').length).toBeGreaterThanOrEqual(2);
    expect(within(curveCard).getByText(/> 2,58/)).toBeInTheDocument();
  });
});
