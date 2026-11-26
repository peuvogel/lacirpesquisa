import type { DatasetProfile } from './dataset';
import type { AnalysisRecipe, AnalysisRun } from './recipe';
import type { AnalysisSource, AnalysisRequest, AnalysisResponse, AnalysisTerminalLineKind } from './workerProtocol';
import type { JoinAudit, JoinPlan } from './join';
import type { EnvironmentalAudit, EnvironmentalPlan } from './environment';

export interface AnalysisOptions {
  signal: AbortSignal;
  onProgress: (label: string) => void;
  onLog?: (entry: { kind: AnalysisTerminalLineKind; text: string; detail?: string }) => void;
}

function submit(request: AnalysisRequest, { signal, onProgress, onLog }: AnalysisOptions): Promise<DatasetProfile | AnalysisRun | { csv: string; audit: JoinAudit } | { csv: string; environment: EnvironmentalAudit } | null> {
  return new Promise((resolve, reject) => {
    if (signal.aborted) throw new DOMException('Operação cancelada.', 'AbortError');
    if (typeof Worker === 'undefined') throw new Error('Este navegador não oferece Web Workers para a análise avançada.');
    const worker = new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' });
    function finish() {
      signal.removeEventListener('abort', abort);
      worker.terminate();
    }
    function abort() {
      finish();
      reject(new DOMException('Operação cancelada.', 'AbortError'));
    }
    worker.addEventListener('message', (event: MessageEvent<AnalysisResponse>) => {
      if (signal.aborted) return;
      const response = event.data;
      if (response.type === 'progress') {
        onProgress(response.label);
        return;
      }
      if (response.type === 'log') {
        onLog?.({ kind: response.kind, text: response.text, detail: response.detail });
        return;
      }
      finish();
      if (response.type === 'error') reject(new Error(response.label));
      else if (response.type === 'preflight-ok') resolve(null);
      else resolve(response.value);
    });
    worker.addEventListener('error', () => {
      finish();
      reject(new Error('O navegador não conseguiu iniciar ou completar o cálculo.'));
    });
    worker.addEventListener('messageerror', () => {
      finish();
      reject(new Error('O navegador não conseguiu carregar os dados para o cálculo.'));
    });
    signal.addEventListener('abort', abort, { once: true });
    try {
      worker.postMessage(request);
    } catch (error) {
      finish();
      reject(error);
    }
  });
}

export async function joinDataset(source: AnalysisSource, auxiliary: AnalysisSource, plan: JoinPlan, options: AnalysisOptions) {
  const result = await submit({ action: 'join', source, auxiliary, plan }, options);
  if (!result || !('audit' in result)) throw new Error('O cruzamento retornou uma resposta inesperada.');
  return result;
}

export async function prepareEnvironment(source: AnalysisSource, exposure: AnalysisSource, coverage: AnalysisSource, plan: EnvironmentalPlan, options: AnalysisOptions) {
  const result = await submit({ action: 'environment', source, exposure, coverage, plan }, options);
  if (!result || !('environment' in result) || !('csv' in result)) throw new Error('A preparação ambiental retornou uma resposta inesperada.');
  return result;
}

export async function openDataset(source: AnalysisSource, options: AnalysisOptions): Promise<DatasetProfile> {
  const result = await submit({ action: 'inspect', source }, options);
  if (!result || !('rowsTotal' in result)) throw new Error('O leitor retornou uma resposta inesperada.');
  return result;
}

export async function preflightAnalysis(source: AnalysisSource, recipe: AnalysisRecipe, options: AnalysisOptions): Promise<void> {
  await submit({ action: 'preflight', source, recipe }, options);
}

export async function runAnalysis(source: AnalysisSource, recipe: AnalysisRecipe, options: AnalysisOptions): Promise<AnalysisRun> {
  const result = await submit({ action: 'run', source, recipe }, options);
  if (!result || !('result' in result)) throw new Error('O cálculo retornou uma resposta inesperada.');
  return result;
}
