import { randomUUID } from 'node:crypto';
import { chmod, mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import { dirname } from 'node:path';
import { safeStorage } from 'electron';
import type { SecretStore } from '@stepwise/domain';

export type EncryptionProvider = {
  isEncryptionAvailable(): boolean;
  encryptString(value: string): Buffer;
  decryptString(value: Buffer): string;
};

const electronEncryption: EncryptionProvider = {
  isEncryptionAvailable: () => safeStorage.isEncryptionAvailable(),
  encryptString: (value) => safeStorage.encryptString(value),
  decryptString: (value) => safeStorage.decryptString(value),
};

type SecretEnvelope = Record<string, string>;

/**
 * Main-process-only secret storage. Electron safeStorage delegates encryption
 * to DPAPI on Windows and the platform keychain/libsecret on supported systems.
 * The file contains ciphertext only; renderer code never receives this object.
 */
export class SafeStorageSecretStore implements SecretStore {
  readonly #filePath: string;
  readonly #encryption: EncryptionProvider;

  constructor(filePath: string, encryption: EncryptionProvider = electronEncryption) {
    this.#filePath = filePath;
    this.#encryption = encryption;
  }

  isAvailable(): boolean {
    return this.#encryption.isEncryptionAvailable();
  }

  async get(key: string): Promise<string | null> {
    this.#assertReady();
    const envelope = await this.#read();
    const encrypted = envelope[key];
    return encrypted === undefined
      ? null
      : this.#encryption.decryptString(Buffer.from(encrypted, 'base64'));
  }

  async set(key: string, value: string): Promise<void> {
    this.#assertKey(key);
    this.#assertReady();
    const envelope = await this.#read();
    envelope[key] = this.#encryption.encryptString(value).toString('base64');
    await this.#write(envelope);
  }

  async delete(key: string): Promise<void> {
    this.#assertKey(key);
    this.#assertReady();
    const envelope = await this.#read();
    const { [key]: _removed, ...remaining } = envelope;
    void _removed;
    await this.#write(remaining);
  }

  #assertReady(): void {
    if (!this.#encryption.isEncryptionAvailable()) {
      throw new Error(
        'The operating-system credential store is unavailable; refusing plaintext secret storage.',
      );
    }
  }

  #assertKey(key: string): void {
    if (!/^[A-Za-z0-9._-]{1,128}$/u.test(key))
      throw new Error('Secret keys must be short names, not filesystem paths.');
  }

  async #read(): Promise<SecretEnvelope> {
    try {
      const raw = await readFile(this.#filePath, 'utf8');
      const parsed: unknown = JSON.parse(raw);
      if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed))
        throw new Error('Invalid secret envelope.');
      return Object.fromEntries(
        Object.entries(parsed).filter(
          (entry): entry is [string, string] => typeof entry[1] === 'string',
        ),
      );
    } catch (cause) {
      if ((cause as NodeJS.ErrnoException).code === 'ENOENT') return {};
      throw new Error(
        `Could not read encrypted secret envelope: ${cause instanceof Error ? cause.message : String(cause)}`,
        { cause },
      );
    }
  }

  async #write(envelope: SecretEnvelope): Promise<void> {
    await mkdir(dirname(this.#filePath), { recursive: true });
    const temporaryPath = `${this.#filePath}.${randomUUID()}.tmp`;
    await writeFile(temporaryPath, `${JSON.stringify(envelope, null, 2)}\n`, {
      encoding: 'utf8',
      mode: 0o600,
    });
    try {
      await chmod(temporaryPath, 0o600);
      await rename(temporaryPath, this.#filePath);
    } catch (cause) {
      try {
        await rename(temporaryPath, this.#filePath);
      } catch {
        throw cause;
      }
    }
  }
}
