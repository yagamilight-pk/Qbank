import { describe, expect, it } from 'vitest';
import { ProcessRunner, SecretRedactor } from './index';

describe('secret redaction', () => {
  it.each([
    ['Authorization: Bearer super-secret-token', 'Authorization:[REDACTED]'],
    ['Cookie: sid=abc123; other=two', 'Cookie:[REDACTED]'],
    ['password=hunter2', 'password=[REDACTED]'],
    ['access_token=abc.def.ghi', 'access_token=[REDACTED]'],
    ['Bearer eyJaaaaaaaaaaa.bbbbbbbbbbb.ccccccccccc', 'Bearer [REDACTED]'],
  ])('redacts %s', (input, expected) => {
    expect(new SecretRedactor().redact(input)).toBe(expected);
  });

  it('redacts configured credential-store values', () => {
    expect(new SecretRedactor(['credential-value']).redact('value=credential-value')).toBe(
      'value=[REDACTED]',
    );
  });
});

describe('process lifecycle', () => {
  it('runs with argument arrays and captures streams', async () => {
    const events: string[] = [];
    const runner = new ProcessRunner({ onLog: (event) => events.push(event.message) });
    const result = await runner.run({
      id: 'node-success',
      executable: process.execPath,
      args: ['-e', 'console.log("ok"); console.error("notice")'],
      timeoutMs: 5000,
    });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value.exitCode).toBe(0);
    expect(result.value.stdout).toContain('ok');
    expect(result.value.stderr).toContain('notice');
    expect(events.join('')).toContain('ok');
    expect(runner.activeProcesses()).toHaveLength(0);
  });

  it('times out only the managed child', async () => {
    const runner = new ProcessRunner();
    const result = await runner.run({
      id: 'node-timeout',
      executable: process.execPath,
      args: ['-e', 'setInterval(() => {}, 1000)'],
      timeoutMs: 80,
    });
    expect(result.ok).toBe(true);
    if (result.ok) expect(result.value.timedOut).toBe(true);
  });
});
