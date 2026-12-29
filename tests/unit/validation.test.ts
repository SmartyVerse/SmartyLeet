import { describe, expect, it } from 'vitest';
import type { SubmissionPayload } from '../../src/types';
import {
  isValidLeetCodeSlug,
  isValidOwnerName,
  isValidRepoName,
  isValidSubmissionId,
  isValidTokenFormat,
  redactSecrets,
  sanitizeDescriptionExcerpt,
  validateSettings,
  validateSettingsPatch,
  validateSubmissionPayload,
} from '../../src/utils/validation';

const validPayload: SubmissionPayload = {
  submissionId: '1234567890',
  problemSlug: 'two-sum',
  title: '  Two   Sum  ',
  difficulty: 'Easy',
  language: 'Python3',
  languageId: 'Python3',
  code: 'class Solution:\n    def twoSum(self, nums, target):\n        return [0, 1]\n',
  descriptionExcerpt: 'Given an array of integers.',
  topics: ['Array', 'Hash Table'],
  submittedAt: '2026-12-29T10:00:00Z',
  submissionStatus: 'Accepted',
};

describe('identifier validators', () => {
  it('validates submission IDs strictly', () => {
    expect(isValidSubmissionId('1')).toBe(true);
    expect(isValidSubmissionId('1234567890123')).toBe(true);
    // LeetCode IDs now exceed the signed 32-bit range (2,147,483,647).
    expect(isValidSubmissionId('2147483648')).toBe(true);
    expect(isValidSubmissionId('2221509021')).toBe(true);
    expect(isValidSubmissionId(String(Number.MAX_SAFE_INTEGER))).toBe(true);
    expect(isValidSubmissionId(String(Number.MAX_SAFE_INTEGER + 1))).toBe(false);
    expect(isValidSubmissionId('99999999999999999999')).toBe(false);
    expect(isValidSubmissionId('0')).toBe(false);
    expect(isValidSubmissionId('0123')).toBe(false);
    expect(isValidSubmissionId('-5')).toBe(false);
    expect(isValidSubmissionId(123 as unknown as string)).toBe(false);
    expect(isValidSubmissionId('12a')).toBe(false);
    expect(isValidSubmissionId('1'.repeat(21))).toBe(false);
  });

  it('validates slugs, owners, repos and token format', () => {
    expect(isValidLeetCodeSlug('two-sum')).toBe(true);
    expect(isValidLeetCodeSlug('3sum')).toBe(true);
    expect(isValidLeetCodeSlug('Two-Sum')).toBe(false);
    expect(isValidLeetCodeSlug('two--sum')).toBe(false);
    expect(isValidLeetCodeSlug('-two')).toBe(false);
    expect(isValidLeetCodeSlug('../two')).toBe(false);

    expect(isValidOwnerName('SmartyVerse')).toBe(true);
    expect(isValidOwnerName('smart-verse')).toBe(true);
    expect(isValidOwnerName('-bad')).toBe(false);
    expect(isValidOwnerName('bad/name')).toBe(false);

    expect(isValidRepoName('SmartyLeet')).toBe(true);
    expect(isValidRepoName('leetcode.solutions-2')).toBe(true);
    expect(isValidRepoName('..')).toBe(false);
    expect(isValidRepoName('repo.git')).toBe(false);
    expect(isValidRepoName('bad name')).toBe(false);
    expect(isValidRepoName('a/b')).toBe(false);

    expect(isValidTokenFormat('github_pat_1234567890abcdefghij')).toBe(true);
    expect(isValidTokenFormat('short')).toBe(false);
    expect(isValidTokenFormat('has spaces in the token value')).toBe(false);
    expect(isValidTokenFormat('line1\nline2')).toBe(false);
  });
});

describe('secret redaction', () => {
  it('removes explicit secrets and token-shaped strings', () => {
    const token = 'github_pat_11ABCDEFG0123456789_secretvalue';
    expect(redactSecrets(`Rejected ${token} by GitHub`, [token])).toBe('Rejected [REDACTED] by GitHub');
    expect(redactSecrets('Authorization: Bearer abcdefghijklmnopqrstuvwxyz123456')).toBe(
      'Authorization: Bearer [REDACTED]',
    );
    expect(redactSecrets('classic ghp_abcdefghijklmnopqrstuvwxyz0123456789')).toContain('[REDACTED]');
    expect(redactSecrets('github_pat_abcdefghijklmnopqrstuvwxyz')).toBe('[REDACTED]');
    expect(redactSecrets('no secrets here')).toBe('no secrets here');
  });
});

describe('submission payload validation', () => {
  it('normalizes a valid Accepted payload and preserves source code byte-for-byte', () => {
    const code = '\n\tclass Solution {\r\n  // naïve 🚀\n}\n\n';
    const result = validateSubmissionPayload({ ...validPayload, code, languageId: 'Python3' });
    expect(result).not.toBeNull();
    expect(result?.code).toBe(code);
    expect(result?.title).toBe('Two Sum');
    expect(result?.languageId).toBe('python3');
    expect(result?.submissionStatus).toBe('Accepted');
  });

  it('rejects anything that is not a confirmed Accepted payload', () => {
    expect(validateSubmissionPayload({ ...validPayload, submissionStatus: 'Wrong Answer' })).toBeNull();
    expect(validateSubmissionPayload({ ...validPayload, submissionStatus: 'Accepted ' })).toBeNull();
    expect(validateSubmissionPayload(null)).toBeNull();
    expect(validateSubmissionPayload('payload')).toBeNull();
    expect(validateSubmissionPayload({ ...validPayload, extra: 'field' })).not.toHaveProperty('extra');
  });

  it('rejects malformed fields', () => {
    expect(validateSubmissionPayload({ ...validPayload, submissionId: 'abc' })).toBeNull();
    expect(validateSubmissionPayload({ ...validPayload, problemSlug: '../two-sum' })).toBeNull();
    expect(validateSubmissionPayload({ ...validPayload, title: '   ' })).toBeNull();
    expect(validateSubmissionPayload({ ...validPayload, difficulty: 'Extreme' })).toBeNull();
    expect(validateSubmissionPayload({ ...validPayload, language: '' })).toBeNull();
    expect(validateSubmissionPayload({ ...validPayload, code: 42 })).toBeNull();
    expect(validateSubmissionPayload({ ...validPayload, code: 'x'.repeat(512_001) })).toBeNull();
    expect(validateSubmissionPayload({ ...validPayload, submittedAt: 'not-a-date' })).toBeNull();
    expect(validateSubmissionPayload({ ...validPayload, topics: ['ok', 5] })).toBeNull();
    expect(validateSubmissionPayload({ ...validPayload, descriptionExcerpt: 'x'.repeat(4001) })).toBeNull();
  });
});

describe('settings validation', () => {
  it('accepts partial patches with known keys and valid values', () => {
    expect(validateSettingsPatch({ autoSync: false })).toEqual({ autoSync: false });
    expect(validateSettingsPatch({ theme: 'dark', duplicateStrategy: 'overwrite' })).toEqual({
      theme: 'dark',
      duplicateStrategy: 'overwrite',
    });
  });

  it('rejects unknown keys, empty patches and invalid values', () => {
    expect(validateSettingsPatch({})).toBeNull();
    expect(validateSettingsPatch({ autoSync: 'yes' })).toBeNull();
    expect(validateSettingsPatch({ theme: 'midnight' })).toBeNull();
    expect(validateSettingsPatch({ duplicateStrategy: 'merge' })).toBeNull();
    expect(validateSettingsPatch({ folderStructure: 'nested' })).toBeNull();
    expect(validateSettingsPatch({ autoSync: true, injected: 'x' })).toBeNull();
    expect(validateSettingsPatch(null)).toBeNull();
  });

  it('requires every field for a complete settings object', () => {
    expect(validateSettings({ autoSync: true })).toBeNull();
    const full = {
      autoSync: true,
      notifications: false,
      theme: 'system',
      duplicateStrategy: 'keep-both',
      folderStructure: 'difficulty',
    };
    expect(validateSettings(full)).toEqual(full);
  });
});

describe('description excerpt sanitization', () => {
  it('strips scripts, styles, tags and control characters', () => {
    const dirty =
      '<script>alert(1)</script><style>body{}</style>Hello&nbsp;<b>world</b> &amp; &#x1F600;\u0000\u0007!';
    expect(sanitizeDescriptionExcerpt(dirty)).toBe('Hello world & 😀 !');
  });

  it('truncates long text with an ellipsis', () => {
    const result = sanitizeDescriptionExcerpt('a'.repeat(100), 20);
    expect(result).toHaveLength(20);
    expect(result.endsWith('…')).toBe(true);
  });
});
