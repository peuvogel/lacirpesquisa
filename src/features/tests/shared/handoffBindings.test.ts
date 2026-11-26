import { describe, expect, it } from 'vitest';
import { createTableDocument, type TableDocument } from '@/shared/data-input/tableDocument';
import type { SessionDataset } from '@/shared/session/StatisticsSessionProvider';
import { buildBasicToAdvancedHandoff, extractActiveDatasetTable } from './handoffBindings';

function makeDataset(headers: string[], rows: string[][], mutate?: (doc: TableDocument) => void): SessionDataset {
  const table = createTableDocument(headers, rows, 'teste.csv');
  mutate?.(table);
  return {
    headers,
    rows,
    sourceLabel: 'teste.csv',
    confirmedAt: 1,
    table,
  };
}

describe('handoffBindings', () => {
  it('excludes disabled/ignored columns and disabled rows when extracting active data', () => {
    const dataset = makeDataset(
      ['contagem', 'exposicao', 'observacao'],
      [
        ['4', '10', 'manter'],
        ['9', '20', 'desativada'],
        ['6', '30', 'manter'],
      ],
      (doc) => {
        doc.columns[2]!.type = 'ignorar';
        doc.rowsEnabled = [true, false, true];
      },
    );

    expect(extractActiveDatasetTable(dataset)).toEqual({
      headers: ['contagem', 'exposicao'],
      rows: [
        ['4', '10'],
        ['6', '30'],
      ],
    });
  });

  it('binds Poisson outcome, predictor and offset automatically', () => {
    const dataset = makeDataset(
      ['casos', 'dose', 'populacao'],
      [['5', '2', '1000'], ['8', '3', '1500']],
    );

    const handoff = buildBasicToAdvancedHandoff('poisson', dataset);
    expect(handoff.bindings).toEqual({
      outcome: 'casos',
      offset: 'populacao',
      predictors: [{ column: 'dose', kind: 'numeric', role: 'exposure' }],
    });
  });

  it('converts wide Mann–Whitney format to tidy long columns and bindings', () => {
    const dataset = makeDataset(
      ['Hospital A', 'Hospital B'],
      [['12', '19'], ['14', '']],
    );

    const handoff = buildBasicToAdvancedHandoff('mann-whitney', dataset, { format: 'wide' });
    expect(handoff.table).toEqual({
      headers: ['desfecho', 'grupo'],
      rows: [
        ['12', 'Hospital A'],
        ['14', 'Hospital A'],
        ['19', 'Hospital B'],
      ],
    });
    expect(handoff.bindings).toEqual({
      outcome: 'desfecho',
      group: 'grupo',
    });
  });

  it('binds categorical group and outcome for Kruskal–Wallis and Qui-quadrado', () => {
    const kw = buildBasicToAdvancedHandoff('kruskal-dunn', makeDataset(['tempo_internacao', 'regiao'], [['5', 'N'], ['9', 'S']]));
    expect(kw.bindings).toEqual({ outcome: 'tempo_internacao', group: 'regiao' });

    const chi = buildBasicToAdvancedHandoff('qui-quadrado', makeDataset(['tratamento', 'desfecho'], [['A', 'sim'], ['B', 'nao']]));
    expect(chi.bindings).toEqual({ outcome: 'desfecho', group: 'tratamento' });
  });
});
