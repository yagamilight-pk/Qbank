import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { createSyntheticQuestion } from '@stepwise/test-fixtures';
import { validateQuestion } from '@stepwise/validation';
import { exportProject, FixtureStagingAdapter } from './index';

const roots: string[] = [];
afterEach(async () => {
  for (const root of roots.splice(0)) {
    if (!root.startsWith(join(tmpdir(), 'stepwise-export-')))
      throw new Error('Unsafe test cleanup path.');
    await rm(root, { recursive: true, force: true });
  }
});

describe('project export', () => {
  it('writes canonical groups, reports, audit JSONL, and staging-only manifest', async () => {
    const root = await mkdtemp(join(tmpdir(), 'stepwise-export-'));
    roots.push(root);
    const valid = validateQuestion(createSyntheticQuestion(1)).question;
    const review = validateQuestion(
      createSyntheticQuestion(2, { extractionMethod: 'ocr' }),
    ).question;
    const result = await exportProject(
      {
        projectId: crypto.randomUUID(),
        projectName: 'Synthetic',
        destination: root,
        records: [valid, review],
        failures: [],
        auditEvents: [{ type: 'test' }],
        includeStagingPackage: true,
      },
      new FixtureStagingAdapter(),
    );
    expect(result.files).toHaveLength(7);
    expect(result.stagingPackage).not.toBeNull();
    expect(await readFile(join(root, 'output', 'questions.jsonl'), 'utf8')).toContain(
      valid.source.questionId,
    );
    expect(await readFile(join(root, 'output', 'needs-review.jsonl'), 'utf8')).toContain(
      review.source.questionId,
    );
    expect(await readFile(join(root, 'reports', 'validation-report.html'), 'utf8')).toContain(
      'Validation report',
    );
    expect(
      JSON.parse(await readFile(join(root, 'staging-import-package', 'manifest.json'), 'utf8')),
    ).toMatchObject({ target: 'staging-only', productionImport: false });
  });
});
