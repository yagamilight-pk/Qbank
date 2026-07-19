import { describe, expect, it } from 'vitest';
import { createPilotFixture } from '@stepwise/test-fixtures';
import { MockExtractionEngine } from '@stepwise/extraction-core';
import { classifyScreen, evaluatePilotGate, recommendExtractionMethod } from './index';

describe('screen classification', () => {
  it.each([
    ['Sign in with your password', 'login'],
    ['Session expired. Sign in again.', 'session-expired'],
    ['Upgrade subscription to continue', 'subscription'],
    ['question_stem option_a', 'question'],
    ['educational objective explanation', 'explanation'],
    ['unrecognized blank canvas', 'unexpected'],
  ])('classifies %s as %s', (source, expected) => {
    expect(classifyScreen(source)).toBe(expected);
  });
});

describe('method priority and pilot gate', () => {
  it('recommends the highest-priority viable permitted method', () => {
    expect(
      recommendExtractionMethod([
        { method: 'native', available: true, evidence: 'native', unavailableReason: null },
        { method: 'api', available: true, evidence: 'json', unavailableReason: null },
        { method: 'local', available: false, evidence: '', unavailableReason: 'none' },
      ])?.method,
    ).toBe('api');
  });

  it('runs exactly 50 diverse fixtures and accepts the safe synthetic pilot', () => {
    expect(createPilotFixture()).toHaveLength(50);
    const pilot = new MockExtractionEngine().runPilot();
    expect(pilot.metrics.attempted).toBe(50);
    expect(pilot.metrics.complete).toBeGreaterThanOrEqual(48);
    expect(pilot.metrics.accepted).toBe(true);
    const rejected = evaluatePilotGate({
      metrics: { ...pilot.metrics, complete: 47 },
      correctAnswerReliable: true,
      failuresUnderstood: true,
      retryPathsDocumented: true,
      silentTruncationDetected: false,
      resumeVerified: true,
      mediaTrackingVerified: true,
      hashingVerified: true,
    });
    expect(rejected.accepted).toBe(false);
    expect(rejected.reasons[0]).toContain('48');
  });
});
