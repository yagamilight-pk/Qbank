import { createHash, randomUUID } from 'node:crypto';
import { resolve } from 'node:path';
import type {
  CandidateField,
  LocalMappingProfile,
  MappingCandidate,
  SqliteDatabaseReport,
} from './types';
import { localMappingProfileSchema } from './types';

function bestFields(
  database: SqliteDatabaseReport,
  table: string,
  role: CandidateField['role'],
): CandidateField[] {
  return database.candidateFields
    .filter((field) => field.table === table && field.role === role)
    .toSorted(
      (left, right) =>
        right.confidence - left.confidence || left.column.localeCompare(right.column),
    );
}

function stableCandidateId(databasePath: string, table: string, id: string, stem: string): string {
  const digest = createHash('sha256')
    .update(JSON.stringify({ databasePath, table, id, stem }))
    .digest('hex')
    .slice(0, 16);
  return `mapping-${digest}`;
}

function contentFormat(column: string): 'html' | 'plain' | 'auto' {
  if (/html|markup/iu.test(column)) return 'html';
  if (/plain|text/iu.test(column)) return 'plain';
  return 'auto';
}

export function detectMappingCandidates(
  databases: readonly SqliteDatabaseReport[],
): MappingCandidate[] {
  const mappings: MappingCandidate[] = [];
  for (const database of databases) {
    for (const table of database.candidateQuestionTables) {
      const ids = bestFields(database, table, 'question-id');
      const stems = bestFields(database, table, 'stem');
      for (const id of ids.slice(0, 2)) {
        for (const stem of stems.slice(0, 3)) {
          if (id.column === stem.column) continue;
          const explanations = bestFields(database, table, 'explanation');
          const media = bestFields(database, table, 'media-reference');
          const options = bestFields(database, table, 'options');
          const correct = bestFields(database, table, 'correct-answer');
          const taxonomy = bestFields(database, table, 'taxonomy');
          const bank = bestFields(database, table, 'bank-id');
          const ambiguityReasons: string[] = [];
          if (ids.length > 1) ambiguityReasons.push('Multiple plausible source-ID columns exist.');
          if (stems.length > 1) ambiguityReasons.push('Multiple plausible stem columns exist.');
          if (explanations.length > 1)
            ambiguityReasons.push('Multiple plausible explanation columns or sources exist.');
          if (media.length > 1)
            ambiguityReasons.push('Multiple plausible media-reference columns or joins exist.');
          const confidence = Math.max(
            0,
            Math.min(
              0.99,
              (id.confidence + stem.confidence) / 2 - ambiguityReasons.length * 0.04,
            ),
          );
          mappings.push({
            id: stableCandidateId(database.relativePath, table, id.column, stem.column),
            databasePath: database.relativePath,
            questionTable: table,
            questionIdColumn: id.column,
            stemColumn: stem.column,
            stemFormat: contentFormat(stem.column),
            explanationColumn: explanations[0]?.column ?? null,
            explanationFormat:
              explanations[0] === undefined ? null : contentFormat(explanations[0].column),
            mediaReferenceColumn: media[0]?.column ?? null,
            optionsColumn: options[0]?.column ?? null,
            correctAnswerColumn: correct[0]?.column ?? null,
            taxonomyColumns: taxonomy.slice(0, 4).map((field) => field.column),
            bankIdColumn: bank[0]?.column ?? null,
            confidence,
            ambiguityReasons,
            approvalRequired: true,
          });
        }
      }
    }
  }
  return mappings.toSorted(
    (left, right) => right.confidence - left.confidence || left.id.localeCompare(right.id),
  );
}

export function approveMappingCandidate(input: {
  sourceRoot: string;
  candidate: MappingCandidate;
  provider: string;
  bank: string;
  approvedBy: string;
  ambiguityDecisions?: { decision: string; resolvedBy: string }[];
  version?: string;
}): LocalMappingProfile {
  const { candidate } = input;
  const stemIsHtml = candidate.stemFormat === 'html';
  const explanationIsHtml = candidate.explanationFormat === 'html';
  const ambiguityDecisions = input.ambiguityDecisions ?? [];
  const resolved = new Set(ambiguityDecisions.map((item) => item.decision));
  const unresolvedDecisions = candidate.ambiguityReasons.filter((reason) => !resolved.has(reason));
  return localMappingProfileSchema.parse({
    schemaVersion: '1.0.0',
    profileId: randomUUID(),
    version: input.version ?? '1.0.0',
    sourceRoot: resolve(input.sourceRoot),
    databasePath: candidate.databasePath,
    provider: input.provider,
    bank: input.bank,
    question: {
      table: candidate.questionTable,
      idColumn: candidate.questionIdColumn,
      stemHtmlColumn: stemIsHtml ? candidate.stemColumn : null,
      stemTextColumn: stemIsHtml ? null : candidate.stemColumn,
      explanationHtmlColumn: explanationIsHtml ? candidate.explanationColumn : null,
      explanationTextColumn: explanationIsHtml ? null : candidate.explanationColumn,
      mediaReferenceColumns:
        candidate.mediaReferenceColumn === null ? [] : [candidate.mediaReferenceColumn],
      subjectColumn:
        candidate.taxonomyColumns.find((column) => /subject|specialty/iu.test(column)) ?? null,
      systemColumn:
        candidate.taxonomyColumns.find((column) => /system/iu.test(column)) ?? null,
      topicColumn:
        candidate.taxonomyColumns.find((column) => /topic|category/iu.test(column)) ?? null,
      bankIdColumn: candidate.bankIdColumn,
    },
    explanations: [],
    media: [],
    options: null,
    approvedCandidateId: candidate.id,
    approvedBy: input.approvedBy,
    approvedAt: new Date().toISOString(),
    ambiguityDecisions,
    unresolvedDecisions,
  });
}

export function assertApprovedMapping(profile: LocalMappingProfile): void {
  localMappingProfileSchema.parse(profile);
  if (profile.unresolvedDecisions.length > 0) {
    throw new Error(
      `Mapping profile has ${profile.unresolvedDecisions.length} unresolved decision(s); pilot and export remain locked.`,
    );
  }
}
