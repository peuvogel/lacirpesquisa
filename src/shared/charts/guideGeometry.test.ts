import { describe, expect, it } from 'vitest';
import { bandAt, bandRectangles, constrainBandMove, constrainBandStroke, guideFromSpan, guideSpan, suggestFigureGuide } from './guideGeometry';
import { figure } from './statisticalFigures';
import type { FigureGuide } from './figureAppearance';
const source = figure({ statistic: 'test', source: 'base', version: '1' }, 'id', 'scatter', 'Teste', 2, { descricao: '', exemplo: '', xLabel: 'x', yLabel: 'y', series: [{ name: 'S', data: [{ x: 0, y: 0 }, { x: 100, y: 100 }] }] });
const state = { minX: 0, maxX: 100, minY: 0, maxY: 100, isXNumeric: true, labels: [] };
const band = (id: string, axis: 'x' | 'y', from: string, to: string): FigureGuide => ({ id, axis, from, to, kind: 'band', label: id, color: '#ff0000', opacity: .2, dashed: false });
describe('áreas pintadas sem sobreposição', () => {
  it('para no primeiro limite vizinho, nos dois sentidos, e recusa começar em área ocupada', () => {
    const bands = [band('a', 'x', '20', '40'), band('b', 'x', '60', '70')];
    expect(constrainBandStroke(source, state, bands, 'x', .1, .9)).toEqual([.1, .2]);
    expect(constrainBandStroke(source, state, bands, 'x', .9, .1)).toEqual([.7, .9]);
    expect(constrainBandStroke(source, state, bands, 'x', .3, .9)).toBeUndefined();
    expect(constrainBandStroke(source, state, bands, 'x', .4, .6)).toEqual([.4, .6]);
  });
  it('limita deslocamento e redimensionamento sem mudar a largura ao mover', () => {
    const first = band('a', 'x', '0', '20'); const other = band('b', 'x', '40', '60');
    expect(constrainBandMove(source, state, [first, other], first, .8, 'body')).toEqual([.2, .4]);
    expect(constrainBandMove(source, state, [first, other], first, .8, 'end')).toEqual([0, .4]);
  });
  it('subtrai cruzamentos entre faixas horizontais e verticais e seleciona a cor visível', () => {
    const bands = [band('old', 'x', '20', '40'), band('new', 'y', '20', '80')];
    const parts = bandRectangles(source, state, bands);
    expect(parts).toHaveLength(3);
    expect(bandAt(parts, .3, .5)).toBe('old');
    expect(bandAt(parts, .8, .5)).toBe('new');
    for (let i = 0; i < parts.length; i++) for (let j = i + 1; j < parts.length; j++) {
      const a = parts[i], b = parts[j];
      const overlap = Math.max(0, Math.min(a.left + a.width, b.left + b.width) - Math.max(a.left, b.left)) * Math.max(0, Math.min(a.top + a.height, b.top + b.height) - Math.max(a.top, b.top));
      expect(overlap).toBe(0);
    }
  });
  it('mantém prioridade das áreas anteriores, inclusive faixas totalmente contidas', () => {
    const parts = bandRectangles(source, state, [band('old', 'x', '10', '90'), band('inside', 'x', '20', '30')]);
    expect(parts).toHaveLength(1); expect(parts[0].guideId).toBe('old');
    expect(bandRectangles(source, state, [{ ...band('hidden', 'x', '0', '100'), opacity: 0 }, band('visible', 'x', '20', '40')])).toHaveLength(1);
  });
  it('pinta categorias inteiras, respeitando os limites exatos das células', () => {
    const categorical = { ...source, tipo_apexcharts: 'bar' as const, series: [{ name: 'N', data: [{ x: 'BA', y: 5 }, { x: 'SP', y: 10 }] }] };
    const old = band('sp', 'x', 'SP', 'SP');
    expect(guideSpan(categorical, state, old)).toEqual([.5, 1]);
    const span = constrainBandStroke(categorical, state, [old], 'x', .1, .9)!;
    const next = guideFromSpan(categorical, state, band('ba', 'x', '', ''), span);
    expect(next).toMatchObject({ from: 'BA', to: 'BA' });
    expect(guideSpan(categorical, state, next)).toEqual([0, .5]);
  });
  it('respeita escala de razões e não interpreta categorias ausentes como posições válidas', () => {
    const log = { ...source, exponentiateX: true }; const logState = { ...state, minX: 0, maxX: Math.log(4) };
    expect(guideSpan(log, logState, band('ratio', 'x', '1', '2'))).toEqual([0, .5]);
    expect(guideSpan(log, logState, band('invalid', 'x', '-1', '2'))).toBeUndefined();
  });
});


it('adiciona marcações do painel dentro do domínio observado, em um intervalo livre', () => {
  const high = { ...source, series: [{ name: 'S', data: [{ x: 20, y: 120 }, { x: 30, y: 190 }] }] };
  const seed = band('first', 'y', '0', '10');
  const line = suggestFigureGuide(high, [], { ...seed, kind: 'line' })!;
  expect(Number(line.from)).toBe(155);
  const first = suggestFigureGuide(high, [], seed)!;
  expect(Number(first.from)).toBeGreaterThan(120); expect(Number(first.to)).toBeLessThan(190);
  const second = suggestFigureGuide(high, [first], { ...seed, id: 'second' })!;
  const interval = (g: typeof seed) => [Math.min(Number(g.from), Number(g.to)), Math.max(Number(g.from), Number(g.to))];
  const a = interval(first), b = interval(second);
  expect(Math.min(a[1], b[1]) - Math.max(a[0], b[0])).toBeLessThanOrEqual(0);
});
