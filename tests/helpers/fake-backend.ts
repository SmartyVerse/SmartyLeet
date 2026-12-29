import type { Mock } from 'vitest';
import { DEFAULT_SETTINGS, EXTENSION_VERSION } from '../../src/shared/constants';
import type {
  ExportBundle,
  ExtensionState,
  GitHubAccount,
  GitHubRepo,
  RepositoryOption,
  Settings,
  Stats,
  SyncNowResult,
  SyncRecord,
} from '../../src/types';
import type { ApiResponse, UiRequest } from '../../src/types/messages';

export const NOW = Date.parse('2026-12-29T12:00:00.000Z');

export const FAKE_ACCOUNT: GitHubAccount = {
  login: 'octocat',
  id: 1,
  avatarUrl: 'https://avatars.githubusercontent.com/u/1?v=4',
  htmlUrl: 'https://github.com/octocat',
};

export const FAKE_REPO: GitHubRepo = {
  owner: 'octocat',
  name: 'SmartyLeet',
  fullName: 'octocat/SmartyLeet',
  htmlUrl: 'https://github.com/octocat/SmartyLeet',
  defaultBranch: 'main',
  private: true,
  canPush: true,
};

export const REPO_OPTIONS: RepositoryOption[] = [
  { ...FAKE_REPO, updatedAt: '2026-12-28T10:00:00.000Z' },
  {
    owner: 'octocat',
    name: 'read-only-notes',
    fullName: 'octocat/read-only-notes',
    htmlUrl: 'https://github.com/octocat/read-only-notes',
    defaultBranch: 'main',
    private: false,
    canPush: false,
    updatedAt: '2026-12-20T10:00:00.000Z',
  },
];

export const EMPTY_STATS: Stats = {
  totalProblems: 0,
  easy: 0,
  medium: 0,
  hard: 0,
  syncedSubmissions: 0,
  failedSubmissions: 0,
  pendingSubmissions: 0,
  syncRate: 0,
  lastSyncedAt: null,
};

export function makeRecord(overrides: Partial<SyncRecord> = {}): SyncRecord {
  const submissionId = overrides.submissionId ?? '500001';
  return {
    submissionId,
    problemSlug: 'two-sum',
    title: 'Two Sum',
    difficulty: 'Easy',
    language: 'Python3',
    languageId: 'python3',
    status: 'synced',
    source: 'auto',
    createdAt: NOW - 60_000,
    updatedAt: NOW - 30_000,
    syncedAt: NOW - 30_000,
    attempts: 1,
    github: {
      path: 'Easy/Two-Sum/solution.py',
      url: `https://github.com/octocat/SmartyLeet/blob/main/Easy/Two-Sum/solution.py`,
      fileName: 'solution.py',
      commitSha: 'abc123',
      commitUrl: 'https://github.com/octocat/SmartyLeet/commit/abc123',
      files: {
        solution: 'Easy/Two-Sum/solution.py',
        readme: 'Easy/Two-Sum/README.md',
        metadata: 'Easy/Two-Sum/metadata.json',
      },
    },
    ...overrides,
  };
}

export interface FakeBackendOptions {
  connected?: boolean;
  repo?: boolean;
  needsReauth?: boolean;
  settings?: Partial<Settings>;
  stats?: Partial<Stats>;
  history?: SyncRecord[];
  repositories?: RepositoryOption[];
  version?: string;
}

export interface PlatformMock {
  sendRequest: Mock;
  openDashboardPage: Mock;
  subscribeToStateChanges: Mock;
  isExtensionContext: Mock;
}

/**
 * In-memory stand-in for the background worker used by UI tests. It behaves
 * like the real message handler for the handful of flows the UI drives, while
 * recording every request so tests can assert what the UI actually sent.
 */
export class FakeBackend {
  state: ExtensionState;
  history: SyncRecord[];
  repositories: RepositoryOption[];
  requests: UiRequest[] = [];
  stateError: string | null = null;
  selectError: { code: string; message: string } | null = null;
  syncNowMessage = 'Everything is up to date — no new accepted submissions were found.';

  constructor(options: FakeBackendOptions = {}) {
    const connected = options.connected ?? false;
    const repo = options.repo ?? connected;
    this.state = {
      settings: { ...DEFAULT_SETTINGS, ...options.settings },
      github: connected
        ? {
            connected: true,
            needsReauth: options.needsReauth ?? false,
            account: FAKE_ACCOUNT,
            repo: repo ? FAKE_REPO : null,
            connectedAt: NOW - 3_600_000,
            ...(repo ? { lastVerifiedAt: NOW - 600_000 } : {}),
          }
        : { connected: false, needsReauth: false, account: null, repo: null },
      stats: { ...EMPTY_STATS, ...options.stats },
      queue: { pending: 0, retrying: 0, processing: 0, failed: 0, total: 0 },
      lastSyncAttemptAt: null,
      version: options.version ?? EXTENSION_VERSION,
    };
    this.history = options.history ?? [];
    this.repositories = options.repositories ?? REPO_OPTIONS;
  }

  install(platform: PlatformMock): this {
    platform.sendRequest.mockImplementation((request: UiRequest) => this.handle(request));
    platform.openDashboardPage.mockResolvedValue(undefined);
    platform.subscribeToStateChanges.mockReturnValue(() => undefined);
    platform.isExtensionContext.mockReturnValue(true);
    return this;
  }

  private ok<T>(data: T): ApiResponse<T> {
    return { ok: true, data };
  }

  private fail(code: string, message: string): ApiResponse<never> {
    return { ok: false, error: { code, message } };
  }

  private reconnect(): void {
    this.state = {
      ...this.state,
      github: {
        ...this.state.github,
        connected: true,
        needsReauth: false,
        account: FAKE_ACCOUNT,
        connectedAt: NOW,
      },
    };
  }

  private disconnect(): void {
    this.state = {
      ...this.state,
      github: { connected: false, needsReauth: false, account: null, repo: null },
    };
  }

  async handle(request: UiRequest): Promise<ApiResponse<any>> {
    this.requests.push(request);
    switch (request.type) {
      case 'GET_STATE':
        if (this.stateError) return this.fail('RUNTIME_ERROR', this.stateError);
        return this.ok(this.state);
      case 'GET_HISTORY':
        return this.ok(this.history);
      case 'UPDATE_SETTINGS':
        this.state = { ...this.state, settings: { ...this.state.settings, ...request.patch } };
        return this.ok(this.state);
      case 'CONNECT_GITHUB': {
        if (request.token === 'github_pat_invalid_token_for_tests') {
          return this.fail(
            'GITHUB_AUTH_INVALID',
            'GitHub did not accept this token. Check that it has not expired and was copied completely.',
          );
        }
        this.reconnect();
        return this.ok(this.state);
      }
      case 'LIST_REPOSITORIES':
        return this.ok(this.repositories);
      case 'SELECT_REPOSITORY': {
        const match = this.repositories.find(
          (repo) => repo.owner === request.owner && repo.name === request.name,
        );
        if (!match)
          return this.fail('GITHUB_REPO_NOT_FOUND', 'That repository was not found or is not accessible.');
        if (!match.canPush) {
          return this.fail(
            'REPO_PUSH_PERMISSION_MISSING',
            'This token cannot write to that repository. Grant Contents: Read and write.',
          );
        }
        if (this.selectError) {
          return this.fail(this.selectError.code, this.selectError.message);
        }
        this.state = {
          ...this.state,
          github: { ...this.state.github, repo: { ...match }, needsReauth: false },
        };
        return this.ok(this.state);
      }
      case 'CREATE_REPOSITORY': {
        if (!request.confirmed)
          return this.fail('CONFIRMATION_REQUIRED', 'Confirm repository creation first.');
        if (this.repositories.some((repo) => repo.name.toLowerCase() === request.name.toLowerCase())) {
          return this.fail('GITHUB_VALIDATION_FAILED', 'A repository with that name already exists.');
        }
        const created: RepositoryOption = {
          owner: FAKE_ACCOUNT.login,
          name: request.name,
          fullName: `${FAKE_ACCOUNT.login}/${request.name}`,
          htmlUrl: `https://github.com/${FAKE_ACCOUNT.login}/${request.name}`,
          defaultBranch: 'main',
          private: request.isPrivate,
          canPush: true,
          updatedAt: null,
        };
        this.repositories = [created, ...this.repositories];
        this.state = { ...this.state, github: { ...this.state.github, repo: { ...created } } };
        return this.ok(this.state);
      }
      case 'TEST_CONNECTION':
        return this.ok({
          state: this.state,
          testedAt: Date.now(),
          message: 'GitHub connection is valid and write access was verified.',
        });
      case 'DISCONNECT_GITHUB':
        this.disconnect();
        return this.ok(this.state);
      case 'SYNC_NOW': {
        const result: SyncNowResult = {
          state: this.state,
          queued: 0,
          processed: 0,
          message: this.syncNowMessage,
        };
        return this.ok(result);
      }
      case 'RETRY_JOB': {
        const record = this.history.find((item) => item.submissionId === request.submissionId);
        if (!record) return this.fail('JOB_NOT_FOUND', 'That sync job no longer exists.');
        this.history = this.history.map((item) =>
          item.submissionId === request.submissionId
            ? {
                ...item,
                status: 'synced',
                error: undefined,
                updatedAt: Date.now(),
                syncedAt: Date.now(),
                github: item.github ?? {
                  path: 'Easy/Two-Sum/solution.py',
                  url: 'https://github.com/octocat/SmartyLeet/blob/main/Easy/Two-Sum/solution.py',
                  fileName: 'solution.py',
                  commitSha: 'fedcba987654',
                  commitUrl: 'https://github.com/octocat/SmartyLeet/commit/fedcba987654',
                  files: {
                    solution: 'Easy/Two-Sum/solution.py',
                    readme: 'Easy/Two-Sum/README.md',
                    metadata: 'Easy/Two-Sum/metadata.json',
                  },
                },
              }
            : item,
        );
        return this.ok({
          state: this.state,
          message: `Submission ${request.submissionId} queued for another sync attempt.`,
        });
      }
      case 'MANUAL_SYNC': {
        if (!this.state.github.connected) return this.fail('GITHUB_NOT_CONNECTED', 'Connect GitHub first.');
        if (!this.state.github.repo) return this.fail('REPO_NOT_CONNECTED', 'Select a repository first.');
        return this.ok({
          state: this.state,
          submissionId: request.submissionId ?? '1234567890',
          message: `Manual sync finished for submission ${request.submissionId ?? '1234567890'}.`,
        });
      }
      case 'CLEAR_LOCAL_DATA': {
        if (!request.confirm) return this.fail('CONFIRMATION_REQUIRED', 'Confirmation is required.');
        this.history = [];
        this.state = {
          settings: { ...DEFAULT_SETTINGS },
          github: { connected: false, needsReauth: false, account: null, repo: null },
          stats: { ...EMPTY_STATS },
          queue: { pending: 0, retrying: 0, processing: 0, failed: 0, total: 0 },
          lastSyncAttemptAt: null,
          version: this.state.version,
        };
        return this.ok(this.state);
      }
      case 'EXPORT_DATA': {
        const bundle: ExportBundle = {
          exportedAt: new Date(NOW).toISOString(),
          extensionVersion: this.state.version,
          settings: this.state.settings,
          github: this.state.github,
          history: this.history,
          queue: [],
          note: 'No GitHub token or source code is included in this export.',
        };
        return this.ok(bundle);
      }
      default:
        return this.fail('INVALID_MESSAGE', 'Unsupported request.');
    }
  }
}
