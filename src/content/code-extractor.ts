import { AppError } from '../utils/errors';

/**
 * Returns the submitted source code exactly as LeetCode provided it. Leading
 * and trailing whitespace, newlines and indentation are never modified.
 */
export function extractAcceptedCode(rawCode: unknown): string {
  if (typeof rawCode !== 'string' || rawCode.trim().length === 0) {
    throw new AppError(
      'CODE_UNAVAILABLE',
      'LeetCode accepted this submission, but its source code was empty or unavailable. Nothing was uploaded. Open the submission on LeetCode, reload it, and use Manual Sync.',
    );
  }
  return rawCode;
}
