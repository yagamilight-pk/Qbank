import {
  err,
  ok,
  type ExtractionAdapter,
  type MethodAvailability,
  type Result,
} from '@stepwise/domain';
import type { NormalizedQuestion } from '@stepwise/schemas';
import { validateQuestion } from '@stepwise/validation';

export class WebViewExtractionAdapter implements ExtractionAdapter {
  readonly method = 'webview' as const;
  readonly #captureHtml: (reference: string) => Promise<string>;
  readonly #mapper: (html: string, reference: string) => NormalizedQuestion;
  readonly #contexts: () => Promise<string[]>;

  constructor(options: {
    captureHtml: (reference: string) => Promise<string>;
    mapper: (html: string, reference: string) => NormalizedQuestion;
    contexts: () => Promise<string[]>;
  }) {
    this.#captureHtml = options.captureHtml;
    this.#mapper = options.mapper;
    this.#contexts = options.contexts;
  }

  async probe(): Promise<MethodAvailability> {
    const contexts = await this.#contexts();
    const webview = contexts.find((context) => context.startsWith('WEBVIEW_'));
    return {
      method: this.method,
      available: webview !== undefined,
      evidence: webview ?? '',
      unavailableReason:
        webview === undefined ? 'Appium exposes no readable WebView context.' : null,
    };
  }

  async extract(reference: string): Promise<Result<NormalizedQuestion>> {
    try {
      const html = await this.#captureHtml(reference);
      return ok(validateQuestion(this.#mapper(html, reference)).question);
    } catch (cause) {
      return err({
        code: 'WEBVIEW_EXTRACTION_FAILED',
        message: `WebView extraction failed for ${reference}.`,
        technicalDetails: cause instanceof Error ? cause.message : String(cause),
        recoverable: true,
      });
    }
  }
}
