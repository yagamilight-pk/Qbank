import { evaluatePilotGate, type MethodAvailability, type Result } from '@stepwise/domain';
import { err, ok } from '@stepwise/domain';
import type { NormalizedQuestion, PilotMetrics } from '@stepwise/schemas';
import { createPilotFixture, createSyntheticQuestion } from '@stepwise/test-fixtures';
import { validateQuestion, type ValidationContext } from '@stepwise/validation';

export const CAPTURE_STAGES = [
  'navigate',
  'capture-before',
  'detect-content',
  'select-option',
  'capture-selected',
  'submit-answer',
  'capture-result',
  'detect-correct-answer',
  'open-explanation',
  'capture-explanation',
  'capture-taxonomy-media',
  'normalize',
  'validate',
  'compare',
  'operator-decision',
] as const;

export type CaptureStage = (typeof CAPTURE_STAGES)[number];
export type CaptureStatus =
  'idle' | 'running' | 'awaiting-operator' | 'approved' | 'rejected' | 'failed';

export type CaptureSnapshot = {
  stage: CaptureStage;
  stageIndex: number;
  status: CaptureStatus;
  evidencePaths: string[];
  record: NormalizedQuestion | null;
  error: string | null;
};

export class OneQuestionCaptureMachine {
  #snapshot: CaptureSnapshot = {
    stage: 'navigate',
    stageIndex: 0,
    status: 'idle',
    evidencePaths: [],
    record: null,
    error: null,
  };

  start(): CaptureSnapshot {
    if (!['idle', 'failed', 'rejected'].includes(this.#snapshot.status)) {
      throw new Error('One-question capture is already active or complete.');
    }
    this.#snapshot = {
      ...this.#snapshot,
      stage: 'navigate',
      stageIndex: 0,
      status: 'running',
      error: null,
    };
    return this.snapshot();
  }

  advance(stage: CaptureStage, evidencePaths: string[] = []): CaptureSnapshot {
    if (this.#snapshot.status !== 'running') throw new Error('Capture is not running.');
    const expectedIndex = this.#snapshot.stageIndex + 1;
    if (CAPTURE_STAGES[expectedIndex] !== stage) {
      throw new Error(`Invalid capture transition from ${this.#snapshot.stage} to ${stage}.`);
    }
    this.#snapshot = {
      ...this.#snapshot,
      stage,
      stageIndex: expectedIndex,
      evidencePaths: [...this.#snapshot.evidencePaths, ...evidencePaths],
      status: stage === 'operator-decision' ? 'awaiting-operator' : 'running',
    };
    return this.snapshot();
  }

  attachRecord(record: NormalizedQuestion): CaptureSnapshot {
    if (this.#snapshot.stageIndex < CAPTURE_STAGES.indexOf('normalize')) {
      throw new Error('A normalized record cannot be attached before the normalize stage.');
    }
    this.#snapshot = { ...this.#snapshot, record };
    return this.snapshot();
  }

  decide(action: 'approve' | 'reject' | 'review'): CaptureSnapshot {
    if (this.#snapshot.status !== 'awaiting-operator' || this.#snapshot.record === null) {
      throw new Error('Capture is not ready for an operator decision.');
    }
    this.#snapshot = {
      ...this.#snapshot,
      status:
        action === 'approve'
          ? 'approved'
          : action === 'reject'
            ? 'rejected'
            : 'awaiting-operator',
    };
    return this.snapshot();
  }

  fail(message: string): CaptureSnapshot {
    this.#snapshot = { ...this.#snapshot, status: 'failed', error: message };
    return this.snapshot();
  }

  snapshot(): CaptureSnapshot {
    return structuredClone(this.#snapshot);
  }
}

export type SelectorCandidate = {
  type: 'resource-id' | 'accessibility' | 'semantic' | 'text' | 'xpath' | 'coordinates';
  value: string;
};

const selectorRanks: Record<SelectorCandidate['type'], number> = {
  'resource-id': 1,
  accessibility: 2,
  semantic: 3,
  text: 4,
  xpath: 5,
  coordinates: 6,
};

export function rankSelectors(candidates: readonly SelectorCandidate[]): SelectorCandidate[] {
  return [...candidates].toSorted((left, right) => {
    const rankDifference = selectorRanks[left.type] - selectorRanks[right.type];
    return rankDifference === 0 ? left.value.length - right.value.length : rankDifference;
  });
}

export type ScrollSegment = {
  text: string;
  evidencePath: string;
  reachedEnd: boolean;
};

export type MergedScrollContent = {
  text: string;
  evidencePaths: string[];
  overlapCharactersRemoved: number;
  complete: boolean;
  warnings: (
    | 'SCROLL_SEGMENT_EMPTY'
    | 'SCROLL_EVIDENCE_MISSING'
    | 'SCROLL_SEGMENT_NO_OVERLAP'
    | 'SCROLL_END_NOT_CONFIRMED'
  )[];
};

function normalizedSegmentText(value: string): string {
  return value
    .normalize('NFC')
    .replace(/\r\n?/gu, '\n')
    .replace(/[ \t]+/gu, ' ')
    .trim();
}

function largestOverlap(left: string, right: string, minimumLength: number): number {
  const maximum = Math.min(left.length, right.length);
  for (let length = maximum; length >= minimumLength; length -= 1) {
    if (left.endsWith(right.slice(0, length))) return length;
  }
  return 0;
}

/**
 * Merges text captured from a scroll container while retaining the evidence chain.
 * A run is complete only when the final segment explicitly confirms the end.
 */
export function mergeScrollSegments(
  segments: readonly ScrollSegment[],
  minimumOverlap = 8,
): MergedScrollContent {
  if (!Number.isSafeInteger(minimumOverlap) || minimumOverlap < 1) {
    throw new Error('minimumOverlap must be a positive integer.');
  }
  const warnings = new Set<MergedScrollContent['warnings'][number]>();
  const evidencePaths: string[] = [];
  let text = '';
  let overlapCharactersRemoved = 0;

  for (const segment of segments) {
    const current = normalizedSegmentText(segment.text);
    if (current.length === 0) warnings.add('SCROLL_SEGMENT_EMPTY');
    if (segment.evidencePath.trim().length === 0) warnings.add('SCROLL_EVIDENCE_MISSING');
    else evidencePaths.push(segment.evidencePath);

    if (current.length === 0) continue;
    if (text.length === 0) {
      text = current;
      continue;
    }
    const overlap = largestOverlap(text, current, minimumOverlap);
    if (overlap === 0) {
      warnings.add('SCROLL_SEGMENT_NO_OVERLAP');
      text = `${text}\n${current}`;
    } else {
      overlapCharactersRemoved += overlap;
      text += current.slice(overlap);
    }
  }

  const endConfirmed = segments.at(-1)?.reachedEnd === true;
  if (!endConfirmed) warnings.add('SCROLL_END_NOT_CONFIRMED');
  return {
    text,
    evidencePaths,
    overlapCharactersRemoved,
    complete:
      segments.length > 0 &&
      endConfirmed &&
      !warnings.has('SCROLL_SEGMENT_EMPTY') &&
      !warnings.has('SCROLL_EVIDENCE_MISSING'),
    warnings: [...warnings],
  };
}

export type ApprovedMethodSelection = {
  method: MethodAvailability['method'];
  approvedAt: string;
  evidence: string;
  fallbackFields: string[];
};

export function approveMethod(
  availability: MethodAvailability,
  approved: boolean,
  fallbackFields: string[] = [],
): Result<ApprovedMethodSelection> {
  if (!availability.available) {
    return err({
      code: 'METHOD_UNAVAILABLE',
      message: availability.unavailableReason ?? 'Method is unavailable.',
      recoverable: true,
    });
  }
  if (!approved) {
    return err({
      code: 'METHOD_APPROVAL_REQUIRED',
      message: 'The operator must approve the primary extraction method.',
      recoverable: true,
    });
  }
  return ok({
    method: availability.method,
    approvedAt: new Date().toISOString(),
    evidence: availability.evidence,
    fallbackFields,
  });
}

export type PilotRunResult = {
  records: NormalizedQuestion[];
  metrics: PilotMetrics;
};

function percentile(values: number[], proportion: number): number {
  if (values.length === 0) return 0;
  const sorted = values.toSorted((left, right) => left - right);
  const index = Math.min(sorted.length - 1, Math.ceil(sorted.length * proportion) - 1);
  return sorted[index] ?? 0;
}

export class MockExtractionEngine {
  captureOne(): NormalizedQuestion {
    return validateQuestion(createSyntheticQuestion(1), {
      screenSource: '<node resource-id="question_stem"/><node content-desc="Option A"/>',
    }).question;
  }

  runPilot(): PilotRunResult {
    const sourceIds = new Set<string>();
    const contentHashes = new Set<string>();
    const durations: number[] = [];
    const records = createPilotFixture().map((fixture, index) => {
      const context: ValidationContext = {
        knownSourceIds: sourceIds,
        knownContentHashes: contentHashes,
        screenSource: '<node resource-id="question_stem"/><node content-desc="Option A"/>',
      };
      const validated = validateQuestion(fixture, context).question;
      sourceIds.add(validated.source.questionId);
      contentHashes.add(validated.source.contentHash);
      durations.push(1.2 + (index % 9) * 0.13);
      return validated;
    });
    const baseMetrics: PilotMetrics = {
      attempted: 50,
      complete: records.filter((record) => record.validation.status !== 'invalid').length,
      valid: records.filter((record) => record.validation.status === 'valid').length,
      needsReview: records.filter((record) => record.validation.status === 'needs-review')
        .length,
      invalid: records.filter((record) => record.validation.status === 'invalid').length,
      missingExplanations: records.filter(
        (record) => record.content.explanationStatus !== 'present',
      ).length,
      missingMedia: records.filter((record) =>
        record.media.some((media) => media.status !== 'available'),
      ).length,
      duplicateSourceIds: 0,
      duplicateHashes: 0,
      averageSeconds: durations.reduce((total, value) => total + value, 0) / durations.length,
      medianSeconds: percentile(durations, 0.5),
      p95Seconds: percentile(durations, 0.95),
      retries: 2,
      appCrashes: 0,
      emulatorCrashes: 0,
      sessionExpiryEvents: 1,
      unexpectedScreens: 1,
      truncationWarnings: 0,
      workerRestarts: 0,
      accepted: false,
      reasons: [],
    };
    const gate = evaluatePilotGate({
      metrics: baseMetrics,
      correctAnswerReliable: true,
      failuresUnderstood: true,
      retryPathsDocumented: true,
      silentTruncationDetected: false,
      resumeVerified: true,
      mediaTrackingVerified: true,
      hashingVerified: true,
    });
    const metrics = { ...baseMetrics, accepted: gate.accepted, reasons: gate.reasons };
    return { records, metrics };
  }

  bulkQuestion(index: number): NormalizedQuestion {
    return validateQuestion(createSyntheticQuestion(1000 + index)).question;
  }
}
