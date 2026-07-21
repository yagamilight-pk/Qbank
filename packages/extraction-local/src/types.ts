import { z } from 'zod';

export const detectedFileKindSchema = z.enum([
  'sqlite',
  'zip',
  'archive',
  'json',
  'jpeg',
  'png',
  'gif',
  'webp',
  'bmp',
  'md5',
  'unsupported-store',
  'other',
]);
export type DetectedFileKind = z.infer<typeof detectedFileKindSchema>;

export const scannedFileSchema = z.object({
  relativePath: z.string().min(1),
  absolutePath: z.string().min(1),
  size: z.number().int().nonnegative(),
  kind: detectedFileKindSchema,
  mimeType: z.string().nullable(),
  extensionless: z.boolean(),
});
export type ScannedFile = z.infer<typeof scannedFileSchema>;

export const sqliteColumnSchema = z.object({
  name: z.string(),
  declaredType: z.string(),
  nullable: z.boolean(),
  defaultValuePresent: z.boolean(),
  primaryKeyPosition: z.number().int().nonnegative(),
});
export type SqliteColumn = z.infer<typeof sqliteColumnSchema>;

export const sqliteForeignKeySchema = z.object({
  id: z.number().int(),
  sequence: z.number().int(),
  targetTable: z.string(),
  fromColumn: z.string(),
  toColumn: z.string().nullable(),
  onUpdate: z.string(),
  onDelete: z.string(),
});
export type SqliteForeignKey = z.infer<typeof sqliteForeignKeySchema>;

export const sqliteIndexSchema = z.object({
  name: z.string(),
  unique: z.boolean(),
  origin: z.string(),
  partial: z.boolean(),
  columns: z.array(z.string()),
});
export type SqliteIndex = z.infer<typeof sqliteIndexSchema>;

export const candidateFieldRoleSchema = z.enum([
  'question-id',
  'stem',
  'explanation',
  'media-reference',
  'options',
  'correct-answer',
  'taxonomy',
  'bank-id',
]);
export type CandidateFieldRole = z.infer<typeof candidateFieldRoleSchema>;

export const candidateFieldSchema = z.object({
  role: candidateFieldRoleSchema,
  table: z.string(),
  column: z.string(),
  confidence: z.number().min(0).max(1),
  reason: z.string(),
});
export type CandidateField = z.infer<typeof candidateFieldSchema>;

export const sqliteObjectSchema = z.object({
  name: z.string(),
  type: z.enum(['table', 'view']),
  rowCount: z.number().int().nonnegative().nullable(),
  columns: z.array(sqliteColumnSchema),
  foreignKeys: z.array(sqliteForeignKeySchema),
  indexes: z.array(sqliteIndexSchema),
  candidateRoles: z.array(candidateFieldRoleSchema),
});
export type SqliteObject = z.infer<typeof sqliteObjectSchema>;

export const sqliteDatabaseReportSchema = z.object({
  relativePath: z.string(),
  absolutePath: z.string(),
  quickCheck: z.enum(['ok', 'failed', 'unavailable']),
  quickCheckDetails: z.array(z.string()),
  objects: z.array(sqliteObjectSchema),
  candidateFields: z.array(candidateFieldSchema),
  candidateQuestionTables: z.array(z.string()),
  candidateContentTables: z.array(z.string()),
  candidateMediaTables: z.array(z.string()),
  unavailableReason: z.string().nullable(),
});
export type SqliteDatabaseReport = z.infer<typeof sqliteDatabaseReportSchema>;

export const relatedTextMappingSchema = z.object({
  table: z.string().min(1),
  questionIdColumn: z.string().min(1),
  htmlColumn: z.string().nullable().default(null),
  textColumn: z.string().nullable().default(null),
  orderColumn: z.string().nullable().default(null),
});

export const relatedMediaMappingSchema = z.object({
  table: z.string().min(1),
  questionIdColumn: z.string().min(1),
  referenceColumn: z.string().min(1),
  mediaIdColumn: z.string().nullable().default(null),
  orderColumn: z.string().nullable().default(null),
});

export const relatedOptionMappingSchema = z.object({
  table: z.string().min(1),
  questionIdColumn: z.string().min(1),
  labelColumn: z.string().nullable().default(null),
  htmlColumn: z.string().nullable().default(null),
  textColumn: z.string().nullable().default(null),
  correctColumn: z.string().nullable().default(null),
  explanationHtmlColumn: z.string().nullable().default(null),
  explanationTextColumn: z.string().nullable().default(null),
  orderColumn: z.string().nullable().default(null),
});

export const localMappingDefinitionSchema = z.object({
  question: z.object({
    table: z.string().min(1),
    idColumn: z.string().min(1),
    stemHtmlColumn: z.string().nullable().default(null),
    stemTextColumn: z.string().nullable().default(null),
    explanationHtmlColumn: z.string().nullable().default(null),
    explanationTextColumn: z.string().nullable().default(null),
    mediaReferenceColumns: z.array(z.string()).default([]),
    inlineOptionsColumn: z.string().nullable().default(null),
    inlineCorrectAnswerColumn: z.string().nullable().default(null),
    subjectColumn: z.string().nullable().default(null),
    systemColumn: z.string().nullable().default(null),
    topicColumn: z.string().nullable().default(null),
    bankIdColumn: z.string().nullable().default(null),
  }),
  explanations: z.array(relatedTextMappingSchema).default([]),
  media: z.array(relatedMediaMappingSchema).default([]),
  options: relatedOptionMappingSchema.nullable().default(null),
});
export type LocalMappingDefinition = z.infer<typeof localMappingDefinitionSchema>;

export const mappingCandidateSchema = z.object({
  id: z.string().min(1),
  databasePath: z.string().min(1),
  questionTable: z.string().min(1),
  questionIdColumn: z.string().min(1),
  stemColumn: z.string().min(1),
  stemFormat: z.enum(['html', 'plain', 'auto']),
  explanationColumn: z.string().nullable(),
  explanationFormat: z.enum(['html', 'plain', 'auto']).nullable(),
  mediaReferenceColumn: z.string().nullable(),
  optionsColumn: z.string().nullable(),
  correctAnswerColumn: z.string().nullable(),
  taxonomyColumns: z.array(z.string()),
  bankIdColumn: z.string().nullable(),
  proposedMapping: localMappingDefinitionSchema,
  confidence: z.number().min(0).max(1),
  ambiguityReasons: z.array(z.string()),
  approvalRequired: z.literal(true),
});
export type MappingCandidate = z.infer<typeof mappingCandidateSchema>;

export const localMappingProfileSchema = z.object({
  schemaVersion: z.literal('1.0.0'),
  profileId: z.string().min(1),
  version: z.string().min(1),
  sourceRoot: z.string().min(1),
  databasePath: z.string().min(1),
  provider: z.string().min(1),
  bank: z.string().min(1),
  ...localMappingDefinitionSchema.shape,
  approvedCandidateId: z.string().min(1),
  approvedBy: z.string().min(1),
  approvedAt: z.iso.datetime({ offset: true }),
  ambiguityDecisions: z.array(
    z.object({ decision: z.string().min(1), resolvedBy: z.string().min(1) }),
  ),
  unresolvedDecisions: z.array(z.string()),
});
export type LocalMappingProfile = z.infer<typeof localMappingProfileSchema>;

export const localProbeReportSchema = z.object({
  schemaVersion: z.literal('1.0.0'),
  generatedAt: z.iso.datetime({ offset: true }),
  sourceRoot: z.string(),
  sourceReadOnly: z.literal(true),
  totals: z.object({
    files: z.number().int().nonnegative(),
    sqlite: z.number().int().nonnegative(),
    archives: z.number().int().nonnegative(),
    json: z.number().int().nonnegative(),
    media: z.number().int().nonnegative(),
    checksums: z.number().int().nonnegative(),
    unsupportedStores: z.number().int().nonnegative(),
  }),
  files: z.array(scannedFileSchema),
  databases: z.array(sqliteDatabaseReportSchema),
  mappingCandidates: z.array(mappingCandidateSchema),
  unresolvedDecisions: z.array(z.string()),
  contentSampled: z.literal(false),
});
export type LocalProbeReport = z.infer<typeof localProbeReportSchema>;

export type MediaResolution = {
  reference: string;
  status: 'resolved' | 'unresolved' | 'ambiguous';
  strategy: string | null;
  file: ScannedFile | null;
  candidates: string[];
};

export type LocalPilotResult = {
  firstRecordPath: string;
  pilotRecordsPath: string;
  reviewPackagePath: string;
  metricsPath: string;
  metrics: import('@stepwise/schemas').PilotMetrics;
};

export type LocalExportResult = {
  outputDirectory: string;
  files: string[];
  accepted: number;
  needsReview: number;
  failed: number;
  resumed: boolean;
  status: 'completed' | 'paused' | 'stopped';
};
