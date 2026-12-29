import type { FolderStructure, ProblemDifficulty } from '../types';
import type { ResolvedLanguage } from './language';
import { isDifficulty, isValidLeetCodeSlug } from './validation';

export function toKebabCase(input: string): string {
  return input
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .replace(/-{2,}/g, '-')
    .slice(0, 80)
    .replace(/-+$/g, '');
}

/**
 * Sanitizes an arbitrary title into a single, safe folder segment. The output
 * can only contain ASCII letters, digits and hyphens.
 */
export function sanitizeFolderSegment(input: string, fallback = 'Problem'): string {
  const parts = input
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .split(/[^A-Za-z0-9]+/)
    .filter(Boolean)
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1));

  const segment = parts.join('-').slice(0, 100).replace(/-+$/g, '');
  return segment.length > 0 ? segment : fallback;
}

/** Deterministic folder name for a LeetCode slug, e.g. "two-sum" -> "Two-Sum". */
export function problemFolderName(slug: string): string {
  const safeSlug = sanitizeSlug(slug);
  return sanitizeFolderSegment(safeSlug, 'Problem');
}

/**
 * Sanitizes an arbitrary slug into the canonical LeetCode-style format.
 * Falls back to "problem" when nothing usable remains.
 */
export function sanitizeSlug(input: string): string {
  const slug = toKebabCase(input);
  return slug.length > 0 ? slug : 'problem';
}

/** Returns a validated slug or null if the value is not already safe. */
export function requireSafeSlug(slug: string): string | null {
  return isValidLeetCodeSlug(slug) ? slug : null;
}

export function normalizeDifficulty(
  difficulty: ProblemDifficulty | string,
): 'Easy' | 'Medium' | 'Hard' | 'Unknown' {
  return isDifficulty(difficulty) ? difficulty : 'Unknown';
}

export function solutionFileName(language: Pick<ResolvedLanguage, 'extension'>, version = 1): string {
  const ext = language.extension;
  if (!/^[a-z]+$/.test(ext)) {
    throw new Error('Invalid language extension');
  }
  if (version === 1) return `solution.${ext}`;
  const safeVersion = Number.isInteger(version) && version > 1 && version <= 999 ? version : 2;
  return `solution-${safeVersion}.${ext}`;
}

export interface ProblemPathInput {
  structure: FolderStructure;
  difficulty: ProblemDifficulty;
  slug: string;
  language: Pick<ResolvedLanguage, 'folderName' | 'extension'>;
}

/**
 * Builds the directory that holds a problem's files. Every segment is
 * generated from a fixed allow-list or sanitized; no user/page path is trusted.
 */
export function buildProblemDirectory(input: ProblemPathInput): string {
  const slug = requireSafeSlug(input.slug);
  if (!slug) throw new Error('Invalid problem slug');
  const difficulty = normalizeDifficulty(input.difficulty);
  if (difficulty === 'Unknown') throw new Error('Invalid difficulty');
  const folder = problemFolderName(slug);

  switch (input.structure) {
    case 'difficulty':
      return `${difficulty}/${folder}`;
    case 'language': {
      if (!/^[A-Za-z]+$/.test(input.language.folderName)) throw new Error('Invalid language folder');
      return `${input.language.folderName}/${difficulty}/${folder}`;
    }
    case 'flat':
      return folder;
    default:
      throw new Error('Invalid folder structure');
  }
}

export function buildSolutionPath(input: ProblemPathInput, version = 1): string {
  return `${buildProblemDirectory(input)}/${solutionFileName(input.language, version)}`;
}

export function buildReadmePath(directory: string): string {
  return `${directory}/README.md`;
}

export function buildMetadataPath(directory: string): string {
  return `${directory}/metadata.json`;
}

/** Guards every outbound GitHub content path against traversal or control characters. */
export function isSafeRepoPath(path: string): boolean {
  if (typeof path !== 'string' || path.length === 0 || path.length > 500) return false;
  if (path.startsWith('/') || path.endsWith('/') || path.includes('\\')) return false;
  for (let index = 0; index < path.length; index += 1) {
    const code = path.charCodeAt(index);
    if (code <= 0x1f || code === 0x7f) return false;
  }
  const segments = path.split('/');
  return segments.every(
    (segment) =>
      segment.length > 0 &&
      segment !== '.' &&
      segment !== '..' &&
      segment.length <= 120 &&
      /^[A-Za-z0-9._-]+$/.test(segment),
  );
}
