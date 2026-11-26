import type { DatasetProfile } from '@/features/advanced-analysis/dataset';
import type { AnalysisRecipe, AnalysisRun, NamedAnalysis } from '@/features/advanced-analysis/recipe';
import type { AnalysisSource } from '@/features/advanced-analysis/workerProtocol';
import type { TestId } from '@/features/tests/registry';
import type { TabularColumnRole } from '@/shared/data-input/recognizedColumnsFromTabular';
import type { TableDocument } from '@/shared/data-input/tableDocument';
import type { AdvancedTestId } from '../registry';

export interface AdvancedHandoffBindings {
  question?: string;
  outcome?: string;
  offset?: string;
  predictors?: Array<{ column: string; kind: 'numeric' | 'categorical'; role?: 'exposure' | 'adjustment' }>;
  group?: string;
  x?: string;
}

export interface AdvancedHandoff {
  id: number;
  testId: AdvancedTestId;
  table?: { headers: string[]; rows: string[][] };
  analyses?: NamedAnalysis[];
  bindings?: AdvancedHandoffBindings;
  /**
   * Identidade (id:revisão) da tabela do modo básico que originou `table`.
   * Permite reconhecer, numa troca seguinte, que a base avançada já é a mesma
   * do modo básico e não precisa ser reaberta (o que zeraria a configuração).
   */
  signature?: string;
}

export interface AdvancedTabSnapshot {
  source?: AnalysisSource;
  profile?: DatasetProfile;
  baseProfile?: DatasetProfile;
  tableDoc?: TableDocument;
  previewRoles?: TabularColumnRole[];
  previewEnabled?: boolean[];
  tableError?: string;
  auxiliary?: { source: AnalysisSource; profile: DatasetProfile };
  recipe: AnalysisRecipe;
  variants: NamedAnalysis[];
  rawText: string;
  isExample: boolean;
  selectedVariant: number;
  result?: AnalysisRun;
  invalidCutpoints: Set<string>;
  rawErrors: Record<string, string>;
  error: string;
  dataError: string;
  appliedHandoffId?: number;
  /** Assinatura da tabela do modo básico de onde vieram os dados atuais, se vieram de lá. */
  originSignature?: string;
}

export interface FamilyDatasetSnapshot {
  source: AnalysisSource;
  profile: DatasetProfile;
  baseProfile?: DatasetProfile;
  tableDoc?: TableDocument;
  previewRoles?: TabularColumnRole[];
  previewEnabled?: boolean[];
  tableError?: string;
  rawText: string;
  isExample: boolean;
  /**
   * Assinatura da tabela do modo básico equivalente a esta base. Ausente quando
   * a base foi importada ou editada no próprio modo avançado.
   */
  originSignature?: string;
}

export interface AdvancedTabStore {
  tabs: Map<AdvancedTestId, AdvancedTabSnapshot>;
  familyDatasets: Map<TestId, FamilyDatasetSnapshot>;
}

export interface AdvancedTestComponentProps {
  onSelectTest: (id: AdvancedTestId) => void;
  handoff?: AdvancedHandoff;
  store: AdvancedTabStore;
}

