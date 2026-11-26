import { useRef } from 'react';
import type { AdvancedTestId } from './registry';
import { renderAdvancedTest } from './modules/renderAdvancedTest';
import type { AdvancedHandoff, AdvancedHandoffBindings, AdvancedTabStore } from './modules/types';

export type { AdvancedHandoff, AdvancedHandoffBindings };

export interface AdvancedTestRouterProps {
  testId?: AdvancedTestId;
  onSelectTest: (id: AdvancedTestId) => void;
  handoff?: AdvancedHandoff;
  /**
   * Estado das abas avançadas. A página pode fornecê-lo para ler a base da
   * família ao voltar ao cálculo básico; sem ele, o roteador mantém o próprio.
   */
  store?: AdvancedTabStore;
}

/**
 * Lazy-loaded advanced tests host that maintains per-test session state
 * and dispatches the selected analysis to its dedicated module.
 */
export function AdvancedTestRouter({ testId, onSelectTest, handoff, store }: AdvancedTestRouterProps) {
  const storeRef = useRef<AdvancedTabStore>({
    tabs: new Map(),
    familyDatasets: new Map(),
  });

  if (!testId) return null;

  return renderAdvancedTest(testId, {
    onSelectTest,
    handoff,
    store: store ?? storeRef.current,
  });
}

export { AdvancedTestRouter as AdvancedAnalysis };
