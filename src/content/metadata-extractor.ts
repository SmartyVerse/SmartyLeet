import type { ProblemDifficulty, SubmissionPayload } from '../types';
import { AppError } from '../utils/errors';
import { isValidLeetCodeSlug, isValidSubmissionId, sanitizeDescriptionExcerpt } from '../utils/validation';

export interface RawSubmissionDetails {
  code?: unknown;
  timestamp?: string | number | null;
  statusCode?: unknown;
  user?: { username?: string | null } | null;
  lang?: { name?: string | null; verboseName?: string | null } | null;
  question?: {
    questionId?: string | null;
    titleSlug?: string | null;
    title?: string | null;
    content?: string | null;
    difficulty?: string | null;
    topicTags?: Array<{ name?: string | null; slug?: string | null }> | null;
  } | null;
}

/** Converts LeetCode's HTML problem statement into a short, plain-text excerpt. */
export function htmlToPlainText(html: string | null | undefined): string {
  if (typeof html !== 'string' || html.trim().length === 0) return '';
  if (typeof DOMParser !== 'undefined') {
    try {
      const parsed = new DOMParser().parseFromString(html, 'text/html');
      for (const node of Array.from(parsed.querySelectorAll('script, style, noscript, template'))) {
        node.remove();
      }
      return (parsed.body.textContent ?? '').replace(/\s+/g, ' ').trim();
    } catch {
      // Fall through to the regex sanitizer.
    }
  }
  // Fallback without DOMParser: block-level tags become spaces, inline tags are
  // removed so wording such as "<code>target</code>." is not split apart.
  const withoutScripts = html
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<\/?(?:p|div|br|li|ul|ol|pre|blockquote|h[1-6]|tr|table|section|hr)\b[^>]*>/gi, ' ')
    .replace(/<[^>]+>/g, '');
  return sanitizeDescriptionExcerpt(withoutScripts, 4000);
}

export function parseSubmittedAt(timestamp: string | number | null | undefined): string | null {
  if (typeof timestamp === 'number' && Number.isFinite(timestamp) && timestamp > 0) {
    const ms = timestamp < 1e12 ? timestamp * 1000 : timestamp;
    const date = new Date(ms);
    return Number.isNaN(date.getTime()) ? null : date.toISOString();
  }
  if (typeof timestamp === 'string' && timestamp.trim()) {
    const numeric = Number(timestamp);
    if (Number.isFinite(numeric) && numeric > 0) {
      const ms = numeric < 1e12 ? numeric * 1000 : numeric;
      const date = new Date(ms);
      return Number.isNaN(date.getTime()) ? null : date.toISOString();
    }
    const parsed = Date.parse(timestamp);
    return Number.isFinite(parsed) ? new Date(parsed).toISOString() : null;
  }
  return null;
}

export function parseDifficulty(value: string | null | undefined): ProblemDifficulty | null {
  if (value === 'Easy' || value === 'Medium' || value === 'Hard') return value;
  return null;
}

/**
 * Builds a validated payload from `submissionDetails`. Enforces three gates:
 * statusCode 10 (Accepted), ownership by the signed-in user, and a matching
 * problem slug. Source code is passed through untouched.
 */
export function buildSubmissionPayload(
  raw: RawSubmissionDetails,
  options: { currentUsername: string; expectedSlug?: string; code: string; submissionId: string },
): SubmissionPayload {
  if (!isValidSubmissionId(options.submissionId)) {
    throw new AppError('INVALID_SUBMISSION_ID', 'The LeetCode submission ID is not valid.');
  }
  if (raw.statusCode !== 10) {
    throw new AppError(
      'NOT_ACCEPTED',
      'This submission is not Accepted. Only Accepted submissions can be synced.',
      { detail: `LeetCode statusCode: ${String(raw.statusCode)}` },
    );
  }

  const owner = raw.user?.username;
  if (!owner) {
    throw new AppError(
      'SUBMISSION_DETAILS_UNAVAILABLE',
      'LeetCode did not identify the owner of this submission, so SmartyLeet cannot verify that it belongs to you.',
    );
  }
  if (owner !== options.currentUsername) {
    throw new AppError(
      'USER_MISMATCH',
      'This submission belongs to a different LeetCode account. SmartyLeet only syncs your own submissions.',
    );
  }

  const question = raw.question;
  const slug = question?.titleSlug;
  if (!isValidLeetCodeSlug(slug)) {
    throw new AppError('INVALID_SLUG', 'LeetCode did not return a valid problem slug for this submission.');
  }
  if (options.expectedSlug && slug !== options.expectedSlug) {
    throw new AppError(
      'INVALID_SLUG',
      'This submission belongs to a different problem than the one open in the active tab.',
    );
  }

  const title = typeof question?.title === 'string' ? question.title.replace(/\s+/g, ' ').trim() : '';
  if (!title) {
    throw new AppError('INVALID_METADATA', 'LeetCode did not return a problem title for this submission.');
  }

  const difficulty = parseDifficulty(question?.difficulty);
  if (!difficulty) {
    throw new AppError('INVALID_METADATA', 'LeetCode did not return a valid difficulty for this problem.');
  }

  const languageId = typeof raw.lang?.name === 'string' ? raw.lang.name.trim().toLowerCase() : '';
  const languageName =
    typeof raw.lang?.verboseName === 'string' && raw.lang.verboseName.trim()
      ? raw.lang.verboseName.trim()
      : typeof raw.lang?.name === 'string'
        ? raw.lang.name.trim()
        : '';
  if (!languageId || !languageName) {
    throw new AppError(
      'INVALID_METADATA',
      'LeetCode did not return the programming language for this submission.',
    );
  }

  const submittedAt = parseSubmittedAt(raw.timestamp);
  if (!submittedAt) {
    throw new AppError('INVALID_METADATA', 'LeetCode did not return a valid submission timestamp.');
  }

  const descriptionExcerpt = sanitizeDescriptionExcerpt(htmlToPlainText(question?.content), 600);
  const topics: string[] = [];
  if (Array.isArray(question?.topicTags)) {
    for (const tag of question.topicTags) {
      if (typeof tag?.name === 'string') {
        const name = tag.name.replace(/\s+/g, ' ').trim();
        if (name && name.length <= 80 && !topics.includes(name)) topics.push(name);
      }
    }
  }

  return {
    submissionId: options.submissionId,
    problemSlug: slug,
    title,
    difficulty,
    language: languageName,
    languageId,
    code: options.code,
    descriptionExcerpt,
    topics: topics.slice(0, 20),
    submittedAt,
    submissionStatus: 'Accepted',
  };
}
