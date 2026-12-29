import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { QueueManager } from '../../src/background/queue-manager';
import { computeStats } from '../../src/background/sync-engine';
import { STORAGE_KEYS, MAX_QUEUE_JOBS } from '../../src/shared/constants';
import type { GitHubSyncResult, SubmissionPayload, SyncRecord } from '../../src/types';
import { createChromeMock, type ChromeMock } from '../helpers/chrome-mock';

function makePayload(overrides: Partial<SubmissionPayload> = {}): SubmissionPayload {
  return {
    submissionId: '1001',
    problemSlug: 'two-sum',
    title: 'Two Sum',
    difficulty: 'Easy',
    language: 'Python3',
    languageId: 'python3',
    code: 'class Solution:\n    pass\n',
    descriptionExcerpt: 'Given an array of integers.',
    topics: ['Array'],
    submittedAt: '2026-12-29T10:00:00.000Z',
    submissionStatus: 'Accepted',
    ...overrides,
  };
}

const githubResult: GitHubSyncResult = {
  path: 'Easy/Two-Sum/solution.py',
  url: 'https://github.com/octocat/SmartyLeet/blob/main/Easy/Two-Sum/solution.py',
  fileName: 'solution.py',
  commitSha: 'abc123',
  commitUrl: 'https://github.com/octocat/SmartyLeet/commit/abc123',
  files: {
    solution: 'Easy/Two-Sum/solution.py',
    readme: 'Easy/Two-Sum/README.md',
    metadata: 'Easy/Two-Sum/metadata.json',
  },
};

describe('QueueManager', () => {
  let mock: ChromeMock;
  let queue: QueueManager;

  beforeEach(() => {
    mock = createChromeMock().install();
    queue = new QueueManager();
  });

  afterEach(() => {
    Reflect.deleteProperty(globalThis, 'chrome');
  });

  it('persists an accepted submission to chrome.storage.local before returning', async () => {
    const result = await queue.enqueueAccepted(makePayload(), 'auto', { now: 1_000 });
    expect(result.status).toBe('queued');
    expect(result.job).toMatchObject({
      id: '1001',
      status: 'pending',
      attempts: 0,
      maxAttempts: 5,
      nextAttemptAt: 1_000,
      createdAt: 1_000,
    });
    const stored = mock.snapshot();
    expect(Array.isArray(stored[STORAGE_KEYS.queue])).toBe(true);
    expect((stored[STORAGE_KEYS.queue] as unknown[]).length).toBe(1);
    const history = stored[STORAGE_KEYS.history] as SyncRecord[];
    expect(history).toHaveLength(1);
    expect(history[0]).toMatchObject({ submissionId: '1001', status: 'pending', attempts: 0 });
    // History never stores source code.
    expect(JSON.stringify(history)).not.toContain('class Solution');
  });

  it('dedupes by submission ID for queued and synced submissions', async () => {
    await queue.enqueueAccepted(makePayload(), 'auto', { now: 1_000 });
    const duplicateQueued = await queue.enqueueAccepted(makePayload(), 'manual', { now: 2_000 });
    expect(duplicateQueued.status).toBe('duplicate_queued');
    expect(duplicateQueued.job?.createdAt).toBe(1_000);
    expect(await queue.getQueueSnapshot()).toHaveLength(1);

    await queue.markProcessing('1001', 1_100);
    await queue.completeJob('1001', githubResult, { syncedAt: 1_200, now: 1_200 });
    const duplicateSynced = await queue.enqueueAccepted(makePayload(), 'auto', { now: 3_000 });
    expect(duplicateSynced.status).toBe('duplicate_synced');
    expect(await queue.getQueueSnapshot()).toHaveLength(0);
    const history = await queue.getHistorySnapshot();
    expect(history).toHaveLength(1);
    expect(history[0]).toMatchObject({ status: 'synced', syncedAt: 1_200, attempts: 0 });
  });

  it('recovers jobs left in processing after a worker restart', async () => {
    await queue.enqueueAccepted(makePayload(), 'auto', { now: 1_000 });
    await queue.markProcessing('1001', 1_100);
    expect((await queue.getJob('1001'))?.status).toBe('processing');
    expect(await queue.getNextDueJob(5_000)).toBeNull();

    mock.install();
    const restarted = new QueueManager();
    expect(await restarted.recoverInterrupted(9_000)).toBe(1);
    const recovered = await restarted.getJob('1001');
    expect(recovered).toMatchObject({ status: 'pending', nextAttemptAt: 9_000 });
    expect((await restarted.getNextDueJob(9_000))?.id).toBe('1001');
    expect(await restarted.recoverInterrupted(10_000)).toBe(0);
  });

  it('picks the oldest due job and ignores jobs scheduled in the future', async () => {
    await queue.enqueueAccepted(makePayload({ submissionId: '2002' }), 'auto', { now: 2_000 });
    await queue.enqueueAccepted(makePayload({ submissionId: '1001' }), 'auto', { now: 1_000 });
    await queue.enqueueAccepted(makePayload({ submissionId: '3003' }), 'auto', { now: 3_000 });
    await queue.enqueueAccepted(makePayload({ submissionId: '4004' }), 'auto', { now: 4_000 });
    await queue.markRetrying('4004', {
      attempts: 1,
      error: { code: 'GITHUB_SERVER_ERROR', message: 'later', retryable: true },
      nextAttemptAt: 50_000,
      now: 4_000,
    });

    expect((await queue.getNextDueJob(5_000))?.id).toBe('1001');
    // The earliest scheduled pending job is the oldest one (already due).
    expect(await queue.getNextScheduledAt()).toBe(1_000);
    for (const id of ['1001', '2002', '3003']) {
      await queue.completeJob(id, githubResult, { syncedAt: 4_500, now: 4_500 });
    }
    expect(await queue.getNextScheduledAt()).toBe(50_000);
    expect((await queue.getNextDueJob(50_000))?.id).toBe('4004');
  });

  it('records retry scheduling and final failures in both queue and history', async () => {
    await queue.enqueueAccepted(makePayload(), 'auto', { now: 1_000 });
    const error = {
      code: 'GITHUB_SERVER_ERROR',
      message: 'GitHub is temporarily unavailable.',
      retryable: true,
    };
    const retrying = await queue.markRetrying('1001', {
      error,
      attempts: 1,
      nextAttemptAt: 16_000,
      now: 1_000,
    });
    expect(retrying).toMatchObject({
      status: 'retrying',
      attempts: 1,
      nextAttemptAt: 16_000,
      lastError: error,
    });
    expect((await queue.getHistorySnapshot())[0]).toMatchObject({ status: 'pending', attempts: 1, error });

    const failed = await queue.failJob('1001', { error, attempts: 5, now: 2_000 });
    expect(failed).toMatchObject({ status: 'failed', attempts: 5 });
    const history = await queue.getHistorySnapshot();
    expect(history[0]).toMatchObject({ status: 'failed', attempts: 5, error });
    // Failed jobs are never picked up again automatically.
    expect(await queue.getNextDueJob(100_000)).toBeNull();
    expect(await queue.getNextScheduledAt()).toBeNull();
  });

  it('resets only failed jobs for a manual retry and clears the previous error', async () => {
    await queue.enqueueAccepted(makePayload(), 'auto', { now: 1_000 });
    expect(await queue.resetForRetry('1001', { now: 2_000 })).toMatchObject({
      status: 'pending',
      attempts: 0,
    });

    await queue.failJob('1001', {
      error: { code: 'GITHUB_SERVER_ERROR', message: 'boom', retryable: true },
      attempts: 5,
      now: 3_000,
    });
    const reset = await queue.resetForRetry('1001', { now: 4_000 });
    expect(reset).toMatchObject({
      status: 'pending',
      attempts: 0,
      nextAttemptAt: 4_000,
      lastError: undefined,
    });
    const history = await queue.getHistorySnapshot();
    expect(history[0]).toMatchObject({ status: 'pending', attempts: 0 });
    expect(history[0].error).toBeUndefined();
    expect(await queue.resetForRetry('missing', { now: 5_000 })).toBeNull();
  });

  it('replaces the queued submission when a retry re-fetches the source code', async () => {
    await queue.enqueueAccepted(makePayload({ code: '' }), 'auto', {
      now: 1_000,
      retrievalError: { code: 'CODE_UNAVAILABLE', message: 'missing code' },
    });
    await queue.failJob('1001', {
      error: { code: 'CODE_UNAVAILABLE', message: 'missing code' },
      attempts: 1,
      now: 1_100,
    });
    const fixed = makePayload({ code: 'print("recovered")\n' });
    const reset = await queue.resetForRetry('1001', { now: 2_000, submission: fixed });
    expect(reset?.submission.code).toBe('print("recovered")\n');
    expect(reset?.retrievalError).toBeUndefined();
  });

  it('holds a job for authentication problems without consuming attempts', async () => {
    await queue.enqueueAccepted(makePayload(), 'auto', { now: 1_000 });
    await queue.markProcessing('1001', 1_100);
    const error = { code: 'GITHUB_AUTH_INVALID', message: 'Token rejected' };
    await queue.pauseForAuth('1001', { error, now: 1_200 });
    const job = await queue.getJob('1001');
    expect(job).toMatchObject({ status: 'pending', attempts: 0, lastError: error });
    expect((await queue.getHistorySnapshot())[0]).toMatchObject({ status: 'pending', error });
  });

  it('rejects new work once the queue reaches its safety limit', async () => {
    const jobs = Array.from({ length: MAX_QUEUE_JOBS }, (_, index) =>
      makePayload({ submissionId: String(10_000 + index) }),
    );
    mock.seed({ [STORAGE_KEYS.queue]: [] });
    for (const job of jobs) {
      await queue.enqueueAccepted(job, 'auto', { now: 1_000 });
    }
    await expect(
      queue.enqueueAccepted(makePayload({ submissionId: '99999' }), 'auto', { now: 1_000 }),
    ).rejects.toMatchObject({
      code: 'QUEUE_FULL',
    });
  });

  it('serializes concurrent enqueues for the same submission ID', async () => {
    const results = await Promise.all([
      queue.enqueueAccepted(makePayload(), 'auto', { now: 1_000 }),
      queue.enqueueAccepted(makePayload(), 'auto', { now: 1_000 }),
      queue.enqueueAccepted(makePayload(), 'auto', { now: 1_000 }),
    ]);
    expect(results.filter((result) => result.status === 'queued')).toHaveLength(1);
    expect(results.filter((result) => result.status === 'duplicate_queued')).toHaveLength(2);
    expect(await queue.getQueueSnapshot()).toHaveLength(1);
  });
});

describe('computeStats', () => {
  const record = (overrides: Partial<SyncRecord>): SyncRecord => ({
    submissionId: '1',
    problemSlug: 'two-sum',
    title: 'Two Sum',
    difficulty: 'Easy',
    language: 'Python3',
    languageId: 'python3',
    status: 'synced',
    source: 'auto',
    createdAt: 1_000,
    updatedAt: 1_000,
    syncedAt: 1_000,
    attempts: 0,
    ...overrides,
  });

  it('counts distinct problems, difficulty split, and sync rate from real history only', () => {
    const stats = computeStats([
      record({ submissionId: '1', problemSlug: 'two-sum', difficulty: 'Easy', syncedAt: 1_000 }),
      record({ submissionId: '2', problemSlug: 'two-sum', difficulty: 'Easy', syncedAt: 2_000 }),
      record({ submissionId: '3', problemSlug: 'add-two-numbers', difficulty: 'Medium', syncedAt: 3_000 }),
      record({
        submissionId: '4',
        problemSlug: 'median-of-two-sorted-arrays',
        difficulty: 'Hard',
        syncedAt: 4_000,
      }),
      record({
        submissionId: '5',
        problemSlug: 'n-queens',
        difficulty: 'Hard',
        status: 'failed',
        syncedAt: undefined,
      }),
      record({
        submissionId: '6',
        problemSlug: 'word-ladder',
        difficulty: 'Hard',
        status: 'pending',
        syncedAt: undefined,
      }),
    ]);
    expect(stats).toEqual({
      totalProblems: 3,
      easy: 1,
      medium: 1,
      hard: 1,
      syncedSubmissions: 4,
      failedSubmissions: 1,
      pendingSubmissions: 1,
      syncRate: 80,
      lastSyncedAt: 4_000,
    });
  });

  it('returns zeroed stats for an empty history', () => {
    expect(computeStats([])).toEqual({
      totalProblems: 0,
      easy: 0,
      medium: 0,
      hard: 0,
      syncedSubmissions: 0,
      failedSubmissions: 0,
      pendingSubmissions: 0,
      syncRate: 0,
      lastSyncedAt: null,
    });
  });
});
