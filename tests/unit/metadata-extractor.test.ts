import { describe, expect, it } from 'vitest';
import {
  buildSubmissionPayload,
  htmlToPlainText,
  parseDifficulty,
  parseSubmittedAt,
  type RawSubmissionDetails,
} from '../../src/content/metadata-extractor';

function rawDetails(overrides: Partial<RawSubmissionDetails> = {}): RawSubmissionDetails {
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
      content:
        '<p>Given an array of integers <code>nums</code> and an integer <code>target</code>.</p><script>alert(1)</script>',
      difficulty: 'Easy',
      topicTags: [{ name: 'Array' }, { name: 'Hash Table' }],
    },
    ...overrides,
  };
}

describe('buildSubmissionPayload', () => {
  const baseOptions = {
    currentUsername: 'alice',
    expectedSlug: 'two-sum',
    code: 'class Solution:\n    def twoSum(self, nums, target):\n        return [0, 1]\n',
    submissionId: '123456',
  };

  it('builds a normalized Accepted payload and preserves source code exactly', () => {
    const payload = buildSubmissionPayload(rawDetails(), baseOptions);
    expect(payload).toEqual({
      submissionId: '123456',
      problemSlug: 'two-sum',
      title: 'Two Sum',
      difficulty: 'Easy',
      language: 'Python3',
      languageId: 'python3',
      code: baseOptions.code,
      descriptionExcerpt: 'Given an array of integers nums and an integer target.',
      topics: ['Array', 'Hash Table'],
      submittedAt: new Date(1_798_000_000_000).toISOString(),
      submissionStatus: 'Accepted',
    });
  });

  it('rejects anything that is not statusCode 10 at the source', () => {
    for (const statusCode of [11, 12, '10 ', null, undefined]) {
      expect(() => buildSubmissionPayload(rawDetails({ statusCode }), baseOptions)).toThrowError(
        expect.objectContaining({ code: 'NOT_ACCEPTED' }),
      );
    }
  });

  it('rejects submissions owned by another user or with no owner', () => {
    expect(() => buildSubmissionPayload(rawDetails({ user: { username: 'bob' } }), baseOptions)).toThrowError(
      expect.objectContaining({ code: 'USER_MISMATCH' }),
    );
    expect(() => buildSubmissionPayload(rawDetails({ user: null }), baseOptions)).toThrowError(
      expect.objectContaining({ code: 'SUBMISSION_DETAILS_UNAVAILABLE' }),
    );
  });

  it('rejects a problem that does not match the open page', () => {
    expect(() =>
      buildSubmissionPayload(rawDetails(), { ...baseOptions, expectedSlug: 'add-two-numbers' }),
    ).toThrowError(expect.objectContaining({ code: 'INVALID_SLUG' }));
    expect(() =>
      buildSubmissionPayload(
        rawDetails({ question: { ...rawDetails().question, titleSlug: '../etc' } }),
        baseOptions,
      ),
    ).toThrowError(expect.objectContaining({ code: 'INVALID_SLUG' }));
  });

  it('rejects incomplete metadata instead of inventing defaults', () => {
    const missingTitle = rawDetails();
    missingTitle.question = { ...missingTitle.question, title: '  ' };
    expect(() => buildSubmissionPayload(missingTitle, baseOptions)).toThrowError(
      expect.objectContaining({ code: 'INVALID_METADATA' }),
    );
    const missingDifficulty = rawDetails();
    missingDifficulty.question = { ...missingDifficulty.question, difficulty: 'Trivial' };
    expect(() => buildSubmissionPayload(missingDifficulty, baseOptions)).toThrowError(
      expect.objectContaining({ code: 'INVALID_METADATA' }),
    );
    expect(() => buildSubmissionPayload(rawDetails({ lang: null }), baseOptions)).toThrowError(
      expect.objectContaining({ code: 'INVALID_METADATA' }),
    );
    expect(() => buildSubmissionPayload(rawDetails({ timestamp: null }), baseOptions)).toThrowError(
      expect.objectContaining({ code: 'INVALID_METADATA' }),
    );
    expect(() => buildSubmissionPayload(rawDetails(), { ...baseOptions, submissionId: 'abc' })).toThrowError(
      expect.objectContaining({ code: 'INVALID_SUBMISSION_ID' }),
    );
  });

  it('does not require the language to be supported here; that gate lives in the sync engine', () => {
    const payload = buildSubmissionPayload(
      rawDetails({ lang: { name: 'brainfuck', verboseName: 'Brainfuck' } }),
      baseOptions,
    );
    expect(payload.languageId).toBe('brainfuck');
    expect(payload.language).toBe('Brainfuck');
  });
});

describe('metadata parsing helpers', () => {
  it('parses difficulties strictly', () => {
    expect(parseDifficulty('Easy')).toBe('Easy');
    expect(parseDifficulty('Medium')).toBe('Medium');
    expect(parseDifficulty('Hard')).toBe('Hard');
    expect(parseDifficulty('easy')).toBeNull();
    expect(parseDifficulty(null)).toBeNull();
  });

  it('parses second, millisecond, numeric-string and ISO timestamps', () => {
    expect(parseSubmittedAt(1_798_000_000)).toBe(new Date(1_798_000_000_000).toISOString());
    expect(parseSubmittedAt(1_798_000_000_123)).toBe(new Date(1_798_000_000_123).toISOString());
    expect(parseSubmittedAt('1798000000')).toBe(new Date(1_798_000_000_000).toISOString());
    expect(parseSubmittedAt('2026-12-29T10:00:00Z')).toBe('2026-12-29T10:00:00.000Z');
    expect(parseSubmittedAt(null)).toBeNull();
    expect(parseSubmittedAt('')).toBeNull();
    expect(parseSubmittedAt('not-a-date')).toBeNull();
    expect(parseSubmittedAt(0)).toBeNull();
  });

  it('converts problem HTML to plain text without scripts or styles', () => {
    expect(
      htmlToPlainText(
        '<div><p>Hello&nbsp;<b>world</b></p><script>alert(1)</script><style>p{color:red}</style></div>',
      ),
    ).toBe('Hello world');
    expect(htmlToPlainText(null)).toBe('');
  });
});
