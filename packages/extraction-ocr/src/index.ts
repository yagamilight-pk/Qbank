import {
  err,
  type ExtractionAdapter,
  type MethodAvailability,
  type Result,
} from '@stepwise/domain';
import type { NormalizedQuestion } from '@stepwise/schemas';

export type OcrProvider = {
  recognize(imagePath: string): Promise<{ text: string; confidence: number }>;
};

export class OcrExtractionAdapter implements ExtractionAdapter {
  readonly method = 'ocr' as const;
  readonly #provider: OcrProvider | null;
  readonly #enabled: boolean;

  constructor(options: { provider?: OcrProvider; enabled?: boolean } = {}) {
    this.#provider = options.provider ?? null;
    this.#enabled = options.enabled ?? false;
  }

  async probe(): Promise<MethodAvailability> {
    const available = this.#enabled && this.#provider !== null;
    return {
      method: this.method,
      available,
      evidence: available ? 'A local OCR provider was explicitly enabled.' : '',
      unavailableReason: available
        ? null
        : 'OCR is disabled by default and requires an explicitly configured local provider.',
    };
  }

  async extract(_reference: string): Promise<Result<NormalizedQuestion>> {
    return err({
      code: 'OCR_REQUIRES_FIELD_ADAPTER',
      message:
        'OCR may derive only explicitly approved fallback fields; it cannot create a complete record implicitly.',
      recoverable: true,
      remediation:
        'Configure field-level OCR mapping and retain screenshot provenance for human review.',
    });
  }
}
