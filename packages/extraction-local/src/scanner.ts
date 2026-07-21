import { open, opendir, stat } from 'node:fs/promises';
import { extname, relative, resolve } from 'node:path';
import type { DetectedFileKind, ScannedFile } from './types';

const mediaMimeTypes: Partial<Record<DetectedFileKind, string>> = {
  jpeg: 'image/jpeg',
  png: 'image/png',
  gif: 'image/gif',
  webp: 'image/webp',
  bmp: 'image/bmp',
};

function hasPrefix(bytes: Uint8Array, expected: readonly number[]): boolean {
  return expected.every((value, index) => bytes[index] === value);
}

function detectBySignature(bytes: Uint8Array): DetectedFileKind | null {
  if (Buffer.from(bytes.subarray(0, 16)).toString('binary') === 'SQLite format 3\u0000')
    return 'sqlite';
  if (
    hasPrefix(bytes, [0x50, 0x4b, 0x03, 0x04]) ||
    hasPrefix(bytes, [0x50, 0x4b, 0x05, 0x06]) ||
    hasPrefix(bytes, [0x50, 0x4b, 0x07, 0x08])
  )
    return 'zip';
  if (
    hasPrefix(bytes, [0x1f, 0x8b]) ||
    hasPrefix(bytes, [0x37, 0x7a, 0xbc, 0xaf, 0x27, 0x1c]) ||
    Buffer.from(bytes.subarray(0, 7)).toString('binary') === 'Rar!\u001a\u0007\u0000' ||
    Buffer.from(bytes.subarray(0, 8)).toString('binary') === 'Rar!\u001a\u0007\u0001\u0000' ||
    Buffer.from(bytes.subarray(257, 262)).toString('ascii') === 'ustar'
  )
    return 'archive';
  if (hasPrefix(bytes, [0xff, 0xd8, 0xff])) return 'jpeg';
  if (hasPrefix(bytes, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) return 'png';
  if (
    Buffer.from(bytes.subarray(0, 6)).toString('ascii') === 'GIF87a' ||
    Buffer.from(bytes.subarray(0, 6)).toString('ascii') === 'GIF89a'
  )
    return 'gif';
  if (
    Buffer.from(bytes.subarray(0, 4)).toString('ascii') === 'RIFF' &&
    Buffer.from(bytes.subarray(8, 12)).toString('ascii') === 'WEBP'
  )
    return 'webp';
  if (hasPrefix(bytes, [0x42, 0x4d])) return 'bmp';
  return null;
}

function looksLikeJson(bytes: Uint8Array): boolean {
  const start = Buffer.from(bytes)
    .toString('utf8')
    .replace(/^\uFEFF/u, '')
    .trimStart();
  return start.startsWith('{') || start.startsWith('[');
}

function looksLikeMd5(path: string, bytes: Uint8Array): boolean {
  const extension = extname(path).toLocaleLowerCase('en-US');
  if (extension === '.md5' || extension === '.checksum' || extension === '.checksums')
    return true;
  const text = Buffer.from(bytes).toString('ascii');
  return /(?:^|\r?\n)\s*[a-f0-9]{32}(?:\s+[* ]?[^\r\n]+)?\s*(?:\r?\n|$)/iu.test(text);
}

async function classifyFile(path: string): Promise<DetectedFileKind> {
  const handle = await open(path, 'r');
  try {
    const buffer = Buffer.alloc(4096);
    const { bytesRead } = await handle.read(buffer, 0, buffer.length, 0);
    const bytes = buffer.subarray(0, bytesRead);
    const signature = detectBySignature(bytes);
    if (signature !== null) return signature;
    if (looksLikeMd5(path, bytes)) return 'md5';
    if (looksLikeJson(bytes)) return 'json';
    const extension = extname(path).toLocaleLowerCase('en-US');
    if (['.db', '.sqlite', '.sqlite3'].includes(extension)) return 'unsupported-store';
    if (['.7z', '.rar', '.tar', '.gz', '.tgz'].includes(extension)) return 'archive';
    if (
      extension.length === 0 &&
      /(?:^|[\\/._-])(db|database|databases|store|cache|data)(?:$|[\\/._-])/iu.test(path)
    )
      return 'unsupported-store';
    return 'other';
  } finally {
    await handle.close();
  }
}

export function isMediaFile(file: ScannedFile): boolean {
  return ['jpeg', 'png', 'gif', 'webp', 'bmp'].includes(file.kind);
}

export async function scanLocalPackage(sourceRoot: string): Promise<ScannedFile[]> {
  const root = resolve(sourceRoot);
  const rootStats = await stat(root);
  if (!rootStats.isDirectory())
    throw new Error('The local package source must be a directory.');
  const directories = [root];
  const files: ScannedFile[] = [];
  while (directories.length > 0) {
    const directory = directories.pop();
    if (directory === undefined) break;
    const entries = [];
    const iterator = await opendir(directory);
    for await (const entry of iterator) entries.push(entry);
    entries.sort((left, right) => left.name.localeCompare(right.name, 'en-US'));
    for (const entry of entries) {
      const path = resolve(directory, entry.name);
      if (entry.isSymbolicLink()) continue;
      if (entry.isDirectory()) {
        directories.push(path);
        continue;
      }
      if (!entry.isFile()) continue;
      const [kind, metadata] = await Promise.all([classifyFile(path), stat(path)]);
      const relativePath = relative(root, path).replaceAll('\\', '/');
      files.push({
        relativePath,
        absolutePath: path,
        size: metadata.size,
        kind,
        mimeType: mediaMimeTypes[kind] ?? null,
        extensionless: extname(path).length === 0,
      });
    }
  }
  return files.toSorted((left, right) => left.relativePath.localeCompare(right.relativePath));
}
