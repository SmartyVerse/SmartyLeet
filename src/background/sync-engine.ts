import type {
  ExtensionState,
  GitHubRepo,
  GitHubSyncResult,
  ProcessSummary,
  Stats,
  SyncJob,
  SyncRecord,
  StoredGitHubConnection,
} from '../types';
import type { BackoffOptions } from '../utils/retry';
import { AppError, toAppError, toSyncError } from '../utils/errors';
import { resolveLanguage, type ResolvedLanguage } from '../utils/language';
import { generateMetadataJson, generateReadme, type MetadataInput } from '../utils/metadata';
import { computeRetryDecision } from '../utils/retry';
import { buildProblemDirectory, isSafeRepoPath, solutionFileName } from '../utils/slug';
import { isDifficulty, isValidLeetCodeSlug, isValidSubmissionId } from '../utils/validation';
import * as storage from '../services/storage-service';
import {
  notificationService,
  type notificationService as NotificationServiceType,
} from '../services/notification-service';
import { githubService, type GitHubService } from '../services/github-service';
import { queueManager, type QueueManager } from './queue-manager';

type NotificationService = typeof NotificationServiceType;

interface SyncEngineOptions {
  now?: () => number;
  retryOptions?: BackoffOptions;
}

const MAX_SOLUTION_VERSION = 50;

function fallbackBlobUrl(repo: GitHubRepo, path: string): string {
  const encodedPath = path
    .split('/')
    .map((segment) => encodeURIComponent(segment))
    .join('/');
  return `${repo.htmlUrl}/blob/${encodeURIComponent(repo.defaultBranch || 'main')}/${encodedPath}`;
}

function emptySummary(): ProcessSummary {
  return { processed: 0, synced: 0, failed: 0, retried: 0 };
}

/** Pure aggregate used by GET_STATE. Kept here so tests can exercise it directly. */
export function computeStats(history: SyncRecord[]): Stats {
  const synced = history.filter((record) => record.status === 'synced');
  const failed = history.filter((record) => record.status === 'failed');
  const pending = history.filter((record) => record.status === 'pending');

  const problems = new Map<string, SyncRecord['difficulty']>();
  for (const record of synced) {
    if (!problems.has(record.problemSlug)) problems.set(record.problemSlug, record.difficulty);
  }
  let easy = 0;
  let medium = 0;
  let hard = 0;
  for (const difficulty of problems.values()) {
    if (difficulty === 'Easy') easy += 1;
    else if (difficulty === 'Medium') medium += 1;
    else if (difficulty === 'Hard') hard += 1;
  }
  const finished = synced.length + failed.length;
  const lastSyncedAt = synced.reduce<number | null>((latest, record) => {
    const time = record.syncedAt ?? record.updatedAt;
    return latest === null || time > latest ? time : latest;
  }, null);

  return {
    totalProblems: problems.size,
    easy,
    medium,
    hard,
    syncedSubmissions: synced.length,
    failedSubmissions: failed.length,
    pendingSubmissions: pending.length,
    syncRate: finished === 0 ? 0 : Math.round((synced.length / finished) * 100),
    lastSyncedAt,
  };
}

export class SyncEngine {
  private readonly queue: QueueManager;
  private readonly github: GitHubService;
  private readonly notifications: NotificationService;
  private readonly now: () => number;
  private readonly retryOptions?: BackoffOptions;
  private running: Promise<ProcessSummary> | null = null;

  constructor(
    queue: QueueManager = queueManager,
    github: GitHubService = githubService,
    notifications: NotificationService = notificationService,
    options: SyncEngineOptions = {},
  ) {
    this.queue = queue;
    this.github = github;
    this.notifications = notifications;
    this.now = options.now ?? (() => Date.now());
    this.retryOptions = options.retryOptions;
  }

  /**
   * Drains all due jobs, one at a time. Concurrent callers share the same run.
   * The lock lives in memory; jobs themselves are always persisted first.
   */
  processQueue(): Promise<ProcessSummary> {
    if (this.running) return this.running;
    const run = this.drain().finally(() => {
      if (this.running === run) this.running = null;
    });
    this.running = run;
    return run;
  }

  /** Resolves when any in-flight drain has finished. Never rejects. */
  async whenIdle(): Promise<void> {
    try {
      if (this.running) await this.running;
    } catch {
      // A drain failure is surfaced through job state and history.
    }
  }

  private async drain(): Promise<ProcessSummary> {
    const summary = emptySummary();
    await this.queue.recoverInterrupted(this.now());
    let iterations = 0;

    while (iterations < 200) {
      iterations += 1;
      const connection = await storage.getConnection();
      if (!connection?.token || !connection.repo) {
        summary.blocked = 'not-connected';
        break;
      }
      if (connection.needsReauth) {
        summary.blocked = 'needs-reauth';
        break;
      }
      const job = await this.queue.getNextDueJob(this.now());
      if (!job) break;

      const claimed = await this.queue.markProcessing(job.id, this.now());
      if (!claimed) continue;
      summary.processed += 1;

      const outcome = await this.processJob(claimed, connection);
      if (outcome === 'synced') summary.synced += 1;
      else if (outcome === 'retrying') summary.retried += 1;
      else if (outcome === 'failed') summary.failed += 1;
      else if (outcome === 'auth') {
        summary.authFailed = true;
        summary.blocked = 'needs-reauth';
        break;
      } else if (outcome === 'paused') {
        summary.blocked = 'not-connected';
        break;
      }
    }

    if (summary.processed > 0) {
      try {
        await storage.updateMeta({ lastSyncAttemptAt: this.now() });
      } catch {
        // Updating the "last attempt" timestamp is non-critical.
      }
    }
    return summary;
  }

  private async processJob(
    job: SyncJob,
    connection: StoredGitHubConnection,
  ): Promise<'synced' | 'retrying' | 'failed' | 'auth' | 'paused'> {
    const secrets = [connection.token];
    try {
      if (job.retrievalError) {
        throw new AppError(job.retrievalError.code, job.retrievalError.message);
      }
      const prepared = await this.syncJob(job, connection);
      const record = await this.queue.completeJob(job.id, prepared.github, {
        syncedAt: prepared.syncedAt,
        now: this.now(),
      });
      if (record) {
        await this.notifications.notifySyncSuccess(record);
      }
      return 'synced';
    } catch (error) {
      const appError = toAppError(error);
      const now = this.now();

      if (appError.code === 'GITHUB_AUTH_INVALID') {
        const syncError = toSyncError(appError, secrets);
        await this.queue.pauseForAuth(job.id, { error: syncError, now });
        await this.markNeedsReauthIfSameToken(connection.token);
        await this.notifications.notifyAuthExpired();
        return 'auth';
      }
      if (appError.code === 'GITHUB_NOT_CONNECTED') {
        await this.queue.pauseForAuth(job.id, { error: toSyncError(appError, secrets), now });
        return 'paused';
      }

      const attempts = job.attempts + 1;
      const decision = computeRetryDecision({
        attempts,
        maxAttempts: job.maxAttempts,
        retryable: appError.retryable,
        retryAfterMs: appError.retryAfterMs,
        now,
        options: this.retryOptions,
      });
      const syncError = toSyncError(appError, secrets);

      if (decision.shouldRetry && decision.nextAttemptAt !== undefined) {
        await this.queue.markRetrying(job.id, {
          error: syncError,
          attempts,
          nextAttemptAt: decision.nextAttemptAt,
          now,
        });
        return 'retrying';
      }

      const failed = await this.queue.failJob(job.id, { error: syncError, attempts, now });
      if (failed) {
        await this.notifications.notifySyncFailure({
          submissionId: failed.submission.submissionId,
          title: failed.submission.title,
          error: syncError,
        });
      }
      return 'failed';
    }
  }

  private async markNeedsReauthIfSameToken(token: string): Promise<void> {
    try {
      const current = await storage.getConnection();
      if (current && current.token === token) {
        await storage.saveConnection({ ...current, needsReauth: true });
      }
    } catch {
      // The job is already paused; the user will see the authentication error on next state refresh.
    }
  }

  private async chooseNextAvailableVersion(
    token: string,
    repo: GitHubRepo,
    directory: string,
    language: ResolvedLanguage,
    code: string,
  ): Promise<{ fileName: string; path: string; action: 'create' | 'identical' }> {
    for (let version = 2; version <= MAX_SOLUTION_VERSION; version += 1) {
      const fileName = solutionFileName(language, version);
      const path = `${directory}/${fileName}`;
      const existing = await this.github.getFile(token, repo, path);
      if (!existing) return { fileName, path, action: 'create' };
      if (existing.content === code) return { fileName, path, action: 'identical' };
    }
    throw new AppError(
      'FILE_CONFLICT',
      `All ${MAX_SOLUTION_VERSION} versioned solution file names are already in use in ${directory}. Rename or remove old versions on GitHub, then retry.`,
    );
  }

  private async syncJob(
    job: SyncJob,
    connection: StoredGitHubConnection,
  ): Promise<{ github: GitHubSyncResult; syncedAt: number }> {
    const repo = connection.repo;
    if (!repo) {
      throw new AppError('REPO_NOT_CONNECTED', 'Select a GitHub repository before syncing.');
    }
    const token = connection.token;
    const submission = job.submission;
    const now = this.now();

    if (submission.submissionStatus !== 'Accepted') {
      throw new AppError('NOT_ACCEPTED', 'Only submissions confirmed as Accepted can be synced.');
    }
    if (!isValidSubmissionId(submission.submissionId)) {
      throw new AppError('INVALID_SUBMISSION_ID', 'The LeetCode submission ID is missing or invalid.');
    }
    if (!isValidLeetCodeSlug(submission.problemSlug)) {
      throw new AppError('INVALID_SLUG', 'The LeetCode problem slug is missing or invalid.');
    }
    if (typeof submission.code !== 'string' || submission.code.trim().length === 0) {
      throw new AppError(
        'CODE_UNAVAILABLE',
        'LeetCode accepted this submission, but its source code could not be retrieved. Open the submission on LeetCode and use Manual Sync to fetch it again; nothing was uploaded.',
      );
    }
    if (!isDifficulty(submission.difficulty)) {
      throw new AppError('INVALID_METADATA', 'The problem difficulty is missing or invalid.');
    }
    const language = resolveLanguage(submission.languageId, submission.language);
    if (!language) {
      throw new AppError(
        'UNSUPPORTED_LANGUAGE',
        `The language "${submission.language}" is not supported by SmartyLeet. Nothing was uploaded. Supported languages include Python, JavaScript, TypeScript, Java, C++, C, C#, Go, Rust, Kotlin, Swift, PHP, Ruby, Dart, and SQL.`,
      );
    }

    const settings = await storage.getSettings();
    const folder = buildProblemDirectory({
      structure: settings.folderStructure,
      difficulty: submission.difficulty,
      slug: submission.problemSlug,
      language,
    });

    let targetPath = job.targetPath;
    let solutionAction: SyncJob['solutionAction'];
    let syncedAt = job.syncedAt;
    let directory: string;

    if (!targetPath) {
      directory = folder;
      const basePath = `${folder}/${solutionFileName(language)}`;
      const existingBase = await this.github.getFile(token, repo, basePath);
      if (!existingBase) {
        targetPath = basePath;
        solutionAction = 'create';
      } else if (existingBase.content === submission.code) {
        targetPath = basePath;
        solutionAction = 'identical';
      } else if (settings.duplicateStrategy === 'overwrite') {
        targetPath = basePath;
        solutionAction = 'overwrite';
      } else if (settings.duplicateStrategy === 'skip') {
        throw new AppError(
          'DUPLICATE_SKIPPED',
          `A different solution already exists at ${basePath}. Duplicate handling is set to "Skip". Change it to "Keep both" or "Overwrite", or delete the existing file on GitHub, then retry.`,
        );
      } else {
        const chosen = await this.chooseNextAvailableVersion(token, repo, folder, language, submission.code);
        targetPath = chosen.path;
        solutionAction = chosen.action;
      }
      syncedAt = now;
      await this.queue.saveProgress(job.id, { targetPath, solutionAction, syncedAt }, now);
    } else {
      if (!isSafeRepoPath(targetPath)) {
        throw new AppError(
          'INVALID_METADATA',
          'The saved upload path is invalid. Clear the job and sync again.',
        );
      }
      directory = targetPath.slice(0, targetPath.lastIndexOf('/'));
      const fileName = targetPath.slice(targetPath.lastIndexOf('/') + 1);
      if (!/^solution(?:-\d+)?\.[a-z]+$/.test(fileName) || !fileName.endsWith(`.${language.extension}`)) {
        throw new AppError(
          'INVALID_METADATA',
          'The saved solution file name is invalid. Clear the job and sync again.',
        );
      }

      const existing = await this.github.getFile(token, repo, targetPath);
      if (!existing) {
        solutionAction = 'create';
      } else if (existing.content === submission.code) {
        solutionAction = 'identical';
      } else if (settings.duplicateStrategy === 'overwrite') {
        solutionAction = 'overwrite';
      } else if (settings.duplicateStrategy === 'skip') {
        throw new AppError(
          'DUPLICATE_SKIPPED',
          `A different solution already exists at ${targetPath}. Duplicate handling is set to "Skip". Change it to "Keep both" or "Overwrite", then retry.`,
        );
      } else {
        // A concurrent edit or an interrupted earlier run changed the file.
        // Never overwrite it silently: pick the next free version instead.
        const chosen = await this.chooseNextAvailableVersion(
          token,
          repo,
          directory,
          language,
          submission.code,
        );
        targetPath = chosen.path;
        solutionAction = chosen.action;
        // If the chosen path saved us from an accidental overwrite, fall back to
        // strict version checks rather than 409 loops.
      }
      if (!syncedAt) syncedAt = now;
      await this.queue.saveProgress(job.id, { targetPath, solutionAction, syncedAt }, now);
    }

    const fileName = targetPath.slice(targetPath.lastIndexOf('/') + 1);
    const readmePath = `${directory}/README.md`;
    const metadataPath = `${directory}/metadata.json`;
    let latestCommit: { sha: string; url: string } | null = null;
    let solutionUrl: string;

    if (solutionAction === 'identical') {
      const existing = await this.github.getFile(token, repo, targetPath);
      if (!existing || existing.content !== submission.code) {
        throw new AppError(
          'GITHUB_CONFLICT',
          'The solution file changed on GitHub while SmartyLeet was syncing. It will retry safely.',
          { retryable: true },
        );
      }
      solutionUrl = existing.htmlUrl || fallbackBlobUrl(repo, targetPath);
    } else {
      const existing =
        solutionAction === 'overwrite' ? await this.github.getFile(token, repo, targetPath) : null;
      const result = await this.github.createOrUpdateFile(
        token,
        repo,
        targetPath,
        submission.code,
        `Add ${submission.title} solution (${language.canonicalName})`,
        existing?.sha ?? null,
      );
      solutionAction = existing ? 'overwrite' : 'create';
      solutionUrl = result.htmlUrl || fallbackBlobUrl(repo, targetPath);
      latestCommit = { sha: result.commitSha, url: result.commitUrl };
      await this.queue.saveProgress(
        job.id,
        {
          targetPath,
          solutionAction,
          syncedAt,
          commitSha: result.commitSha,
          commitUrl: result.commitUrl,
        },
        this.now(),
      );
    }

    const metadataInput: MetadataInput = {
      title: submission.title,
      slug: submission.problemSlug,
      difficulty: submission.difficulty,
      language: submission.language || language.canonicalName,
      languageId: language.id,
      fileName,
      submissionId: submission.submissionId,
      submittedAt: submission.submittedAt,
      syncedAt: new Date(syncedAt).toISOString(),
      descriptionExcerpt: submission.descriptionExcerpt,
      topics: submission.topics,
    };
    const readme = generateReadme(metadataInput);
    const metadata = generateMetadataJson(metadataInput);

    const uploadGenerated = async (path: string, content: string, message: string): Promise<string> => {
      const existing = await this.github.getFile(token, repo, path);
      if (existing && existing.content === content) {
        return existing.htmlUrl || fallbackBlobUrl(repo, path);
      }
      const result = await this.github.createOrUpdateFile(
        token,
        repo,
        path,
        content,
        message,
        existing?.sha ?? null,
      );
      latestCommit = { sha: result.commitSha, url: result.commitUrl };
      return result.htmlUrl || fallbackBlobUrl(repo, path);
    };

    await uploadGenerated(readmePath, readme, `Add README for ${submission.title}`);
    await uploadGenerated(
      metadataPath,
      metadata,
      `Add metadata for ${submission.title} (submission ${submission.submissionId})`,
    );

    if (!latestCommit) {
      if (job.commitSha) {
        latestCommit = { sha: job.commitSha, url: job.commitUrl ?? '' };
      } else {
        const latest = await this.github.getLatestCommit(token, repo, targetPath);
        if (latest) latestCommit = { sha: latest.sha, url: latest.htmlUrl };
      }
    }
    if (!latestCommit) {
      throw new AppError(
        'GITHUB_UNEXPECTED_RESPONSE',
        'GitHub did not return commit information for this sync. SmartyLeet will retry to confirm the upload.',
        { retryable: true },
      );
    }

    const commitUrl = latestCommit.url || `${repo.htmlUrl}/commit/${latestCommit.sha}`;
    return {
      syncedAt,
      github: {
        path: targetPath,
        url: solutionUrl || fallbackBlobUrl(repo, targetPath),
        fileName,
        commitSha: latestCommit.sha,
        commitUrl,
        files: {
          solution: targetPath,
          readme: readmePath,
          metadata: metadataPath,
        },
      },
    };
  }
}

export const syncEngine = new SyncEngine();

/** Builds the redacted public state returned to extension pages. */
export async function buildExtensionState(version: string): Promise<ExtensionState> {
  const [settings, connection, history, queue, meta] = await Promise.all([
    storage.getSettings(),
    storage.getConnection(),
    storage.getHistory(),
    storage.getQueue(),
    storage.getMeta(),
  ]);
  const publicConnection = {
    connected: Boolean(connection?.token && connection.account),
    needsReauth: Boolean(connection?.needsReauth),
    account: connection?.account ?? null,
    repo: connection?.repo ?? null,
    connectedAt: connection?.connectedAt,
    lastVerifiedAt: connection?.lastVerifiedAt,
  };
  const queueSummary = {
    pending: queue.filter((job) => job.status === 'pending').length,
    retrying: queue.filter((job) => job.status === 'retrying').length,
    processing: queue.filter((job) => job.status === 'processing').length,
    failed: queue.filter((job) => job.status === 'failed').length,
    total: queue.length,
  };
  return {
    settings,
    github: publicConnection,
    stats: computeStats(history),
    queue: queueSummary,
    lastSyncAttemptAt: meta.lastSyncAttemptAt ?? null,
    version,
  };
}
