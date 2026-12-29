import { describe, expect, it } from 'vitest';
import { computeBackoffDelay, computeRetryDecision } from '../../src/utils/retry';

describe('exponential backoff', () => {
  it('doubles from 15 seconds up to the 15 minute cap', () => {
    expect([1, 2, 3, 4, 5, 6].map((attempt) => computeBackoffDelay(attempt))).toEqual([
      15_000, 30_000, 60_000, 120_000, 240_000, 480_000,
    ]);
    expect(computeBackoffDelay(7)).toBe(900_000);
    expect(computeBackoffDelay(20)).toBe(15 * 60_000);
    expect(computeBackoffDelay(0)).toBe(15_000);
  });

  it('honours custom options', () => {
    expect(computeBackoffDelay(3, { baseMs: 1_000, factor: 3, maxMs: 5_000 })).toBe(5_000);
    expect(computeBackoffDelay(2, { baseMs: 1_000, factor: 3, maxMs: 5_000 })).toBe(3_000);
  });
});

describe('retry decisions', () => {
  const now = 1_000_000;

  it('does not retry non-retryable errors', () => {
    expect(computeRetryDecision({ attempts: 1, maxAttempts: 5, retryable: false, now })).toEqual({
      shouldRetry: false,
    });
  });

  it('stops once max attempts is reached', () => {
    expect(computeRetryDecision({ attempts: 5, maxAttempts: 5, retryable: true, now })).toEqual({
      shouldRetry: false,
    });
    expect(computeRetryDecision({ attempts: 6, maxAttempts: 5, retryable: true, now })).toEqual({
      shouldRetry: false,
    });
  });

  it('schedules retryable failures with exponential backoff', () => {
    expect(computeRetryDecision({ attempts: 1, maxAttempts: 5, retryable: true, now })).toEqual({
      shouldRetry: true,
      delayMs: 15_000,
      nextAttemptAt: now + 15_000,
    });
    expect(computeRetryDecision({ attempts: 4, maxAttempts: 5, retryable: true, now })).toEqual({
      shouldRetry: true,
      delayMs: 120_000,
      nextAttemptAt: now + 120_000,
    });
  });

  it('respects rate-limit hints when they are longer than the backoff', () => {
    expect(
      computeRetryDecision({ attempts: 1, maxAttempts: 5, retryable: true, retryAfterMs: 300_000, now }),
    ).toEqual({ shouldRetry: true, delayMs: 300_000, nextAttemptAt: now + 300_000 });
  });

  it('never lets a rate-limit hint shorten the backoff', () => {
    const decision = computeRetryDecision({
      attempts: 4,
      maxAttempts: 5,
      retryable: true,
      retryAfterMs: 5_000,
      now,
    });
    expect(decision.delayMs).toBe(120_000);
  });

  it('caps rate-limit waits at one hour by default', () => {
    const decision = computeRetryDecision({
      attempts: 1,
      maxAttempts: 5,
      retryable: true,
      retryAfterMs: 6 * 60 * 60_000,
      now,
    });
    expect(decision.delayMs).toBe(60 * 60_000);
    expect(decision.nextAttemptAt).toBe(now + 60 * 60_000);
  });

  it('ignores invalid rate-limit hints and supports a custom cap', () => {
    const invalid = computeRetryDecision({
      attempts: 1,
      maxAttempts: 5,
      retryable: true,
      retryAfterMs: Number.NaN,
      now,
    });
    expect(invalid.delayMs).toBe(15_000);
    const capped = computeRetryDecision({
      attempts: 1,
      maxAttempts: 5,
      retryable: true,
      retryAfterMs: 900_000,
      now,
      options: { maxRateLimitWaitMs: 60_000 },
    });
    expect(capped.delayMs).toBe(60_000);
  });
});
