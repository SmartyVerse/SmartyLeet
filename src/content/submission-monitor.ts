import type { RetrievalErrorCode, SubmissionCandidate, SubmissionPayload } from '../types';
import type { ContentReport, ContentRequest, ContentResponse } from '../types/messages';
import { AppError, isAppError, toAppError, toPublicError } from '../utils/errors';
import { isValidLeetCodeSlug, isValidSubmissionId, redactSecrets } from '../utils/validation';
import {
  ACCEPTED_RESULT_SELECTOR,
  getProblemLocation,
  getSubmissionLocation,
  isAcceptedResultText,
} from './leetcode-detector';
import {
  checkSubmissionStatus,
  fetchRecentAcceptedCandidates,
  fetchSubmissionPayload,
} from '../services/submission-service';

export interface SubmissionMonitorDeps {
  fetchSubmission: typeof fetchSubmissionPayload;
  fetchCandidates: typeof fetchRecentAcceptedCandidates;
  checkStatus: typeof checkSubmissionStatus;
  sendReport: (report: ContentReport) => Promise<unknown>;
  now: () => number;
  pollIntervalMs: number;
  pollMaxAttempts: number;
  domDebounceMs: number;
  urlPollMs: number;
}

const DEFAULT_DEPS: SubmissionMonitorDeps = {
  fetchSubmission: fetchSubmissionPayload,
  fetchCandidates: fetchRecentAcceptedCandidates,
  checkStatus: checkSubmissionStatus,
  sendReport: async (report) => {
    try {
      return await chrome.runtime.sendMessage(report);
    } catch {
      // The extension may have been reloaded; the page remains usable without it.
      return undefined;
    }
  },
  now: () => Date.now(),
  pollIntervalMs: 2_000,
  pollMaxAttempts: 20,
  domDebounceMs: 600,
  urlPollMs: 1_000,
};

function titleFromSlug(slug: string): string {
  return slug
    .split('-')
    .filter(Boolean)
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(' ');
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isContentRequest(value: unknown): value is ContentRequest {
  if (!isRecord(value) || typeof value.type !== 'string') return false;
  if (value.type === 'SL_SCAN_LATEST') {
    return (
      value.problemSlug === undefined ||
      (typeof value.problemSlug === 'string' && isValidLeetCodeSlug(value.problemSlug))
    );
  }
  if (value.type === 'SL_FETCH_SUBMISSION') {
    return (
      typeof value.submissionId === 'string' &&
      isValidSubmissionId(value.submissionId) &&
      (value.problemSlug === undefined ||
        (typeof value.problemSlug === 'string' && isValidLeetCodeSlug(value.problemSlug)))
    );
  }
  return false;
}

function readAcceptedMarker(doc: Document): string | null {
  const nodes = Array.from(doc.querySelectorAll(ACCEPTED_RESULT_SELECTOR));
  const acceptedTexts = nodes
    .map((node) => (node.textContent ?? '').replace(/\s+/g, ' ').trim())
    .filter((text) => isAcceptedResultText(text));
  return acceptedTexts.length > 0 ? acceptedTexts.join(' | ').slice(0, 300) : null;
}

interface CandidatePoll {
  attempts: number;
  consecutiveFailures: number;
  timer: ReturnType<typeof setTimeout> | null;
  stopped: boolean;
}

/**
 * Runs in the isolated content-script world. It combines three independent
 * detection strategies:
 *   1. Passive page bridge events for the submit/check endpoints.
 *   2. Bounded status polling for a submission the user just created.
 *   3. A DOM "Accepted" verdict trigger backed by LeetCode's recent-accepted list.
 *
 * Every path ends at fetchSubmissionPayload(), which retrieves the signed-in
 * user's own submission, verifies Accepted status and ownership, and confirms
 * the problem slug before anything is sent to the service worker.
 */
export class SubmissionMonitor {
  private readonly deps: SubmissionMonitorDeps;
  private started = false;
  private currentSlug: string | null = null;
  private lastPathname = '';
  private baselineIds = new Set<string>();
  private readonly inFlight = new Set<string>();
  private readonly completed = new Map<string, number>();
  private readonly candidatePolls = new Map<string, CandidatePoll>();
  private acceptedMarker: string | null = null;
  private domScanInFlight = false;
  private lastDomScanAt = 0;
  private domDebounceTimer: ReturnType<typeof setTimeout> | null = null;
  private urlTimer: ReturnType<typeof setInterval> | null = null;
  private observer: MutationObserver | null = null;
  private readonly windowListener: (event: MessageEvent) => void;
  private readonly runtimeListener: (
    message: unknown,
    sender: chrome.runtime.MessageSender,
    sendResponse: (response: ContentResponse) => void,
  ) => boolean | undefined;

  constructor(deps: Partial<SubmissionMonitorDeps> = {}) {
    this.deps = { ...DEFAULT_DEPS, ...deps };
    this.windowListener = (event: MessageEvent) => {
      if (event.source !== window) return;
      void this.handlePageBridgeMessage(event.data);
    };
    this.runtimeListener = (message, _sender, sendResponse) => {
      if (!isContentRequest(message)) return undefined;
      void this.handleManualRequest(message).then(sendResponse);
      return true;
    };
  }

  start(): void {
    if (this.started || typeof window === 'undefined' || typeof document === 'undefined') return;
    this.started = true;
    window.addEventListener('message', this.windowListener);
    try {
      chrome.runtime.onMessage.addListener(this.runtimeListener);
    } catch {
      // Extension context unavailable (for example, during extension reload).
    }

    this.observeUrlChange(true);
    this.urlTimer = setInterval(() => this.observeUrlChange(false), this.deps.urlPollMs);

    const beginObserving = (): void => {
      if (this.observer || !document.documentElement) return;
      this.observer = new MutationObserver(() => this.scheduleDomCheck());
      this.observer.observe(document.documentElement, {
        childList: true,
        subtree: true,
        characterData: true,
      });
      this.scheduleDomCheck();
    };
    if (document.readyState === 'loading') {
      document.addEventListener('DOMContentLoaded', beginObserving, { once: true });
    } else {
      beginObserving();
    }
  }

  stop(): void {
    if (!this.started) return;
    this.started = false;
    window.removeEventListener('message', this.windowListener);
    try {
      chrome.runtime.onMessage.removeListener(this.runtimeListener);
    } catch {
      // Ignore an invalidated extension context.
    }
    this.observer?.disconnect();
    this.observer = null;
    if (this.urlTimer !== null) clearInterval(this.urlTimer);
    this.urlTimer = null;
    if (this.domDebounceTimer !== null) clearTimeout(this.domDebounceTimer);
    this.domDebounceTimer = null;
    for (const id of Array.from(this.candidatePolls.keys())) this.stopCandidatePoll(id);
  }

  private observeUrlChange(initial: boolean): void {
    const pathname = window.location.pathname;
    if (!initial && pathname === this.lastPathname) return;
    this.lastPathname = pathname;
    const location = getProblemLocation(pathname);
    const slug = location?.slug ?? null;
    if (slug === this.currentSlug && !initial) return;
    this.currentSlug = slug;
    this.acceptedMarker = null;
    this.baselineIds = new Set();
    if (slug) void this.establishBaseline(slug);
  }

  private async establishBaseline(slug: string): Promise<void> {
    try {
      const candidates = await this.deps.fetchCandidates(slug, 20);
      if (this.currentSlug !== slug) return;
      for (const candidate of candidates) this.baselineIds.add(candidate.submissionId);
    } catch {
      // Baseline is only a guard for the DOM fallback. Manual/network paths still work,
      // and no error is surfaced for a background lookup the user did not initiate.
    }
  }

  private rememberCompleted(submissionId: string): void {
    const now = this.deps.now();
    this.completed.set(submissionId, now);
    if (this.completed.size > 200) {
      for (const [id, timestamp] of this.completed) {
        if (now - timestamp > 3_600_000 || this.completed.size > 200) this.completed.delete(id);
        if (this.completed.size <= 150) break;
      }
    }
  }

  async handlePageBridgeMessage(data: unknown): Promise<void> {
    if (!isRecord(data) || data.source !== 'smarty-leet-page' || data.version !== 1) return;
    const event = data.event;
    if (!isRecord(event) || typeof event.kind !== 'string') return;

    if (event.kind === 'SUBMISSION_CREATED') {
      const id = event.submissionId;
      const slug = event.problemSlug;
      if (typeof id !== 'string' || !isValidSubmissionId(id)) return;
      if (typeof slug !== 'string' || !isValidLeetCodeSlug(slug)) return;
      this.startCandidatePoll(id, slug);
      return;
    }

    if (event.kind === 'SUBMISSION_STATUS') {
      const id = event.submissionId;
      if (typeof id !== 'string' || !isValidSubmissionId(id)) return;
      const state = typeof event.state === 'string' ? event.state.toUpperCase() : '';
      const statusCode = typeof event.statusCode === 'number' ? event.statusCode : null;
      if (state !== 'SUCCESS') return;
      this.stopCandidatePoll(id);
      if (statusCode !== 10) return; // Wrong Answer, Time Limit Exceeded, etc.
      const slug = this.currentSlug ?? getProblemLocation(window.location.pathname)?.slug ?? null;
      if (!slug) return;
      await this.handleAcceptedCandidate(id, slug, 'page-bridge');
    }
  }

  private startCandidatePoll(submissionId: string, slug: string): void {
    if (this.completed.has(submissionId) || this.inFlight.has(submissionId)) return;
    if (this.candidatePolls.has(submissionId)) return;
    this.candidatePolls.set(submissionId, {
      attempts: 0,
      consecutiveFailures: 0,
      timer: null,
      stopped: false,
    });
    this.scheduleCandidatePoll(submissionId, slug, 0);
  }

  private scheduleCandidatePoll(submissionId: string, slug: string, delayMs: number): void {
    const poll = this.candidatePolls.get(submissionId);
    if (!poll || poll.stopped) return;
    poll.timer = setTimeout(() => {
      void this.runCandidatePoll(submissionId, slug);
    }, delayMs);
  }

  private async runCandidatePoll(submissionId: string, slug: string): Promise<void> {
    const poll = this.candidatePolls.get(submissionId);
    if (!poll || poll.stopped) return;
    poll.attempts += 1;

    try {
      const result = await this.deps.checkStatus(submissionId);
      poll.consecutiveFailures = 0;
      if (poll.stopped) return;
      if (result.final) {
        this.stopCandidatePoll(submissionId);
        if (result.accepted) await this.handleAcceptedCandidate(submissionId, slug, 'status-poll');
        return;
      }
    } catch {
      poll.consecutiveFailures += 1;
    }

    if (poll.attempts >= this.deps.pollMaxAttempts || poll.consecutiveFailures >= 3) {
      this.stopCandidatePoll(submissionId);
      return;
    }
    this.scheduleCandidatePoll(submissionId, slug, this.deps.pollIntervalMs);
  }

  private stopCandidatePoll(submissionId: string): void {
    const poll = this.candidatePolls.get(submissionId);
    if (!poll) return;
    poll.stopped = true;
    if (poll.timer !== null) clearTimeout(poll.timer);
    this.candidatePolls.delete(submissionId);
  }

  /**
   * Fetches and verifies the user's own submission, then reports it to the
   * background worker. Non-accepted, foreign, or signed-out submissions are
   * dropped without creating a failed sync entry.
   */
  async handleAcceptedCandidate(
    submissionId: string,
    slug: string,
    _source: 'page-bridge' | 'status-poll' | 'dom',
    alreadyFetched?: SubmissionPayload,
  ): Promise<void> {
    if (!isValidSubmissionId(submissionId) || !isValidLeetCodeSlug(slug)) return;
    if (this.inFlight.has(submissionId) || this.completed.has(submissionId)) return;
    this.inFlight.add(submissionId);
    try {
      let payload: SubmissionPayload;
      if (alreadyFetched) {
        payload = alreadyFetched;
      } else {
        payload = await this.deps.fetchSubmission(submissionId, { expectedSlug: slug });
      }
      this.baselineIds.add(submissionId);
      await this.deps.sendReport({ type: 'SUBMISSION_ACCEPTED', payload });
      this.rememberCompleted(submissionId);
    } catch (error) {
      const appError = toAppError(error);
      if (
        appError.code === 'NOT_ACCEPTED' ||
        appError.code === 'NO_SESSION' ||
        appError.code === 'USER_MISMATCH' ||
        appError.code === 'INVALID_SUBMISSION_ID'
      ) {
        // These are deliberate rejections, not sync failures.
        if (appError.code === 'NOT_ACCEPTED') this.rememberCompleted(submissionId);
        return;
      }
      if (appError.code === 'INVALID_SLUG') {
        // A submission for a different problem is not this page's submission.
        return;
      }
      const publicError = toPublicError(appError);
      const code: RetrievalErrorCode =
        appError.code === 'CODE_UNAVAILABLE' ? 'CODE_UNAVAILABLE' : 'SUBMISSION_DETAILS_UNAVAILABLE';
      this.baselineIds.add(submissionId);
      await this.deps.sendReport({
        type: 'SUBMISSION_RETRIEVAL_FAILED',
        submissionId,
        problemSlug: slug,
        title: titleFromSlug(slug),
        error: { code, message: redactSecrets(publicError.message) },
      });
      this.rememberCompleted(submissionId);
    } finally {
      this.inFlight.delete(submissionId);
    }
  }

  private scheduleDomCheck(): void {
    if (this.domDebounceTimer !== null) clearTimeout(this.domDebounceTimer);
    this.domDebounceTimer = setTimeout(() => {
      this.domDebounceTimer = null;
      this.runDomCheck();
    }, this.deps.domDebounceMs);
  }

  runDomCheck(): void {
    if (!this.currentSlug) return;
    const marker = readAcceptedMarker(document);
    if (marker === null) {
      // Reset so the next Accepted verdict (even with identical text) triggers a scan.
      this.acceptedMarker = null;
      return;
    }
    if (marker === this.acceptedMarker) return;
    this.acceptedMarker = marker;
    void this.scanForNewAccepted(this.currentSlug);
  }

  /** DOM fallback: asks LeetCode for recent accepted IDs and picks a new one. */
  private async scanForNewAccepted(slug: string): Promise<void> {
    if (this.domScanInFlight || !isValidLeetCodeSlug(slug)) return;
    const now = this.deps.now();
    if (now - this.lastDomScanAt < 2_000) return;
    this.domScanInFlight = true;
    this.lastDomScanAt = now;
    try {
      const candidates = await this.deps.fetchCandidates(slug, 20);
      if (this.currentSlug !== slug) return;
      const candidate: SubmissionCandidate | undefined = candidates.find(
        (item) =>
          !this.baselineIds.has(item.submissionId) &&
          !this.completed.has(item.submissionId) &&
          !this.inFlight.has(item.submissionId),
      );
      if (!candidate) return;
      await this.handleAcceptedCandidate(candidate.submissionId, candidate.problemSlug, 'dom');
    } catch {
      // DOM fallback could not reach LeetCode; the page bridge and manual sync remain available.
    } finally {
      this.domScanInFlight = false;
    }
  }

  private async getRecentCandidatesForManual(problemSlug?: string): Promise<SubmissionCandidate[]> {
    const submissionLocation = getSubmissionLocation(window.location.pathname);
    const slug =
      problemSlug ?? submissionLocation?.slug ?? getProblemLocation(window.location.pathname)?.slug ?? null;
    if (!slug) {
      throw new AppError(
        'NO_ACTIVE_TAB',
        'Open a LeetCode problem or accepted submission page in this tab, then try Manual Sync again.',
      );
    }
    const candidates: SubmissionCandidate[] = [];
    const seen = new Set<string>();
    const add = (candidate: SubmissionCandidate): void => {
      if (!seen.has(candidate.submissionId) && candidate.problemSlug === slug) {
        seen.add(candidate.submissionId);
        candidates.push(candidate);
      }
    };
    if (submissionLocation && submissionLocation.slug === slug) {
      add({
        submissionId: submissionLocation.submissionId,
        problemSlug: submissionLocation.slug,
      });
    }
    try {
      const recent = await this.deps.fetchCandidates(slug, 20);
      for (const candidate of recent) add(candidate);
    } catch (error) {
      if (candidates.length === 0) {
        if (isAppError(error)) throw error;
        throw toAppError(error);
      }
    }
    return candidates.slice(0, 5);
  }

  async handleManualRequest(request: ContentRequest): Promise<ContentResponse> {
    try {
      if (request.type === 'SL_SCAN_LATEST') {
        const candidates = await this.getRecentCandidatesForManual(request.problemSlug);
        if (candidates.length === 0) {
          throw new AppError(
            'NOTHING_TO_RETRY',
            'No accepted submissions were found for this problem on your LeetCode account.',
          );
        }
        return { ok: true, candidates };
      }
      if (request.type === 'SL_FETCH_SUBMISSION') {
        const submission = await this.deps.fetchSubmission(request.submissionId, {
          expectedSlug: request.problemSlug,
        });
        return { ok: true, submission };
      }
      throw new AppError('INVALID_MESSAGE', 'Unsupported content request.');
    } catch (error) {
      return { ok: false, error: toPublicError(error) };
    }
  }
}

export const submissionMonitor = new SubmissionMonitor();
