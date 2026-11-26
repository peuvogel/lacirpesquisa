import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { worldFigures } from './statisticalFigures';
import { WorldCountryFigure } from './WorldCountryFigure';
import userEvent from '@testing-library/user-event';
import { chooseOption } from '@/test/selectMenu';

const context = { statistic: 'comparação', source: 'coorte.csv', version: 'v1' };
const rows = [{ country: 'Brasil', time: '2020', y: 10, denominator: 100 }, { country: 'BRA', time: '2021', y: 20, denominator: 1000 },
  { country: 'USA', time: '2020', y: 0, denominator: 1000 }, { country: 'Argentina', time: '2020', y: 5, denominator: 500 },
  { country: 'América do Sul', time: '2020', y: 99, denominator: 100 }, { country: 'WLD', time: '2020', y: 999, denominator: 100 }];
const plan = { outcome: 'eventos', time: 'Ano', measure: 'rate' as const, multiplier: 100000 };

describe('mapas mundiais e comparações', () => {
  it('agrupa aliases, mantém denominadores e não soma países com totais continentais ou mundiais', () => {
    const figures = worldFigures(context, rows, plan);
    const map = figures[0];
    expect(map.n).toBe(4);
    expect(map.series[0].data.find(({ x }) => x === 'BRA')?.y).toBeCloseTo(30 / 1100 * 100000);
    expect(map.series[0].data.find(({ x }) => x === 'USA')?.y).toBe(0);
    expect(map.series[0].data).toHaveLength(3);
    const continent = figures.find(({ figure_id }) => figure_id === 'world-continent-comparison')!;
    expect(continent.series[0].data.find(({ x }) => x === 'América do Sul')?.y).toBeCloseTo(35 / 1600 * 100000);
    expect(figures[1].reference).toBeCloseTo(30 / 1100 * 100000);
    expect(figures.find(({ figure_id }) => figure_id === 'world-brazil-global')?.n).toBe(2);
  });
  it('mostra 239 geometrias, valores por ano e estados sem dados no navegador', async () => {
    const user = userEvent.setup();
    render(<WorldCountryFigure figure={worldFigures(context, rows, plan)[0]} height={500} />);
    expect(screen.getAllByRole('button').length).toBeGreaterThan(230);
    expect(screen.getByRole('button', { name: /^Estados Unidos \(USA\): 0$/ })).toBeInTheDocument();
    await chooseOption(user, screen.getByRole('combobox', { name: 'Período do mapa mundial' }), '2');
    expect(screen.getByRole('button', { name: /^Estados Unidos \(USA\): Sem dados$/ })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /^Brasil \(BRA\): 2\.000$/ })).toBeInTheDocument();
  });
  it('aceita bases já agregadas por continente', () => {
    const figures = worldFigures(context, [{ country: 'África', y: 10 }, { country: 'Europa', y: 20 }], { outcome: 'taxa' });
    expect(figures[0].mapLevel).toBe('continent');
    expect(figures[0].series[0].data.map(({ x }) => x)).toEqual(['Africa', 'Europe']);
  });
});
