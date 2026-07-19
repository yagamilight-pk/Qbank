import { z } from 'zod';

export const isoTimestampSchema = z.iso.datetime({ offset: true });
export const sha256Schema = z
  .string()
  .regex(/^sha256:[a-f0-9]{64}$/u, 'Expected a SHA-256 hash');

export const extractionMethodSchema = z.enum([
  'local',
  'api',
  'webview',
  'native',
  'ocr',
  'hybrid',
]);

export const validationIssueSchema = z.object({
  code: z.string().min(1),
  severity: z.enum(['warning', 'error']),
  fieldPath: z.string().min(1),
  message: z.string().min(1),
  suggestedResolution: z.string().min(1),
  evidenceReference: z.string().nullable(),
});

export const mediaSchema = z.object({
  id: z.string().min(1),
  type: z.enum(['image', 'video', 'audio', 'other']),
  sourceUrl: z.string().url().nullable(),
  localPath: z.string().nullable(),
  mimeType: z.string().nullable(),
  sha256: sha256Schema.nullable(),
  status: z.enum(['available', 'missing', 'failed', 'pending']),
});

export const optionSchema = z.object({
  label: z.string().min(1),
  textHtml: z.string().nullable(),
  textPlain: z.string(),
  isCorrect: z.boolean(),
  explanationHtml: z.string().nullable(),
  explanationText: z.string().nullable(),
});

export const normalizedQuestionSchema = z.object({
  schemaVersion: z.literal('1.0.0'),
  source: z.object({
    provider: z.string().min(1),
    bank: z.string().min(1),
    questionId: z.string().min(1),
    sourceUrl: z.string().url().nullable(),
    extractedAt: isoTimestampSchema,
    contentHash: sha256Schema,
    extractionMethod: extractionMethodSchema,
  }),
  classification: z.object({
    subject: z.string().nullable(),
    system: z.string().nullable(),
    topic: z.string().nullable(),
    tags: z.array(z.string()),
  }),
  content: z.object({
    stemHtml: z.string().nullable(),
    stemText: z.string(),
    explanationHtml: z.string().nullable(),
    explanationText: z.string().nullable(),
    explanationStatus: z.enum(['present', 'missing', 'incomplete']),
    educationalObjectiveHtml: z.string().nullable(),
    educationalObjectiveText: z.string().nullable(),
    references: z.array(
      z.object({
        label: z.string(),
        url: z.string().url().nullable(),
      }),
    ),
  }),
  options: z.array(optionSchema),
  media: z.array(mediaSchema),
  provenance: z.object({
    fieldMethods: z.record(z.string(), extractionMethodSchema),
    evidencePaths: z.array(z.string()),
    selectorProfileVersion: z.string().nullable(),
    fallbackReason: z.string().nullable().default(null),
    fallbackFields: z.array(z.string()).default([]),
    requiresHumanReview: z.boolean().default(false),
  }),
  validation: z.object({
    status: z.enum(['valid', 'needs-review', 'invalid']),
    errors: z.array(validationIssueSchema),
    warnings: z.array(validationIssueSchema),
  }),
  questionType: z
    .enum(['single-best-answer', 'multiple-response'])
    .default('single-best-answer'),
});

export type NormalizedQuestion = z.infer<typeof normalizedQuestionSchema>;
export type ValidationIssue = z.infer<typeof validationIssueSchema>;
export type ExtractionMethod = z.infer<typeof extractionMethodSchema>;

export const projectModeSchema = z.enum(['mock', 'live']);
export const projectSchema = z.object({
  id: z.uuid(),
  displayName: z.string().trim().min(2).max(100),
  providerName: z.string().trim().min(1).max(100),
  bankName: z.string().trim().min(1).max(100),
  createdAt: isoTimestampSchema,
  updatedAt: isoTimestampSchema,
  mode: projectModeSchema,
  apkPath: z.string().nullable(),
  installedPackage: z.string().nullable(),
  packageName: z.string().nullable(),
  launchActivity: z.string().nullable(),
  deviceId: z.string().nullable(),
  outputDirectory: z.string().min(1),
  selectedMethod: extractionMethodSchema.nullable(),
  selectedMethodApprovedAt: isoTimestampSchema.nullable(),
  selectorProfileVersion: z.string().nullable(),
  oneQuestionStatus: z.enum(['not-started', 'running', 'passed', 'failed', 'needs-review']),
  pilotStatus: z.enum(['locked', 'ready', 'running', 'passed', 'failed', 'overridden']),
  bulkStatus: z.enum(['locked', 'ready', 'running', 'paused', 'completed', 'failed']),
  workerConcurrency: z.number().int().min(1).max(8),
  validationConfiguration: z.record(z.string(), z.unknown()),
  exportHistory: z.array(
    z.object({
      id: z.uuid(),
      createdAt: isoTimestampSchema,
      destination: z.string(),
      fileCount: z.number().int().nonnegative(),
    }),
  ),
});

export type Project = z.infer<typeof projectSchema>;
export type ProjectMode = z.infer<typeof projectModeSchema>;

export const createProjectInputSchema = z.object({
  displayName: z.string().trim().min(2).max(100),
  providerName: z.string().trim().min(1).max(100),
  bankName: z.string().trim().min(1).max(100),
  mode: projectModeSchema,
});
export type CreateProjectInput = z.infer<typeof createProjectInputSchema>;

export const diagnosticStatusSchema = z.enum([
  'ready',
  'warning',
  'failed',
  'unavailable',
  'running',
]);

export const diagnosticResultSchema = z.object({
  id: z.string().min(1),
  label: z.string().min(1),
  status: diagnosticStatusSchema,
  summary: z.string().min(1),
  technicalDetails: z.string(),
  detectedVersion: z.string().nullable(),
  remediation: z.string().nullable(),
  repairCommand: z.string().nullable(),
  timestamp: isoTimestampSchema,
});
export type DiagnosticResult = z.infer<typeof diagnosticResultSchema>;

export const selectorRoleSchema = z.enum([
  'question-stem',
  'question-id',
  'option-container',
  'option-label',
  'option-text',
  'submit-button',
  'correct-answer-marker',
  'incorrect-answer-marker',
  'explanation-container',
  'educational-objective',
  'reference-section',
  'media',
  'next-button',
  'loading-state',
  'login-state',
  'error-state',
  'subscription-state',
  'unexpected-screen-state',
]);

export const selectorSchema = z.object({
  role: selectorRoleSchema,
  type: z.enum(['resource-id', 'accessibility', 'semantic', 'text', 'xpath', 'coordinates']),
  value: z.string().min(1),
  confidence: z.number().min(0).max(1),
  testStatus: z.enum(['untested', 'passed', 'failed']),
});

export const selectorProfileSchema = z.object({
  version: z.string().min(1),
  applicationPackage: z.string().min(1),
  applicationVersion: z.string().nullable(),
  createdAt: isoTimestampSchema,
  lastVerifiedAt: isoTimestampSchema.nullable(),
  extractionContext: z.enum(['native', 'webview']),
  selectors: z.array(selectorSchema),
});
export type SelectorProfile = z.infer<typeof selectorProfileSchema>;

export const pilotMetricsSchema = z.object({
  attempted: z.number().int().nonnegative(),
  complete: z.number().int().nonnegative(),
  valid: z.number().int().nonnegative(),
  needsReview: z.number().int().nonnegative(),
  invalid: z.number().int().nonnegative(),
  missingExplanations: z.number().int().nonnegative(),
  missingMedia: z.number().int().nonnegative(),
  duplicateSourceIds: z.number().int().nonnegative(),
  duplicateHashes: z.number().int().nonnegative(),
  averageSeconds: z.number().nonnegative(),
  medianSeconds: z.number().nonnegative(),
  p95Seconds: z.number().nonnegative(),
  retries: z.number().int().nonnegative(),
  appCrashes: z.number().int().nonnegative(),
  emulatorCrashes: z.number().int().nonnegative(),
  sessionExpiryEvents: z.number().int().nonnegative(),
  unexpectedScreens: z.number().int().nonnegative(),
  truncationWarnings: z.number().int().nonnegative(),
  workerRestarts: z.number().int().nonnegative(),
  accepted: z.boolean(),
  reasons: z.array(z.string()),
});
export type PilotMetrics = z.infer<typeof pilotMetricsSchema>;

export const bulkSnapshotSchema = z.object({
  status: z.enum(['locked', 'ready', 'running', 'paused', 'completed', 'failed']),
  completed: z.number().int().nonnegative(),
  total: z.number().int().positive(),
  valid: z.number().int().nonnegative(),
  needsReview: z.number().int().nonnegative(),
  failed: z.number().int().nonnegative(),
  retries: z.number().int().nonnegative(),
  activeWorkers: z.number().int().nonnegative(),
  estimatedSecondsRemaining: z.number().int().nonnegative().nullable(),
  lastCheckpoint: z.string().nullable(),
});
export type BulkSnapshot = z.infer<typeof bulkSnapshotSchema>;

export const logEntrySchema = z.object({
  id: z.uuid(),
  timestamp: isoTimestampSchema,
  level: z.enum(['debug', 'info', 'warn', 'error']),
  source: z.string(),
  message: z.string(),
  projectId: z.uuid().nullable(),
});
export type LogEntry = z.infer<typeof logEntrySchema>;

export const appSnapshotSchema = z.object({
  projects: z.array(projectSchema),
  activeProjectId: z.uuid().nullable(),
  diagnostics: z.array(diagnosticResultSchema),
  pilotMetrics: pilotMetricsSchema.nullable(),
  bulk: bulkSnapshotSchema,
  reviewRecords: z.array(normalizedQuestionSchema),
  logs: z.array(logEntrySchema),
});
export type AppSnapshot = z.infer<typeof appSnapshotSchema>;

export const projectIdInputSchema = z.object({ projectId: z.uuid() });
export const bulkActionInputSchema = z.object({
  projectId: z.uuid(),
  action: z.enum(['start', 'pause', 'resume', 'stop', 'retry']),
});
export const reviewActionInputSchema = z.object({
  projectId: z.uuid(),
  questionId: z.string().min(1),
  action: z.enum(['approve', 'reject', 'retry']),
  note: z.string().max(2000).default(''),
});

export const runtimeTargetSchema = z.enum(['emulator', 'adb', 'app', 'appium']);
export const runtimeActionSchema = z.enum([
  'refresh',
  'start',
  'stop',
  'restart',
  'discover',
  'install',
  'launch',
  'create-session',
  'close-session',
]);
export const runtimeActionInputSchema = z.object({
  projectId: z.uuid(),
  target: runtimeTargetSchema,
  action: runtimeActionSchema,
  confirmed: z.boolean().default(false),
});
export const runtimeControlResultSchema = z.object({
  target: runtimeTargetSchema,
  action: runtimeActionSchema,
  status: z.enum(['ready', 'stopped', 'unavailable']),
  message: z.string().min(1),
  timestamp: isoTimestampSchema,
});
export type RuntimeTarget = z.infer<typeof runtimeTargetSchema>;
export type RuntimeAction = z.infer<typeof runtimeActionSchema>;
export type RuntimeActionInput = z.infer<typeof runtimeActionInputSchema>;
export type RuntimeControlResult = z.infer<typeof runtimeControlResultSchema>;

export const schemaMigrations = [
  {
    from: '0.0.0',
    to: '1.0.0',
    migrate(value: unknown): unknown {
      return value;
    },
  },
] as const;
