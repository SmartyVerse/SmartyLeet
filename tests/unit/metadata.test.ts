import { describe, expect, it } from 'vitest';
import {
  generateMetadataJson,
  generateReadme,
  leetcodeProblemUrl,
  type MetadataInput,
} from '../../src/utils/metadata';

const input: MetadataInput = {
  title: 'Two Sum',
  slug: 'two-sum',
  difficulty: 'Easy',
  language: 'Python3',
  languageId: 'python3',
  fileName: 'solution.py',
  submissionId: '1234567890',
  submittedAt: '2026-12-29T10:00:00.000Z',
  syncedAt: '2026-12-29T10:00:05.000Z',
  descriptionExcerpt: 'Given an array of integers nums and an integer target, return indices.',
  topics: ['Array', 'Hash Table'],
};

describe('README generation', () => {
  it('includes the problem link, metadata and relative solution link', () => {
    const readme = generateReadme(input);
    expect(readme).toContain('# Two Sum');
    expect(readme).toContain('(https://leetcode.com/problems/two-sum/)');
    expect(readme).toContain('- **Difficulty:** Easy');
    expect(readme).toContain('- **Language:** Python3');
    expect(readme).toContain('[`solution.py`](./solution.py)');
    expect(readme).toContain('- **Submission ID:** 1234567890');
    expect(readme).toContain('> Given an array of integers nums and an integer target, return indices.');
    expect(readme).toContain('`Array` `Hash Table`');
    expect(readme.endsWith('\n')).toBe(true);
  });

  it('escapes markdown and strips raw HTML from titles, excerpts and topics', () => {
    const readme = generateReadme({
      ...input,
      title: 'Two *Sum* <img src=x onerror=alert(1)> [Beta]',
      descriptionExcerpt: '<script>alert("xss")</script><b>Bold</b> &amp; <i>italic</i> text',
      topics: ['<b>Array</b>', '`code`', 'ok'],
    });
    expect(readme).not.toContain('<script');
    expect(readme).not.toMatch(/(?<!\\)<img/);
    expect(readme).not.toContain('<b>');
    expect(readme).toContain('# Two \\*Sum\\* \\<img src=x onerror=alert\\(1\\)\\> \\[Beta\\]');
    expect(readme).toContain('> Bold & italic text');
    expect(readme).toContain('`bArray/b` `code` `ok`');
  });

  it('explains when no description was available', () => {
    const readme = generateReadme({ ...input, descriptionExcerpt: '', topics: [] });
    expect(readme).toContain('No problem description was available');
    expect(readme).not.toContain('## Topics');
  });

  it('never includes tokens or arbitrary URLs from page input', () => {
    const readme = generateReadme({
      ...input,
      descriptionExcerpt: 'Visit https://evil.example/steal and use github_pat_1234567890abcdefghijklmnop',
    });
    expect(readme).not.toContain('<a ');
    expect(readme).not.toContain('github_pat_');
    expect(leetcodeProblemUrl('two-sum')).toBe('https://leetcode.com/problems/two-sum/');
  });
});

describe('metadata.json generation', () => {
  it('produces valid JSON with the expected domain fields', () => {
    const parsed = JSON.parse(generateMetadataJson(input));
    expect(parsed).toMatchObject({
      platform: 'LeetCode',
      problemId: 'leetcode:two-sum',
      title: 'Two Sum',
      slug: 'two-sum',
      difficulty: 'Easy',
      language: 'Python3',
      languageId: 'python3',
      submissionId: '1234567890',
      submissionStatus: 'Accepted',
      leetcodeUrl: 'https://leetcode.com/problems/two-sum/',
      fileName: 'solution.py',
      submittedAt: '2026-12-29T10:00:00.000Z',
      syncedAt: '2026-12-29T10:00:05.000Z',
      topics: ['Array', 'Hash Table'],
    });
    expect(generateMetadataJson(input).endsWith('\n')).toBe(true);
  });

  it('normalizes whitespace and limits topics', () => {
    const parsed = JSON.parse(
      generateMetadataJson({
        ...input,
        title: '  Two\n  Sum  ',
        topics: Array.from({ length: 30 }, (_, index) => `  Topic   ${index}  `),
      }),
    );
    expect(parsed.title).toBe('Two Sum');
    expect(parsed.topics).toHaveLength(20);
    expect(parsed.topics[0]).toBe('Topic 0');
  });
});
