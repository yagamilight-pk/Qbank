import { createHash } from 'node:crypto';
import { copyFile, mkdir, open, rename, unlink } from 'node:fs/promises';
import { basename, dirname, extname, join, normalize, relative, resolve } from 'node:path';
import type { MediaResolution, ScannedFile } from './types';
import { isMediaFile } from './scanner';

function normalizedKey(value: string): string {
  return normalize(value.trim()).replaceAll('\\', '/').toLocaleLowerCase('en-US');
}

function pushIndex(index: Map<string, ScannedFile[]>, key: string, file: ScannedFile): void {
  if (key.length === 0) return;
  const values = index.get(key) ?? [];
  values.push(file);
  index.set(key, values);
}

function numericSuffix(value: string): string | null {
  const stem = basename(value, extname(value));
  return /(\d+)$/u.exec(stem)?.[1] ?? null;
}

export class MediaIndex {
  readonly #exactPath = new Map<string, ScannedFile[]>();
  readonly #filename = new Map<string, ScannedFile[]>();
  readonly #stem = new Map<string, ScannedFile[]>();
  readonly #numeric = new Map<string, ScannedFile[]>();

  constructor(files: readonly ScannedFile[]) {
    for (const file of files.filter(isMediaFile)) {
      pushIndex(this.#exactPath, normalizedKey(file.absolutePath), file);
      pushIndex(this.#exactPath, normalizedKey(file.relativePath), file);
      pushIndex(this.#filename, normalizedKey(basename(file.relativePath)), file);
      pushIndex(
        this.#stem,
        normalizedKey(basename(file.relativePath, extname(file.relativePath))),
        file,
      );
      const suffix = numericSuffix(file.relativePath);
      if (suffix !== null) pushIndex(this.#numeric, suffix, file);
    }
  }

  resolve(reference: string): MediaResolution {
    const trimmed = reference.trim();
    const strategies: readonly [string, Map<string, ScannedFile[]>, string][] = [
      ['exact-path', this.#exactPath, normalizedKey(trimmed)],
      ['exact-filename', this.#filename, normalizedKey(basename(trimmed))],
      [
        'filename-without-extension',
        this.#stem,
        normalizedKey(basename(trimmed, extname(trimmed))),
      ],
    ];
    const suffix = numericSuffix(trimmed);
    const candidates =
      suffix === null
        ? strategies
        : [...strategies, ['unique-numeric-suffix', this.#numeric, suffix] as const];
    for (const [strategy, index, key] of candidates) {
      const matches = index.get(key) ?? [];
      if (matches.length === 1) {
        return {
          reference,
          status: 'resolved',
          strategy,
          file: matches[0] ?? null,
          candidates: [],
        };
      }
      if (matches.length > 1) {
        return {
          reference,
          status: 'ambiguous',
          strategy,
          file: null,
          candidates: matches.map((file) => file.relativePath),
        };
      }
    }
    return {
      reference,
      status: 'unresolved',
      strategy: null,
      file: null,
      candidates: [],
    };
  }
}

export function safeFilePart(value: string): string {
  const cleaned = value
    .normalize('NFKC')
    .replace(/[^a-z0-9._-]+/giu, '-')
    .replace(/^-+|-+$/gu, '')
    .slice(0, 80);
  return cleaned.length === 0 ? 'record' : cleaned;
}

function extensionFor(file: ScannedFile): string {
  const existing = extname(file.relativePath).toLocaleLowerCase('en-US');
  if (/^\.[a-z0-9]{1,8}$/u.test(existing)) return existing;
  const detectedExtensions: Partial<Record<ScannedFile['kind'], string>> = {
    jpeg: '.jpg',
    png: '.png',
    gif: '.gif',
    webp: '.webp',
    bmp: '.bmp',
  };
  return detectedExtensions[file.kind] ?? '.bin';
}

export async function sha256File(path: string): Promise<`sha256:${string}`> {
  const hash = createHash('sha256');
  const handle = await open(path, 'r');
  try {
    const buffer = Buffer.alloc(1024 * 1024);
    let position = 0;
    while (true) {
      const { bytesRead } = await handle.read(buffer, 0, buffer.length, position);
      if (bytesRead === 0) break;
      hash.update(buffer.subarray(0, bytesRead));
      position += bytesRead;
    }
  } finally {
    await handle.close();
  }
  return `sha256:${hash.digest('hex')}`;
}

export function assertOutputOutsideSource(sourceRoot: string, outputRoot: string): void {
  const source = resolve(sourceRoot);
  const output = resolve(outputRoot);
  const fromSource = relative(source, output);
  if (fromSource === '' || (!fromSource.startsWith('..') && !fromSource.includes(':'))) {
    throw new Error('Output must be outside the read-only source package.');
  }
}

export async function copyResolvedMedia(input: {
  resolution: MediaResolution;
  outputDirectory: string;
  questionId: string;
  ordinal: number;
}): Promise<{ localPath: string; sha256: `sha256:${string}`; mimeType: string | null }> {
  if (input.resolution.status !== 'resolved' || input.resolution.file === null)
    throw new Error('Only uniquely resolved media can be copied.');
  const checksum = await sha256File(input.resolution.file.absolutePath);
  const filename = `${safeFilePart(input.questionId)}--${String(input.ordinal + 1).padStart(2, '0')}--${checksum.slice(7, 23)}${extensionFor(input.resolution.file)}`;
  const destination = join(input.outputDirectory, 'media', filename);
  await mkdir(dirname(destination), { recursive: true });
  const temporary = `${destination}.${process.pid}.tmp`;
  await copyFile(input.resolution.file.absolutePath, temporary);
  const copiedChecksum = await sha256File(temporary);
  if (copiedChecksum !== checksum) {
    await unlink(temporary).catch(() => undefined);
    throw new Error('Copied media checksum does not match the read-only source file.');
  }
  await rename(temporary, destination).catch(async (cause: unknown) => {
    const code =
      cause !== null && typeof cause === 'object' && 'code' in cause ? cause.code : null;
    if (code !== 'EEXIST') throw cause;
    await unlink(temporary).catch(() => undefined);
  });
  if ((await sha256File(destination)) !== checksum)
    throw new Error('Existing destination media checksum does not match the source file.');
  return {
    localPath: `media/${filename}`,
    sha256: checksum,
    mimeType: input.resolution.file.mimeType,
  };
}
