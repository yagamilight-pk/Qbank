import { createHash } from 'node:crypto';
import type { NormalizedQuestion } from '@stepwise/schemas';

function provisionalHash(seed: string): `sha256:${string}` {
  return `sha256:${createHash('sha256').update(seed).digest('hex')}`;
}

const subjects = ['Cardiology', 'Neurology', 'Pathology', 'Pharmacology', 'Pediatrics'];
const topics = ['Hemodynamics', 'Localization', 'Inflammation', 'Mechanism', 'Development'];

export function createSyntheticQuestion(
  index = 1,
  options: {
    explanationStatus?: 'present' | 'missing' | 'incomplete';
    mediaStatus?: 'available' | 'missing' | 'failed' | 'pending';
    extractionMethod?: 'local' | 'api' | 'webview' | 'native' | 'ocr' | 'hybrid';
    longForm?: boolean;
  } = {},
): NormalizedQuestion {
  const explanationStatus = options.explanationStatus ?? 'present';
  const optionCount = 4 + (index % 3);
  const labels = ['A', 'B', 'C', 'D', 'E', 'F'];
  const stem = options.longForm
    ? `A ${42 + index}-year-old patient presents with a carefully documented sequence of findings. Which mechanism best accounts for the combined clinical and laboratory pattern in synthetic case ${index}?`
    : `Which finding best explains synthetic clinical case ${index}?`;
  const explanation =
    explanationStatus === 'missing'
      ? null
      : explanationStatus === 'incomplete'
        ? 'The first part of the explanation is visible.'
        : `Choice B is correct because the synthetic findings in case ${index} follow the expected mechanism. The remaining choices conflict with the stated timing, anatomy, or physiology.`;
  const question: NormalizedQuestion = {
    schemaVersion: '1.0.0',
    source: {
      provider: 'Stepwise Synthetic Provider',
      bank: 'Synthetic Validation Bank',
      questionId: `SYN-${String(index).padStart(5, '0')}`,
      sourceUrl: null,
      extractedAt: new Date(Date.UTC(2026, 6, 19, 4, 0, index % 60)).toISOString(),
      contentHash: provisionalHash(`synthetic-${index}`),
      extractionMethod: options.extractionMethod ?? 'api',
    },
    classification: {
      subject: subjects[index % subjects.length] ?? 'General',
      system: index % 2 === 0 ? 'Cardiovascular' : 'Nervous system',
      topic: topics[index % topics.length] ?? 'General',
      tags: index % 5 === 0 ? ['table'] : [],
    },
    content: {
      stemHtml: `<p>${stem}</p>`,
      stemText: stem,
      explanationHtml: explanation === null ? null : `<p>${explanation}</p>`,
      explanationText: explanation,
      explanationStatus,
      educationalObjectiveHtml:
        '<p>Connect the observed pattern to the underlying mechanism.</p>',
      educationalObjectiveText: 'Connect the observed pattern to the underlying mechanism.',
      references: [{ label: 'Synthetic reference, chapter 4', url: null }],
    },
    options: labels.slice(0, optionCount).map((label, optionIndex) => ({
      label,
      textHtml: `<p>Synthetic option ${label} for case ${index}</p>`,
      textPlain: `Synthetic option ${label} for case ${index}`,
      isCorrect: optionIndex === 1,
      explanationHtml:
        index % 7 === 0
          ? `<p>Why option ${label} is ${optionIndex === 1 ? 'right' : 'wrong'}.</p>`
          : null,
      explanationText:
        index % 7 === 0
          ? `Why option ${label} is ${optionIndex === 1 ? 'right' : 'wrong'}.`
          : null,
    })),
    media:
      index % 4 === 0
        ? [
            {
              id: `media-${index}`,
              type: 'image',
              sourceUrl: `https://fixtures.invalid/media/${index}.png`,
              localPath:
                options.mediaStatus === 'available' ? `media/media-${index}.png` : null,
              mimeType: 'image/png',
              sha256:
                options.mediaStatus === 'available' ? provisionalHash(`media-${index}`) : null,
              status: options.mediaStatus ?? 'available',
            },
          ]
        : [],
    provenance: {
      fieldMethods: {
        'content.stemText': options.extractionMethod ?? 'api',
        options: options.extractionMethod ?? 'api',
        'content.explanationText': options.extractionMethod ?? 'api',
      },
      evidencePaths: [
        `captures/SYN-${String(index).padStart(5, '0')}/before.png`,
        `captures/SYN-${String(index).padStart(5, '0')}/result.png`,
        `captures/SYN-${String(index).padStart(5, '0')}/explanation.xml`,
      ],
      selectorProfileVersion: 'synthetic-1.0.0',
      fallbackReason: null,
      fallbackFields: [],
      requiresHumanReview: options.extractionMethod === 'ocr',
    },
    validation: { status: 'valid', errors: [], warnings: [] },
    questionType: 'single-best-answer',
  };
  return question;
}

export function createPilotFixture(): NormalizedQuestion[] {
  return Array.from({ length: 50 }, (_, offset) => {
    const index = offset + 1;
    if (index === 49) return createSyntheticQuestion(index, { explanationStatus: 'missing' });
    if (index === 50) return createSyntheticQuestion(index, { extractionMethod: 'ocr' });
    return createSyntheticQuestion(index, { longForm: index % 6 === 0 });
  });
}

export const syntheticNativeHierarchy = `<?xml version="1.0" encoding="UTF-8"?>
<hierarchy rotation="0">
  <node resource-id="com.stepwise.synthetic:id/question_stem" class="android.widget.TextView" text="Which finding best explains synthetic clinical case 1?" bounds="[64,180][984,360]" />
  <node resource-id="com.stepwise.synthetic:id/option_a" content-desc="Option A" text="Synthetic option A for case 1" bounds="[64,410][984,492]" />
  <node resource-id="com.stepwise.synthetic:id/option_b" content-desc="Option B" text="Synthetic option B for case 1" bounds="[64,510][984,592]" />
  <node resource-id="com.stepwise.synthetic:id/submit" content-desc="Submit answer" text="Submit" bounds="[64,1500][984,1600]" />
</hierarchy>`;

export const syntheticWebViewHtml = `<!doctype html><html><body><article data-question-id="SYN-00001"><h1>Which finding best explains synthetic clinical case 1?</h1><ol><li data-label="A">Synthetic option A for case 1</li><li data-label="B">Synthetic option B for case 1</li></ol></article></body></html>`;
