import type { DatasetProfile } from './dataset';
import type { AnalysisRecipe, AnalysisRun } from './recipe';
import type { JoinAudit, JoinPlan } from './join';
import type { EnvironmentalAudit, EnvironmentalPlan } from './environment';

export interface AnalysisSource {
  file: File;
  sheetName?: string;
  join?: JoinAudit;
  environment?: EnvironmentalAudit;
}

export type AnalysisRequest =
  | { action: 'inspect'; source: AnalysisSource }
  | { action: 'preflight'; source: AnalysisSource; recipe: AnalysisRecipe }
  | { action: 'join'; source: AnalysisSource; auxiliary: AnalysisSource; plan: JoinPlan }
  | { action: 'environment'; source: AnalysisSource; exposure: AnalysisSource; coverage: AnalysisSource; plan: EnvironmentalPlan }
  | { action: 'run'; source: AnalysisSource; recipe: AnalysisRecipe };

export type AnalysisTerminalLineKind = 'command' | 'step' | 'iter' | 'ok' | 'warn' | 'error';

export interface AnalysisTerminalEntry {
  id: number;
  kind: AnalysisTerminalLineKind;
  text: string;
  detail?: string;
  elapsedMs?: number;
}

export type AnalysisResponse =
  | { type: 'progress'; label: string }
  | { type: 'log'; kind: AnalysisTerminalLineKind; text: string; detail?: string }
  | { type: 'profile'; value: DatasetProfile }
  | { type: 'preflight-ok' }
  | { type: 'result'; value: AnalysisRun }
  | { type: 'joined'; value: { csv: string; audit: JoinAudit } }
  | { type: 'environment'; value: { csv: string; environment: EnvironmentalAudit } }
  | { type: 'error'; label: string };
