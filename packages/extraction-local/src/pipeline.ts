import { createHash, randomUUID } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { basename, dirname, join, relative, resolve } from 'node:path';
import {
  CheckpointStore,
  appendJsonlRecord,
  recoverJsonl,
  writeJsonlAtomic,
} from '@stepwise/checkpointing';
import { evaluatePilotGate } from '@stepwise/domain';
import { renderValidationReportHtml, type ValidationReport } from '@stepwise/reporting';
import {
  type BulkSnapshot,
  type NormalizedQuestion,
  type PilotMetrics,
  type ValidationIssue,
  normalizedQuestionSchema,
  pilotMetricsSchema,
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
        return parsed.filter(
          (entry): entry is string => typeof entry === 'string' && entry.trim().length > 0,
        );
    } catch {
      return [trimmed];
    }
  }
  return trimmed
    .split(/[|;\r\n]+/u)
    .map((item) => item.trim())
    .filter(Boolean);
}

type InlineOptionsResult = {
  options: NormalizedQuestion['options'];
  warning: ValidationIssue | null;
};

function matchesCorrectAnswer(
  rawCorrectAnswer: string | null,
  index: number,
  ...candidateValues: (string | null)[]
): boolean {
  const correct = normalizeText(rawCorrectAnswer ?? '');
  if (correct.length === 0) return false;
  if (candidateValues.some((value) => value !== null && normalizeText(value) === correct))
    return true;
  if (!/^\d+$/u.test(correct)) return false;
  const correctIndex = Number(correct);
  return correctIndex === 0 ? index === 0 : correctIndex >= 1 && index === correctIndex - 1;
}

function isUnknownRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function parseInlineOptions(
  rawOptions: string | null,
  rawCorrectAnswer: string | null,
  evidenceReference: string,
): InlineOptionsResult {
  if (rawOptions === null || rawOptions.trim().length === 0)
    return { options: [], warning: null };
  let parsed: unknown;
  try {
    parsed = JSON.parse(rawOptions) as unknown;
  } catch {
    return {
      options: [],
      warning: {
        code: 'INLINE_OPTIONS_UNPARSEABLE',
        severity: 'warning',
        fieldPath: 'options',
        message: 'The mapped inline options value is not valid JSON.',
        suggestedResolution:
          'Review the mapping and select a row-based option table when available.',
        evidenceReference,
      },
    };
  }
  const entries: unknown[] = Array.isArray(parsed)
    ? parsed.map((entry: unknown) => entry)
    : isUnknownRecord(parsed)
      ? Object.entries(parsed).map(([label, value]) => ({ label, text: value }))
      : [];
  if (entries.length === 0)
    return {
      options: [],
      warning: {
        code: 'INLINE_OPTIONS_UNPARSEABLE',
        severity: 'warning',
        fieldPath: 'options',
        message: 'The mapped inline options JSON does not contain an option array or object.',
        suggestedResolution: 'Review the inline option shape in the local mapping profile.',
        evidenceReference,
      },
    };
  const correct = normalizeText(rawCorrectAnswer ?? '');
  const options = entries.map((entry, index) => {
    const object =
      entry !== null && typeof entry === 'object' ? (entry as Record<string, unknown>) : null;
    const stringField = (...names: string[]): string | null => {
      for (const name of names) {
        const value = object?.[name];
        if (typeof value === 'string' || typeof value === 'number') return String(value);
      }
      return null;
    };
    const label = normalizeText(
      stringField('label', 'key', 'letter') ?? String.fromCharCode(65 + index),
    );
    const html = stringField('textHtml', 'html', 'markup');
    const text =
      object === null
        ? String(entry)
        : stringField('textPlain', 'text', 'value', 'answer', 'option');
    const id = stringField('id', 'optionId', 'answerId');
    const explicitCorrect = object?.isCorrect ?? object?.correct;
    const correctByValue = matchesCorrectAnswer(correct, index, label, id, text);
    return {
      label,
      textHtml: html,
      textPlain: normalizeText(text ?? (html === null ? '' : htmlToPlainText(html))),
      isCorrect:
        explicitCorrect === true ||
        explicitCorrect === 1 ||
        (typeof explicitCorrect === 'string' && truthyDatabaseValue(explicitCorrect)) ||
        correctByValue,
      explanationHtml: stringField('explanationHtml', 'rationaleHtml'),
      explanationText: stringField('explanationText', 'explanation', 'rationale'),
    };
  });
  return { options, warning: null };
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
      archives: files.filter((file) => ['zip', 'archive'].includes(file.kind)).length,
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
    profile.question.inlineOptionsColumn,
    profile.question.inlineCorrectAnswerColumn,
    profile.question.subjectColumn,
    profile.question.systemColumn,
    profile.question.topicColumn,
    profile.question.bankIdColumn,
  ].filter(
    (value, index, values): value is string =>
      value !== null && values.indexOf(value) === index,
  );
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
    .all(questionId);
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
  const evidenceReference = `${profile.databasePath}#${profile.question.table}:${safeFilePart(questionId)}`;
  const inlineOptions = parseInlineOptions(
    valueToString(row[profile.question.inlineOptionsColumn ?? '']),
    valueToString(row[profile.question.inlineCorrectAnswerColumn ?? '']),
    evidenceReference,
  );
  const options =
    profile.options === null
      ? inlineOptions.options
      : relatedRows(
          database,
          profile.options.table,
          profile.options.questionIdColumn,
          questionId,
          profile.options.orderColumn,
        ).map((optionRow, index) => {
          const html = valueToString(optionRow[profile.options!.htmlColumn ?? '']);
          const text = valueToString(optionRow[profile.options!.textColumn ?? '']);
          const label =
            normalizeText(valueToString(optionRow[profile.options!.labelColumn ?? '']) ?? '') ||
            String.fromCharCode(65 + index);
          const explanationHtml = valueToString(
            optionRow[profile.options!.explanationHtmlColumn ?? ''],
          );
          const explanationText = valueToString(
            optionRow[profile.options!.explanationTextColumn ?? ''],
          );
          return {
            label,
            textHtml: html,
            textPlain: normalizeText(text ?? (html === null ? '' : htmlToPlainText(html))),
            isCorrect:
              profile.options!.correctColumn === null
                ? matchesCorrectAnswer(
                    valueToString(row[profile.question.inlineCorrectAnswerColumn ?? '']),
                    index,
                    label,
                    text,
                  )
                : truthyDatabaseValue(optionRow[profile.options!.correctColumn]),
            explanationHtml,
            explanationText:
              explanationText === null
                ? explanationHtml === null
                  ? null
                  : htmlToPlainText(explanationHtml)
                : normalizeText(explanationText),
          };
        });
  const resolutions: MediaResolution[] = mediaReferences.map((reference) =>
    input.mediaIndex.resolve(reference),
  );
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
  const explanationHtml =
    explanationHtmlParts.length === 0 ? null : explanationHtmlParts.join('\n');
  const derivedExplanationParts = explanationHtmlParts
    .map((html) => normalizeText(htmlToPlainText(html)))
    .filter((value) => value.length > 0);
  const explanationText = normalizeText(
    [...explanationTextParts, ...derivedExplanationParts]
      .filter((value, index, values) => values.indexOf(value) === index)
      .join('\n'),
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
      evidencePaths: [evidenceReference],
      selectorProfileVersion: profile.version,
      fallbackReason: null,
      fallbackFields: [],
      requiresHumanReview: resolutions.some((resolution) => resolution.status !== 'resolved'),
    },
    validation: { status: 'valid', errors: [], warnings: [] },
    questionType: 'single-best-answer',
  };
  const validated = validateQuestion(baseRecord, {
    requireOptions: profile.options !== null || profile.question.inlineOptionsColumn !== null,
    requireCorrectAnswer:
      (profile.options !== null &&
        (profile.options.correctColumn !== null ||
          profile.question.inlineCorrectAnswerColumn !== null)) ||
      profile.question.inlineCorrectAnswerColumn !== null,
  }).question;
  const resolutionWarnings = resolutions.flatMap((resolution): ValidationIssue[] => {
    if (resolution.status === 'resolved') return [];
    return [
      {
        code:
          resolution.status === 'ambiguous'
            ? 'MEDIA_REFERENCE_AMBIGUOUS'
            : 'MEDIA_REFERENCE_UNRESOLVED',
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
  if (inlineOptions.warning !== null) validated.validation.warnings.push(inlineOptions.warning);
  if (
    (resolutionWarnings.length > 0 || inlineOptions.warning !== null) &&
    validated.validation.status === 'valid'
  )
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
  const checkpointPath = join(outputDirectory, 'pilot-checkpoint.json');
  await mkdir(outputDirectory, { recursive: true });
  try {
    const total = reader.count();
    const first = await reader.atOffset(0);
    if (first === null) throw new Error('The approved mapping produced no question records.');
    await writeJsonlAtomic(firstRecordPath, [first.record]);
    const offsets = stratifiedOffsets(total, 50);
    const records: ExtractedRecord[] = [];
    const durations: number[] = [];
    await Promise.all([
      writeJsonlAtomic(pilotRecordsPath, []),
      writeJsonlAtomic(reviewPackagePath, []),
    ]);
    const checkpointStore = new CheckpointStore(checkpointPath);
    const pilotSnapshot = initialBulk(offsets.length);
    for (const offset of offsets) {
      const started = performance.now();
      const extracted = await reader.atOffset(offset);
      if (extracted !== null) {
        records.push(extracted);
        await Promise.all([
          appendJsonlRecord(pilotRecordsPath, extracted.record),
          appendJsonlRecord(reviewPackagePath, extracted),
        ]);
        pilotSnapshot.completed += 1;
        if (extracted.record.validation.status === 'valid') pilotSnapshot.valid += 1;
        else if (extracted.record.validation.status === 'needs-review')
          pilotSnapshot.needsReview += 1;
        else pilotSnapshot.failed += 1;
        pilotSnapshot.lastCheckpoint = extracted.record.source.questionId;
        await checkpointStore.save(pilotSnapshot);
      }
      durations.push((performance.now() - started) / 1000);
    }
    pilotSnapshot.status = 'completed';
    pilotSnapshot.activeWorkers = 0;
    await checkpointStore.save(pilotSnapshot);
    const verifiedCheckpoint = await checkpointStore.load();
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
      needsReview: records.filter(({ record }) => record.validation.status === 'needs-review')
        .length,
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
        profile.options !== null
          ? profile.options.correctColumn !== null ||
            profile.question.inlineCorrectAnswerColumn !== null
          : profile.question.inlineOptionsColumn === null ||
            profile.question.inlineCorrectAnswerColumn !== null,
      failuresUnderstood: baseMetrics.invalid === 0,
      retryPathsDocumented: baseMetrics.invalid === 0,
      silentTruncationDetected: baseMetrics.truncationWarnings > 0,
      resumeVerified:
        verifiedCheckpoint?.status === 'completed' &&
        verifiedCheckpoint.completed === records.length &&
        duplicateSourceIds === 0,
      mediaTrackingVerified: baseMetrics.missingMedia === 0,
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
    if (extracted === null)
      throw new Error('The approved mapping produced no question records.');
    const path = join(outputDirectory, 'one-question.jsonl');
    await writeJsonlAtomic(path, [extracted.record]);
    await writeJson(join(outputDirectory, 'one-question-source-comparison.json'), extracted);
    return { record: extracted.record, path };
  } finally {
    reader.close();
  }
}

type OutputIndex = {
  ids: Set<string>;
  hashes: Set<string>;
  records: number;
  failures: number;
  questions: NormalizedQuestion[];
};

async function readOutputIndex(paths: readonly string[]): Promise<OutputIndex> {
  const ids = new Set<string>();
  const hashes = new Set<string>();
  let records = 0;
  let failures = 0;
  const questions: NormalizedQuestion[] = [];
  for (const path of paths) {
    const recovered = await recoverJsonl(path);
    for (const value of recovered.records) {
      const record = value as {
        questionId?: unknown;
        source?: { questionId?: unknown; contentHash?: unknown };
      };
      if (typeof record.source?.questionId === 'string') ids.add(record.source.questionId);
      else if (typeof record.questionId === 'string') {
        ids.add(record.questionId);
        failures += 1;
      }
      if (typeof record.source?.contentHash === 'string') hashes.add(record.source.contentHash);
      const parsed = normalizedQuestionSchema.safeParse(value);
      if (parsed.success) questions.push(parsed.data);
      records += 1;
    }
  }
  return { ids, hashes, records, failures, questions };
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
  report.totals[
    record.validation.status === 'needs-review' ? 'needsReview' : record.validation.status
  ] += 1;
  report.totals.warnings += record.validation.warnings.length;
  report.totals.errors += record.validation.errors.length;
  if (record.media.some((media) => media.status !== 'available'))
    report.totals.missingMedia += 1;
  for (const issue of [...record.validation.errors, ...record.validation.warnings])
    report.issueCounts[issue.code] = (report.issueCounts[issue.code] ?? 0) + 1;
}

export async function runLocalExport(input: {
  profile: LocalMappingProfile;
  outputDirectory: string;
  pilotMetricsPath: string;
  control?: {
    requestedState: () => 'running' | 'paused' | 'stopped';
    onCheckpoint?: (snapshot: BulkSnapshot) => Promise<void> | void;
  };
}): Promise<LocalExportResult> {
  const profile = localMappingProfileSchema.parse(input.profile);
  assertApprovedMapping(profile);
  assertOutputOutsideSource(profile.sourceRoot, input.outputDirectory);
  const pilotMetrics = pilotMetricsSchema.parse(
    JSON.parse(await readFile(input.pilotMetricsPath, 'utf8')),
  );
  if (!pilotMetrics.accepted)
    throw new Error(
      'Bulk export remains locked until the one-question review and 50-question pilot gate pass.',
    );
  const output = resolve(input.outputDirectory);
  const questionsPath = join(output, 'questions.jsonl');
  const reviewPath = join(output, 'needs-review.jsonl');
  const failuresPath = join(output, 'failures.jsonl');
  const checkpointPath = join(output, 'checkpoints', 'local-export.json');
  await Promise.all([
    mkdir(output, { recursive: true }),
    mkdir(join(output, 'media'), { recursive: true }),
  ]);
  const existing = await readOutputIndex([questionsPath, reviewPath, failuresPath]);
  const files = await scanLocalPackage(profile.sourceRoot);
  const reader = new LocalQuestionReader(profile, new MediaIndex(files), output);
  const total = reader.count();
  const checkpointStore = new CheckpointStore(checkpointPath);
  const priorCheckpoint = await checkpointStore.load();
  const snapshot = priorCheckpoint ?? {
    ...initialBulk(total),
    completed: existing.records,
    valid: existing.questions.filter((record) => record.validation.status === 'valid').length,
    needsReview: existing.questions.filter(
      (record) => record.validation.status === 'needs-review',
    ).length,
    failed: existing.failures,
  };
  snapshot.status = 'running';
  snapshot.activeWorkers = 1;
  await input.control?.onCheckpoint?.(structuredClone(snapshot));
  const report = emptyReport();
  for (const record of existing.questions) addToReport(report, record);
  let failed = existing.failures;
  let processedThisRun = 0;
  let finalStatus: LocalExportResult['status'] = 'completed';
  try {
    for await (const extracted of reader.records()) {
      const requestedState = input.control?.requestedState() ?? 'running';
      if (requestedState !== 'running') {
        finalStatus = requestedState;
        break;
      }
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
        if (record.validation.status === 'valid')
          await appendJsonlRecord(questionsPath, record);
        else if (record.validation.status === 'needs-review')
          await appendJsonlRecord(reviewPath, record);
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
        processedThisRun += 1;
        snapshot.completed += 1;
        if (record.validation.status === 'valid') snapshot.valid += 1;
        else if (record.validation.status === 'needs-review') snapshot.needsReview += 1;
        else snapshot.failed += 1;
        snapshot.lastCheckpoint = record.source.questionId;
        await checkpointStore.save(snapshot);
        await input.control?.onCheckpoint?.(structuredClone(snapshot));
      } catch (cause) {
        failed += 1;
        await appendJsonlRecord(failuresPath, {
          questionId: record.source.questionId || null,
          code: 'LOCAL_RECORD_EXPORT_FAILED',
          message:
            cause instanceof Error ? cause.message.slice(0, 500) : String(cause).slice(0, 500),
          evidencePaths: record.provenance.evidencePaths,
          timestamp: new Date().toISOString(),
        });
      }
    }
    snapshot.status = finalStatus === 'completed' ? 'completed' : 'paused';
    snapshot.activeWorkers = 0;
    snapshot.estimatedSecondsRemaining = finalStatus === 'completed' ? 0 : null;
    await checkpointStore.save(snapshot);
    await input.control?.onCheckpoint?.(structuredClone(snapshot));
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
        processedThisRun,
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
      status: finalStatus,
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
  return resolve(
    dirname(sourceRoot),
    '..',
    'local-output',
    `${safeFilePart(basename(sourceRoot))}-probe`,
  );
}

export function createMappingProfileFilename(profile: LocalMappingProfile): string {
  return `mapping-profile-${safeFilePart(profile.version)}-${profile.profileId}.json`;
}

export function createExtractionRunId(): string {
  return randomUUID();
}
