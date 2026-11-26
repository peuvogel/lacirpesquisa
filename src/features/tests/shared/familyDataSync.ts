import type { FamilyDatasetSnapshot } from '@/features/tests/advanced/modules/types';
import { legacyStats, legacyUtils } from '@/shared/data-input/legacyAdapters';
import { readTabularFileState } from '@/shared/data-input/parseTabular';
import { createTableDocument, type TableDocument } from '@/shared/data-input/tableDocument';
import type { SessionDataset } from '@/shared/session/StatisticsSessionProvider';

/**
 * Identidade de uma tabela do modo básico. Muda quando outra base é importada
 * (novo id) ou quando a tabela é editada (nova revisão).
 */
export function sessionTableSignature(dataset: SessionDataset | null | undefined): string | undefined {
  if (!dataset) return undefined;
  return dataset.table ? `${dataset.table.id}:${dataset.table.revision}` : `legacy:${dataset.confirmedAt}`;
}

function datasetFromDocument(table: TableDocument): SessionDataset {
  return {
    headers: table.columns.map((column) => column.name),
    rows: table.rows,
    sourceLabel: table.sourceLabel,
    confirmedAt: Date.now(),
    table,
  };
}

/**
 * Caminho síncrono: bases pequenas já têm a tabela editável no modo avançado,
 * com as edições feitas lá, e entram no modo básico sem nova leitura.
 */
export function editableFamilyDataset(snapshot: FamilyDatasetSnapshot): SessionDataset | undefined {
  return snapshot.tableDoc ? datasetFromDocument(snapshot.tableDoc) : undefined;
}

/**
 * Converte a base aberta num modo avançado de uma família (ex.: logística
 * multinível) na tabela do modo básico da mesma família, para que trocar o tipo
 * de cálculo nunca deixe para trás os dados importados. Bases sem tabela
 * editável (grandes ou em planilha) são lidas do arquivo. Devolve `undefined`
 * quando o formato não pode ser lido no modo básico.
 */
export async function familyDatasetToSession(snapshot: FamilyDatasetSnapshot): Promise<SessionDataset | undefined> {
  const editable = editableFamilyDataset(snapshot);
  if (editable) return editable;
  const label = snapshot.isExample ? 'exemplo' : snapshot.profile.name || snapshot.source.file.name;
  const state = await readTabularFileState(snapshot.source.file, legacyUtils, legacyStats);
  if (state.status !== 'loaded' || !state.headers.length) return undefined;
  return datasetFromDocument(createTableDocument(state.headers, state.bodyRows, label));
}
