import { AdvancedWorkbench } from './AdvancedWorkbench';
import type { AdvancedTestComponentProps } from './types';

export function PoissonAjustadaTest(props: AdvancedTestComponentProps) {
  return <AdvancedWorkbench testId="advanced-poisson" {...props} />;
}

export function BinomialNegativaAjustadaTest(props: AdvancedTestComponentProps) {
  return <AdvancedWorkbench testId="advanced-nb" {...props} />;
}

export function BinomialAgrupadaTest(props: AdvancedTestComponentProps) {
  return <AdvancedWorkbench testId="advanced-binomial" {...props} />;
}

export function QuaseBinomialTest(props: AdvancedTestComponentProps) {
  return <AdvancedWorkbench testId="advanced-quasi" {...props} />;
}

export function LogisticaAjustadaTest(props: AdvancedTestComponentProps) {
  return <AdvancedWorkbench testId="advanced-logistic" {...props} />;
}

export function LogisticaGeeTest(props: AdvancedTestComponentProps) {
  return <AdvancedWorkbench testId="advanced-gee" {...props} />;
}

export function LogisticaMultinivelTest(props: AdvancedTestComponentProps) {
  return <AdvancedWorkbench testId="advanced-mixed" {...props} />;
}

export function RegressaoLinearTest(props: AdvancedTestComponentProps) {
  return <AdvancedWorkbench testId="advanced-linear" {...props} />;
}

