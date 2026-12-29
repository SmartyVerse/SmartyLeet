// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { SubmissionMonitor, type SubmissionMonitorDeps } from '../../src/content/submission-monitor';
import { AppError } from '../../src/utils/errors';
import type { SubmissionCandidate, SubmissionPayload } from '../../src/types';
import type { ContentReport, ContentRequest } from '../../src/types/messages';

function payload(overrides: Partial<SubmissionPayload> = {}): SubmissionPayload {
  return {
    submissionId: '123456',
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

interface Harness {
  monitor: SubmissionMonitor;
  reports: ContentReport[];
  deps: {
    fetchSubmission: ReturnType<typeof vi.fn>;
    fetchCandidates: ReturnType<typeof vi.fn>;
    checkStatus: ReturnType<typeof vi.fn>;
    sendReport: ReturnType<typeof vi.fn>;
  };
}

function createHarness(overrides: Partial<SubmissionMonitorDeps> = {}): Harness {
  const reports: ContentReport[] = [];
  const defaults = {
    fetchSubmission: vi.fn(async () => payload()),
    fetchCandidates: vi.fn(async (): Promise<SubmissionCandidate[]> => []),
    checkStatus: vi.fn(async () => ({ final: true, accepted: true })),
    sendReport: vi.fn(async (report: ContentReport) => {
      reports.push(report);
      return { ok: true };
    }),
    now: () => 1_000_000,
    pollIntervalMs: 2_000,
    pollMaxAttempts: 20,
    domDebounceMs: 600,
    urlPollMs: 1_000,
  };
  // Keep `sendReport` wired to the same reports array even when overridden.
  const merged: SubmissionMonitorDeps = {
    ...defaults,
    ...overrides,
    sendReport: vi.fn(async (report: ContentReport) => {
      reports.push(report);
      return { ok: true };
    }),
  };
  const monitor = new SubmissionMonitor(merged);
  const deps = {
    fetchSubmission: merged.fetchSubmission as ReturnType<typeof vi.fn>,
    fetchCandidates: merged.fetchCandidates as ReturnType<typeof vi.fn>,
    checkStatus: merged.checkStatus as ReturnType<typeof vi.fn>,
    sendReport: merged.sendReport as ReturnType<typeof vi.fn>,
  };
  return { monitor, reports, deps };
}

async function flush(): Promise<void> {
  await vi.advanceTimersByTimeAsync(0);
  await Promise.resolve();
  await Promise.resolve();
}

describe('SubmissionMonitor passive page bridge', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    window.history.replaceState({}, '', '/problems/two-sum/');
  });

  afterEach(() => {
    vi.useRealTimers();
    document.body.innerHTML = '';
  });

  it('ignores malformed, foreign and unknown bridge messages', async () => {
    const { monitor, deps } = createHarness();
    const messages: unknown[] = [
      null,
      'text',
      {
        source: 'other',
        version: 1,
        event: { kind: 'SUBMISSION_STATUS', submissionId: '123', state: 'SUCCESS', statusCode: 10 },
      },
      {
        source: 'smarty-leet-page',
        version: 2,
        event: { kind: 'SUBMISSION_STATUS', submissionId: '123', state: 'SUCCESS', statusCode: 10 },
      },
      { source: 'smarty-leet-page', version: 1, event: { kind: 'SOMETHING_ELSE' } },
      {
        source: 'smarty-leet-page',
        version: 1,
        event: { kind: 'SUBMISSION_CREATED', submissionId: '../../x', problemSlug: 'two-sum' },
      },
    ];
    for (const message of messages) await monitor.handlePageBridgeMessage(message);
    await flush();
    expect(deps.checkStatus).not.toHaveBeenCalled();
    expect(deps.fetchSubmission).not.toHaveBeenCalled();
    expect(deps.sendReport).not.toHaveBeenCalled();
  });

  it('reports an accepted submission when the status bridge confirms SUCCESS with statusCode 10', async () => {
    const { monitor, deps, reports } = createHarness();
    await monitor.handlePageBridgeMessage({
      source: 'smarty-leet-page',
      version: 1,
      event: { kind: 'SUBMISSION_STATUS', submissionId: '123456', state: 'SUCCESS', statusCode: 10 },
    });
    expect(deps.fetchSubmission).toHaveBeenCalledWith('123456', { expectedSlug: 'two-sum' });
    expect(reports).toEqual([{ type: 'SUBMISSION_ACCEPTED', payload: payload() }]);
  });

  it('never reports test runs or non-Accepted verdicts', async () => {
    const { monitor, deps } = createHarness();
    await monitor.handlePageBridgeMessage({
      source: 'smarty-leet-page',
      version: 1,
      event: { kind: 'SUBMISSION_STATUS', submissionId: '123456', state: 'SUCCESS', statusCode: 11 },
    });
    await monitor.handlePageBridgeMessage({
      source: 'smarty-leet-page',
      version: 1,
      event: { kind: 'SUBMISSION_STATUS', submissionId: '123456', state: 'PENDING', statusCode: 10 },
    });
    await monitor.handlePageBridgeMessage({
      source: 'smarty-leet-page',
      version: 1,
      event: { kind: 'SUBMISSION_STATUS', submissionId: '123456', state: 'STARTED', statusCode: 10 },
    });
    expect(deps.fetchSubmission).not.toHaveBeenCalled();
    expect(deps.sendReport).not.toHaveBeenCalled();
  });

  it('polls a new submission and only reports the user’s own accepted result', async () => {
    let call = 0;
    const { monitor, deps, reports } = createHarness({
      checkStatus: vi.fn(async () => {
        call += 1;
        if (call === 1) return { final: false, accepted: false };
        return { final: true, accepted: true };
      }),
    });
    await monitor.handlePageBridgeMessage({
      source: 'smarty-leet-page',
      version: 1,
      event: { kind: 'SUBMISSION_CREATED', submissionId: '123456', problemSlug: 'two-sum' },
    });
    await flush();
    expect(call).toBe(1);
    expect(deps.sendReport).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(2_000);
    expect(call).toBe(2);
    expect(reports).toHaveLength(1);
  });

  it('polls a non-accepted final verdict without reporting', async () => {
    const { monitor, deps } = createHarness({
      checkStatus: vi.fn(async () => ({ final: true, accepted: false })),
    });
    await monitor.handlePageBridgeMessage({
      source: 'smarty-leet-page',
      version: 1,
      event: { kind: 'SUBMISSION_CREATED', submissionId: '123456', problemSlug: 'two-sum' },
    });
    await flush();
    expect(deps.checkStatus).toHaveBeenCalledTimes(1);
    expect(deps.fetchSubmission).not.toHaveBeenCalled();
    expect(deps.sendReport).not.toHaveBeenCalled();
  });

  it('stops polling after three consecutive status failures', async () => {
    const checkStatus = vi.fn(async () => {
      throw new Error('network down');
    });
    const { monitor } = createHarness({ checkStatus });
    await monitor.handlePageBridgeMessage({
      source: 'smarty-leet-page',
      version: 1,
      event: { kind: 'SUBMISSION_CREATED', submissionId: '123456', problemSlug: 'two-sum' },
    });
    await flush();
    await vi.advanceTimersByTimeAsync(2_000);
    await vi.advanceTimersByTimeAsync(2_000);
    await vi.advanceTimersByTimeAsync(2_000);
    expect(checkStatus).toHaveBeenCalledTimes(3);
  });

  it('drops foreign submissions, signed-out checks and non-accepted fetches silently', async () => {
    for (const code of [
      'USER_MISMATCH',
      'NO_SESSION',
      'NOT_ACCEPTED',
      'INVALID_SLUG',
      'INVALID_SUBMISSION_ID',
    ]) {
      const { monitor, reports } = createHarness({
        fetchSubmission: vi.fn(async () => {
          throw new AppError(code as never, `rejected: ${code}`);
        }),
      });
      await monitor.handlePageBridgeMessage({
        source: 'smarty-leet-page',
        version: 1,
        event: { kind: 'SUBMISSION_STATUS', submissionId: '123456', state: 'SUCCESS', statusCode: 10 },
      });
      expect(reports).toEqual([]);
    }
  });

  it('reports a retrieval failure when accepted code cannot be fetched (never uploads empty code)', async () => {
    const { monitor, reports } = createHarness({
      fetchSubmission: vi.fn(async () => {
        throw new AppError('CODE_UNAVAILABLE', 'LeetCode did not return source code.');
      }),
    });
    await monitor.handlePageBridgeMessage({
      source: 'smarty-leet-page',
      version: 1,
      event: { kind: 'SUBMISSION_STATUS', submissionId: '123456', state: 'SUCCESS', statusCode: 10 },
    });
    expect(reports).toEqual([
      {
        type: 'SUBMISSION_RETRIEVAL_FAILED',
        submissionId: '123456',
        problemSlug: 'two-sum',
        title: 'Two Sum',
        error: { code: 'CODE_UNAVAILABLE', message: 'LeetCode did not return source code.' },
      },
    ]);
  });

  it('reports the same submission only once even if several detection paths fire', async () => {
    const { monitor, deps, reports } = createHarness();
    const event = {
      source: 'smarty-leet-page',
      version: 1,
      event: { kind: 'SUBMISSION_STATUS', submissionId: '123456', state: 'SUCCESS', statusCode: 10 },
    };
    await Promise.all([
      monitor.handlePageBridgeMessage(event),
      monitor.handlePageBridgeMessage(event),
      monitor.handlePageBridgeMessage(event),
    ]);
    await monitor.handlePageBridgeMessage(event);
    expect(deps.fetchSubmission).toHaveBeenCalledTimes(1);
    expect(reports).toHaveLength(1);
  });
});

describe('SubmissionMonitor DOM fallback', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    window.history.replaceState({}, '', '/problems/two-sum/');
  });

  afterEach(() => {
    vi.useRealTimers();
    document.body.innerHTML = '';
  });

  it('ignores test-run output and only reacts to an Accepted verdict with a new submission ID', async () => {
    const oldCandidate: SubmissionCandidate = { submissionId: '111111', problemSlug: 'two-sum' };
    const newCandidate: SubmissionCandidate = { submissionId: '222222', problemSlug: 'two-sum' };
    const fetchCandidates = vi
      .fn()
      .mockResolvedValueOnce([oldCandidate]) // baseline on start
      .mockResolvedValueOnce([newCandidate, oldCandidate]);
    const fetchSubmission = vi.fn(async (id: string) => payload({ submissionId: id }));
    const { monitor, reports } = createHarness({
      fetchCandidates,
      fetchSubmission,
      now: () => 10_000,
    });
    monitor.start();
    await flush();
    expect(fetchCandidates).toHaveBeenCalledTimes(1);

    // Test-run output ("Accepted 15 / 20") is not an accepted submission.
    document.body.innerHTML = '<div data-e2e-locator="submission-result">Accepted 15 / 20</div>';
    monitor.runDomCheck();
    await flush();
    expect(fetchCandidates).toHaveBeenCalledTimes(1);

    // Arbitrary page text without the locator is ignored too.
    document.body.innerHTML = '<div>Accepted</div>';
    monitor.runDomCheck();
    await flush();
    expect(fetchCandidates).toHaveBeenCalledTimes(1);

    document.body.innerHTML = '<div data-e2e-locator="submission-result">Accepted</div>';
    monitor.runDomCheck();
    await flush();
    expect(fetchCandidates).toHaveBeenCalledTimes(2);
    expect(fetchSubmission).toHaveBeenCalledWith('222222', { expectedSlug: 'two-sum' });
    expect(reports).toHaveLength(1);
    expect(reports[0].type).toBe('SUBMISSION_ACCEPTED');

    // The same marker does not trigger a second scan for the same verdict.
    monitor.runDomCheck();
    await flush();
    expect(fetchCandidates).toHaveBeenCalledTimes(2);
    monitor.stop();
  });
});

describe('SubmissionMonitor manual requests', () => {
  beforeEach(() => {
    window.history.replaceState({}, '', '/problems/two-sum/');
  });

  it('returns candidates for the current problem, filtering other slugs and duplicates', async () => {
    const { monitor, deps } = createHarness({
      fetchCandidates: vi.fn(async () => [
        { submissionId: '100002', problemSlug: 'two-sum' },
        { submissionId: '100001', problemSlug: 'two-sum' },
        { submissionId: '100003', problemSlug: 'add-two-numbers' },
        { submissionId: '100002', problemSlug: 'two-sum' },
      ]),
    });
    const response = await monitor.handleManualRequest({ type: 'SL_SCAN_LATEST' });
    expect(response).toEqual({
      ok: true,
      candidates: [
        { submissionId: '100002', problemSlug: 'two-sum' },
        { submissionId: '100001', problemSlug: 'two-sum' },
      ],
    });
    expect(deps.fetchCandidates).toHaveBeenCalledWith('two-sum', 20);
  });

  it('uses a submission URL as the newest candidate even if the recent list fails', async () => {
    window.history.replaceState({}, '', '/problems/two-sum/submissions/987654/');
    const { monitor } = createHarness({
      fetchCandidates: vi.fn(async () => {
        throw new AppError('SUBMISSION_DETAILS_UNAVAILABLE', 'LeetCode unavailable');
      }),
    });
    const response = await monitor.handleManualRequest({ type: 'SL_SCAN_LATEST' });
    expect(response).toEqual({
      ok: true,
      candidates: [{ submissionId: '987654', problemSlug: 'two-sum' }],
    });
  });

  it('fails cleanly when the tab is not a LeetCode problem page', async () => {
    window.history.replaceState({}, '', '/problemset/');
    const { monitor } = createHarness();
    const response = await monitor.handleManualRequest({ type: 'SL_SCAN_LATEST' });
    expect(response.ok).toBe(false);
    if (!response.ok) expect(response.error.code).toBe('NO_ACTIVE_TAB');
  });

  it('fetches a specific submission with the optional expected slug', async () => {
    const { monitor, deps } = createHarness();
    const response = await monitor.handleManualRequest({
      type: 'SL_FETCH_SUBMISSION',
      submissionId: '123456',
      problemSlug: 'two-sum',
    });
    expect(response).toEqual({ ok: true, submission: payload() });
    expect(deps.fetchSubmission).toHaveBeenCalledWith('123456', { expectedSlug: 'two-sum' });
  });

  it('returns sanitized public errors instead of throwing', async () => {
    const { monitor } = createHarness({
      fetchSubmission: vi.fn(async () => {
        throw new AppError(
          'CODE_UNAVAILABLE',
          'Could not load code for github_pat_abcdefghijklmnopqrstuvwxyz012345',
        );
      }),
    });
    const response = await monitor.handleManualRequest({
      type: 'SL_FETCH_SUBMISSION',
      submissionId: '123456',
    });
    expect(response.ok).toBe(false);
    if (!response.ok) {
      expect(response.error.code).toBe('CODE_UNAVAILABLE');
      expect(JSON.stringify(response.error)).not.toContain('github_pat_');
    }
  });

  it('rejects unsupported content requests', async () => {
    const { monitor } = createHarness();
    const response = await monitor.handleManualRequest({ type: 'DROP_TABLES' } as unknown as ContentRequest);
    expect(response).toMatchObject({ ok: false, error: { code: 'INVALID_MESSAGE' } });
  });
});
