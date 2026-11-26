import { describe, expect, it } from 'vitest';
import { buildDatasetFromConfirmed as anovaGroups, validateDataset as validateAnova } from '@/features/tests/anova-tukey/anovaEngine';
import { buildDatasetFromConfirmed as kruskalGroups, validateDataset as validateKruskal } from '@/features/tests/kruskal-dunn/kruskalEngine';
import { buildDatasetFromConfirmed as mannWhitneyGroups } from '@/features/tests/mann-whitney/mannWhitneyEngine';
import { buildDatasetFromConfirmed as contingency, validateColumnTypes } from '@/features/tests/qui-quadrado/quiQuadradoEngine';
import { prepareGroupedSamples } from '@/shared/data-input/groupedSamples';
import { createTableDocument } from '@/shared/data-input/tableDocument';
import { profileUfColumn } from './brazilianUf';

const groupInput = {
  headers: ['dias', 'Localidade'],
  rows: [['1', 'BA'], ['2', 'Bahia'], ['3', '29'], ['4', 'pe'], ['5', 'PERNAMBUCO'], ['6', '26']],
  recognizedColumns: { desfecho: 0, grupo: 1 },
};

describe('agrupamentos geográficos dos testes básicos', () => {
  it('reúne os mesmos estados em ANOVA, Kruskal e Mann–Whitney sem modificar as entradas', () => {
    const before = structuredClone(groupInput.rows);
    for (const build of [anovaGroups, kruskalGroups]) {
      const result = build(groupInput);
      expect(result.groupOrder).toEqual(['BA', 'PE']);
      expect(result.groups).toEqual({ BA: [1, 2, 3], PE: [4, 5, 6] });
    }
    expect(mannWhitneyGroups(groupInput)).toMatchObject({
      groupOrder: ['BA', 'PE'], groupA: [1, 2, 3], groupB: [4, 5, 6],
    });
    const document = createTableDocument(groupInput.headers, groupInput.rows, 'teste');
    expect(prepareGroupedSamples(document, 'mann-whitney', 'long', groupInput.recognizedColumns).groups)
      .toMatchObject([{ label: 'BA', values: [1, 2, 3] }, { label: 'PE', values: [4, 5, 6] }]);
    expect(groupInput.rows).toEqual(before);
    expect(document.rows).toEqual(before);
  });

  it('considera sigla, nome e código de uma mesma UF como um único grupo', () => {
    const input = { ...groupInput, headers: ['dias', 'grupo'], rows: groupInput.rows.slice(0, 3) };
    expect(validateAnova(anovaGroups(input))[0]).toMatch(/dois grupos distintos/);
    expect(validateKruskal(kruskalGroups(input))[0]).toMatch(/dois grupos distintos/);
    expect(mannWhitneyGroups(input).groupOrder).toEqual(['BA']);
    const data = createTableDocument(['BA', 'Bahia'], [['1', '4'], ['2', '5'], ['3', '6']], 'teste');
    const prepared = prepareGroupedSamples(data, 'mann-whitney', 'wide', { grupo_a: 0, grupo_b: 1 });
    expect(prepared.groups.map(({ label }) => label)).toEqual(['BA']);
    expect(prepared.issues).toContainEqual(expect.objectContaining({ code: 'group_count', severity: 'error' }));
  });

  it('reúne as células de contingência da mesma UF e aceita um código estadual explícito como categoria', () => {
    const rows = [['BA', 'sim'], ['Bahia', 'não'], ['29', 'sim'], ['pe', 'sim'], ['Pernambuco', 'não'], ['26', 'não']];
    const bindings = { categoria_a: 0, categoria_b: 1 };
    const dataset = contingency({ headers: ['UF', 'evento'], rows, recognizedColumns: bindings });
    expect(dataset).toMatchObject({ rowLabels: ['BA', 'PE'], colLabels: ['sim', 'não'], table: [[2, 1], [1, 2]], totalN: 6 });
    expect(validateColumnTypes(['UF', 'evento'], [['29', 'sim'], ['26', 'não']], bindings)).toEqual([]);
    expect(validateColumnTypes(['idade', 'evento'], [['29', 'sim'], ['26', 'não']], bindings)).toHaveLength(1);
  });

  it('reconhece séries de siglas, mantém estados conflitantes visíveis e preserva identificadores individuais', () => {
    expect(profileUfColumn('local', [['sp'], ['BA'], ['Pe']], 0)).toMatchObject({
      evidence: 'values', states: ['BA', 'PE', 'SP'],
    });
    expect(profileUfColumn('idade', [['29'], ['26'], ['35']], 0)).toBeUndefined();
    const individual = { ...groupInput, headers: ['dias', 'id_paciente'], rows: groupInput.rows.slice(0, 3) };
    expect(anovaGroups(individual).groupOrder).toEqual(['BA', 'Bahia', '29']);
    const unresolved = { ...groupInput, headers: ['dias', 'UF'], rows: [...groupInput.rows, ['7', 'BA/PE'], ['8', 'ignorado']] };
    expect(kruskalGroups(unresolved).groupOrder).toEqual(['BA', 'PE', 'BA/PE', 'ignorado']);
  });
});
