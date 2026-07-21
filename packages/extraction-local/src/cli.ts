import { readdir } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import {
  defaultProbeOutput,
  probeLocalPackage,
  readMappingProfile,
  runLocalExport,
  runLocalPilot,
} from './pipeline';

type ParsedArguments = {
  options: Map<string, string>;
  positionals: string[];
};

function parseArguments(values: readonly string[]): ParsedArguments {
  const options = new Map<string, string>();
  const positionals: string[] = [];
  for (let index = 0; index < values.length; index += 1) {
    const value = values[index];
    if (value === undefined) continue;
    if (!value.startsWith('--')) {
      positionals.push(value);
      continue;
    }
    const separator = value.indexOf('=');
    if (separator > 2) {
      options.set(value.slice(2, separator), value.slice(separator + 1));
      continue;
    }
    const next = values[index + 1];
    if (next === undefined || next.startsWith('--'))
      throw new Error(`Missing value for ${value}.`);
    options.set(value.slice(2), next);
    index += 1;
  }
  return { options, positionals };
}

function pathOption(argumentsByName: ReadonlyMap<string, string>, name: string): string | null {
  const value = argumentsByName.get(name);
  return value === undefined || value.trim().length === 0 ? null : resolve(value);
}

function sourcePath(parsed: ParsedArguments): string {
  const source = pathOption(parsed.options, 'source') ?? parsed.positionals[0];
  if (source === undefined || source.trim().length === 0)
    throw new Error(
      'Provide the authorized copied source folder as the first argument or --source.',
    );
  return resolve(source);
}

function bankName(parsed: ParsedArguments): string {
  const bank = parsed.options.get('bank')?.trim();
  if (bank === undefined || bank.length === 0)
    throw new Error('--bank is required for pilot and export default paths.');
  if (bank === '.' || bank === '..' || /[\\/]/u.test(bank))
    throw new Error('--bank must be a folder-safe bank identifier, not a path.');
  return bank;
}

function bankOutputDirectory(source: string, bank: string): string {
  return join(dirname(defaultProbeOutput(source)), bank);
}

async function mappingPath(parsed: ParsedArguments, bankDirectory: string): Promise<string> {
  const explicit = pathOption(parsed.options, 'mapping');
  if (explicit !== null) return explicit;
  let names: string[] = [];
  try {
    names = (await readdir(bankDirectory)).filter((name) =>
      /^mapping-profile(?:-.+)?\.json$/u.test(name),
    );
  } catch {
    // The actionable error below deliberately avoids exposing source content.
  }
  if (names.length !== 1) {
    throw new Error(
      names.length === 0
        ? `No approved mapping profile was found in ${bankDirectory}. Review and approve a mapping in the desktop app, then pass it with --mapping or place one mapping-profile*.json file in this directory.`
        : `More than one mapping profile exists in ${bankDirectory}. Select the approved profile explicitly with --mapping.`,
    );
  }
  return join(bankDirectory, names[0]!);
}

async function main(): Promise<void> {
  const [command, ...values] = process.argv.slice(2);
  const parsed = parseArguments(values);
  if (command === 'probe') {
    const source = sourcePath(parsed);
    const output = pathOption(parsed.options, 'output') ?? defaultProbeOutput(source);
    const report = await probeLocalPackage(source, output);
    process.stdout.write(
      `${JSON.stringify(
        {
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
        },
        null,
        2,
      )}\n`,
    );
    return;
  }
  if (command === 'pilot') {
    const source = sourcePath(parsed);
    const bank = bankName(parsed);
    const bankDirectory = bankOutputDirectory(source, bank);
    const profile = await readMappingProfile(await mappingPath(parsed, bankDirectory));
    const output = pathOption(parsed.options, 'output') ?? join(bankDirectory, 'pilot');
    const result = await runLocalPilot(profile, output);
    process.stdout.write(
      `${JSON.stringify(
        {
          command: 'local:pilot',
          output,
          attempted: result.metrics.attempted,
          complete: result.metrics.complete,
          accepted: result.metrics.accepted,
          reasons: result.metrics.reasons,
          reviewPackage: result.reviewPackagePath,
        },
        null,
        2,
      )}\n`,
    );
    return;
  }
  if (command === 'export') {
    const source = sourcePath(parsed);
    const bank = bankName(parsed);
    const bankDirectory = bankOutputDirectory(source, bank);
    const profile = await readMappingProfile(await mappingPath(parsed, bankDirectory));
    const output = pathOption(parsed.options, 'output') ?? join(bankDirectory, 'export');
    const result = await runLocalExport({
      profile,
      outputDirectory: output,
      pilotMetricsPath:
        pathOption(parsed.options, 'pilot-metrics') ??
        join(bankDirectory, 'pilot', 'pilot-metrics.json'),
    });
    process.stdout.write(
      `${JSON.stringify(
        {
          command: 'local:export',
          output,
          status: result.status,
          accepted: result.accepted,
          needsReview: result.needsReview,
          failed: result.failed,
          resumed: result.resumed,
          files: result.files,
        },
        null,
        2,
      )}\n`,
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
