import { AdvancedWorkbench } from './AdvancedWorkbench';
import type { AdvancedTestComponentProps } from './types';

export function PoissonPainelTest(props: AdvancedTestComponentProps) {
  return <AdvancedWorkbench testId="advanced-panel" {...props} />;
}

export function SerieTemporalInterrompidaTest(props: AdvancedTestComponentProps) {
  return <AdvancedWorkbench testId="advanced-series" {...props} />;
}

export function SplinesRestritasTest(props: AdvancedTestComponentProps) {
  return <AdvancedWorkbench testId="advanced-spline" {...props} />;
}

export function DlnmTest(props: AdvancedTestComponentProps) {
  return <AdvancedWorkbench testId="advanced-dlnm" {...props} />;
}

export function CoxSobrevivenciaTest(props: AdvancedTestComponentProps) {
  return <AdvancedWorkbench testId="advanced-cox" {...props} />;
}

