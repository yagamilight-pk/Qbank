import { randomUUID } from 'node:crypto';
import { access, constants, mkdir, rm, statfs, writeFile } from 'node:fs/promises';
import { arch, freemem, platform, release, totalmem } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import type { DiagnosticResult } from '@stepwise/schemas';
import { isPortAvailable, ProcessRunner } from '@stepwise/process-runner';

export type DiagnosticContext = {
  outputDirectory: string;
  androidHome?: string;
};

export type DiagnosticAdapter = {
  run(context: DiagnosticContext): Promise<DiagnosticResult[]>;
};

function result(
  id: string,
  label: string,
  status: DiagnosticResult['status'],
  summary: string,
  options: Partial<
    Omit<DiagnosticResult, 'id' | 'label' | 'status' | 'summary' | 'timestamp'>
  > = {},
): DiagnosticResult {
  return {
    id,
    label,
    status,
    summary,
    technicalDetails: options.technicalDetails ?? '',
    detectedVersion: options.detectedVersion ?? null,
    remediation: options.remediation ?? null,
    repairCommand: options.repairCommand ?? null,
    timestamp: new Date().toISOString(),
  };
}

function firstVersionLine(output: string): string | null {
  const line = output
    .split(/\r?\n/u)
    .map((entry) => entry.trim())
    .find(Boolean);
  return line ?? null;
}

export class MockDiagnosticAdapter implements DiagnosticAdapter {
  async run(context: DiagnosticContext): Promise<DiagnosticResult[]> {
    const ready = (
      id: string,
      label: string,
      summary: string,
      version: string | null = 'synthetic-1.0',
    ) =>
      result(id, label, 'ready', summary, {
        detectedVersion: version,
        technicalDetails: 'Synthetic diagnostic result. No live system command was executed.',
      });
    return [
      ready(
        'os.compatibility',
        'Windows compatibility',
        'Mock Windows 11 environment is compatible.',
        'Windows 11 synthetic',
      ),
      ready(
        'system.memory',
        'Available memory',
        '16 GB synthetic memory is available.',
        '16 GB',
      ),
      ready(
        'system.disk',
        'Output disk space',
        '120 GB synthetic disk space is available.',
        '120 GB',
      ),
      ready('node.version', 'Node.js', 'Node.js target is available.', '22.18.0'),
      ready('pnpm.version', 'pnpm', 'pnpm workspace tooling is available.', '11.15.0'),
      ready('java.version', 'Java', 'Java runtime is available.', '17.0.12'),
      ready('android.sdk', 'Android SDK', 'Synthetic Android SDK path is configured.', '35'),
      ready('adb.version', 'ADB', 'ADB is available.', '1.0.41'),
      ready(
        'emulator.version',
        'Android emulator',
        'Emulator command is available.',
        '35.2.10',
      ),
      ready(
        'emulator.avds',
        'Available AVDs',
        'One synthetic AVD is available.',
        'Stepwise_Pixel_8',
      ),
      ready(
        'adb.devices',
        'Connected devices',
        'One synthetic emulator is connected.',
        'mock-emulator-5554 device',
      ),
      ready('appium.version', 'Appium', 'Appium is available.', '2.19.0'),
      ready(
        'appium.drivers',
        'Appium drivers',
        'UiAutomator2 is installed.',
        'uiautomator2@4.2.1',
      ),
      ready('appium.doctor', 'UiAutomator2 doctor', 'All required checks pass.', null),
      ready('jadx.version', 'JADX', 'JADX reconnaissance tooling is available.', '1.5.2'),
      result(
        'mitmproxy.version',
        'mitmproxy (optional)',
        'warning',
        'Optional network observation is not enabled in mock mode.',
        {
          technicalDetails: 'The proxy adapter remains disabled unless an operator starts it.',
          remediation: 'Enable only for authorized, in-scope traffic observation.',
        },
      ),
      ready(
        'output.permissions',
        'Output permissions',
        `Synthetic output is writable at ${context.outputDirectory}.`,
        null,
      ),
      ready(
        'ports.required',
        'Required TCP ports',
        'Appium and worker port ranges are available.',
        '4723, 8200',
      ),
      ready(
        'sqlite.write',
        'SQLite write access',
        'Synthetic project database is writable.',
        'SQLite',
      ),
    ];
  }
}

export class LiveDiagnosticAdapter implements DiagnosticAdapter {
  readonly #runner: ProcessRunner;

  constructor(runner: ProcessRunner) {
    this.#runner = runner;
  }

  async #command(
    id: string,
    label: string,
    executable: string,
    args: string[],
    options: { required: boolean; remediation: string; repairCommand?: string },
  ): Promise<DiagnosticResult> {
    const execution = await this.#runner.run({
      id: `diagnostic-${id}-${randomUUID()}`,
      executable,
      args,
      timeoutMs: 15_000,
      maxOutputBytes: 256_000,
    });
    if (!execution.ok) {
      return result(
        id,
        label,
        options.required ? 'failed' : 'unavailable',
        `${label} was not detected.`,
        {
          technicalDetails: execution.error.technicalDetails ?? execution.error.message,
          remediation: options.remediation,
          repairCommand: options.repairCommand ?? null,
        },
      );
    }
    const combined = `${execution.value.stdout}\n${execution.value.stderr}`.trim();
    if (execution.value.timedOut || execution.value.exitCode !== 0) {
      return result(
        id,
        label,
        options.required ? 'failed' : 'unavailable',
        `${label} did not complete successfully.`,
        {
          technicalDetails: combined.slice(0, 4000),
          detectedVersion: firstVersionLine(combined),
          remediation: options.remediation,
          repairCommand: options.repairCommand ?? null,
        },
      );
    }
    return result(id, label, 'ready', `${label} is available.`, {
      technicalDetails: combined.slice(0, 4000),
      detectedVersion: firstVersionLine(combined),
    });
  }

  async run(context: DiagnosticContext): Promise<DiagnosticResult[]> {
    const androidHome =
      context.androidHome ?? process.env.ANDROID_HOME ?? process.env.ANDROID_SDK_ROOT;
    const totalGb = totalmem() / 1024 ** 3;
    const freeGb = freemem() / 1024 ** 3;
    const osResult =
      platform() === 'win32'
        ? result(
            'os.compatibility',
            'Windows compatibility',
            'ready',
            'This Windows release is supported.',
            {
              detectedVersion: `${release()} ${arch()}`,
              technicalDetails: `platform=${platform()} release=${release()} architecture=${arch()}`,
            },
          )
        : result(
            'os.compatibility',
            'Windows compatibility',
            'warning',
            'Live mode is designed for Windows 10 or 11.',
            {
              detectedVersion: `${platform()} ${release()} ${arch()}`,
              technicalDetails: 'Mock mode remains available on this operating system.',
              remediation: 'Use Windows 10 or Windows 11 for live Android extraction.',
            },
          );
    const memoryResult = result(
      'system.memory',
      'Available memory',
      freeGb >= 4 ? 'ready' : 'warning',
      `${freeGb.toFixed(1)} GB free of ${totalGb.toFixed(1)} GB.`,
      {
        detectedVersion: `${freeGb.toFixed(1)} GB free`,
        technicalDetails: `totalBytes=${totalmem()} freeBytes=${freemem()}`,
        remediation:
          freeGb < 4
            ? 'Close memory-intensive applications before starting an emulator.'
            : null,
      },
    );
    const nodeMajor = Number.parseInt(process.versions.node.split('.')[0] ?? '0', 10);
    const nodeResult = result(
      'node.version',
      'Node.js',
      nodeMajor === 22 ? 'ready' : 'warning',
      nodeMajor === 22
        ? 'Node.js 22 LTS is active.'
        : `Node.js ${process.versions.node} is active; Node.js 22 LTS is the tested live-mode target.`,
      {
        detectedVersion: process.versions.node,
        technicalDetails: `execPath=${process.execPath}`,
        remediation:
          nodeMajor === 22 ? null : 'Use Node.js 22 LTS for the supported live-mode toolchain.',
      },
    );
    const sdkResult =
      androidHome && androidHome.length > 0
        ? await access(androidHome, constants.R_OK)
            .then(() =>
              result(
                'android.sdk',
                'Android SDK',
                'ready',
                'Android SDK directory is readable.',
                {
                  detectedVersion: androidHome,
                  technicalDetails: `ANDROID_HOME=${androidHome}`,
                },
              ),
            )
            .catch((error: unknown) =>
              result(
                'android.sdk',
                'Android SDK',
                'failed',
                'Configured Android SDK path is not readable.',
                {
                  technicalDetails: error instanceof Error ? error.message : String(error),
                  remediation: 'Set ANDROID_HOME to the Android Studio SDK directory.',
                  repairCommand: '$env:ANDROID_HOME = "$env:LOCALAPPDATA\\Android\\Sdk"',
                },
              ),
            )
        : result('android.sdk', 'Android SDK', 'failed', 'ANDROID_HOME is not configured.', {
            technicalDetails: 'Neither ANDROID_HOME nor ANDROID_SDK_ROOT is set.',
            remediation:
              'Configure the Android SDK for the current user or application session.',
            repairCommand: '$env:ANDROID_HOME = "$env:LOCALAPPDATA\\Android\\Sdk"',
          });

    const commandChecks = await Promise.all([
      this.#command('pnpm.version', 'pnpm', 'pnpm', ['--version'], {
        required: true,
        remediation: 'Install pnpm through Corepack, then restart the application.',
        repairCommand: 'corepack enable pnpm',
      }),
      this.#command('java.version', 'Java', 'java', ['-version'], {
        required: true,
        remediation: 'Install Java 17 and configure JAVA_HOME.',
      }),
      this.#command('adb.version', 'ADB', 'adb', ['version'], {
        required: true,
        remediation: 'Install Android SDK Platform Tools and add platform-tools to PATH.',
      }),
      this.#command('emulator.version', 'Android emulator', 'emulator', ['-version'], {
        required: true,
        remediation: 'Install the Android Emulator from Android Studio SDK Manager.',
      }),
      this.#command('emulator.avds', 'Available AVDs', 'emulator', ['-list-avds'], {
        required: true,
        remediation: 'Create an Android Virtual Device in Android Studio Device Manager.',
      }),
      this.#command('adb.devices', 'Connected devices', 'adb', ['devices', '-l'], {
        required: true,
        remediation:
          'Start an authorized emulator and confirm any device authorization prompt.',
      }),
      this.#command('appium.version', 'Appium', 'appium', ['--version'], {
        required: true,
        remediation: 'Install Appium 2 for the current development environment.',
        repairCommand: 'npm install -g appium',
      }),
      this.#command(
        'appium.drivers',
        'Appium drivers',
        'appium',
        ['driver', 'list', '--installed'],
        {
          required: true,
          remediation: 'Install the UiAutomator2 Appium driver after operator confirmation.',
          repairCommand: 'appium driver install uiautomator2',
        },
      ),
      this.#command(
        'appium.doctor',
        'UiAutomator2 doctor',
        'appium',
        ['driver', 'doctor', 'uiautomator2'],
        {
          required: true,
          remediation: 'Resolve the required checks reported by the UiAutomator2 doctor.',
        },
      ),
      this.#command('jadx.version', 'JADX', 'jadx', ['--version'], {
        required: false,
        remediation: 'Install JADX for authorized, reconnaissance-only APK inspection.',
      }),
      this.#command('mitmproxy.version', 'mitmproxy (optional)', 'mitmweb', ['--version'], {
        required: false,
        remediation:
          'Install mitmproxy only if ordinary authorized traffic observation is needed.',
      }),
    ]);

    const diskResult = await statfs(context.outputDirectory)
      .then((stats) => {
        const availableGb = (stats.bavail * stats.bsize) / 1024 ** 3;
        return result(
          'system.disk',
          'Output disk space',
          availableGb >= 10 ? 'ready' : 'warning',
          `${availableGb.toFixed(1)} GB is available for evidence and output.`,
          {
            detectedVersion: `${availableGb.toFixed(1)} GB available`,
            technicalDetails: `bavail=${stats.bavail} bsize=${stats.bsize}`,
            remediation:
              availableGb < 10 ? 'Free disk space before starting a bulk run.' : null,
          },
        );
      })
      .catch((error: unknown) =>
        result(
          'system.disk',
          'Output disk space',
          'failed',
          'Output disk space could not be measured.',
          {
            technicalDetails: error instanceof Error ? error.message : String(error),
            remediation: 'Choose an existing local output directory.',
          },
        ),
      );

    const permissionResult = await this.#checkOutputPermissions(context.outputDirectory);
    const sqliteResult = await this.#checkSqlite(context.outputDirectory);
    const portChecks = await Promise.all(
      [4723, 4725, 8200, 8201].map((port) => isPortAvailable(port)),
    );
    const portsResult = result(
      'ports.required',
      'Required TCP ports',
      portChecks.every(Boolean) ? 'ready' : 'warning',
      portChecks.every(Boolean)
        ? 'Default Appium and UiAutomator2 ports are available.'
        : 'One or more default ports are already in use.',
      {
        detectedVersion: [4723, 4725, 8200, 8201]
          .map((port, index) => `${port}:${portChecks[index] === true ? 'free' : 'busy'}`)
          .join(', '),
        technicalDetails:
          'Port conflicts are reported only; the application does not terminate unrelated processes.',
        remediation: portChecks.every(Boolean)
          ? null
          : 'Use the next available managed port or stop the owning process manually.',
      },
    );

    return [
      osResult,
      memoryResult,
      diskResult,
      nodeResult,
      commandChecks[0],
      commandChecks[1],
      sdkResult,
      ...commandChecks.slice(2),
      permissionResult,
      portsResult,
      sqliteResult,
    ];
  }

  async #checkOutputPermissions(outputDirectory: string): Promise<DiagnosticResult> {
    const probe = join(outputDirectory, `.stepwise-write-probe-${randomUUID()}`);
    try {
      await mkdir(outputDirectory, { recursive: true });
      await writeFile(probe, 'probe', { flag: 'wx' });
      await rm(probe, { force: true });
      return result(
        'output.permissions',
        'Output permissions',
        'ready',
        'Output directory is writable.',
        {
          detectedVersion: outputDirectory,
          technicalDetails: 'A uniquely named probe file was created and removed.',
        },
      );
    } catch (error) {
      return result(
        'output.permissions',
        'Output permissions',
        'failed',
        'Output directory is not writable.',
        {
          technicalDetails: error instanceof Error ? error.message : String(error),
          remediation: 'Choose a local directory where the current user has write access.',
        },
      );
    }
  }

  async #checkSqlite(outputDirectory: string): Promise<DiagnosticResult> {
    const probe = join(outputDirectory, `.stepwise-sqlite-probe-${randomUUID()}.sqlite`);
    try {
      const database = new DatabaseSync(probe);
      database.exec("CREATE TABLE probe(value TEXT); INSERT INTO probe VALUES ('ok');");
      database.close();
      await rm(probe, { force: true });
      return result(
        'sqlite.write',
        'SQLite write access',
        'ready',
        'SQLite database writes are available.',
        {
          detectedVersion: 'node:sqlite',
          technicalDetails: 'Created, wrote, closed, and removed a local probe database.',
        },
      );
    } catch (error) {
      await rm(probe, { force: true }).catch(() => undefined);
      return result(
        'sqlite.write',
        'SQLite write access',
        'failed',
        'SQLite could not write in the project directory.',
        {
          technicalDetails: error instanceof Error ? error.message : String(error),
          remediation: 'Verify output permissions and available disk space.',
        },
      );
    }
  }
}
