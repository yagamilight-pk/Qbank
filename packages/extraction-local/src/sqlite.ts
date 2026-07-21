import { DatabaseSync, type StatementSync } from 'node:sqlite';
import type {
  CandidateField,
  CandidateFieldRole,
  ScannedFile,
  SqliteColumn,
  SqliteDatabaseReport,
  SqliteForeignKey,
  SqliteIndex,
  SqliteObject,
} from './types';

type SqliteValue = null | number | bigint | string | Uint8Array;
type SqliteRow = Record<string, SqliteValue>;

export function quoteIdentifier(value: string): string {
  return `"${value.replaceAll('"', '""')}"`;
}

function stringValue(value: SqliteValue | undefined): string {
  return typeof value === 'string'
    ? value
    : value === null || value === undefined
      ? ''
      : String(value);
}

function numberValue(value: SqliteValue | undefined): number {
  return typeof value === 'bigint'
    ? Number(value)
    : typeof value === 'number'
      ? value
      : Number(value ?? 0);
}

export function openReadOnlyDatabase(path: string): DatabaseSync {
  const database = new DatabaseSync(path, {
    open: true,
    readOnly: true,
    allowExtension: false,
    enableForeignKeyConstraints: true,
  });
  database.exec('PRAGMA query_only = ON');
  return database;
}

const rolePatterns: Record<CandidateFieldRole, readonly RegExp[]> = {
  'question-id': [/^(question|item|mcq)[_-]?id$/iu, /^(qid|questionid|itemid)$/iu, /^id$/iu],
  stem: [
    /^(question|stem)(?:[_-]?(html|text|body|content))?$/iu,
    /^(questiontext|questionbody|prompt)$/iu,
    /(?:question|stem).*(?:html|text|content)/iu,
  ],
  explanation: [
    /^(explanation|rationale)(?:[_-]?(html|text|body|content))?$/iu,
    /(?:explanation|rationale|solution|discussion|analysis)/iu,
  ],
  'media-reference': [
    /^(image|img|media|asset|figure|picture)(?:[_-]?(id|url|uri|path|name|file))?$/iu,
    /(?:image|img|media|asset|figure|picture).*(?:id|url|uri|path|name|file)/iu,
  ],
  options: [
    /^(?:options|choices|answers)(?:[_-]?(?:json|html|text|list|data))?$/iu,
    /^(?:option|choice)[_-]?(?:json|html|text|list|data)$/iu,
    /^(?:option|choice|answer)[_-]?(?:html|text|body|content|value)$/iu,
  ],
  'correct-answer': [
    /^(?:correct|corr)[_-]?(?:answer|ans)(?:[_-]?(?:id|key|index|label|value))?$/iu,
    /is[_-]?correct/iu,
    /^answer[_-]?(?:key|index|label|value)$/iu,
  ],
  taxonomy: [/(?:subject|system|topic|taxonomy|category|specialty|tag)/iu, /^(?:sub|sys)id$/iu],
  'bank-id': [/(?:bank|package|module|section)[_-]?(?:id|key|name)?$/iu],
};

function roleConfidence(role: CandidateFieldRole, column: SqliteColumn): number {
  const normalized = column.name.replaceAll(/\s+/gu, '').toLocaleLowerCase('en-US');
  const patterns = rolePatterns[role];
  const matchedIndex = patterns.findIndex((pattern) => pattern.test(normalized));
  if (matchedIndex < 0) return 0;
  let confidence = matchedIndex === 0 ? 0.95 : matchedIndex === 1 ? 0.82 : 0.7;
  if (role === 'question-id' && column.primaryKeyPosition > 0) confidence += 0.04;
  const type = column.declaredType.toLocaleUpperCase('en-US');
  if (role === 'question-id' && /INT|TEXT|CHAR/iu.test(type)) confidence += 0.01;
  if (['stem', 'explanation', 'options'].includes(role) && /TEXT|CHAR|CLOB|JSON/iu.test(type))
    confidence += 0.02;
  return Math.min(0.99, confidence);
}

function candidateFields(table: string, columns: readonly SqliteColumn[]): CandidateField[] {
  const candidates: CandidateField[] = [];
  for (const column of columns) {
    for (const role of Object.keys(rolePatterns) as CandidateFieldRole[]) {
      const confidence = roleConfidence(role, column);
      if (confidence === 0) continue;
      candidates.push({
        role,
        table,
        column: column.name,
        confidence,
        reason: `${column.name} matches deterministic ${role} naming/type heuristics.`,
      });
    }
  }
  return candidates.toSorted(
    (left, right) =>
      right.confidence - left.confidence || left.column.localeCompare(right.column),
  );
}

function tableColumns(database: DatabaseSync, name: string): SqliteColumn[] {
  const rows = database
    .prepare(`PRAGMA table_info(${quoteIdentifier(name)})`)
    .all() as SqliteRow[];
  return rows.map((row) => ({
    name: stringValue(row.name),
    declaredType: stringValue(row.type),
    nullable: numberValue(row.notnull) === 0,
    defaultValuePresent: row.dflt_value !== null,
    primaryKeyPosition: numberValue(row.pk),
  }));
}

function tableForeignKeys(database: DatabaseSync, name: string): SqliteForeignKey[] {
  const rows = database
    .prepare(`PRAGMA foreign_key_list(${quoteIdentifier(name)})`)
    .all() as SqliteRow[];
  return rows.map((row) => ({
    id: numberValue(row.id),
    sequence: numberValue(row.seq),
    targetTable: stringValue(row.table),
    fromColumn: stringValue(row.from),
    toColumn: row.to === null ? null : stringValue(row.to),
    onUpdate: stringValue(row.on_update),
    onDelete: stringValue(row.on_delete),
  }));
}

function tableIndexes(database: DatabaseSync, name: string): SqliteIndex[] {
  const rows = database
    .prepare(`PRAGMA index_list(${quoteIdentifier(name)})`)
    .all() as SqliteRow[];
  return rows.map((row) => {
    const indexName = stringValue(row.name);
    const columns = database
      .prepare(`PRAGMA index_info(${quoteIdentifier(indexName)})`)
      .all()
      .map((entry) => stringValue((entry as SqliteRow).name));
    return {
      name: indexName,
      unique: numberValue(row.unique) === 1,
      origin: stringValue(row.origin),
      partial: numberValue(row.partial) === 1,
      columns,
    };
  });
}

function safeDatabaseError(cause: unknown): string {
  const message = cause instanceof Error ? cause.message : String(cause);
  if (/encrypted|not a database|file is not a database/iu.test(message))
    return 'Database is encrypted, protected, or not a supported SQLite database; no bypass was attempted.';
  return `SQLite metadata is unavailable: ${message.replace(/[\r\n]+/gu, ' ').slice(0, 300)}`;
}

function reportObject(database: DatabaseSync, row: SqliteRow): SqliteObject {
  const name = stringValue(row.name);
  const type = stringValue(row.type) === 'view' ? 'view' : 'table';
  const columns = tableColumns(database, name);
  let rowCount: number | null;
  try {
    const countRow = database
      .prepare(`SELECT COUNT(*) AS count FROM ${quoteIdentifier(name)}`)
      .get() as SqliteRow | undefined;
    rowCount = countRow === undefined ? null : numberValue(countRow.count);
  } catch {
    rowCount = null;
  }
  const roles = new Set(candidateFields(name, columns).map((candidate) => candidate.role));
  return {
    name,
    type,
    rowCount,
    columns,
    foreignKeys: type === 'table' ? tableForeignKeys(database, name) : [],
    indexes: type === 'table' ? tableIndexes(database, name) : [],
    candidateRoles: [...roles].toSorted(),
  };
}

export function inspectSqliteDatabase(file: ScannedFile): SqliteDatabaseReport {
  let database: DatabaseSync | null = null;
  try {
    database = openReadOnlyDatabase(file.absolutePath);
    let quickCheck: SqliteDatabaseReport['quickCheck'] = 'unavailable';
    let checkDetails: string[] = [];
    const partialFailures: string[] = [];
    try {
      const checkRows = database.prepare('PRAGMA quick_check').all() as SqliteRow[];
      checkDetails = checkRows
        .map((row) => stringValue(Object.values(row)[0]))
        .filter(Boolean)
        .slice(0, 50);
      quickCheck = checkDetails.length === 1 && checkDetails[0] === 'ok' ? 'ok' : 'failed';
    } catch (cause) {
      partialFailures.push(`integrity check: ${safeDatabaseError(cause)}`);
    }
    const objectRows = database
      .prepare(
        "SELECT type, name FROM sqlite_schema WHERE type IN ('table', 'view') AND name NOT LIKE 'sqlite_%' ORDER BY type, name",
      )
      .all() as SqliteRow[];
    const objects = objectRows.flatMap((row) => {
      try {
        return [reportObject(database!, row)];
      } catch (cause) {
        partialFailures.push(`object ${stringValue(row.name)}: ${safeDatabaseError(cause)}`);
        return [];
      }
    });
    const fields = objects.flatMap((object) => candidateFields(object.name, object.columns));
    const tablesWith = (roles: readonly CandidateFieldRole[]) =>
      objects
        .filter((object) => roles.some((role) => object.candidateRoles.includes(role)))
        .map((object) => object.name);
    return {
      relativePath: file.relativePath,
      absolutePath: file.absolutePath,
      quickCheck,
      quickCheckDetails: checkDetails,
      objects,
      candidateFields: fields,
      candidateQuestionTables: objects
        .filter(
          (object) =>
            object.candidateRoles.includes('question-id') &&
            object.candidateRoles.includes('stem'),
        )
        .map((object) => object.name),
      candidateContentTables: tablesWith(['stem', 'explanation', 'options', 'correct-answer']),
      candidateMediaTables: tablesWith(['media-reference']),
      unavailableReason:
        partialFailures.length === 0
          ? null
          : `Partial metadata only; ${partialFailures.join('; ').slice(0, 1_000)}`,
    };
  } catch (cause) {
    return {
      relativePath: file.relativePath,
      absolutePath: file.absolutePath,
      quickCheck: 'unavailable',
      quickCheckDetails: [],
      objects: [],
      candidateFields: [],
      candidateQuestionTables: [],
      candidateContentTables: [],
      candidateMediaTables: [],
      unavailableReason: safeDatabaseError(cause),
    };
  } finally {
    database?.close();
  }
}

export function prepareRows(
  database: DatabaseSync,
  sql: string,
  ...parameters: (string | number | bigint | null)[]
): IterableIterator<SqliteRow> {
  return database.prepare(sql).iterate(...parameters) as IterableIterator<SqliteRow>;
}

export function statement(database: DatabaseSync, sql: string): StatementSync {
  return database.prepare(sql);
}

export type { SqliteRow, SqliteValue };
