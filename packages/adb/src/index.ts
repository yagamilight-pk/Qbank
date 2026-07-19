import { isAbsolute } from 'node:path';
import { err, ok, type Result } from '@stepwise/domain';
import { ProcessRunner } from '@stepwise/process-runner';

type ProcessExecutor = Pick<ProcessRunner, 'run'>;

export type AdbDevice = {
  id: string;
  state: 'device' | 'offline' | 'unauthorized' | 'unknown';
  model: string | null;
  product: string | null;
  transportId: string | null;
};

const safeAndroidIdentifier = /^[A-Za-z0-9._:-]+$/u;
const safePackage = /^[A-Za-z][A-Za-z0-9_]*(?:\.[A-Za-z0-9_]+)+$/u;

function requireSafeIdentifier(value: string, label: string): void {
  if (!safeAndroidIdentifier.test(value)) throw new Error(`Invalid ${label}.`);
}

function requirePackage(value: string): void {
  if (!safePackage.test(value)) throw new Error('Invalid Android package name.');
}

export function parseAdbDevices(output: string): AdbDevice[] {
  return output
    .split(/\r?\n/u)
    .slice(1)
    .map((line) => line.trim())
    .filter(Boolean)
    .map((line) => {
      const fields = line.split(/\s+/u);
      const id = fields[0] ?? '';
      const rawState = fields[1] ?? 'unknown';
      const attributes = new Map(
        fields.slice(2).flatMap((field) => {
          const separator = field.indexOf(':');
          return separator === -1
            ? []
            : [[field.slice(0, separator), field.slice(separator + 1)]];
        }),
      );
      const state: AdbDevice['state'] = ['device', 'offline', 'unauthorized'].includes(rawState)
        ? (rawState as AdbDevice['state'])
        : 'unknown';
      return {
        id,
        state,
        model: attributes.get('model') ?? null,
        product: attributes.get('product') ?? null,
        transportId: attributes.get('transport_id') ?? null,
      };
    });
}

export class AdbAdapter {
  readonly #runner: ProcessExecutor;
  readonly #executable: string;

  constructor(runner: ProcessExecutor, executable = 'adb') {
    this.#runner = runner;
    this.#executable = executable;
  }

  async #run(id: string, args: string[], timeoutMs = 30_000): Promise<Result<string>> {
    const outcome = await this.#runner.run({
      id: `adb-${id}-${Date.now()}`,
      executable: this.#executable,
      args,
      timeoutMs,
      maxOutputBytes: 2 * 1024 * 1024,
    });
    if (!outcome.ok) return outcome;
    if (outcome.value.exitCode !== 0 || outcome.value.timedOut) {
      return err({
        code: 'ADB_COMMAND_FAILED',
        message: `ADB operation ${id} failed.`,
        technicalDetails: outcome.value.stderr || outcome.value.stdout,
        recoverable: true,
        remediation: 'Check the connected device state and retry the operation.',
      });
    }
    return ok(outcome.value.stdout.trim());
  }

  async listDevices(): Promise<Result<AdbDevice[]>> {
    const output = await this.#run('devices', ['devices', '-l']);
    return output.ok ? ok(parseAdbDevices(output.value)) : output;
  }

  async restartServer(): Promise<Result<void>> {
    const stop = await this.#run('kill-server', ['kill-server']);
    if (!stop.ok) return stop;
    const start = await this.#run('start-server', ['start-server']);
    return start.ok ? ok(undefined) : start;
  }

  async installApk(
    deviceId: string,
    apkPath: string,
    confirmed: boolean,
  ): Promise<Result<string>> {
    requireSafeIdentifier(deviceId, 'device ID');
    if (!confirmed) {
      return err({
        code: 'CONFIRMATION_REQUIRED',
        message: 'APK installation requires explicit operator confirmation.',
        recoverable: true,
      });
    }
    if (!isAbsolute(apkPath) || !apkPath.toLowerCase().endsWith('.apk')) {
      return err({
        code: 'APK_PATH_INVALID',
        message: 'APK path must be an absolute .apk file path.',
        recoverable: true,
      });
    }
    return await this.#run('install', ['-s', deviceId, 'install', '-r', apkPath], 120_000);
  }

  async findPackages(deviceId: string, searchTerm: string): Promise<Result<string[]>> {
    requireSafeIdentifier(deviceId, 'device ID');
    if (!/^[A-Za-z0-9._-]{1,80}$/u.test(searchTerm))
      throw new Error('Invalid package search term.');
    const output = await this.#run('packages', [
      '-s',
      deviceId,
      'shell',
      'pm',
      'list',
      'packages',
    ]);
    if (!output.ok) return output;
    const term = searchTerm.toLocaleLowerCase('en-US');
    return ok(
      output.value
        .split(/\r?\n/u)
        .map((line) => line.replace(/^package:/u, '').trim())
        .filter((name) => name.toLocaleLowerCase('en-US').includes(term)),
    );
  }

  async resolveLaunchActivity(deviceId: string, packageName: string): Promise<Result<string>> {
    requireSafeIdentifier(deviceId, 'device ID');
    requirePackage(packageName);
    return await this.#run('resolve-activity', [
      '-s',
      deviceId,
      'shell',
      'cmd',
      'package',
      'resolve-activity',
      '--brief',
      packageName,
    ]);
  }

  async launch(
    deviceId: string,
    packageName: string,
    activity: string,
  ): Promise<Result<string>> {
    requireSafeIdentifier(deviceId, 'device ID');
    requirePackage(packageName);
    if (!/^[A-Za-z0-9_.$/]+$/u.test(activity)) throw new Error('Invalid launch activity.');
    return await this.#run('launch', [
      '-s',
      deviceId,
      'shell',
      'am',
      'start',
      '-n',
      `${packageName}/${activity}`,
    ]);
  }

  async stop(deviceId: string, packageName: string): Promise<Result<void>> {
    requireSafeIdentifier(deviceId, 'device ID');
    requirePackage(packageName);
    const outcome = await this.#run('force-stop', [
      '-s',
      deviceId,
      'shell',
      'am',
      'force-stop',
      packageName,
    ]);
    return outcome.ok ? ok(undefined) : outcome;
  }

  async restart(
    deviceId: string,
    packageName: string,
    activity: string,
  ): Promise<Result<string>> {
    const stopped = await this.stop(deviceId, packageName);
    if (!stopped.ok) return stopped;
    return await this.launch(deviceId, packageName, activity);
  }

  async captureScreenshot(deviceId: string, localPath: string): Promise<Result<string>> {
    requireSafeIdentifier(deviceId, 'device ID');
    if (!isAbsolute(localPath)) throw new Error('Screenshot destination must be absolute.');
    const remotePath = `/sdcard/stepwise-${Date.now()}.png`;
    const capture = await this.#run('screenshot', [
      '-s',
      deviceId,
      'shell',
      'screencap',
      '-p',
      remotePath,
    ]);
    if (!capture.ok) return capture;
    const pulled = await this.#run('pull-screenshot', [
      '-s',
      deviceId,
      'pull',
      remotePath,
      localPath,
    ]);
    await this.#run('cleanup-screenshot', ['-s', deviceId, 'shell', 'rm', remotePath]);
    return pulled.ok ? ok(localPath) : pulled;
  }

  async captureHierarchy(deviceId: string, localPath: string): Promise<Result<string>> {
    requireSafeIdentifier(deviceId, 'device ID');
    if (!isAbsolute(localPath)) throw new Error('Hierarchy destination must be absolute.');
    const remotePath = `/sdcard/stepwise-window-${Date.now()}.xml`;
    const captured = await this.#run('hierarchy', [
      '-s',
      deviceId,
      'shell',
      'uiautomator',
      'dump',
      remotePath,
    ]);
    if (!captured.ok) return captured;
    const pulled = await this.#run('pull-hierarchy', [
      '-s',
      deviceId,
      'pull',
      remotePath,
      localPath,
    ]);
    await this.#run('cleanup-hierarchy', ['-s', deviceId, 'shell', 'rm', remotePath]);
    return pulled.ok ? ok(localPath) : pulled;
  }

  async pullExternalEvidence(
    deviceId: string,
    packageName: string,
    remotePath: string,
    localPath: string,
  ): Promise<Result<string>> {
    requireSafeIdentifier(deviceId, 'device ID');
    requirePackage(packageName);
    const permittedRoot = `/sdcard/Android/data/${packageName}/`;
    if (!remotePath.startsWith(permittedRoot) || remotePath.includes('..')) {
      return err({
        code: 'ADB_PATH_OUT_OF_SCOPE',
        message: 'Only the selected package external-storage directory may be pulled.',
        recoverable: false,
      });
    }
    if (!isAbsolute(localPath)) throw new Error('Evidence destination must be absolute.');
    const outcome = await this.#run('pull-evidence', [
      '-s',
      deviceId,
      'pull',
      remotePath,
      localPath,
    ]);
    return outcome.ok ? ok(localPath) : outcome;
  }

  async checkRunAs(deviceId: string, packageName: string): Promise<Result<boolean>> {
    requireSafeIdentifier(deviceId, 'device ID');
    requirePackage(packageName);
    const outcome = await this.#run('run-as', [
      '-s',
      deviceId,
      'shell',
      'run-as',
      packageName,
      'ls',
    ]);
    if (!outcome.ok) return ok(false);
    return ok(true);
  }

  async getBootCompleted(deviceId: string): Promise<Result<boolean>> {
    requireSafeIdentifier(deviceId, 'device ID');
    const outcome = await this.#run('boot-completed', [
      '-s',
      deviceId,
      'shell',
      'getprop',
      'sys.boot_completed',
    ]);
    return outcome.ok ? ok(outcome.value.trim() === '1') : outcome;
  }
}
