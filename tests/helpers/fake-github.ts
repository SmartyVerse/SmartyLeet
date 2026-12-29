import { vi } from 'vitest';
import type { GitHubAccount } from '../../src/types';

export interface FakeFile {
  content: string;
  sha: string;
}

export interface FakeRepo {
  owner: string;
  name: string;
  private: boolean;
  defaultBranch: string;
  canPush: boolean;
  files: Map<string, FakeFile>;
  commitSha: string;
}

export interface FakeRequest {
  method: string;
  path: string;
  search: URLSearchParams;
  headers: Record<string, string>;
  body: Record<string, any> | null;
}

interface FailureRule {
  status: number;
  body: unknown;
  headers?: Record<string, string>;
  match?: (request: FakeRequest) => boolean;
  remaining: number;
}

function jsonResponse(status: number, body: unknown, headers: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json', ...headers },
  });
}

function decodeContent(encoded: string): string {
  return Buffer.from(encoded, 'base64').toString('utf8');
}

function encodeContent(content: string): string {
  return Buffer.from(content, 'utf8').toString('base64');
}

/**
 * Stateful in-memory GitHub REST API used by integration tests. It validates
 * Authorization headers, enforces SHAs and permissions, and mimics the empty
 * repository 409 so SmartyLeet's real GitHubService can be exercised end to end
 * without a live token or network access.
 */
export class FakeGitHub {
  readonly token = 'github_pat_FAKE_TOKEN_FOR_TESTS_ONLY_1234567890';
  readonly account: GitHubAccount = {
    login: 'octocat',
    id: 583231,
    avatarUrl: 'https://avatars.githubusercontent.com/u/583231',
    htmlUrl: 'https://github.com/octocat',
  };
  repos = new Map<string, FakeRepo>();
  requests: FakeRequest[] = [];
  canCreateRepo = true;
  failures: FailureRule[] = [];
  private shaCounter = 0;

  constructor() {
    this.seedDefaultRepo();
  }

  private nextSha(prefix = ''): string {
    this.shaCounter += 1;
    return `${prefix}${this.shaCounter.toString(16).padStart(38, '0')}`.slice(0, 40);
  }

  addRepo(
    owner: string,
    name: string,
    options: { private?: boolean; canPush?: boolean; files?: Record<string, string> } = {},
  ): FakeRepo {
    const repo: FakeRepo = {
      owner,
      name,
      private: options.private ?? true,
      defaultBranch: 'main',
      canPush: options.canPush ?? true,
      files: new Map(),
      commitSha: this.nextSha(),
    };
    for (const [path, content] of Object.entries(options.files ?? {})) {
      repo.files.set(path, { content, sha: this.nextSha('f') });
    }
    this.repos.set(`${owner}/${name}`, repo);
    return repo;
  }

  seedDefaultRepo(owner = this.account.login, name = 'SmartyLeet'): FakeRepo {
    return this.addRepo(owner, name, {
      private: true,
      canPush: true,
      files: {
        'README.md': `# ${name}\n\nSeeded readme.\n`,
        '.gitignore': 'node_modules/\n',
      },
    });
  }

  repo(owner: string, name: string): FakeRepo {
    return this.repos.get(`${owner}/${name}`) as FakeRepo;
  }

  file(owner: string, name: string, path: string): FakeFile | undefined {
    return this.repos.get(`${owner}/${name}`)?.files.get(path);
  }

  failNext(
    status: number,
    body: unknown = { message: 'Injected failure' },
    options: {
      match?: (request: FakeRequest) => boolean;
      headers?: Record<string, string>;
      times?: number;
    } = {},
  ): void {
    this.failures.push({
      status,
      body,
      headers: options.headers,
      match: options.match,
      remaining: options.times ?? 1,
    });
  }

  install(): this {
    vi.stubGlobal('fetch', this.handle);
    return this;
  }

  handle = async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
    const url = new URL(
      typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url,
    );
    if (url.origin !== 'https://api.github.com') {
      return jsonResponse(400, { message: `FakeGitHub only serves api.github.com, got ${url.origin}` });
    }
    const rawHeaders = (init?.headers ?? {}) as Record<string, string>;
    const headers: Record<string, string> = {};
    for (const [key, value] of Object.entries(rawHeaders)) headers[key.toLowerCase()] = value;
    const request: FakeRequest = {
      method: (init?.method ?? 'GET').toUpperCase(),
      path: url.pathname,
      search: url.searchParams,
      headers,
      body: typeof init?.body === 'string' ? (JSON.parse(init.body) as Record<string, any>) : null,
    };
    this.requests.push(request);

    const failure = this.failures.find((rule) => rule.remaining > 0 && (!rule.match || rule.match(request)));
    if (failure) {
      failure.remaining -= 1;
      return jsonResponse(failure.status, failure.body, failure.headers);
    }

    if (headers.authorization !== `Bearer ${this.token}`) {
      return jsonResponse(401, { message: 'Bad credentials' });
    }
    return this.dispatch(request);
  };

  private repoJson(repo: FakeRepo): Record<string, unknown> {
    return {
      id: 1,
      name: repo.name,
      full_name: `${repo.owner}/${repo.name}`,
      private: repo.private,
      default_branch: repo.defaultBranch,
      html_url: `https://github.com/${repo.owner}/${repo.name}`,
      owner: { login: repo.owner },
      permissions: repo.canPush
        ? { admin: true, maintain: true, push: true, triage: true, pull: true }
        : { admin: false, maintain: false, push: false, triage: false, pull: true },
      updated_at: '2026-12-29T10:00:00Z',
    };
  }

  private dispatch(request: FakeRequest): Response {
    const { method, path } = request;

    if (path === '/user' && method === 'GET') {
      return jsonResponse(200, {
        login: this.account.login,
        id: this.account.id,
        avatar_url: this.account.avatarUrl,
        html_url: this.account.htmlUrl,
      });
    }

    if (path === '/user/repos' && method === 'GET') {
      return jsonResponse(
        200,
        Array.from(this.repos.values()).map((repo) => this.repoJson(repo)),
      );
    }

    if (path === '/user/repos' && method === 'POST') {
      if (!this.canCreateRepo) {
        return jsonResponse(403, { message: 'Resource not accessible by personal access token' });
      }
      const name = typeof request.body?.name === 'string' ? request.body.name : '';
      const key = `${this.account.login}/${name}`;
      if (!/^[A-Za-z0-9._-]{1,100}$/.test(name)) {
        return jsonResponse(422, { message: 'Repository creation failed.' });
      }
      if (this.repos.has(key)) {
        return jsonResponse(422, {
          message: 'Repository creation failed: name already exists on this account',
        });
      }
      const repo = this.addRepo(this.account.login, name, {
        private: Boolean(request.body?.private),
        canPush: true,
      });
      return jsonResponse(201, this.repoJson(repo));
    }

    const repoMatch = /^\/repos\/([^/]+)\/([^/]+)(\/.*)?$/.exec(path);
    if (!repoMatch) return jsonResponse(404, { message: 'Not Found' });
    const owner = decodeURIComponent(repoMatch[1]);
    const name = decodeURIComponent(repoMatch[2]);
    const rest = repoMatch[3] ?? '';
    const repo = this.repos.get(`${owner}/${name}`);
    if (!repo) return jsonResponse(404, { message: 'Not Found' });

    if (rest === '' && method === 'GET') {
      return jsonResponse(200, this.repoJson(repo));
    }

    if (rest === '/git/blobs' && method === 'POST') {
      if (repo.files.size === 0) {
        return jsonResponse(409, { message: 'Git Repository is empty.' });
      }
      return jsonResponse(201, { sha: this.nextSha('b') });
    }

    if (rest.startsWith('/contents/')) {
      const filePath = rest
        .slice('/contents/'.length)
        .split('/')
        .map((segment) => decodeURIComponent(segment))
        .join('/');
      const existing = repo.files.get(filePath);

      if (method === 'GET') {
        if (!existing) return jsonResponse(404, { message: 'Not Found' });
        return jsonResponse(200, {
          type: 'file',
          path: filePath,
          sha: existing.sha,
          size: Buffer.byteLength(existing.content, 'utf8'),
          content: encodeContent(existing.content),
          html_url: `https://github.com/${owner}/${name}/blob/${repo.defaultBranch}/${filePath}`,
        });
      }

      if (method === 'PUT') {
        const body = request.body ?? {};
        if (typeof body.content !== 'string' || typeof body.message !== 'string') {
          return jsonResponse(422, { message: 'Invalid request body.' });
        }
        if (existing && !body.sha) {
          return jsonResponse(422, { message: 'Invalid request.\n\n"sha" wasn\'t supplied.' });
        }
        if (existing && body.sha !== existing.sha) {
          return jsonResponse(409, { message: `${filePath} does not match ${existing.sha}` });
        }
        if (!existing && body.sha) {
          return jsonResponse(422, { message: 'Invalid request.\n\n"sha" wasn\'t supplied correctly.' });
        }
        const content = decodeContent(body.content);
        const file: FakeFile = { content, sha: this.nextSha('f') };
        repo.files.set(filePath, file);
        const commitSha = this.nextSha('c');
        repo.commitSha = commitSha;
        return jsonResponse(existing ? 200 : 201, {
          content: {
            sha: file.sha,
            html_url: `https://github.com/${owner}/${name}/blob/${repo.defaultBranch}/${filePath}`,
          },
          commit: {
            sha: commitSha,
            html_url: `https://github.com/${owner}/${name}/commit/${commitSha}`,
          },
        });
      }
    }

    if (rest === '/commits' && method === 'GET') {
      const filePath = request.search.get('path') ?? '';
      const file = repo.files.get(filePath);
      if (!file) return jsonResponse(200, []);
      return jsonResponse(200, [
        {
          sha: repo.commitSha,
          html_url: `https://github.com/${owner}/${name}/commit/${repo.commitSha}`,
        },
      ]);
    }

    return jsonResponse(404, { message: 'Not Found' });
  }
}
