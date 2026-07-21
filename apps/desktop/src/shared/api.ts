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
import type {
  LocalExportResult,
  LocalMappingDefinition,
  LocalMappingProfile,
  LocalPilotResult,
  LocalProbeReport,
  MappingCandidate,
} from '@stepwise/extraction-local';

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
export type LocalFolderSelection = {
  sourceRoot: string;
  androidStagesRequired: false;
};
export type LocalMappingApproval = {
  profile: LocalMappingProfile;
  unresolvedDecisions: string[];
};
export type LocalPackageSnapshot = {
  sourceRoot: string | null;
  probe: LocalProbeReport | null;
  mappingCandidates: MappingCandidate[];
  mappingProfile: LocalMappingProfile | null;
  oneQuestion: NormalizedQuestion | null;
  oneQuestionApprovedAt: string | null;
  pilot: LocalPilotResult | null;
  exportResult: LocalExportResult | null;
  bulk: BulkSnapshot;
  androidStagesRequired: false;
};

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
  selectLocalFolder(projectId: string): Promise<LocalFolderSelection>;
  probeLocalPackage(projectId: string): Promise<LocalProbeReport>;
  approveLocalMapping(
    projectId: string,
    candidateId: string,
    mapping: LocalMappingDefinition,
    decisions?: { decision: string; resolvedBy: string }[],
  ): Promise<LocalMappingApproval>;
  runLocalOneQuestion(projectId: string): Promise<CaptureResult>;
  approveLocalOneQuestion(projectId: string): Promise<CaptureResult>;
  runLocalPilot(projectId: string): Promise<LocalPilotResult>;
  runLocalExport(projectId: string): Promise<LocalExportResult>;
  localBulkAction(
    projectId: string,
    action: 'start' | 'pause' | 'resume' | 'stop' | 'retry',
  ): Promise<BulkSnapshot>;
  localPackageSnapshot(projectId: string): Promise<LocalPackageSnapshot>;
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
