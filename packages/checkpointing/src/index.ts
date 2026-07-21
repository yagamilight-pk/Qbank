import { randomUUID } from 'node:crypto';
import { open, mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import { dirname } from 'node:path';
import type { BulkSnapshot } from '@stepwise/schemas';

async function atomicWrite(path: string, contents: string): Promise<void> {
  await mkdir(dirname(path), { recursive: true });
  const temporary = `${path}.${process.pid}.${randomUUID()}.tmp`;
  await writeFile(temporary, contents, 'utf8');
  await rename(temporary, path);
}

export async function appendJsonlRecord(path: string, value: unknown): Promise<void> {
  await mkdir(dirname(path), { recursive: true });
  const serialized = `${JSON.stringify(value)}\n`;
  const handle = await open(path, 'a');
  try {
    await handle.writeFile(serialized, 'utf8');
    await handle.sync();
  } finally {
    await handle.close();
  }
}

export async function writeJsonlAtomic(
  path: string,
  values: readonly unknown[],
): Promise<void> {
  const serialized =
    values.length === 0 ? '' : `${values.map((value) => JSON.stringify(value)).join('\n')}\n`;
  await atomicWrite(path, serialized);
}

export async function recoverJsonl(
  path: string,
): Promise<{ records: unknown[]; discardedLines: number }> {
  const input = await readFile(path, 'utf8').catch((error: unknown) => {
    const code =
      error !== null && typeof error === 'object' && 'code' in error ? error.code : null;
    if (code === 'ENOENT') return '';
    throw error;
  });
  const records: unknown[] = [];
  let discardedLines = 0;
  const lines = input.split(/\r?\n/u);
  const lastContentIndex = lines.findLastIndex((line) => line.trim().length > 0);
  for (const [index, line] of lines.entries()) {
    if (line.trim().length === 0) continue;
    try {
      records.push(JSON.parse(line) as unknown);
    } catch {
      if (index !== lastContentIndex)
        throw new Error(
          `Malformed JSONL at line ${index + 1}; only an incomplete final line can be recovered safely.`,
        );
      discardedLines += 1;
    }
  }
  if (discardedLines > 0) await writeJsonlAtomic(path, records);
  return { records, discardedLines };
}

export class CheckpointStore {
  readonly #path: string;

  constructor(path: string) {
    this.#path = path;
  }

  async save(snapshot: BulkSnapshot): Promise<void> {
    await atomicWrite(
      this.#path,
      `${JSON.stringify({ schemaVersion: 1, savedAt: new Date().toISOString(), snapshot }, null, 2)}\n`,
    );
  }

  async load(): Promise<BulkSnapshot | null> {
    const content = await readFile(this.#path, 'utf8').catch((error: unknown) => {
      const code =
        error !== null && typeof error === 'object' && 'code' in error ? error.code : null;
      if (code === 'ENOENT') return null;
      throw error;
    });
    if (content === null) return null;
    const parsed = JSON.parse(content) as { snapshot?: BulkSnapshot };
    return parsed.snapshot ?? null;
  }
}

export type RetryPolicy = {
  maxAttempts: number;
  baseDelayMs: number;
  maximumDelayMs: number;
  jitterRatio: number;
};

export function retryDelay(
  attempt: number,
  policy: RetryPolicy,
  random: () => number = Math.random,
): number {
  if (!Number.isInteger(attempt) || attempt < 1)
    throw new Error('Retry attempt must be a positive integer.');
  const exponential = Math.min(policy.maximumDelayMs, policy.baseDelayMs * 2 ** (attempt - 1));
  const jitter = exponential * policy.jitterRatio * (random() * 2 - 1);
  return Math.max(0, Math.round(exponential + jitter));
}

export type NumericPartition = {
  id: string;
  startInclusive: number;
  endInclusive: number;
};

export function assertNonOverlappingPartitions(partitions: readonly NumericPartition[]): void {
  const sorted = [...partitions].toSorted(
    (left, right) => left.startInclusive - right.startInclusive,
  );
  for (const partition of sorted) {
    if (partition.startInclusive > partition.endInclusive) {
      throw new Error(`Partition ${partition.id} has an invalid range.`);
    }
  }
  for (let index = 1; index < sorted.length; index += 1) {
    const previous = sorted[index - 1];
    const current = sorted[index];
    if (
      previous !== undefined &&
      current !== undefined &&
      current.startInclusive <= previous.endInclusive
    ) {
      throw new Error(`Partitions ${previous.id} and ${current.id} overlap.`);
    }
  }
}

export class PartitionOwnership {
  readonly #owners = new Map<string, string>();

  claim(partitionId: string, workerId: string): boolean {
    const owner = this.#owners.get(partitionId);
    if (owner !== undefined && owner !== workerId) return false;
    this.#owners.set(partitionId, workerId);
    return true;
  }

  release(partitionId: string, workerId: string): boolean {
    if (this.#owners.get(partitionId) !== workerId) return false;
    this.#owners.delete(partitionId);
    return true;
  }

  owner(partitionId: string): string | null {
    return this.#owners.get(partitionId) ?? null;
  }
}
