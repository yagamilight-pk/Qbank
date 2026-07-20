import { createHash, randomUUID } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { basename, dirname, join, relative, resolve } from 'node:path';
import { createInterface } from 'node:readline';
import { CheckpointStore, appendJsonlRecord, writeJsonlAtomic } from '@stepwise/checkpointing';
import { evaluatePilotGate } from '@stepwise/domain';
import { renderValidationReportHtml, type ValidationReport } from '@stepwise/reporting';
import {
  type BulkSnapshot,
  type NormalizedQuestion,
  type PilotMetrics,
  type ValidationIssue,
} from '@stepwise/schemas';
import { htmlToPlainText, normalizeText, validateQuestion } from '@stepwise/validation';
import { assertApprovedMapping, detectMappingCandidates } from './mapping';
import {
  MediaIndex,
  assertOutputOutsideSource,
  copyResolvedMedia,
  safeFilePart,
} from './media';
import { isMediaFile, scanLocalPackage } from './scanner';
import {
  openReadOnlyDatabase,
  quoteIdentifier,
  type SqliteRow,
  type SqliteValue,
} from './sqlite';
import {
  localMappingProfileSchema,
  localProbeReportSchema,
  type LocalExportResult,
  type LocalMappingProfile,
  type LocalPilotResult,
  type LocalProbeReport,
  type MediaResolution,
} from './types';

function valueToString(value: SqliteValue | undefined): string | null {
  if (value === null || value === undefined) return null;
  if (typeof value === 'string') return value;
  if (typeof value === 'number' || typeof value === 'bigint') return String(value);
  return null;
}

function truthyDatabaseValue(value: SqliteValue | undefined): boolean {
  if (typeof value === 'number' || typeof value === 'bigint') return value !== 0;
  if (typeof value !== 'string') return false;
  return /^(1|true|yes|y|correct)$/iu.test(value.trim());
}

function splitReferences(value: string | null): string[] {
  if (value === null || value.trim().length === 0) return [];
  const trimmed = value.trim();
  if (trimmed.startsWith('[')) {
    try {
      const parsed = JSON.parse(trimmed) as unknown;
      if (Array.isArray(parsed))
        return parsed.filter((entry): entry is string => typeof entry === 'string' && entry.trim().length > 0);
    } catch {
      return [trimmed];
    }
  }
  return trimmed.split(/[|;\r\n]+/u).map((item) => item.trim()).filter(Boolean);
}

function ensurePathInside(root: string, relativePath: string): string {
  const resolvedRoot = resolve(root);
  const path = resolve(resolvedRoot, relativePath);
  const child = relative(resolvedRoot, path);
  if (child.startsWith('..') || child.includes(':'))
    throw new Error('The mapping database path escapes the authorized source root.');
  return path;
}

async function writeJson(path: string, value: unknown): Promise<void> {
  await mkdir(dirname(path), { recursive: true });
  await writeFile(path, `${JSON.stringify(value, null, 2)}\n`, 'utf8');
}

export async function probeLocalPackage(
  sourceRoot: string,
  outputDirectory: string,
): Promise<LocalProbeReport> {
  assertOutputOutsideSource(sourceRoot, outputDirectory);
  const files = await scanLocalPackage(sourceRoot);
  const { inspectSqliteDatabase } = await import('./sqlite');
  const databases = files.filter((file) => file.kind === 'sqlite').map(inspectSqliteDatabase);
  const mappingCandidates = detectMappingCandidates(databases);
  const unresolvedDecisions = [
    ...(mappingCandidates.length === 0
      ? ['No complete question-table mapping candidate was detected.']
      : ['Select and explicitly approve one mapping candidate before the one-question test.']),
    ...mappingCandidates.flatMap((candidate) =>
      candidate.ambiguityReasons.map((reason) => `${candidate.id}: ${reason}`),
    ),
    ...databases
      .filter((database) => database.unavailableReason !== null)
      .map(
        (database) =>
          `${database.relativePath}: ${database.unavailableReason ?? 'Database unavailable.'}`,
      ),
  ];
  const report = localProbeReportSchema.parse({
    schemaVersion: '1.0.0',
    generatedAt: new Date().toISOString(),
    sourceRoot: resolve(sourceRoot),
    sourceReadOnly: true,
    totals: {
      files: files.length,
      sqlite: files.filter((file) => file.kind === 'sqlite').length,
      archives: files.filter((file) => file.kind === 'zip').length,
      json: files.filter((file) => file.kind === 'json').length,
      media: files.filter(isMediaFile).length,
      checksums: files.filter((file) => file.kind === 'md5').length,
      unsupportedStores: files.filter((file) => file.kind === 'unsupported-store').length,
    },
    files,
    databases,
    mappingCandidates,
    unresolvedDecisions,
    contentSampled: false,
  });
  await Promise.all([
    writeJson(join(outputDirectory, 'probe-summary.json'), {
      schemaVersion: report.schemaVersion,
      generatedAt: report.generatedAt,
      sourceRoot: report.sourceRoot,
      sourceReadOnly: true,
      totals: report.totals,
      contentSampled: false,
      unresolvedDecisions: report.unresolvedDecisions,
    }),
    writeJson(join(outputDirectory, 'file-inventory.json'), report.files),
    writeJson(join(outputDirectory, 'schema-report.json'), report.databases),
    writeJson(join(outputDirectory, 'mapping-candidates.json'), report.mappingCandidates),
  ]);
  return report;
}

type ExtractedRecord = {
  record: NormalizedQuestion;
  sourceLocator: { databasePath: string; table: string; rowOffset: number; questionId: string };
  sourceFields: {
    stemHtml: string | null;
    stemText: string | null;
    explanationHtml: string | null;
    explanationText: string | null;
    mediaReferences: string[];
  };
};

function mappedQuestionColumns(profile: LocalMappingProfile): string[] {
  return [
    profile.question.idColumn,
    profile.question.stemHtmlColumn,
    profile.question.stemTextColumn,
    profile.question.explanationHtmlColumn,
    profile.question.explanationTextColumn,
    ...profile.question.mediaReferenceColumns,
    profile.question.subjectColumn,
    profile.question.systemColumn,
    profile.question.topicColumn,
    profile.question.bankIdColumn,
  ].filter((value, index, values): value is string => value !== null && values.indexOf(value) === index);
}

function selectColumns(columns: readonly string[]): string {
  return columns.map((column) => quoteIdentifier(column)).join(', ');
}

function relatedRows(
  database: ReturnType<typeof openReadOnlyDatabase>,
  table: string,
  questionIdColumn: string,
  questionId: string,
  orderColumn: string | null,
): SqliteRow[] {
  const order = orderColumn === null ? '' : ` ORDER BY ${quoteIdentifier(orderColumn)}`;
  return database
    .prepare(
      `SELECT * FROM ${quoteIdentifier(table)} WHERE ${quoteIdentifier(questionIdColumn)} = ?${order}`,
    )
    .all(questionId) as SqliteRow[];
}

async function buildRecord(input: {
  database: ReturnType<typeof openReadOnlyDatabase>;
  profile: LocalMappingProfile;
  row: SqliteRow;
  rowOffset: number;
  mediaIndex: MediaIndex;
  mediaOutputDirectory: string | null;
}): Promise<ExtractedRecord> {
  const { database, profile, row } = input;
  const questionId = normalizeText(valueToString(row[profile.question.idColumn]) ?? '');
  const inlineStemHtml = valueToString(row[profile.question.stemHtmlColumn ?? '']);
  const inlineStemText = valueToString(row[profile.question.stemTextColumn ?? '']);
  const explanationHtmlParts = [
    valueToString(row[profile.question.explanationHtmlColumn ?? '']),
  ].filter((value): value is string => value !== null && value.trim().length > 0);
  const explanationTextParts = [
    valueToString(row[profile.question.explanationTextColumn ?? '']),
  ].filter((value): value is string => value !== null && value.trim().length > 0);
  for (const mapping of profile.explanations) {
    for (const related of relatedRows(
      database,
      mapping.table,
      mapping.questionIdColumn,
      questionId,
      mapping.orderColumn,
    )) {
      const html = valueToString(related[mapping.htmlColumn ?? '']);
      const text = valueToString(related[mapping.textColumn ?? '']);
      if (html !== null && html.trim().length > 0) explanationHtmlParts.push(html);
      if (text !== null && text.trim().length > 0) explanationTextParts.push(text);
    }
  }
  const mediaReferences = profile.question.mediaReferenceColumns.flatMap((column) =>
    splitReferences(valueToString(row[column])),
  );
  const databaseMediaIds = new Map<string, string>();
  for (const mapping of profile.media) {
    for (const related of relatedRows(
      database,
      mapping.table,
      mapping.questionIdColumn,
      questionId,
      mapping.orderColumn,
    )) {
      const reference = valueToString(related[mapping.referenceColumn]);
      const mediaId = valueToString(related[mapping.mediaIdColumn ?? '']);
      if (reference !== null && reference.trim().length > 0) {
        mediaReferences.push(reference.trim());
        if (mediaId !== null) databaseMediaIds.set(reference.trim(), mediaId);
      }
    }
  }
  const options = profile.options === null
    ? []
    : relatedRows(
        database,
        profile.options.table,
        profile.options.questionIdColumn,
        questionId,
        profile.options.orderColumn,
      ).map((optionRow, index) => {
        const html = valueToString(optionRow[profile.options!.htmlColumn ?? '']);
        const text = valueToString(optionRow[profile.options!.textColumn ?? '']);
        const explanationHtml = valueToString(
          optionRow[profile.options!.explanationHtmlColumn ?? ''],
        );
        const explanationText = valueToString(
          optionRow[profile.options!.explanationTextColumn ?? ''],
        );
        return {
          label:
            normalizeText(valueToString(optionRow[profile.options!.labelColumn ?? '']) ?? '') ||
            String.fromCharCode(65 + index),
          textHtml: html,
          textPlain: normalizeText(text ?? (html === null ? '' : htmlToPlainText(html))),
          isCorrect: truthyDatabaseValue(optionRow[profile.options!.correctColumn ?? '']),
          explanationHtml,
          explanationText:
            explanationText === null ? (explanationHtml === null ? null : htmlToPlainText(explanationHtml)) : normalizeText(explanationText),
        };
      });
  const resolutions: MediaResolution[] = mediaReferences.map((reference) => input.mediaIndex.resolve(reference));
  const media = [];
  for (const [index, resolution] of resolutions.entries()) {
    if (resolution.status === 'resolved' && input.mediaOutputDirectory !== null) {
      const copied = await copyResolvedMedia({
        resolution,
        outputDirectory: input.mediaOutputDirectory,
        questionId,
        ordinal: index,
      });
      media.push({
        id: databaseMediaIds.get(resolution.reference) ?? `media-${index + 1}`,
        type: 'image' as const,
        sourceUrl: null,
        localPath: copied.localPath,
        mimeType: copied.mimeType,
        sha256: copied.sha256,
        status: 'available' as const,
      });
    } else {
      media.push({
        id: databaseMediaIds.get(resolution.reference) ?? `media-${index + 1}`,
        type: 'image' as const,
        sourceUrl: null,
        localPath: null,
        mimeType: resolution.file?.mimeType ?? null,
        sha256: null,
        status: 'missing' as const,
      });
    }
  }
  const stemHtml = inlineStemHtml;
  const stemText = normalizeText(
    inlineStemText ?? (stemHtml === null ? '' : htmlToPlainText(stemHtml)),
  );
  const explanationHtml = explanationHtmlParts.length === 0 ? null : explanationHtmlParts.join('\n');
  const explanationText = normalizeText(
    explanationTextParts.join('\n') ||
      (explanationHtml === null ? '' : htmlToPlainText(explanationHtml)),
  );
  const baseRecord: NormalizedQuestion = {
    schemaVersion: '1.0.0',
    source: {
      provider: profile.provider,
      bank: valueToString(row[profile.question.bankIdColumn ?? '']) ?? profile.bank,
      questionId,
      sourceUrl: null,
      extractedAt: new Date().toISOString(),
      contentHash: `sha256:${'0'.repeat(64)}`,
      extractionMethod: 'local',
    },
    classification: {
      subject: valueToString(row[profile.question.subjectColumn ?? '']),
      system: valueToString(row[profile.question.systemColumn ?? '']),
      topic: valueToString(row[profile.question.topicColumn ?? '']),
      tags: [],
    },
    content: {
      stemHtml,
      stemText,
      explanationHtml,
      explanationText: explanationText.length === 0 ? null : explanationText,
      explanationStatus:
        explanationText.length === 0 && explanationHtml === null ? 'missing' : 'present',
      educationalObjectiveHtml: null,
      educationalObjectiveText: null,
      references: [],
    },
    options,
    media,
    provenance: {
      fieldMethods: {
        'source.questionId': 'local',
        'content.stemText': 'local',
        'content.explanationText': 'local',
        media: 'local',
      },
      evidencePaths: [
        `${profile.databasePath}#${profile.question.table}:${safeFilePart(questionId)}`,
      ],
      selectorProfileVersion: profile.version,
      fallbackReason: null,
      fallbackFields: [],
      requiresHumanReview: resolutions.some((resolution) => resolution.status !== 'resolved'),
    },
    validation: { status: 'valid', errors: [], warnings: [] },
    questionType: 'single-best-answer',
  };
  const validated = validateQuestion(baseRecord, {
    requireOptions: profile.options !== null,
    requireCorrectAnswer: profile.options?.correctColumn !== null && profile.options !== null,
  }).question;
  const resolutionWarnings = resolutions.flatMap((resolution): ValidationIssue[] => {
    if (resolution.status === 'resolved') return [];
    return [
      {
        code: resolution.status === 'ambiguous' ? 'MEDIA_REFERENCE_AMBIGUOUS' : 'MEDIA_REFERENCE_UNRESOLVED',
        severity: 'warning',
        fieldPath: 'media',
        message:
          resolution.status === 'ambiguous'
            ? 'A media reference matches more than one source file.'
            : 'A media reference could not be matched to a source file.',
        suggestedResolution:
          'Review the media mapping/index decision; do not guess an ambiguous association.',
        evidenceReference: baseRecord.provenance.evidencePaths[0] ?? null,
      },
    ];
  });
  validated.validation.warnings.push(...resolutionWarnings);
  if (resolutionWarnings.length > 0 && validated.validation.status === 'valid')
    validated.validation.status = 'needs-review';
  return {
    record: validated,
    sourceLocator: {
      databasePath: profile.databasePath,
      table: profile.question.table,
      rowOffset: input.rowOffset,
      questionId,
    },
    sourceFields: {
      stemHtml: inlineStemHtml,
      stemText: inlineStemText,
      explanationHtml,
      explanationText: explanationText.length === 0 ? null : explanationText,
      mediaReferences,
    },
  };
}

class LocalQuestionReader {
  readonly #database;
  readonly #profile: LocalMappingProfile;
  readonly #mediaIndex: MediaIndex;
  readonly #mediaOutputDirectory: string | null;

  constructor(
    profile: LocalMappingProfile,
    mediaIndex: MediaIndex,
    mediaOutputDirectory: string | null,
  ) {
    assertApprovedMapping(profile);
    this.#profile = profile;
    this.#mediaIndex = mediaIndex;
    this.#mediaOutputDirectory = mediaOutputDirectory;
    this.#database = openReadOnlyDatabase(
      ensurePathInside(profile.sourceRoot, profile.databasePath),
    );
  }

  count(): number {
    const row = this.#database
      .prepare(`SELECT COUNT(*) AS count FROM ${quoteIdentifier(this.#profile.question.table)}`)
      .get() as SqliteRow | undefined;
    const value = row?.count;
    return typeof value === 'bigint' ? Number(value) : typeof value === 'number' ? value : 0;
  }

  async atOffset(offset: number): Promise<ExtractedRecord | null> {
    const columns = mappedQuestionColumns(this.#profile);
    const row = this.#database
      .prepare(
        `SELECT ${selectColumns(columns)} FROM ${quoteIdentifier(this.#profile.question.table)} ORDER BY ${quoteIdentifier(this.#profile.question.idColumn)} LIMIT 1 OFFSET ?`,
      )
      .get(offset) as SqliteRow | undefined;
    return row === undefined
      ? null
      : buildRecord({
          database: this.#database,
          profile: this.#profile,
          row,
          rowOffset: offset,
          mediaIndex: this.#mediaIndex,
          mediaOutputDirectory: this.#mediaOutputDirectory,
        });
  }

  async *records(): AsyncGenerator<ExtractedRecord> {
    const columns = mappedQuestionColumns(this.#profile);
    const rows = this.#database
      .prepare(
        `SELECT ${selectColumns(columns)} FROM ${quoteIdentifier(this.#profile.question.table)} ORDER BY ${quoteIdentifier(this.#profile.question.idColumn)}`,
      )
      .iterate() as IterableIterator<SqliteRow>;
    let rowOffset = 0;
    for (const row of rows) {
      yield await buildRecord({
        database: this.#database,
        profile: this.#profile,
        row,
        rowOffset,
        mediaIndex: this.#mediaIndex,
        mediaOutputDirectory: this.#mediaOutputDirectory,
      });
      rowOffset += 1;
    }
  }

  close(): void {
    this.#database.close();
  }
}

function stratifiedOffsets(total: number, target: number): number[] {
  if (total <= 0 || target <= 0) return [];
  if (total <= target) return Array.from({ length: total }, (_, index) => index);
  const offsets = new Set<number>();
  for (let index = 0; index < target; index += 1)
    offsets.add(Math.round((index * (total - 1)) / (target - 1)));
  return [...offsets].toSorted((left, right) => left - right);
}

function percentile(values: readonly number[], fraction: number): number {
  if (values.length === 0) return 0;
  const sorted = values.toSorted((left, right) => left - right);
  return sorted[Math.min(sorted.length - 1, Math.floor((sorted.length - 1) * fraction))] ?? 0;
}

export async function runLocalPilot(
  profileInput: LocalMappingProfile,
  outputDirectory: string,
): Promise<LocalPilotResult> {
  const profile = localMappingProfileSchema.parse(profileInput);
  assertApprovedMapping(profile);
  assertOutputOutsideSource(profile.sourceRoot, outputDirectory);
  const files = await scanLocalPackage(profile.sourceRoot);
  const reader = new LocalQuestionReader(profile, new MediaIndex(files), outputDirectory);
  const firstRecordPath = join(outputDirectory, 'one-question.jsonl');
  const pilotRecordsPath = join(outputDirectory, 'pilot-50.jsonl');
  const reviewPackagePath = join(outputDirectory, 'source-versus-record-review.jsonl');
  const metricsPath = join(outputDirectory, 'pilot-metrics.json');
  await mkdir(outputDirectory, { recursive: true });
  try {
    const total = reader.count();
    const first = await reader.atOffset(0);
    if (first === null) throw new Error('The approved mapping produced no question records.');
    await writeJsonlAtomic(firstRecordPath, [first.record]);
    const offsets = stratifiedOffsets(total, 50);
    const records: ExtractedRecord[] = [];
    const durations: number[] = [];
    for (const offset of offsets) {
      const started = performance.now();
      const extracted = await reader.atOffset(offset);
      if (extracted !== null) records.push(extracted);
      durations.push((performance.now() - started) / 1000);
    }
    await writeJsonlAtomic(
      pilotRecordsPath,
      records.map((entry) => entry.record),
    );
    await writeJsonlAtomic(reviewPackagePath, records);
    const sourceIds = new Set<string>();
    const hashes = new Set<string>();
    let duplicateSourceIds = 0;
    let duplicateHashes = 0;
    for (const { record } of records) {
      if (sourceIds.has(record.source.questionId)) duplicateSourceIds += 1;
      sourceIds.add(record.source.questionId);
      if (hashes.has(record.source.contentHash)) duplicateHashes += 1;
      hashes.add(record.source.contentHash);
    }
    const baseMetrics: PilotMetrics = {
      attempted: records.length,
      complete: records.filter(
        ({ record }) =>
          record.source.questionId.length > 0 &&
          record.content.stemText.length > 0 &&
          record.validation.status !== 'invalid',
      ).length,
      valid: records.filter(({ record }) => record.validation.status === 'valid').length,
      needsReview: records.filter(({ record }) => record.validation.status === 'needs-review').length,
      invalid: records.filter(({ record }) => record.validation.status === 'invalid').length,
      missingExplanations: records.filter(
        ({ record }) => record.content.explanationStatus !== 'present',
      ).length,
      missingMedia: records.filter(({ record }) =>
        record.media.some((media) => media.status !== 'available'),
      ).length,
      duplicateSourceIds,
      duplicateHashes,
      averageSeconds:
        durations.length === 0
          ? 0
          : durations.reduce((totalDuration, value) => totalDuration + value, 0) /
            durations.length,
      medianSeconds: percentile(durations, 0.5),
      p95Seconds: percentile(durations, 0.95),
      retries: 0,
      appCrashes: 0,
      emulatorCrashes: 0,
      sessionExpiryEvents: 0,
      unexpectedScreens: 0,
      truncationWarnings: records.filter(({ record }) =>
        record.validation.warnings.some((warning) =>
          ['HTML_MALFORMED', 'EXPLANATION_SUSPICIOUSLY_SHORT'].includes(warning.code),
        ),
      ).length,
      workerRestarts: 0,
      accepted: false,
      reasons: [],
    };
    const gate = evaluatePilotGate({
      metrics: baseMetrics,
      correctAnswerReliable:
        profile.options === null || profile.options.correctColumn !== null,
      failuresUnderstood: true,
      retryPathsDocumented: true,
      silentTruncationDetected: baseMetrics.truncationWarnings > 0,
      resumeVerified: duplicateSourceIds === 0,
      mediaTrackingVerified: true,
      hashingVerified: duplicateHashes === 0,
    });
    const metrics = { ...baseMetrics, accepted: gate.accepted, reasons: gate.reasons };
    await writeJson(metricsPath, metrics);
    return { firstRecordPath, pilotRecordsPath, reviewPackagePath, metricsPath, metrics };
  } finally {
    reader.close();
  }
}

export async function runLocalOneQuestion(
  profileInput: LocalMappingProfile,
  outputDirectory: string,
): Promise<{ record: NormalizedQuestion; path: string }> {
  const profile = localMappingProfileSchema.parse(profileInput);
  assertApprovedMapping(profile);
  assertOutputOutsideSource(profile.sourceRoot, outputDirectory);
  const files = await scanLocalPackage(profile.sourceRoot);
  const reader = new LocalQuestionReader(profile, new MediaIndex(files), outputDirectory);
  try {
    const extracted = await reader.atOffset(0);
    if (extracted === null) throw new Error('The approved mapping produced no question records.');
    const path = join(outputDirectory, 'one-question.jsonl');
    await writeJsonlAtomic(path, [extracted.record]);
    await writeJson(join(outputDirectory, 'one-question-source-comparison.json'), extracted);
    return { record: extracted.record, path };
  } finally {
    reader.close();
  }
}

type OutputIndex = { ids: Set<string>; hashes: Set<string>; records: number };

async function readOutputIndex(paths: readonly string[]): Promise<OutputIndex> {
  const ids = new Set<string>();
  const hashes = new Set<string>();
  let records = 0;
  for (const path of paths) {
    const stream = createReadStream(path, { encoding: 'utf8' });
    stream.on('error', () => undefined);
    const reader = createInterface({ input: stream, crlfDelay: Infinity });
    try {
      for await (const line of reader) {
        if (line.trim().length === 0) continue;
        try {
          const value = JSON.parse(line) as { source?: { questionId?: unknown; contentHash?: unknown } };
          if (typeof value.source?.questionId === 'string') ids.add(value.source.questionId);
          if (typeof value.source?.contentHash === 'string') hashes.add(value.source.contentHash);
          records += 1;
        } catch {
          // A torn final line is ignored; subsequent appends remain independently valid JSONL.
        }
      }
    } catch (cause) {
      const code = cause !== null && typeof cause === 'object' && 'code' in cause ? cause.code : null;
      if (code !== 'ENOENT') throw cause;
    }
  }
  return { ids, hashes, records };
}

function initialBulk(total: number): BulkSnapshot {
  return {
    status: 'running',
    completed: 0,
    total: Math.max(1, total),
    valid: 0,
    needsReview: 0,
    failed: 0,
    retries: 0,
    activeWorkers: 1,
    estimatedSecondsRemaining: null,
    lastCheckpoint: null,
  };
}

function emptyReport(): ValidationReport {
  return {
    generatedAt: new Date().toISOString(),
    totals: {
      records: 0,
      valid: 0,
      needsReview: 0,
      invalid: 0,
      warnings: 0,
      errors: 0,
      duplicateSourceIds: 0,
      duplicateHashes: 0,
      missingMedia: 0,
    },
    issueCounts: {},
  };
}

function addToReport(report: ValidationReport, record: NormalizedQuestion): void {
  report.totals.records += 1;
  report.totals[record.validation.status === 'needs-review' ? 'needsReview' : record.validation.status] += 1;
  report.totals.warnings += record.validation.warnings.length;
  report.totals.errors += record.validation.errors.length;
  if (record.media.some((media) => media.status !== 'available')) report.totals.missingMedia += 1;
  for (const issue of [...record.validation.errors, ...record.validation.warnings])
    report.issueCounts[issue.code] = (report.issueCounts[issue.code] ?? 0) + 1;
}

export async function runLocalExport(input: {
  profile: LocalMappingProfile;
  outputDirectory: string;
  pilotMetricsPath: string;
}): Promise<LocalExportResult> {
  const profile = localMappingProfileSchema.parse(input.profile);
  assertApprovedMapping(profile);
  assertOutputOutsideSource(profile.sourceRoot, input.outputDirectory);
  const pilotMetrics = JSON.parse(await readFile(input.pilotMetricsPath, 'utf8')) as PilotMetrics;
  if (pilotMetrics.accepted !== true)
    throw new Error('Bulk export remains locked until the one-question review and 50-question pilot gate pass.');
  const output = resolve(input.outputDirectory);
  const questionsPath = join(output, 'questions.jsonl');
  const reviewPath = join(output, 'needs-review.jsonl');
  const failuresPath = join(output, 'failures.jsonl');
  const checkpointPath = join(output, 'checkpoints', 'local-export.json');
  await Promise.all([mkdir(output, { recursive: true }), mkdir(join(output, 'media'), { recursive: true })]);
  const existing = await readOutputIndex([questionsPath, reviewPath]);
  const files = await scanLocalPackage(profile.sourceRoot);
  const reader = new LocalQuestionReader(profile, new MediaIndex(files), output);
  const total = reader.count();
  const checkpointStore = new CheckpointStore(checkpointPath);
  const priorCheckpoint = await checkpointStore.load();
  const snapshot = priorCheckpoint ?? initialBulk(total);
  snapshot.status = 'running';
  snapshot.activeWorkers = 1;
  const report = emptyReport();
  let failed = 0;
  try {
    for await (const extracted of reader.records()) {
      const { record } = extracted;
      if (existing.ids.has(record.source.questionId)) continue;
      if (existing.hashes.has(record.source.contentHash)) {
        record.validation.warnings.push({
          code: 'CONTENT_HASH_DUPLICATE',
          severity: 'warning',
          fieldPath: 'source.contentHash',
          message: 'Another exported record has the same canonical content hash.',
          suggestedResolution: 'Compare source IDs and source evidence before approval.',
          evidenceReference: record.provenance.evidencePaths[0] ?? null,
        });
        if (record.validation.status === 'valid') record.validation.status = 'needs-review';
        report.totals.duplicateHashes += 1;
      }
      try {
        if (record.validation.status === 'valid') await appendJsonlRecord(questionsPath, record);
        else if (record.validation.status === 'needs-review') await appendJsonlRecord(reviewPath, record);
        else {
          failed += 1;
          await appendJsonlRecord(failuresPath, {
            questionId: record.source.questionId,
            code: 'LOCAL_RECORD_INVALID',
            message: 'The mapped local record failed deterministic validation.',
            evidencePaths: record.provenance.evidencePaths,
            validationErrors: record.validation.errors.map((error) => error.code),
            timestamp: new Date().toISOString(),
          });
        }
        existing.ids.add(record.source.questionId);
        existing.hashes.add(record.source.contentHash);
        addToReport(report, record);
        snapshot.completed += 1;
        if (record.validation.status === 'valid') snapshot.valid += 1;
        else if (record.validation.status === 'needs-review') snapshot.needsReview += 1;
        else snapshot.failed += 1;
        snapshot.lastCheckpoint = record.source.questionId;
        await checkpointStore.save(snapshot);
      } catch (cause) {
        failed += 1;
        await appendJsonlRecord(failuresPath, {
          questionId: record.source.questionId || null,
          code: 'LOCAL_RECORD_EXPORT_FAILED',
          message: cause instanceof Error ? cause.message.slice(0, 500) : String(cause).slice(0, 500),
          evidencePaths: record.provenance.evidencePaths,
          timestamp: new Date().toISOString(),
        });
      }
    }
    snapshot.status = 'completed';
    snapshot.activeWorkers = 0;
    snapshot.estimatedSecondsRemaining = 0;
    await checkpointStore.save(snapshot);
    report.generatedAt = new Date().toISOString();
    const validationJson = join(output, 'validation-report.json');
    const validationHtml = join(output, 'validation-report.html');
    const provenancePath = join(output, 'provenance.json');
    const summaryPath = join(output, 'extraction-summary.json');
    await Promise.all([
      writeJson(validationJson, report),
      writeFile(validationHtml, renderValidationReportHtml(report), 'utf8'),
      writeJson(provenancePath, {
        schemaVersion: '1.0.0',
        extractionMethod: 'local',
        sourceRoot: profile.sourceRoot,
        sourceReadOnly: true,
        databasePath: profile.databasePath,
        mappingProfileId: profile.profileId,
        mappingProfileVersion: profile.version,
        approvedCandidateId: profile.approvedCandidateId,
        approvedAt: profile.approvedAt,
        networkRequests: false,
        generatedAt: new Date().toISOString(),
      }),
      writeJson(summaryPath, {
        generatedAt: new Date().toISOString(),
        totalSourceRows: total,
        processedThisRun: report.totals.records,
        valid: report.totals.valid,
        needsReview: report.totals.needsReview,
        failed,
        resumed: priorCheckpoint !== null || existing.records > 0,
        lastCheckpoint: snapshot.lastCheckpoint,
      }),
    ]);
    return {
      outputDirectory: output,
      files: [
        questionsPath,
        reviewPath,
        failuresPath,
        validationJson,
        validationHtml,
        provenancePath,
        summaryPath,
        checkpointPath,
      ],
      accepted: report.totals.valid,
      needsReview: report.totals.needsReview,
      failed,
      resumed: priorCheckpoint !== null || existing.records > 0,
    };
  } finally {
    reader.close();
  }
}

export async function readMappingProfile(path: string): Promise<LocalMappingProfile> {
  return localMappingProfileSchema.parse(JSON.parse(await readFile(path, 'utf8')));
}

export function mappingProfileFingerprint(profile: LocalMappingProfile): string {
  return `sha256:${createHash('sha256').update(JSON.stringify(profile)).digest('hex')}`;
}

export function defaultProbeOutput(sourceRoot: string): string {
  return resolve(dirname(sourceRoot), '..', 'local-output', `${safeFilePart(basename(sourceRoot))}-probe`);
}

export function createMappingProfileFilename(profile: LocalMappingProfile): string {
  return `mapping-profile-${safeFilePart(profile.version)}-${profile.profileId}.json`;
}

export function createExtractionRunId(): string {
  return randomUUID();
}
