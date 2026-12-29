import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  checkSubmissionStatus,
  fetchCurrentUser,
  fetchRecentAcceptedCandidates,
  fetchSubmissionPayload,
  parseSubmissionCheck,
} from '../../src/services/submission-service';
import { LEETCODE_GRAPHQL_URL } from '../../src/shared/constants';

interface GraphQlBody {
  query: string;
  variables: Record<string, unknown>;
}

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

function readBody(init?: RequestInit): GraphQlBody {
  return JSON.parse(String(init?.body ?? '{}')) as GraphQlBody;
}

function installFetch(handler: (url: string, body: GraphQlBody, init: RequestInit) => Response): void {
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
      return handler(url, readBody(init), init ?? {});
    }),
  );
}

function rawDetails(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    code: 'class Solution:\n    def twoSum(self, nums, target):\n        return [0, 1]\n',
    timestamp: 1_798_000_000,
    statusCode: 10,
    user: { username: 'alice' },
    lang: { name: 'python3', verboseName: 'Python3' },
    question: {
      questionId: '1',
      titleSlug: 'two-sum',
      title: 'Two Sum',
      content: '<p>Given an array of integers.</p>',
      difficulty: 'Easy',
      topicTags: [{ name: 'Array', slug: 'array' }],
    },
    ...overrides,
  };
}

/** Routes each GraphQL request by operation name so multi-call flows can be tested. */
function routeGraphQl(handlers: {
  userStatus?: (body: GraphQlBody) => Response;
  submissionDetails?: (body: GraphQlBody) => Response;
  recentAcSubmissionList?: (body: GraphQlBody) => Response;
  recentSubmissionList?: (body: GraphQlBody) => Response;
}): void {
  installFetch((url, body) => {
    expect(url).toBe(LEETCODE_GRAPHQL_URL);
    if (body.query.includes('userStatus') && !body.query.includes('globalData')) {
      return handlers.userStatus
        ? handlers.userStatus(body)
        : json({ data: { userStatus: { isSignedIn: true, username: 'alice' } } });
    }
    if (body.query.includes('globalData')) {
      return json({ errors: [{ message: 'Cannot query field "globalData" on type "Query".' }] }, 400);
    }
    if (body.query.includes('submissionDetails')) {
      return handlers.submissionDetails
        ? handlers.submissionDetails(body)
        : json({ data: { submissionDetails: rawDetails() } });
    }
    if (body.query.includes('recentAcSubmissionList')) {
      return handlers.recentAcSubmissionList
        ? handlers.recentAcSubmissionList(body)
        : json({ data: { recentAcSubmissionList: [] } });
    }
    if (body.query.includes('recentSubmissionList')) {
      return handlers.recentSubmissionList
        ? handlers.recentSubmissionList(body)
        : json({ data: { recentSubmissionList: [] } });
    }
    return json({ errors: [{ message: 'Unexpected query' }] }, 400);
  });
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('fetchCurrentUser', () => {
  it('uses the root userStatus field that the current LeetCode schema exposes', async () => {
    const fetchMock = vi.fn(async (_input: RequestInfo | URL, init?: RequestInit) => {
      const body = readBody(init);
      // Reproduce LeetCode's current schema: globalData is gone and returns 400.
      if (body.query.includes('globalData')) {
        return json({ errors: [{ message: 'Cannot query field "globalData" on type "Query".' }] }, 400);
      }
      return json({ data: { userStatus: { isSignedIn: true, username: 'alice' } } });
    });
    vi.stubGlobal('fetch', fetchMock);

    await expect(fetchCurrentUser()).resolves.toEqual({ username: 'alice' });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe(LEETCODE_GRAPHQL_URL);
    expect(init).toMatchObject({ method: 'POST', credentials: 'include' });
    const sent = readBody(init);
    expect(sent.query).toContain('userStatus');
    expect(sent.query).not.toContain('globalData');
  });

  it('falls back to the legacy globalData query if the primary query fails', async () => {
    const fetchMock = vi.fn(async (_input: RequestInfo | URL, init?: RequestInit) => {
      const body = readBody(init);
      if (body.query.includes('globalData')) {
        return json({ data: { globalData: { userStatus: { isSignedIn: true, username: 'legacy-user' } } } });
      }
      return json({ errors: [{ message: 'temporary failure' }] }, 503);
    });
    vi.stubGlobal('fetch', fetchMock);

    await expect(fetchCurrentUser()).resolves.toEqual({ username: 'legacy-user' });
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('reports NO_SESSION when LeetCode says the visitor is signed out', async () => {
    const fetchMock = vi.fn(async () => json({ data: { userStatus: { isSignedIn: false, username: '' } } }));
    vi.stubGlobal('fetch', fetchMock);

    await expect(fetchCurrentUser()).rejects.toMatchObject({ code: 'NO_SESSION' });
    // A successful signed-out response is authoritative; no legacy fallback.
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('explains a schema change when both queries fail with HTTP 400', async () => {
    installFetch(() =>
      json({ errors: [{ message: 'Cannot query field "userStatus" on type "Query".' }] }, 400),
    );

    const error = await fetchCurrentUser().catch((caught: unknown) => caught);
    expect(error).toMatchObject({ code: 'SUBMISSION_DETAILS_UNAVAILABLE' });
    expect((error as Error).message).toMatch(/changed its page interface/i);
    expect((error as Error).message).toContain('HTTP 400');
    expect((error as { detail?: string }).detail).toContain('Cannot query field');
  });

  it('asks the user to reload the tab when LeetCode rejects the CSRF token', async () => {
    installFetch(() => json({ detail: 'CSRF Failed: CSRF token missing or incorrect.' }, 403));

    const error = await fetchCurrentUser().catch((caught: unknown) => caught);
    expect(error).toMatchObject({ code: 'SUBMISSION_DETAILS_UNAVAILABLE' });
    expect((error as Error).message).toMatch(/Reload the LeetCode tab/i);
    expect((error as { detail?: string }).detail).toContain('CSRF Failed');
  });

  it('does not surface raw HTML error bodies', async () => {
    installFetch(
      () =>
        new Response('<html><body>403 Forbidden</body></html>', {
          status: 403,
          headers: { 'Content-Type': 'text/html' },
        }),
    );

    const error = await fetchCurrentUser().catch((caught: unknown) => caught);
    expect(error).toMatchObject({ code: 'SUBMISSION_DETAILS_UNAVAILABLE' });
    expect((error as Error).message).toContain('HTTP 403');
    expect((error as { detail?: string }).detail).toBeUndefined();
  });
});

describe('fetchSubmissionPayload', () => {
  it('verifies the signed-in user, Accepted status, owner and slug, and keeps code exact', async () => {
    const calls: GraphQlBody[] = [];
    routeGraphQl({
      submissionDetails: (body) => {
        calls.push(body);
        return json({ data: { submissionDetails: rawDetails() } });
      },
    });

    const payload = await fetchSubmissionPayload('123456', { expectedSlug: 'two-sum' });
    expect(payload).toMatchObject({
      submissionId: '123456',
      problemSlug: 'two-sum',
      title: 'Two Sum',
      difficulty: 'Easy',
      language: 'Python3',
      languageId: 'python3',
      code: rawDetails().code,
      submissionStatus: 'Accepted',
    });
    expect(calls).toHaveLength(1);
    expect(calls[0].variables).toEqual({ submissionId: 123456 });
  });

  it('accepts submission IDs above the signed 32-bit limit', async () => {
    const calls: GraphQlBody[] = [];
    routeGraphQl({
      submissionDetails: (body) => {
        calls.push(body);
        return json({ data: { submissionDetails: rawDetails() } });
      },
    });

    // 2,221,509,021 is a real LeetCode ID shape from late 2026 (> 2^31 - 1).
    const payload = await fetchSubmissionPayload('2221509021', { expectedSlug: 'two-sum' });
    expect(payload.submissionId).toBe('2221509021');
    expect(calls[0].variables).toEqual({ submissionId: 2221509021 });
  });

  it('rejects submission IDs that cannot be represented exactly', async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);

    await expect(fetchSubmissionPayload('9007199254740992')).rejects.toMatchObject({
      code: 'INVALID_SUBMISSION_ID',
    });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('rejects submissions that are not Accepted before building a payload', async () => {
    routeGraphQl({
      submissionDetails: () => json({ data: { submissionDetails: rawDetails({ statusCode: 11 }) } }),
    });

    await expect(fetchSubmissionPayload('123456')).rejects.toMatchObject({ code: 'NOT_ACCEPTED' });
  });

  it('rejects submissions owned by a different LeetCode account', async () => {
    routeGraphQl({
      submissionDetails: () =>
        json({ data: { submissionDetails: rawDetails({ user: { username: 'bob' } }) } }),
    });

    await expect(fetchSubmissionPayload('123456')).rejects.toMatchObject({ code: 'USER_MISMATCH' });
  });

  it('rejects submissions for a different problem than the open page', async () => {
    routeGraphQl({
      submissionDetails: () => json({ data: { submissionDetails: rawDetails() } }),
    });

    await expect(fetchSubmissionPayload('123456', { expectedSlug: 'add-two-numbers' })).rejects.toMatchObject(
      { code: 'INVALID_SLUG' },
    );
  });

  it('retries with the minimal details query when the full query fails', async () => {
    let attempts = 0;
    routeGraphQl({
      submissionDetails: (body) => {
        attempts += 1;
        if (body.query.includes('topicTags')) {
          return json({ errors: [{ message: 'Cannot query field "content".' }] }, 400);
        }
        return json({ data: { submissionDetails: rawDetails() } });
      },
    });

    const payload = await fetchSubmissionPayload('123456', { expectedSlug: 'two-sum' });
    expect(attempts).toBe(2);
    expect(payload.problemSlug).toBe('two-sum');
  });

  it('reports a clear retrieval failure when every details query fails', async () => {
    routeGraphQl({
      submissionDetails: () => json({ errors: [{ message: 'Cannot query field "x".' }] }, 400),
    });

    const error = await fetchSubmissionPayload('123456').catch((caught: unknown) => caught);
    expect(error).toMatchObject({ code: 'SUBMISSION_DETAILS_UNAVAILABLE' });
    expect((error as Error).message).toMatch(/details could not be retrieved/i);
    expect((error as { detail?: string }).detail).toContain('Cannot query field');
  });

  it('validates the submission ID and slug before making any request', async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);

    await expect(fetchSubmissionPayload('abc')).rejects.toMatchObject({ code: 'INVALID_SUBMISSION_ID' });
    await expect(fetchSubmissionPayload('123456', { expectedSlug: '../two-sum' })).rejects.toMatchObject({
      code: 'INVALID_SLUG',
    });
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

describe('fetchRecentAcceptedCandidates', () => {
  it('sorts newest first, drops duplicates and filters by problem slug', async () => {
    routeGraphQl({
      recentAcSubmissionList: () =>
        json({
          data: {
            recentAcSubmissionList: [
              { id: '100', title: 'Two Sum', titleSlug: 'two-sum', timestamp: '1000' },
              { id: '300', title: 'Two Sum', titleSlug: 'two-sum', timestamp: '3000' },
              { id: '100', title: 'Two Sum', titleSlug: 'two-sum', timestamp: '1000' },
              { id: '200', title: 'Other', titleSlug: 'other-problem', timestamp: '2000' },
              { id: 'bad', title: 'Two Sum', titleSlug: 'two-sum', timestamp: '4000' },
            ],
          },
        }),
    });

    const candidates = await fetchRecentAcceptedCandidates('two-sum', 20);
    expect(candidates).toEqual([
      {
        submissionId: '300',
        problemSlug: 'two-sum',
        title: 'Two Sum',
        timestamp: 3_000_000,
      },
      {
        submissionId: '100',
        problemSlug: 'two-sum',
        title: 'Two Sum',
        timestamp: 1_000_000,
      },
    ]);
  });

  it('falls back to recentSubmissionList and keeps only Accepted rows', async () => {
    routeGraphQl({
      recentAcSubmissionList: () => json({ errors: [{ message: 'Cannot query field' }] }, 400),
      recentSubmissionList: () =>
        json({
          data: {
            recentSubmissionList: [
              {
                id: '500',
                title: 'Two Sum',
                titleSlug: 'two-sum',
                timestamp: '5000',
                statusDisplay: 'Accepted',
              },
              {
                id: '600',
                title: 'Two Sum',
                titleSlug: 'two-sum',
                timestamp: '6000',
                statusDisplay: 'Wrong Answer',
              },
            ],
          },
        }),
    });

    const candidates = await fetchRecentAcceptedCandidates('two-sum', 20);
    expect(candidates.map((candidate) => candidate.submissionId)).toEqual(['500']);
  });

  it('throws SUBMISSION_DETAILS_UNAVAILABLE when both list queries fail', async () => {
    routeGraphQl({
      recentAcSubmissionList: () => json({ errors: [{ message: 'nope' }] }, 400),
      recentSubmissionList: () => json({ errors: [{ message: 'nope' }] }, 400),
    });

    await expect(fetchRecentAcceptedCandidates('two-sum', 20)).rejects.toMatchObject({
      code: 'SUBMISSION_DETAILS_UNAVAILABLE',
    });
  });
});

describe('checkSubmissionStatus', () => {
  it('parses a final Accepted status from the check endpoint', async () => {
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      expect(String(input)).toBe('https://leetcode.com/submissions/detail/123456/check/');
      return json({ state: 'SUCCESS', status_code: 10, status_msg: 'Accepted' });
    });
    vi.stubGlobal('fetch', fetchMock);

    await expect(checkSubmissionStatus('123456')).resolves.toEqual({
      final: true,
      accepted: true,
      statusCode: 10,
      statusMessage: 'Accepted',
    });
  });

  it('treats pending and non-Accepted states correctly', () => {
    expect(parseSubmissionCheck({ state: 'PENDING' })).toEqual({ final: false, accepted: false });
    expect(parseSubmissionCheck({ state: 'SUCCESS', status_code: 11, status_msg: 'Wrong Answer' })).toEqual({
      final: true,
      accepted: false,
      statusCode: 11,
      statusMessage: 'Wrong Answer',
    });
    expect(parseSubmissionCheck(null)).toEqual({ final: false, accepted: false });
  });
});
