import { createHash, randomUUID } from 'node:crypto';
import { resolve } from 'node:path';
import type {
  CandidateField,
  LocalMappingDefinition,
  LocalMappingProfile,
  MappingCandidate,
  SqliteDatabaseReport,
  SqliteObject,
} from './types';
import { localMappingDefinitionSchema, localMappingProfileSchema } from './types';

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

function stableCandidateId(
  databasePath: string,
  table: string,
  id: string,
  stem: string,
): string {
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

function columnMatching(object: SqliteObject, patterns: readonly RegExp[]): string | null {
  for (const pattern of patterns) {
    const column = object.columns.find((candidate) => pattern.test(candidate.name));
    if (column !== undefined) return column.name;
  }
  return null;
}

function relatedObjects(database: SqliteDatabaseReport, questionTable: string): SqliteObject[] {
  return database.objects.filter(
    (object) =>
      object.type === 'table' &&
      object.name !== questionTable &&
      relatedQuestionIdColumn(object, questionTable) !== null,
  );
}

function relatedQuestionIdColumn(object: SqliteObject, questionTable: string): string | null {
  return (
    object.foreignKeys.find((foreignKey) => foreignKey.targetTable === questionTable)
      ?.fromColumn ??
    columnMatching(object, [
      /^(?:question|item|mcq)[_-]?id$/iu,
      /^(?:qid|questionid|itemid)$/iu,
    ])
  );
}

function proposedRelatedMappings(
  database: SqliteDatabaseReport,
  questionTable: string,
): Pick<LocalMappingDefinition, 'explanations' | 'media' | 'options'> & {
  ambiguityReasons: string[];
} {
  const explanations: LocalMappingDefinition['explanations'] = [];
  const media: LocalMappingDefinition['media'] = [];
  const optionMappings: NonNullable<LocalMappingDefinition['options']>[] = [];
  const ambiguityReasons: string[] = [];
  for (const object of relatedObjects(database, questionTable)) {
    const questionIdColumn = relatedQuestionIdColumn(object, questionTable);
    if (questionIdColumn === null) continue;
    const declaredRelation = object.foreignKeys.some(
      (foreignKey) => foreignKey.targetTable === questionTable,
    );
    const optionFields = bestFields(database, object.name, 'options');
    const explanationFields = bestFields(database, object.name, 'explanation');
    if (explanationFields.length > 0 && optionFields.length === 0) {
      const html = explanationFields.find((field) => contentFormat(field.column) === 'html');
      const text = explanationFields.find((field) => contentFormat(field.column) !== 'html');
      explanations.push({
        table: object.name,
        questionIdColumn,
        htmlColumn: html?.column ?? null,
        textColumn: text?.column ?? null,
        orderColumn: columnMatching(object, [
          /^(sort|display)?[_-]?(order|position)$/iu,
          /^(ordinal|sequence|seq)$/iu,
        ]),
      });
      if (explanationFields.length > 2)
        ambiguityReasons.push(`Related table ${object.name} has multiple explanation fields.`);
    }
    const mediaFields = bestFields(database, object.name, 'media-reference');
    if (mediaFields.length > 0) {
      media.push({
        table: object.name,
        questionIdColumn,
        referenceColumn: mediaFields[0]!.column,
        mediaIdColumn: columnMatching(object, [/^(media|image|asset)[_-]?id$/iu, /^id$/iu]),
        orderColumn: columnMatching(object, [
          /^(sort|display)?[_-]?(order|position)$/iu,
          /^(ordinal|sequence|seq)$/iu,
        ]),
      });
      if (mediaFields.length > 1)
        ambiguityReasons.push(
          `Related table ${object.name} has multiple media-reference fields.`,
        );
    }
    if (optionFields.length > 0) {
      const correctFields = bestFields(database, object.name, 'correct-answer');
      const html = optionFields.find((field) => contentFormat(field.column) === 'html');
      const text = optionFields.find((field) => contentFormat(field.column) !== 'html');
      optionMappings.push({
        table: object.name,
        questionIdColumn,
        labelColumn: columnMatching(object, [
          /^(option|choice|answer)?[_-]?label$/iu,
          /^(option|choice|answer)[_-]?id$/iu,
          /^label$/iu,
        ]),
        htmlColumn: html?.column ?? null,
        textColumn: text?.column ?? null,
        correctColumn: correctFields[0]?.column ?? null,
        explanationHtmlColumn: columnMatching(object, [
          /(explanation|rationale).*(html|markup)/iu,
        ]),
        explanationTextColumn: columnMatching(object, [
          /(explanation|rationale).*(text|plain)/iu,
        ]),
        orderColumn: columnMatching(object, [
          /^(sort|display)?[_-]?(order|position)$/iu,
          /^(ordinal|sequence|seq)$/iu,
        ]),
      });
      if (optionFields.length > 2 || correctFields.length > 1)
        ambiguityReasons.push(
          `Related table ${object.name} has multiple option or answer fields.`,
        );
    }
    if (!declaredRelation && (optionFields.length > 0 || explanationFields.length > 0))
      ambiguityReasons.push(
        `Related table ${object.name} uses inferred join ${object.name}.${questionIdColumn} → ${questionTable}; the database declares no foreign key.`,
      );
  }
  if (optionMappings.length > 1)
    ambiguityReasons.push('Multiple related option tables are plausible.');
  return { explanations, media, options: optionMappings[0] ?? null, ambiguityReasons };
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
          const related = proposedRelatedMappings(database, table);
          const ambiguityReasons: string[] = [];
          if (ids.length > 1)
            ambiguityReasons.push('Multiple plausible source-ID columns exist.');
          if (stems.length > 1) ambiguityReasons.push('Multiple plausible stem columns exist.');
          if (explanations.length > 1)
            ambiguityReasons.push('Multiple plausible explanation columns or sources exist.');
          if (media.length > 1)
            ambiguityReasons.push('Multiple plausible media-reference columns or joins exist.');
          ambiguityReasons.push(...related.ambiguityReasons);
          const stemIsHtml = contentFormat(stem.column) === 'html';
          const explanationIsHtml =
            explanations[0] === undefined
              ? false
              : contentFormat(explanations[0].column) === 'html';
          const proposedMapping: LocalMappingDefinition = {
            question: {
              table,
              idColumn: id.column,
              stemHtmlColumn: stemIsHtml ? stem.column : null,
              stemTextColumn: stemIsHtml ? null : stem.column,
              explanationHtmlColumn: explanationIsHtml
                ? (explanations[0]?.column ?? null)
                : null,
              explanationTextColumn: explanationIsHtml
                ? null
                : (explanations[0]?.column ?? null),
              mediaReferenceColumns: media[0] === undefined ? [] : [media[0].column],
              inlineOptionsColumn: options[0]?.column ?? null,
              inlineCorrectAnswerColumn: correct[0]?.column ?? null,
              subjectColumn:
                taxonomy.find((field) => /subject|specialty|^subid$/iu.test(field.column))
                  ?.column ?? null,
              systemColumn:
                taxonomy.find((field) => /system|^sysid$/iu.test(field.column))?.column ?? null,
              topicColumn:
                taxonomy.find((field) => /topic|category/iu.test(field.column))?.column ?? null,
              bankIdColumn: bank[0]?.column ?? null,
            },
            explanations: related.explanations,
            media: related.media,
            options: related.options,
          };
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
            proposedMapping,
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
  mapping?: LocalMappingDefinition;
  version?: string;
}): LocalMappingProfile {
  const { candidate } = input;
  const ambiguityDecisions = input.ambiguityDecisions ?? [];
  const resolved = new Set(ambiguityDecisions.map((item) => item.decision));
  const unresolvedDecisions = candidate.ambiguityReasons.filter(
    (reason) => !resolved.has(reason),
  );
  return localMappingProfileSchema.parse({
    schemaVersion: '1.0.0',
    profileId: randomUUID(),
    version: input.version ?? '1.0.0',
    sourceRoot: resolve(input.sourceRoot),
    databasePath: candidate.databasePath,
    provider: input.provider,
    bank: input.bank,
    ...localMappingDefinitionSchema.parse(input.mapping ?? candidate.proposedMapping),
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

export function mappingDefinitionIssues(
  database: SqliteDatabaseReport,
  mappingInput: LocalMappingDefinition,
): string[] {
  const mapping = localMappingDefinitionSchema.parse(mappingInput);
  const issues: string[] = [];
  const objects = new Map(database.objects.map((object) => [object.name, object]));
  const checkColumns = (
    tableName: string,
    columns: readonly (string | null)[],
    label: string,
  ) => {
    const object = objects.get(tableName);
    if (object === undefined) {
      issues.push(`${label} table ${tableName} does not exist in the selected database.`);
      return;
    }
    const available = new Set(object.columns.map((column) => column.name));
    for (const column of columns.filter((value): value is string => value !== null)) {
      if (!available.has(column))
        issues.push(`${label} column ${tableName}.${column} does not exist.`);
    }
  };
  if (mapping.question.stemHtmlColumn === null && mapping.question.stemTextColumn === null)
    issues.push('A stem HTML or stem text column is required.');
  checkColumns(
    mapping.question.table,
    [
      mapping.question.idColumn,
      mapping.question.stemHtmlColumn,
      mapping.question.stemTextColumn,
      mapping.question.explanationHtmlColumn,
      mapping.question.explanationTextColumn,
      ...mapping.question.mediaReferenceColumns,
      mapping.question.inlineOptionsColumn,
      mapping.question.inlineCorrectAnswerColumn,
      mapping.question.subjectColumn,
      mapping.question.systemColumn,
      mapping.question.topicColumn,
      mapping.question.bankIdColumn,
    ],
    'Question',
  );
  for (const related of mapping.explanations)
    checkColumns(
      related.table,
      [related.questionIdColumn, related.htmlColumn, related.textColumn, related.orderColumn],
      'Explanation',
    );
  for (const related of mapping.media)
    checkColumns(
      related.table,
      [
        related.questionIdColumn,
        related.referenceColumn,
        related.mediaIdColumn,
        related.orderColumn,
      ],
      'Media',
    );
  if (mapping.options !== null)
    checkColumns(
      mapping.options.table,
      [
        mapping.options.questionIdColumn,
        mapping.options.labelColumn,
        mapping.options.htmlColumn,
        mapping.options.textColumn,
        mapping.options.correctColumn,
        mapping.options.explanationHtmlColumn,
        mapping.options.explanationTextColumn,
        mapping.options.orderColumn,
      ],
      'Option',
    );
  return [...new Set(issues)];
}

export function assertMappingDefinition(
  database: SqliteDatabaseReport,
  mapping: LocalMappingDefinition,
): void {
  const issues = mappingDefinitionIssues(database, mapping);
  if (issues.length > 0) throw new Error(`Mapping definition is invalid: ${issues.join(' ')}`);
}
