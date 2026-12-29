import { describe, expect, it } from 'vitest';
import { buildDailyActivity, languageColor, summarizeLanguages } from '../../src/dashboard/components/charts';
import type { SyncRecord } from '../../src/types';

function record(overrides: Partial<SyncRecord>): SyncRecord {
  return {
    submissionId: '1',
    problemSlug: 'two-sum',
    title: 'Two Sum',
    difficulty: 'Easy',
    language: 'Python3',
    languageId: 'python3',
    status: 'synced',
    source: 'auto',
    createdAt: 1_000,
    updatedAt: 1_000,
    syncedAt: 1_000,
    attempts: 0,
    ...overrides,
  };
}

describe('buildDailyActivity', () => {
  const now = new Date(2026, 11, 29, 12, 0, 0).getTime(); // local noon, Dec 29 2026

  it('always returns the requested window with zero-filled days, oldest first', () => {
    const days = buildDailyActivity([], 7, now);
    expect(days).toHaveLength(7);
    expect(days[6].label).toBe('Today');
    expect(days.every((day) => day.synced === 0 && day.failed === 0)).toBe(true);
    const times = days.map((day) => new Date(`${day.key}T12:00:00`).getTime());
    expect(times).toEqual([...times].sort((a, b) => a - b));
  });

  it('buckets synced and failed records by local day and ignores pending or old records', () => {
    const today = new Date(2026, 11, 29, 9, 30, 0).getTime();
    const yesterday = new Date(2026, 11, 28, 23, 59, 0).getTime();
    const tooOld = new Date(2026, 11, 10, 12, 0, 0).getTime();
    const days = buildDailyActivity(
      [
        record({ submissionId: '1', syncedAt: today, updatedAt: today }),
        record({ submissionId: '2', syncedAt: today + 60_000, updatedAt: today + 60_000 }),
        record({ submissionId: '3', status: 'failed', syncedAt: undefined, updatedAt: yesterday }),
        record({ submissionId: '4', status: 'pending', syncedAt: undefined, updatedAt: today }),
        record({ submissionId: '5', status: 'synced', syncedAt: tooOld, updatedAt: tooOld }),
      ],
      7,
      now,
    );
    expect(days[6]).toMatchObject({ synced: 2, failed: 0, label: 'Today' });
    expect(days[5]).toMatchObject({ synced: 0, failed: 1 });
    expect(days.slice(0, 5).every((day) => day.synced === 0 && day.failed === 0)).toBe(true);
  });
});

describe('summarizeLanguages', () => {
  it('aggregates only synced records, counting distinct problems and share', () => {
    const summary = summarizeLanguages([
      record({ submissionId: '1', problemSlug: 'two-sum', language: 'Python3', languageId: 'python3' }),
      record({ submissionId: '2', problemSlug: 'two-sum', language: 'Python3', languageId: 'python3' }),
      record({
        submissionId: '3',
        problemSlug: 'add-two-numbers',
        language: 'Python3',
        languageId: 'python3',
      }),
      record({ submissionId: '4', problemSlug: 'two-sum', language: 'C++', languageId: 'cpp' }),
      record({
        submissionId: '5',
        problemSlug: 'n-queens',
        language: 'Rust',
        languageId: 'rust',
        status: 'failed',
      }),
      record({
        submissionId: '6',
        problemSlug: 'word-ladder',
        language: 'Go',
        languageId: 'go',
        status: 'pending',
      }),
    ]);
    expect(summary).toEqual([
      { language: 'Python3', languageId: 'python3', submissions: 3, problems: 2, share: 75 },
      { language: 'C++', languageId: 'cpp', submissions: 1, problems: 1, share: 25 },
    ]);
  });

  it('returns an empty list for no synced submissions', () => {
    expect(summarizeLanguages([])).toEqual([]);
    expect(summarizeLanguages([record({ status: 'failed' })])).toEqual([]);
  });

  it('cycles colors deterministically', () => {
    expect(languageColor(0)).toBe('bg-indigo-500');
    expect(languageColor(8)).toBe(languageColor(0));
    expect(languageColor(3)).toBe('bg-sky-500');
  });
});
