import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { BackgroundController } from '../../src/background/message-handler';
import { QueueManager } from '../../src/background/queue-manager';
import { SyncEngine } from '../../src/background/sync-engine';
import { GitHubService } from '../../src/services/github-service';
import type { notificationService } from '../../src/services/notification-service';
import * as storage from '../../src/services/storage-service';
import { STORAGE_KEYS } from '../../src/shared/constants';
import type { ApiResponse, ContentRequest, ContentResponse } from '../../src/types/messages';
import type {
  ExportBundle,
  ExtensionState,
  ManualSyncResult,
  SyncJob,
  SyncNowResult,
  TestConnectionResult,
} from '../../src/types';
import { createChromeMock, extensionSender, leetcodeSender, type ChromeMock } from '../helpers/chrome-mock';
import { FakeGitHub } from '../helpers/fake-github';

const TAB_URL = 'https://leetcode.com/problems/two-sum/';
const START = Date.parse('2026-12-29T12:00:00.000Z');

interface HttpResult<T> {
  ok: boolean;
  data?: T;
  code?: string;
  message?: string;
  detail?: string;
  raw: string;
}

interface Harness {
  mock: ChromeMock;
  fake: FakeGitHub;
  queue: QueueManager;
  controller: BackgroundController;
  notifications: {
    notifySyncSuccess: ReturnType<typeof vi.fn>;
    notifySyncFailure: ReturnType<typeof vi.fn>;
    notifyAuthExpired: ReturnType<typeof vi.fn>;
  };
  scheduleWake: ReturnType<typeof vi.fn>;
  clearWake: ReturnType<typeof vi.fn>;
  now: () => number;
  advance: (ms: number) => void;
  ui: <T>(message: unknown) => Promise<HttpResult<T>>;
  content: <T>(message: unknown, sender?: chrome.runtime.MessageSender) => Promise<HttpResult<T>>;
  connect: (options?: { selectRepo?: boolean }) => Promise<void>;
  state: () => Promise<ExtensionState>;
  queueJobs: () => Promise<SyncJob[]>;
}

function createHarness(options: { tabs?: Array<Partial<chrome.tabs.Tab>> } = {}): Harness {
  const mock = createChromeMock({ tabs: options.tabs }).install();
  const fake = new FakeGitHub().install();
  let now = START;
  const queue = new QueueManager();
  const github = new GitHubService(undefined, { now: () => now });
  const notifications = {
    notifySyncSuccess: vi.fn(async () => undefined),
    notifySyncFailure: vi.fn(async () => undefined),
    notifyAuthExpired: vi.fn(async () => undefined),
  };
  const scheduleWake = vi.fn(async () => undefined);
  const clearWake = vi.fn(async () => undefined);
  const engine = new SyncEngine(queue, github, notifications as unknown as typeof notificationService, {
    now: () => now,
  });
  const controller = new BackgroundController({
    queue,
    engine,
    github,
    notifications: notifications as unknown as typeof notificationService,
    now: () => now,
    scheduleWake,
    clearWake,
  });

  const run = async <T>(message: unknown, sender: chrome.runtime.MessageSender): Promise<HttpResult<T>> => {
    const response = (await controller.handleMessage(message, sender)) as ApiResponse<T>;
    const raw = JSON.stringify(response);
    if (response.ok) return { ok: true, data: response.data, raw };
    return {
      ok: false,
      code: response.error.code,
      message: response.error.message,
      detail: response.error.detail,
      raw,
    };
  };

  const ui = <T>(message: unknown) => run<T>(message, extensionSender(mock));
  const content = <T>(message: unknown, sender = leetcodeSender(mock, 1)) => run<T>(message, sender);

  const harness: Harness = {
    mock,
    fake,
    queue,
    controller,
    notifications,
    scheduleWake,
    clearWake,
    now: () => now,
    advance: (ms: number) => {
      now += ms;
    },
    ui,
    content,
    state: async () => {
      const result = await ui<ExtensionState>({ type: 'GET_STATE' });
      expect(result.ok).toBe(true);
      return result.data as ExtensionState;
    },
    queueJobs: () => queue.getQueueSnapshot(),
    connect: async (connectOptions = {}) => {
      const connected = await ui<ExtensionState>({ type: 'CONNECT_GITHUB', token: fake.token });
      expect(connected).toMatchObject({ ok: true });
      if (connectOptions.selectRepo === false) return;
      const selected = await ui<ExtensionState>({
        type: 'SELECT_REPOSITORY',
        owner: 'octocat',
        name: 'SmartyLeet',
      });
      expect(selected).toMatchObject({ ok: true });
    },
  };
  return harness;
}

function acceptedPayload(overrides: Record<string, unknown> = {}) {
  return {
    submissionId: '500001',
    problemSlug: 'two-sum',
    title: 'Two Sum',
    difficulty: 'Easy',
    language: 'Python3',
    languageId: 'python3',
    code: 'class Solution:\n    def twoSum(self, nums, target):\n        seen = {}\n        for i, n in enumerate(nums):\n            if target - n in seen:\n                return [seen[target - n], i]\n            seen[n] = i\n',
    descriptionExcerpt:
      'Given an array of integers nums and an integer target, return indices of the two numbers.',
    topics: ['Array', 'Hash Table'],
    submittedAt: '2026-12-29T11:59:00.000Z',
    submissionStatus: 'Accepted' as const,
    ...overrides,
  };
}

function setExistingFile(harness: Harness, path: string, content: string): void {
  harness.fake.repo('octocat', 'SmartyLeet').files.set(path, { content, sha: 'a'.repeat(40) });
}

function solutionPuts(harness: Harness, path: string) {
  return harness.fake.requests.filter(
    (request) => request.method === 'PUT' && request.path === `/repos/octocat/SmartyLeet/contents/${path}`,
  );
}

let harness: Harness;

beforeEach(() => {
  harness = createHarness();
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  Reflect.deleteProperty(globalThis, 'chrome');
});

describe('message validation and sender checks', () => {
  it('rejects malformed messages and unknown request types without throwing', async () => {
    for (const message of [null, 'GET_STATE', 42, {}, { type: 7 }, { type: 'NOT_A_REAL_TYPE' }]) {
      const result = await harness.ui(message);
      expect(result).toMatchObject({ ok: false, code: 'INVALID_MESSAGE' });
    }
  });

  it('accepts UI requests only from SmartyLeet extension pages', async () => {
    const fromLeetCode = await harness.controller.handleMessage(
      { type: 'GET_STATE' },
      leetcodeSender(harness.mock, 1),
    );
    expect(fromLeetCode).toMatchObject({ ok: false, error: { code: 'FORBIDDEN' } });

    const fromOtherExtension = await harness.controller.handleMessage({ type: 'GET_STATE' }, {
      id: 'someone-else',
      url: 'chrome-extension://someone-else/page.html',
    } as chrome.runtime.MessageSender);
    expect(fromOtherExtension).toMatchObject({ ok: false, error: { code: 'FORBIDDEN' } });

    const fromWebPage = await harness.controller.handleMessage({ type: 'GET_STATE' }, {
      id: harness.mock.runtimeId,
      url: 'https://evil.example/',
    } as chrome.runtime.MessageSender);
    expect(fromWebPage).toMatchObject({ ok: false, error: { code: 'FORBIDDEN' } });
  });

  it('accepts submission reports only from LeetCode content scripts', async () => {
    const payload = acceptedPayload();
    const fromExtension = await harness.ui({ type: 'SUBMISSION_ACCEPTED', payload });
    expect(fromExtension).toMatchObject({ ok: false, code: 'FORBIDDEN' });

    const fromEvilTab = await harness.content(
      { type: 'SUBMISSION_ACCEPTED', payload },
      leetcodeSender(harness.mock, 2, 'https://leetcode.com.evil.example/problems/two-sum/'),
    );
    expect(fromEvilTab).toMatchObject({ ok: false, code: 'FORBIDDEN' });

    const withoutTab = await harness.controller.handleMessage({ type: 'SUBMISSION_ACCEPTED', payload }, {
      id: harness.mock.runtimeId,
      url: TAB_URL,
    } as chrome.runtime.MessageSender);
    expect(withoutTab).toMatchObject({ ok: false, error: { code: 'FORBIDDEN' } });

    expect(await harness.queueJobs()).toHaveLength(0);
    expect(harness.fake.requests).toHaveLength(0);
  });

  it('rejects untrusted or non-Accepted payloads from an otherwise valid content script', async () => {
    const invalidPayloads: unknown[] = [
      acceptedPayload({ submissionStatus: 'Wrong Answer' }),
      acceptedPayload({ problemSlug: '../two-sum' }),
      acceptedPayload({ submissionId: 'abc' }),
      acceptedPayload({ code: 123 }),
      acceptedPayload({ extra: 'ignored', title: '   ' }),
      null,
    ];
    for (const payload of invalidPayloads) {
      const result = await harness.content({ type: 'SUBMISSION_ACCEPTED', payload });
      expect(result).toMatchObject({ ok: false, code: 'INVALID_SUBMISSION' });
    }
    expect(await harness.queueJobs()).toHaveLength(0);
  });
});

describe('GitHub connection management', () => {
  it('rejects malformed tokens before making any network request', async () => {
    for (const token of ['', 'short', 'has spaces in the token value', 'github_pat_abc\ndef']) {
      const result = await harness.ui({ type: 'CONNECT_GITHUB', token });
      expect(result).toMatchObject({ ok: false, code: 'GITHUB_TOKEN_FORMAT' });
    }
    expect(harness.fake.requests).toHaveLength(0);
    expect(harness.mock.store.has(STORAGE_KEYS.github)).toBe(false);
  });

  it('rejects a token GitHub does not recognize without storing or echoing it', async () => {
    const badToken = 'github_pat_WRONG_TOKEN_abcdefghijklmnop';
    const result = await harness.ui({ type: 'CONNECT_GITHUB', token: badToken });
    expect(result).toMatchObject({ ok: false, code: 'GITHUB_AUTH_INVALID' });
    expect(result.raw).not.toContain(badToken);
    expect(result.message).toMatch(/token/i);
    expect(harness.mock.store.has(STORAGE_KEYS.github)).toBe(false);
    expect((await harness.state()).github.connected).toBe(false);
  });

  it('connects, keeps the token only in storage, and never exposes it in state or exports', async () => {
    const result = await harness.ui<ExtensionState>({
      type: 'CONNECT_GITHUB',
      token: `  ${harness.fake.token}  `,
    });
    expect(result.ok).toBe(true);
    expect(result.data?.github).toMatchObject({
      connected: true,
      needsReauth: false,
      account: harness.fake.account,
      repo: null,
    });
    expect(result.raw).not.toContain(harness.fake.token);
    expect(harness.mock.snapshot()[STORAGE_KEYS.github]).toMatchObject({ token: harness.fake.token });

    const state = await harness.state();
    expect(JSON.stringify(state)).not.toContain(harness.fake.token);

    const exported = await harness.ui<ExportBundle>({ type: 'EXPORT_DATA' });
    expect(exported.ok).toBe(true);
    expect(exported.raw).not.toContain(harness.fake.token);
    expect(exported.data?.github.connected).toBe(true);
    expect((exported.data?.github as unknown as Record<string, unknown>).token).toBeUndefined();
  });

  it('lists repositories and refuses to select a read-only or missing repository', async () => {
    harness.fake.addRepo('octocat', 'read-only-notes', { canPush: false });
    await harness.connect({ selectRepo: false });

    const listed = await harness.ui<Array<{ fullName: string; canPush: boolean }>>({
      type: 'LIST_REPOSITORIES',
    });
    expect(listed.ok).toBe(true);
    expect(listed.data?.map((repo) => repo.fullName)).toEqual([
      'octocat/SmartyLeet',
      'octocat/read-only-notes',
    ]);
    expect(listed.data?.[1].canPush).toBe(false);

    const readOnly = await harness.ui({
      type: 'SELECT_REPOSITORY',
      owner: 'octocat',
      name: 'read-only-notes',
    });
    expect(readOnly).toMatchObject({ ok: false, code: 'REPO_PUSH_PERMISSION_MISSING' });

    const missing = await harness.ui({ type: 'SELECT_REPOSITORY', owner: 'octocat', name: 'does-not-exist' });
    expect(missing).toMatchObject({ ok: false, code: 'GITHUB_REPO_NOT_FOUND' });

    const invalid = await harness.ui({ type: 'SELECT_REPOSITORY', owner: '../octocat', name: 'SmartyLeet' });
    expect(invalid).toMatchObject({ ok: false, code: 'INVALID_SLUG' });
    expect((await harness.state()).github.repo).toBeNull();
  });

  it('selects a writable repository and verifies write access without modifying existing files', async () => {
    await harness.connect();
    const state = await harness.state();
    expect(state.github.repo).toMatchObject({
      owner: 'octocat',
      name: 'SmartyLeet',
      fullName: 'octocat/SmartyLeet',
      canPush: true,
    });
    const puts = harness.fake.requests.filter((request) => request.method === 'PUT');
    expect(puts).toHaveLength(0);
    const blobCalls = harness.fake.requests.filter((request) => request.path.endsWith('/git/blobs'));
    expect(blobCalls).toHaveLength(1);
  });

  it('explains how to fix a token that cannot write when selecting a repository', async () => {
    await harness.connect({ selectRepo: false });
    harness.fake.failNext(
      403,
      { message: 'Resource not accessible by personal access token' },
      { match: (request) => request.method === 'POST' && request.path.endsWith('/git/blobs') },
    );

    const result = await harness.ui({
      type: 'SELECT_REPOSITORY',
      owner: 'octocat',
      name: 'SmartyLeet',
    });
    expect(result).toMatchObject({ ok: false, code: 'GITHUB_PERMISSION_DENIED' });
    expect(result.message).toContain('Contents: Read and write');
    expect(result.message).toMatch(/organization/i);
    expect(result.message).toContain('reconnect the token');
    expect(result.raw).not.toContain(harness.fake.token);
    expect((await harness.state()).github.repo).toBeNull();
  });

  it('reports archived repositories and protected branches with specific guidance', async () => {
    await harness.connect({ selectRepo: false });
    harness.fake.failNext(
      403,
      { message: 'Repository was archived so is read-only.' },
      { match: (request) => request.method === 'POST' && request.path.endsWith('/git/blobs') },
    );
    const archived = await harness.ui({
      type: 'SELECT_REPOSITORY',
      owner: 'octocat',
      name: 'SmartyLeet',
    });
    expect(archived).toMatchObject({ ok: false, code: 'GITHUB_PERMISSION_DENIED' });
    expect(archived.message).toMatch(/archived/i);

    harness.fake.failNext(
      403,
      { message: 'Protected branch update failed for refs/heads/main.' },
      { match: (request) => request.method === 'POST' && request.path.endsWith('/git/blobs') },
    );
    const protectedBranch = await harness.ui({
      type: 'SELECT_REPOSITORY',
      owner: 'octocat',
      name: 'SmartyLeet',
    });
    expect(protectedBranch).toMatchObject({ ok: false, code: 'GITHUB_PERMISSION_DENIED' });
    expect(protectedBranch.message).toMatch(/branch rules/i);
    expect((await harness.state()).github.repo).toBeNull();
  });

  it('drops the kept repository when a reconnected token cannot write to it', async () => {
    await harness.connect();
    harness.fake.failNext(
      403,
      { message: 'Resource not accessible by personal access token' },
      { match: (request) => request.method === 'POST' && request.path.endsWith('/git/blobs') },
    );

    const reconnected = await harness.ui<ExtensionState>({
      type: 'CONNECT_GITHUB',
      token: harness.fake.token,
    });
    expect(reconnected.ok).toBe(true);
    expect(reconnected.data?.github).toMatchObject({
      connected: true,
      needsReauth: false,
      repo: null,
    });
    expect((await harness.state()).github.repo).toBeNull();
  });

  it('creates a repository only after explicit confirmation, initializes it, and selects it', async () => {
    await harness.connect({ selectRepo: false });

    const unconfirmed = await harness.ui({
      type: 'CREATE_REPOSITORY',
      name: 'LeetCode-Archive',
      isPrivate: true,
    });
    expect(unconfirmed).toMatchObject({ ok: false, code: 'CONFIRMATION_REQUIRED' });

    const duplicate = await harness.ui({
      type: 'CREATE_REPOSITORY',
      name: 'SmartyLeet',
      isPrivate: true,
      confirmed: true,
    });
    expect(duplicate).toMatchObject({ ok: false, code: 'GITHUB_VALIDATION_FAILED' });
    expect(duplicate.message).toContain('already exists');

    const invalidName = await harness.ui({
      type: 'CREATE_REPOSITORY',
      name: 'bad name',
      isPrivate: true,
      confirmed: true,
    });
    expect(invalidName).toMatchObject({ ok: false, code: 'GITHUB_VALIDATION_FAILED' });

    const created = await harness.ui<ExtensionState>({
      type: 'CREATE_REPOSITORY',
      name: 'LeetCode-Archive',
      isPrivate: true,
      confirmed: true,
    });
    expect(created.ok).toBe(true);
    expect(created.data?.github.repo).toMatchObject({
      fullName: 'octocat/LeetCode-Archive',
      private: true,
      canPush: true,
    });
    // The empty repository was initialized with root files and a blob write test passed.
    expect(harness.fake.file('octocat', 'LeetCode-Archive', 'README.md')?.content).toContain('SmartyLeet');
    expect(harness.fake.file('octocat', 'LeetCode-Archive', '.gitignore')?.content).toContain('.env');
    expect(
      harness.fake.requests.some((request) => request.method === 'POST' && request.path === '/user/repos'),
    ).toBe(true);
  });

  it('explains missing Administration permission when repository creation is rejected', async () => {
    await harness.connect({ selectRepo: false });
    harness.fake.canCreateRepo = false;
    const result = await harness.ui({
      type: 'CREATE_REPOSITORY',
      name: 'LeetCode-Archive',
      isPrivate: true,
      confirmed: true,
    });
    expect(result).toMatchObject({ ok: false, code: 'GITHUB_PERMISSION_DENIED' });
    expect(result.message).toMatch(/Administration: Read and write/);
  });

  it('tests the connection, including write access, and refreshes verification time', async () => {
    await harness.connect();
    const blobsBefore = harness.fake.requests.filter((request) => request.path.endsWith('/git/blobs')).length;
    harness.advance(60_000);
    const tested = await harness.ui<TestConnectionResult>({ type: 'TEST_CONNECTION' });
    expect(tested.ok).toBe(true);
    expect(tested.data?.testedAt).toBe(START + 60_000);
    expect(tested.data?.message).toContain('write access');
    expect(tested.data?.state.github.lastVerifiedAt).toBe(START + 60_000);
    expect(harness.fake.requests.filter((request) => request.path.endsWith('/git/blobs')).length).toBe(
      blobsBefore + 1,
    );
  });

  it('flags needsReauth when GitHub rejects the stored token during verification and blocks syncing', async () => {
    await harness.connect();
    harness.fake.failNext(401, { message: 'Bad credentials' });
    const tested = await harness.ui({ type: 'TEST_CONNECTION' });
    expect(tested).toMatchObject({ ok: false, code: 'GITHUB_AUTH_INVALID' });
    expect((await harness.state()).github.needsReauth).toBe(true);

    const syncNow = await harness.ui({ type: 'SYNC_NOW' });
    expect(syncNow).toMatchObject({ ok: false, code: 'GITHUB_AUTH_INVALID' });
  });

  it('disconnect deletes the stored token and re-arms nothing', async () => {
    await harness.connect();
    const result = await harness.ui<ExtensionState>({ type: 'DISCONNECT_GITHUB' });
    expect(result.ok).toBe(true);
    expect(result.data?.github).toMatchObject({ connected: false, account: null, repo: null });
    expect(harness.mock.store.has(STORAGE_KEYS.github)).toBe(false);
    expect(JSON.stringify(harness.mock.snapshot())).not.toContain(harness.fake.token);
    expect(harness.clearWake).toHaveBeenCalled();
  });
});

describe('automatic sync from Accepted submissions', () => {
  it('queues and uploads the exact solution with README and metadata to GitHub', async () => {
    await harness.connect();
    const code =
      '\r\nclass Solution {\r\n  // naïve 🚀\r\n  public int[] twoSum(int[] nums, int target) {\r\n    return new int[] { 0, 1 };\r\n  }\r\n}\r\n\r\n';
    const payload = acceptedPayload({ code, submissionId: '500010' });

    const result = await harness.content<{ queued: boolean; duplicate: boolean }>({
      type: 'SUBMISSION_ACCEPTED',
      payload,
    });
    expect(result).toMatchObject({ ok: true, data: { queued: true, duplicate: false } });

    const repo = harness.fake.repo('octocat', 'SmartyLeet');
    expect(repo.files.get('Easy/Two-Sum/solution.py')?.content).toBe(code);
    const readme = repo.files.get('Easy/Two-Sum/README.md')?.content ?? '';
    expect(readme).toContain('# Two Sum');
    expect(readme).toContain('(https://leetcode.com/problems/two-sum/)');
    expect(readme).toContain('[`solution.py`](./solution.py)');
    const metadata = JSON.parse(repo.files.get('Easy/Two-Sum/metadata.json')?.content ?? '{}');
    expect(metadata).toMatchObject({
      platform: 'LeetCode',
      title: 'Two Sum',
      slug: 'two-sum',
      difficulty: 'Easy',
      language: 'Python3',
      submissionId: '500010',
      submissionStatus: 'Accepted',
      fileName: 'solution.py',
    });

    expect(await harness.queueJobs()).toHaveLength(0);
    const state = await harness.state();
    expect(state.stats).toMatchObject({
      totalProblems: 1,
      easy: 1,
      syncedSubmissions: 1,
      failedSubmissions: 0,
      pendingSubmissions: 0,
      syncRate: 100,
    });
    expect(state.queue.total).toBe(0);
    expect(state.lastSyncAttemptAt).toBe(START);

    const historyResult = await harness.ui<Array<Record<string, any>>>({ type: 'GET_HISTORY' });
    expect(historyResult.data).toHaveLength(1);
    expect(historyResult.data?.[0]).toMatchObject({
      submissionId: '500010',
      status: 'synced',
      problemSlug: 'two-sum',
      github: {
        path: 'Easy/Two-Sum/solution.py',
        fileName: 'solution.py',
        files: {
          solution: 'Easy/Two-Sum/solution.py',
          readme: 'Easy/Two-Sum/README.md',
          metadata: 'Easy/Two-Sum/metadata.json',
        },
      },
    });
    expect(historyResult.raw).not.toContain('twoSum(int[] nums');
    expect(harness.notifications.notifySyncSuccess).toHaveBeenCalledTimes(1);
    expect(harness.notifications.notifySyncFailure).not.toHaveBeenCalled();
    expect(harness.scheduleWake).toHaveBeenCalled();
  });

  it('does not queue anything while auto-sync is disabled', async () => {
    await harness.connect();
    const updated = await harness.ui<ExtensionState>({ type: 'UPDATE_SETTINGS', patch: { autoSync: false } });
    expect(updated.ok).toBe(true);
    expect(updated.data?.settings.autoSync).toBe(false);

    const result = await harness.content<{ queued: boolean; message: string }>({
      type: 'SUBMISSION_ACCEPTED',
      payload: acceptedPayload(),
    });
    expect(result).toMatchObject({ ok: true, data: { queued: false } });
    expect(result.data?.message).toContain('Automatic sync is off');
    expect(await harness.queueJobs()).toHaveLength(0);
    expect(solutionPuts(harness, 'Easy/Two-Sum/solution.py')).toHaveLength(0);
    expect((await harness.state()).settings.autoSync).toBe(false);
  });

  it('dedupes by submission ID so repeated reports never create a second commit', async () => {
    await harness.connect();
    const report = { type: 'SUBMISSION_ACCEPTED', payload: acceptedPayload() };
    const first = await harness.content<{ queued: boolean; duplicate: boolean }>(report);
    expect(first).toMatchObject({ ok: true, data: { queued: true, duplicate: false } });
    const putsAfterFirst = harness.fake.requests.filter((request) => request.method === 'PUT').length;
    expect(putsAfterFirst).toBe(3); // solution + README + metadata

    const second = await harness.content<{ queued: boolean; duplicate: boolean; message: string }>(report);
    expect(second).toMatchObject({ ok: true, data: { queued: false, duplicate: true } });
    expect(second.data?.message).toContain('already synced');
    expect(harness.fake.requests.filter((request) => request.method === 'PUT')).toHaveLength(putsAfterFirst);
    expect((await harness.state()).stats.syncedSubmissions).toBe(1);
    expect(await harness.ui({ type: 'GET_HISTORY' }).then((r) => (r.data as unknown[]).length)).toBe(1);
  });

  it('keeps both solutions when a different accepted solution already exists for the problem', async () => {
    await harness.connect();
    setExistingFile(harness, 'Easy/Two-Sum/solution.py', 'class Solution:\n    pass  # older solution\n');

    const first = await harness.content({
      type: 'SUBMISSION_ACCEPTED',
      payload: acceptedPayload({ submissionId: '500101' }),
    });
    expect(first.ok).toBe(true);
    const repo = harness.fake.repo('octocat', 'SmartyLeet');
    expect(repo.files.get('Easy/Two-Sum/solution.py')?.content).toBe(
      'class Solution:\n    pass  # older solution\n',
    );
    expect(repo.files.get('Easy/Two-Sum/solution-2.py')?.content).toBe(
      acceptedPayload({ submissionId: '500101' }).code,
    );

    const second = await harness.content({
      type: 'SUBMISSION_ACCEPTED',
      payload: acceptedPayload({
        submissionId: '500102',
        code: 'class Solution:\n    pass  # third solution\n',
      }),
    });
    expect(second.ok).toBe(true);
    expect(repo.files.get('Easy/Two-Sum/solution-3.py')?.content).toBe(
      'class Solution:\n    pass  # third solution\n',
    );
    expect(repo.files.get('Easy/Two-Sum/solution.py')?.content).toBe(
      'class Solution:\n    pass  # older solution\n',
    );

    const history = await harness.ui<Array<Record<string, any>>>({ type: 'GET_HISTORY' });
    expect(history.data?.find((record) => record.submissionId === '500102')?.github.path).toBe(
      'Easy/Two-Sum/solution-3.py',
    );
    const readme = repo.files.get('Easy/Two-Sum/README.md')?.content ?? '';
    expect(readme).toContain('solution-3.py');
  });

  it('does not rewrite files when the same code is re-submitted under a new submission ID', async () => {
    await harness.connect();
    const payload = acceptedPayload({ submissionId: '500201' });
    expect((await harness.content({ type: 'SUBMISSION_ACCEPTED', payload })).ok).toBe(true);
    const putsAfterFirst = harness.fake.requests.filter((request) => request.method === 'PUT').length;

    const identical = await harness.content({
      type: 'SUBMISSION_ACCEPTED',
      payload: acceptedPayload({ submissionId: '500202' }),
    });
    expect(identical.ok).toBe(true);
    const repo = harness.fake.repo('octocat', 'SmartyLeet');
    expect(repo.files.has('Easy/Two-Sum/solution-2.py')).toBe(false);
    // The solution file is untouched (no solution-2.py); only the generated
    // README and metadata documents are refreshed for the new submission ID.
    expect(solutionPuts(harness, 'Easy/Two-Sum/solution.py')).toHaveLength(1);
    const allPuts = harness.fake.requests.filter((request) => request.method === 'PUT');
    expect(allPuts.length).toBe(putsAfterFirst + 2);
    expect(repo.files.get('Easy/Two-Sum/metadata.json')?.content).toContain('500202');
    expect(repo.files.get('Easy/Two-Sum/solution.py')?.content).toBe(payload.code);
  });

  it('fails safely without touching the file when duplicate strategy is "skip"', async () => {
    await harness.connect();
    setExistingFile(harness, 'Easy/Two-Sum/solution.py', 'class Solution:\n    pass  # hand-written\n');
    await harness.ui({ type: 'UPDATE_SETTINGS', patch: { duplicateStrategy: 'skip' } });

    const result = await harness.content({
      type: 'SUBMISSION_ACCEPTED',
      payload: acceptedPayload({ submissionId: '500301' }),
    });
    expect(result.ok).toBe(true);
    const repo = harness.fake.repo('octocat', 'SmartyLeet');
    expect(repo.files.get('Easy/Two-Sum/solution.py')?.content).toBe(
      'class Solution:\n    pass  # hand-written\n',
    );
    expect(repo.files.has('Easy/Two-Sum/solution-2.py')).toBe(false);
    expect(solutionPuts(harness, 'Easy/Two-Sum/solution.py')).toHaveLength(0);

    const job = await harness.queue.getJob('500301');
    expect(job).toMatchObject({ status: 'failed', attempts: 1 });
    expect(job?.lastError?.code).toBe('DUPLICATE_SKIPPED');
    expect(job?.lastError?.message).toContain('Skip');
    const state = await harness.state();
    expect(state.stats).toMatchObject({ syncedSubmissions: 0, failedSubmissions: 1, syncRate: 0 });
    expect(state.queue.failed).toBe(1);
    expect(harness.notifications.notifySyncFailure).toHaveBeenCalledTimes(1);
  });

  it('overwrites with the current SHA only when the user chose "overwrite"', async () => {
    await harness.connect();
    setExistingFile(harness, 'Easy/Two-Sum/solution.py', 'class Solution:\n    pass  # old\n');
    await harness.ui({ type: 'UPDATE_SETTINGS', patch: { duplicateStrategy: 'overwrite' } });
    const payload = acceptedPayload({ submissionId: '500401' });

    const result = await harness.content({ type: 'SUBMISSION_ACCEPTED', payload });
    expect(result.ok).toBe(true);
    const repo = harness.fake.repo('octocat', 'SmartyLeet');
    expect(repo.files.get('Easy/Two-Sum/solution.py')?.content).toBe(payload.code);
    expect(repo.files.has('Easy/Two-Sum/solution-2.py')).toBe(false);
    const put = solutionPuts(harness, 'Easy/Two-Sum/solution.py')[0];
    expect(put.body?.sha).toBe('a'.repeat(40));
    expect((await harness.state()).stats.syncedSubmissions).toBe(1);
  });

  it('rejects unsupported languages safely and uploads nothing', async () => {
    await harness.connect();
    const result = await harness.content({
      type: 'SUBMISSION_ACCEPTED',
      payload: acceptedPayload({ submissionId: '500501', language: 'Brainfuck', languageId: 'brainfuck' }),
    });
    expect(result.ok).toBe(true);
    const job = await harness.queue.getJob('500501');
    expect(job).toMatchObject({ status: 'failed', attempts: 1 });
    expect(job?.lastError?.code).toBe('UNSUPPORTED_LANGUAGE');
    expect(job?.lastError?.retryable).toBe(false);
    const repo = harness.fake.repo('octocat', 'SmartyLeet');
    expect(
      Array.from(repo.files.keys()).filter((path) => path !== 'README.md' && path !== '.gitignore'),
    ).toEqual([]);
    expect(solutionPuts(harness, 'Easy/Two-Sum/solution.bf')).toHaveLength(0);
  });

  it('fails safely when source code is empty and never uploads an empty solution', async () => {
    await harness.connect();
    const result = await harness.content({
      type: 'SUBMISSION_ACCEPTED',
      payload: acceptedPayload({ submissionId: '500601', code: '' }),
    });
    expect(result.ok).toBe(true);
    const job = await harness.queue.getJob('500601');
    expect(job).toMatchObject({ status: 'failed', attempts: 1 });
    expect(job?.lastError?.code).toBe('CODE_UNAVAILABLE');
    const repo = harness.fake.repo('octocat', 'SmartyLeet');
    expect(repo.files.has('Easy/Two-Sum/solution.py')).toBe(false);
    expect(harness.fake.requests.some((request) => request.method === 'PUT')).toBe(false);
  });

  it('honours the language and flat folder structures', async () => {
    await harness.connect();
    await harness.ui({ type: 'UPDATE_SETTINGS', patch: { folderStructure: 'language' } });
    await harness.content({
      type: 'SUBMISSION_ACCEPTED',
      payload: acceptedPayload({
        submissionId: '500701',
        problemSlug: 'add-two-numbers',
        title: 'Add Two Numbers',
        difficulty: 'Medium',
        languageId: 'cpp',
        language: 'C++',
        code: 'class Solution {};',
      }),
    });
    const repo = harness.fake.repo('octocat', 'SmartyLeet');
    expect(repo.files.get('Cpp/Medium/Add-Two-Numbers/solution.cpp')?.content).toBe('class Solution {};');
    expect(repo.files.get('Cpp/Medium/Add-Two-Numbers/README.md')?.content).toContain('Add Two Numbers');

    await harness.ui({ type: 'UPDATE_SETTINGS', patch: { folderStructure: 'flat' } });
    await harness.content({
      type: 'SUBMISSION_ACCEPTED',
      payload: acceptedPayload({
        submissionId: '500702',
        problemSlug: 'valid-parentheses',
        title: 'Valid Parentheses',
        languageId: 'javascript',
        language: 'JavaScript',
        code: 'var isValid = function() {};',
      }),
    });
    expect(repo.files.get('Valid-Parentheses/solution.js')?.content).toBe('var isValid = function() {};');
  });
});

describe('retries, backoff and manual recovery', () => {
  it('retries retryable GitHub failures with exponential backoff and then succeeds', async () => {
    await harness.connect();
    harness.fake.failNext(
      503,
      { message: 'Service unavailable' },
      { match: (request) => request.method === 'PUT' && request.path.endsWith('solution.py') },
    );
    const result = await harness.content<{ queued: boolean }>({
      type: 'SUBMISSION_ACCEPTED',
      payload: acceptedPayload({ submissionId: '600001' }),
    });
    expect(result).toMatchObject({ ok: true, data: { queued: true } });

    let job = await harness.queue.getJob('600001');
    expect(job).toMatchObject({ status: 'retrying', attempts: 1, nextAttemptAt: START + 15_000 });
    expect(job?.lastError?.code).toBe('GITHUB_SERVER_ERROR');
    let state = await harness.state();
    expect(state.queue).toMatchObject({ retrying: 1, failed: 0, total: 1 });
    expect(state.stats).toMatchObject({ syncedSubmissions: 0, pendingSubmissions: 1 });
    expect(harness.fake.repo('octocat', 'SmartyLeet').files.has('Easy/Two-Sum/solution.py')).toBe(false);
    expect(harness.scheduleWake).toHaveBeenCalled();
    expect(harness.notifications.notifySyncFailure).not.toHaveBeenCalled();

    // Before the backoff elapses, nothing is processed.
    harness.advance(14_999);
    const early = await harness.ui<SyncNowResult>({ type: 'SYNC_NOW' });
    expect(early.ok).toBe(true);
    expect(early.data?.processed).toBe(0);
    expect((await harness.queue.getJob('600001'))?.status).toBe('retrying');

    harness.advance(1);
    const retried = await harness.ui<SyncNowResult>({ type: 'SYNC_NOW' });
    expect(retried).toMatchObject({ ok: true, data: { processed: 1, queued: 0 } });
    job = await harness.queue.getJob('600001');
    expect(job).toBeNull();
    state = await harness.state();
    expect(state.stats).toMatchObject({
      syncedSubmissions: 1,
      failedSubmissions: 0,
      pendingSubmissions: 0,
      syncRate: 100,
    });
    expect(harness.fake.repo('octocat', 'SmartyLeet').files.get('Easy/Two-Sum/solution.py')?.content).toBe(
      acceptedPayload({ submissionId: '600001' }).code,
    );
    expect(harness.notifications.notifySyncSuccess).toHaveBeenCalledTimes(1);
  });

  it('respects GitHub rate-limit reset headers before retrying', async () => {
    await harness.connect();
    const resetEpochSeconds = Math.floor((START + 120_000) / 1000);
    harness.fake.failNext(
      403,
      { message: 'API rate limit exceeded for user' },
      {
        headers: { 'x-ratelimit-remaining': '0', 'x-ratelimit-reset': String(resetEpochSeconds) },
        match: (request) => request.method === 'PUT',
      },
    );
    await harness.content({
      type: 'SUBMISSION_ACCEPTED',
      payload: acceptedPayload({ submissionId: '600101' }),
    });
    const job = await harness.queue.getJob('600101');
    expect(job).toMatchObject({ status: 'retrying', attempts: 1 });
    expect(job?.lastError?.code).toBe('GITHUB_RATE_LIMITED');
    // Reset timestamp + 1s safety buffer, well above the 15s default backoff.
    expect(job!.nextAttemptAt).toBe((resetEpochSeconds + 1) * 1000);
    harness.advance(121_000);
    const synced = await harness.ui<SyncNowResult>({ type: 'SYNC_NOW' });
    expect(synced.data?.processed).toBe(1);
    expect((await harness.state()).stats.syncedSubmissions).toBe(1);
  });

  it('marks a job failed after the maximum attempts and lets the user retry it manually', async () => {
    await harness.connect();
    harness.fake.failNext(
      500,
      { message: 'Internal error' },
      { match: (request) => request.method === 'PUT', times: 5 },
    );
    await harness.content({
      type: 'SUBMISSION_ACCEPTED',
      payload: acceptedPayload({ submissionId: '600201' }),
    });

    const expectedDelays = [15_000, 30_000, 60_000, 120_000];
    for (let index = 0; index < expectedDelays.length; index += 1) {
      const job = await harness.queue.getJob('600201');
      expect(job).toMatchObject({ status: 'retrying', attempts: index + 1 });
      const now = harness.now();
      expect(job?.nextAttemptAt).toBe(now + expectedDelays[index]);
      harness.advance(expectedDelays[index] + 1_000);
      await harness.ui<SyncNowResult>({ type: 'SYNC_NOW' });
    }

    const failed = await harness.queue.getJob('600201');
    expect(failed).toMatchObject({ status: 'failed', attempts: 5 });
    expect(failed?.lastError?.code).toBe('GITHUB_SERVER_ERROR');
    const state = await harness.state();
    expect(state.stats).toMatchObject({ syncedSubmissions: 0, failedSubmissions: 1, syncRate: 0 });
    expect(state.queue).toMatchObject({ failed: 1, total: 1 });
    expect(harness.notifications.notifySyncFailure).toHaveBeenCalledTimes(1);
    expect(harness.fake.repo('octocat', 'SmartyLeet').files.has('Easy/Two-Sum/solution.py')).toBe(false);

    // A failed job is not retried automatically.
    harness.advance(60 * 60_000);
    const idle = await harness.ui<SyncNowResult>({ type: 'SYNC_NOW' });
    expect(idle.data?.processed).toBe(0);

    const retry = await harness.ui<{ state: ExtensionState; message: string }>({
      type: 'RETRY_JOB',
      submissionId: '600201',
    });
    expect(retry.ok).toBe(true);
    expect(retry.data?.message).toContain('another sync attempt');
    expect(retry.data?.state.stats).toMatchObject({
      syncedSubmissions: 1,
      failedSubmissions: 0,
      syncRate: 100,
    });
    expect(retry.data?.state.queue.total).toBe(0);
    expect(harness.fake.repo('octocat', 'SmartyLeet').files.get('Easy/Two-Sum/solution.py')?.content).toBe(
      acceptedPayload({ submissionId: '600201' }).code,
    );

    const missing = await harness.ui({ type: 'RETRY_JOB', submissionId: '999999' });
    expect(missing).toMatchObject({ ok: false, code: 'JOB_NOT_FOUND' });
    const invalid = await harness.ui({ type: 'RETRY_JOB', submissionId: '../x' });
    expect(invalid).toMatchObject({ ok: false, code: 'JOB_NOT_FOUND' });
  });

  it('pauses jobs and prompts re-authentication when GitHub rejects the token mid-sync', async () => {
    await harness.connect();
    harness.fake.failNext(
      401,
      { message: 'Bad credentials' },
      { match: (request) => request.method === 'PUT' },
    );
    const result = await harness.content<{ queued: boolean }>({
      type: 'SUBMISSION_ACCEPTED',
      payload: acceptedPayload({ submissionId: '600301' }),
    });
    expect(result).toMatchObject({ ok: true, data: { queued: true } });
    const job = await harness.queue.getJob('600301');
    expect(job).toMatchObject({ status: 'pending', attempts: 0 });
    expect(job?.lastError?.code).toBe('GITHUB_AUTH_INVALID');
    let state = await harness.state();
    expect(state.github.needsReauth).toBe(true);
    expect(harness.notifications.notifyAuthExpired).toHaveBeenCalledTimes(1);

    // While re-auth is needed, new Accepted reports are queued but not processed.
    await harness.content({
      type: 'SUBMISSION_ACCEPTED',
      payload: acceptedPayload({ submissionId: '600302' }),
    });
    expect(await harness.queueJobs()).toHaveLength(2);

    // Reconnecting clears the flag and resumes the paused queue automatically.
    const reconnected = await harness.ui<ExtensionState>({
      type: 'CONNECT_GITHUB',
      token: harness.fake.token,
    });
    expect(reconnected.ok).toBe(true);
    expect(reconnected.data?.github.needsReauth).toBe(false);
    state = await harness.state();
    expect(state.stats).toMatchObject({ syncedSubmissions: 2, failedSubmissions: 0 });
    expect(state.queue.total).toBe(0);
  });

  it('records retrieval failures without uploading empty code and recovers by re-fetching from the tab', async () => {
    await harness.connect();
    const failed = await harness.content<{ queued: boolean }>({
      type: 'SUBMISSION_RETRIEVAL_FAILED',
      submissionId: '600401',
      problemSlug: 'two-sum',
      title: 'Two Sum',
      error: { code: 'CODE_UNAVAILABLE', message: 'LeetCode did not return source code.' },
    });
    expect(failed).toMatchObject({ ok: true, data: { queued: true } });
    const job = await harness.queue.getJob('600401');
    expect(job).toMatchObject({ status: 'failed', attempts: 1 });
    expect(job?.lastError?.code).toBe('CODE_UNAVAILABLE');
    expect(harness.fake.requests.some((request) => request.method === 'PUT')).toBe(false);
    expect((await harness.state()).stats.failedSubmissions).toBe(1);

    // No LeetCode tab is open: retrying explains what to do without losing the job.
    const noTab = await harness.ui({ type: 'RETRY_JOB', submissionId: '600401' });
    expect(noTab).toMatchObject({ ok: false, code: 'LEETCODE_TAB_UNAVAILABLE' });
    expect((await harness.queue.getJob('600401'))?.status).toBe('failed');

    // Open the accepted submission in a tab: the code is re-fetched and synced.
    harness.mock.setTabs([
      { url: 'https://leetcode.com/problems/two-sum/submissions/600401/', active: true },
    ]);
    const recovered = acceptedPayload({ submissionId: '600401' });
    harness.mock.tabs.sendMessage.mockImplementation(async (_tabId: number, request: ContentRequest) => {
      if (request.type === 'SL_FETCH_SUBMISSION') {
        return { ok: true, submission: recovered };
      }
      return {
        ok: false,
        error: { code: 'INVALID_MESSAGE', message: 'unexpected' },
      } satisfies ContentResponse;
    });
    const retry = await harness.ui<{ state: ExtensionState; message: string }>({
      type: 'RETRY_JOB',
      submissionId: '600401',
    });
    expect(retry.ok).toBe(true);
    expect(retry.data?.message).toContain('Re-fetched submission 600401');
    expect(retry.data?.state.stats).toMatchObject({ syncedSubmissions: 1, failedSubmissions: 0 });
    expect(harness.mock.tabs.sendMessage).toHaveBeenCalledWith(1, {
      type: 'SL_FETCH_SUBMISSION',
      submissionId: '600401',
      problemSlug: 'two-sum',
    });
    expect(harness.fake.repo('octocat', 'SmartyLeet').files.get('Easy/Two-Sum/solution.py')?.content).toBe(
      recovered.code,
    );
  });

  it('rejects invalid retrieval-failure reports', async () => {
    await harness.connect();
    for (const message of [
      {
        type: 'SUBMISSION_RETRIEVAL_FAILED',
        submissionId: 'abc',
        problemSlug: 'two-sum',
        error: { code: 'CODE_UNAVAILABLE', message: 'x' },
      },
      {
        type: 'SUBMISSION_RETRIEVAL_FAILED',
        submissionId: '600501',
        problemSlug: '../two-sum',
        error: { code: 'CODE_UNAVAILABLE', message: 'x' },
      },
      {
        type: 'SUBMISSION_RETRIEVAL_FAILED',
        submissionId: '600501',
        problemSlug: 'two-sum',
        error: { code: 'NOT_ACCEPTED', message: 'x' },
      },
    ]) {
      const result = await harness.content(message);
      expect(result).toMatchObject({ ok: false, code: 'INVALID_SUBMISSION' });
    }
    expect(await harness.queueJobs()).toHaveLength(0);
  });
});

describe('manual sync, SYNC_NOW and tab bridge validation', () => {
  it('requires a connected GitHub repo and a valid tab before manual sync', async () => {
    const notConnected = await harness.ui({ type: 'MANUAL_SYNC', submissionId: '700001' });
    expect(notConnected).toMatchObject({ ok: false, code: 'GITHUB_NOT_CONNECTED' });

    await harness.connect();
    const invalidId = await harness.ui({ type: 'MANUAL_SYNC', submissionId: 'abc' });
    expect(invalidId).toMatchObject({ ok: false, code: 'INVALID_SUBMISSION_ID' });
    const invalidSlug = await harness.ui({
      type: 'MANUAL_SYNC',
      submissionId: '700001',
      problemSlug: '../two-sum',
    });
    expect(invalidSlug).toMatchObject({ ok: false, code: 'INVALID_SLUG' });
    const noTab = await harness.ui({ type: 'MANUAL_SYNC', submissionId: '700001' });
    expect(noTab).toMatchObject({ ok: false, code: 'LEETCODE_TAB_UNAVAILABLE' });
  });

  it('manual sync by submission ID fetches from the tab, validates, enqueues and uploads', async () => {
    await harness.connect();
    harness.mock.setTabs([{ url: TAB_URL, active: true }]);
    const payload = acceptedPayload({ submissionId: '700001' });
    harness.mock.tabs.sendMessage.mockImplementation(async (_tabId: number, request: ContentRequest) => {
      if (request.type === 'SL_FETCH_SUBMISSION') return { ok: true, submission: payload };
      return { ok: false, error: { code: 'INVALID_MESSAGE', message: 'unexpected' } };
    });

    const result = await harness.ui<ManualSyncResult>({
      type: 'MANUAL_SYNC',
      submissionId: '700001',
      problemSlug: 'two-sum',
    });
    expect(result.ok).toBe(true);
    expect(result.data?.submissionId).toBe('700001');
    expect(result.data?.state.stats.syncedSubmissions).toBe(1);
    expect(harness.mock.tabs.sendMessage).toHaveBeenCalledWith(1, {
      type: 'SL_FETCH_SUBMISSION',
      submissionId: '700001',
      problemSlug: 'two-sum',
    });
    expect(harness.fake.repo('octocat', 'SmartyLeet').files.get('Easy/Two-Sum/solution.py')?.content).toBe(
      payload.code,
    );

    // Running the same manual sync again is idempotent and does not call the tab.
    const callsBefore = harness.mock.tabs.sendMessage.mock.calls.length;
    const again = await harness.ui<ManualSyncResult>({ type: 'MANUAL_SYNC', submissionId: '700001' });
    expect(again.ok).toBe(true);
    expect(again.data?.message).toContain('already synced');
    expect(harness.mock.tabs.sendMessage.mock.calls.length).toBe(callsBefore);
    expect(solutionPuts(harness, 'Easy/Two-Sum/solution.py')).toHaveLength(1);
  });

  it('rejects a tab response whose submission ID or problem slug does not match', async () => {
    await harness.connect();
    harness.mock.setTabs([{ url: TAB_URL, active: true }]);
    harness.mock.tabs.sendMessage.mockResolvedValue({
      ok: true,
      submission: acceptedPayload({ submissionId: '700999' }),
    });
    const wrongId = await harness.ui({ type: 'MANUAL_SYNC', submissionId: '700002' });
    expect(wrongId).toMatchObject({ ok: false, code: 'INVALID_SUBMISSION' });

    harness.mock.tabs.sendMessage.mockResolvedValue({
      ok: true,
      submission: acceptedPayload({ submissionId: '700003', problemSlug: 'add-two-numbers' }),
    });
    const wrongSlug = await harness.ui({
      type: 'MANUAL_SYNC',
      submissionId: '700003',
      problemSlug: 'two-sum',
    });
    expect(wrongSlug).toMatchObject({ ok: false, code: 'INVALID_SLUG' });

    harness.mock.tabs.sendMessage.mockResolvedValue({
      ok: true,
      submission: acceptedPayload({ submissionStatus: 'Wrong Answer' }),
    });
    const notAccepted = await harness.ui({ type: 'MANUAL_SYNC', submissionId: '700004' });
    expect(notAccepted).toMatchObject({ ok: false, code: 'INVALID_SUBMISSION' });

    expect(await harness.queueJobs()).toHaveLength(0);
    expect(harness.fake.requests.some((request) => request.method === 'PUT')).toBe(false);
  });

  it('manual sync without an ID scans the tab for the newest unknown accepted submission', async () => {
    await harness.connect();
    harness.mock.setTabs([
      { url: 'https://leetcode.com/problems/two-sum/submissions/700102/', active: true },
    ]);
    const payload = acceptedPayload({ submissionId: '700102' });
    let scanCalls = 0;
    harness.mock.tabs.sendMessage.mockImplementation(async (_tabId: number, request: ContentRequest) => {
      if (request.type === 'SL_SCAN_LATEST') {
        scanCalls += 1;
        return {
          ok: true,
          candidates:
            scanCalls === 1
              ? [
                  { submissionId: '700102', problemSlug: 'two-sum' },
                  { submissionId: '700101', problemSlug: 'two-sum' },
                ]
              : [{ submissionId: '700102', problemSlug: 'two-sum' }],
        };
      }
      if (request.type === 'SL_FETCH_SUBMISSION' && request.submissionId === '700102') {
        return { ok: true, submission: payload };
      }
      if (request.type === 'SL_FETCH_SUBMISSION') {
        return { ok: false, error: { code: 'CODE_UNAVAILABLE', message: 'no code for older one' } };
      }
      throw new Error('unexpected request');
    });

    const result = await harness.ui<ManualSyncResult>({ type: 'MANUAL_SYNC' });
    expect(result.ok).toBe(true);
    expect(result.data?.submissionId).toBe('700102');
    expect(result.data?.message).toContain('1 sync job processed');
    expect(result.data?.state.stats.syncedSubmissions).toBe(1);
    expect(harness.mock.tabs.sendMessage).toHaveBeenCalledWith(1, { type: 'SL_SCAN_LATEST' });

    // All candidates are now known: nothing new is queued.
    const second = await harness.ui<ManualSyncResult>({ type: 'MANUAL_SYNC' });
    expect(second.ok).toBe(true);
    expect(second.data?.message).toContain('already synced or queued');
    expect((await harness.state()).stats.syncedSubmissions).toBe(1);
  });

  it('maps content-script errors to safe public errors', async () => {
    await harness.connect();
    harness.mock.setTabs([{ url: TAB_URL, active: true }]);
    harness.mock.tabs.sendMessage.mockResolvedValue({
      ok: false,
      error: { code: 'NOT_ACCEPTED', message: 'Only Accepted submissions can be synced.' },
    });
    const rejected = await harness.ui({ type: 'MANUAL_SYNC', submissionId: '700201' });
    expect(rejected).toMatchObject({ ok: false, code: 'NOT_ACCEPTED' });

    harness.mock.tabs.sendMessage.mockResolvedValue({
      ok: false,
      error: { code: 'TOTALLY_MADE_UP', message: 'nonsense' },
    });
    const unknown = await harness.ui({ type: 'MANUAL_SYNC', submissionId: '700201' });
    expect(unknown).toMatchObject({ ok: false, code: 'UNKNOWN_ERROR' });

    harness.mock.tabs.sendMessage.mockResolvedValue('not-an-object');
    const weird = await harness.ui({ type: 'MANUAL_SYNC', submissionId: '700201' });
    expect(weird).toMatchObject({ ok: false, code: 'CONTENT_SCRIPT_UNAVAILABLE' });

    harness.mock.tabs.sendMessage.mockRejectedValue(
      new Error('Could not establish connection. Receiving end does not exist.'),
    );
    const unreachable = await harness.ui({ type: 'MANUAL_SYNC', submissionId: '700201' });
    expect(unreachable).toMatchObject({ ok: false, code: 'CONTENT_SCRIPT_UNAVAILABLE' });
    expect(unreachable.message).toContain('Reload the LeetCode page');
  });

  it('SYNC_NOW processes queued jobs and scans the open LeetCode tab for new submissions', async () => {
    await harness.connect({ selectRepo: false });
    const noRepo = await harness.ui({ type: 'SYNC_NOW' });
    expect(noRepo).toMatchObject({ ok: false, code: 'REPO_NOT_CONNECTED' });

    await harness.ui({ type: 'SELECT_REPOSITORY', owner: 'octocat', name: 'SmartyLeet' });
    const quiet = await harness.ui<SyncNowResult>({ type: 'SYNC_NOW' });
    expect(quiet.ok).toBe(true);
    expect(quiet.data?.message).toContain('Everything is up to date');

    harness.mock.setTabs([{ url: TAB_URL, active: true }]);
    harness.mock.tabs.sendMessage.mockImplementation(async (_tabId: number, request: ContentRequest) => {
      if (request.type === 'SL_SCAN_LATEST') {
        return { ok: true, candidates: [{ submissionId: '710001', problemSlug: 'two-sum' }] };
      }
      if (request.type === 'SL_FETCH_SUBMISSION')
        return { ok: true, submission: acceptedPayload({ submissionId: '710001' }) };
      throw new Error('unexpected request');
    });

    const synced = await harness.ui<SyncNowResult>({ type: 'SYNC_NOW' });
    expect(synced.ok).toBe(true);
    expect(synced.data).toMatchObject({ queued: 1, processed: 1 });
    expect(synced.data?.state.stats.syncedSubmissions).toBe(1);
    expect(harness.mock.tabs.sendMessage).toHaveBeenCalledWith(1, { type: 'SL_SCAN_LATEST' });

    const upToDate = await harness.ui<SyncNowResult>({ type: 'SYNC_NOW' });
    expect(upToDate.ok).toBe(true);
    expect(upToDate.data).toMatchObject({ queued: 0, processed: 0 });
    expect(upToDate.data?.message).toContain('already synced or queued');
  });

  it('prefers the active LeetCode tab and ignores expired jobs of other problems', async () => {
    await harness.connect();
    harness.mock.setTabs([
      { url: 'https://leetcode.com/problems/add-two-numbers/', active: false, lastAccessed: 90 },
      { url: 'https://leetcode.com/problems/two-sum/', active: true, lastAccessed: 10 },
      { url: 'https://evil.example/problems/two-sum/', active: false, lastAccessed: 100 },
    ]);
    harness.mock.tabs.sendMessage.mockResolvedValue({
      ok: true,
      submission: acceptedPayload({ submissionId: '720001' }),
    });
    const result = await harness.ui<ManualSyncResult>({ type: 'MANUAL_SYNC', submissionId: '720001' });
    expect(result.ok).toBe(true);
    // Tab ids are assigned by index + 1: the active tab is the second one (id 2).
    expect(harness.mock.tabs.sendMessage).toHaveBeenCalledWith(
      2,
      expect.objectContaining({ type: 'SL_FETCH_SUBMISSION' }),
    );
  });
});

describe('settings, export and local data clearing', () => {
  it('validates settings patches strictly before persisting them', async () => {
    for (const patch of [
      {},
      { autoSync: 'yes' },
      { theme: 'midnight' },
      { duplicateStrategy: 'merge' },
      { folderStructure: 'nested' },
      { autoSync: true, unknown: 1 },
      null,
    ]) {
      const result = await harness.ui({ type: 'UPDATE_SETTINGS', patch });
      expect(result).toMatchObject({ ok: false, code: 'INVALID_SETTINGS' });
    }
    expect((await harness.state()).settings).toMatchObject({
      autoSync: true,
      notifications: true,
      theme: 'system',
      duplicateStrategy: 'keep-both',
      folderStructure: 'difficulty',
    });

    const updated = await harness.ui<ExtensionState>({
      type: 'UPDATE_SETTINGS',
      patch: { theme: 'dark', notifications: false, autoSync: false, folderStructure: 'flat' },
    });
    expect(updated.ok).toBe(true);
    expect(updated.data?.settings).toMatchObject({
      theme: 'dark',
      notifications: false,
      autoSync: false,
      folderStructure: 'flat',
      duplicateStrategy: 'keep-both',
    });
  });

  it('exports settings, history and queue metadata without tokens or source code', async () => {
    await harness.connect();
    harness.fake.failNext(
      500,
      { message: 'boom' },
      { match: (request) => request.method === 'PUT', times: 1 },
    );
    await harness.content({
      type: 'SUBMISSION_ACCEPTED',
      payload: acceptedPayload({ submissionId: '800001', code: 'SECRET_SOURCE_CODE_MARKER = 1\n' }),
    });
    expect(await harness.queueJobs()).toHaveLength(1);

    const exported = await harness.ui<ExportBundle>({ type: 'EXPORT_DATA' });
    expect(exported.ok).toBe(true);
    const bundle = exported.data as ExportBundle;
    expect(bundle.queue).toHaveLength(1);
    expect(bundle.queue[0]).toMatchObject({
      submissionId: '800001',
      problemSlug: 'two-sum',
      status: 'retrying',
      codeIncluded: false,
      lastError: { code: 'GITHUB_SERVER_ERROR' },
    });
    expect(JSON.stringify(bundle)).not.toContain('SECRET_SOURCE_CODE_MARKER');
    expect(JSON.stringify(bundle)).not.toContain(harness.fake.token);
    expect(bundle.history).toHaveLength(1);
    expect(bundle.github.connected).toBe(true);
  });

  it('clears all local data only after explicit confirmation, deleting the token', async () => {
    await harness.connect();
    await harness.content({
      type: 'SUBMISSION_ACCEPTED',
      payload: acceptedPayload({ submissionId: '800101' }),
    });
    expect((await harness.state()).stats.syncedSubmissions).toBe(1);

    const unconfirmed = await harness.ui({ type: 'CLEAR_LOCAL_DATA' });
    expect(unconfirmed).toMatchObject({ ok: false, code: 'CONFIRMATION_REQUIRED' });
    const stillConnected = await harness.state();
    expect(stillConnected.github.connected).toBe(true);
    expect(stillConnected.stats.syncedSubmissions).toBe(1);

    const cleared = await harness.ui<ExtensionState>({ type: 'CLEAR_LOCAL_DATA', confirm: true });
    expect(cleared.ok).toBe(true);
    expect(cleared.data?.github).toMatchObject({ connected: false, account: null, repo: null });
    expect(cleared.data?.stats.syncedSubmissions).toBe(0);
    expect(cleared.data?.settings.autoSync).toBe(true);
    expect(cleared.data?.settings.theme).toBe('system');
    expect(JSON.stringify(harness.mock.snapshot())).not.toContain(harness.fake.token);
    expect(JSON.stringify(harness.mock.snapshot())).not.toContain('twoSum');
    expect(harness.clearWake).toHaveBeenCalled();
    expect((await harness.ui({ type: 'GET_HISTORY' })).data).toEqual([]);
    expect(await harness.queueJobs()).toHaveLength(0);
  });

  it('redacts a stored token if an unexpected error message contains it', async () => {
    await harness.connect();
    const original = storage.saveQueue;
    const saveSpy = vi
      .spyOn(storage, 'saveQueue')
      .mockRejectedValueOnce(new Error(`disk full while writing ${harness.fake.token}`));
    const result = await harness.content({
      type: 'SUBMISSION_ACCEPTED',
      payload: acceptedPayload({ submissionId: '800201' }),
    });
    saveSpy.mockRestore();
    expect(storage.saveQueue).toBe(original);
    // Storage failure is reported safely; depending on which write fails first it may surface as an error response.
    expect(result.raw).not.toContain(harness.fake.token);
  });
});
