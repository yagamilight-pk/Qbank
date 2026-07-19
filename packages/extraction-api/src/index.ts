import {
  err,
  ok,
  type ExtractionAdapter,
  type MethodAvailability,
  type Result,
} from '@stepwise/domain';
import type { NormalizedQuestion } from '@stepwise/schemas';
import { validateQuestion } from '@stepwise/validation';

export type AuthorizedStructuredRequest = (reference: string) => Promise<unknown>;
export type StructuredQuestionMapper = (payload: unknown) => NormalizedQuestion;

export class StructuredApiAdapter implements ExtractionAdapter {
  readonly method = 'api' as const;
  readonly #request: AuthorizedStructuredRequest;
  readonly #mapper: StructuredQuestionMapper;
  readonly #available: () => Promise<{ available: boolean; evidence: string }>;

  constructor(options: {
    request: AuthorizedStructuredRequest;
    mapper: StructuredQuestionMapper;
    probe: () => Promise<{ available: boolean; evidence: string }>;
  }) {
    this.#request = options.request;
    this.#mapper = options.mapper;
    this.#available = options.probe;
  }

  async probe(): Promise<MethodAvailability> {
    const probe = await this.#available();
    return {
      method: this.method,
      available: probe.available,
      evidence: probe.evidence,
      unavailableReason: probe.available
        ? null
        : 'No permitted structured response is currently visible.',
    };
  }

  async extract(reference: string): Promise<Result<NormalizedQuestion>> {
    try {
      const payload = await this.#request(reference);
      return ok(validateQuestion(this.#mapper(payload)).question);
    } catch (cause) {
      return err({
        code: 'STRUCTURED_API_EXTRACTION_FAILED',
        message: `Structured extraction failed for ${reference}.`,
        technicalDetails: cause instanceof Error ? cause.message : String(cause),
        recoverable: true,
        remediation:
          'Preserve redacted response evidence and route the record to retry or review.',
      });
    }
  }
}
