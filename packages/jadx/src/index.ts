import { isAbsolute } from 'node:path';
import { readFile, readdir, stat } from 'node:fs/promises';
import { join } from 'node:path';
import { err, ok, type Result } from '@stepwise/domain';
import { ProcessRunner } from '@stepwise/process-runner';

export type JadxMatch = { file: string; line: number; clue: string; preview: string };

export class JadxAdapter {
  readonly #runner: ProcessRunner;

  constructor(runner: ProcessRunner) {
    this.#runner = runner;
  }

  async decompile(
    apkPath: string,
    outputDirectory: string,
    confirmed: boolean,
  ): Promise<Result<string>> {
    if (!confirmed)
      return err({
        code: 'CONFIRMATION_REQUIRED',
        message: 'JADX decompilation requires confirmation.',
        recoverable: true,
      });
    if (
      !isAbsolute(apkPath) ||
      !apkPath.toLowerCase().endsWith('.apk') ||
      !isAbsolute(outputDirectory)
    ) {
      return err({
        code: 'JADX_PATH_INVALID',
        message: 'JADX paths must be absolute and the input must be an APK.',
        recoverable: true,
      });
    }
    const outcome = await this.#runner.run({
      id: `jadx-decompile-${Date.now()}`,
      executable: 'jadx',
      args: ['--output-dir', outputDirectory, apkPath],
      timeoutMs: 15 * 60_000,
      maxOutputBytes: 8 * 1024 * 1024,
    });
    if (!outcome.ok) return outcome;
    return outcome.value.exitCode === 0
      ? ok(outputDirectory)
      : err({
          code: 'JADX_FAILED',
          message: 'JADX reconnaissance failed.',
          technicalDetails: outcome.value.stderr,
          recoverable: true,
        });
  }

  async openGui(apkPath: string): Promise<Result<number>> {
    if (!isAbsolute(apkPath) || !apkPath.toLowerCase().endsWith('.apk')) {
      return err({
        code: 'JADX_PATH_INVALID',
        message: 'JADX input must be an absolute APK path.',
        recoverable: true,
      });
    }
    try {
      const process = await this.#runner.startManaged({
        id: `jadx-gui-${Date.now()}`,
        executable: 'jadx-gui',
        args: [apkPath],
        windowsHide: false,
      });
      return ok(process.pid);
    } catch (cause) {
      return err({
        code: 'JADX_GUI_FAILED',
        message: 'Could not open JADX GUI.',
        technicalDetails: cause instanceof Error ? cause.message : String(cause),
        recoverable: true,
      });
    }
  }

  async search(outputDirectory: string, clues: readonly string[]): Promise<JadxMatch[]> {
    const safeClues = clues.filter((clue) => /^[A-Za-z0-9_.:/-]{2,100}$/u.test(clue));
    const matches: JadxMatch[] = [];
    const visit = async (directory: string): Promise<void> => {
      for (const entry of await readdir(directory)) {
        const path = join(directory, entry);
        const metadata = await stat(path);
        if (metadata.isDirectory()) {
          await visit(path);
        } else if (
          metadata.size <= 2_000_000 &&
          /\.(java|kt|xml|json|smali|txt)$/iu.test(entry)
        ) {
          const lines = (await readFile(path, 'utf8')).split(/\r?\n/u);
          lines.forEach((line, index) => {
            for (const clue of safeClues) {
              if (line.toLocaleLowerCase('en-US').includes(clue.toLocaleLowerCase('en-US'))) {
                matches.push({
                  file: path,
                  line: index + 1,
                  clue,
                  preview: line.trim().slice(0, 300),
                });
              }
            }
          });
        }
        if (matches.length >= 500) return;
      }
    };
    await visit(outputDirectory);
    return matches;
  }
}
