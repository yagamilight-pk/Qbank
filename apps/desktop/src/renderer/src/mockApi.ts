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
import type { LocalMappingDefinition } from '@stepwise/extraction-local';
import type {
  CaptureResult,
  ExportResponse,
  LocalFolderSelection,
  LocalMappingApproval,
  LocalPackageSnapshot,
  ReconnaissanceResult,
  SelectorSaveResult,
  StepwiseApi,
} from '../../shared/api';

const stableHash = `sha256:${'a'.repeat(64)}`;

function now(): string {
  return new Date().toISOString();
}

function question(index = 1, review = false): NormalizedQuestion {
  const id = `SYN-${String(index).padStart(5, '0')}`;
  return {
    schemaVersion: '1.0.0',
    source: {
      provider: 'Stepwise Synthetic Provider',
      bank: 'Synthetic Validation Bank',
      questionId: id,
      sourceUrl: null,
      extractedAt: now(),
      contentHash: stableHash,
      extractionMethod: review && index % 2 === 0 ? 'ocr' : 'api',
    },
    classification: {
      subject: index % 2 === 0 ? 'Cardiology' : 'Pathology',
      system: 'Cardiovascular',
      topic: 'Ischemic injury',
      tags: index % 3 === 0 ? ['diagram'] : [],
    },
    content: {
      stemHtml:
        '<p>A patient presents with a synthetic pattern. Which mechanism best explains the findings?</p>',
      stemText:
        'A patient presents with a synthetic pattern. Which mechanism best explains the findings?',
      explanationHtml: review
        ? '<p>Short explanation.</p>'
        : '<p>Choice B is correct because the timing and physiology match the stated synthetic pattern. The other choices conflict with the supplied findings.</p>',
      explanationText: review
        ? 'Short explanation.'
        : 'Choice B is correct because the timing and physiology match the stated synthetic pattern. The other choices conflict with the supplied findings.',
      explanationStatus: review ? 'incomplete' : 'present',
      educationalObjectiveHtml:
        '<p>Connect the observed pattern to the underlying mechanism.</p>',
      educationalObjectiveText: 'Connect the observed pattern to the underlying mechanism.',
      references: [{ label: 'Synthetic reference, chapter 4', url: null }],
    },
    options: ['A', 'B', 'C', 'D'].map((label, optionIndex) => ({
      label,
      textHtml: `<p>Synthetic option ${label}</p>`,
      textPlain: `Synthetic option ${label}`,
      isCorrect: optionIndex === 1,
      explanationHtml: null,
      explanationText: null,
    })),
    media:
      index % 3 === 0
        ? [
            {
              id: `media-${index}`,
              type: 'image',
              sourceUrl: null,
              localPath: review ? null : `media/media-${index}.png`,
              mimeType: 'image/png',
              sha256: review ? null : stableHash,
              status: review ? 'missing' : 'available',
            },
          ]
        : [],
    provenance: {
      fieldMethods: {
        'content.stemText': review && index % 2 === 0 ? 'ocr' : 'api',
        options: 'api',
      },
      evidencePaths: [
        `captures/${id}/before.png`,
        `captures/${id}/result.png`,
        `captures/${id}/explanation.xml`,
      ],
      selectorProfileVersion: '1.0.0',
      fallbackReason: review
        ? 'Structured explanation was incomplete; screenshot evidence retained.'
        : null,
      fallbackFields: review ? ['content.explanationText'] : [],
      requiresHumanReview: review,
    },
    validation: review
      ? {
          status: 'needs-review',
          errors: [],
          warnings: [
            {
              code: index % 2 === 0 ? 'OCR_REVIEW_REQUIRED' : 'EXPLANATION_SUSPICIOUSLY_SHORT',
              severity: 'warning',
              fieldPath: 'content.explanationText',
              message:
                index % 2 === 0
                  ? 'OCR-derived medical text requires human review.'
                  : 'The explanation may be incomplete.',
              suggestedResolution: 'Compare the extracted field with preserved evidence.',
              evidenceReference: `captures/${id}/explanation.xml`,
            },
          ],
        }
      : { status: 'valid', errors: [], warnings: [] },
    questionType: 'single-best-answer',
  };
}

function bulkInitial(status: BulkSnapshot['status'] = 'locked'): BulkSnapshot {
  return {
    status,
    completed: 0,
    total: 120,
    valid: 0,
    needsReview: 0,
    failed: 0,
    retries: 0,
    activeWorkers: 0,
    estimatedSecondsRemaining: null,
    lastCheckpoint: null,
  };
}

class BrowserMockApi implements StepwiseApi {
  #projects: Project[] = [];
  #activeProjectId: string | null = null;
  #diagnostics: DiagnosticResult[] = [];
  #pilot: PilotMetrics | null = null;
  #bulk = bulkInitial();
  #reviewRecords: NormalizedQuestion[] = [];
  #logs: AppSnapshot['logs'] = [];
  #capture: NormalizedQuestion | null = null;
  #local: LocalPackageSnapshot | null = null;

  #log(message: string, level: 'info' | 'warn' | 'error' = 'info', source = 'mock'): void {
    this.#logs.push({
      id: crypto.randomUUID(),
      timestamp: now(),
      level,
      source,
      message,
      projectId: this.#activeProjectId,
    });
  }

  async bootstrap(): Promise<AppSnapshot> {
    if (this.#bulk.status === 'running') {
      const increment = Math.min(12, this.#bulk.total - this.#bulk.completed);
      this.#bulk.completed += increment;
      this.#bulk.valid += increment;
      this.#bulk.lastCheckpoint = `SYN-${String(1000 + this.#bulk.completed).padStart(5, '0')}`;
      this.#bulk.estimatedSecondsRemaining = Math.ceil(
        (this.#bulk.total - this.#bulk.completed) * 0.08,
      );
      if (this.#bulk.completed >= this.#bulk.total) {
        this.#bulk.status = 'completed';
        this.#bulk.activeWorkers = 0;
        this.#bulk.estimatedSecondsRemaining = 0;
        const project = this.#projects.find((item) => item.id === this.#activeProjectId);
        if (project) project.bulkStatus = 'completed';
        this.#log(
          'Bulk extraction completed and the final checkpoint was committed.',
          'info',
          'bulk',
        );
      }
    }
    return structuredClone({
      projects: this.#projects,
      activeProjectId: this.#activeProjectId,
      diagnostics: this.#diagnostics,
      pilotMetrics: this.#pilot,
      bulk: this.#bulk,
      reviewRecords: this.#reviewRecords,
      logs: this.#logs,
    });
  }

  async createProject(input: CreateProjectInput): Promise<Project> {
    const timestamp = now();
    const project: Project = {
      id: crypto.randomUUID(),
      displayName: input.displayName,
      providerName: input.providerName,
      bankName: input.bankName,
      createdAt: timestamp,
      updatedAt: timestamp,
      mode: input.mode,
      apkPath: null,
      installedPackage: null,
      packageName: input.mode === 'mock' ? 'com.stepwise.synthetic' : null,
      launchActivity: input.mode === 'mock' ? '.MainActivity' : null,
      deviceId: input.mode === 'mock' ? 'mock-emulator-5554' : null,
      outputDirectory: `C:\\StepwiseProjects\\${input.displayName.replace(/\W+/gu, '-')}`,
      selectedMethod: null,
      selectedMethodApprovedAt: null,
      selectorProfileVersion: null,
      oneQuestionStatus: 'not-started',
      pilotStatus: 'locked',
      bulkStatus: 'locked',
      workerConcurrency: 1,
      validationConfiguration: {},
      exportHistory: [],
    };
    this.#projects.unshift(project);
    this.#activeProjectId = project.id;
    this.#bulk = bulkInitial();
    this.#log(`Created ${input.mode} project “${input.displayName}”.`, 'info', 'project');
    return structuredClone(project);
  }

  async activateProject(projectId: string): Promise<AppSnapshot> {
    if (!this.#projects.some((project) => project.id === projectId))
      throw new Error('Project not found.');
    this.#activeProjectId = projectId;
    this.#log('Project opened.', 'info', 'project');
    return this.bootstrap();
  }

  async runDiagnostics(_projectId: string): Promise<DiagnosticResult[]> {
    const entries: [string, string, string][] = [
      [
        'os.compatibility',
        'Windows compatibility',
        'Mock Windows 11 environment is compatible.',
      ],
      ['system.memory', 'Available memory', '16 GB synthetic memory is available.'],
      ['system.disk', 'Output disk space', '120 GB synthetic disk space is available.'],
      ['node.version', 'Node.js', 'Node.js 22 LTS target is available.'],
      ['pnpm.version', 'pnpm', 'pnpm workspace tooling is available.'],
      ['java.version', 'Java', 'Java 17 is available.'],
      ['android.sdk', 'Android SDK', 'Synthetic Android SDK path is configured.'],
      ['adb.version', 'ADB', 'ADB is available.'],
      ['emulator.version', 'Android emulator', 'Emulator command is available.'],
      ['emulator.avds', 'Available AVDs', 'Stepwise_Pixel_8 is available.'],
      ['adb.devices', 'Connected devices', 'mock-emulator-5554 is connected.'],
      ['appium.version', 'Appium', 'Appium 2 is available.'],
      ['appium.drivers', 'Appium drivers', 'UiAutomator2 is installed.'],
      ['appium.doctor', 'UiAutomator2 doctor', 'All required checks pass.'],
      ['jadx.version', 'JADX', 'JADX is available for reconnaissance.'],
      ['output.permissions', 'Output permissions', 'Project output is writable.'],
      ['ports.required', 'Required TCP ports', 'Managed ports are available.'],
      ['sqlite.write', 'SQLite write access', 'Project database is writable.'],
    ];
    this.#diagnostics = entries.map(([id, label, summary]) => ({
      id,
      label,
      status: 'ready',
      summary,
      technicalDetails: 'Synthetic diagnostic. No system command was executed.',
      detectedVersion: 'synthetic-1.0',
      remediation: null,
      repairCommand: null,
      timestamp: now(),
    }));
    this.#diagnostics.push({
      id: 'mitmproxy.version',
      label: 'mitmproxy (optional)',
      status: 'warning',
      summary: 'Optional network observation is not enabled.',
      technicalDetails: 'The operator-controlled proxy remains stopped.',
      detectedVersion: null,
      remediation: 'Enable only for authorized in-scope traffic.',
      repairCommand: null,
      timestamp: now(),
    });
    this.#log(
      'Environment diagnostics completed with no required failures.',
      'info',
      'diagnostics',
    );
    return structuredClone(this.#diagnostics);
  }

  async runReconnaissance(_projectId: string): Promise<ReconnaissanceResult> {
    this.#log(
      'Reconnaissance captured contexts, source, screenshot, and redacted candidates.',
      'info',
      'reconnaissance',
    );
    return {
      contexts: ['NATIVE_APP', 'WEBVIEW_com.stepwise.synthetic'],
      nativeSourcePath: 'reconnaissance/native-hierarchy.xml',
      webViewPath: 'reconnaissance/webview.html',
      screenshotPath: 'reconnaissance/screen.png',
      candidateHosts: ['fixtures.stepwise.invalid'],
      candidateEndpoints: ['/v1/questions/{id}', '/v1/questions/{id}/result'],
      localStorageAccessible: false,
      recommendedMethod: 'api',
      reason:
        'Structured response contains stable IDs, options, answer, explanation, taxonomy, and media.',
    };
  }

  async approveMethod(
    _projectId: string,
    method: 'local' | 'api' | 'webview' | 'native' | 'ocr',
  ): Promise<Project> {
    if (method === 'local' || method === 'ocr')
      throw new Error('That method is unavailable in the synthetic project.');
    const project = this.#projects.find((item) => item.id === this.#activeProjectId);
    if (!project) throw new Error('Project not found.');
    project.selectedMethod = method;
    project.selectedMethodApprovedAt = now();
    this.#log(`Operator approved ${method} as the primary method.`, 'info', 'method');
    return structuredClone(project);
  }

  async saveMockSelectors(_projectId: string): Promise<SelectorSaveResult> {
    const project = this.#projects.find((item) => item.id === this.#activeProjectId);
    if (!project) throw new Error('Project not found.');
    project.selectorProfileVersion = '1.0.0';
    this.#log('Selector profile 1.0.0 saved with five passing mappings.', 'info', 'selectors');
    return { version: '1.0.0', selectorCount: 5 };
  }

  async captureOne(_projectId: string): Promise<CaptureResult> {
    const project = this.#projects.find((item) => item.id === this.#activeProjectId);
    if (!project?.selectedMethod) throw new Error('Approve the extraction method first.');
    if (!project.selectorProfileVersion) throw new Error('Save the selector profile first.');
    this.#capture = question(1);
    project.oneQuestionStatus = 'needs-review';
    this.#log(
      'One synthetic question captured and validated; source comparison is ready.',
      'info',
      'capture',
    );
    return {
      record: structuredClone(this.#capture),
      stage: 'awaiting-operator',
      evidencePaths: this.#capture.provenance.evidencePaths,
    };
  }

  async decideCapture(
    _projectId: string,
    action: 'approve' | 'reject' | 'review',
  ): Promise<CaptureResult> {
    if (!this.#capture) throw new Error('No capture is awaiting a decision.');
    const project = this.#projects.find((item) => item.id === this.#activeProjectId);
    if (!project) throw new Error('Project not found.');
    if (action === 'approve') {
      project.oneQuestionStatus = 'passed';
      project.pilotStatus = 'ready';
    } else if (action === 'reject') {
      project.oneQuestionStatus = 'failed';
    }
    this.#log(
      `One-question capture marked ${action}.`,
      action === 'reject' ? 'warn' : 'info',
      'capture',
    );
    return {
      record: structuredClone(this.#capture),
      stage:
        action === 'approve'
          ? 'approved'
          : action === 'reject'
            ? 'rejected'
            : 'awaiting-operator',
      evidencePaths: this.#capture.provenance.evidencePaths,
    };
  }

  async runPilot(_projectId: string): Promise<PilotMetrics> {
    const project = this.#projects.find((item) => item.id === this.#activeProjectId);
    if (project?.oneQuestionStatus !== 'passed')
      throw new Error('Approve the one-question capture first.');
    this.#pilot = {
      attempted: 50,
      complete: 50,
      valid: 48,
      needsReview: 2,
      invalid: 0,
      missingExplanations: 1,
      missingMedia: 0,
      duplicateSourceIds: 0,
      duplicateHashes: 0,
      averageSeconds: 1.72,
      medianSeconds: 1.68,
      p95Seconds: 2.23,
      retries: 2,
      appCrashes: 0,
      emulatorCrashes: 0,
      sessionExpiryEvents: 1,
      unexpectedScreens: 1,
      truncationWarnings: 0,
      workerRestarts: 0,
      accepted: true,
      reasons: [],
    };
    project.pilotStatus = 'passed';
    project.bulkStatus = 'ready';
    this.#bulk = bulkInitial('ready');
    this.#reviewRecords = [question(49, true), question(50, true)];
    this.#log('50-question pilot passed the default acceptance gate.', 'info', 'pilot');
    return structuredClone(this.#pilot);
  }

  async overridePilot(_projectId: string, reason: string): Promise<PilotMetrics> {
    if (!this.#pilot) throw new Error('Run the pilot first.');
    if (reason.trim().length < 20) throw new Error('Document a specific override reason.');
    this.#pilot.accepted = true;
    this.#pilot.reasons.push(`Operator override: ${reason.trim()}`);
    const project = this.#projects.find((item) => item.id === this.#activeProjectId);
    if (project) {
      project.pilotStatus = 'overridden';
      project.bulkStatus = 'ready';
    }
    this.#bulk.status = 'ready';
    this.#log('Pilot override was recorded in the audit log.', 'warn', 'pilot');
    return structuredClone(this.#pilot);
  }

  async bulkAction(
    _projectId: string,
    action: 'start' | 'pause' | 'resume' | 'stop' | 'retry',
  ): Promise<BulkSnapshot> {
    const project = this.#projects.find((item) => item.id === this.#activeProjectId);
    if (!project) throw new Error('Project not found.');
    if (action === 'start' || action === 'resume' || action === 'retry') {
      if (!['ready', 'paused', 'failed'].includes(this.#bulk.status))
        throw new Error('Bulk extraction is not ready to start.');
      this.#bulk.status = 'running';
      this.#bulk.activeWorkers = 1;
      project.bulkStatus = 'running';
    } else if (action === 'pause') {
      this.#bulk.status = 'paused';
      this.#bulk.activeWorkers = 0;
      project.bulkStatus = 'paused';
    } else {
      this.#bulk.status = 'ready';
      this.#bulk.activeWorkers = 0;
      project.bulkStatus = 'ready';
    }
    this.#log(`Bulk action: ${action}.`, 'info', 'bulk');
    return structuredClone(this.#bulk);
  }

  async reviewAction(
    _projectId: string,
    questionId: string,
    action: 'approve' | 'reject' | 'retry',
    note: string,
  ): Promise<NormalizedQuestion> {
    const index = this.#reviewRecords.findIndex(
      (record) => record.source.questionId === questionId,
    );
    const record = this.#reviewRecords[index];
    if (!record) throw new Error('Review record not found.');
    if (action === 'approve') {
      record.validation.status = 'valid';
      this.#reviewRecords.splice(index, 1);
    } else if (action === 'reject') {
      record.validation.status = 'invalid';
    }
    this.#log(
      `${questionId} review action: ${action}${note ? ` — ${note}` : ''}.`,
      action === 'reject' ? 'warn' : 'info',
      'review',
    );
    return structuredClone(record);
  }

  async exportProject(
    _projectId: string,
    includeStagingPackage: boolean,
  ): Promise<ExportResponse> {
    const project = this.#projects.find((item) => item.id === this.#activeProjectId);
    if (!project) throw new Error('Project not found.');
    const base = `${project.outputDirectory}\\export`;
    const files = [
      `${base}\\output\\questions.jsonl`,
      `${base}\\output\\needs-review.jsonl`,
      `${base}\\output\\failures.jsonl`,
      `${base}\\reports\\validation-report.json`,
      `${base}\\reports\\validation-report.html`,
      `${base}\\reports\\extraction-summary.json`,
      `${base}\\reports\\audit-log.jsonl`,
    ];
    project.exportHistory.push({
      id: crypto.randomUUID(),
      createdAt: now(),
      destination: base,
      fileCount: files.length,
    });
    this.#log(
      `Exported ${files.length} artifacts${includeStagingPackage ? ' with a staging-only package' : ''}.`,
      'info',
      'export',
    );
    return {
      files,
      stagingPackage: includeStagingPackage ? `${base}\\staging-import-package` : null,
    };
  }

  async selectLocalFolder(_projectId: string): Promise<LocalFolderSelection> {
    this.#local = {
      sourceRoot: 'C:\\authorized\\offline-package',
      probe: null,
      mappingCandidates: [],
      mappingProfile: null,
      oneQuestion: null,
      oneQuestionApprovedAt: null,
      pilot: null,
      exportResult: null,
      bulk: bulkInitial(),
      androidStagesRequired: false,
    };
    const project = this.#projects.find((item) => item.id === this.#activeProjectId);
    if (project)
      project.validationConfiguration = {
        ...project.validationConfiguration,
        localPackageSelected: true,
        androidStagesRequired: false,
      };
    this.#log(
      'Authorized local package selected; Android stages are not required.',
      'info',
      'local-package',
    );
    return { sourceRoot: this.#local.sourceRoot!, androidStagesRequired: false };
  }

  async probeLocalPackage(_projectId: string) {
    const candidate = {
      id: 'mapping-synthetic-001',
      databasePath: 'questions.sqlite',
      questionTable: 'questions',
      questionIdColumn: 'question_id',
      stemColumn: 'stem_html',
      stemFormat: 'html' as const,
      explanationColumn: 'explanation_html',
      explanationFormat: 'html' as const,
      mediaReferenceColumn: 'image_path',
      optionsColumn: null,
      correctAnswerColumn: null,
      taxonomyColumns: ['subject', 'topic'],
      bankIdColumn: 'bank_id',
      proposedMapping: {
        question: {
          table: 'questions',
          idColumn: 'question_id',
          stemHtmlColumn: 'stem_html',
          stemTextColumn: null,
          explanationHtmlColumn: 'explanation_html',
          explanationTextColumn: null,
          mediaReferenceColumns: ['image_path'],
          inlineOptionsColumn: null,
          inlineCorrectAnswerColumn: null,
          subjectColumn: 'subject',
          systemColumn: null,
          topicColumn: 'topic',
          bankIdColumn: 'bank_id',
        },
        explanations: [],
        media: [],
        options: null,
      },
      confidence: 0.98,
      ambiguityReasons: [],
      approvalRequired: true as const,
    };
    const report = {
      schemaVersion: '1.0.0' as const,
      generatedAt: now(),
      sourceRoot: this.#local?.sourceRoot ?? 'C:\\authorized\\offline-package',
      sourceReadOnly: true as const,
      totals: {
        files: 3,
        sqlite: 1,
        archives: 0,
        json: 0,
        media: 2,
        checksums: 0,
        unsupportedStores: 0,
      },
      files: [],
      databases: [],
      mappingCandidates: [candidate],
      unresolvedDecisions: [
        'Select and explicitly approve one mapping candidate before the one-question test.',
      ],
      contentSampled: false as const,
    };
    this.#local = {
      sourceRoot: report.sourceRoot,
      probe: report,
      mappingCandidates: [candidate],
      mappingProfile: null,
      oneQuestion: null,
      oneQuestionApprovedAt: null,
      pilot: null,
      exportResult: null,
      bulk: bulkInitial(),
      androidStagesRequired: false,
    };
    this.#log(
      'Local probe completed without sampling question content.',
      'info',
      'local-package',
    );
    return report;
  }

  async approveLocalMapping(
    _projectId: string,
    candidateId: string,
    mapping: LocalMappingDefinition,
  ): Promise<LocalMappingApproval> {
    if (!this.#local?.probe) throw new Error('Probe the local package first.');
    const profile = {
      schemaVersion: '1.0.0' as const,
      profileId: 'profile-synthetic-001',
      version: '1.0.0',
      sourceRoot: this.#local.sourceRoot ?? 'C:\\authorized\\offline-package',
      databasePath: 'questions.sqlite',
      provider: 'Synthetic provider',
      bank: 'Synthetic bank',
      question: mapping.question,
      explanations: mapping.explanations,
      media: mapping.media,
      options: mapping.options,
      approvedCandidateId: candidateId,
      approvedBy: 'mock-operator',
      approvedAt: now(),
      ambiguityDecisions: [],
      unresolvedDecisions: [],
    };
    this.#local.mappingProfile = profile;
    this.#log('Mapping profile 1.0.0 approved explicitly.', 'info', 'local-package');
    return { profile, unresolvedDecisions: [] };
  }

  async runLocalOneQuestion(_projectId: string): Promise<CaptureResult> {
    if (!this.#local?.mappingProfile) throw new Error('Approve the local mapping first.');
    const record = question(1);
    this.#local.oneQuestion = record;
    this.#local.oneQuestionApprovedAt = null;
    this.#log(
      'Local one-question test is ready for source comparison.',
      'info',
      'local-package',
    );
    return {
      record: structuredClone(record),
      stage: 'awaiting-operator',
      evidencePaths: record.provenance.evidencePaths,
    };
  }

  async approveLocalOneQuestion(_projectId: string): Promise<CaptureResult> {
    if (!this.#local?.oneQuestion) throw new Error('Run the local one-question test first.');
    const record = this.#local.oneQuestion;
    this.#local.oneQuestionApprovedAt = now();
    const project = this.#projects.find((item) => item.id === this.#activeProjectId);
    if (project) {
      project.selectedMethod = 'local';
      project.oneQuestionStatus = 'passed';
      project.pilotStatus = 'ready';
    }
    return {
      record: structuredClone(record),
      stage: 'approved',
      evidencePaths: record.provenance.evidencePaths,
    };
  }

  async runLocalPilot(_projectId: string) {
    if (!this.#local?.oneQuestion)
      throw new Error('Approve the local one-question test first.');
    const metrics: PilotMetrics = {
      attempted: 50,
      complete: 50,
      valid: 50,
      needsReview: 0,
      invalid: 0,
      missingExplanations: 0,
      missingMedia: 0,
      duplicateSourceIds: 0,
      duplicateHashes: 0,
      averageSeconds: 0.12,
      medianSeconds: 0.1,
      p95Seconds: 0.2,
      retries: 0,
      appCrashes: 0,
      emulatorCrashes: 0,
      sessionExpiryEvents: 0,
      unexpectedScreens: 0,
      truncationWarnings: 0,
      workerRestarts: 0,
      accepted: true,
      reasons: [],
    };
    const result = {
      firstRecordPath: 'local/one-question/one-question.jsonl',
      pilotRecordsPath: 'local/pilot/pilot-50.jsonl',
      reviewPackagePath: 'local/pilot/source-versus-record-review.jsonl',
      metricsPath: 'local/pilot/pilot-metrics.json',
      metrics,
    };
    this.#local.pilot = result;
    this.#local.bulk = { ...bulkInitial('ready'), total: 60 };
    const project = this.#projects.find((item) => item.id === this.#activeProjectId);
    if (project) {
      project.pilotStatus = 'passed';
      project.bulkStatus = 'ready';
    }
    this.#log('Local 50-question pilot passed its acceptance gate.', 'info', 'local-package');
    return structuredClone(result);
  }

  async runLocalExport(_projectId: string) {
    if (!this.#local?.pilot?.metrics.accepted)
      throw new Error('Run and pass the local pilot first.');
    const result = {
      outputDirectory: 'local/export',
      files: [
        'local/export/questions.jsonl',
        'local/export/needs-review.jsonl',
        'local/export/failures.jsonl',
        'local/export/validation-report.json',
        'local/export/validation-report.html',
        'local/export/provenance.json',
        'local/export/extraction-summary.json',
        'local/export/checkpoints/local-export.json',
      ],
      accepted: 50,
      needsReview: 0,
      failed: 0,
      resumed: false,
      status: 'completed' as const,
    };
    this.#local.exportResult = result;
    this.#local.bulk = {
      ...bulkInitial('completed'),
      total: 50,
      completed: 50,
      valid: 50,
    };
    this.#log(
      'Local export completed; no production import is available.',
      'info',
      'local-package',
    );
    return structuredClone(result);
  }

  async localPackageSnapshot(_projectId: string): Promise<LocalPackageSnapshot> {
    return structuredClone(
      this.#local ?? {
        sourceRoot: null,
        probe: null,
        mappingCandidates: [],
        mappingProfile: null,
        oneQuestion: null,
        oneQuestionApprovedAt: null,
        pilot: null,
        exportResult: null,
        bulk: bulkInitial(),
        androidStagesRequired: false,
      },
    );
  }

  async localBulkAction(
    _projectId: string,
    action: 'start' | 'pause' | 'resume' | 'stop' | 'retry',
  ): Promise<BulkSnapshot> {
    if (!this.#local?.pilot?.metrics.accepted)
      throw new Error('Run and pass the local pilot first.');
    if (action === 'pause' || action === 'stop') {
      this.#local.bulk = { ...this.#local.bulk, status: 'paused', activeWorkers: 0 };
      return structuredClone(this.#local.bulk);
    }
    this.#local.bulk = { ...this.#local.bulk, status: 'running', activeWorkers: 1 };
    const running = structuredClone(this.#local.bulk);
    setTimeout(() => {
      if (!this.#local || this.#local.bulk.status !== 'running') return;
      void this.runLocalExport(_projectId);
    }, 500);
    this.#log(`Local bulk ${action} requested.`, 'info', 'local-package');
    return running;
  }

  async runtimeAction(
    _projectId: string,
    target: RuntimeTarget,
    action: RuntimeAction,
    confirmed = false,
  ): Promise<RuntimeControlResult> {
    if (action === 'install' && !confirmed)
      throw new Error('APK installation requires confirmation.');
    const result: RuntimeControlResult = {
      target,
      action,
      status: ['stop', 'close-session'].includes(action) ? 'stopped' : 'ready',
      message: `Mock ${target} ${action} completed with no external side effects.`,
      timestamp: now(),
    };
    this.#log(result.message, 'info', 'runtime');
    return result;
  }
}

let mockApi: StepwiseApi | null = null;

export function getBrowserMockApi(): StepwiseApi {
  mockApi ??= new BrowserMockApi();
  return mockApi;
}
