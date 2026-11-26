import { AdvancedWorkbench } from './AdvancedWorkbench';
import type { AdvancedTestComponentProps } from './types';

export function PraisWinstenGrupoTest(props: AdvancedTestComponentProps) {
  return <AdvancedWorkbench testId="advanced-prais" {...props} />;
}

export function LoessBootstrapTest(props: AdvancedTestComponentProps) {
  return <AdvancedWorkbench testId="advanced-loess" {...props} />;
}

export function ConcentracaoDesigualdadeTest(props: AdvancedTestComponentProps) {
  return <AdvancedWorkbench testId="advanced-concentration" {...props} />;
}

export function MoranEspacialTest(props: AdvancedTestComponentProps) {
  return <AdvancedWorkbench testId="advanced-moran" {...props} />;
}

export function PareamentoPropensaoTest(props: AdvancedTestComponentProps) {
  return <AdvancedWorkbench testId="advanced-propensity" {...props} />;
}

export function FisherExatoTest(props: AdvancedTestComponentProps) {
  return <AdvancedWorkbench testId="advanced-fisher" {...props} />;
}

export function QuiQuadradoGrupoTest(props: AdvancedTestComponentProps) {
  return <AdvancedWorkbench testId="advanced-chi-square" {...props} />;
}

export function KruskalGrupoTest(props: AdvancedTestComponentProps) {
  return <AdvancedWorkbench testId="advanced-kruskal" {...props} />;
}

export function MannWhitneyGrupoTest(props: AdvancedTestComponentProps) {
  return <AdvancedWorkbench testId="advanced-mann-whitney" {...props} />;
}

export function SpearmanGrupoTest(props: AdvancedTestComponentProps) {
  return <AdvancedWorkbench testId="advanced-spearman" {...props} />;
}

export function ResumoGrupoTaxasTest(props: AdvancedTestComponentProps) {
  return <AdvancedWorkbench testId="advanced-describe" {...props} />;
}


export function TabelaUmTest(props: AdvancedTestComponentProps) {
  return <AdvancedWorkbench testId="advanced-table1" {...props} />;
}
