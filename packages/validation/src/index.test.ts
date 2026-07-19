import { describe, expect, it } from 'vitest';
import { createSyntheticQuestion } from '@stepwise/test-fixtures';
import {
  hashQuestionContent,
  hashQuestionStem,
  htmlToPlainText,
  normalizeText,
  validateQuestion,
} from './index';

describe('content normalization and hashing', () => {
  it('normalizes Unicode spaces, line endings, HTML, and insignificant spacing', () => {
    expect(normalizeText('  Alpha\u00a0 beta \r\n\r\n Gamma  ')).toBe('Alpha beta\n\nGamma');
    expect(htmlToPlainText('<p>Alpha&nbsp; beta</p><p>Gamma<br>delta</p>')).toBe(
      'Alpha beta\nGamma\ndelta',
    );
  });

  it('keeps hashes stable across timestamps and irrelevant formatting', () => {
    const left = createSyntheticQuestion(4);
    const right = structuredClone(left);
    right.source.extractedAt = '2030-01-01T00:00:00.000Z';
    right.content.stemText = `  ${right.content.stemText.replaceAll(' ', '   ')}  `;
    right.content.stemHtml = `<div>${right.content.stemText}</div>`;
    expect(hashQuestionContent(left)).toBe(hashQuestionContent(right));
  });

  it('detects meaningful content changes but not different source IDs', () => {
    const left = createSyntheticQuestion(4);
    const right = structuredClone(left);
    right.source.questionId = 'DIFFERENT-ID';
    expect(hashQuestionContent(left)).toBe(hashQuestionContent(right));
    right.options[0]!.textPlain = 'A clinically meaningful different answer';
    expect(hashQuestionContent(left)).not.toBe(hashQuestionContent(right));
  });
});

describe('deterministic validation', () => {
  it('rejects empty options and ambiguous correct answers', () => {
    const input = createSyntheticQuestion(2);
    input.options[0]!.textPlain = '';
    input.options[0]!.textHtml = null;
    input.options[1]!.isCorrect = false;
    const result = validateQuestion(input).question;
    expect(result.validation.status).toBe('invalid');
    expect(result.validation.errors.map((entry) => entry.code)).toEqual(
      expect.arrayContaining(['OPTION_TEXT_EMPTY', 'CORRECT_ANSWER_COUNT']),
    );
  });

  it('rejects a login screen and flags OCR provenance', () => {
    const input = createSyntheticQuestion(2, { extractionMethod: 'ocr' });
    const result = validateQuestion(input, { screenSource: 'Sign in again Password' }).question;
    expect(result.validation.errors.some((entry) => entry.code === 'SCREEN_NOT_QUESTION')).toBe(
      true,
    );
    expect(
      result.validation.warnings.some((entry) => entry.code === 'OCR_REVIEW_REQUIRED'),
    ).toBe(true);
  });

  it('detects duplicate source IDs, hashes, and unexplained method changes', () => {
    const input = createSyntheticQuestion(8);
    const hash = hashQuestionContent(input);
    const result = validateQuestion(input, {
      knownSourceIds: new Set([input.source.questionId]),
      knownContentHashes: new Set([hash]),
      previousExtractionMethod: 'native',
    }).question;
    expect(result.validation.errors.map((entry) => entry.code)).toEqual(
      expect.arrayContaining(['SOURCE_ID_DUPLICATE', 'METHOD_CHANGE_UNEXPLAINED']),
    );
    expect(
      result.validation.warnings.some((entry) => entry.code === 'CONTENT_HASH_DUPLICATE'),
    ).toBe(true);
  });

  it('flags a possible duplicate stem and a missing final option', () => {
    const input = createSyntheticQuestion(9);
    input.options.pop();
    const result = validateQuestion(input, {
      similarStemHashes: new Set([hashQuestionStem(input)]),
      expectedOptionCount: 4,
    }).question;
    expect(
      result.validation.errors.some((entry) => entry.code === 'OPTION_FINAL_MISSING'),
    ).toBe(true);
    expect(
      result.validation.warnings.some((entry) => entry.code === 'STEM_POSSIBLE_DUPLICATE'),
    ).toBe(true);
  });
});
