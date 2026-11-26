import { act, renderHook } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { buildDescriptiveChart, type FigureDataset, type SavedDescriptiveChart } from './descriptiveChart';
import { useDescriptiveCharts } from './useDescriptiveCharts';
const context = { statistic: 'teste', source: 'base', version: '1' };
const charts: SavedDescriptiveChart[] = [{ id: 'custom', spec: { kind: 'bar', x: 'g', y: 'x', measure: 'mean' } }];
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

describe('processamento de gráficos', () => {
  it('restaura a figura original ao remover uma personalização', () => {
    vi.useFakeTimers();
    const dataset: FigureDataset = { headers: ['g', 'x'], rows: [['A', '2'], ['A', '4']] };
    const { result, rerender } = renderHook(({ list }) => useDescriptiveCharts(dataset, list, context), { initialProps: { list: charts } });
    act(() => { vi.advanceTimersByTime(160); });
    expect(result.current.figures.get('custom')?.series[0].data[0].y).toBe(3);
    rerender({ list: [] });
    expect(result.current.figures.size).toBe(0);
    expect(result.current.busy).toBe(false);
  });
  it('envia 20.000 linhas ao worker, cancela trabalho anterior e ignora resposta atrasada', () => {
    vi.useFakeTimers();
    const instances: Array<{ onmessage: (event: { data: unknown }) => void; postMessage: ReturnType<typeof vi.fn>; terminate: ReturnType<typeof vi.fn> }> = [];
    vi.stubGlobal('Worker', class {
      onmessage = () => {}; postMessage = vi.fn(); terminate = vi.fn();
      constructor() { instances.push(this); }
    });
    const dataset: FigureDataset = { headers: ['g', 'x'], rows: Array.from({ length: 20_000 }, (_, i) => ['A', String(i)]) };
    const { result, rerender, unmount } = renderHook(({ list }) => useDescriptiveCharts(dataset, list, context), { initialProps: { list: charts } });
    act(() => { vi.advanceTimersByTime(160); });
    expect(instances[0].postMessage.mock.calls[0][0].dataset.rows).toHaveLength(20_000);
    expect(result.current.busy).toBe(true);
    const second: SavedDescriptiveChart[] = [{ id: 'custom', spec: { ...charts[0].spec, measure: 'sum' } }];
    rerender({ list: second });
    expect(instances[0].terminate).toHaveBeenCalled();
    act(() => { vi.advanceTimersByTime(160); });
    const expected = buildDescriptiveChart(dataset, second[0].spec, context, 'custom');
    act(() => { instances[1].onmessage({ data: { figures: [expected], errors: {} } }); });
    expect(result.current.figures.get('custom')?.series[0].data[0].y).toBe(199990000);
    act(() => { instances[0].onmessage({ data: { figures: [], errors: { custom: 'late' } } }); });
    expect(result.current.figures.get('custom')).toEqual(expected);
    expect(result.current.errors).toEqual({});
    unmount(); expect(instances[1].terminate).toHaveBeenCalled();
  });
  it('agrupa alterações rápidas antes de iniciar o processamento', () => {
    vi.useFakeTimers();
    const worker = vi.fn(function () { return { postMessage: vi.fn(), terminate: vi.fn() }; });
    vi.stubGlobal('Worker', worker);
    const dataset: FigureDataset = { headers: ['g', 'x'], rows: Array.from({ length: 2000 }, () => ['A', '1']) };
    const { rerender } = renderHook(({ list }) => useDescriptiveCharts(dataset, list, context), { initialProps: { list: charts } });
    act(() => { vi.advanceTimersByTime(100); });
    rerender({ list: [{ id: 'custom', spec: { ...charts[0].spec, measure: 'count' } }] });
    act(() => { vi.advanceTimersByTime(100); });
    expect(worker).not.toHaveBeenCalled();
    act(() => { vi.advanceTimersByTime(60); });
    expect(worker).toHaveBeenCalledTimes(1);
  });
});
