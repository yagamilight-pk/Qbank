import { err, ok, type Result } from '@stepwise/domain';
import type { AdbAdapter } from '@stepwise/adb';
import { ProcessRunner, type ManagedProcess } from '@stepwise/process-runner';

const safeAvdName = /^[A-Za-z0-9_. -]{1,100}$/u;

export class EmulatorAdapter {
  readonly #runner: ProcessRunner;
  readonly #adb: AdbAdapter;
  readonly #executable: string;
  #managed: ManagedProcess | null = null;

  constructor(runner: ProcessRunner, adb: AdbAdapter, executable = 'emulator') {
    this.#runner = runner;
    this.#adb = adb;
    this.#executable = executable;
  }

  async listAvds(): Promise<Result<string[]>> {
    const outcome = await this.#runner.run({
      id: `emulator-list-${Date.now()}`,
      executable: this.#executable,
      args: ['-list-avds'],
      timeoutMs: 15_000,
    });
    if (!outcome.ok) return outcome;
    if (outcome.value.exitCode !== 0) {
      return err({
        code: 'EMULATOR_LIST_FAILED',
        message: 'Could not list Android Virtual Devices.',
        technicalDetails: outcome.value.stderr,
        recoverable: true,
      });
    }
    return ok(
      outcome.value.stdout
        .split(/\r?\n/u)
        .map((line) => line.trim())
        .filter(Boolean),
    );
  }

  async start(
    avdName: string,
    options: { wipeDataConfirmed?: boolean } = {},
  ): Promise<Result<ManagedProcess>> {
    if (!safeAvdName.test(avdName) || avdName.startsWith('-')) {
      return err({ code: 'AVD_NAME_INVALID', message: 'Invalid AVD name.', recoverable: true });
    }
    if (this.#managed !== null) {
      return err({
        code: 'EMULATOR_ALREADY_MANAGED',
        message: 'A managed emulator is already running.',
        recoverable: true,
      });
    }
    const args = [`@${avdName}`, '-no-snapshot-save'];
    if (options.wipeDataConfirmed === true) args.push('-wipe-data');
    try {
      this.#managed = await this.#runner.startManaged({
        id: `emulator-${avdName}`,
        executable: this.#executable,
        args,
        maxOutputBytes: 2 * 1024 * 1024,
      });
      void this.#managed.completion.finally(() => {
        this.#managed = null;
      });
      return ok(this.#managed);
    } catch (cause) {
      return err({
        code: 'EMULATOR_START_FAILED',
        message: `Could not start AVD ${avdName}.`,
        technicalDetails: cause instanceof Error ? cause.message : String(cause),
        recoverable: true,
      });
    }
  }

  async waitForBoot(deviceId: string, timeoutMs = 180_000): Promise<Result<void>> {
    const deadline = Date.now() + timeoutMs;
    let delayMs = 500;
    while (Date.now() < deadline) {
      const booted = await this.#adb.getBootCompleted(deviceId);
      if (booted.ok && booted.value) return ok(undefined);
      await new Promise((resolve) => setTimeout(resolve, delayMs));
      delayMs = Math.min(5000, Math.round(delayMs * 1.5));
    }
    return err({
      code: 'EMULATOR_BOOT_TIMEOUT',
      message: `The emulator did not report boot completion within ${timeoutMs} ms.`,
      recoverable: true,
      remediation: 'Inspect emulator and ADB logs, then restart the managed AVD if needed.',
    });
  }

  async stop(): Promise<void> {
    await this.#managed?.stop();
    this.#managed = null;
  }
}
