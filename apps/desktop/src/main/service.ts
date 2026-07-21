import { randomUUID } from 'node:crypto';
import { mkdir } from 'node:fs/promises';
import { join } from 'node:path';
import pino, { type Logger } from 'pino';
import {
  CheckpointStore,
  PartitionOwnership,
  appendJsonlRecord,
  recoverJsonl,
} from '@stepwise/checkpointing';
import { LiveDiagnosticAdapter, MockDiagnosticAdapter } from '@stepwise/diagnostics';
import { recommendExtractionMethod, type MethodAvailability } from '@stepwise/domain';
import {
  assertMappingDefinition,
  approveMappingCandidate,
  probeLocalPackage,
  runLocalExport,
  runLocalOneQuestion,
  runLocalPilot,
  type LocalMappingDefinition,
  type LocalMappingProfile,
  type LocalPilotResult,
  type LocalProbeReport,
  type MappingCandidate,
} from '@stepwise/extraction-local';
import {
  CAPTURE_STAGES,
  MockExtractionEngine,
  OneQuestionCaptureMachine,
  approveMethod,
} from '@stepwise/extraction-core';
import {
  exportProject,
  FixtureStagingAdapter,
  type FailureExportRecord,
} from '@stepwise/import-export';
import { ProcessRunner, SecretRedactor } from '@stepwise/process-runner';
import { ProjectStore } from '@stepwise/project-store';
import {
  appSnapshotSchema,
  bulkSnapshotSchema,
  createProjectInputSchema,
  pilotMetricsSchema,
  projectSchema,
  selectorProfileSchema,
  type AppSnapshot,
  type BulkSnapshot,
  type CreateProjectInput,
  type DiagnosticResult,
  type LogEntry,
  type NormalizedQuestion,
  type PilotMetrics,
  type Project,
  type RuntimeActionInput,
  type RuntimeControlResult,
  type SelectorProfile,
} from '@stepwise/schemas';
import { syntheticNativeHierarchy, syntheticWebViewHtml } from '@stepwise/test-fixtures';
import { validateQuestion } from '@stepwise/validation';
import { SafeStorageSecretStore } from './secret-store';
import type {
  CaptureResult,
  ExportResponse,
  LocalFolderSelection,
  LocalMappingApproval,
  LocalPackageSnapshot,
  ReconnaissanceResult,
  SelectorSaveResult,
} from '../shared/api';

const syntheticPng = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=',
  'base64',
);

type BulkLoop = { stopRequested: boolean; paused: boolean; running: boolean };
type LocalExportControl = { state: 'running' | 'paused' | 'stopped' };
type LocalState = {
  sourceRoot: string | null;
  probe: LocalProbeReport | null;
  mappingCandidates: MappingCandidate[];
  mappingProfile: LocalMappingProfile | null;
  oneQuestion: NormalizedQuestion | null;
  oneQuestionApprovedAt: string | null;
  pilot: LocalPilotResult | null;
  exportResult: Awaited<ReturnType<typeof runLocalExport>> | null;
};

const initialBulk = (): BulkSnapshot => ({
  status: 'locked',
  completed: 0,
  total: 120,
  valid: 0,
  needsReview: 0,
  failed: 0,
  retries: 0,
  activeWorkers: 0,
  estimatedSecondsRemaining: null,
  lastCheckpoint: null,
});

export class StepwiseService {
  readonly #store: ProjectStore;
  readonly #runner: ProcessRunner;
  readonly #secretStore: SafeStorageSecretStore;
  readonly #logger: Logger;
  readonly #mockEngine = new MockExtractionEngine();
  readonly #diagnostics = new Map<string, DiagnosticResult[]>();
  readonly #records = new Map<string, NormalizedQuestion[]>();
  readonly #pilotMetrics = new Map<string, PilotMetrics>();
  readonly #bulkSnapshots = new Map<string, BulkSnapshot>();
  readonly #bulkLoops = new Map<string, BulkLoop>();
  readonly #captures = new Map<
    string,
    { machine: OneQuestionCaptureMachine; record: NormalizedQuestion }
  >();
  readonly #failures = new Map<string, FailureExportRecord[]>();
  readonly #logs: LogEntry[] = [];
  readonly #runtime = new Map<string, RuntimeControlResult>();
  readonly #local = new Map<string, LocalState>();
  readonly #localExportControls = new Map<string, LocalExportControl>();
  readonly #ownership = new PartitionOwnership();
  #activeProjectId: string | null = null;

  static async create(dataRoot: string): Promise<StepwiseService> {
    await mkdir(dataRoot, { recursive: true });
    const workspaceRoot = join(dataRoot, 'project-workspaces');
    await mkdir(workspaceRoot, { recursive: true });
    return new StepwiseService(
      new ProjectStore(join(dataRoot, 'stepwise-projects.sqlite'), workspaceRoot),
      join(dataRoot, 'application.log'),
      new SafeStorageSecretStore(join(dataRoot, 'secrets.enc.json')),
    );
  }

  private constructor(
    store: ProjectStore,
    logPath: string,
    secretStore: SafeStorageSecretStore,
  ) {
    this.#store = store;
    this.#secretStore = secretStore;
    this.#logger = pino(
      {
        level: process.env.STEPWISE_LOG_LEVEL ?? 'info',
        redact: ['password', 'authorization', 'cookie', 'token'],
      },
      pino.destination({ dest: logPath, sync: false, mkdir: true }),
    );
    this.#runner = new ProcessRunner({
      redactor: new SecretRedactor(),
      onLog: (event) =>
        this.#log(event.stream === 'stderr' ? 'warn' : 'info', 'process', event.message),
    });
  }

  #log(
    level: LogEntry['level'],
    source: string,
    message: string,
    projectId: string | null = this.#activeProjectId,
  ): void {
    const entry: LogEntry = {
      id: randomUUID(),
      timestamp: new Date().toISOString(),
      level,
      source,
      message: new SecretRedactor().redact(message).trim(),
      projectId,
    };
    this.#logs.push(entry);
    if (this.#logs.length > 1000) this.#logs.splice(0, this.#logs.length - 1000);
    this.#logger[level]({ source, projectId }, entry.message);
  }

  async bootstrap(): Promise<AppSnapshot> {
    if (!this.#secretStore.isAvailable()) {
      this.#log(
        'warn',
        'security',
        'The operating-system credential store is unavailable; live secret entry remains disabled.',
      );
    }
    const projects = await this.#store.list();
    if (this.#activeProjectId === null && projects[0] !== undefined)
      this.#activeProjectId = projects[0].id;
    if (this.#activeProjectId !== null) await this.#ensureProjectLoaded(this.#activeProjectId);
    return this.snapshot();
  }

  async #ensureProjectLoaded(projectId: string): Promise<void> {
    if (!this.#records.has(projectId)) {
      const acceptedPath = this.#store.projectPath(projectId, 'output', 'accepted.jsonl');
      const recovered = await recoverJsonl(acceptedPath);
      const records = recovered.records.flatMap((value) => {
        const parsed = validateQuestionSafe(value);
        return parsed === null ? [] : [parsed];
      });
      this.#records.set(projectId, records);
      if (recovered.discardedLines > 0) {
        this.#log(
          'warn',
          'checkpoint',
          `Recovered JSONL after discarding ${recovered.discardedLines} incomplete line(s).`,
          projectId,
        );
      }
    }
    if (!this.#bulkSnapshots.has(projectId)) {
      const checkpoint = new CheckpointStore(
        this.#store.projectPath(projectId, 'checkpoints', 'bulk.json'),
      );
      this.#bulkSnapshots.set(projectId, (await checkpoint.load()) ?? initialBulk());
    }
    if (!this.#failures.has(projectId)) this.#failures.set(projectId, []);
    if (!this.#local.has(projectId)) {
      const saved = await this.#store.getWorkflowState<LocalState>(projectId, 'local-package');
      this.#local.set(
        projectId,
        saved === null
          ? {
              sourceRoot: null,
              probe: null,
              mappingCandidates: [],
              mappingProfile: null,
              oneQuestion: null,
              oneQuestionApprovedAt: null,
              pilot: null,
              exportResult: null,
            }
          : { ...saved, oneQuestionApprovedAt: saved.oneQuestionApprovedAt ?? null },
      );
    }
  }

  async #localState(projectId: string): Promise<LocalState> {
    await this.#ensureProjectLoaded(projectId);
    const state = this.#local.get(projectId);
    if (state === undefined) throw new Error('Local package state is unavailable.');
    return state;
  }

  async #saveLocalState(projectId: string, state: LocalState): Promise<void> {
    this.#local.set(projectId, state);
    await this.#store.saveWorkflowState(projectId, 'local-package', state);
  }

  async snapshot(): Promise<AppSnapshot> {
    const projects = await this.#store.list();
    const active = this.#activeProjectId;
    const snapshot: AppSnapshot = {
      projects,
      activeProjectId: active,
      diagnostics: active === null ? [] : (this.#diagnostics.get(active) ?? []),
      pilotMetrics: active === null ? null : (this.#pilotMetrics.get(active) ?? null),
      bulk:
        active === null ? initialBulk() : (this.#bulkSnapshots.get(active) ?? initialBulk()),
      reviewRecords:
        active === null
          ? []
          : (this.#records.get(active) ?? []).filter(
              (record) => record.validation.status !== 'valid',
            ),
      logs: this.#logs.filter(
        (entry) => active === null || entry.projectId === null || entry.projectId === active,
      ),
    };
    return appSnapshotSchema.parse(snapshot);
  }

  async createProject(input: CreateProjectInput): Promise<Project> {
    const project = await this.#store.create(createProjectInputSchema.parse(input));
    this.#activeProjectId = project.id;
    await this.#ensureProjectLoaded(project.id);
    this.#bulkSnapshots.set(project.id, initialBulk());
    this.#log(
      'info',
      'project',
      `Created ${project.mode} project “${project.displayName}”.`,
      project.id,
    );
    return project;
  }

  async activateProject(projectId: string): Promise<AppSnapshot> {
    const project = await this.#requireProject(projectId);
    this.#activeProjectId = project.id;
    await this.#ensureProjectLoaded(project.id);
    this.#log('info', 'project', `Opened project “${project.displayName}”.`, project.id);
    return this.snapshot();
  }

  async runDiagnostics(projectId: string): Promise<DiagnosticResult[]> {
    const project = await this.#requireProject(projectId);
    this.#log(
      'info',
      'diagnostics',
      `Started ${project.mode} environment diagnostics.`,
      projectId,
    );
    const adapter =
      project.mode === 'mock'
        ? new MockDiagnosticAdapter()
        : new LiveDiagnosticAdapter(this.#runner);
    const results = await adapter.run({ outputDirectory: project.outputDirectory });
    this.#diagnostics.set(projectId, results);
    const failed = results.filter((entry) => entry.status === 'failed').length;
    this.#log(
      failed > 0 ? 'warn' : 'info',
      'diagnostics',
      `Diagnostics completed with ${failed} failed check(s).`,
      projectId,
    );
    return results;
  }

  async selectLocalFolder(
    projectId: string,
    sourceRoot: string,
  ): Promise<LocalFolderSelection> {
    await this.#requireProject(projectId);
    const state = await this.#localState(projectId);
    const next: LocalState = {
      ...state,
      sourceRoot,
      probe: null,
      mappingCandidates: [],
      mappingProfile: null,
      oneQuestion: null,
      oneQuestionApprovedAt: null,
      pilot: null,
      exportResult: null,
    };
    await this.#saveLocalState(projectId, next);
    this.#bulkSnapshots.set(projectId, initialBulk());
    await this.#store.update(projectId, (project) => ({
      ...project,
      validationConfiguration: {
        ...project.validationConfiguration,
        localPackageSelected: true,
        androidStagesRequired: false,
      },
    }));
    await this.#store.appendAudit(projectId, 'local-package.selected', {
      sourceRoot,
      sourceReadOnly: true,
      androidStagesRequired: false,
    });
    this.#log(
      'info',
      'local-package',
      'Selected an authorized read-only local package; Android and Appium stages are not required for this route.',
      projectId,
    );
    return { sourceRoot, androidStagesRequired: false };
  }

  async probeLocalPackage(projectId: string): Promise<LocalProbeReport> {
    await this.#requireProject(projectId);
    const state = await this.#localState(projectId);
    if (state.sourceRoot === null) throw new Error('Select a local package folder first.');
    const report = await probeLocalPackage(
      state.sourceRoot,
      this.#store.projectPath(projectId, 'reports', 'local-probe'),
    );
    const next = { ...state, probe: report, mappingCandidates: report.mappingCandidates };
    await this.#saveLocalState(projectId, next);
    await this.#store.appendAudit(projectId, 'local-package.probed', {
      totals: report.totals,
      databasePaths: report.databases.map((database) => database.relativePath),
      mappingCandidateIds: report.mappingCandidates.map((candidate) => candidate.id),
      contentSampled: false,
    });
    this.#log(
      report.mappingCandidates.length > 0 ? 'info' : 'warn',
      'local-package',
      `Local probe found ${report.totals.sqlite} SQLite database(s), ${report.totals.media} media file(s), and ${report.mappingCandidates.length} mapping candidate(s).`,
      projectId,
    );
    return report;
  }

  async approveLocalMapping(
    projectId: string,
    candidateId: string,
    mapping: LocalMappingDefinition,
    decisions: { decision: string; resolvedBy: string }[] = [],
  ): Promise<LocalMappingApproval> {
    const project = await this.#requireProject(projectId);
    const state = await this.#localState(projectId);
    if (state.sourceRoot === null || state.probe === null)
      throw new Error('Probe the selected local package before approving a mapping.');
    const candidate = state.mappingCandidates.find((entry) => entry.id === candidateId);
    if (candidate === undefined) throw new Error('The mapping candidate was not found.');
    const database = state.probe.databases.find(
      (entry) => entry.relativePath === candidate.databasePath,
    );
    if (database === undefined)
      throw new Error('The candidate database report is unavailable.');
    assertMappingDefinition(database, mapping);
    const profile = approveMappingCandidate({
      sourceRoot: state.sourceRoot,
      candidate,
      provider: project.providerName,
      bank: project.bankName,
      approvedBy: 'desktop-operator',
      ambiguityDecisions: decisions,
      mapping,
    });
    const mappingPath = await this.#store.writeEvidence(
      projectId,
      `local/mapping-profile-${profile.version}.json`,
      `${JSON.stringify(profile, null, 2)}\n`,
    );
    await this.#saveLocalState(projectId, {
      ...state,
      mappingProfile: profile,
      oneQuestion: null,
      oneQuestionApprovedAt: null,
      pilot: null,
      exportResult: null,
    });
    this.#bulkSnapshots.set(projectId, initialBulk());
    await this.#store.appendAudit(projectId, 'local-package.mapping-approved', {
      profileId: profile.profileId,
      version: profile.version,
      candidateId,
      mappingPath,
      unresolvedDecisionCount: profile.unresolvedDecisions.length,
    });
    this.#log(
      profile.unresolvedDecisions.length === 0 ? 'info' : 'warn',
      'local-package',
      `Saved mapping profile ${profile.version}; ${profile.unresolvedDecisions.length} decision(s) remain unresolved.`,
      projectId,
    );
    return { profile, unresolvedDecisions: profile.unresolvedDecisions };
  }

  async runLocalOneQuestion(projectId: string): Promise<CaptureResult> {
    const state = await this.#localState(projectId);
    if (state.mappingProfile === null)
      throw new Error('Approve an unambiguous local mapping before the one-question test.');
    await this.#store.update(projectId, (project) => ({
      ...project,
      oneQuestionStatus: 'running',
    }));
    const result = await runLocalOneQuestion(
      state.mappingProfile,
      this.#store.projectPath(projectId, 'local', 'one-question'),
    );
    await this.#saveLocalState(projectId, {
      ...state,
      oneQuestion: result.record,
      oneQuestionApprovedAt: null,
    });
    await this.#store.update(projectId, (project) => ({
      ...project,
      oneQuestionStatus: 'needs-review',
    }));
    await this.#store.appendAudit(projectId, 'local-package.one-question-completed', {
      questionId: result.record.source.questionId,
      validationStatus: result.record.validation.status,
      reviewPath: result.path,
    });
    this.#log(
      'info',
      'local-package',
      'Completed the local one-question test; explicit source comparison approval is required.',
      projectId,
    );
    return {
      record: result.record,
      stage: 'awaiting-operator',
      evidencePaths: result.record.provenance.evidencePaths,
    };
  }

  async approveLocalOneQuestion(projectId: string): Promise<CaptureResult> {
    const state = await this.#localState(projectId);
    if (state.oneQuestion === null)
      throw new Error('Run the local one-question test before approving it.');
    if (state.oneQuestion.validation.status === 'invalid')
      throw new Error(
        'An invalid one-question result cannot be approved. Correct the mapping first.',
      );
    const approvedAt = new Date().toISOString();
    await this.#saveLocalState(projectId, { ...state, oneQuestionApprovedAt: approvedAt });
    await this.#store.update(projectId, (project) => ({
      ...project,
      selectedMethod: 'local',
      selectedMethodApprovedAt: approvedAt,
      selectorProfileVersion: state.mappingProfile?.version ?? null,
      oneQuestionStatus: 'passed',
      pilotStatus: 'ready',
      bulkStatus: 'locked',
    }));
    this.#bulkSnapshots.set(projectId, initialBulk());
    await this.#store.appendAudit(projectId, 'local-package.one-question-approved', {
      questionId: state.oneQuestion.source.questionId,
      mappingProfileId: state.mappingProfile?.profileId ?? null,
    });
    this.#log(
      'info',
      'local-package',
      'The operator approved the local one-question source comparison.',
      projectId,
    );
    return {
      record: state.oneQuestion,
      stage: 'approved',
      evidencePaths: state.oneQuestion.provenance.evidencePaths,
    };
  }

  async runLocalPilot(projectId: string): Promise<LocalPilotResult> {
    const project = await this.#requireProject(projectId);
    const state = await this.#localState(projectId);
    if (project.oneQuestionStatus !== 'passed')
      throw new Error('Approve the local one-question source comparison before the pilot.');
    if (state.mappingProfile === null)
      throw new Error('The approved local mapping is missing.');
    await this.#store.update(projectId, (current) => ({ ...current, pilotStatus: 'running' }));
    const pilot = await runLocalPilot(
      state.mappingProfile,
      this.#store.projectPath(projectId, 'local', 'pilot'),
    );
    await this.#saveLocalState(projectId, { ...state, pilot });
    this.#pilotMetrics.set(projectId, pilot.metrics);
    await this.#store.update(projectId, (current) => ({
      ...current,
      pilotStatus: pilot.metrics.accepted ? 'passed' : 'failed',
      bulkStatus: pilot.metrics.accepted ? 'ready' : 'locked',
    }));
    const database = state.probe?.databases.find(
      (entry) => entry.relativePath === state.mappingProfile?.databasePath,
    );
    const total =
      database?.objects.find((object) => object.name === state.mappingProfile?.question.table)
        ?.rowCount ?? pilot.metrics.attempted;
    this.#bulkSnapshots.set(projectId, {
      ...initialBulk(),
      status: pilot.metrics.accepted ? 'ready' : 'locked',
      total: Math.max(1, total),
    });
    await this.#store.appendAudit(projectId, 'local-package.pilot-completed', pilot.metrics);
    this.#log(
      pilot.metrics.accepted ? 'info' : 'warn',
      'local-package',
      `Local pilot attempted ${pilot.metrics.attempted} records; gate ${pilot.metrics.accepted ? 'passed' : 'failed'}.`,
      projectId,
    );
    return pilot;
  }

  async runLocalExport(
    projectId: string,
    control?: LocalExportControl,
  ): Promise<Awaited<ReturnType<typeof runLocalExport>>> {
    await this.#requireProject(projectId);
    const state = await this.#localState(projectId);
    if (state.pilot?.metrics.accepted !== true)
      throw new Error('Local bulk export remains locked until the pilot gate passes.');
    if (state.mappingProfile === null)
      throw new Error('The approved local mapping is missing.');
    await this.#store.update(projectId, (current) => ({ ...current, bulkStatus: 'running' }));
    const result = await runLocalExport({
      profile: state.mappingProfile,
      outputDirectory: this.#store.projectPath(projectId, 'local', 'export'),
      pilotMetricsPath: state.pilot.metricsPath,
      ...(control === undefined
        ? {}
        : {
            control: {
              requestedState: () => control.state,
              onCheckpoint: (snapshot: BulkSnapshot) => {
                this.#bulkSnapshots.set(projectId, snapshot);
              },
            },
          }),
    });
    await this.#saveLocalState(projectId, { ...state, exportResult: result });
    await this.#store.update(projectId, (current) => ({
      ...current,
      bulkStatus: result.status === 'completed' ? 'completed' : 'paused',
    }));
    const recoveredReview = await recoverJsonl(
      join(result.outputDirectory, 'needs-review.jsonl'),
    );
    const localReviewRecords = recoveredReview.records.flatMap((value) => {
      const parsed = validateQuestionSafe(value);
      return parsed === null ? [] : [parsed];
    });
    const existingRecords = this.#records.get(projectId) ?? [];
    const localIds = new Set(localReviewRecords.map((record) => record.source.questionId));
    this.#records.set(projectId, [
      ...existingRecords.filter((record) => !localIds.has(record.source.questionId)),
      ...localReviewRecords,
    ]);
    await this.#store.appendAudit(projectId, 'local-package.export-completed', {
      files: result.files,
      accepted: result.accepted,
      needsReview: result.needsReview,
      failed: result.failed,
      resumed: result.resumed,
    });
    this.#log(
      result.status === 'completed' ? 'info' : 'warn',
      'local-package',
      `Local export ${result.status} with ${result.accepted} valid, ${result.needsReview} review, and ${result.failed} failed record(s).`,
      projectId,
    );
    return result;
  }

  async localBulkAction(
    projectId: string,
    action: 'start' | 'pause' | 'resume' | 'stop' | 'retry',
  ): Promise<BulkSnapshot> {
    await this.#requireProject(projectId);
    const state = await this.#localState(projectId);
    if (action === 'pause' || action === 'stop') {
      const control = this.#localExportControls.get(projectId);
      if (control !== undefined) control.state = action === 'pause' ? 'paused' : 'stopped';
      const current = this.#bulkSnapshots.get(projectId) ?? initialBulk();
      const paused = { ...current, status: 'paused' as const, activeWorkers: 0 };
      this.#bulkSnapshots.set(projectId, paused);
      await this.#store.update(projectId, (project) => ({ ...project, bulkStatus: 'paused' }));
      return paused;
    }
    if (state.pilot?.metrics.accepted !== true)
      throw new Error('Local bulk export remains locked until the pilot gate passes.');
    const active = this.#localExportControls.get(projectId);
    if (active?.state === 'running') return this.#bulkSnapshots.get(projectId) ?? initialBulk();
    const control: LocalExportControl = { state: 'running' };
    this.#localExportControls.set(projectId, control);
    const current = this.#bulkSnapshots.get(projectId) ?? initialBulk();
    const running = { ...current, status: 'running' as const, activeWorkers: 1 };
    this.#bulkSnapshots.set(projectId, running);
    void this.runLocalExport(projectId, control)
      .catch(async (cause: unknown) => {
        const failed = {
          ...(this.#bulkSnapshots.get(projectId) ?? running),
          status: 'failed' as const,
          activeWorkers: 0,
        };
        this.#bulkSnapshots.set(projectId, failed);
        await this.#store.update(projectId, (project) => ({
          ...project,
          bulkStatus: 'failed',
        }));
        this.#log(
          'error',
          'local-package',
          `Local export failed: ${cause instanceof Error ? cause.message : String(cause)}`,
          projectId,
        );
      })
      .finally(() => {
        this.#localExportControls.delete(projectId);
      });
    return running;
  }

  async localPackageSnapshot(projectId: string): Promise<LocalPackageSnapshot> {
    const state = await this.#localState(projectId);
    return {
      ...structuredClone(state),
      bulk: structuredClone(this.#bulkSnapshots.get(projectId) ?? initialBulk()),
      androidStagesRequired: false,
    };
  }

  async runReconnaissance(projectId: string): Promise<ReconnaissanceResult> {
    const project = await this.#requireProject(projectId);
    if (project.mode !== 'mock')
      throw new Error(
        'Live reconnaissance requires a selected device and authorized application.',
      );
    const base = 'reconnaissance';
    const nativeSourcePath = await this.#store.writeEvidence(
      projectId,
      `${base}/native-hierarchy.xml`,
      syntheticNativeHierarchy,
    );
    const webViewPath = await this.#store.writeEvidence(
      projectId,
      `${base}/webview.html`,
      syntheticWebViewHtml,
    );
    const screenshotPath = await this.#store.writeEvidence(
      projectId,
      `${base}/screen.png`,
      syntheticPng,
    );
    const availability: MethodAvailability[] = [
      {
        method: 'local',
        available: false,
        evidence: '',
        unavailableReason:
          'No accessible local database is present in the synthetic application.',
      },
      {
        method: 'api',
        available: true,
        evidence:
          'Redacted synthetic JSON includes stable IDs, options, answer, explanation, taxonomy, and media.',
        unavailableReason: null,
      },
      {
        method: 'webview',
        available: true,
        evidence: 'WEBVIEW_com.stepwise.synthetic exposes readable HTML.',
        unavailableReason: null,
      },
      {
        method: 'native',
        available: true,
        evidence: 'Stable resource IDs are visible in the native hierarchy.',
        unavailableReason: null,
      },
      {
        method: 'ocr',
        available: false,
        evidence: '',
        unavailableReason: 'OCR is disabled by default.',
      },
    ];
    const recommended = recommendExtractionMethod(availability);
    if (recommended === null) throw new Error('No permitted extraction method is available.');
    const recon: ReconnaissanceResult = {
      contexts: ['NATIVE_APP', 'WEBVIEW_com.stepwise.synthetic'],
      nativeSourcePath,
      webViewPath,
      screenshotPath,
      candidateHosts: ['fixtures.stepwise.invalid'],
      candidateEndpoints: ['/v1/questions/{id}', '/v1/questions/{id}/result'],
      localStorageAccessible: false,
      recommendedMethod: recommended.method,
      reason: recommended.evidence,
    };
    await this.#store.writeEvidence(
      projectId,
      `${base}/summary.json`,
      `${JSON.stringify(recon, null, 2)}\n`,
    );
    await this.#store.saveWorkflowState(projectId, 'reconnaissance', recon);
    await this.#store.appendAudit(projectId, 'reconnaissance.completed', recon);
    this.#log(
      'info',
      'reconnaissance',
      `Recommended ${recommended.method} extraction using the required priority order.`,
      projectId,
    );
    return recon;
  }

  async approveMethod(
    projectId: string,
    method: 'local' | 'api' | 'webview' | 'native' | 'ocr',
  ): Promise<Project> {
    await this.#requireProject(projectId);
    const approval = approveMethod(
      {
        method,
        available: method !== 'local' && method !== 'ocr',
        evidence:
          method === 'api'
            ? 'Synthetic structured response contains the complete question model.'
            : 'Synthetic inspection evidence is available.',
        unavailableReason:
          method === 'local'
            ? 'No accessible local package was detected.'
            : method === 'ocr'
              ? 'OCR is disabled by default.'
              : null,
      },
      true,
    );
    if (!approval.ok) throw new Error(approval.error.message);
    const project = await this.#store.update(projectId, (current) => ({
      ...current,
      selectedMethod: approval.value.method,
      selectedMethodApprovedAt: approval.value.approvedAt,
    }));
    await this.#store.appendAudit(projectId, 'extraction-method.approved', approval.value);
    this.#log(
      'info',
      'method',
      `Operator approved ${method} as the primary extraction method.`,
      projectId,
    );
    return project;
  }

  async saveMockSelectors(projectId: string): Promise<SelectorSaveResult> {
    const project = await this.#requireProject(projectId);
    if (project.packageName === null)
      throw new Error('Package name is required before saving selectors.');
    const timestamp = new Date().toISOString();
    const profile: SelectorProfile = selectorProfileSchema.parse({
      version: '1.0.0',
      applicationPackage: project.packageName,
      applicationVersion: 'synthetic-2026.07',
      createdAt: timestamp,
      lastVerifiedAt: timestamp,
      extractionContext: 'native',
      selectors: [
        {
          role: 'question-stem',
          type: 'resource-id',
          value: 'com.stepwise.synthetic:id/question_stem',
          confidence: 0.99,
          testStatus: 'passed',
        },
        {
          role: 'option-container',
          type: 'resource-id',
          value: 'com.stepwise.synthetic:id/options',
          confidence: 0.98,
          testStatus: 'passed',
        },
        {
          role: 'submit-button',
          type: 'accessibility',
          value: 'Submit answer',
          confidence: 0.97,
          testStatus: 'passed',
        },
        {
          role: 'explanation-container',
          type: 'resource-id',
          value: 'com.stepwise.synthetic:id/explanation',
          confidence: 0.98,
          testStatus: 'passed',
        },
        {
          role: 'next-button',
          type: 'accessibility',
          value: 'Next question',
          confidence: 0.96,
          testStatus: 'passed',
        },
      ],
    });
    await this.#store.saveSelectorProfile(projectId, profile);
    await this.#store.update(projectId, (current) => ({
      ...current,
      selectorProfileVersion: profile.version,
    }));
    await this.#store.appendAudit(projectId, 'selector-profile.saved', {
      version: profile.version,
      selectorCount: profile.selectors.length,
    });
    this.#log(
      'info',
      'selectors',
      `Saved and verified selector profile ${profile.version}.`,
      projectId,
    );
    return { version: profile.version, selectorCount: profile.selectors.length };
  }

  async captureOne(projectId: string): Promise<CaptureResult> {
    const project = await this.#requireProject(projectId);
    if (project.selectedMethod === null)
      throw new Error('Approve a primary extraction method before capture.');
    if (project.selectorProfileVersion === null)
      throw new Error('Save a verified selector profile before capture.');
    await this.#store.update(projectId, (current) => ({
      ...current,
      oneQuestionStatus: 'running',
    }));
    const machine = new OneQuestionCaptureMachine();
    machine.start();
    const questionId = 'SYN-00001';
    const captureDirectory = `captures/${questionId}`;
    const evidence: Record<string, string | Uint8Array> = {
      [`${captureDirectory}/before.png`]: syntheticPng,
      [`${captureDirectory}/before.xml`]: syntheticNativeHierarchy,
      [`${captureDirectory}/selected.png`]: syntheticPng,
      [`${captureDirectory}/result.png`]: syntheticPng,
      [`${captureDirectory}/explanation.png`]: syntheticPng,
      [`${captureDirectory}/explanation.xml`]:
        '<hierarchy><node resource-id="explanation" text="Complete synthetic explanation" scrollable="false"/></hierarchy>',
      [`${captureDirectory}/webview.html`]: syntheticWebViewHtml,
      [`${captureDirectory}/metadata.json`]: `${JSON.stringify({ questionId, mode: 'mock', scrollable: false, explanationComplete: true, capturedAt: new Date().toISOString() }, null, 2)}\n`,
    };
    const writtenPaths: string[] = [];
    for (const [path, data] of Object.entries(evidence))
      writtenPaths.push(await this.#store.writeEvidence(projectId, path, data));
    for (const stage of CAPTURE_STAGES.slice(1)) {
      machine.advance(stage, stage.startsWith('capture-') ? writtenPaths.slice(0, 1) : []);
    }
    const record = this.#mockEngine.captureOne();
    record.provenance.evidencePaths = writtenPaths;
    record.provenance.selectorProfileVersion = project.selectorProfileVersion;
    machine.attachRecord(record);
    this.#captures.set(projectId, { machine, record });
    await this.#store.update(projectId, (current) => ({
      ...current,
      oneQuestionStatus: 'needs-review',
    }));
    await this.#store.appendAudit(projectId, 'capture.one.completed', {
      questionId,
      validationStatus: record.validation.status,
      evidencePaths: writtenPaths,
    });
    this.#log(
      'info',
      'capture',
      `Captured and validated ${questionId}; awaiting operator comparison.`,
      projectId,
    );
    return { record, stage: 'awaiting-operator', evidencePaths: writtenPaths };
  }

  async decideCapture(
    projectId: string,
    action: 'approve' | 'reject' | 'review',
  ): Promise<CaptureResult> {
    const capture = this.#captures.get(projectId);
    if (capture === undefined)
      throw new Error('No one-question capture is awaiting a decision.');
    capture.machine.decide(action);
    if (action === 'approve') {
      const records = this.#records.get(projectId) ?? [];
      if (
        !records.some((record) => record.source.questionId === capture.record.source.questionId)
      ) {
        records.push(capture.record);
        this.#records.set(projectId, records);
        await appendJsonlRecord(
          this.#store.projectPath(projectId, 'output', 'accepted.jsonl'),
          capture.record,
        );
      }
      await this.#store.update(projectId, (project) => ({
        ...project,
        oneQuestionStatus: 'passed',
        pilotStatus: 'ready',
      }));
    } else if (action === 'reject') {
      await this.#store.update(projectId, (project) => ({
        ...project,
        oneQuestionStatus: 'failed',
        pilotStatus: 'locked',
      }));
    }
    await this.#store.appendAudit(projectId, `capture.one.${action}`, {
      questionId: capture.record.source.questionId,
    });
    this.#log(
      action === 'approve' ? 'info' : 'warn',
      'capture',
      `One-question record was marked ${action}.`,
      projectId,
    );
    return {
      record: capture.record,
      stage:
        action === 'approve'
          ? 'approved'
          : action === 'reject'
            ? 'rejected'
            : 'awaiting-operator',
      evidencePaths: capture.record.provenance.evidencePaths,
    };
  }

  async runPilot(projectId: string): Promise<PilotMetrics> {
    const project = await this.#requireProject(projectId);
    if (project.oneQuestionStatus !== 'passed')
      throw new Error('The one-question gate must pass before the pilot.');
    await this.#store.update(projectId, (current) => ({ ...current, pilotStatus: 'running' }));
    const pilot = this.#mockEngine.runPilot();
    const records = this.#records.get(projectId) ?? [];
    for (const record of pilot.records) {
      if (!records.some((existing) => existing.source.questionId === record.source.questionId))
        records.push(record);
    }
    this.#records.set(projectId, records);
    await this.#store.writeEvidence(
      projectId,
      'output/pilot.jsonl',
      `${pilot.records.map((record) => JSON.stringify(record)).join('\n')}\n`,
    );
    await this.#store.saveWorkflowState(projectId, 'pilot-metrics', pilot.metrics);
    this.#pilotMetrics.set(projectId, pilot.metrics);
    const updatedBulk = {
      ...initialBulk(),
      status: pilot.metrics.accepted ? 'ready' : 'locked',
    } as BulkSnapshot;
    this.#bulkSnapshots.set(projectId, updatedBulk);
    await this.#store.update(projectId, (current) => ({
      ...current,
      pilotStatus: pilot.metrics.accepted ? 'passed' : 'failed',
      bulkStatus: pilot.metrics.accepted ? 'ready' : 'locked',
    }));
    await this.#store.appendAudit(projectId, 'pilot.completed', pilot.metrics);
    this.#log(
      pilot.metrics.accepted ? 'info' : 'warn',
      'pilot',
      `Pilot completed: ${pilot.metrics.valid} valid, ${pilot.metrics.needsReview} review, ${pilot.metrics.invalid} invalid.`,
      projectId,
    );
    return pilotMetricsSchema.parse(pilot.metrics);
  }

  async overridePilot(projectId: string, reason: string): Promise<PilotMetrics> {
    if (reason.trim().length < 20)
      throw new Error(
        'A pilot override requires a specific documented reason of at least 20 characters.',
      );
    const current = this.#pilotMetrics.get(projectId);
    if (current === undefined)
      throw new Error('Run the 50-question pilot before recording an override.');
    const overridden = {
      ...current,
      accepted: true,
      reasons: [...current.reasons, `Operator override: ${reason.trim()}`],
    };
    this.#pilotMetrics.set(projectId, overridden);
    this.#bulkSnapshots.set(projectId, {
      ...(this.#bulkSnapshots.get(projectId) ?? initialBulk()),
      status: 'ready',
    });
    await this.#store.update(projectId, (project) => ({
      ...project,
      pilotStatus: 'overridden',
      bulkStatus: 'ready',
    }));
    await this.#store.appendAudit(projectId, 'pilot.overridden', {
      reason: reason.trim(),
      timestamp: new Date().toISOString(),
    });
    this.#log(
      'warn',
      'pilot',
      'An authorized operator recorded an explicit pilot override.',
      projectId,
    );
    return pilotMetricsSchema.parse(overridden);
  }

  async bulkAction(
    projectId: string,
    action: 'start' | 'pause' | 'resume' | 'stop' | 'retry',
  ): Promise<BulkSnapshot> {
    const project = await this.#requireProject(projectId);
    await this.#ensureProjectLoaded(projectId);
    const snapshot = this.#bulkSnapshots.get(projectId) ?? initialBulk();
    const loop = this.#bulkLoops.get(projectId) ?? {
      stopRequested: false,
      paused: false,
      running: false,
    };
    this.#bulkLoops.set(projectId, loop);
    if (action === 'start') {
      if (!['ready', 'paused'].includes(project.bulkStatus) && snapshot.status !== 'ready')
        throw new Error('Bulk extraction remains locked until the pilot passes.');
      loop.stopRequested = false;
      loop.paused = false;
      snapshot.status = 'running';
      snapshot.activeWorkers = 1;
      this.#bulkSnapshots.set(projectId, snapshot);
      await this.#store.update(projectId, (current) => ({ ...current, bulkStatus: 'running' }));
      if (!loop.running) void this.#runBulkLoop(projectId, loop);
    } else if (action === 'pause') {
      loop.paused = true;
      snapshot.status = 'paused';
      snapshot.activeWorkers = 0;
      await this.#store.update(projectId, (current) => ({ ...current, bulkStatus: 'paused' }));
    } else if (action === 'resume') {
      if (snapshot.status !== 'paused') throw new Error('Only a paused bulk run can resume.');
      loop.paused = false;
      loop.stopRequested = false;
      snapshot.status = 'running';
      snapshot.activeWorkers = 1;
      await this.#store.update(projectId, (current) => ({ ...current, bulkStatus: 'running' }));
      if (!loop.running) void this.#runBulkLoop(projectId, loop);
    } else if (action === 'stop') {
      loop.stopRequested = true;
      loop.paused = false;
      snapshot.status = 'ready';
      snapshot.activeWorkers = 0;
      await this.#store.update(projectId, (current) => ({ ...current, bulkStatus: 'ready' }));
    } else if (action === 'retry') {
      if (!['failed'].includes(snapshot.status))
        throw new Error('Retry is available only after a failed bulk run.');
      loop.stopRequested = false;
      loop.paused = false;
      snapshot.status = 'running';
      snapshot.activeWorkers = 1;
      if (!loop.running) void this.#runBulkLoop(projectId, loop);
    }
    await new CheckpointStore(
      this.#store.projectPath(projectId, 'checkpoints', 'bulk.json'),
    ).save(snapshot);
    this.#log('info', 'bulk', `Bulk action: ${action}.`, projectId);
    return bulkSnapshotSchema.parse(snapshot);
  }

  async #runBulkLoop(projectId: string, loop: BulkLoop): Promise<void> {
    if (!this.#ownership.claim('mock-imported-queue', 'worker-01')) {
      this.#log(
        'error',
        'bulk',
        'Partition ownership conflict prevented worker start.',
        projectId,
      );
      return;
    }
    loop.running = true;
    try {
      while (!loop.stopRequested) {
        const snapshot = this.#bulkSnapshots.get(projectId) ?? initialBulk();
        if (loop.paused || snapshot.status === 'paused') break;
        if (snapshot.completed >= snapshot.total) {
          snapshot.status = 'completed';
          snapshot.activeWorkers = 0;
          snapshot.estimatedSecondsRemaining = 0;
          this.#bulkSnapshots.set(projectId, snapshot);
          await this.#store.update(projectId, (project) => ({
            ...project,
            bulkStatus: 'completed',
          }));
          await new CheckpointStore(
            this.#store.projectPath(projectId, 'checkpoints', 'bulk.json'),
          ).save(snapshot);
          this.#log(
            'info',
            'bulk',
            `Bulk extraction completed ${snapshot.completed} records.`,
            projectId,
          );
          break;
        }
        await new Promise((resolve) => setTimeout(resolve, 35));
        const nextIndex = snapshot.completed + 1;
        if (nextIndex === 37 && snapshot.retries === 0) {
          snapshot.retries += 1;
          await this.#saveFailureBundle(
            projectId,
            `navigation-${nextIndex}`,
            'UNEXPECTED_SCREEN_RETRY',
            'Synthetic unexpected screen was captured and recovered.',
            1,
            snapshot.lastCheckpoint,
          );
        }
        const record = this.#mockEngine.bulkQuestion(nextIndex);
        const records = this.#records.get(projectId) ?? [];
        if (
          !records.some((existing) => existing.source.questionId === record.source.questionId)
        ) {
          records.push(record);
          this.#records.set(projectId, records);
          await appendJsonlRecord(
            this.#store.projectPath(projectId, 'output', 'accepted.jsonl'),
            record,
          );
        }
        snapshot.completed += 1;
        snapshot.valid += 1;
        snapshot.lastCheckpoint = record.source.questionId;
        snapshot.estimatedSecondsRemaining = Math.ceil(
          (snapshot.total - snapshot.completed) * 0.035,
        );
        this.#bulkSnapshots.set(projectId, snapshot);
        await new CheckpointStore(
          this.#store.projectPath(projectId, 'checkpoints', 'bulk.json'),
        ).save(snapshot);
      }
    } catch (cause) {
      const snapshot = this.#bulkSnapshots.get(projectId) ?? initialBulk();
      snapshot.status = 'failed';
      snapshot.activeWorkers = 0;
      snapshot.failed += 1;
      this.#bulkSnapshots.set(projectId, snapshot);
      await this.#store.update(projectId, (project) => ({ ...project, bulkStatus: 'failed' }));
      await this.#saveFailureBundle(
        projectId,
        `worker-${Date.now()}`,
        'BULK_WORKER_FAILED',
        cause instanceof Error ? cause.message : String(cause),
        1,
        snapshot.lastCheckpoint,
      );
      this.#log(
        'error',
        'bulk',
        `Bulk worker failed: ${cause instanceof Error ? cause.message : String(cause)}`,
        projectId,
      );
    } finally {
      loop.running = false;
      this.#ownership.release('mock-imported-queue', 'worker-01');
    }
  }

  async #saveFailureBundle(
    projectId: string,
    key: string,
    code: string,
    message: string,
    attempt: number,
    lastCheckpoint: string | null,
  ): Promise<void> {
    const base = `failures/${key}`;
    const errorRecord = {
      code,
      message,
      stack: new Error(message).stack,
      screenClassification: 'unexpected',
      extractionMethod: 'api',
      attempt,
      recoverability: 'retriable',
      timestamp: new Date().toISOString(),
      lastSuccessfulCheckpoint: lastCheckpoint,
      redactedContext: { mode: 'mock', authorization: '[REDACTED]' },
      evidencePaths: [
        `${base}/screen.png`,
        `${base}/page-source.xml`,
        `${base}/recent-log.txt`,
        `${base}/worker-state.json`,
      ],
    };
    await Promise.all([
      this.#store.writeEvidence(projectId, `${base}/screen.png`, syntheticPng),
      this.#store.writeEvidence(
        projectId,
        `${base}/page-source.xml`,
        '<hierarchy><node text="Unexpected synthetic screen"/></hierarchy>',
      ),
      this.#store.writeEvidence(
        projectId,
        `${base}/webview.html`,
        '<html><body>Unexpected synthetic screen</body></html>',
      ),
      this.#store.writeEvidence(
        projectId,
        `${base}/error.json`,
        `${JSON.stringify(errorRecord, null, 2)}\n`,
      ),
      this.#store.writeEvidence(
        projectId,
        `${base}/recent-log.txt`,
        'Synthetic worker captured an unexpected screen and retried.\n',
      ),
      this.#store.writeEvidence(
        projectId,
        `${base}/worker-state.json`,
        `${JSON.stringify({ attempt, lastCheckpoint }, null, 2)}\n`,
      ),
    ]);
    const failure: FailureExportRecord = {
      questionId: null,
      code,
      message,
      evidencePaths: errorRecord.evidencePaths,
      timestamp: errorRecord.timestamp,
    };
    const failures = this.#failures.get(projectId) ?? [];
    failures.push(failure);
    this.#failures.set(projectId, failures);
  }

  async reviewAction(
    projectId: string,
    questionId: string,
    action: 'approve' | 'reject' | 'retry',
    note: string,
  ): Promise<NormalizedQuestion> {
    const records = this.#records.get(projectId) ?? [];
    const index = records.findIndex((record) => record.source.questionId === questionId);
    const original = records[index];
    if (original === undefined) throw new Error(`Review record ${questionId} was not found.`);
    let updated = structuredClone(original);
    if (action === 'approve') {
      updated.validation.status = 'valid';
      await this.#store.appendAudit(projectId, 'review.approved', {
        questionId,
        note,
        preservedWarnings: original.validation.warnings,
      });
    } else if (action === 'reject') {
      updated.validation.status = 'invalid';
      updated.validation.errors.push({
        code: 'OPERATOR_REJECTED',
        severity: 'error',
        fieldPath: 'validation.status',
        message: note.trim() || 'The operator rejected this record during source comparison.',
        suggestedResolution:
          'Correct the selector mapping or retry extraction with preserved evidence.',
        evidenceReference: updated.provenance.evidencePaths[0] ?? null,
      });
      await this.#store.appendAudit(projectId, 'review.rejected', { questionId, note });
    } else {
      updated = validateQuestion(updated).question;
      await this.#store.appendAudit(projectId, 'review.retried', {
        questionId,
        note,
        result: updated.validation.status,
      });
    }
    records[index] = updated;
    this.#records.set(projectId, records);
    this.#log(
      action === 'reject' ? 'warn' : 'info',
      'review',
      `${questionId} review action: ${action}.`,
      projectId,
    );
    return updated;
  }

  async exportProject(
    projectId: string,
    includeStagingPackage: boolean,
  ): Promise<ExportResponse> {
    const project = await this.#requireProject(projectId);
    const records = this.#records.get(projectId) ?? [];
    const audit = await this.#store.listAudit(projectId);
    const exported = await exportProject(
      {
        projectId,
        projectName: project.displayName,
        destination: this.#store.projectPath(projectId, 'export'),
        records,
        failures: this.#failures.get(projectId) ?? [],
        auditEvents: audit,
        includeStagingPackage,
      },
      new FixtureStagingAdapter(),
    );
    const historyEntry = {
      id: randomUUID(),
      createdAt: new Date().toISOString(),
      destination: this.#store.projectPath(projectId, 'export'),
      fileCount: exported.files.length,
    };
    await this.#store.update(projectId, (current) => ({
      ...current,
      exportHistory: [...current.exportHistory, historyEntry],
    }));
    await this.#store.appendAudit(projectId, 'export.completed', {
      ...historyEntry,
      stagingPackage: exported.stagingPackage,
    });
    this.#log(
      'info',
      'export',
      `Exported ${exported.files.length} validated artifacts.`,
      projectId,
    );
    return exported;
  }

  async runtimeAction(input: RuntimeActionInput): Promise<RuntimeControlResult> {
    const project = await this.#requireProject(input.projectId);
    if (input.action === 'install' && !input.confirmed) {
      throw new Error('APK installation requires an explicit operator confirmation.');
    }
    const unavailable = project.mode === 'live';
    const status: RuntimeControlResult['status'] = unavailable
      ? 'unavailable'
      : ['stop', 'close-session'].includes(input.action)
        ? 'stopped'
        : 'ready';
    const message = unavailable
      ? `Live ${input.target} control is unavailable until the selected authorized adapter is configured.`
      : `Mock ${input.target} ${input.action} completed with no external side effects.`;
    const result: RuntimeControlResult = {
      target: input.target,
      action: input.action,
      status,
      message,
      timestamp: new Date().toISOString(),
    };
    this.#runtime.set(`${input.projectId}:${input.target}`, result);
    this.#log(unavailable ? 'warn' : 'info', 'runtime', message, input.projectId);
    return result;
  }

  async #requireProject(projectId: string): Promise<Project> {
    const project = await this.#store.get(projectId);
    if (project === null) throw new Error(`Project ${projectId} was not found.`);
    return projectSchema.parse(project);
  }

  async close(): Promise<void> {
    for (const loop of this.#bulkLoops.values()) loop.stopRequested = true;
    await this.#runner.cleanup();
    this.#store.close();
    await new Promise<void>((resolve) => this.#logger.flush(() => resolve()));
  }
}

function validateQuestionSafe(value: unknown): NormalizedQuestion | null {
  try {
    if (value === null || typeof value !== 'object') return null;
    return validateQuestion(value as NormalizedQuestion).question;
  } catch {
    return null;
  }
}
