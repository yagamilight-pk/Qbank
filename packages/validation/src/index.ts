import { createHash } from 'node:crypto';
import { classifyScreen, type ScreenState } from '@stepwise/domain';
import {
  normalizedQuestionSchema,
  type ExtractionMethod,
  type NormalizedQuestion,
  type ValidationIssue,
} from '@stepwise/schemas';

const suspiciousOcrCharacters = /[¦¬]{2,}|[A-Za-z]\d[A-Za-z]|\d[IlO]\d/u;
const placeholderText = /^(question|loading|please wait|no data|undefined|null|error)$/iu;

function decodeHtmlEntities(value: string): string {
  const named: Record<string, string> = {
    amp: '&',
    apos: "'",
    gt: '>',
    lt: '<',
    nbsp: ' ',
    quot: '"',
  };
  return value.replace(/&(#x?[0-9a-f]+|[a-z]+);/giu, (entity, token: string) => {
    if (token.startsWith('#x'))
      return String.fromCodePoint(Number.parseInt(token.slice(2), 16));
    if (token.startsWith('#')) return String.fromCodePoint(Number.parseInt(token.slice(1), 10));
    return named[token.toLowerCase()] ?? entity;
  });
}

export function htmlToPlainText(value: string): string {
  return normalizeText(
    decodeHtmlEntities(
      value
        .replace(/<\s*br\s*\/?>/giu, '\n')
        .replace(/<\/(p|div|li|tr|h[1-6])\s*>/giu, '\n')
        .replace(/<[^>]*>/gu, ''),
    ),
  );
}

export function normalizeText(value: string): string {
  return value
    .normalize('NFC')
    .replace(/\r\n?/gu, '\n')
    .replace(/[\u00A0\u2000-\u200A\u202F\u205F\u3000]/gu, ' ')
    .split('\n')
    .map((line) => line.replace(/[ \t]+/gu, ' ').trim())
    .filter((line, index, lines) => line.length > 0 || lines[index - 1]?.length !== 0)
    .join('\n')
    .trim();
}

export type CanonicalQuestionContent = {
  schema: 'stepwise-question-content-v1';
  provider: string;
  bank: string;
  questionType: string;
  stem: string;
  options: {
    label: string;
    text: string;
    correct: boolean;
    explanation: string;
  }[];
  explanation: string;
  educationalObjective: string;
  references: { label: string; url: string }[];
  media: { id: string; sourceUrl: string; sha256: string }[];
};

export function canonicalizeQuestion(question: NormalizedQuestion): CanonicalQuestionContent {
  const stem = normalizeText(
    question.content.stemText ||
      (question.content.stemHtml === null ? '' : htmlToPlainText(question.content.stemHtml)),
  );
  const explanation = normalizeText(
    question.content.explanationText ||
      (question.content.explanationHtml === null
        ? ''
        : htmlToPlainText(question.content.explanationHtml)),
  );
  return {
    schema: 'stepwise-question-content-v1',
    provider: normalizeText(question.source.provider).toLocaleLowerCase('en-US'),
    bank: normalizeText(question.source.bank).toLocaleLowerCase('en-US'),
    questionType: question.questionType,
    stem,
    options: question.options.map((option) => ({
      label: normalizeText(option.label).toLocaleUpperCase('en-US'),
      text: normalizeText(
        option.textPlain || (option.textHtml === null ? '' : htmlToPlainText(option.textHtml)),
      ),
      correct: option.isCorrect,
      explanation: normalizeText(
        option.explanationText ||
          (option.explanationHtml === null ? '' : htmlToPlainText(option.explanationHtml)),
      ),
    })),
    explanation,
    educationalObjective: normalizeText(
      question.content.educationalObjectiveText ||
        (question.content.educationalObjectiveHtml === null
          ? ''
          : htmlToPlainText(question.content.educationalObjectiveHtml)),
    ),
    references: question.content.references.map((reference) => ({
      label: normalizeText(reference.label),
      url: reference.url ?? '',
    })),
    media: question.media.map((media) => ({
      id: normalizeText(media.id),
      sourceUrl: media.sourceUrl ?? '',
      sha256: media.sha256 ?? '',
    })),
  };
}

export function hashQuestionContent(question: NormalizedQuestion): `sha256:${string}` {
  const serialized = JSON.stringify(canonicalizeQuestion(question));
  return `sha256:${createHash('sha256').update(serialized, 'utf8').digest('hex')}`;
}

export function hashQuestionStem(question: NormalizedQuestion): `sha256:${string}` {
  const stem = normalizeText(
    question.content.stemText ||
      (question.content.stemHtml === null ? '' : htmlToPlainText(question.content.stemHtml)),
  )
    .toLocaleLowerCase('en-US')
    .replace(/[\p{P}\p{S}]+/gu, ' ')
    .replace(/\s+/gu, ' ')
    .trim();
  return `sha256:${createHash('sha256').update(stem, 'utf8').digest('hex')}`;
}

function issue(
  code: string,
  severity: 'warning' | 'error',
  fieldPath: string,
  message: string,
  suggestedResolution: string,
  evidenceReference: string | null = null,
): ValidationIssue {
  return { code, severity, fieldPath, message, suggestedResolution, evidenceReference };
}

function hasObviouslyMalformedHtml(value: string | null): boolean {
  if (value === null) return false;
  if (/<[^>]*$/u.test(value)) return true;
  const opens = [...value.matchAll(/<([a-z][a-z0-9]*)\b[^>]*>/giu)]
    .map((match) => match[1]?.toLowerCase())
    .filter((tag) => tag !== undefined && !['br', 'img', 'hr', 'meta', 'input'].includes(tag));
  const closes = [...value.matchAll(/<\/([a-z][a-z0-9]*)\s*>/giu)].map((match) =>
    match[1]?.toLowerCase(),
  );
  return closes.length > opens.length;
}

export type ValidationContext = {
  knownSourceIds?: ReadonlySet<string>;
  knownContentHashes?: ReadonlySet<string>;
  similarStemHashes?: ReadonlySet<string>;
  expectedOptionCount?: number;
  previousExtractionMethod?: ExtractionMethod | null;
  methodChangeReason?: string | null;
  screenSource?: string | null;
  evidenceReference?: string | null;
  requireOptions?: boolean;
  requireCorrectAnswer?: boolean;
};

export type ValidationResult = {
  question: NormalizedQuestion;
  screenState: ScreenState | null;
};

export function validateQuestion(
  input: NormalizedQuestion,
  context: ValidationContext = {},
): ValidationResult {
  const parsed = normalizedQuestionSchema.safeParse(input);
  if (!parsed.success) {
    const details = parsed.error.issues.map(
      (entry) => `${entry.path.join('.')}: ${entry.message}`,
    );
    throw new Error(`Question does not match schema: ${details.join('; ')}`);
  }
  const question = structuredClone(parsed.data);
  const errors: ValidationIssue[] = [];
  const warnings: ValidationIssue[] = [];
  const evidence = context.evidenceReference ?? question.provenance.evidencePaths[0] ?? null;
  const addError = (...args: Parameters<typeof issue>) => errors.push(issue(...args));
  const addWarning = (...args: Parameters<typeof issue>) => warnings.push(issue(...args));

  question.content.stemText = normalizeText(
    question.content.stemText ||
      (question.content.stemHtml === null ? '' : htmlToPlainText(question.content.stemHtml)),
  );
  if (question.content.explanationText !== null) {
    question.content.explanationText = normalizeText(question.content.explanationText);
  } else if (question.content.explanationHtml !== null) {
    question.content.explanationText = htmlToPlainText(question.content.explanationHtml);
  }
  for (const option of question.options) {
    option.label = normalizeText(option.label);
    option.textPlain = normalizeText(
      option.textPlain || (option.textHtml === null ? '' : htmlToPlainText(option.textHtml)),
    );
  }

  if (question.source.questionId.trim().length === 0) {
    addError(
      'SOURCE_ID_REQUIRED',
      'error',
      'source.questionId',
      'A stable source question ID or reproducible reference is required.',
      'Map a stable source identifier before accepting the record.',
      evidence,
    );
  }
  if (
    question.content.stemText.length === 0 ||
    placeholderText.test(question.content.stemText)
  ) {
    addError(
      'STEM_REQUIRED',
      'error',
      'content.stemText',
      'The captured question stem is empty or looks like placeholder content.',
      'Re-open the question screen and recapture the complete stem.',
      evidence,
    );
  }
  const requireOptions = context.requireOptions ?? true;
  const requireCorrectAnswer = context.requireCorrectAnswer ?? requireOptions;
  if (requireOptions && question.options.length < 2) {
    addError(
      'OPTIONS_TOO_FEW',
      'error',
      'options',
      'At least two answer options are required.',
      'Capture the full option container and verify the final option is present.',
      evidence,
    );
  }
  if (requireOptions && question.options.some((option) => option.textPlain.length === 0)) {
    addError(
      'OPTION_TEXT_EMPTY',
      'error',
      'options',
      'One or more answer options have empty text.',
      'Correct the option selector and recapture the record.',
      evidence,
    );
  }
  const labels = question.options.map((option) => option.label.toLocaleUpperCase('en-US'));
  if (requireOptions && new Set(labels).size !== labels.length) {
    addError(
      'OPTION_LABEL_DUPLICATE',
      'error',
      'options',
      'Option labels must be unique.',
      'Inspect the option-label selector and assign each option once.',
      evidence,
    );
  }
  const correctCount = question.options.filter((option) => option.isCorrect).length;
  if (
    requireCorrectAnswer &&
    question.questionType === 'single-best-answer' &&
    correctCount !== 1
  ) {
    addError(
      'CORRECT_ANSWER_COUNT',
      'error',
      'options',
      `Expected exactly one correct answer but found ${correctCount}.`,
      'Capture the submitted result state and verify the correct-answer marker.',
      evidence,
    );
  }
  if (
    requireCorrectAnswer &&
    question.questionType === 'multiple-response' &&
    correctCount < 1
  ) {
    addError(
      'MULTIPLE_RESPONSE_CORRECT_REQUIRED',
      'error',
      'options',
      'A multiple-response question must mark at least one correct answer.',
      'Verify the question type and correct-answer markers.',
      evidence,
    );
  }
  if (requireOptions && ![4, 5, 6].includes(question.options.length)) {
    addWarning(
      'OPTION_COUNT_UNEXPECTED',
      'warning',
      'options',
      `The record has ${question.options.length} options, outside the expected pilot distribution.`,
      'Compare the first and final options against source evidence.',
      evidence,
    );
  }
  if (
    context.expectedOptionCount !== undefined &&
    question.options.length < context.expectedOptionCount
  ) {
    addError(
      'OPTION_FINAL_MISSING',
      'error',
      'options',
      `Captured ${question.options.length} options but source evidence expects ${context.expectedOptionCount}.`,
      'Scroll the full option container and verify the final option against source evidence.',
      evidence,
    );
  }
  if (
    question.content.explanationStatus === 'present' &&
    (question.content.explanationText?.length ?? 0) < 40
  ) {
    addWarning(
      'EXPLANATION_SUSPICIOUSLY_SHORT',
      'warning',
      'content.explanationText',
      'The explanation is marked present but is suspiciously short.',
      'Check for a scroll container, lazy rendering, or a structured explanation field.',
      evidence,
    );
  }
  if (question.content.explanationStatus !== 'present') {
    addWarning(
      'EXPLANATION_NOT_COMPLETE',
      'warning',
      'content.explanationStatus',
      `Explanation status is ${question.content.explanationStatus}.`,
      'Retry the explanation capture or route the record to review.',
      evidence,
    );
  }
  if (
    hasObviouslyMalformedHtml(question.content.stemHtml) ||
    hasObviouslyMalformedHtml(question.content.explanationHtml)
  ) {
    addWarning(
      'HTML_MALFORMED',
      'warning',
      'content',
      'Captured HTML appears malformed or truncated.',
      'Prefer the complete structured response or recapture all scroll segments.',
      evidence,
    );
  }
  if (question.media.some((media) => media.status !== 'available')) {
    addWarning(
      'MEDIA_UNAVAILABLE',
      'warning',
      'media',
      'One or more media references are missing, failed, or pending.',
      'Retry the media queue and verify the local file and checksum.',
      evidence,
    );
  }
  const allText = [
    question.content.stemText,
    question.content.explanationText ?? '',
    ...question.options.map((option) => option.textPlain),
  ].join('\n');
  if (allText.includes('\uFFFD')) {
    addWarning(
      'ENCODING_ANOMALY',
      'warning',
      'content',
      'Replacement characters indicate an encoding problem.',
      'Re-read the source using its declared character encoding.',
      evidence,
    );
  }
  const usesOcr =
    question.source.extractionMethod === 'ocr' ||
    Object.values(question.provenance.fieldMethods).some((method) => method === 'ocr');
  if (usesOcr) {
    addWarning(
      'OCR_REVIEW_REQUIRED',
      'warning',
      'provenance.fieldMethods',
      'OCR-derived medical text requires human review.',
      'Compare OCR-derived fields against screenshot evidence.',
      evidence,
    );
    if (suspiciousOcrCharacters.test(allText)) {
      addWarning(
        'OCR_SUSPICIOUS_CHARACTERS',
        'warning',
        'content',
        'Text contains characters commonly associated with OCR mistakes.',
        'Verify terminology, units, negations, superscripts, and answer labels.',
        evidence,
      );
    }
  }

  const screenState = context.screenSource ? classifyScreen(context.screenSource) : null;
  if (
    screenState !== null &&
    ['login', 'loading', 'error', 'subscription', 'session-expired', 'unexpected'].includes(
      screenState,
    )
  ) {
    addError(
      'SCREEN_NOT_QUESTION',
      'error',
      'provenance.evidencePaths',
      `The captured screen was classified as ${screenState}, not question content.`,
      'Restore the expected question state before extraction.',
      evidence,
    );
  }
  if (context.knownSourceIds?.has(question.source.questionId) === true) {
    addError(
      'SOURCE_ID_DUPLICATE',
      'error',
      'source.questionId',
      'This source question ID has already been accepted.',
      'Open the existing record or verify partition ownership.',
      evidence,
    );
  }
  const contentHash = hashQuestionContent(question);
  question.source.contentHash = contentHash;
  if (context.knownContentHashes?.has(contentHash) === true) {
    addWarning(
      'CONTENT_HASH_DUPLICATE',
      'warning',
      'source.contentHash',
      'Another record has the same canonical content hash.',
      'Compare source IDs and stems before approving either record.',
      evidence,
    );
  }
  const stemHash = hashQuestionStem(question);
  if (context.similarStemHashes?.has(stemHash) === true) {
    addWarning(
      'STEM_POSSIBLE_DUPLICATE',
      'warning',
      'content.stemText',
      'Another record has the same normalized question stem.',
      'Compare source identifiers, answer options, and source evidence before approval.',
      evidence,
    );
  }
  if (
    context.previousExtractionMethod !== undefined &&
    context.previousExtractionMethod !== null &&
    context.previousExtractionMethod !== question.source.extractionMethod &&
    !context.methodChangeReason
  ) {
    addError(
      'METHOD_CHANGE_UNEXPLAINED',
      'error',
      'source.extractionMethod',
      'The extraction method changed without a recorded reason.',
      'Record the primary failure, affected fields, and approved fallback method.',
      evidence,
    );
  }

  question.validation.errors = errors;
  question.validation.warnings = warnings;
  question.validation.status =
    errors.length > 0
      ? 'invalid'
      : warnings.length > 0 || question.provenance.requiresHumanReview
        ? 'needs-review'
        : 'valid';
  return { question, screenState };
}
