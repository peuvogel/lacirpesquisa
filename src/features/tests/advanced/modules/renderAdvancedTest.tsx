import type { AdvancedTestId } from '../registry';
import {
  CoxSobrevivenciaTest,
  DlnmTest,
  PoissonPainelTest,
  SerieTemporalInterrompidaTest,
  SplinesRestritasTest,
} from './longitudinalTests';
import {
  BinomialAgrupadaTest,
  BinomialNegativaAjustadaTest,
  LogisticaAjustadaTest,
  LogisticaGeeTest,
  LogisticaMultinivelTest,
  PoissonAjustadaTest,
  QuaseBinomialTest,
  RegressaoLinearTest,
} from './regressionTests';
import {
  ConcentracaoDesigualdadeTest,
  FisherExatoTest,
  KruskalGrupoTest,
  LoessBootstrapTest,
  MannWhitneyGrupoTest,
  MoranEspacialTest,
  PareamentoPropensaoTest,
  PraisWinstenGrupoTest,
  QuiQuadradoGrupoTest,
  ResumoGrupoTaxasTest,
  SpearmanGrupoTest,
  TabelaUmTest,
} from './summaryAndSpatialTests';
import type { AdvancedTestComponentProps } from './types';

/**
 * Exhaustive module switch mirroring `renderActiveTest` in `EstatisticaPage.tsx`:
 * adding a new id to `ADVANCED_TESTS` without registering a module here fails at compile time.
 */
export function renderAdvancedTest(
  testId: AdvancedTestId,
  props: AdvancedTestComponentProps,
) {
  switch (testId) {
    case 'advanced-poisson':
      return <PoissonAjustadaTest key={testId} {...props} />;
    case 'advanced-nb':
      return <BinomialNegativaAjustadaTest key={testId} {...props} />;
    case 'advanced-binomial':
      return <BinomialAgrupadaTest key={testId} {...props} />;
    case 'advanced-quasi':
      return <QuaseBinomialTest key={testId} {...props} />;
    case 'advanced-logistic':
      return <LogisticaAjustadaTest key={testId} {...props} />;
    case 'advanced-gee':
      return <LogisticaGeeTest key={testId} {...props} />;
    case 'advanced-mixed':
      return <LogisticaMultinivelTest key={testId} {...props} />;
    case 'advanced-linear':
      return <RegressaoLinearTest key={testId} {...props} />;
    case 'advanced-panel':
      return <PoissonPainelTest key={testId} {...props} />;
    case 'advanced-series':
      return <SerieTemporalInterrompidaTest key={testId} {...props} />;
    case 'advanced-spline':
      return <SplinesRestritasTest key={testId} {...props} />;
    case 'advanced-dlnm':
      return <DlnmTest key={testId} {...props} />;
    case 'advanced-cox':
      return <CoxSobrevivenciaTest key={testId} {...props} />;
    case 'advanced-prais':
      return <PraisWinstenGrupoTest key={testId} {...props} />;
    case 'advanced-loess':
      return <LoessBootstrapTest key={testId} {...props} />;
    case 'advanced-concentration':
      return <ConcentracaoDesigualdadeTest key={testId} {...props} />;
    case 'advanced-moran':
      return <MoranEspacialTest key={testId} {...props} />;
    case 'advanced-propensity':
      return <PareamentoPropensaoTest key={testId} {...props} />;
    case 'advanced-fisher':
      return <FisherExatoTest key={testId} {...props} />;
    case 'advanced-chi-square':
      return <QuiQuadradoGrupoTest key={testId} {...props} />;
    case 'advanced-kruskal':
      return <KruskalGrupoTest key={testId} {...props} />;
    case 'advanced-mann-whitney':
      return <MannWhitneyGrupoTest key={testId} {...props} />;
    case 'advanced-spearman':
      return <SpearmanGrupoTest key={testId} {...props} />;
    case 'advanced-describe':
      return <ResumoGrupoTaxasTest key={testId} {...props} />;
    case 'advanced-table1':
      return <TabelaUmTest key={testId} {...props} />;
    default: {
      const exhaustive: never = testId;
      return exhaustive;
    }
  }
}

