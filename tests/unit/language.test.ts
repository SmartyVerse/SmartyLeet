import { describe, expect, it } from 'vitest';
import {
  LANGUAGE_DEFINITIONS,
  SUPPORTED_LANGUAGES,
  resolveLanguage,
  resolveLanguageByExtension,
} from '../../src/utils/language';

describe('language mapping', () => {
  it('supports exactly the 15 documented languages with fixed safe extensions', () => {
    const expected: Array<[string, string, string]> = [
      ['python', 'Python', 'py'],
      ['javascript', 'JavaScript', 'js'],
      ['typescript', 'TypeScript', 'ts'],
      ['java', 'Java', 'java'],
      ['cpp', 'C++', 'cpp'],
      ['c', 'C', 'c'],
      ['csharp', 'C#', 'cs'],
      ['go', 'Go', 'go'],
      ['rust', 'Rust', 'rs'],
      ['kotlin', 'Kotlin', 'kt'],
      ['swift', 'Swift', 'swift'],
      ['php', 'PHP', 'php'],
      ['ruby', 'Ruby', 'rb'],
      ['dart', 'Dart', 'dart'],
      ['sql', 'SQL', 'sql'],
    ];
    expect(LANGUAGE_DEFINITIONS).toHaveLength(expected.length);
    expect(SUPPORTED_LANGUAGES.map((language) => [language.id, language.name, language.extension])).toEqual(
      expected,
    );
  });

  it('maps LeetCode-style ids and verbose names', () => {
    expect(resolveLanguage('python3', 'Python3')).toMatchObject({ id: 'python', extension: 'py' });
    expect(resolveLanguage(undefined, 'Python3')).toMatchObject({ id: 'python' });
    expect(resolveLanguage('cpp', 'C++')).toMatchObject({ id: 'cpp', extension: 'cpp', folderName: 'Cpp' });
    expect(resolveLanguage(undefined, 'C++')).toMatchObject({ id: 'cpp' });
    expect(resolveLanguage('csharp', 'C#')).toMatchObject({
      id: 'csharp',
      extension: 'cs',
      folderName: 'CSharp',
    });
    expect(resolveLanguage(undefined, 'C#')).toMatchObject({ id: 'csharp' });
    expect(resolveLanguage('golang', 'Go')).toMatchObject({ id: 'go', extension: 'go' });
    expect(resolveLanguage(undefined, 'MySQL')).toMatchObject({ id: 'sql', extension: 'sql' });
    expect(resolveLanguage('javascript', 'JavaScript')).toMatchObject({ id: 'javascript', extension: 'js' });
    expect(resolveLanguage('Java', 'Java')).toMatchObject({ id: 'java', extension: 'java' });
  });

  it('keeps C, C++ and C# distinct', () => {
    expect(resolveLanguage('c', 'C')?.extension).toBe('c');
    expect(resolveLanguage('cpp', 'C++')?.extension).toBe('cpp');
    expect(resolveLanguage('csharp', 'C#')?.extension).toBe('cs');
  });

  it('safely rejects unknown or malformed languages', () => {
    expect(resolveLanguage('brainfuck', 'Brainfuck')).toBeNull();
    expect(resolveLanguage('python4', 'Python 4')).toBeNull();
    expect(resolveLanguage('', '')).toBeNull();
    expect(resolveLanguage(null, null)).toBeNull();
    expect(resolveLanguage('python; rm -rf /', 'Python; rm -rf /')).toBeNull();
    expect(resolveLanguage('../../etc/passwd', 'x')).toBeNull();
  });

  it('resolves by extension only for known extensions', () => {
    expect(resolveLanguageByExtension('PY')?.id).toBe('python');
    expect(resolveLanguageByExtension('.py')).toBeNull();
    expect(resolveLanguageByExtension('exe')).toBeNull();
  });
});
