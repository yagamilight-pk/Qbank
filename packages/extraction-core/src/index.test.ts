import { describe, expect, it } from 'vitest';
import {
  CAPTURE_STAGES,
  OneQuestionCaptureMachine,
  mergeScrollSegments,
  rankSelectors,
} from './index';
import { createSyntheticQuestion } from '@stepwise/test-fixtures';

describe('one-question state machine', () => {
  it('allows only ordered capture transitions', () => {
    const machine = new OneQuestionCaptureMachine();
    machine.start();
    expect(() => machine.advance('submit-answer')).toThrow(/Invalid capture transition/u);
    for (const stage of CAPTURE_STAGES.slice(1)) machine.advance(stage);
    machine.attachRecord(createSyntheticQuestion(1));
    expect(machine.decide('approve').status).toBe('approved');
  });
});

describe('selector ranking', () => {
  it('uses resource ID, accessibility, semantic, text, XPath, then coordinates', () => {
    expect(
      rankSelectors([
        { type: 'coordinates', value: '10,20' },
        { type: 'xpath', value: '//node[1]' },
        { type: 'text', value: 'Submit' },
        { type: 'accessibility', value: 'Submit answer' },
        { type: 'resource-id', value: 'id/submit' },
        { type: 'semantic', value: 'button[type=submit]' },
      ]).map((entry) => entry.type),
    ).toEqual(['resource-id', 'accessibility', 'semantic', 'text', 'xpath', 'coordinates']);
  });
});

describe('scroll-segment capture', () => {
  it('deduplicates overlap, preserves evidence, and confirms the end', () => {
    const result = mergeScrollSegments([
      {
        text: 'First sentence. Shared overlap.',
        evidencePath: 'segment-1.png',
        reachedEnd: false,
      },
      {
        text: 'Shared overlap. Final sentence.',
        evidencePath: 'segment-2.png',
        reachedEnd: true,
      },
    ]);
    expect(result.text).toBe('First sentence. Shared overlap. Final sentence.');
    expect(result.evidencePaths).toEqual(['segment-1.png', 'segment-2.png']);
    expect(result.overlapCharactersRemoved).toBeGreaterThan(0);
    expect(result.complete).toBe(true);
  });

  it('never treats visible partial text as complete without end evidence', () => {
    const result = mergeScrollSegments([
      {
        text: 'Only the visible explanation',
        evidencePath: 'segment-1.png',
        reachedEnd: false,
      },
    ]);
    expect(result.complete).toBe(false);
    expect(result.warnings).toContain('SCROLL_END_NOT_CONFIRMED');
  });
});
