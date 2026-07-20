import { resolve } from 'node:path';
import { probeLocalPackage, readMappingProfile, runLocalExport, runLocalPilot } from './pipeline';

function argumentsMap(values: readonly string[]): Map<string, string> {
  const result = new Map<string, string>();
  for (let index = 0; index < values.length; index += 1) {
    const key = values[index];
    if (key === undefined || !key.startsWith('--')) continue;
    const value = values[index + 1];
    if (value === undefined || value.startsWith('--')) throw new Error(`Missing value for ${key}.`);
    result.set(key.slice(2), value);
    index += 1;
  }
  return result;
}

function required(argumentsByName: ReadonlyMap<string, string>, name: string): string {
  const value = argumentsByName.get(name);
  if (value === undefined || value.trim().length === 0) throw new Error(`--${name} is required.`);
  return resolve(value);
}

async function main(): Promise<void> {
  const [command, ...values] = process.argv.slice(2);
  const options = argumentsMap(values);
  if (command === 'probe') {
    const source = required(options, 'source');
    const output = required(options, 'output');
    const report = await probeLocalPackage(source, output);
    process.stdout.write(
      `${JSON.stringify({
        command: 'local:probe',
        output,
        totals: report.totals,
        databases: report.databases.map((database) => ({
          path: database.relativePath,
          quickCheck: database.quickCheck,
          objects: database.objects.length,
        })),
        mappingCandidates: report.mappingCandidates.map((candidate) => ({
          id: candidate.id,
          databasePath: candidate.databasePath,
          questionTable: candidate.questionTable,
          confidence: candidate.confidence,
          approvalRequired: true,
        })),
        unresolvedDecisions: report.unresolvedDecisions,
        contentSampled: false,
      }, null, 2)}\n`,
    );
    return;
  }
  if (command === 'pilot') {
    const profile = await readMappingProfile(required(options, 'mapping'));
    const output = required(options, 'output');
    const result = await runLocalPilot(profile, output);
    process.stdout.write(
      `${JSON.stringify({
        command: 'local:pilot',
        output,
        attempted: result.metrics.attempted,
        complete: result.metrics.complete,
        accepted: result.metrics.accepted,
        reasons: result.metrics.reasons,
        reviewPackage: result.reviewPackagePath,
      }, null, 2)}\n`,
    );
    return;
  }
  if (command === 'export') {
    const profile = await readMappingProfile(required(options, 'mapping'));
    const output = required(options, 'output');
    const result = await runLocalExport({
      profile,
      outputDirectory: output,
      pilotMetricsPath: required(options, 'pilot-metrics'),
    });
    process.stdout.write(
      `${JSON.stringify({
        command: 'local:export',
        output,
        accepted: result.accepted,
        needsReview: result.needsReview,
        failed: result.failed,
        resumed: result.resumed,
        files: result.files,
      }, null, 2)}\n`,
    );
    return;
  }
  throw new Error('Expected command: probe, pilot, or export.');
}

void main().catch((cause: unknown) => {
  const message = cause instanceof Error ? cause.message : String(cause);
  process.stderr.write(`${JSON.stringify({ status: 'failed', message })}\n`);
  process.exitCode = 1;
});
