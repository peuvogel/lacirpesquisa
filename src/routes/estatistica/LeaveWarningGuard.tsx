import { useStatisticsSession } from '@/shared/session/StatisticsSessionProvider';
import { useLeaveWarning } from '@/shared/hooks/useLeaveWarning';

/** Invisible guard mounted only on Estatística (D-18). Renders nothing. */
export function LeaveWarningGuard({ force = false }: { force?: boolean } = {}): null {
  const { hasUnsavedChanges } = useStatisticsSession();
  useLeaveWarning(force || hasUnsavedChanges);
  return null;
}
