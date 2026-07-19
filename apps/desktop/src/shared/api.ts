import type {
  AppSnapshot,
  BulkSnapshot,
  CreateProjectInput,
  DiagnosticResult,
  NormalizedQuestion,
  PilotMetrics,
  Project,
  RuntimeAction,
  RuntimeControlResult,
  RuntimeTarget,
} from '@stepwise/schemas';

export type CaptureResult = {
  record: NormalizedQuestion;
  stage: 'awaiting-operator' | 'approved' | 'rejected';
  evidencePaths: string[];
};

export type ReconnaissanceResult = {
  contexts: string[];
  nativeSourcePath: string;
  webViewPath: string;
  screenshotPath: string;
  candidateHosts: string[];
  candidateEndpoints: string[];
  localStorageAccessible: boolean;
  recommendedMethod: 'local' | 'api' | 'webview' | 'native' | 'ocr';
  reason: string;
};

export type SelectorSaveResult = { version: string; selectorCount: number };
export type ExportResponse = { files: string[]; stagingPackage: string | null };

export type StepwiseApi = {
  bootstrap(): Promise<AppSnapshot>;
  createProject(input: CreateProjectInput): Promise<Project>;
  activateProject(projectId: string): Promise<AppSnapshot>;
  runDiagnostics(projectId: string): Promise<DiagnosticResult[]>;
  runReconnaissance(projectId: string): Promise<ReconnaissanceResult>;
  approveMethod(
    projectId: string,
    method: 'local' | 'api' | 'webview' | 'native' | 'ocr',
  ): Promise<Project>;
  saveMockSelectors(projectId: string): Promise<SelectorSaveResult>;
  captureOne(projectId: string): Promise<CaptureResult>;
  decideCapture(
    projectId: string,
    action: 'approve' | 'reject' | 'review',
  ): Promise<CaptureResult>;
  runPilot(projectId: string): Promise<PilotMetrics>;
  overridePilot(projectId: string, reason: string): Promise<PilotMetrics>;
  bulkAction(
    projectId: string,
    action: 'start' | 'pause' | 'resume' | 'stop' | 'retry',
  ): Promise<BulkSnapshot>;
  reviewAction(
    projectId: string,
    questionId: string,
    action: 'approve' | 'reject' | 'retry',
    note: string,
  ): Promise<NormalizedQuestion>;
  exportProject(projectId: string, includeStagingPackage: boolean): Promise<ExportResponse>;
  runtimeAction(
    projectId: string,
    target: RuntimeTarget,
    action: RuntimeAction,
    confirmed?: boolean,
  ): Promise<RuntimeControlResult>;
};

declare global {
  interface Window {
    stepwise?: StepwiseApi;
  }
}
