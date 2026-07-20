import { readFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import {
  err,
  ok,
  type ExtractionAdapter,
  type MethodAvailability,
  type Result,
} from '@stepwise/domain';
import { normalizedQuestionSchema, type NormalizedQuestion } from '@stepwise/schemas';
import { validateQuestion } from '@stepwise/validation';

export * from './mapping';
export * from './media';
export * from './pipeline';
export * from './scanner';
export * from './sqlite';
export * from './types';

export class LocalJsonlAdapter implements ExtractionAdapter {
  readonly method = 'local' as const;
  readonly #path: string;

  constructor(path: string) {
    this.#path = path;
  }

  async probe(): Promise<MethodAvailability> {
    const available = existsSync(this.#path);
    return {
      method: this.method,
      available,
      evidence: available ? `Authorized local JSONL exists at ${this.#path}.` : '',
      unavailableReason: available
        ? null
        : 'No accessible authorized local package was selected.',
    };
  }

  async extract(reference: string): Promise<Result<NormalizedQuestion>> {
    try {
      const lines = (await readFile(this.#path, 'utf8')).split(/\r?\n/u).filter(Boolean);
      for (const line of lines) {
        const candidate = normalizedQuestionSchema.parse(JSON.parse(line));
        if (candidate.source.questionId === reference)
          return ok(validateQuestion(candidate).question);
      }
      return err({
        code: 'LOCAL_RECORD_NOT_FOUND',
        message: `Local record ${reference} was not found.`,
        recoverable: true,
      });
    } catch (cause) {
      return err({
        code: 'LOCAL_PACKAGE_INVALID',
        message: 'The authorized local package could not be parsed.',
        technicalDetails: cause instanceof Error ? cause.message : String(cause),
        recoverable: true,
      });
    }
  }
}
