import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { writeJsonlAtomic } from '@stepwise/checkpointing';
import { createValidationReport, renderValidationReportHtml } from '@stepwise/reporting';
import type { NormalizedQuestion } from '@stepwise/schemas';

export type FailureExportRecord = {
  questionId: string | null;
  code: string;
  message: string;
  evidencePaths: string[];
  timestamp: string;
};

export type ExportInput = {
  projectId: string;
  projectName: string;
  destination: string;
  records: readonly NormalizedQuestion[];
  failures: readonly FailureExportRecord[];
  auditEvents: readonly Record<string, unknown>[];
  includeStagingPackage?: boolean;
};

export type ExportResult = { files: string[]; stagingPackage: string | null };

export type StagingAdapter = {
  readonly enabled: boolean;
  prepare(destination: string, manifest: Record<string, unknown>): Promise<string>;
};

export class DisabledStagingAdapter implements StagingAdapter {
  readonly enabled = false;
  async prepare(): Promise<string> {
    throw new Error(
      'Staging package generation is disabled. Direct production import is not supported.',
    );
  }
}

export class FixtureStagingAdapter implements StagingAdapter {
  readonly enabled = true;
  async prepare(destination: string, manifest: Record<string, unknown>): Promise<string> {
    const packageDirectory = join(destination, 'staging-import-package');
    await mkdir(packageDirectory, { recursive: true });
    await writeFile(
      join(packageDirectory, 'manifest.json'),
      `${JSON.stringify({ ...manifest, target: 'staging-only', productionImport: false }, null, 2)}\n`,
      'utf8',
    );
    return packageDirectory;
  }
}

export async function exportProject(
  input: ExportInput,
  stagingAdapter: StagingAdapter = new DisabledStagingAdapter(),
): Promise<ExportResult> {
  const outputDirectory = join(input.destination, 'output');
  const reportsDirectory = join(input.destination, 'reports');
  await Promise.all([
    mkdir(join(outputDirectory, 'media'), { recursive: true }),
    mkdir(reportsDirectory, { recursive: true }),
  ]);
  const valid = input.records.filter((record) => record.validation.status === 'valid');
  const needsReview = input.records.filter(
    (record) => record.validation.status === 'needs-review',
  );
  const report = createValidationReport(input.records);
  const files = [
    join(outputDirectory, 'questions.jsonl'),
    join(outputDirectory, 'needs-review.jsonl'),
    join(outputDirectory, 'failures.jsonl'),
    join(reportsDirectory, 'validation-report.json'),
    join(reportsDirectory, 'validation-report.html'),
    join(reportsDirectory, 'extraction-summary.json'),
    join(reportsDirectory, 'audit-log.jsonl'),
  ];
  await Promise.all([
    writeJsonlAtomic(files[0]!, valid),
    writeJsonlAtomic(files[1]!, needsReview),
    writeJsonlAtomic(files[2]!, input.failures),
    writeFile(files[3]!, `${JSON.stringify(report, null, 2)}\n`, 'utf8'),
    writeFile(files[4]!, renderValidationReportHtml(report), 'utf8'),
    writeFile(
      files[5]!,
      `${JSON.stringify({ projectId: input.projectId, projectName: input.projectName, exportedAt: new Date().toISOString(), ...report.totals }, null, 2)}\n`,
      'utf8',
    ),
    writeJsonlAtomic(files[6]!, input.auditEvents),
  ]);
  let stagingPackage: string | null = null;
  if (input.includeStagingPackage === true) {
    if (!stagingAdapter.enabled)
      throw new Error('Staging package generation has not been explicitly enabled.');
    stagingPackage = await stagingAdapter.prepare(input.destination, {
      projectId: input.projectId,
      projectName: input.projectName,
      questionsFile: 'output/questions.jsonl',
      recordCount: valid.length,
      generatedAt: new Date().toISOString(),
    });
  }
  return { files, stagingPackage };
}
