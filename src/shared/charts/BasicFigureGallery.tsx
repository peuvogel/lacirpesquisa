import { useMemo } from 'react';
import { extractActiveDatasetTable } from '@/features/tests/shared/handoffBindings';
import { useStatisticsSession } from '@/shared/session/StatisticsSessionProvider';
import { formatStudyContextSubtitle, normalizeStudyContextKey, readStudyContext } from '@/features/tests/shared/studyContext';
import { basicStatisticalFigures } from './basicStatisticalFigures';
import { StatisticalFigureGallery } from './StatisticalFigureGallery';

export function BasicFigureGallery({ scope, output }: { scope: string; output: unknown }) {
  const { dataset, visualPreferences } = useStatisticsSession();
  const studyContext = readStudyContext(visualPreferences, normalizeStudyContextKey(scope));
  const contextSubtitle = formatStudyContextSubtitle(studyContext) || undefined;
  const activeTable = useMemo(
    () => (dataset ? extractActiveDatasetTable(dataset) : undefined),
    [dataset],
  );
  const figures = useMemo(
    () => basicStatisticalFigures(
      scope,
      output,
      dataset?.sourceLabel,
      dataset ? String(dataset.confirmedAt) : undefined,
      activeTable,
    ),
    [scope, output, dataset?.sourceLabel, dataset?.confirmedAt, activeTable],
  );
  return <StatisticalFigureGallery figures={figures} title="Gráficos descritivos e diagnósticos" contextSubtitle={contextSubtitle} />;
}
