import type {
  GitHubSyncResult,
  RetrievalErrorCode,
  SubmissionPayload,
  SubmissionSource,
  SyncError,
  SyncJob,
  SyncRecord,
} from '../types';
import { MAX_HISTORY_RECORDS, MAX_QUEUE_JOBS, MAX_SYNC_ATTEMPTS } from '../shared/constants';
import * as storage from '../services/storage-service';
import { AppError } from '../utils/errors';

export interface EnqueueResult {
  status: 'queued' | 'duplicate_synced' | 'duplicate_queued';
  job?: SyncJob;
}

export interface RetryUpdate {
  error: SyncError;
  attempts: number;
  nextAttemptAt: number;
  now?: number;
}

export interface FinalFailureUpdate {
  error: SyncError;
  attempts: number;
  now?: number;
}

function createPendingRecord(job: SyncJob, now: number): SyncRecord {
  return {
    submissionId: job.submission.submissionId,
    problemSlug: job.submission.problemSlug,
    title: job.submission.title,
    difficulty: job.submission.difficulty,
    language: job.submission.language,
    languageId: job.submission.languageId,
    status: 'pending',
    source: job.source,
    createdAt: job.createdAt,
    updatedAt: now,
    attempts: job.attempts,
  };
}

function upsertRecord(history: SyncRecord[], record: SyncRecord): SyncRecord[] {
  const index = history.findIndex((item) => item.submissionId === record.submissionId);
  if (index >= 0) {
    const copy = history.slice();
    copy[index] = record;
    return copy;
  }
  return [record, ...history];
}

function trimHistory(history: SyncRecord[]): SyncRecord[] {
  if (history.length <= MAX_HISTORY_RECORDS) return history;
  return history
    .slice()
    .sort((a, b) => b.createdAt - a.createdAt)
    .slice(0, MAX_HISTORY_RECORDS);
}

/**
 * Durable sync queue and history store. Every mutation runs through an
 * in-worker mutex and is written back to chrome.storage.local before the
 * service worker can go idle, so restarts never lose accepted jobs.
 */
export class QueueManager {
  private tail: Promise<void> = Promise.resolve();

  private runExclusive<T>(task: () => Promise<T>): Promise<T> {
    const result = this.tail.then(task, task);
    this.tail = result.then(
      () => undefined,
      () => undefined,
    );
    return result;
  }

  async getQueueSnapshot(): Promise<SyncJob[]> {
    return storage.getQueue();
  }

  async getHistorySnapshot(): Promise<SyncRecord[]> {
    return storage.getHistory();
  }

  async getJob(submissionId: string): Promise<SyncJob | null> {
    const queue = await storage.getQueue();
    return queue.find((job) => job.id === submissionId) ?? null;
  }

  async enqueueAccepted(
    submission: SubmissionPayload,
    source: SubmissionSource,
    options: {
      now?: number;
      retrievalError?: { code: RetrievalErrorCode; message: string };
      maxAttempts?: number;
    } = {},
  ): Promise<EnqueueResult> {
    return this.runExclusive(async () => {
      const now = options.now ?? Date.now();
      const id = submission.submissionId;

      const history = await storage.getHistory();
      const existingRecord = history.find((record) => record.submissionId === id);
      if (existingRecord?.status === 'synced') {
        return { status: 'duplicate_synced' };
      }

      const queue = await storage.getQueue();
      const existingJob = queue.find((job) => job.id === id);
      if (existingJob) {
        return { status: 'duplicate_queued', job: existingJob };
      }
      if (queue.length >= MAX_QUEUE_JOBS) {
        throw new AppError(
          'QUEUE_FULL',
          'The sync queue is full. Clear failed jobs or finish syncing before retrying.',
        );
      }

      const job: SyncJob = {
        id,
        submission,
        source,
        status: 'pending',
        attempts: 0,
        maxAttempts: options.maxAttempts ?? MAX_SYNC_ATTEMPTS,
        nextAttemptAt: now,
        createdAt: now,
        updatedAt: now,
        ...(options.retrievalError ? { retrievalError: options.retrievalError } : {}),
      };
      await storage.saveQueue([...queue, job]);
      await storage.saveHistory(upsertRecord(history, createPendingRecord(job, now)));
      return { status: 'queued', job };
    });
  }

  async markProcessing(id: string, now = Date.now()): Promise<SyncJob | null> {
    return this.updateJob(id, { status: 'processing', updatedAt: now }, true);
  }

  private async updateJob(
    id: string,
    patch: Partial<SyncJob>,
    skipUpdatedAt = false,
    historyPatch?: (record: SyncRecord, job: SyncJob, now: number) => SyncRecord,
    now = Date.now(),
  ): Promise<SyncJob | null> {
    return this.runExclusive(async () => {
      const queue = await storage.getQueue();
      const index = queue.findIndex((job) => job.id === id);
      if (index < 0) return null;
      const updated: SyncJob = {
        ...queue[index],
        ...patch,
        updatedAt: skipUpdatedAt && patch.updatedAt !== undefined ? patch.updatedAt : now,
      };
      // Empty patches are normalized so updatedAt is always current.
      if (patch.updatedAt !== undefined) updated.updatedAt = patch.updatedAt;
      const nextQueue = queue.slice();
      nextQueue[index] = updated;
      await storage.saveQueue(nextQueue);
      if (historyPatch) {
        const history = await storage.getHistory();
        const existing = history.find((record) => record.submissionId === id);
        if (existing) {
          await storage.saveHistory(upsertRecord(history, historyPatch(existing, updated, now)));
        }
      }
      return updated;
    });
  }

  async saveProgress(id: string, patch: Partial<SyncJob>, now = Date.now()): Promise<SyncJob | null> {
    return this.updateJob(id, { ...patch, updatedAt: now });
  }

  async markRetrying(id: string, update: RetryUpdate): Promise<SyncJob | null> {
    const now = update.now ?? Date.now();
    return this.updateJob(
      id,
      {
        status: 'retrying',
        attempts: update.attempts,
        nextAttemptAt: update.nextAttemptAt,
        lastError: update.error,
        updatedAt: now,
      },
      true,
      (record) => ({
        ...record,
        status: 'pending',
        attempts: update.attempts,
        error: update.error,
        updatedAt: now,
      }),
      now,
    );
  }

  async failJob(id: string, update: FinalFailureUpdate): Promise<SyncJob | null> {
    const now = update.now ?? Date.now();
    return this.updateJob(
      id,
      {
        status: 'failed',
        attempts: update.attempts,
        lastError: update.error,
        updatedAt: now,
      },
      true,
      (record) => ({
        ...record,
        status: 'failed',
        attempts: update.attempts,
        error: update.error,
        updatedAt: now,
      }),
      now,
    );
  }

  /** Holds a pending job while GitHub authentication needs the user's attention. */
  async pauseForAuth(id: string, update: { error: SyncError; now?: number }): Promise<SyncJob | null> {
    const now = update.now ?? Date.now();
    return this.updateJob(
      id,
      {
        status: 'pending',
        lastError: update.error,
        nextAttemptAt: now,
        updatedAt: now,
      },
      true,
      (record) => ({
        ...record,
        status: 'pending',
        error: update.error,
        updatedAt: now,
      }),
      now,
    );
  }

  async completeJob(
    id: string,
    github: GitHubSyncResult,
    options: { syncedAt?: number; now?: number } = {},
  ): Promise<SyncRecord | null> {
    return this.runExclusive(async () => {
      const now = options.now ?? Date.now();
      const queue = await storage.getQueue();
      const job = queue.find((item) => item.id === id);
      if (!job) return null;
      await storage.saveQueue(queue.filter((item) => item.id !== id));

      const history = await storage.getHistory();
      const existing = history.find((record) => record.submissionId === id);
      const completed: SyncRecord = {
        submissionId: id,
        problemSlug: job.submission.problemSlug,
        title: job.submission.title,
        difficulty: job.submission.difficulty,
        language: job.submission.language,
        languageId: job.submission.languageId,
        status: 'synced',
        source: job.source,
        createdAt: existing?.createdAt ?? job.createdAt,
        updatedAt: now,
        syncedAt: options.syncedAt ?? now,
        attempts: job.attempts,
        github,
      };
      await storage.saveHistory(trimHistory(upsertRecord(history, completed)));
      return completed;
    });
  }

  async resetForRetry(
    id: string,
    options: { now?: number; submission?: SubmissionPayload } = {},
  ): Promise<SyncJob | null> {
    return this.runExclusive(async () => {
      const now = options.now ?? Date.now();
      const queue = await storage.getQueue();
      const index = queue.findIndex((job) => job.id === id);
      if (index < 0) return null;
      const existing = queue[index];
      if (existing.status !== 'failed') return existing;

      const updated: SyncJob = {
        ...existing,
        status: 'pending',
        attempts: 0,
        nextAttemptAt: now,
        updatedAt: now,
        lastError: undefined,
        ...(options.submission ? { submission: options.submission, retrievalError: undefined } : {}),
      };
      const nextQueue = queue.slice();
      nextQueue[index] = updated;
      await storage.saveQueue(nextQueue);

      const history = await storage.getHistory();
      const record = history.find((item) => item.submissionId === id);
      if (record) {
        await storage.saveHistory(
          upsertRecord(history, {
            ...record,
            title: updated.submission.title,
            difficulty: updated.submission.difficulty,
            language: updated.submission.language,
            languageId: updated.submission.languageId,
            status: 'pending',
            attempts: 0,
            error: undefined,
            updatedAt: now,
          }),
        );
      }
      return updated;
    });
  }

  /**
   * A "processing" job at worker start means the previous worker was
   * terminated mid-flight. Every step is idempotent, so it is safe to retry.
   */
  async recoverInterrupted(now = Date.now()): Promise<number> {
    return this.runExclusive(async () => {
      const queue = await storage.getQueue();
      let recovered = 0;
      const nextQueue = queue.map((job) => {
        if (job.status !== 'processing') return job;
        recovered += 1;
        return { ...job, status: 'pending' as const, nextAttemptAt: now, updatedAt: now };
      });
      if (recovered > 0) await storage.saveQueue(nextQueue);
      return recovered;
    });
  }

  async getNextDueJob(now = Date.now()): Promise<SyncJob | null> {
    const queue = await storage.getQueue();
    const due = queue
      .filter((job) => (job.status === 'pending' || job.status === 'retrying') && job.nextAttemptAt <= now)
      .sort((a, b) => a.createdAt - b.createdAt || a.id.localeCompare(b.id));
    return due[0] ?? null;
  }

  async getNextScheduledAt(): Promise<number | null> {
    const queue = await storage.getQueue();
    const times = queue
      .filter((job) => job.status === 'pending' || job.status === 'retrying')
      .map((job) => job.nextAttemptAt);
    return times.length > 0 ? Math.min(...times) : null;
  }
}

export const queueManager = new QueueManager();
