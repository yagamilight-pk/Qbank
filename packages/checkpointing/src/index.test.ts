import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import {
  PartitionOwnership,
  appendJsonlRecord,
  assertNonOverlappingPartitions,
  recoverJsonl,
  retryDelay,
} from './index';

const roots: string[] = [];
afterEach(async () => {
  for (const root of roots.splice(0)) {
    if (!root.startsWith(join(tmpdir(), 'stepwise-test-')))
      throw new Error('Unsafe test cleanup path.');
    await rm(root, { recursive: true, force: true });
  }
});

describe('JSONL recovery and checkpoints', () => {
  it('persists each line and recovers a torn trailing record', async () => {
    const root = await mkdtemp(join(tmpdir(), 'stepwise-test-'));
    roots.push(root);
    const path = join(root, 'worker.jsonl');
    await appendJsonlRecord(path, { id: 1 });
    await writeFile(path, `${await readFile(path, 'utf8')}{"id":`, 'utf8');
    const recovered = await recoverJsonl(path);
    expect(recovered).toEqual({ records: [{ id: 1 }], discardedLines: 1 });
    expect(await readFile(path, 'utf8')).toBe('{"id":1}\n');
  });

  it('refuses to hide corruption in the middle of a JSONL stream', async () => {
    const root = await mkdtemp(join(tmpdir(), 'stepwise-test-'));
    roots.push(root);
    const path = join(root, 'worker.jsonl');
    await writeFile(path, '{"id":1}\nnot-json\n{"id":2}\n', 'utf8');
    await expect(recoverJsonl(path)).rejects.toThrow(/line 2/u);
  });
});

describe('retry and partition safety', () => {
  it('calculates bounded exponential delay with deterministic jitter', () => {
    const policy = { maxAttempts: 4, baseDelayMs: 100, maximumDelayMs: 1000, jitterRatio: 0.2 };
    expect(retryDelay(1, policy, () => 0.5)).toBe(100);
    expect(retryDelay(4, policy, () => 0.5)).toBe(800);
    expect(retryDelay(8, policy, () => 0.5)).toBe(1000);
  });

  it('rejects overlap and enforces one partition owner', () => {
    expect(() =>
      assertNonOverlappingPartitions([
        { id: 'a', startInclusive: 1, endInclusive: 10 },
        { id: 'b', startInclusive: 10, endInclusive: 20 },
      ]),
    ).toThrow(/overlap/u);
    const ownership = new PartitionOwnership();
    expect(ownership.claim('a', 'worker-1')).toBe(true);
    expect(ownership.claim('a', 'worker-2')).toBe(false);
    expect(ownership.release('a', 'worker-2')).toBe(false);
    expect(ownership.release('a', 'worker-1')).toBe(true);
  });
});
