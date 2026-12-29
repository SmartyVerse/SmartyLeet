import type {
  Difficulty,
  DuplicateStrategy,
  FolderStructure,
  ProblemDifficulty,
  Settings,
  SubmissionPayload,
  ThemePreference,
} from '../types';
import { MAX_SOLUTION_BYTES } from '../shared/constants';

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export function isNonEmptyString(value: unknown, maxLength = 10_000): value is string {
  return typeof value === 'string' && value.trim().length > 0 && value.length <= maxLength;
}

export function isValidSubmissionId(value: unknown): value is string {
  // LeetCode IDs have passed the signed 32-bit limit, so accept any positive
  // integer that is exactly representable in JavaScript (LeetCode's GraphQL
  // Int scalar accepts the same range).
  return typeof value === 'string' && /^[1-9]\d{0,19}$/.test(value) && Number.isSafeInteger(Number(value));
}

export function isValidLeetCodeSlug(value: unknown): value is string {
  return (
    typeof value === 'string' &&
    value.length >= 1 &&
    value.length <= 120 &&
    /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(value)
  );
}

export function isValidOwnerName(value: unknown): value is string {
  return typeof value === 'string' && /^[A-Za-z0-9](?:[A-Za-z0-9-]{0,38})$/.test(value);
}

export function isValidRepoName(value: unknown): value is string {
  if (typeof value !== 'string') return false;
  if (value.length < 1 || value.length > 100) return false;
  if (value === '.' || value === '..') return false;
  if (/\.git$/i.test(value)) return false;
  return /^[A-Za-z0-9._-]+$/.test(value);
}

export function isDifficulty(value: unknown): value is Difficulty {
  return value === 'Easy' || value === 'Medium' || value === 'Hard';
}

export function isProblemDifficulty(value: unknown): value is ProblemDifficulty {
  return isDifficulty(value) || value === 'Unknown';
}

export function isValidTokenFormat(value: unknown): value is string {
  return typeof value === 'string' && /^[\x21-\x7E]{20,512}$/.test(value);
}

/** Removes credentials and token-shaped strings from any text before persisting or returning it. */
export function redactSecrets(text: string, secrets: Array<string | null | undefined> = []): string {
  let result = text;
  for (const secret of secrets) {
    if (typeof secret === 'string' && secret.length >= 8) {
      result = result.split(secret).join('[REDACTED]');
    }
  }
  return result
    .replace(/\b(?:ghp|gho|ghu|ghs|ghr)_[A-Za-z0-9]{16,}\b/g, '[REDACTED]')
    .replace(/\bgithub_pat_[A-Za-z0-9_]{16,}\b/g, '[REDACTED]')
    .replace(/\bBearer\s+[A-Za-z0-9._~+/-]{16,}=*/gi, 'Bearer [REDACTED]')
    .replace(/\bBasic\s+[A-Za-z0-9+/=]{16,}/gi, 'Basic [REDACTED]');
}

function parseIsoDate(value: unknown): string | null {
  if (typeof value !== 'string' || value.length > 40) return null;
  const timestamp = Date.parse(value);
  if (!Number.isFinite(timestamp)) return null;
  return new Date(timestamp).toISOString();
}

/**
 * Validates and normalizes an untrusted submission payload arriving from a
 * content script. Only known fields are copied; source code is preserved
 * byte-for-byte.
 */
export function validateSubmissionPayload(input: unknown): SubmissionPayload | null {
  if (!isRecord(input)) return null;
  const {
    submissionId,
    problemSlug,
    title,
    difficulty,
    language,
    languageId,
    code,
    descriptionExcerpt,
    topics,
    submittedAt,
    submissionStatus,
  } = input;

  if (!isValidSubmissionId(submissionId)) return null;
  if (!isValidLeetCodeSlug(problemSlug)) return null;
  if (!isNonEmptyString(title, 300)) return null;
  if (!isProblemDifficulty(difficulty)) return null;
  if (!isNonEmptyString(language, 80)) return null;
  if (!isNonEmptyString(languageId, 80)) return null;
  if (typeof code !== 'string' || code.length > MAX_SOLUTION_BYTES) return null;
  if (typeof descriptionExcerpt !== 'string' || descriptionExcerpt.length > 4000) return null;
  if (!Array.isArray(topics) || topics.length > 30) return null;
  if (!topics.every((topic) => typeof topic === 'string' && topic.length > 0 && topic.length <= 80)) {
    return null;
  }
  const normalizedDate = parseIsoDate(submittedAt);
  if (!normalizedDate) return null;
  if (submissionStatus !== 'Accepted') return null;

  return {
    submissionId,
    problemSlug,
    title: title.replace(/\s+/g, ' ').trim(),
    difficulty,
    language: language.replace(/\s+/g, ' ').trim(),
    languageId: languageId.trim().toLowerCase(),
    code,
    descriptionExcerpt,
    topics: topics.map((topic) => topic.replace(/\s+/g, ' ').trim()),
    submittedAt: normalizedDate,
    submissionStatus: 'Accepted',
  };
}

const SETTING_KEYS: Array<keyof Settings> = [
  'autoSync',
  'notifications',
  'theme',
  'duplicateStrategy',
  'folderStructure',
];

const THEMES: ThemePreference[] = ['system', 'light', 'dark'];
const DUPLICATE_STRATEGIES: DuplicateStrategy[] = ['keep-both', 'overwrite', 'skip'];
const FOLDER_STRUCTURES: FolderStructure[] = ['difficulty', 'language', 'flat'];

/** Returns a validated partial settings patch, or null when any field is invalid. */
export function validateSettingsPatch(input: unknown): Partial<Settings> | null {
  if (!isRecord(input)) return null;
  const keys = Object.keys(input);
  if (keys.length === 0) return null;
  if (keys.some((key) => !SETTING_KEYS.includes(key as keyof Settings))) return null;

  const patch: Partial<Settings> = {};
  if ('autoSync' in input) {
    if (typeof input.autoSync !== 'boolean') return null;
    patch.autoSync = input.autoSync;
  }
  if ('notifications' in input) {
    if (typeof input.notifications !== 'boolean') return null;
    patch.notifications = input.notifications;
  }
  if ('theme' in input) {
    if (!THEMES.includes(input.theme as ThemePreference)) return null;
    patch.theme = input.theme as ThemePreference;
  }
  if ('duplicateStrategy' in input) {
    if (!DUPLICATE_STRATEGIES.includes(input.duplicateStrategy as DuplicateStrategy)) return null;
    patch.duplicateStrategy = input.duplicateStrategy as DuplicateStrategy;
  }
  if ('folderStructure' in input) {
    if (!FOLDER_STRUCTURES.includes(input.folderStructure as FolderStructure)) return null;
    patch.folderStructure = input.folderStructure as FolderStructure;
  }
  return patch;
}

export function validateSettings(input: unknown): Settings | null {
  if (!isRecord(input)) return null;
  const patch = validateSettingsPatch(input);
  if (!patch) return null;
  if (Object.keys(patch).length !== SETTING_KEYS.length) return null;
  return patch as Settings;
}

/** Strips control characters and HTML from a plain-text excerpt as defense in depth. */
export function sanitizeDescriptionExcerpt(input: string, maxLength = 800): string {
  const withoutTags = input
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<[^>]+>/g, ' ');
  const text = decodeBasicEntities(withoutTags);
  // eslint-disable-next-line no-control-regex
  const cleaned = text.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, ' ');
  const collapsed = cleaned.replace(/\s+/g, ' ').trim();
  if (collapsed.length <= maxLength) return collapsed;
  return `${collapsed.slice(0, maxLength - 1).trimEnd()}…`;
}

function decodeBasicEntities(value: string): string {
  return value
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&#x([0-9a-f]+);/gi, (_match, hex: string) => safeCodePoint(Number.parseInt(hex, 16)))
    .replace(/&#(\d+);/g, (_match, dec: string) => safeCodePoint(Number.parseInt(dec, 10)));
}

function safeCodePoint(codePoint: number): string {
  if (!Number.isFinite(codePoint) || codePoint < 0 || codePoint > 0x10ffff) return ' ';
  try {
    return String.fromCodePoint(codePoint);
  } catch {
    return ' ';
  }
}
