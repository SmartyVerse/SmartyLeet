/**
 * Language detection is deliberately lookup-based. File extensions are only
 * ever selected from this fixed whitelist and never derived from page input.
 */
export type SupportedLanguageId =
  | 'python'
  | 'javascript'
  | 'typescript'
  | 'java'
  | 'cpp'
  | 'c'
  | 'csharp'
  | 'go'
  | 'rust'
  | 'kotlin'
  | 'swift'
  | 'php'
  | 'ruby'
  | 'dart'
  | 'sql';

export type SupportedExtension =
  | 'py'
  | 'js'
  | 'ts'
  | 'java'
  | 'cpp'
  | 'c'
  | 'cs'
  | 'go'
  | 'rs'
  | 'kt'
  | 'swift'
  | 'php'
  | 'rb'
  | 'dart'
  | 'sql';

export interface LanguageDefinition {
  id: SupportedLanguageId;
  canonicalName: string;
  /** Safe, slash-free folder segment used by the "language" folder structure. */
  folderName: string;
  extension: SupportedExtension;
  keys: readonly string[];
}

export interface ResolvedLanguage {
  id: SupportedLanguageId;
  canonicalName: string;
  folderName: string;
  extension: SupportedExtension;
}

export const LANGUAGE_DEFINITIONS: readonly LanguageDefinition[] = [
  {
    id: 'python',
    canonicalName: 'Python',
    folderName: 'Python',
    extension: 'py',
    keys: ['python', 'python3', 'python2', 'python 3', 'python 2'],
  },
  {
    id: 'javascript',
    canonicalName: 'JavaScript',
    folderName: 'JavaScript',
    extension: 'js',
    keys: ['javascript', 'js', 'javascript (node.js)', 'node.js', 'node'],
  },
  {
    id: 'typescript',
    canonicalName: 'TypeScript',
    folderName: 'TypeScript',
    extension: 'ts',
    keys: ['typescript', 'ts'],
  },
  {
    id: 'java',
    canonicalName: 'Java',
    folderName: 'Java',
    extension: 'java',
    keys: ['java'],
  },
  {
    id: 'cpp',
    canonicalName: 'C++',
    folderName: 'Cpp',
    extension: 'cpp',
    keys: ['cpp', 'c++', 'cplusplus'],
  },
  {
    id: 'c',
    canonicalName: 'C',
    folderName: 'C',
    extension: 'c',
    keys: ['c'],
  },
  {
    id: 'csharp',
    canonicalName: 'C#',
    folderName: 'CSharp',
    extension: 'cs',
    keys: ['csharp', 'c#', 'c-sharp', 'c sharp'],
  },
  {
    id: 'go',
    canonicalName: 'Go',
    folderName: 'Go',
    extension: 'go',
    keys: ['go', 'golang'],
  },
  {
    id: 'rust',
    canonicalName: 'Rust',
    folderName: 'Rust',
    extension: 'rs',
    keys: ['rust'],
  },
  {
    id: 'kotlin',
    canonicalName: 'Kotlin',
    folderName: 'Kotlin',
    extension: 'kt',
    keys: ['kotlin'],
  },
  {
    id: 'swift',
    canonicalName: 'Swift',
    folderName: 'Swift',
    extension: 'swift',
    keys: ['swift'],
  },
  {
    id: 'php',
    canonicalName: 'PHP',
    folderName: 'PHP',
    extension: 'php',
    keys: ['php'],
  },
  {
    id: 'ruby',
    canonicalName: 'Ruby',
    folderName: 'Ruby',
    extension: 'rb',
    keys: ['ruby'],
  },
  {
    id: 'dart',
    canonicalName: 'Dart',
    folderName: 'Dart',
    extension: 'dart',
    keys: ['dart'],
  },
  {
    id: 'sql',
    canonicalName: 'SQL',
    folderName: 'SQL',
    extension: 'sql',
    keys: ['sql', 'mysql', 'mssql', 'ms sql server', 'oraclesql', 'oracle', 'postgresql', 'postgres'],
  },
] as const;

const LOOKUP: ReadonlyMap<string, ResolvedLanguage> = (() => {
  const map = new Map<string, ResolvedLanguage>();
  for (const definition of LANGUAGE_DEFINITIONS) {
    const resolved: ResolvedLanguage = {
      id: definition.id,
      canonicalName: definition.canonicalName,
      folderName: definition.folderName,
      extension: definition.extension,
    };
    for (const key of definition.keys) {
      map.set(key, resolved);
    }
  }
  return map;
})();

function normalizeLanguageKey(value: string | null | undefined): string {
  if (typeof value !== 'string') return '';
  return value.trim().toLowerCase().replace(/\s+/g, ' ');
}

/**
 * Resolves a language identifier and/or display name (for example LeetCode's
 * `lang.name = "python3"` and `lang.verboseName = "Python3"`) to a safe mapping.
 */
export function resolveLanguage(
  languageId: string | null | undefined,
  languageName?: string | null,
): ResolvedLanguage | null {
  return (
    LOOKUP.get(normalizeLanguageKey(languageId)) ?? LOOKUP.get(normalizeLanguageKey(languageName)) ?? null
  );
}

export function resolveLanguageByExtension(extension: string): ResolvedLanguage | null {
  const target = extension.trim().toLowerCase();
  for (const language of LOOKUP.values()) {
    if (language.extension === target) return language;
  }
  return null;
}

/** Unique language list for informational UI (C and C++ intentionally separate). */
export const SUPPORTED_LANGUAGES: ReadonlyArray<{
  id: SupportedLanguageId;
  name: string;
  extension: SupportedExtension;
}> = LANGUAGE_DEFINITIONS.map((definition) => ({
  id: definition.id,
  name: definition.canonicalName,
  extension: definition.extension,
}));
