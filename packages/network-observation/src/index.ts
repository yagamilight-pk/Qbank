import { readFile } from 'node:fs/promises';
import { isAbsolute } from 'node:path';
import { err, ok, type Result } from '@stepwise/domain';
import { ProcessRunner, SecretRedactor, type ManagedProcess } from '@stepwise/process-runner';

const sensitiveHeader = /^(authorization|cookie|set-cookie|proxy-authorization|x-api-key)$/iu;
const sensitiveKey = /password|token|secret|cookie|authorization|session|api[_-]?key/iu;

export function redactNetworkFixture(value: unknown, redactor = new SecretRedactor()): unknown {
  if (Array.isArray(value)) return value.map((item) => redactNetworkFixture(item, redactor));
  if (value !== null && typeof value === 'object') {
    const result: Record<string, unknown> = {};
    for (const [key, child] of Object.entries(value)) {
      if (sensitiveKey.test(key)) {
        result[key] = '[REDACTED]';
      } else if (key.toLowerCase() === 'headers' && Array.isArray(child)) {
        result[key] = child.map((header: unknown) => {
          if (header !== null && typeof header === 'object') {
            const record = header as Record<string, unknown>;
            const name = typeof record.name === 'string' ? record.name : '';
            return sensitiveHeader.test(name)
              ? { ...record, value: '[REDACTED]' }
              : redactNetworkFixture(record, redactor);
          }
          return header;
        });
      } else {
        result[key] = redactNetworkFixture(child, redactor);
      }
    }
    return result;
  }
  return typeof value === 'string' ? redactor.redact(value) : value;
}

export async function importRedactedFixture(path: string): Promise<Result<unknown>> {
  if (!isAbsolute(path) || !/\.(json|har)$/iu.test(path)) {
    return err({
      code: 'NETWORK_FIXTURE_PATH_INVALID',
      message: 'Select an absolute JSON or HAR fixture.',
      recoverable: true,
    });
  }
  try {
    const parsed = JSON.parse(await readFile(path, 'utf8')) as unknown;
    return ok(redactNetworkFixture(parsed));
  } catch (cause) {
    return err({
      code: 'NETWORK_FIXTURE_INVALID',
      message: 'The selected network fixture is not valid JSON.',
      technicalDetails: cause instanceof Error ? cause.message : String(cause),
      recoverable: true,
    });
  }
}

export function findCandidateFields(
  value: unknown,
  terms: readonly string[],
): { path: string; value: string }[] {
  const normalizedTerms = terms.map((term) => term.toLocaleLowerCase('en-US'));
  const matches: { path: string; value: string }[] = [];
  const visit = (node: unknown, path: string): void => {
    if (matches.length >= 500) return;
    if (Array.isArray(node)) node.forEach((child, index) => visit(child, `${path}[${index}]`));
    else if (node !== null && typeof node === 'object') {
      for (const [key, child] of Object.entries(node)) {
        const childPath = path ? `${path}.${key}` : key;
        if (normalizedTerms.some((term) => key.toLocaleLowerCase('en-US').includes(term))) {
          matches.push({
            path: childPath,
            value:
              typeof child === 'string'
                ? child.slice(0, 300)
                : JSON.stringify(child).slice(0, 300),
          });
        }
        visit(child, childPath);
      }
    }
  };
  visit(value, '');
  return matches;
}

export class MitmwebAdapter {
  readonly #runner: ProcessRunner;
  #managed: ManagedProcess | null = null;

  constructor(runner: ProcessRunner) {
    this.#runner = runner;
  }

  async start(confirmed: boolean, port = 8080): Promise<Result<number>> {
    if (!confirmed)
      return err({
        code: 'CONFIRMATION_REQUIRED',
        message: 'Network observation requires operator confirmation.',
        recoverable: true,
      });
    if (port < 1024 || port > 65535)
      return err({ code: 'PORT_INVALID', message: 'Invalid mitmweb port.', recoverable: true });
    try {
      this.#managed = await this.#runner.startManaged({
        id: `mitmweb-${port}`,
        executable: 'mitmweb',
        args: ['--listen-host', '127.0.0.1', '--listen-port', String(port)],
      });
      return ok(this.#managed.pid);
    } catch (cause) {
      return err({
        code: 'MITMWEB_START_FAILED',
        message: 'Could not start optional mitmweb observation.',
        technicalDetails: cause instanceof Error ? cause.message : String(cause),
        recoverable: true,
      });
    }
  }

  async stop(): Promise<void> {
    await this.#managed?.stop();
    this.#managed = null;
  }
}
