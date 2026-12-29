import type { SubmissionCandidate, SubmissionPayload } from '../types';
import { LEETCODE_GRAPHQL_URL } from '../shared/constants';
import { AppError, isAppError, toAppError } from '../utils/errors';
import { isValidLeetCodeSlug, isValidSubmissionId, redactSecrets } from '../utils/validation';
import { extractAcceptedCode } from '../content/code-extractor';
import { buildSubmissionPayload, type RawSubmissionDetails } from '../content/metadata-extractor';

interface GraphQlEnvelope<T> {
  data?: T | null;
  errors?: Array<{ message?: string }>;
}

interface UserStatusData {
  userStatus?: {
    isSignedIn?: boolean | null;
    username?: string | null;
  } | null;
}

interface LegacyUserStatusData {
  globalData?: {
    userStatus?: {
      isSignedIn?: boolean | null;
      username?: string | null;
    } | null;
  } | null;
}

interface SubmissionDetailsData {
  submissionDetails?: RawSubmissionDetails | null;
}

interface RecentAcceptedListData {
  recentAcSubmissionList?: Array<{
    id?: string | number;
    title?: string | null;
    titleSlug?: string | null;
    timestamp?: string | number | null;
  }> | null;
}

interface RecentSubmissionListData {
  recentSubmissionList?: Array<{
    id?: string | number;
    title?: string | null;
    titleSlug?: string | null;
    timestamp?: string | number | null;
    statusDisplay?: string | null;
  }> | null;
}

const FULL_DETAILS_QUERY = `
  query submissionDetails($submissionId: Int!) {
    submissionDetails(submissionId: $submissionId) {
      code
      timestamp
      statusCode
      user { username }
      lang { name verboseName }
      question {
        questionId
        titleSlug
        title
        content
        difficulty
        topicTags { name slug }
      }
    }
  }
`;

const MINIMAL_DETAILS_QUERY = `
  query submissionDetails($submissionId: Int!) {
    submissionDetails(submissionId: $submissionId) {
      code
      timestamp
      statusCode
      user { username }
      lang { name }
      question { questionId titleSlug title difficulty }
    }
  }
`;

// LeetCode moved `userStatus` from `globalData` to the Query root. The old
// `globalData` query now fails with HTTP 400 ("Cannot query field
// \"globalData\" on type \"Query\""), so the root field is the primary query
// and the legacy shape is kept only as a fallback in case the schema is
// rolled back.
const CURRENT_USER_QUERY = `
  query userStatus {
    userStatus {
      isSignedIn
      username
    }
  }
`;

const LEGACY_CURRENT_USER_QUERY = `
  query globalData {
    globalData {
      userStatus {
        isSignedIn
        username
      }
    }
  }
`;

const RECENT_ACCEPTED_QUERY = `
  query recentAcSubmissions($username: String!, $limit: Int!) {
    recentAcSubmissionList(username: $username, limit: $limit) {
      id
      title
      titleSlug
      timestamp
    }
  }
`;

const RECENT_SUBMISSIONS_QUERY = `
  query recentSubmissions($username: String!, $limit: Int!) {
    recentSubmissionList(username: $username, limit: $limit) {
      id
      title
      titleSlug
      timestamp
      statusDisplay
    }
  }
`;

function readCsrfToken(): string {
  if (typeof document === 'undefined') return '';
  const match = /(?:^|;\s*)csrftoken=([^;]+)/.exec(document.cookie);
  if (!match) return '';
  try {
    return decodeURIComponent(match[1]);
  } catch {
    return match[1];
  }
}

/**
 * Extracts a short, human-readable error from a failed GraphQL response body.
 * Non-JSON bodies (for example HTML block pages) are ignored.
 */
async function readGraphQlErrorDetail(response: Response): Promise<string | undefined> {
  try {
    const text = (await response.text()).slice(0, 4000);
    if (!text) return undefined;
    try {
      const parsed = JSON.parse(text) as {
        errors?: Array<{ message?: unknown }>;
        detail?: unknown;
        message?: unknown;
      };
      const message = parsed.errors?.[0]?.message ?? parsed.detail ?? parsed.message;
      if (typeof message === 'string' && message.trim()) {
        return redactSecrets(message.trim()).slice(0, 500);
      }
    } catch {
      // Not JSON; do not surface raw HTML.
    }
  } catch {
    // Reading the error body is best-effort.
  }
  return undefined;
}

const SCHEMA_CHANGED_PATTERN = /cannot query field|unknown argument|unknown field|does not exist/i;

async function leetcodeGraphQl<T>(query: string, variables: Record<string, unknown>): Promise<T> {
  const csrf = readCsrfToken();
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    Accept: 'application/json',
    Referer: 'https://leetcode.com',
  };
  if (csrf) headers['x-csrftoken'] = csrf;

  let response: Response;
  try {
    response = await fetch(LEETCODE_GRAPHQL_URL, {
      method: 'POST',
      credentials: 'include',
      headers,
      body: JSON.stringify({ query, variables }),
    });
  } catch (error) {
    throw new AppError(
      'SUBMISSION_DETAILS_UNAVAILABLE',
      'Could not reach LeetCode to retrieve the submission. Check your connection, then use Manual Sync from an open LeetCode tab.',
      { detail: redactSecrets(error instanceof Error ? error.message : String(error)) },
    );
  }

  if (!response.ok) {
    const detail = await readGraphQlErrorDetail(response);
    const schemaChanged = detail !== undefined && SCHEMA_CHANGED_PATTERN.test(detail);
    const csrfRejected = detail !== undefined && /csrf/i.test(detail);
    throw new AppError(
      'SUBMISSION_DETAILS_UNAVAILABLE',
      schemaChanged
        ? `LeetCode changed its page interface, so the submission could not be retrieved (HTTP ${response.status}). Update SmartyLeet to the latest version and try Manual Sync.`
        : csrfRejected
          ? `LeetCode rejected the request (HTTP ${response.status}). Reload the LeetCode tab and try Manual Sync again.`
          : `LeetCode returned an error while retrieving the submission (HTTP ${response.status}). Open the submission and try Manual Sync.`,
      detail ? { detail } : undefined,
    );
  }

  let envelope: GraphQlEnvelope<T>;
  try {
    envelope = (await response.json()) as GraphQlEnvelope<T>;
  } catch {
    throw new AppError(
      'SUBMISSION_DETAILS_UNAVAILABLE',
      'LeetCode returned an unexpected response. Its page interface may have changed; open the submission and try Manual Sync.',
    );
  }

  const firstError = envelope.errors?.[0]?.message;
  if (!envelope.data || firstError) {
    throw new AppError(
      'SUBMISSION_DETAILS_UNAVAILABLE',
      'LeetCode did not return the requested submission data. Its interface may have changed, or your session may have expired.',
      { detail: firstError ? redactSecrets(firstError) : undefined },
    );
  }
  return envelope.data;
}

export async function fetchCurrentUser(): Promise<{ username: string }> {
  let status: UserStatusData['userStatus'];
  try {
    const data = await leetcodeGraphQl<UserStatusData>(CURRENT_USER_QUERY, {});
    status = data.userStatus;
  } catch (error) {
    // Only fall back to the legacy query when the request itself failed. A
    // successful response that says the visitor is signed out is authoritative.
    try {
      const legacy = await leetcodeGraphQl<LegacyUserStatusData>(LEGACY_CURRENT_USER_QUERY, {});
      status = legacy.globalData?.userStatus;
    } catch {
      throw error;
    }
  }
  if (!status?.isSignedIn || !status.username) {
    throw new AppError(
      'NO_SESSION',
      'Sign in to LeetCode in this browser, open your accepted submission, and try Manual Sync again.',
    );
  }
  return { username: status.username };
}

async function fetchSubmissionDetails(submissionId: string): Promise<RawSubmissionDetails> {
  // LeetCode submission IDs have grown past the signed 32-bit range (they were
  // above 2.2 billion in late 2026). Its GraphQL Int scalar accepts values up
  // to Number.MAX_SAFE_INTEGER, which isValidSubmissionId enforces.
  const numericId = Number(submissionId);
  if (!isValidSubmissionId(submissionId) || !Number.isSafeInteger(numericId)) {
    throw new AppError('INVALID_SUBMISSION_ID', 'The LeetCode submission ID is not valid.');
  }

  let firstError: unknown;
  try {
    const full = await leetcodeGraphQl<SubmissionDetailsData>(FULL_DETAILS_QUERY, {
      submissionId: numericId,
    });
    if (full.submissionDetails) return full.submissionDetails;
  } catch (error) {
    firstError = error;
  }

  try {
    const minimal = await leetcodeGraphQl<SubmissionDetailsData>(MINIMAL_DETAILS_QUERY, {
      submissionId: numericId,
    });
    if (minimal.submissionDetails) return minimal.submissionDetails;
  } catch (error) {
    if (!firstError) firstError = error;
  }

  if (isAppError(firstError)) {
    throw new AppError(
      'SUBMISSION_DETAILS_UNAVAILABLE',
      'LeetCode accepted this submission, but its details could not be retrieved. Open the submission page, reload it, and use Manual Sync.',
      { detail: firstError.detail ?? firstError.message },
    );
  }
  throw new AppError(
    'SUBMISSION_DETAILS_UNAVAILABLE',
    'LeetCode accepted this submission, but its details could not be retrieved. Open the submission page, reload it, and use Manual Sync.',
  );
}

/**
 * Retrieves the signed-in user's own submission, verifies it is Accepted and
 * owned by that user, and returns a validated payload. Nothing is uploaded
 * unless every check succeeds.
 */
export async function fetchSubmissionPayload(
  submissionId: string,
  options: { expectedSlug?: string } = {},
): Promise<SubmissionPayload> {
  if (!isValidSubmissionId(submissionId)) {
    throw new AppError('INVALID_SUBMISSION_ID', 'Enter a numeric LeetCode submission ID.');
  }
  if (options.expectedSlug && !isValidLeetCodeSlug(options.expectedSlug)) {
    throw new AppError('INVALID_SLUG', 'The problem slug is not valid.');
  }
  const user = await fetchCurrentUser();
  const raw = await fetchSubmissionDetails(submissionId);
  // Gatekeeping happens before the code is inspected so non-Accepted or
  // foreign submissions are rejected with an accurate reason.
  if (raw.statusCode !== 10) {
    throw new AppError(
      'NOT_ACCEPTED',
      'This submission is not Accepted. Only Accepted submissions can be synced.',
      { detail: `LeetCode statusCode: ${String(raw.statusCode)}` },
    );
  }
  if (!raw.user?.username) {
    throw new AppError(
      'SUBMISSION_DETAILS_UNAVAILABLE',
      'LeetCode did not identify the owner of this submission, so SmartyLeet cannot verify that it belongs to you.',
    );
  }
  if (raw.user.username !== user.username) {
    throw new AppError(
      'USER_MISMATCH',
      'This submission belongs to a different LeetCode account. SmartyLeet only syncs your own submissions.',
    );
  }
  const code = extractAcceptedCode(raw.code);
  return buildSubmissionPayload(raw, {
    currentUsername: user.username,
    expectedSlug: options.expectedSlug,
    code,
    submissionId,
  });
}

function normalizeTimestamp(value: string | number | null | undefined): number | undefined {
  if (typeof value === 'number' && Number.isFinite(value) && value > 0) {
    return value < 1e12 ? value * 1000 : value;
  }
  if (typeof value === 'string' && value.trim()) {
    const numeric = Number(value);
    if (Number.isFinite(numeric) && numeric > 0) return numeric < 1e12 ? numeric * 1000 : numeric;
    const parsed = Date.parse(value);
    if (Number.isFinite(parsed)) return parsed;
  }
  return undefined;
}

function mapCandidates(
  rows: Array<{
    id?: string | number;
    title?: string | null;
    titleSlug?: string | null;
    timestamp?: string | number | null;
  }>,
  problemSlug?: string,
  limit = 5,
): SubmissionCandidate[] {
  const candidates: SubmissionCandidate[] = [];
  const seen = new Set<string>();
  for (const row of rows) {
    const id = row.id === undefined || row.id === null ? '' : String(row.id);
    const slug = row.titleSlug;
    if (!isValidSubmissionId(id) || !isValidLeetCodeSlug(slug)) continue;
    if (problemSlug && slug !== problemSlug) continue;
    if (seen.has(id)) continue;
    seen.add(id);
    const timestamp = normalizeTimestamp(row.timestamp);
    candidates.push({
      submissionId: id,
      problemSlug: slug,
      ...(typeof row.title === 'string' && row.title ? { title: row.title } : {}),
      ...(timestamp !== undefined ? { timestamp } : {}),
    });
  }
  return candidates
    .sort(
      (a, b) => (b.timestamp ?? 0) - (a.timestamp ?? 0) || Number(b.submissionId) - Number(a.submissionId),
    )
    .slice(0, limit);
}

/** Recent accepted submissions for the signed-in user (optionally for one problem). */
export async function fetchRecentAcceptedCandidates(
  problemSlug?: string,
  limit = 20,
): Promise<SubmissionCandidate[]> {
  if (problemSlug && !isValidLeetCodeSlug(problemSlug)) {
    throw new AppError('INVALID_SLUG', 'The problem slug is not valid.');
  }
  const user = await fetchCurrentUser();
  try {
    const data = await leetcodeGraphQl<RecentAcceptedListData>(RECENT_ACCEPTED_QUERY, {
      username: user.username,
      limit: Math.min(50, Math.max(1, limit)),
    });
    const rows = data.recentAcSubmissionList ?? [];
    return mapCandidates(rows, problemSlug, 5);
  } catch (firstError) {
    try {
      const data = await leetcodeGraphQl<RecentSubmissionListData>(RECENT_SUBMISSIONS_QUERY, {
        username: user.username,
        limit: Math.min(50, Math.max(1, limit)),
      });
      const rows = (data.recentSubmissionList ?? []).filter((row) => row.statusDisplay === 'Accepted');
      return mapCandidates(rows, problemSlug, 5);
    } catch (secondError) {
      const error = isAppError(secondError) ? secondError : toAppError(firstError);
      throw new AppError(
        'SUBMISSION_DETAILS_UNAVAILABLE',
        'Could not read recent accepted submissions from LeetCode. Reload the problem page and try Manual Sync.',
        { detail: error.detail ?? error.message },
      );
    }
  }
}

export interface SubmissionCheckResult {
  final: boolean;
  accepted: boolean;
  statusCode?: number;
  statusMessage?: string;
}

/**
 * Passive status check for a submission the user just created. Used only as a
 * bounded fallback when the page bridge does not report the final verdict.
 */
export async function checkSubmissionStatus(submissionId: string): Promise<SubmissionCheckResult> {
  if (!isValidSubmissionId(submissionId)) {
    throw new AppError('INVALID_SUBMISSION_ID', 'The LeetCode submission ID is not valid.');
  }
  let response: Response;
  try {
    response = await fetch(`https://leetcode.com/submissions/detail/${submissionId}/check/`, {
      method: 'GET',
      credentials: 'include',
      headers: { Accept: 'application/json' },
    });
  } catch (error) {
    throw new AppError('SUBMISSION_DETAILS_UNAVAILABLE', 'Could not check the LeetCode submission status.', {
      detail: error instanceof Error ? error.message : String(error),
    });
  }
  if (!response.ok) {
    throw new AppError(
      'SUBMISSION_DETAILS_UNAVAILABLE',
      `Could not check the LeetCode submission status (HTTP ${response.status}).`,
    );
  }
  let raw: unknown;
  try {
    raw = await response.json();
  } catch {
    throw new AppError('SUBMISSION_DETAILS_UNAVAILABLE', 'LeetCode returned an unexpected status response.');
  }
  return parseSubmissionCheck(raw);
}

export function parseSubmissionCheck(raw: unknown): SubmissionCheckResult {
  if (typeof raw !== 'object' || raw === null) return { final: false, accepted: false };
  const record = raw as Record<string, unknown>;
  const state = typeof record.state === 'string' ? record.state.toUpperCase() : '';
  const statusCode =
    typeof record.status_code === 'number'
      ? record.status_code
      : typeof record.status_code === 'string' && /^\d+$/.test(record.status_code)
        ? Number(record.status_code)
        : undefined;
  const statusMessage = typeof record.status_msg === 'string' ? record.status_msg : undefined;
  const final = state === 'SUCCESS' || (state === '' && statusCode !== undefined);
  return {
    final,
    accepted: final && statusCode === 10,
    statusCode,
    statusMessage,
  };
}
