import type { GitHubAccount, GitHubRepo, RepositoryOption } from '../types';
import {
  DEFAULT_REPO_NAME,
  GITHUB_API_ORIGIN,
  GITHUB_API_VERSION,
  GITHUB_REQUEST_TIMEOUT_MS,
} from '../shared/constants';
import { AppError, isAppError } from '../utils/errors';
import { isSafeRepoPath } from '../utils/slug';
import { isRecord, isValidOwnerName, isValidRepoName, redactSecrets } from '../utils/validation';

export interface RepoRef {
  owner: string;
  name: string;
}

export interface RemoteFile {
  path: string;
  sha: string;
  content: string;
  htmlUrl: string;
}

export interface CommitResult {
  fileSha: string;
  htmlUrl: string;
  commitSha: string;
  commitUrl: string;
}

type ApiContext = 'user' | 'list' | 'repo' | 'createRepo' | 'upload' | 'writeTest' | 'contents';

type QueryValue = string | number | boolean | undefined | null;

interface RequestOptions {
  method?: 'GET' | 'POST' | 'PUT';
  body?: unknown;
  query?: Record<string, QueryValue>;
}

function encodeBase64Utf8(value: string): string {
  const bytes = new TextEncoder().encode(value);
  let binary = '';
  const chunkSize = 0x8000;
  for (let index = 0; index < bytes.length; index += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(index, index + chunkSize));
  }
  return btoa(binary);
}

function decodeBase64Utf8(value: string): string {
  const binary = atob(value.replace(/\s/g, ''));
  const bytes = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index += 1) {
    bytes[index] = binary.charCodeAt(index);
  }
  return new TextDecoder().decode(bytes);
}

function buildUrl(path: string, query?: Record<string, QueryValue>): string {
  if (!path.startsWith('/') || path.startsWith('//') || path.includes('://') || path.includes('\\')) {
    throw new AppError('GITHUB_UNEXPECTED_RESPONSE', 'Refused to call an unexpected GitHub API address.');
  }
  const url = new URL(path, GITHUB_API_ORIGIN);
  if (url.origin !== GITHUB_API_ORIGIN) {
    throw new AppError('GITHUB_UNEXPECTED_RESPONSE', 'Refused to call an unexpected GitHub API address.');
  }
  if (query) {
    for (const [key, value] of Object.entries(query)) {
      if (value !== undefined && value !== null) url.searchParams.set(key, String(value));
    }
  }
  return url.toString();
}

function repoPath(repo: RepoRef, suffix = ''): string {
  if (!isValidOwnerName(repo.owner) || !isValidRepoName(repo.name)) {
    throw new AppError('INVALID_SLUG', 'The selected GitHub repository name is not valid.');
  }
  return `/repos/${encodeURIComponent(repo.owner)}/${encodeURIComponent(repo.name)}${suffix}`;
}

function contentPath(repo: RepoRef, path: string): string {
  if (!isSafeRepoPath(path)) {
    throw new AppError('INVALID_METADATA', 'Refused to use an unsafe repository path.');
  }
  const encoded = path
    .split('/')
    .map((segment) => encodeURIComponent(segment))
    .join('/');
  return repoPath(repo, `/contents/${encoded}`);
}

function githubMessage(body: unknown): string {
  if (isRecord(body) && typeof body.message === 'string') return body.message.slice(0, 400);
  return '';
}

function headerNumber(headers: Headers, name: string): number | null {
  const raw = headers.get(name);
  if (raw === null) return null;
  const parsed = Number(raw);
  return Number.isFinite(parsed) ? parsed : null;
}

export interface RateLimitInfo {
  limited: boolean;
  retryAfterMs?: number;
}

/** Reads both primary (x-ratelimit-*) and secondary (retry-after) rate-limit hints. */
export function parseRateLimitInfo(headers: Headers, message: string, now = Date.now()): RateLimitInfo {
  const remaining = headerNumber(headers, 'x-ratelimit-remaining');
  const resetSeconds = headerNumber(headers, 'x-ratelimit-reset');
  const retryAfter = headers.get('retry-after');
  const isRateLimitMessage = /rate limit|secondary rate limit/i.test(message);
  const limited = remaining === 0 || retryAfter !== null || isRateLimitMessage;

  let retryAfterMs: number | undefined;
  if (retryAfter !== null) {
    const seconds = Number(retryAfter);
    if (Number.isFinite(seconds) && seconds >= 0) {
      retryAfterMs = seconds * 1000 + 1000;
    } else {
      const date = Date.parse(retryAfter);
      if (Number.isFinite(date)) retryAfterMs = Math.max(0, date - now) + 1000;
    }
  }
  if (retryAfterMs === undefined && remaining === 0 && resetSeconds !== null) {
    retryAfterMs = Math.max(0, resetSeconds * 1000 - now) + 1000;
  }
  return { limited, retryAfterMs };
}

/** Maps an HTTP error from GitHub into a user-friendly, non-sensitive AppError. */
export function mapGitHubError(
  status: number,
  body: unknown,
  context: ApiContext,
  headers: Headers,
  now = Date.now(),
): AppError {
  const message = redactSecrets(githubMessage(body));
  const detail = `GitHub API ${status}${message ? `: ${message}` : ''}`;
  const rateLimit = parseRateLimitInfo(headers, message, now);

  if (status === 401) {
    return new AppError(
      'GITHUB_AUTH_INVALID',
      'GitHub rejected the token. It may be invalid, expired, or revoked. Reconnect GitHub with a new fine-grained token.',
      { detail },
    );
  }
  if (status === 429 || (status === 403 && rateLimit.limited)) {
    return new AppError(
      'GITHUB_RATE_LIMITED',
      'GitHub API rate limit reached. SmartyLeet will retry automatically when the limit resets.',
      { detail, retryable: true, retryAfterMs: rateLimit.retryAfterMs },
    );
  }
  if (status === 403) {
    if (context === 'createRepo') {
      return new AppError(
        'GITHUB_PERMISSION_DENIED',
        'GitHub denied permission to create a repository. Create SmartyLeet manually on GitHub and select it here, or reconnect with a token that has Administration: Read and write access.',
        { detail },
      );
    }
    if (context === 'upload' || context === 'writeTest' || context === 'contents') {
      if (/archived/i.test(message)) {
        return new AppError(
          'GITHUB_PERMISSION_DENIED',
          'This repository is archived and read-only. Unarchive it on GitHub or choose a different repository.',
          { detail },
        );
      }
      if (
        /protected branch|repository rule|rule violations|required status check|pull request review/i.test(
          message,
        )
      ) {
        return new AppError(
          'GITHUB_PERMISSION_DENIED',
          'The repository branch rules block direct commits. Allow direct pushes for your account or choose a different repository.',
          { detail },
        );
      }
      return new AppError(
        'GITHUB_PERMISSION_DENIED',
        'The token cannot write to this repository. On GitHub, edit the fine-grained token and set Repository permissions → Contents: Read and write for this repository (organization repositories may also require owner approval). Then reconnect the token here and select the repository again.',
        { detail },
      );
    }
    return new AppError(
      'GITHUB_PERMISSION_DENIED',
      'GitHub denied access. Check the token permissions and try again.',
      { detail },
    );
  }
  if (status === 404) {
    if (context === 'repo' || context === 'createRepo') {
      return new AppError(
        'GITHUB_REPO_NOT_FOUND',
        'Repository not found, or the token does not have access to it. Select an accessible repository or check the token permissions.',
        { detail },
      );
    }
    return new AppError('GITHUB_NOT_FOUND', 'The requested GitHub resource was not found.', { detail });
  }
  if (status === 409) {
    return new AppError(
      'GITHUB_CONFLICT',
      'GitHub reported a conflict while updating the repository. SmartyLeet will retry with fresh file information.',
      { detail, retryable: context === 'upload' || context === 'contents' },
    );
  }
  if (status === 422) {
    if (context === 'upload' && /sha|already exists|fast forward/i.test(message)) {
      return new AppError(
        'GITHUB_CONFLICT',
        'The file changed on GitHub while SmartyLeet was uploading. It will retry safely.',
        { detail, retryable: true },
      );
    }
    if (context === 'createRepo' && /already exists|name already/i.test(message)) {
      return new AppError(
        'GITHUB_VALIDATION_FAILED',
        'A repository with this name already exists. Refresh the list and select it instead.',
        { detail },
      );
    }
    return new AppError(
      'GITHUB_VALIDATION_FAILED',
      'GitHub rejected the request as invalid. Check the details and try again.',
      { detail },
    );
  }
  if (status >= 500) {
    return new AppError(
      'GITHUB_SERVER_ERROR',
      'GitHub is having trouble right now. SmartyLeet will retry automatically.',
      { detail, retryable: true },
    );
  }
  return new AppError('UNKNOWN_ERROR', 'GitHub returned an unexpected response. Please try again.', {
    detail,
  });
}

async function readBody(response: Response): Promise<unknown> {
  const text = await response.text();
  if (!text) return null;
  try {
    return JSON.parse(text) as unknown;
  } catch {
    return text.slice(0, 1000);
  }
}

async function apiCall(
  token: string,
  path: string,
  context: ApiContext,
  options: RequestOptions = {},
  now: number = Date.now(),
): Promise<{ response: Response; body: unknown }> {
  if (typeof token !== 'string' || token.length < 8) {
    throw new AppError('GITHUB_NOT_CONNECTED', 'Connect GitHub before using repository features.');
  }
  const url = buildUrl(path, options.query);
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), GITHUB_REQUEST_TIMEOUT_MS);
  const headers: Record<string, string> = {
    Authorization: `Bearer ${token}`,
    Accept: 'application/vnd.github+json',
    'X-GitHub-Api-Version': GITHUB_API_VERSION,
  };
  if (options.body !== undefined) headers['Content-Type'] = 'application/json';

  let response: Response;
  try {
    response = await fetch(url, {
      method: options.method ?? 'GET',
      headers,
      body: options.body === undefined ? undefined : JSON.stringify(options.body),
      signal: controller.signal,
    });
  } catch (error) {
    const aborted = error instanceof Error && error.name === 'AbortError';
    throw new AppError(
      'GITHUB_NETWORK_ERROR',
      aborted
        ? 'GitHub did not respond in time. SmartyLeet will retry when the connection is available.'
        : 'Could not reach GitHub. Check your internet connection; SmartyLeet will retry automatically.',
      {
        retryable: true,
        detail: redactSecrets(error instanceof Error ? error.message : String(error), [token]),
      },
    );
  } finally {
    clearTimeout(timer);
  }

  let body: unknown = null;
  try {
    body = await readBody(response);
  } catch (error) {
    if (response.ok) {
      throw new AppError('GITHUB_UNEXPECTED_RESPONSE', 'Could not read the response from GitHub.', {
        detail: error instanceof Error ? error.message : String(error),
        retryable: true,
      });
    }
  }

  if (!response.ok) {
    throw mapGitHubError(response.status, body, context, response.headers, now);
  }
  return { response, body };
}

function mapAccount(raw: unknown): GitHubAccount {
  if (!isRecord(raw) || typeof raw.login !== 'string' || typeof raw.id !== 'number') {
    throw new AppError('GITHUB_UNEXPECTED_RESPONSE', 'GitHub returned an unexpected account response.');
  }
  return {
    login: raw.login,
    id: raw.id,
    avatarUrl: typeof raw.avatar_url === 'string' ? raw.avatar_url : '',
    htmlUrl: typeof raw.html_url === 'string' ? raw.html_url : `https://github.com/${raw.login}`,
  };
}

function mapRepo(raw: unknown, assumePushIfMissing = false): GitHubRepo {
  if (!isRecord(raw) || !isRecord(raw.owner)) {
    throw new AppError('GITHUB_UNEXPECTED_RESPONSE', 'GitHub returned an unexpected repository response.');
  }
  const owner = raw.owner.login;
  const name = raw.name;
  if (typeof owner !== 'string' || typeof name !== 'string') {
    throw new AppError('GITHUB_UNEXPECTED_RESPONSE', 'GitHub returned an unexpected repository response.');
  }
  const permissions = isRecord(raw.permissions) ? raw.permissions : null;
  const canPush = permissions
    ? Boolean(permissions.push || permissions.admin || permissions.maintain)
    : assumePushIfMissing;
  return {
    owner,
    name,
    fullName: typeof raw.full_name === 'string' ? raw.full_name : `${owner}/${name}`,
    htmlUrl: typeof raw.html_url === 'string' ? raw.html_url : `https://github.com/${owner}/${name}`,
    defaultBranch: typeof raw.default_branch === 'string' && raw.default_branch ? raw.default_branch : 'main',
    private: Boolean(raw.private),
    canPush,
  };
}

function mapRepositoryOption(raw: unknown): RepositoryOption | null {
  try {
    const repo = mapRepo(raw);
    return {
      ...repo,
      updatedAt: isRecord(raw) && typeof raw.updated_at === 'string' ? raw.updated_at : null,
    };
  } catch {
    return null;
  }
}

export class GitHubService {
  private readonly defaultRepoName: string;
  private readonly now: () => number;

  constructor(defaultRepoName = DEFAULT_REPO_NAME, options: { now?: () => number } = {}) {
    this.defaultRepoName = defaultRepoName;
    this.now = options.now ?? (() => Date.now());
  }

  async validateToken(token: string): Promise<GitHubAccount> {
    const { body } = await apiCall(token, '/user', 'user', {}, this.now());
    return mapAccount(body);
  }

  async listRepositories(token: string): Promise<RepositoryOption[]> {
    const repositories: RepositoryOption[] = [];
    const seen = new Set<string>();
    const maxPages = 5;
    for (let page = 1; page <= maxPages; page += 1) {
      const { body } = await apiCall(
        token,
        '/user/repos',
        'list',
        {
          query: {
            affiliation: 'owner,collaborator,organization_member',
            sort: 'updated',
            per_page: 100,
            page,
          },
        },
        this.now(),
      );
      if (!Array.isArray(body)) {
        throw new AppError('GITHUB_UNEXPECTED_RESPONSE', 'GitHub returned an unexpected repository list.');
      }
      for (const item of body) {
        const option = mapRepositoryOption(item);
        if (option && !seen.has(option.fullName)) {
          seen.add(option.fullName);
          repositories.push(option);
        }
      }
      if (body.length < 100) break;
    }
    return repositories.sort((a, b) => {
      const aIsDefault = a.name.toLowerCase() === this.defaultRepoName.toLowerCase() ? 1 : 0;
      const bIsDefault = b.name.toLowerCase() === this.defaultRepoName.toLowerCase() ? 1 : 0;
      if (aIsDefault !== bIsDefault) return bIsDefault - aIsDefault;
      return (b.updatedAt ?? '').localeCompare(a.updatedAt ?? '');
    });
  }

  async getRepository(token: string, owner: string, name: string): Promise<GitHubRepo> {
    const { body } = await apiCall(token, repoPath({ owner, name }), 'repo', {}, this.now());
    return mapRepo(body);
  }

  async createRepository(token: string, name: string, isPrivate: boolean): Promise<GitHubRepo> {
    if (!isValidRepoName(name)) {
      throw new AppError(
        'GITHUB_VALIDATION_FAILED',
        'Use 1–100 letters, numbers, dots, hyphens, or underscores for the repository name.',
      );
    }
    const { body } = await apiCall(
      token,
      '/user/repos',
      'createRepo',
      {
        method: 'POST',
        body: {
          name,
          description: 'LeetCode solutions synced automatically by SmartyLeet.',
          private: isPrivate,
          auto_init: false,
        },
      },
      this.now(),
    );
    return mapRepo(body, true);
  }

  /** Creates README.md and .gitignore only when they are missing; never overwrites them. */
  async ensureRootFiles(token: string, repo: RepoRef): Promise<void> {
    const readme = await this.getFile(token, repo, 'README.md');
    if (!readme) {
      await this.createMissingRootFile(token, repo, 'README.md', ROOT_README, 'Add SmartyLeet README');
    }
    const gitignore = await this.getFile(token, repo, '.gitignore');
    if (!gitignore) {
      await this.createMissingRootFile(
        token,
        repo,
        '.gitignore',
        ROOT_GITIGNORE,
        'Add SmartyLeet .gitignore',
      );
    }
  }

  private async createMissingRootFile(
    token: string,
    repo: RepoRef,
    path: string,
    content: string,
    message: string,
  ): Promise<void> {
    try {
      await this.createOrUpdateFile(token, repo, path, content, message, null);
    } catch (error) {
      if (isAppError(error) && error.code === 'GITHUB_CONFLICT') {
        const existing = await this.getFile(token, repo, path);
        if (existing) return;
      }
      throw error;
    }
  }

  /**
   * Verifies Contents: Read and write by creating an unreachable git blob. This
   * exercises write permission without adding commits or touching repository files.
   */
  async testWriteAccess(token: string, repo: RepoRef): Promise<string> {
    const body = {
      content: `SmartyLeet write check ${new Date().toISOString()}`,
      encoding: 'utf-8',
    };
    const uploadBlob = async (): Promise<string> => {
      const { body: responseBody } = await apiCall(
        token,
        repoPath(repo, '/git/blobs'),
        'writeTest',
        { method: 'POST', body },
        this.now(),
      );
      if (!isRecord(responseBody) || typeof responseBody.sha !== 'string') {
        throw new AppError('GITHUB_UNEXPECTED_RESPONSE', 'GitHub did not confirm the write test.');
      }
      return responseBody.sha;
    };

    try {
      return await uploadBlob();
    } catch (error) {
      // Git's blob API rejects empty repositories with 409. Initializing the
      // dedicated repository resolves that, and the subsequent retry tests write.
      if (isAppError(error) && error.code === 'GITHUB_CONFLICT') {
        await this.ensureRootFiles(token, repo);
        return uploadBlob();
      }
      throw error;
    }
  }

  async refreshRepository(token: string, repo: GitHubRepo): Promise<GitHubRepo> {
    return this.getRepository(token, repo.owner, repo.name);
  }

  async getFile(token: string, repo: RepoRef, path: string): Promise<RemoteFile | null> {
    let result: { response: Response; body: unknown };
    try {
      result = await apiCall(token, contentPath(repo, path), 'contents', {}, this.now());
    } catch (error) {
      if (isAppError(error) && error.code === 'GITHUB_NOT_FOUND') return null;
      if (isAppError(error) && error.code === 'GITHUB_REPO_NOT_FOUND') {
        throw new AppError(
          'GITHUB_REPO_NOT_FOUND',
          'Repository not found, or the token no longer has access to it. Reconnect GitHub or choose another repository.',
          { detail: error.detail },
        );
      }
      throw error;
    }
    const { body } = result;
    if (!isRecord(body)) {
      throw new AppError('GITHUB_UNEXPECTED_RESPONSE', 'GitHub returned an unexpected file response.');
    }
    if (body.type !== 'file') {
      throw new AppError('GITHUB_CONFLICT', `A non-file entry already exists at ${path}.`);
    }
    if (typeof body.content !== 'string' || typeof body.sha !== 'string') {
      throw new AppError(
        'GITHUB_VALIDATION_FAILED',
        `The existing file at ${path} is too large to compare safely.`,
      );
    }
    return {
      path,
      sha: body.sha,
      content: decodeBase64Utf8(body.content),
      htmlUrl: typeof body.html_url === 'string' ? body.html_url : '',
    };
  }

  async createOrUpdateFile(
    token: string,
    repo: RepoRef,
    path: string,
    content: string,
    message: string,
    sha: string | null,
  ): Promise<CommitResult> {
    const payload: Record<string, unknown> = {
      message: message.slice(0, 200),
      content: encodeBase64Utf8(content),
    };
    if (sha) payload.sha = sha;
    const { body } = await apiCall(
      token,
      contentPath(repo, path),
      'upload',
      { method: 'PUT', body: payload },
      this.now(),
    );
    if (!isRecord(body) || !isRecord(body.commit) || !isRecord(body.content)) {
      throw new AppError('GITHUB_UNEXPECTED_RESPONSE', 'GitHub did not confirm the file upload.');
    }
    const commitSha = body.commit.sha;
    const commitUrl = body.commit.html_url;
    const fileSha = body.content.sha;
    const htmlUrl = body.content.html_url;
    if (
      typeof commitSha !== 'string' ||
      typeof commitUrl !== 'string' ||
      typeof fileSha !== 'string' ||
      typeof htmlUrl !== 'string'
    ) {
      throw new AppError('GITHUB_UNEXPECTED_RESPONSE', 'GitHub did not confirm the file upload.');
    }
    return { fileSha, htmlUrl, commitSha, commitUrl };
  }

  async getLatestCommit(
    token: string,
    repo: RepoRef,
    path: string,
  ): Promise<{ sha: string; htmlUrl: string } | null> {
    try {
      const { body } = await apiCall(
        token,
        repoPath(repo, '/commits'),
        'contents',
        { query: { path, per_page: 1 } },
        this.now(),
      );
      if (!Array.isArray(body) || body.length === 0) return null;
      const first = body[0];
      if (!isRecord(first) || typeof first.sha !== 'string') return null;
      return {
        sha: first.sha,
        htmlUrl: typeof first.html_url === 'string' ? first.html_url : '',
      };
    } catch (error) {
      if (isAppError(error) && error.code === 'GITHUB_AUTH_INVALID') throw error;
      return null;
    }
  }
}

export const ROOT_README = `# SmartyLeet

Accepted [LeetCode](https://leetcode.com/) solutions synced automatically by **SmartyLeet** (by SmartyVerse).

## Repository layout

Solutions are grouped by difficulty by default:

\`\`\`text
Easy/Two-Sum/
  solution.py
  README.md
  metadata.json
\`\`\`

Folder organization and duplicate-file handling can be changed in the SmartyLeet dashboard.

## Notes

- Solution files contain the accepted source code exactly as submitted to LeetCode.
- \`README.md\` summarizes the problem and links to LeetCode.
- \`metadata.json\` records the LeetCode submission ID, language, difficulty and sync timestamp.
`;

export const ROOT_GITIGNORE = `# OS and editor files
.DS_Store
Thumbs.db
.idea/
.vscode/
*.swp

# Logs and local environment files
*.log
.env
.env.*
`;

export const githubService = new GitHubService();
