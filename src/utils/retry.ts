import { BACKOFF_BASE_MS, BACKOFF_FACTOR, BACKOFF_MAX_MS, MAX_RATE_LIMIT_WAIT_MS } from '../shared/constants';

export interface BackoffOptions {
  baseMs?: number;
  factor?: number;
  maxMs?: number;
  maxRateLimitWaitMs?: number;
}

export interface RetryDecisionInput {
  attempts: number;
  maxAttempts: number;
  retryable: boolean;
  retryAfterMs?: number;
  now: number;
  options?: BackoffOptions;
}

export interface RetryDecision {
  shouldRetry: boolean;
  delayMs?: number;
  nextAttemptAt?: number;
}

/** Exponential backoff for attempt 1, 2, 3... capped at maxMs. */
export function computeBackoffDelay(attempt: number, options: BackoffOptions = {}): number {
  const baseMs = options.baseMs ?? BACKOFF_BASE_MS;
  const factor = options.factor ?? BACKOFF_FACTOR;
  const maxMs = options.maxMs ?? BACKOFF_MAX_MS;
  const safeAttempt = Math.max(1, Math.floor(attempt));
  const delay = baseMs * Math.pow(factor, safeAttempt - 1);
  return Math.min(maxMs, Math.max(0, Math.round(delay)));
}

/**
 * Decides whether a failed job should be retried. Rate-limit hints from GitHub
 * are respected, but never shorten the exponential backoff or exceed one hour.
 */
export function computeRetryDecision(input: RetryDecisionInput): RetryDecision {
  const { attempts, maxAttempts, retryable, retryAfterMs, now, options } = input;
  if (!retryable) return { shouldRetry: false };
  if (attempts >= maxAttempts) return { shouldRetry: false };

  const backoff = computeBackoffDelay(attempts, options);
  const maxRateWait = options?.maxRateLimitWaitMs ?? MAX_RATE_LIMIT_WAIT_MS;
  let delayMs = backoff;
  if (typeof retryAfterMs === 'number' && Number.isFinite(retryAfterMs) && retryAfterMs > 0) {
    delayMs = Math.min(maxRateWait, Math.max(backoff, Math.ceil(retryAfterMs)));
  }
  return {
    shouldRetry: true,
    delayMs,
    nextAttemptAt: now + delayMs,
  };
}
