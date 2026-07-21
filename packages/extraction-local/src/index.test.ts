import { appendFile, mkdir, mkdtemp, readFile, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { describe, expect, it } from 'vitest';
import {
  approveMappingCandidate,
  assertMappingDefinition,
  mappingDefinitionIssues,
} from './mapping';
import { MediaIndex } from './media';
import {
  probeLocalPackage,
  runLocalExport,
  runLocalOneQuestion,
  runLocalPilot,
} from './pipeline';
import { scanLocalPackage } from './scanner';
import { openReadOnlyDatabase } from './sqlite';

const png = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=',
  'base64',
);

async function createFixture(): Promise<{ root: string; source: string; output: string }> {
  const root = await mkdtemp(join(tmpdir(), 'stepwise-local-'));
  const source = join(root, 'source');
  const output = join(root, 'output');
  await mkdir(join(source, 'nbme-3-8', 'media-E'), { recursive: true });
  const databasePath = join(source, 'nbme-3-8', 'bank-data');
  const database = new DatabaseSync(databasePath);
  database.exec(`
    CREATE TABLE questions (
      question_id TEXT PRIMARY KEY,
      stem_html TEXT NOT NULL,
      explanation_html TEXT,
      image_path TEXT,
      options_json TEXT,
      correct_answer TEXT,
      subject TEXT,
      topic TEXT,
      bank_id TEXT
    );
    CREATE INDEX questions_subject ON questions(subject);
  `);
  const insert = database.prepare(
    'INSERT INTO questions(question_id, stem_html, explanation_html, image_path, options_json, correct_answer, subject, topic, bank_id) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
  );
  for (let index = 1; index <= 60; index += 1) {
    const mediaName = `figure-${index}`;
    insert.run(
      `Q-${String(index).padStart(3, '0')}`,
      `<p>Synthetic stem ${index} with deterministic content.</p>`,
      `<p>Synthetic explanation ${index} is deliberately long enough to pass the suspicious-length validation check without using real content.</p>`,
      mediaName,
      JSON.stringify([
        'Synthetic option A',
        'Synthetic option B',
        'Synthetic option C',
        'Synthetic option D',
      ]),
      'B',
      index % 2 === 0 ? 'Synthetic subject A' : 'Synthetic subject B',
      `Synthetic topic ${index % 5}`,
      'nbme-3-8',
    );
    await writeFile(join(source, 'nbme-3-8', 'media-E', mediaName), png);
  }
  database.close();
  await writeFile(join(source, 'manifest'), '{"fixture":true}\n', 'utf8');
  await writeFile(join(source, 'checksums.md5'), `${'a'.repeat(32)}  bank-data\n`, 'utf8');
  await writeFile(join(source, 'archive.bin'), Buffer.from([0x50, 0x4b, 0x03, 0x04]));
  await writeFile(join(source, 'protected.db'), 'not a sqlite database', 'utf8');
  return { root, source, output };
}

describe('deterministic local-package extraction', () => {
  it('detects signatures, reports schema metadata only, and keeps the source unchanged', async () => {
    const fixture = await createFixture();
    const databasePath = join(fixture.source, 'nbme-3-8', 'bank-data');
    const before = await stat(databasePath);
    const report = await probeLocalPackage(fixture.source, join(fixture.output, 'probe'));
    const after = await stat(databasePath);

    expect(report.totals.sqlite).toBe(1);
    expect(report.totals.media).toBe(60);
    expect(report.totals.archives).toBe(1);
    expect(report.totals.json).toBe(1);
    expect(report.totals.checksums).toBe(1);
    expect(report.totals.unsupportedStores).toBe(1);
    expect(report.databases[0]?.quickCheck).toBe('ok');
    expect(report.databases[0]?.objects[0]?.columns.map((column) => column.name)).toContain(
      'stem_html',
    );
    expect(report.mappingCandidates.length).toBeGreaterThan(0);
    expect(JSON.stringify(report)).not.toContain('Synthetic stem');
    expect(report.contentSampled).toBe(false);
    expect(after.mtimeMs).toBe(before.mtimeMs);
    expect(after.size).toBe(before.size);
    const scannedDatabase = report.files.find((file) =>
      file.relativePath.endsWith('bank-data'),
    );
    expect(scannedDatabase).toBeDefined();
    if (scannedDatabase === undefined) throw new Error('Expected scanned fixture database.');
    const readOnly = openReadOnlyDatabase(scannedDatabase.absolutePath);
    expect(() => readOnly.exec('DELETE FROM questions')).toThrow();
    readOnly.close();
  });

  it('keeps usable schema metadata when one schema object cannot be inspected', async () => {
    const fixture = await createFixture();
    const databasePath = join(fixture.source, 'nbme-3-8', 'bank-data');
    const database = new DatabaseSync(databasePath);
    database.exec(
      'CREATE VIEW unavailable_optional_view AS SELECT * FROM unavailable_optional_source',
    );
    database.close();

    const report = await probeLocalPackage(fixture.source, join(fixture.output, 'probe'));
    const bank = report.databases.find((entry) => entry.relativePath.endsWith('bank-data'));

    expect(bank?.objects.some((object) => object.name === 'questions')).toBe(true);
    expect(bank?.objects.some((object) => object.name === 'unavailable_optional_view')).toBe(
      false,
    );
    expect(bank?.unavailableReason).toContain('unavailable_optional_source');
    expect(report.mappingCandidates.length).toBeGreaterThan(0);
  });

  it('requires explicit mapping approval and completes the synthetic gated pipeline', async () => {
    const fixture = await createFixture();
    const report = await probeLocalPackage(fixture.source, join(fixture.output, 'probe'));
    const candidate = report.mappingCandidates[0];
    expect(candidate).toBeDefined();
    if (candidate === undefined) throw new Error('Expected a mapping candidate.');
    const profile = approveMappingCandidate({
      sourceRoot: fixture.source,
      candidate,
      provider: 'Synthetic provider',
      bank: 'Synthetic bank',
      approvedBy: 'unit-test',
      ambiguityDecisions: candidate.ambiguityReasons.map((decision) => ({
        decision,
        resolvedBy: 'The synthetic fixture defines the intended column explicitly.',
      })),
    });
    const one = await runLocalOneQuestion(profile, join(fixture.output, 'one'));
    expect(one.record.source.questionId).toBe('Q-001');
    expect(one.record.content.stemHtml).toContain('Synthetic stem 1');
    expect(one.record.content.stemText).toContain('Synthetic stem 1');
    expect(one.record.media[0]?.status).toBe('available');
    expect(one.record.options).toHaveLength(4);
    expect(one.record.options.filter((option) => option.isCorrect)).toHaveLength(1);

    const pilot = await runLocalPilot(profile, join(fixture.output, 'pilot'));
    expect(pilot.metrics.attempted).toBe(50);
    expect(pilot.metrics.complete).toBe(50);
    expect(pilot.metrics.accepted).toBe(true);
    const exported = await runLocalExport({
      profile,
      outputDirectory: join(fixture.output, 'export'),
      pilotMetricsPath: pilot.metricsPath,
    });
    expect(exported.accepted).toBe(60);
    expect(exported.needsReview).toBe(0);
    expect(exported.failed).toBe(0);
    const jsonl = await readFile(join(fixture.output, 'export', 'questions.jsonl'), 'utf8');
    expect(jsonl.trim().split(/\r?\n/u)).toHaveLength(60);
    expect(await readFile(join(fixture.output, 'export', 'provenance.json'), 'utf8')).toContain(
      '"sourceReadOnly": true',
    );

    await appendFile(join(fixture.output, 'export', 'questions.jsonl'), '{"torn":', 'utf8');
    const resumed = await runLocalExport({
      profile,
      outputDirectory: join(fixture.output, 'export'),
      pilotMetricsPath: pilot.metricsPath,
    });
    expect(resumed.resumed).toBe(true);
    expect(resumed.accepted).toBe(60);
    expect(resumed.status).toBe('completed');
    const recovered = await readFile(join(fixture.output, 'export', 'questions.jsonl'), 'utf8');
    expect(recovered.trim().split(/\r?\n/u)).toHaveLength(60);
  }, 15_000);

  it('marks numeric media suffixes ambiguous unless unique', async () => {
    const fixture = await createFixture();
    await writeFile(join(fixture.source, 'nbme-3-8', 'media-E', 'duplicate-1'), png);
    const files = await scanLocalPackage(fixture.source);
    const resolution = new MediaIndex(files).resolve('1');
    expect(resolution.status).toBe('ambiguous');
    expect(resolution.strategy).toBe('unique-numeric-suffix');
  });

  it('maps legacy Questions and Answers tables with an explicitly approved inferred join', async () => {
    const fixture = await createFixture();
    const databasePath = join(fixture.source, 'nbme-3-8', 'legacy-data');
    const database = new DatabaseSync(databasePath);
    database.exec(`
      CREATE TABLE Questions (
        id INTEGER PRIMARY KEY,
        question TEXT,
        explanation TEXT,
        corrAns INTEGER,
        subId INTEGER,
        sysId INTEGER
      );
      CREATE TABLE Answers (
        id INTEGER PRIMARY KEY,
        qId INTEGER,
        answerId INTEGER,
        answerText TEXT
      );
      INSERT INTO Questions(id, question, explanation, corrAns, subId, sysId)
      VALUES (1, 'Legacy synthetic stem with sufficient deterministic content.',
        'Legacy synthetic explanation with sufficient deterministic detail for validation.',
        2, 10, 20);
      INSERT INTO Answers(id, qId, answerId, answerText) VALUES
        (1, 1, 1, 'Legacy option A'),
        (2, 1, 2, 'Legacy option B'),
        (3, 1, 3, 'Legacy option C'),
        (4, 1, 4, 'Legacy option D');
    `);
    database.close();

    const report = await probeLocalPackage(
      fixture.source,
      join(fixture.output, 'legacy-probe'),
    );
    const candidate = report.mappingCandidates.find(
      (entry) => entry.databasePath === 'nbme-3-8/legacy-data',
    );
    expect(candidate).toBeDefined();
    if (candidate === undefined) throw new Error('Expected legacy mapping candidate.');
    expect(candidate.proposedMapping.question.inlineCorrectAnswerColumn).toBe('corrAns');
    expect(candidate.proposedMapping.question.subjectColumn).toBe('subId');
    expect(candidate.proposedMapping.question.systemColumn).toBe('sysId');
    expect(candidate.proposedMapping.options).toMatchObject({
      table: 'Answers',
      questionIdColumn: 'qId',
      labelColumn: 'answerId',
      textColumn: 'answerText',
      correctColumn: null,
    });
    expect(candidate.ambiguityReasons).toContain(
      'Related table Answers uses inferred join Answers.qId → Questions; the database declares no foreign key.',
    );

    const profile = approveMappingCandidate({
      sourceRoot: fixture.source,
      candidate,
      provider: 'Synthetic provider',
      bank: 'Synthetic legacy bank',
      approvedBy: 'unit-test',
      ambiguityDecisions: candidate.ambiguityReasons.map((decision) => ({
        decision,
        resolvedBy: 'The fixture schema explicitly defines qId as the question identifier.',
      })),
    });
    const one = await runLocalOneQuestion(profile, join(fixture.output, 'legacy-one'));
    expect(one.record.options).toHaveLength(4);
    expect(one.record.options.map((option) => option.isCorrect)).toEqual([
      false,
      true,
      false,
      false,
    ]);
    expect(one.record.validation.status).not.toBe('invalid');
  });

  it('resolves media by exact path, filename, stem, and a unique numeric suffix', async () => {
    const fixture = await createFixture();
    const files = await scanLocalPackage(fixture.source);
    const media = new MediaIndex(files);
    expect(media.resolve('nbme-3-8/media-E/figure-12').strategy).toBe('exact-path');
    expect(media.resolve('figure-12').strategy).toBe('exact-filename');
    expect(media.resolve('figure-12.png').strategy).toBe('filename-without-extension');
    expect(media.resolve('12').strategy).toBe('unique-numeric-suffix');
  });

  it('detects foreign-key related explanations, options, and one-to-many media', async () => {
    const fixture = await createFixture();
    const databasePath = join(fixture.source, 'nbme-3-8', 'bank-data');
    const database = new DatabaseSync(databasePath);
    database.exec(`
      CREATE TABLE related_explanations (
        id INTEGER PRIMARY KEY,
        question_id TEXT NOT NULL REFERENCES questions(question_id),
        explanation_html TEXT NOT NULL,
        sort_order INTEGER NOT NULL
      );
      CREATE TABLE related_options (
        id INTEGER PRIMARY KEY,
        question_id TEXT NOT NULL REFERENCES questions(question_id),
        option_label TEXT NOT NULL,
        option_text TEXT NOT NULL,
        is_correct INTEGER NOT NULL,
        explanation_text TEXT,
        sort_order INTEGER NOT NULL
      );
      CREATE TABLE related_media (
        id INTEGER PRIMARY KEY,
        question_id TEXT NOT NULL REFERENCES questions(question_id),
        media_id TEXT NOT NULL,
        image_file TEXT NOT NULL,
        sort_order INTEGER NOT NULL
      );
    `);
    database
      .prepare(
        'INSERT INTO related_explanations(question_id, explanation_html, sort_order) VALUES (?, ?, ?)',
      )
      .run(
        'Q-001',
        '<p>Related explanation segment with sufficient synthetic detail for deterministic validation.</p>',
        1,
      );
    const optionInsert = database.prepare(
      'INSERT INTO related_options(question_id, option_label, option_text, is_correct, explanation_text, sort_order) VALUES (?, ?, ?, ?, ?, ?)',
    );
    for (const [index, label] of ['A', 'B', 'C', 'D'].entries())
      optionInsert.run(
        'Q-001',
        label,
        `Related option ${label}`,
        index === 2 ? 1 : 0,
        `Why ${label}`,
        index,
      );
    database
      .prepare(
        'INSERT INTO related_media(question_id, media_id, image_file, sort_order) VALUES (?, ?, ?, ?)',
      )
      .run('Q-001', 'media-one', 'figure-1', 1);
    database.close();

    const report = await probeLocalPackage(
      fixture.source,
      join(fixture.output, 'relational-probe'),
    );
    const candidate = report.mappingCandidates[0];
    expect(candidate).toBeDefined();
    if (candidate === undefined) throw new Error('Expected relational mapping candidate.');
    expect(candidate.proposedMapping.explanations.map((mapping) => mapping.table)).toContain(
      'related_explanations',
    );
    expect(candidate.proposedMapping.options?.table).toBe('related_options');
    expect(candidate.proposedMapping.media.map((mapping) => mapping.table)).toContain(
      'related_media',
    );
    const profile = approveMappingCandidate({
      sourceRoot: fixture.source,
      candidate,
      provider: 'Synthetic provider',
      bank: 'Synthetic bank',
      approvedBy: 'unit-test',
      mapping: {
        ...candidate.proposedMapping,
        question: {
          ...candidate.proposedMapping.question,
          inlineOptionsColumn: null,
          inlineCorrectAnswerColumn: null,
          mediaReferenceColumns: [],
        },
      },
      ambiguityDecisions: candidate.ambiguityReasons.map((decision) => ({
        decision,
        resolvedBy: 'The relational fixture explicitly declares the intended foreign keys.',
      })),
    });
    const one = await runLocalOneQuestion(profile, join(fixture.output, 'relational-one'));
    expect(one.record.options).toHaveLength(4);
    expect(one.record.options[2]?.isCorrect).toBe(true);
    expect(one.record.content.explanationText).toContain('Related explanation segment');
    expect(one.record.media[0]?.id).toBe('media-one');
  });

  it('rejects unresolved or nonexistent mapping decisions', async () => {
    const fixture = await createFixture();
    const report = await probeLocalPackage(
      fixture.source,
      join(fixture.output, 'mapping-probe'),
    );
    const candidate = report.mappingCandidates[0];
    const database = report.databases[0];
    expect(candidate).toBeDefined();
    expect(database).toBeDefined();
    if (candidate === undefined || database === undefined)
      throw new Error('Expected mapping fixture.');
    const broken = {
      ...candidate.proposedMapping,
      question: { ...candidate.proposedMapping.question, idColumn: 'missing_column' },
    };
    expect(mappingDefinitionIssues(database, broken)).toContain(
      'Question column questions.missing_column does not exist.',
    );
    expect(() => assertMappingDefinition(database, broken)).toThrow(/missing_column/u);
    const unresolved = approveMappingCandidate({
      sourceRoot: fixture.source,
      candidate: { ...candidate, ambiguityReasons: ['Choose the intended join.'] },
      provider: 'Synthetic provider',
      bank: 'Synthetic bank',
      approvedBy: 'unit-test',
    });
    await expect(
      runLocalOneQuestion(unresolved, join(fixture.output, 'locked')),
    ).rejects.toThrow(/unresolved/u);
  });
});
