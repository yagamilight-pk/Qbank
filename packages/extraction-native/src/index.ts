import {
  err,
  ok,
  type ExtractionAdapter,
  type MethodAvailability,
  type Result,
} from '@stepwise/domain';
import type { NormalizedQuestion } from '@stepwise/schemas';
import { validateQuestion } from '@stepwise/validation';

export class NativeExtractionAdapter implements ExtractionAdapter {
  readonly method = 'native' as const;
  readonly #captureHierarchy: (reference: string) => Promise<string>;
  readonly #mapper: (xml: string, reference: string) => NormalizedQuestion;
  readonly #probeHierarchy: () => Promise<string>;

  constructor(options: {
    captureHierarchy: (reference: string) => Promise<string>;
    mapper: (xml: string, reference: string) => NormalizedQuestion;
    probeHierarchy: () => Promise<string>;
  }) {
    this.#captureHierarchy = options.captureHierarchy;
    this.#mapper = options.mapper;
    this.#probeHierarchy = options.probeHierarchy;
  }

  async probe(): Promise<MethodAvailability> {
    const hierarchy = await this.#probeHierarchy();
    const available = /resource-id=|content-desc=|text=/u.test(hierarchy);
    return {
      method: this.method,
      available,
      evidence: available ? 'Question-like accessibility nodes are present.' : '',
      unavailableReason: available
        ? null
        : 'The native hierarchy does not expose readable question nodes.',
    };
  }

  async extract(reference: string): Promise<Result<NormalizedQuestion>> {
    try {
      const xml = await this.#captureHierarchy(reference);
      return ok(validateQuestion(this.#mapper(xml, reference), { screenSource: xml }).question);
    } catch (cause) {
      return err({
        code: 'NATIVE_EXTRACTION_FAILED',
        message: `Native extraction failed for ${reference}.`,
        technicalDetails: cause instanceof Error ? cause.message : String(cause),
        recoverable: true,
      });
    }
  }
}
