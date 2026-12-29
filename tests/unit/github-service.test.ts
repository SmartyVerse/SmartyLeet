import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { GitHubService, mapGitHubError, parseRateLimitInfo } from '../../src/services/github-service';
import { AppError } from '../../src/utils/errors';
import { FakeGitHub } from '../helpers/fake-github';

function expectAppError(error: unknown, code: string): AppError {
  expect(error).toBeInstanceOf(AppError);
  const appError = error as AppError;
  expect(appError.code).toBe(code);
  return appError;
}

describe('rate-limit parsing', () => {
  it('reads primary x-ratelimit headers', () => {
    const headers = new Headers({
      'x-ratelimit-remaining': '0',
      'x-ratelimit-reset': '1000',
    });
    expect(parseRateLimitInfo(headers, 'API rate limit exceeded', 900_000)).toEqual({
      limited: true,
      retryAfterMs: 101_000,
    });
  });

  it('reads retry-after seconds and HTTP dates', () => {
    expect(parseRateLimitInfo(new Headers({ 'retry-after': '60' }), '', 0)).toEqual({
      limited: true,
      retryAfterMs: 61_000,
    });
    const now = Date.parse('2026-12-29T10:00:00Z');
    const date = new Date(now + 30_000).toUTCString();
    expect(parseRateLimitInfo(new Headers({ 'retry-after': date }), '', now)).toEqual({
      limited: true,
      retryAfterMs: 31_000,
    });
  });

  it('detects secondary rate limit messages and ignores normal responses', () => {
    expect(parseRateLimitInfo(new Headers(), 'You have exceeded a secondary rate limit')).toEqual({
      limited: true,
      retryAfterMs: undefined,
    });
    expect(parseRateLimitInfo(new Headers({ 'x-ratelimit-remaining': '4999' }), 'ok')).toEqual({
      limited: false,
      retryAfterMs: undefined,
    });
  });
});

describe('GitHub error mapping', () => {
  const empty = new Headers();

  it('maps authentication and rate-limit failures', () => {
    expectAppError(mapGitHubError(401, { message: 'Bad credentials' }, 'user', empty), 'GITHUB_AUTH_INVALID');
    const limited = expectAppError(
      mapGitHubError(429, { message: 'slow down' }, 'upload', empty),
      'GITHUB_RATE_LIMITED',
    );
    expect(limited.retryable).toBe(true);
    const secondary = expectAppError(
      mapGitHubError(403, { message: 'You have exceeded a secondary rate limit' }, 'upload', empty),
      'GITHUB_RATE_LIMITED',
    );
    expect(secondary.retryable).toBe(true);
  });

  it('gives repository-creation specific guidance on 403', () => {
    const error = expectAppError(
      mapGitHubError(
        403,
        { message: 'Resource not accessible by personal access token' },
        'createRepo',
        empty,
      ),
      'GITHUB_PERMISSION_DENIED',
    );
    expect(error.message).toMatch(/Administration: Read and write/);
    expect(error.message).toMatch(/Create SmartyLeet manually/);
    const uploadError = expectAppError(
      mapGitHubError(403, { message: 'Resource not accessible' }, 'upload', empty),
      'GITHUB_PERMISSION_DENIED',
    );
    expect(uploadError.message).toMatch(/Contents: Read and write/);
  });

  it('distinguishes repository 404 from content 404', () => {
    expectAppError(mapGitHubError(404, { message: 'Not Found' }, 'repo', empty), 'GITHUB_REPO_NOT_FOUND');
    expectAppError(
      mapGitHubError(404, { message: 'Not Found' }, 'createRepo', empty),
      'GITHUB_REPO_NOT_FOUND',
    );
    expectAppError(mapGitHubError(404, { message: 'Not Found' }, 'contents', empty), 'GITHUB_NOT_FOUND');
  });

  it('marks upload conflicts retryable but not repository-creation conflicts', () => {
    const uploadConflict = expectAppError(
      mapGitHubError(409, { message: 'is at abc but expected def' }, 'upload', empty),
      'GITHUB_CONFLICT',
    );
    expect(uploadConflict.retryable).toBe(true);
    const uploadSha = expectAppError(
      mapGitHubError(422, { message: '"sha" wasn\'t supplied' }, 'upload', empty),
      'GITHUB_CONFLICT',
    );
    expect(uploadSha.retryable).toBe(true);
    const repoConflict = expectAppError(
      mapGitHubError(409, { message: 'Git Repository is empty.' }, 'writeTest', empty),
      'GITHUB_CONFLICT',
    );
    expect(repoConflict.retryable).toBe(false);
    expectAppError(
      mapGitHubError(
        422,
        { message: 'Repository creation failed: name already exists on this account' },
        'createRepo',
        empty,
      ),
      'GITHUB_VALIDATION_FAILED',
    );
  });

  it('maps server errors and redacts token-shaped text from details', () => {
    const server = expectAppError(
      mapGitHubError(503, { message: 'unavailable' }, 'upload', empty),
      'GITHUB_SERVER_ERROR',
    );
    expect(server.retryable).toBe(true);
    const leaked = mapGitHubError(
      403,
      { message: 'denied for github_pat_abcdefghijklmnopqrstuvwxyz012345' },
      'user',
      empty,
    );
    expect(leaked.message).not.toContain('github_pat_');
    expect(leaked.detail).not.toContain('github_pat_');
  });
});

describe('GitHubService against the in-memory GitHub API', () => {
  let fake: FakeGitHub;
  let service: GitHubService;

  beforeEach(() => {
    fake = new FakeGitHub().install();
    service = new GitHubService();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('validates a token and returns a public account', async () => {
    const account = await service.validateToken(fake.token);
    expect(account).toEqual(fake.account);
    const request = fake.requests[0];
    expect(request.path).toBe('/user');
    expect(request.headers.authorization).toBe(`Bearer ${fake.token}`);
  });

  it('rejects a bad token with GITHUB_AUTH_INVALID without leaking the token', async () => {
    const badToken = 'github_pat_WRONG_TOKEN_abcdefghijklmnop';
    let caught: unknown;
    try {
      await service.validateToken(badToken);
    } catch (error) {
      caught = error;
    }
    const appError = expectAppError(caught, 'GITHUB_AUTH_INVALID');
    expect(`${appError.message} ${appError.detail ?? ''}`).not.toContain(badToken);
  });

  it('lists repositories with the dedicated SmartyLeet repo first', async () => {
    fake.addRepo('octocat', 'algorithms', { canPush: true });
    fake.addRepo('octocat', 'read-only-notes', { canPush: false });
    const repos = await service.listRepositories(fake.token);
    expect(repos.map((repo) => repo.name)).toEqual(['SmartyLeet', 'algorithms', 'read-only-notes']);
    expect(repos.find((repo) => repo.name === 'read-only-notes')?.canPush).toBe(false);
    expect(repos[0]).toMatchObject({
      owner: 'octocat',
      fullName: 'octocat/SmartyLeet',
      defaultBranch: 'main',
      private: true,
      canPush: true,
    });
  });

  it('reads repository permissions', async () => {
    fake.addRepo('octocat', 'viewer', { canPush: false });
    const writable = await service.getRepository(fake.token, 'octocat', 'SmartyLeet');
    expect(writable.canPush).toBe(true);
    const readOnly = await service.getRepository(fake.token, 'octocat', 'viewer');
    expect(readOnly.canPush).toBe(false);
    await expect(service.getRepository(fake.token, 'octocat', 'missing')).rejects.toMatchObject({
      code: 'GITHUB_REPO_NOT_FOUND',
    });
  });

  it('refuses unsafe repository identifiers before making a request', async () => {
    const before = fake.requests.length;
    await expect(service.getRepository(fake.token, 'octo/cat', 'SmartyLeet')).rejects.toMatchObject({
      code: 'INVALID_SLUG',
    });
    await expect(
      service.getFile(fake.token, { owner: 'octocat', name: 'SmartyLeet' }, '../secret'),
    ).rejects.toMatchObject({
      code: 'INVALID_METADATA',
    });
    expect(fake.requests).toHaveLength(before);
  });

  it('creates a repository on explicit request and explains 403 failures', async () => {
    const created = await service.createRepository(fake.token, 'LeetCode-Archive', true);
    expect(created).toMatchObject({ fullName: 'octocat/LeetCode-Archive', private: true, canPush: true });

    fake.canCreateRepo = false;
    await expect(service.createRepository(fake.token, 'AnotherRepo', false)).rejects.toMatchObject({
      code: 'GITHUB_PERMISSION_DENIED',
      message: expect.stringContaining('Administration: Read and write'),
    });
    await expect(service.createRepository(fake.token, 'bad name', false)).rejects.toMatchObject({
      code: 'GITHUB_VALIDATION_FAILED',
    });
  });

  it('creates root files only when missing and never overwrites them', async () => {
    fake.addRepo('octocat', 'empty-repo', { files: {} });
    const repo = { owner: 'octocat', name: 'empty-repo' };
    await service.ensureRootFiles(fake.token, repo);
    expect(fake.file('octocat', 'empty-repo', 'README.md')?.content).toContain('SmartyLeet');
    expect(fake.file('octocat', 'empty-repo', '.gitignore')?.content).toContain('.env');

    await service.ensureRootFiles(fake.token, repo);
    const readmeWrites = fake.requests.filter(
      (request) => request.method === 'PUT' && request.path.endsWith('/contents/README.md'),
    );
    expect(readmeWrites).toHaveLength(1);

    fake.addRepo('octocat', 'custom-repo', { files: { 'README.md': 'My own readme\n' } });
    await service.ensureRootFiles(fake.token, { owner: 'octocat', name: 'custom-repo' });
    expect(fake.file('octocat', 'custom-repo', 'README.md')?.content).toBe('My own readme\n');
    expect(fake.file('octocat', 'custom-repo', '.gitignore')).toBeDefined();
  });

  it('tests write access without touching files on a non-empty repository', async () => {
    const before = new Map(fake.repo('octocat', 'SmartyLeet').files);
    const sha = await service.testWriteAccess(fake.token, { owner: 'octocat', name: 'SmartyLeet' });
    expect(sha).toMatch(/^b/);
    const puts = fake.requests.filter((request) => request.method === 'PUT');
    expect(puts).toHaveLength(0);
    expect(fake.repo('octocat', 'SmartyLeet').files).toEqual(before);
  });

  it('initializes an empty repository after the git blob API reports 409', async () => {
    fake.addRepo('octocat', 'brand-new', { files: {} });
    const sha = await service.testWriteAccess(fake.token, { owner: 'octocat', name: 'brand-new' });
    expect(sha).toMatch(/^b/);
    expect(fake.file('octocat', 'brand-new', 'README.md')).toBeDefined();
    expect(fake.file('octocat', 'brand-new', '.gitignore')).toBeDefined();
    const blobCalls = fake.requests.filter((request) => request.path.endsWith('/git/blobs'));
    expect(blobCalls).toHaveLength(2);
  });

  it('surfaces write-test permission failures', async () => {
    fake.failNext(
      403,
      { message: 'Resource not accessible by personal access token' },
      {
        match: (request) => request.path.endsWith('/git/blobs'),
      },
    );
    await expect(
      service.testWriteAccess(fake.token, { owner: 'octocat', name: 'SmartyLeet' }),
    ).rejects.toMatchObject({ code: 'GITHUB_PERMISSION_DENIED' });
  });

  it('reads files, returns null for 404 and decodes UTF-8 base64 content', async () => {
    const code = 'def solve():\n    return "héllo 🚀"\n';
    fake.addRepo('octocat', 'unicode-repo', { files: { 'Easy/X/solution.py': code } });
    const file = await service.getFile(
      fake.token,
      { owner: 'octocat', name: 'unicode-repo' },
      'Easy/X/solution.py',
    );
    expect(file?.content).toBe(code);
    expect(file?.sha).toBeTruthy();
    expect(file?.htmlUrl).toContain('/blob/main/Easy/X/solution.py');
    expect(
      await service.getFile(fake.token, { owner: 'octocat', name: 'unicode-repo' }, 'Easy/X/missing.py'),
    ).toBeNull();
  });

  it('creates and updates files with correct SHA semantics and UTF-8 encoding', async () => {
    const repo = { owner: 'octocat', name: 'SmartyLeet' };
    const firstContent = 'print("héllo 🌍")\n';
    const created = await service.createOrUpdateFile(
      fake.token,
      repo,
      'Easy/Two-Sum/solution.py',
      firstContent,
      'Add Two Sum solution',
      null,
    );
    expect(created.commitSha).toBeTruthy();
    expect(created.commitUrl).toContain('/commit/');
    expect(fake.file('octocat', 'SmartyLeet', 'Easy/Two-Sum/solution.py')?.content).toBe(firstContent);

    const existing = await service.getFile(fake.token, repo, 'Easy/Two-Sum/solution.py');
    const updated = await service.createOrUpdateFile(
      fake.token,
      repo,
      'Easy/Two-Sum/solution.py',
      'print("updated")\n',
      'Update solution',
      existing?.sha ?? null,
    );
    expect(updated.fileSha).not.toBe(existing?.sha);
    expect(fake.file('octocat', 'SmartyLeet', 'Easy/Two-Sum/solution.py')?.content).toBe(
      'print("updated")\n',
    );
  });

  it('reports stale or missing SHAs as retryable conflicts', async () => {
    const repo = { owner: 'octocat', name: 'SmartyLeet' };
    const existing = await service.getFile(fake.token, repo, 'README.md');
    await expect(
      service.createOrUpdateFile(fake.token, repo, 'README.md', 'overwrite', 'No sha', null),
    ).rejects.toMatchObject({ code: 'GITHUB_CONFLICT', retryable: true });
    await expect(
      service.createOrUpdateFile(fake.token, repo, 'README.md', 'overwrite', 'Wrong sha', 'f'.repeat(40)),
    ).rejects.toMatchObject({ code: 'GITHUB_CONFLICT', retryable: true });
    expect(fake.file('octocat', 'SmartyLeet', 'README.md')?.sha).toBe(existing?.sha);
  });

  it('returns the latest commit for a path and null when unknown', async () => {
    const repo = { owner: 'octocat', name: 'SmartyLeet' };
    const latest = await service.getLatestCommit(fake.token, repo, 'README.md');
    expect(latest?.sha).toBe(fake.repo('octocat', 'SmartyLeet').commitSha);
    expect(latest?.htmlUrl).toContain('/commit/');
    expect(await service.getLatestCommit(fake.token, repo, 'does/not/exist')).toBeNull();
  });

  it('refreshes repository metadata', async () => {
    const refreshed = await service.refreshRepository(fake.token, {
      owner: 'octocat',
      name: 'SmartyLeet',
      fullName: 'octocat/SmartyLeet',
      htmlUrl: 'https://github.com/octocat/SmartyLeet',
      defaultBranch: 'main',
      private: true,
      canPush: false,
    });
    expect(refreshed.canPush).toBe(true);
  });
});
