import { mkdir, mkdtemp, readFile, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { approveMappingCandidate } from './mapping';
import { MediaIndex } from './media';
import {
  probeLocalPackage,
  runLocalExport,
  runLocalOneQuestion,
  runLocalPilot,
} from './pipeline';
import { scanLocalPackage } from './scanner';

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
      subject TEXT,
      topic TEXT,
      bank_id TEXT
    );
    CREATE INDEX questions_subject ON questions(subject);
  `);
  const insert = database.prepare(
    'INSERT INTO questions(question_id, stem_html, explanation_html, image_path, subject, topic, bank_id) VALUES (?, ?, ?, ?, ?, ?, ?)',
  );
  for (let index = 1; index <= 60; index += 1) {
    const mediaName = `figure-${index}`;
    insert.run(
      `Q-${String(index).padStart(3, '0')}`,
      `<p>Synthetic stem ${index} with deterministic content.</p>`,
      `<p>Synthetic explanation ${index} is deliberately long enough to pass the suspicious-length validation check without using real content.</p>`,
      mediaName,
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
  });

  it('marks numeric media suffixes ambiguous unless unique', async () => {
    const fixture = await createFixture();
    await writeFile(join(fixture.source, 'nbme-3-8', 'media-E', 'duplicate-1'), png);
    const files = await scanLocalPackage(fixture.source);
    const resolution = new MediaIndex(files).resolve('1');
    expect(resolution.status).toBe('ambiguous');
    expect(resolution.strategy).toBe('unique-numeric-suffix');
  });
});
