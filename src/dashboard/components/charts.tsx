import { useState } from 'react';
import type { SyncRecord } from '../../types';
import { formatDayKey } from '../../utils/time';
import { cn } from '../../utils/cn';

export interface DailyActivity {
  key: string;
  label: string;
  fullLabel: string;
  synced: number;
  failed: number;
}

/** Aggregates history into the last `days` local calendar days (oldest first). */
export function buildDailyActivity(history: SyncRecord[], days = 7, now = Date.now()): DailyActivity[] {
  const buckets = new Map<string, DailyActivity>();
  const today = new Date(now);
  today.setHours(12, 0, 0, 0);
  const weekday = new Intl.DateTimeFormat(undefined, { weekday: 'short' });
  const full = new Intl.DateTimeFormat(undefined, { weekday: 'short', month: 'short', day: 'numeric' });

  for (let offset = days - 1; offset >= 0; offset -= 1) {
    const date = new Date(today);
    date.setDate(today.getDate() - offset);
    const key = formatDayKey(date.getTime());
    buckets.set(key, {
      key,
      label: offset === 0 ? 'Today' : weekday.format(date),
      fullLabel: full.format(date),
      synced: 0,
      failed: 0,
    });
  }

  for (const record of history) {
    const timestamp = record.syncedAt ?? record.updatedAt;
    const key = formatDayKey(timestamp);
    const bucket = buckets.get(key);
    if (!bucket) continue;
    if (record.status === 'synced') bucket.synced += 1;
    else if (record.status === 'failed') bucket.failed += 1;
  }

  return Array.from(buckets.values());
}

interface DailyActivityChartProps {
  history: SyncRecord[];
  now?: number;
}

/** Real 7-day synced vs failed column chart. Days with no data render at zero. */
export function DailyActivityChart({ history, now }: DailyActivityChartProps) {
  // Capture the reference time once per mount so rendering stays pure.
  const [mountedAt] = useState(() => Date.now());
  const referenceNow = now ?? mountedAt;
  const days = buildDailyActivity(history, 7, referenceNow);
  const max = Math.max(1, ...days.map((day) => Math.max(day.synced, day.failed)));
  const totalSynced = days.reduce((sum, day) => sum + day.synced, 0);
  const totalFailed = days.reduce((sum, day) => sum + day.failed, 0);

  return (
    <div>
      <div className="mb-3 flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] text-muted">
        <span className="inline-flex items-center gap-1.5">
          <span className="h-2 w-2 rounded-sm bg-primary" aria-hidden="true" />
          Synced ({totalSynced})
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="h-2 w-2 rounded-sm bg-danger" aria-hidden="true" />
          Failed ({totalFailed})
        </span>
      </div>

      <div
        className="grid h-36 grid-cols-7 items-end gap-2"
        role="img"
        aria-label={`Last 7 days: ${totalSynced} synced and ${totalFailed} failed submissions`}
      >
        {days.map((day) => (
          <div key={day.key} className="flex h-full flex-col items-center justify-end gap-1.5">
            <div className="flex h-full w-full items-end justify-center gap-1">
              <div
                title={`${day.fullLabel}: ${day.synced} synced`}
                className={cn(
                  'w-2.5 rounded-t-md transition-all sm:w-3.5',
                  day.synced > 0 ? 'bg-primary' : 'bg-line',
                )}
                style={{ height: day.synced > 0 ? `${Math.max(8, (day.synced / max) * 100)}%` : '2px' }}
              />
              <div
                title={`${day.fullLabel}: ${day.failed} failed`}
                className={cn(
                  'w-2.5 rounded-t-md transition-all sm:w-3.5',
                  day.failed > 0 ? 'bg-danger' : 'bg-line',
                )}
                style={{ height: day.failed > 0 ? `${Math.max(8, (day.failed / max) * 100)}%` : '2px' }}
              />
            </div>
            <span
              className={cn(
                'truncate text-[10px] font-medium',
                day.key === formatDayKey(referenceNow) ? 'text-primary' : 'text-muted',
              )}
            >
              {day.label}
            </span>
          </div>
        ))}
      </div>
      {totalSynced + totalFailed === 0 && (
        <p className="mt-2 text-center text-[11px] text-muted">
          No sync activity recorded in the last 7 days.
        </p>
      )}
    </div>
  );
}

export interface LanguageSummary {
  language: string;
  languageId: string;
  submissions: number;
  problems: number;
  share: number;
}

/** Aggregates only successfully synced records, so failed/pending jobs do not skew counts. */
export function summarizeLanguages(history: SyncRecord[]): LanguageSummary[] {
  const synced = history.filter((record) => record.status === 'synced');
  const byLanguage = new Map<
    string,
    { language: string; languageId: string; submissions: number; problems: Set<string> }
  >();
  for (const record of synced) {
    const key = record.language || record.languageId || 'Unknown';
    const existing = byLanguage.get(key);
    if (existing) {
      existing.submissions += 1;
      existing.problems.add(record.problemSlug);
    } else {
      byLanguage.set(key, {
        language: record.language || key,
        languageId: record.languageId,
        submissions: 1,
        problems: new Set([record.problemSlug]),
      });
    }
  }
  const total = synced.length;
  return Array.from(byLanguage.values())
    .map((entry) => ({
      language: entry.language,
      languageId: entry.languageId,
      submissions: entry.submissions,
      problems: entry.problems.size,
      share: total === 0 ? 0 : Math.round((entry.submissions / total) * 100),
    }))
    .sort((a, b) => b.submissions - a.submissions || a.language.localeCompare(b.language));
}

const LANGUAGE_COLORS = [
  'bg-indigo-500',
  'bg-emerald-500',
  'bg-amber-500',
  'bg-sky-500',
  'bg-rose-500',
  'bg-violet-500',
  'bg-teal-500',
  'bg-orange-500',
];

export function languageColor(index: number): string {
  return LANGUAGE_COLORS[index % LANGUAGE_COLORS.length];
}
