import { describe, expect, it } from 'vitest';
import { findCandidateFields, redactNetworkFixture } from './index';

describe('network fixture redaction', () => {
  it('removes credentials recursively before persistence', () => {
    const redacted = redactNetworkFixture({
      request: {
        headers: [
          { name: 'Authorization', value: 'Bearer secret' },
          { name: 'Accept', value: 'application/json' },
        ],
        cookie: 'sid=abc',
      },
      response: { questionId: 'SYN-1', explanation: 'Synthetic text' },
    });
    expect(redacted).toMatchObject({
      request: {
        headers: [
          { name: 'Authorization', value: '[REDACTED]' },
          { name: 'Accept', value: 'application/json' },
        ],
        cookie: '[REDACTED]',
      },
    });
    expect(findCandidateFields(redacted, ['question', 'explanation'])).toHaveLength(2);
  });
});
