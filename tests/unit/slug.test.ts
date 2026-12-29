import { describe, expect, it } from 'vitest';
import { resolveLanguage } from '../../src/utils/language';
import {
  buildMetadataPath,
  buildProblemDirectory,
  buildReadmePath,
  buildSolutionPath,
  isSafeRepoPath,
  problemFolderName,
  sanitizeFolderSegment,
  sanitizeSlug,
  solutionFileName,
  toKebabCase,
} from '../../src/utils/slug';

const python = resolveLanguage('python')!;
const cpp = resolveLanguage('cpp')!;

describe('slug and path sanitization', () => {
  it('produces kebab-case slugs', () => {
    expect(toKebabCase('Two Sum')).toBe('two-sum');
    expect(toKebabCase('  Best Time to Buy & Sell Stock!! ')).toBe('best-time-to-buy-sell-stock');
    expect(toKebabCase('Café Déjà Vu')).toBe('cafe-deja-vu');
    expect(sanitizeSlug('///')).toBe('problem');
  });

  it('sanitizes folder segments and strips traversal attempts', () => {
    expect(sanitizeFolderSegment('two-sum')).toBe('Two-Sum');
    expect(sanitizeFolderSegment('Two Sum')).toBe('Two-Sum');
    expect(sanitizeFolderSegment('../../etc/passwd')).toBe('Etc-Passwd');
    expect(sanitizeFolderSegment('..')).toBe('Problem');
    expect(sanitizeFolderSegment('', 'Fallback')).toBe('Fallback');
    expect(problemFolderName('two-sum')).toBe('Two-Sum');
    expect(sanitizeFolderSegment('a'.repeat(200)).length).toBeLessThanOrEqual(100);
  });

  it('builds safe solution file names from fixed extensions', () => {
    expect(solutionFileName(python)).toBe('solution.py');
    expect(solutionFileName(python, 1)).toBe('solution.py');
    expect(solutionFileName(python, 2)).toBe('solution-2.py');
    expect(solutionFileName(cpp, 12)).toBe('solution-12.cpp');
    expect(() => solutionFileName({ extension: '../py' as never })).toThrow();
  });

  it('builds the three folder structures', () => {
    const base = { difficulty: 'Easy' as const, slug: 'two-sum', language: python };
    expect(buildProblemDirectory({ ...base, structure: 'difficulty' })).toBe('Easy/Two-Sum');
    expect(buildProblemDirectory({ ...base, structure: 'language' })).toBe('Python/Easy/Two-Sum');
    expect(buildProblemDirectory({ ...base, structure: 'flat' })).toBe('Two-Sum');
    expect(buildSolutionPath({ ...base, structure: 'difficulty' }, 2)).toBe('Easy/Two-Sum/solution-2.py');
    expect(buildReadmePath('Easy/Two-Sum')).toBe('Easy/Two-Sum/README.md');
    expect(buildMetadataPath('Easy/Two-Sum')).toBe('Easy/Two-Sum/metadata.json');
  });

  it('refuses invalid slugs, difficulties and languages when building directories', () => {
    expect(() =>
      buildProblemDirectory({
        structure: 'difficulty',
        difficulty: 'Easy',
        slug: '../two-sum',
        language: python,
      }),
    ).toThrow();
    expect(() =>
      buildProblemDirectory({
        structure: 'difficulty',
        difficulty: 'Unknown',
        slug: 'two-sum',
        language: python,
      }),
    ).toThrow();
    expect(() =>
      buildProblemDirectory({
        structure: 'language',
        difficulty: 'Easy',
        slug: 'two-sum',
        language: { folderName: '../Python', extension: 'py' },
      }),
    ).toThrow();
  });

  it('validates repository paths against traversal and control characters', () => {
    expect(isSafeRepoPath('Easy/Two-Sum/solution.py')).toBe(true);
    expect(isSafeRepoPath('Easy/Two-Sum/.hidden')).toBe(true);
    expect(isSafeRepoPath('../secret')).toBe(false);
    expect(isSafeRepoPath('Easy/../../secret')).toBe(false);
    expect(isSafeRepoPath('/etc/passwd')).toBe(false);
    expect(isSafeRepoPath('Easy\\Two-Sum\\solution.py')).toBe(false);
    expect(isSafeRepoPath('Easy/Two Sum/solution.py')).toBe(false);
    expect(isSafeRepoPath('Easy//solution.py')).toBe(false);
    expect(isSafeRepoPath('Easy/Two-Sum/')).toBe(false);
    expect(isSafeRepoPath('')).toBe(false);
    expect(isSafeRepoPath('Easy/Two-Sum/solution.py\n')).toBe(false);
    expect(isSafeRepoPath(`Easy/${'a'.repeat(121)}/solution.py`)).toBe(false);
  });
});
