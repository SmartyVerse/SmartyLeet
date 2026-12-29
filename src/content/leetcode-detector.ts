import { isValidLeetCodeSlug, isValidSubmissionId } from '../utils/validation';

export interface ProblemLocation {
  slug: string;
}

export interface SubmissionLocation extends ProblemLocation {
  submissionId: string;
}

/** Reads the problem slug from a LeetCode problem URL path. */
export function getProblemLocation(pathname: string): ProblemLocation | null {
  const match = /^\/problems\/([a-z0-9]+(?:-[a-z0-9]+)*)(?:\/|$)/.exec(pathname);
  if (!match || !isValidLeetCodeSlug(match[1])) return null;
  return { slug: match[1] };
}

/** Reads both slug and submission ID when the tab shows a submission result URL. */
export function getSubmissionLocation(pathname: string): SubmissionLocation | null {
  const match = /^\/problems\/([a-z0-9]+(?:-[a-z0-9]+)*)\/submissions\/([1-9]\d*)\/?$/.exec(pathname);
  if (!match) return null;
  if (!isValidLeetCodeSlug(match[1]) || !isValidSubmissionId(match[2])) return null;
  return { slug: match[1], submissionId: match[2] };
}

/**
 * LeetCode exposes `data-e2e-locator="submission-result"` for the submission
 * verdict panel. We only look at locator-tagged submission-result nodes and
 * require the verdict text to start with "Accepted"; test-run output and
 * unrelated page text are never treated as accepted submissions.
 */
export const ACCEPTED_RESULT_SELECTOR = '[data-e2e-locator^="submission-result"]';

export function isAcceptedResultText(text: string): boolean {
  const normalized = text.replace(/\s+/g, ' ').trim();
  return /^Accepted(?:\s|$)/.test(normalized) && !/^Accepted\s*\d*\s*\/\s*\d+/.test(normalized);
}

export function detectAcceptedInDom(doc: Document): boolean {
  const nodes = doc.querySelectorAll(ACCEPTED_RESULT_SELECTOR);
  for (const node of Array.from(nodes)) {
    if (isAcceptedResultText(node.textContent ?? '')) return true;
  }
  return false;
}
