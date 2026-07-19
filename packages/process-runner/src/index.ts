import { spawn, type ChildProcessByStdio } from 'node:child_process';
import { createWriteStream, type WriteStream } from 'node:fs';
import { mkdir } from 'node:fs/promises';
import { createServer } from 'node:net';
import { dirname } from 'node:path';
import type { Readable } from 'node:stream';
import { err, ok, type Result } from '@stepwise/domain';

const builtInSecretPatterns: readonly RegExp[] = [
  /\b(Bearer\s+)[A-Za-z0-9._~+/=-]+/giu,
  /\b(Basic\s+)[A-Za-z0-9+/=]+/giu,
  /\b(password|passwd|pwd)\s*[:=]\s*([^\s,;]+)/giu,
  /\b(api[_-]?key|access[_-]?token|refresh[_-]?token|session[_-]?id)\s*[:=]\s*([^\s,;]+)/giu,
  /\b(cookie|set-cookie|authorization)\s*:\s*[^\r\n]+/giu,
  /\beyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\b/gu,
];

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/gu, '\\$&');
}

export class SecretRedactor {
  readonly #configuredValues: RegExp[];

  constructor(configuredValues: readonly string[] = []) {
    this.#configuredValues = configuredValues
      .filter((value) => value.length >= 4)
      .map((value) => new RegExp(escapeRegExp(value), 'gu'));
  }

  redact(value: string): string {
    let redacted = value;
    for (const pattern of builtInSecretPatterns) {
      redacted = redacted.replace(pattern, (match, prefix?: string) => {
        if (typeof prefix === 'string' && /^(Bearer|Basic)$/iu.test(prefix.trim())) {
          return `${prefix}[REDACTED]`;
        }
        const separator = match.includes(':') ? ':' : '=';
        const key = match.split(/[:=]/u, 1)[0] ?? 'secret';
        return `${key}${separator}[REDACTED]`;
      });
    }
    for (const pattern of this.#configuredValues)
      redacted = redacted.replace(pattern, '[REDACTED]');
    return redacted;
  }
}

export type ProcessLogEvent = {
  processId: string;
  stream: 'stdout' | 'stderr' | 'system';
  timestamp: string;
  message: string;
};

export type ProcessRequest = {
  id: string;
  executable: string;
  args?: readonly string[];
  cwd?: string;
  env?: Readonly<Record<string, string>>;
  timeoutMs?: number;
  maxOutputBytes?: number;
  logPath?: string;
  windowsHide?: boolean;
};

export type ProcessResult = {
  id: string;
  pid: number | null;
  exitCode: number | null;
  signal: NodeJS.Signals | null;
  stdout: string;
  stderr: string;
  startedAt: string;
  finishedAt: string;
  timedOut: boolean;
};

export type ManagedProcess = {
  id: string;
  pid: number;
  startedAt: string;
  stop(): Promise<void>;
  completion: Promise<ProcessResult>;
};

export class ProcessRunner {
  readonly #children = new Map<string, ChildProcessByStdio<null, Readable, Readable>>();
  readonly #redactor: SecretRedactor;
  readonly #onLog: (event: ProcessLogEvent) => void;

  constructor(
    options: { redactor?: SecretRedactor; onLog?: (event: ProcessLogEvent) => void } = {},
  ) {
    this.#redactor = options.redactor ?? new SecretRedactor();
    this.#onLog = options.onLog ?? (() => undefined);
  }

  async run(request: ProcessRequest): Promise<Result<ProcessResult>> {
    if (this.#children.has(request.id)) {
      return err({
        code: 'PROCESS_ID_ACTIVE',
        message: `Process ID ${request.id} is already active.`,
        recoverable: true,
        remediation: 'Wait for or cancel the active process before retrying.',
      });
    }
    try {
      const managed = await this.startManaged(request);
      return ok(await managed.completion);
    } catch (cause) {
      return err({
        code: 'PROCESS_START_FAILED',
        message: `Could not start ${request.executable}.`,
        technicalDetails: cause instanceof Error ? cause.message : String(cause),
        recoverable: true,
        remediation: 'Verify the executable is installed and available on PATH.',
        cause,
      });
    }
  }

  async startManaged(request: ProcessRequest): Promise<ManagedProcess> {
    if (this.#children.has(request.id))
      throw new Error(`Process ID ${request.id} is already active.`);
    const startedAt = new Date().toISOString();
    let logStream: WriteStream | null = null;
    if (request.logPath) {
      await mkdir(dirname(request.logPath), { recursive: true });
      logStream = createWriteStream(request.logPath, { flags: 'a', encoding: 'utf8' });
    }
    const child = spawn(request.executable, [...(request.args ?? [])], {
      cwd: request.cwd,
      env: request.env === undefined ? process.env : { ...process.env, ...request.env },
      windowsHide: request.windowsHide ?? true,
      shell: false,
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    const processId = child.pid;
    if (processId === undefined) throw new Error('The operating system did not assign a PID.');
    this.#children.set(request.id, child);

    const stdout: string[] = [];
    const stderr: string[] = [];
    let outputBytes = 0;
    const maxOutputBytes = request.maxOutputBytes ?? 4 * 1024 * 1024;
    let timedOut = false;
    let settled = false;

    const write = (stream: 'stdout' | 'stderr', chunk: Buffer): void => {
      if (outputBytes >= maxOutputBytes) return;
      outputBytes += chunk.byteLength;
      const message = this.#redactor.redact(chunk.toString('utf8'));
      (stream === 'stdout' ? stdout : stderr).push(message);
      const event = {
        processId: request.id,
        stream,
        timestamp: new Date().toISOString(),
        message,
      } as const;
      this.#onLog(event);
      logStream?.write(`${JSON.stringify(event)}\n`);
    };
    child.stdout.on('data', (chunk: Buffer) => write('stdout', chunk));
    child.stderr.on('data', (chunk: Buffer) => write('stderr', chunk));

    let timeout: NodeJS.Timeout | null = null;
    if (request.timeoutMs !== undefined) {
      timeout = setTimeout(() => {
        timedOut = true;
        this.#onLog({
          processId: request.id,
          stream: 'system',
          timestamp: new Date().toISOString(),
          message: `Process exceeded ${request.timeoutMs} ms and was cancelled.`,
        });
        child.kill('SIGTERM');
      }, request.timeoutMs);
      timeout.unref();
    }

    const completion = new Promise<ProcessResult>((resolve, reject) => {
      child.once('error', (cause) => {
        if (settled) return;
        settled = true;
        if (timeout !== null) clearTimeout(timeout);
        this.#children.delete(request.id);
        logStream?.end();
        reject(cause);
      });
      child.once('close', (exitCode, signal) => {
        if (settled) return;
        settled = true;
        if (timeout !== null) clearTimeout(timeout);
        this.#children.delete(request.id);
        logStream?.end();
        resolve({
          id: request.id,
          pid: processId,
          exitCode,
          signal,
          stdout: stdout.join(''),
          stderr: stderr.join(''),
          startedAt,
          finishedAt: new Date().toISOString(),
          timedOut,
        });
      });
    });

    return {
      id: request.id,
      pid: processId,
      startedAt,
      completion,
      stop: async () => {
        const active = this.#children.get(request.id);
        if (!active) return;
        active.kill('SIGTERM');
        await completion.catch(() => undefined);
      },
    };
  }

  async cancel(id: string): Promise<boolean> {
    const child = this.#children.get(id);
    if (!child) return false;
    child.kill('SIGTERM');
    return true;
  }

  async cleanup(): Promise<void> {
    const active = [...this.#children.entries()];
    for (const [id, child] of active) {
      this.#onLog({
        processId: id,
        stream: 'system',
        timestamp: new Date().toISOString(),
        message: 'Stopping managed process during application shutdown.',
      });
      child.kill('SIGTERM');
    }
    await new Promise((resolve) => setTimeout(resolve, active.length === 0 ? 0 : 250));
  }

  activeProcesses(): { id: string; pid: number }[] {
    return [...this.#children.entries()].flatMap(([id, child]) =>
      child.pid === undefined ? [] : [{ id, pid: child.pid }],
    );
  }
}

export async function isPortAvailable(port: number, host = '127.0.0.1'): Promise<boolean> {
  return await new Promise((resolve) => {
    const server = createServer();
    server.unref();
    server.once('error', () => resolve(false));
    server.listen({ host, port }, () => {
      server.close(() => resolve(true));
    });
  });
}

export async function findAvailablePort(
  start: number,
  end: number,
  host = '127.0.0.1',
): Promise<number | null> {
  for (let port = start; port <= end; port += 1) {
    if (await isPortAvailable(port, host)) return port;
  }
  return null;
}
