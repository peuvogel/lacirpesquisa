import { describe, expect, it } from 'vitest';
import type { AnalysisRun } from '@/features/advanced-analysis/recipe';
import { checkFlow, emptyFlow, flowFromRun, layoutFlow, mapNode, newNode, parseFlow, toGraceFlow, walk, wrapText, type FlowNode, type LaidNode } from './studyFlow';

function run(overrides: Partial<AnalysisRun['cohort']> = {}): AnalysisRun {
  const figure = (id: string, yLabel: string, data: Array<{ x: string; y: number }>) => ({ figure_id: id, tipo_apexcharts: 'bar', titulo: '', descricao: '', exemplo: '',
    unidade: '', grupo: '', dados_origem: [], estatistica_id: '', n: 850, nota_metodologica: '', fonte: '', data_version: '', xLabel: 'fistula', yLabel, series: [{ name: 'N', data }] });
  return {
    version: 1, engine: 'teste', executedAt: '2026-11-24T12:00:00.000Z', dataName: 'dados.xlsx', formula: 'obito ~ fistula',
    missingPolicy: 'complete-cases', references: {},
    recipe: { version: 1, fingerprint: '', question: 'Fístula e óbito', model: 'logistic', outcome: 'obito', variance: 'model',
      predictors: [{ column: 'fistula', kind: 'categorical' }], interactions: [], filters: [{ column: 'urgencia', equals: '1' }, { column: 'idade', atLeast: 18 }] },
    cohort: { imported: 1000, empty: 4, filtered: 120, missing: 30, analyzed: 850, events: 70,
      attrition: { filters: [100, 20], missing: [{ column: 'idade', excluded: 18 }, { column: 'sexo', excluded: 12 }] }, ...overrides },
    result: { coefficients: [], covariance: [], confidenceCritical: 1.96, warnings: [], predictions: [], deviance: 0, dispersion: 1,
      observedZeros: 0, expectedZeros: 0, dfResid: 1 },
    figures: [figure('group-size', 'Observações', [{ x: 'Com', y: 200 }, { x: 'Sem', y: 650 }]),
      figure('group-outcome', 'Evento (%)', [{ x: 'Com', y: 14.5 }, { x: 'Sem', y: 6.3 }])],
  } as unknown as AnalysisRun;
}

const chain = (node: FlowNode) => { const out: FlowNode[] = []; walk(node, (n) => out.push(n)); return out; };

describe('fluxograma do estudo (árvore)', () => {
  it('usa a atrição real: uma exclusão por filtro e por variável ausente, e os grupos da exposição', () => {
    const flow = flowFromRun(run());
    const nodes = chain(flow.root);
    expect(nodes.map(({ n }) => n)).toEqual([1004, 880, 850, 200, 650]);
    expect(flow.root.detail).toBe('dados.xlsx');
    expect(flow.root.exclusions.map(({ reason, n }) => [reason, n])).toEqual([
      ['Excluídos por linha vazia', 4],
      ['Excluídos por não atender ao critério urgencia = 1', 100],
      ['Excluídos por não atender ao critério idade ≥ 18', 20],
    ]);
    expect(nodes[1]!.exclusions.map(({ n }) => n)).toEqual([18, 12]);
    expect(nodes[2]!.detail).toBe('70 com obito');
    expect(nodes[3]).toMatchObject({ title: 'fistula: Com', detail: 'Evento (%): 14,5' });
    expect(checkFlow(flow)).toEqual([]);
  });

  it('omite etapas sem exclusão e leva a origem dos dados para a primeira caixa', () => {
    const flow = flowFromRun(run({ empty: 0, filtered: 0, missing: 0, analyzed: 1000, attrition: { filters: [0, 0], missing: [] } }));
    expect(flow.root.title).toBe('Amostra analítica final');
    expect(flow.root.detail).toContain('dados.xlsx');
    expect(flow.root.children).toHaveLength(2);
  });

  it('confere a conta em cada divisão', () => {
    const flow = flowFromRun(run());
    const eligible = flow.root.children[0]!;
    const edited = { ...flow, root: mapNode(flow.root, eligible.id, (node) => ({ ...node, n: 900 })) };
    expect(checkFlow(edited).map(({ message }) => message).join(' ')).toContain('a etapa seguinte informa 900');
  });

  it('posiciona ramos sem sobreposição e exclusões à direita do tronco', () => {
    const flow = emptyFlow();
    flow.root.n = 308;
    flow.root.exclusions[0]!.n = 23;
    const eligible = flow.root.children[0]!;
    eligible.n = 285;
    eligible.children = [newNode('DAC obstrutiva ≥50%', 217), newNode('DAC não obstrutiva <50%', 68)];
    eligible.children[1]!.children = [newNode('MINOCA', 11), newNode('INOCA/ANOCA', 57)];
    const layout = layoutFlow(flow);
    const all: LaidNode[] = [];
    const collect = (node: LaidNode) => { all.push(node); node.children.forEach(collect); };
    collect(layout.root);
    expect(all).toHaveLength(6);
    const byLevel = new Map<number, LaidNode[]>();
    all.forEach((node) => byLevel.set(node.y, [...(byLevel.get(node.y) ?? []), node]));
    for (const level of byLevel.values()) {
      const sorted = [...level].sort((a, b) => a.cx - b.cx);
      for (let i = 1; i < sorted.length; i += 1) expect(sorted[i]!.cx - sorted[i]!.w / 2).toBeGreaterThan(sorted[i - 1]!.cx + sorted[i - 1]!.w / 2);
    }
    const rootExcl = layout.root.exclusions[0]!;
    expect(rootExcl.x).toBeGreaterThan(layout.root.cx);
    expect(rootExcl.y).toBeGreaterThan(layout.root.y + layout.root.h);
    expect(rootExcl.y + rootExcl.h).toBeLessThan(layout.root.children[0]!.y);
    expect(layout.root.children[0]!.link).toBe('sides');
    expect(all.every((node) => node.cx - node.w / 2 >= 0 && node.cx + node.w / 2 <= layout.width)).toBe(true);
  });

  it('exporta para o pôster e reabre o JSON salvo', () => {
    const flow = flowFromRun(run());
    const grace = toGraceFlow(flow);
    expect(grace.steps).toHaveLength(3);
    expect(grace.steps.at(-1)).toMatchObject({ highlight: true });
    expect(String(grace.steps.at(-1)!.subtitle)).toContain('fistula: Com: 200');
    const reopened = parseFlow(JSON.stringify(flow));
    expect(chain(reopened.root).map(({ n }) => n)).toEqual([1004, 880, 850, 200, 650]);
    expect(() => parseFlow('{"version":1}')).toThrow();
    expect(wrapText('palavra '.repeat(30), 120, 7).every((line) => line.length <= 17)).toBe(true);
  });
});
