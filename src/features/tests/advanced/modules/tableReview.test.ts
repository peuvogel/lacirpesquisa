import { describe, expect, it } from 'vitest';
import {
  applyDocumentReviewUpdate,
  applyPreviewColumnOverrides,
  buildEditableTableDocument,
  detectAdvancedColumnRoles,
  diffActiveColumnRenames,
  dropRenamedCutpointFlags,
  dropRenamedPredictorErrors,
  indexActiveColumnNames,
} from './tableReview';
import type { DatasetProfile } from '@/features/advanced-analysis/dataset';
import { setTableColumnEnabled, setTableColumnName, setTableColumnType } from '@/shared/data-input/tableDocument';

const baseProfile: DatasetProfile = {
  name: 'coorte.csv',
  fingerprint: 'a'.repeat(64),
  rowsTotal: 3,
  emptyRows: 0,
  previewRows: [
    ['10', 'A'],
    ['20', 'B'],
    ['30', 'A'],
  ],
  columns: [
    { name: 'desfecho', kind: 'numeric', missing: 0 },
    { name: 'grupo', kind: 'categorical', missing: 0 },
  ],
  columnStats: {
    desfecho: { nonMissing: 3, numericCount: 3, integerCount: 3, nonNegativeCount: 3, positiveCount: 3, binary01Count: 0, distinctCount: 3, min: 10, max: 30, exact: true },
    grupo: { nonMissing: 3, numericCount: 0, integerCount: 0, nonNegativeCount: 0, positiveCount: 0, binary01Count: 0, distinctCount: 2, exact: true },
  },
};

describe('tableReview helpers', () => {
  it('builds an editable TableDocument aligned with detected column kinds for delimited datasets', () => {
    const csv = 'desfecho;grupo\n10;A\n20;B\n30;A';
    const doc = buildEditableTableDocument(baseProfile, 'coorte.csv', csv);
    expect(doc).toBeDefined();
    expect(doc!.columns.map((c) => c.type)).toEqual(['numerica', 'categorica']);
    expect(doc!.columns.every((c) => !c.explicitType)).toBe(true);
    expect(doc!.rows).toHaveLength(3);
  });

  it('skips editable TableDocument for binary Parquet/Excel files while keeping detected column roles', () => {
    const parquetProfile: DatasetProfile = { ...baseProfile, name: 'base.parquet', rowsTotal: 50_000 };
    expect(buildEditableTableDocument(parquetProfile, 'base.parquet')).toBeUndefined();
    expect(detectAdvancedColumnRoles(parquetProfile.columns)).toEqual(['numerica', 'categorica']);
  });

  it('projects explicit column type overrides, column exclusions, and invalid headers cleanly', () => {
    const csv = 'desfecho;grupo\n10;A\n20;B\n30;A';
    const doc = buildEditableTableDocument(baseProfile, 'coorte.csv', csv)!;

    const retyped = setTableColumnType(doc, doc.columns[0]!.id, 'categorica');
    const retypedResult = applyDocumentReviewUpdate(retyped, baseProfile, baseProfile, 'coorte.csv');
    expect(retypedResult.error).toBeUndefined();
    expect(retypedResult.profile?.columns[0]?.kind).toBe('categorical');
    expect(retypedResult.profile?.columns[0]?.explicitKind).toBe(true);

    const excluded = setTableColumnEnabled(doc, doc.columns[1]!.id, false);
    const excludedResult = applyDocumentReviewUpdate(excluded, baseProfile, baseProfile, 'coorte.csv');
    expect(excludedResult.profile?.columns.map((c) => c.name)).toEqual(['desfecho']);
    expect(excludedResult.csv).toBe('"desfecho"\n"10"\n"20"\n"30"');

    const duplicated = setTableColumnName(doc, doc.columns[1]!.id, 'desfecho');
    expect(applyDocumentReviewUpdate(duplicated, baseProfile, baseProfile, 'coorte.csv').error).toMatch(/únicos/i);

    const noneEnabled = setTableColumnEnabled(excluded, doc.columns[0]!.id, false);
    expect(applyDocumentReviewUpdate(noneEnabled, baseProfile, baseProfile, 'coorte.csv').error).toMatch(/pelo menos uma coluna/i);
  });

  it('applies column role and exclusion overrides on preview-only profiles', () => {
    const updated = applyPreviewColumnOverrides(
      baseProfile,
      baseProfile,
      ['categorica', 'categorica'],
      [true, false],
    );
    expect(updated.error).toBeUndefined();
    expect(updated.profile?.columns).toEqual([{ name: 'desfecho', kind: 'categorical', missing: 0, explicitKind: true }]);

    const empty = applyPreviewColumnOverrides(
      baseProfile,
      baseProfile,
      ['ignorar', 'categorica'],
      [true, false],
    );
    expect(empty.error).toMatch(/pelo menos uma coluna/i);
  });

  it('tracks committed column renames across disabled states, swap, and predictor error cleanup', () => {
    const csv = 'desfecho;grupo\n10;A\n20;B\n30;A';
    const doc = buildEditableTableDocument(baseProfile, 'coorte.csv', csv)!;
    const baseline = indexActiveColumnNames(doc, baseProfile);
    expect(Object.fromEntries(baseline)).toEqual({
      [doc.columns[0]!.id]: 'desfecho',
      [doc.columns[1]!.id]: 'grupo',
    });

    // Simulate disabling col 1, renaming while disabled, and re-enabling it.
    const disabled = setTableColumnEnabled(doc, doc.columns[1]!.id, false);
    const disabledReview = applyDocumentReviewUpdate(disabled, baseProfile, baseProfile, 'coorte.csv');
    const step1 = diffActiveColumnRenames(baseline, disabled, disabledReview.profile!);
    expect(step1.renameMap.size).toBe(0);

    const renamedWhileDisabled = setTableColumnName(disabled, doc.columns[1]!.id, 'uf');
    const reenabled = setTableColumnEnabled(renamedWhileDisabled, doc.columns[1]!.id, true);
    const enabledReview = applyDocumentReviewUpdate(reenabled, baseProfile, disabledReview.profile!, 'coorte.csv');
    const step2 = diffActiveColumnRenames(step1.nextNamesById, reenabled, enabledReview.profile!);
    expect(Object.fromEntries(step2.renameMap)).toEqual({ grupo: 'uf' });

    const renameMap = new Map([['grupo', 'uf']]);
    expect(dropRenamedPredictorErrors(
      { 'predictor.grupo.cutpoints': 'erro', 'predictor.outro.cutpoints': 'erro2', 'series.interventions': 'erro3' },
      renameMap,
    )).toEqual({ 'predictor.outro.cutpoints': 'erro2', 'series.interventions': 'erro3' });
    expect([...dropRenamedCutpointFlags(new Set(['grupo', 'outro']), renameMap)]).toEqual(['outro']);
  });
});

