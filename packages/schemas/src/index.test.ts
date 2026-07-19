import { describe, expect, it } from 'vitest';
import { createProjectInputSchema, normalizedQuestionSchema } from './index';
import { createSyntheticQuestion } from '@stepwise/test-fixtures';

describe('normalized question schema', () => {
  it('accepts a complete synthetic question', () => {
    expect(normalizedQuestionSchema.parse(createSyntheticQuestion(1)).schemaVersion).toBe(
      '1.0.0',
    );
  });

  it('rejects a malformed content hash', () => {
    const question = createSyntheticQuestion(1);
    question.source.contentHash = 'sha256:not-a-hash';
    expect(() => normalizedQuestionSchema.parse(question)).toThrow();
  });
});

describe('project input schema', () => {
  it('trims operator input and enforces a real name', () => {
    expect(
      createProjectInputSchema.parse({
        displayName: '  Cardiology migration  ',
        providerName: ' Authorized Provider ',
        bankName: ' Main Bank ',
        mode: 'mock',
      }),
    ).toEqual({
      displayName: 'Cardiology migration',
      providerName: 'Authorized Provider',
      bankName: 'Main Bank',
      mode: 'mock',
    });
    expect(() =>
      createProjectInputSchema.parse({
        displayName: 'x',
        providerName: 'P',
        bankName: 'B',
        mode: 'mock',
      }),
    ).toThrow();
  });
});
