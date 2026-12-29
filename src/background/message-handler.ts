import type { ApiResponse, ContentRequest, ContentResponse, UiRequest } from '../types/messages';
import type {
  ExportBundle,
  ExtensionState,
  GitHubRepo,
  ProcessSummary,
  RetrievalErrorCode,
  StoredGitHubConnection,
  SubmissionCandidate,
  SubmissionPayload,
  SyncRecord,
} from '../types';
import { EXTENSION_VERSION, LEETCODE_ORIGIN, MAX_SYNC_ATTEMPTS, PAGE_PATHS } from '../shared/constants';
import * as storage from '../services/storage-service';
import { githubService, type GitHubService } from '../services/github-service';
import { notificationService } from '../services/notification-service';
import { AppError, isAppError, toPublicError, type ErrorCode } from '../utils/errors';
import {
  isRecord,
  isNonEmptyString,
  isValidLeetCodeSlug,
  isValidOwnerName,
  isValidRepoName,
  isValidSubmissionId,
  isValidTokenFormat,
  redactSecrets,
  validateSettingsPatch,
  validateSubmissionPayload,
} from '../utils/validation';
import { queueManager, type QueueManager } from './queue-manager';
import { SyncEngine, buildExtensionState } from './sync-engine';
import { clearQueueAlarm, scheduleWakeForQueue } from './alarm-scheduler';

type NotificationService = typeof notificationService;

export interface BackgroundControllerDeps {
  queue?: QueueManager;
  engine?: SyncEngine;
  github?: GitHubService;
  notifications?: NotificationService;
  now?: () => number;
  scheduleWake?: (queue: QueueManager) => Promise<void>;
  clearWake?: () => Promise<void>;
}

const CONTENT_ERROR_CODES = new Set<string>([
  'NOT_ACCEPTED',
  'NO_SESSION',
  'USER_MISMATCH',
  'INVALID_SLUG',
  'INVALID_SUBMISSION_ID',
  'INVALID_METADATA',
  'CODE_UNAVAILABLE',
  'SUBMISSION_DETAILS_UNAVAILABLE',
  'NO_ACTIVE_TAB',
  'NOTHING_TO_RETRY',
]);

function errorFromContent(error: { code: string; message: string; detail?: string }): AppError {
  const code = (CONTENT_ERROR_CODES.has(error.code) ? error.code : 'UNKNOWN_ERROR') as ErrorCode;
  return new AppError(code, error.message, { detail: error.detail });
}

function withTimeout<T>(promise: Promise<T>, ms: number, createError: () => AppError): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(createError()), ms);
    promise.then(
      (value) => {
        clearTimeout(timer);
        resolve(value);
      },
      (error: unknown) => {
        clearTimeout(timer);
        reject(error);
      },
    );
  });
}

function isLeetCodeUrl(rawUrl: string, requireProblemPath = false): boolean {
  try {
    const url = new URL(rawUrl);
    if (url.origin !== LEETCODE_ORIGIN) return false;
    return requireProblemPath ? url.pathname.startsWith('/problems/') : true;
  } catch {
    return false;
  }
}

function titleFromSlug(slug: string): string {
  return slug
    .split('-')
    .filter(Boolean)
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(' ');
}

function parseCandidates(raw: unknown): SubmissionCandidate[] {
  if (!Array.isArray(raw)) return [];
  const candidates: SubmissionCandidate[] = [];
  for (const item of raw) {
    if (!isRecord(item)) continue;
    if (!isValidSubmissionId(item.submissionId) || !isValidLeetCodeSlug(item.problemSlug)) continue;
    candidates.push({
      submissionId: item.submissionId,
      problemSlug: item.problemSlug,
      ...(typeof item.title === 'string' && item.title.length <= 300 ? { title: item.title } : {}),
      ...(typeof item.timestamp === 'number' && Number.isFinite(item.timestamp)
        ? { timestamp: item.timestamp }
        : {}),
    });
    if (candidates.length >= 8) break;
  }
  return candidates;
}

export class BackgroundController {
  private readonly queue: QueueManager;
  private readonly engine: SyncEngine;
  private readonly github: GitHubService;
  private readonly notifications: NotificationService;
  private readonly now: () => number;
  private readonly scheduleWake: (queue: QueueManager) => Promise<void>;
  private readonly clearWake: () => Promise<void>;

  constructor(deps: BackgroundControllerDeps = {}) {
    this.queue = deps.queue ?? queueManager;
    this.github = deps.github ?? githubService;
    this.notifications = deps.notifications ?? notificationService;
    this.now = deps.now ?? (() => Date.now());
    this.engine =
      deps.engine ?? new SyncEngine(this.queue, this.github, this.notifications, { now: this.now });
    this.scheduleWake = deps.scheduleWake ?? ((queue) => scheduleWakeForQueue(queue, this.now()));
    this.clearWake = deps.clearWake ?? clearQueueAlarm;
  }

  /** Called on worker start, install, update, and browser startup. */
  async bootstrap(): Promise<void> {
    await storage.ensureInitialized();
    await this.processAndSchedule();
  }

  /** Called by the alarm listener. */
  async wake(): Promise<void> {
    await this.processAndSchedule();
  }

  private async processAndSchedule(): Promise<ProcessSummary> {
    try {
      return await this.engine.processQueue();
    } finally {
      try {
        await this.scheduleWake(this.queue);
      } catch {
        // Scheduling is best-effort; the queue remains durable in storage.
      }
    }
  }

  private version(): string {
    try {
      return globalThis.chrome?.runtime?.getManifest?.().version ?? EXTENSION_VERSION;
    } catch {
      return EXTENSION_VERSION;
    }
  }

  private async buildState(): Promise<ExtensionState> {
    return buildExtensionState(this.version());
  }

  private async requireConnection(): Promise<StoredGitHubConnection> {
    const connection = await storage.getConnection();
    if (!connection?.token || !connection.account) {
      throw new AppError(
        'GITHUB_NOT_CONNECTED',
        'Connect GitHub and select a repository in the GitHub tab before syncing.',
      );
    }
    if (connection.needsReauth) {
      throw new AppError(
        'GITHUB_AUTH_INVALID',
        'GitHub rejected the stored token. Reconnect GitHub in the GitHub tab to resume syncing.',
      );
    }
    return connection;
  }

  private async requireRepoConnection(): Promise<StoredGitHubConnection> {
    const connection = await this.requireConnection();
    if (!connection.repo) {
      throw new AppError(
        'REPO_NOT_CONNECTED',
        'Select a GitHub repository in the GitHub tab before syncing.',
      );
    }
    return connection;
  }

  private async markNeedsReauth(token: string): Promise<void> {
    try {
      const current = await storage.getConnection();
      if (current && current.token === token) {
        if (!current.needsReauth) {
          await storage.saveConnection({ ...current, needsReauth: true });
        }
        await this.notifications.notifyAuthExpired();
      }
    } catch {
      // Preserve the original error for the caller.
    }
  }

  private async callGitHub<T>(
    connection: StoredGitHubConnection,
    operation: (token: string) => Promise<T>,
  ): Promise<T> {
    try {
      return await operation(connection.token);
    } catch (error) {
      if (isAppError(error) && error.code === 'GITHUB_AUTH_INVALID') {
        await this.markNeedsReauth(connection.token);
      }
      throw error;
    }
  }

  private async prepareRepositoryAndSave(
    connection: StoredGitHubConnection,
    repo: GitHubRepo,
  ): Promise<GitHubRepo> {
    if (!repo.canPush) {
      throw new AppError(
        'REPO_PUSH_PERMISSION_MISSING',
        'Your GitHub account has read-only access to this repository. Choose a repository you can write to.',
      );
    }
    const now = this.now();
    const refreshed = await this.callGitHub(connection, async (token) => {
      await this.github.ensureRootFiles(token, repo);
      await this.github.testWriteAccess(token, repo);
      try {
        return await this.github.refreshRepository(token, repo);
      } catch (error) {
        if (isAppError(error) && error.code === 'GITHUB_AUTH_INVALID') throw error;
        return repo;
      }
    });
    await storage.saveConnection({
      ...connection,
      repo: refreshed,
      needsReauth: false,
      lastVerifiedAt: now,
    });
    return refreshed;
  }

  // --- UI message handlers ------------------------------------------------

  private async handleGetState(): Promise<ExtensionState> {
    return this.buildState();
  }

  private async handleGetHistory(): Promise<SyncRecord[]> {
    const history = await this.queue.getHistorySnapshot();
    return history.slice().sort((a, b) => b.createdAt - a.createdAt);
  }

  private async handleConnectGitHub(tokenInput: string): Promise<ExtensionState> {
    const token = tokenInput.trim();
    if (!isValidTokenFormat(token)) {
      throw new AppError(
        'GITHUB_TOKEN_FORMAT',
        'Enter a valid GitHub fine-grained personal access token. It should be a single line of 20–512 characters with no spaces.',
      );
    }
    const account = await this.github.validateToken(token);
    const previous = await storage.getConnection();
    let repo: GitHubRepo | null = null;
    if (previous?.repo) {
      try {
        const checked = await this.github.getRepository(token, previous.repo.owner, previous.repo.name);
        if (checked.canPush) {
          // The repository's `permissions` reflect the account's role, not the
          // token's granted scopes. Verify the new token can actually write
          // before keeping the previous selection.
          try {
            await this.github.testWriteAccess(token, checked);
            repo = checked;
          } catch (error) {
            if (isAppError(error) && error.code === 'GITHUB_AUTH_INVALID') throw error;
            repo = null;
          }
        }
      } catch (error) {
        if (isAppError(error) && error.code === 'GITHUB_AUTH_INVALID') throw error;
        repo = null;
      }
    }
    const now = this.now();
    await storage.saveConnection({
      token,
      account,
      repo,
      needsReauth: false,
      connectedAt: previous?.connectedAt ?? now,
      lastVerifiedAt: now,
    });
    if (repo) await this.processAndSchedule();
    return this.buildState();
  }

  private async handleListRepositories() {
    const connection = await this.requireConnection();
    return this.callGitHub(connection, (token) => this.github.listRepositories(token));
  }

  private async handleSelectRepository(ownerInput: string, nameInput: string): Promise<ExtensionState> {
    if (!isValidOwnerName(ownerInput) || !isValidRepoName(nameInput)) {
      throw new AppError('INVALID_SLUG', 'Select a valid GitHub repository.');
    }
    const connection = await this.requireConnection();
    const repo = await this.callGitHub(connection, (token) =>
      this.github.getRepository(token, ownerInput, nameInput),
    );
    await this.prepareRepositoryAndSave(connection, repo);
    await this.processAndSchedule();
    return this.buildState();
  }

  private async handleCreateRepository(
    nameInput: string,
    isPrivate: boolean,
    confirmed: unknown,
  ): Promise<ExtensionState> {
    if (confirmed !== true) {
      throw new AppError(
        'CONFIRMATION_REQUIRED',
        'Confirm that you want SmartyLeet to create this repository on your GitHub account.',
      );
    }
    if (!isValidRepoName(nameInput)) {
      throw new AppError(
        'GITHUB_VALIDATION_FAILED',
        'Use 1–100 letters, numbers, dots, hyphens, or underscores for the repository name.',
      );
    }
    const connection = await this.requireConnection();
    const existing = await this.callGitHub(connection, async (token) => {
      try {
        return await this.github.getRepository(token, connection.account.login, nameInput);
      } catch (error) {
        if (isAppError(error) && error.code === 'GITHUB_REPO_NOT_FOUND') return null;
        throw error;
      }
    });
    if (existing) {
      throw new AppError(
        'GITHUB_VALIDATION_FAILED',
        `The repository ${existing.fullName} already exists. Select it from the list instead.`,
      );
    }
    const created = await this.callGitHub(connection, (token) =>
      this.github.createRepository(token, nameInput, isPrivate),
    );
    await this.prepareRepositoryAndSave(connection, { ...created, canPush: true });
    await this.processAndSchedule();
    return this.buildState();
  }

  private async handleTestConnection() {
    const connection = await this.requireConnection();
    let repo = connection.repo;
    const account = await this.callGitHub(connection, async (token) => {
      const verifiedAccount = await this.github.validateToken(token);
      if (repo) {
        const freshRepo = await this.github.getRepository(token, repo.owner, repo.name);
        if (!freshRepo.canPush) {
          throw new AppError(
            'REPO_PUSH_PERMISSION_MISSING',
            'Your GitHub account has read-only access to this repository. Choose a repository you can write to.',
          );
        }
        await this.github.testWriteAccess(token, freshRepo);
        try {
          repo = await this.github.refreshRepository(token, freshRepo);
        } catch (error) {
          if (isAppError(error) && error.code === 'GITHUB_AUTH_INVALID') throw error;
          repo = freshRepo;
        }
      }
      return verifiedAccount;
    });
    const testedAt = this.now();
    await storage.saveConnection({
      ...connection,
      account,
      repo,
      needsReauth: false,
      lastVerifiedAt: testedAt,
    });
    await this.processAndSchedule();
    return {
      state: await this.buildState(),
      testedAt,
      message: repo
        ? 'GitHub connection verified, including write access to the selected repository.'
        : 'GitHub token verified. Select a repository to finish setup.',
    };
  }

  private async handleDisconnectGitHub(): Promise<ExtensionState> {
    await storage.clearConnection();
    await this.clearWake();
    return this.buildState();
  }

  private async handleUpdateSettings(patchInput: unknown): Promise<ExtensionState> {
    const patch = validateSettingsPatch(patchInput);
    if (!patch) {
      throw new AppError('INVALID_SETTINGS', 'One or more settings are invalid.');
    }
    const current = await storage.getSettings();
    await storage.saveSettings({ ...current, ...patch });
    return this.buildState();
  }

  private async handleClearLocalData(confirmed: unknown): Promise<ExtensionState> {
    if (confirmed !== true) {
      throw new AppError(
        'CONFIRMATION_REQUIRED',
        'Confirm that you want to clear all local SmartyLeet data.',
      );
    }
    await this.engine.whenIdle();
    await this.clearWake();
    await storage.clearAllData();
    await storage.ensureInitialized();
    return this.buildState();
  }

  private async handleExportData(): Promise<ExportBundle> {
    const state = await this.buildState();
    const history = await this.queue.getHistorySnapshot();
    const jobs = await this.queue.getQueueSnapshot();
    return {
      exportedAt: new Date(this.now()).toISOString(),
      extensionVersion: this.version(),
      settings: state.settings,
      github: state.github,
      history,
      queue: jobs.map((job) => ({
        submissionId: job.submission.submissionId,
        problemSlug: job.submission.problemSlug,
        title: job.submission.title,
        language: job.submission.language,
        status: job.status,
        attempts: job.attempts,
        source: job.source,
        createdAt: job.createdAt,
        updatedAt: job.updatedAt,
        nextAttemptAt: job.nextAttemptAt,
        ...(job.lastError ? { lastError: job.lastError } : {}),
        codeIncluded: false as const,
      })),
      note: 'GitHub tokens are never exported. Source code of queued jobs is intentionally omitted from exports.',
    };
  }

  private async handleRetryJob(
    submissionIdInput: string,
  ): Promise<{ state: ExtensionState; message: string }> {
    if (!isValidSubmissionId(submissionIdInput)) {
      throw new AppError('JOB_NOT_FOUND', 'The submission ID for this retry is invalid.');
    }
    await this.requireRepoConnection();
    const job = await this.queue.getJob(submissionIdInput);
    if (!job) {
      throw new AppError(
        'JOB_NOT_FOUND',
        'This sync job is no longer in the queue, so it cannot be retried.',
      );
    }
    if (job.status !== 'failed') {
      await this.processAndSchedule();
      return {
        state: await this.buildState(),
        message:
          job.status === 'retrying'
            ? 'This job is already scheduled to retry automatically.'
            : 'This job is already queued.',
      };
    }

    const needsRefetch =
      Boolean(job.retrievalError) ||
      job.lastError?.code === 'CODE_UNAVAILABLE' ||
      job.lastError?.code === 'SUBMISSION_DETAILS_UNAVAILABLE';

    let message = `Queued “${job.submission.title}” for another sync attempt.`;
    if (needsRefetch) {
      const tabs = await this.queryLeetCodeTabs();
      const tab = this.pickLeetCodeTab(tabs);
      if (!tab?.id) {
        throw new AppError(
          'LEETCODE_TAB_UNAVAILABLE',
          'Open the accepted submission on leetcode.com in a browser tab, sign in, then press Retry again so SmartyLeet can re-fetch the code.',
        );
      }
      const submission = await this.fetchSubmissionFromTab(
        tab.id,
        submissionIdInput,
        job.submission.problemSlug,
      );
      const reset = await this.queue.resetForRetry(submissionIdInput, {
        now: this.now(),
        submission,
      });
      if (!reset) {
        throw new AppError('JOB_NOT_FOUND', 'This sync job is no longer in the queue.');
      }
      message = `Re-fetched submission ${submissionIdInput} from LeetCode and queued it for sync.`;
    } else {
      const reset = await this.queue.resetForRetry(submissionIdInput, { now: this.now() });
      if (!reset) {
        throw new AppError('JOB_NOT_FOUND', 'This sync job is no longer in the queue.');
      }
    }

    await this.processAndSchedule();
    return { state: await this.buildState(), message };
  }

  private handleUiMessage(message: UiRequest): Promise<unknown> {
    switch (message.type) {
      case 'GET_STATE':
        return this.handleGetState();
      case 'GET_HISTORY':
        return this.handleGetHistory();
      case 'CONNECT_GITHUB':
        return this.handleConnectGitHub(message.token);
      case 'LIST_REPOSITORIES':
        return this.handleListRepositories();
      case 'SELECT_REPOSITORY':
        return this.handleSelectRepository(message.owner, message.name);
      case 'CREATE_REPOSITORY':
        return this.handleCreateRepository(message.name, message.isPrivate, message.confirmed);
      case 'TEST_CONNECTION':
        return this.handleTestConnection();
      case 'DISCONNECT_GITHUB':
        return this.handleDisconnectGitHub();
      case 'UPDATE_SETTINGS':
        return this.handleUpdateSettings(message.patch);
      case 'RETRY_JOB':
        return this.handleRetryJob(message.submissionId);
      case 'SYNC_NOW':
        return this.handleSyncNow();
      case 'MANUAL_SYNC':
        return this.handleManualSync(message.submissionId, message.problemSlug);
      case 'CLEAR_LOCAL_DATA':
        return this.handleClearLocalData(message.confirm);
      case 'EXPORT_DATA':
        return this.handleExportData();
      default:
        throw new AppError('INVALID_MESSAGE', 'Unsupported request.');
    }
  }

  // --- LeetCode tab communication ----------------------------------------

  private async queryLeetCodeTabs(): Promise<chrome.tabs.Tab[]> {
    const tabsApi = globalThis.chrome?.tabs;
    if (!tabsApi?.query) return [];
    try {
      const tabs = await tabsApi.query({ url: ['https://leetcode.com/problems/*'] });
      if (Array.isArray(tabs) && tabs.length > 0) {
        return tabs.filter((tab) => !tab.url || isLeetCodeUrl(tab.url, true));
      }
    } catch {
      // Fall through to querying all tabs and filtering locally.
    }
    try {
      const all = await tabsApi.query({});
      return (all ?? []).filter((tab) => typeof tab.url === 'string' && isLeetCodeUrl(tab.url, true));
    } catch {
      return [];
    }
  }

  private pickLeetCodeTab(tabs: chrome.tabs.Tab[], submissionId?: string): chrome.tabs.Tab | null {
    const usable = tabs.filter((tab) => typeof tab.id === 'number');
    if (usable.length === 0) return null;
    if (submissionId) {
      const direct = usable.find((tab) => tab.url?.includes(`/submissions/${submissionId}`));
      if (direct) return direct;
    }
    const active = usable.find((tab) => tab.active);
    if (active) return active;
    return usable.slice().sort((a, b) => (b.lastAccessed ?? 0) - (a.lastAccessed ?? 0))[0] ?? null;
  }

  private async sendToTab(tabId: number, request: ContentRequest): Promise<ContentResponse> {
    const tabsApi = globalThis.chrome?.tabs;
    if (!tabsApi?.sendMessage) {
      throw new AppError('CONTENT_SCRIPT_UNAVAILABLE', 'The LeetCode tab could not be reached.');
    }
    let response: unknown;
    try {
      response = await withTimeout(
        Promise.resolve(tabsApi.sendMessage(tabId, request) as Promise<unknown>),
        30_000,
        () =>
          new AppError(
            'CONTENT_SCRIPT_UNAVAILABLE',
            'The LeetCode tab did not respond in time. Reload the LeetCode page and try again.',
          ),
      );
    } catch (error) {
      if (isAppError(error)) throw error;
      throw new AppError(
        'CONTENT_SCRIPT_UNAVAILABLE',
        'SmartyLeet is not connected to this LeetCode tab. Reload the LeetCode page, then try again.',
      );
    }
    if (!isRecord(response) || typeof response.ok !== 'boolean') {
      throw new AppError(
        'CONTENT_SCRIPT_UNAVAILABLE',
        'The LeetCode tab returned an unexpected response. Reload the LeetCode page and try again.',
      );
    }
    return response as unknown as ContentResponse;
  }

  private async fetchSubmissionFromTab(
    tabId: number,
    submissionId: string,
    problemSlug?: string,
  ): Promise<SubmissionPayload> {
    const request: ContentRequest = {
      type: 'SL_FETCH_SUBMISSION',
      submissionId,
      ...(problemSlug ? { problemSlug } : {}),
    };
    const response = await this.sendToTab(tabId, request);
    if (!response.ok) throw errorFromContent(response.error);
    if (!('submission' in response)) {
      throw new AppError('INVALID_SUBMISSION', 'LeetCode returned an unexpected submission response.');
    }
    const payload = validateSubmissionPayload(response.submission);
    if (!payload) {
      throw new AppError(
        'INVALID_SUBMISSION',
        'The submission data retrieved from LeetCode was incomplete or invalid. Nothing was uploaded.',
      );
    }
    if (payload.submissionId !== submissionId) {
      throw new AppError('INVALID_SUBMISSION', 'LeetCode returned data for a different submission.');
    }
    if (problemSlug && payload.problemSlug !== problemSlug) {
      throw new AppError('INVALID_SLUG', 'The submission belongs to a different problem.');
    }
    return payload;
  }

  private async scanCandidatesFromTab(tabId: number, problemSlug?: string): Promise<SubmissionCandidate[]> {
    const request: ContentRequest = {
      type: 'SL_SCAN_LATEST',
      ...(problemSlug ? { problemSlug } : {}),
    };
    const response = await this.sendToTab(tabId, request);
    if (!response.ok) throw errorFromContent(response.error);
    if (!('candidates' in response)) {
      throw new AppError('INVALID_SUBMISSION', 'LeetCode returned an unexpected scan response.');
    }
    return parseCandidates(response.candidates);
  }

  private async isAlreadyKnown(submissionId: string): Promise<'synced' | 'queued' | 'failed' | null> {
    const history = await this.queue.getHistorySnapshot();
    if (history.some((record) => record.submissionId === submissionId && record.status === 'synced')) {
      return 'synced';
    }
    const job = await this.queue.getJob(submissionId);
    if (job) return job.status === 'failed' ? 'failed' : 'queued';
    return null;
  }

  private async enqueueFetched(
    submission: SubmissionPayload,
    source: 'auto' | 'manual',
  ): Promise<{ status: 'queued' | 'synced' | 'queued-existing' | 'failed-existing'; message: string }> {
    const result = await this.queue.enqueueAccepted(submission, source, { now: this.now() });
    if (result.status === 'duplicate_synced') {
      return {
        status: 'synced',
        message: `Submission ${submission.submissionId} is already synced. No duplicate commit was created.`,
      };
    }
    if (result.status === 'duplicate_queued') {
      const failed = result.job?.status === 'failed';
      return {
        status: failed ? 'failed-existing' : 'queued-existing',
        message: failed
          ? `Submission ${submission.submissionId} has a failed sync job. Use Retry to try it again.`
          : `Submission ${submission.submissionId} is already queued.`,
      };
    }
    return { status: 'queued', message: `Queued “${submission.title}” for sync.` };
  }

  /** Scans a LeetCode tab for the newest accepted submission that is not yet synced or queued. */
  private async scanAndEnqueueFromTab(
    tabId: number,
    source: 'auto' | 'manual',
    problemSlug?: string,
  ): Promise<{ queued: boolean; submissionId: string; message: string }> {
    const candidates = await this.scanCandidatesFromTab(tabId, problemSlug);
    if (candidates.length === 0) {
      throw new AppError(
        'NOTHING_TO_RETRY',
        'No accepted submissions were found for this problem on your LeetCode account.',
      );
    }
    const eligible: SubmissionCandidate[] = [];
    for (const candidate of candidates) {
      if ((await this.isAlreadyKnown(candidate.submissionId)) === null) eligible.push(candidate);
    }
    if (eligible.length === 0) {
      return {
        queued: false,
        submissionId: candidates[0].submissionId,
        message: 'The latest accepted submissions for this problem are already synced or queued.',
      };
    }

    let lastError: unknown;
    for (const candidate of eligible) {
      try {
        const payload = await this.fetchSubmissionFromTab(
          tabId,
          candidate.submissionId,
          candidate.problemSlug,
        );
        const result = await this.enqueueFetched(payload, source);
        return {
          queued: result.status === 'queued',
          submissionId: payload.submissionId,
          message: result.message,
        };
      } catch (error) {
        lastError = error;
      }
    }
    throw lastError instanceof Error
      ? lastError
      : new AppError(
          'INVALID_SUBMISSION',
          'Could not retrieve an accepted submission from the LeetCode tab.',
        );
  }

  private async handleSyncNow() {
    await this.requireRepoConnection();
    const firstRun = await this.processAndSchedule();
    let totalProcessed = firstRun.processed;
    let queued = 0;
    let scanNote = '';
    let scanned = false;

    const tabs = await this.queryLeetCodeTabs();
    const tab = this.pickLeetCodeTab(tabs);
    if (tab?.id) {
      scanned = true;
      const result = await this.scanAndEnqueueFromTab(tab.id, 'manual');
      scanNote = result.message;
      if (result.queued) {
        queued = 1;
        const secondRun = await this.processAndSchedule();
        totalProcessed += secondRun.processed;
      }
    }

    let message: string;
    if (queued > 0) {
      message = `${scanNote} ${totalProcessed} sync job${totalProcessed === 1 ? '' : 's'} processed.`;
    } else if (totalProcessed > 0) {
      message = `${totalProcessed} queued sync job${totalProcessed === 1 ? '' : 's'} processed.${scanNote ? ` ${scanNote}` : ''}`;
    } else if (!scanned) {
      message = 'Everything is up to date. No pending jobs, and no LeetCode problem tab is open.';
    } else {
      message = scanNote || 'Everything is up to date.';
    }

    return {
      state: await this.buildState(),
      queued,
      processed: totalProcessed,
      message,
    };
  }

  private async handleManualSync(submissionIdInput?: string, problemSlugInput?: string) {
    await this.requireRepoConnection();
    const submissionId = typeof submissionIdInput === 'string' ? submissionIdInput.trim() : undefined;
    const problemSlug = typeof problemSlugInput === 'string' ? problemSlugInput.trim() : undefined;
    if (submissionId !== undefined && !isValidSubmissionId(submissionId)) {
      throw new AppError('INVALID_SUBMISSION_ID', 'Enter a numeric LeetCode submission ID.');
    }
    if (problemSlug !== undefined && !isValidLeetCodeSlug(problemSlug)) {
      throw new AppError('INVALID_SLUG', 'Enter a valid LeetCode problem slug (for example, two-sum).');
    }

    const tabs = await this.queryLeetCodeTabs();
    const tab = this.pickLeetCodeTab(tabs, submissionId);
    if (!tab?.id) {
      throw new AppError(
        'LEETCODE_TAB_UNAVAILABLE',
        'Open leetcode.com in a browser tab, sign in, and load the problem page. SmartyLeet uses that tab’s session to fetch your own accepted submission.',
      );
    }

    if (submissionId) {
      const known = await this.isAlreadyKnown(submissionId);
      if (known === 'synced') {
        return {
          state: await this.buildState(),
          submissionId,
          message: `Submission ${submissionId} is already synced. No duplicate commit was created.`,
        };
      }
      if (known === 'queued' || known === 'failed') {
        return {
          state: await this.buildState(),
          submissionId,
          message:
            known === 'failed'
              ? `Submission ${submissionId} has a failed sync job. Use Retry to try it again.`
              : `Submission ${submissionId} is already queued.`,
        };
      }
      const payload = await this.fetchSubmissionFromTab(tab.id, submissionId, problemSlug);
      const result = await this.enqueueFetched(payload, 'manual');
      if (result.status === 'queued') await this.processAndSchedule();
      return { state: await this.buildState(), submissionId, message: result.message };
    }

    const result = await this.scanAndEnqueueFromTab(tab.id, 'manual', problemSlug);
    let message = result.message;
    if (result.queued) {
      const summary = await this.processAndSchedule();
      message = `${result.message} ${summary.processed} sync job${summary.processed === 1 ? '' : 's'} processed.`;
    }
    return {
      state: await this.buildState(),
      submissionId: result.submissionId,
      message,
    };
  }

  // --- Content-script reports --------------------------------------------

  private async handleSubmissionAccepted(payloadInput: unknown) {
    const payload = validateSubmissionPayload(payloadInput);
    if (!payload) {
      throw new AppError('INVALID_SUBMISSION', 'The accepted submission data was incomplete or invalid.');
    }
    const settings = await storage.getSettings();
    if (!settings.autoSync) {
      return {
        queued: false,
        duplicate: false,
        message: 'Automatic sync is off. The submission was not queued.',
      };
    }
    const result = await this.queue.enqueueAccepted(payload, 'auto', { now: this.now() });
    if (result.status === 'queued') {
      await this.processAndSchedule();
      return { queued: true, duplicate: false, message: `Queued submission ${payload.submissionId}.` };
    }
    return {
      queued: false,
      duplicate: true,
      message:
        result.status === 'duplicate_synced'
          ? 'This submission is already synced.'
          : 'This submission is already in the sync queue.',
    };
  }

  private async handleSubmissionRetrievalFailed(message: Record<string, unknown>) {
    const submissionId = message.submissionId;
    const problemSlug = message.problemSlug;
    const error = message.error;
    if (!isValidSubmissionId(submissionId) || !isValidLeetCodeSlug(problemSlug)) {
      throw new AppError('INVALID_SUBMISSION', 'The failed submission report was invalid.');
    }
    if (
      !isRecord(error) ||
      (error.code !== 'CODE_UNAVAILABLE' && error.code !== 'SUBMISSION_DETAILS_UNAVAILABLE')
    ) {
      throw new AppError('INVALID_SUBMISSION', 'The failed submission report had an invalid error code.');
    }
    const errorMessage = isNonEmptyString(error.message, 500)
      ? error.message
      : 'The accepted submission could not be retrieved from LeetCode.';
    const title =
      typeof message.title === 'string' && message.title.trim().length > 0
        ? message.title.replace(/\s+/g, ' ').trim().slice(0, 300)
        : titleFromSlug(problemSlug);
    const code = error.code as RetrievalErrorCode;

    const settings = await storage.getSettings();
    if (!settings.autoSync) {
      return {
        queued: false,
        duplicate: false,
        message: 'Automatic sync is off. The failed retrieval was not recorded.',
      };
    }

    // The code could not be retrieved. A placeholder payload lets the queue
    // record an actionable failure without ever uploading an empty solution.
    const now = this.now();
    const fallback: SubmissionPayload = {
      submissionId,
      problemSlug,
      title,
      difficulty: 'Unknown',
      language: 'Unknown',
      languageId: 'unknown',
      code: '',
      descriptionExcerpt: '',
      topics: [],
      submittedAt: new Date(now).toISOString(),
      submissionStatus: 'Accepted',
    };
    const result = await this.queue.enqueueAccepted(fallback, 'auto', {
      now,
      retrievalError: { code, message: errorMessage },
      maxAttempts: MAX_SYNC_ATTEMPTS,
    });
    if (result.status === 'queued') {
      await this.processAndSchedule();
      return { queued: true, duplicate: false, message: 'Recorded a retrieval failure for this submission.' };
    }
    return { queued: false, duplicate: true, message: 'This submission is already recorded.' };
  }

  private isExtensionSender(sender: chrome.runtime.MessageSender): boolean {
    const id = globalThis.chrome?.runtime?.id;
    return (
      typeof id === 'string' &&
      sender.id === id &&
      typeof sender.url === 'string' &&
      sender.url.startsWith(`chrome-extension://${id}/`)
    );
  }

  private isContentSender(sender: chrome.runtime.MessageSender): boolean {
    const id = globalThis.chrome?.runtime?.id;
    return (
      typeof id === 'string' &&
      sender.id === id &&
      Boolean(sender.tab) &&
      typeof sender.url === 'string' &&
      isLeetCodeUrl(sender.url)
    );
  }

  /** Entry point used by chrome.runtime.onMessage. Never throws; returns a redacted response. */
  async handleMessage(message: unknown, sender: chrome.runtime.MessageSender): Promise<ApiResponse<unknown>> {
    const attemptedToken =
      isRecord(message) && message.type === 'CONNECT_GITHUB' && typeof message.token === 'string'
        ? message.token
        : null;
    try {
      if (!isRecord(message) || typeof message.type !== 'string') {
        throw new AppError('INVALID_MESSAGE', 'Malformed message.');
      }

      if (message.type === 'SUBMISSION_ACCEPTED' || message.type === 'SUBMISSION_RETRIEVAL_FAILED') {
        if (!this.isContentSender(sender)) {
          throw new AppError('FORBIDDEN', 'This message is only accepted from LeetCode content scripts.');
        }
        if (message.type === 'SUBMISSION_ACCEPTED') {
          return { ok: true, data: await this.handleSubmissionAccepted(message.payload) };
        }
        return { ok: true, data: await this.handleSubmissionRetrievalFailed(message) };
      }

      if (!this.isExtensionSender(sender)) {
        throw new AppError('FORBIDDEN', 'This message is only accepted from SmartyLeet extension pages.');
      }
      return { ok: true, data: await this.handleUiMessage(message as unknown as UiRequest) };
    } catch (error) {
      const storedToken = await storage
        .getConnection()
        .then((connection) => connection?.token ?? null)
        .catch(() => null);
      return {
        ok: false,
        error: toPublicError(error, [storedToken, attemptedToken, redactSecrets(attemptedToken ?? '')]),
      };
    }
  }
}

export const backgroundController = new BackgroundController();

/** Opens the dashboard at a given section; used by notification clicks. */
export async function openDashboard(section = 'overview'): Promise<void> {
  const url = globalThis.chrome?.runtime?.getURL?.(`${PAGE_PATHS.dashboard}#/${section}`);
  if (!url) return;
  try {
    await globalThis.chrome?.tabs?.create({ url });
  } catch {
    // Ignore failures to open a new tab; the user can open the dashboard from the popup.
  }
}
