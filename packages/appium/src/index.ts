import { mkdir, writeFile } from 'node:fs/promises';
import { dirname } from 'node:path';
import { err, ok, type Result } from '@stepwise/domain';
import {
  findAvailablePort,
  ProcessRunner,
  type ManagedProcess,
} from '@stepwise/process-runner';

type AppiumDriver = {
  getContexts(): Promise<string[]>;
  getPageSource(): Promise<string>;
  saveScreenshot(path: string): Promise<void>;
  switchContext(context: string): Promise<void>;
  deleteSession(): Promise<void>;
};

export type AppiumSessionOptions = {
  host?: string;
  port: number;
  deviceName: string;
  udid: string;
  appPackage: string;
  appActivity: string;
  noReset?: boolean;
  newCommandTimeout?: number;
  systemPort: number;
};

export class AppiumSession {
  readonly #driver: AppiumDriver;

  constructor(driver: AppiumDriver) {
    this.#driver = driver;
  }

  async contexts(): Promise<string[]> {
    return await this.#driver.getContexts();
  }

  async captureNativeSource(path: string): Promise<string> {
    const source = await this.#driver.getPageSource();
    await mkdir(dirname(path), { recursive: true });
    await writeFile(path, source, 'utf8');
    return path;
  }

  async captureScreenshot(path: string): Promise<string> {
    await mkdir(dirname(path), { recursive: true });
    await this.#driver.saveScreenshot(path);
    return path;
  }

  async captureWebViewHtml(path: string): Promise<string> {
    const contexts = await this.contexts();
    const webview = contexts.find((context) => context.startsWith('WEBVIEW_'));
    if (!webview) throw new Error('No Appium WebView context is available.');
    await this.#driver.switchContext(webview);
    const html = await this.#driver.getPageSource();
    await mkdir(dirname(path), { recursive: true });
    await writeFile(path, html, 'utf8');
    return path;
  }

  async close(): Promise<void> {
    await this.#driver.deleteSession();
  }
}

export class AppiumAdapter {
  readonly #runner: ProcessRunner;
  readonly #executable: string;
  #managed: ManagedProcess | null = null;
  #port: number | null = null;

  constructor(runner: ProcessRunner, executable = 'appium') {
    this.#runner = runner;
    this.#executable = executable;
  }

  async start(logPath: string): Promise<Result<{ port: number; pid: number }>> {
    if (this.#managed !== null && this.#port !== null)
      return ok({ port: this.#port, pid: this.#managed.pid });
    const port = await findAvailablePort(4723, 4799);
    if (port === null) {
      return err({
        code: 'APPIUM_PORT_UNAVAILABLE',
        message: 'No managed Appium port is available.',
        recoverable: true,
      });
    }
    try {
      const managed = await this.#runner.startManaged({
        id: `appium-server-${port}`,
        executable: this.#executable,
        args: ['--address', '127.0.0.1', '--port', String(port), '--base-path', '/'],
        logPath,
        maxOutputBytes: 8 * 1024 * 1024,
      });
      this.#managed = managed;
      this.#port = port;
      void managed.completion.finally(() => {
        this.#managed = null;
        this.#port = null;
      });
      return ok({ port, pid: managed.pid });
    } catch (cause) {
      return err({
        code: 'APPIUM_START_FAILED',
        message: 'Could not start the managed Appium server.',
        technicalDetails: cause instanceof Error ? cause.message : String(cause),
        recoverable: true,
      });
    }
  }

  async createSession(options: AppiumSessionOptions): Promise<Result<AppiumSession>> {
    try {
      const { remote } = await import('webdriverio');
      const driver = (await remote({
        hostname: options.host ?? '127.0.0.1',
        port: options.port,
        path: '/',
        logLevel: 'warn',
        capabilities: {
          platformName: 'Android',
          'appium:automationName': 'UiAutomator2',
          'appium:deviceName': options.deviceName,
          'appium:udid': options.udid,
          'appium:appPackage': options.appPackage,
          'appium:appActivity': options.appActivity,
          'appium:noReset': options.noReset ?? true,
          'appium:newCommandTimeout': options.newCommandTimeout ?? 300,
          'appium:systemPort': options.systemPort,
        },
      })) as unknown as AppiumDriver;
      return ok(new AppiumSession(driver));
    } catch (cause) {
      return err({
        code: 'APPIUM_SESSION_FAILED',
        message: 'Could not create an Appium UiAutomator2 session.',
        technicalDetails: cause instanceof Error ? cause.message : String(cause),
        recoverable: true,
        remediation:
          'Verify device, package, activity, driver doctor, and managed server logs.',
      });
    }
  }

  async recoverAbandonedSessions(
    host = '127.0.0.1',
    port = this.#port,
  ): Promise<Result<number>> {
    if (port === null) return ok(0);
    try {
      const response = await fetch(`http://${host}:${port}/sessions`);
      if (!response.ok) throw new Error(`Appium returned HTTP ${response.status}.`);
      const payload = (await response.json()) as {
        value?: { id?: string; sessionId?: string }[];
      };
      let deleted = 0;
      for (const session of payload.value ?? []) {
        const id = session.id ?? session.sessionId;
        if (!id || !/^[A-Za-z0-9-]+$/u.test(id)) continue;
        const deletion = await fetch(`http://${host}:${port}/session/${id}`, {
          method: 'DELETE',
        });
        if (deletion.ok) deleted += 1;
      }
      return ok(deleted);
    } catch (cause) {
      return err({
        code: 'APPIUM_RECOVERY_FAILED',
        message: 'Could not inspect or remove abandoned Appium sessions.',
        technicalDetails: cause instanceof Error ? cause.message : String(cause),
        recoverable: true,
      });
    }
  }

  async stop(): Promise<void> {
    await this.#managed?.stop();
    this.#managed = null;
    this.#port = null;
  }
}
