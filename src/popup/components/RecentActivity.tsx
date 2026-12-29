import { Clock3, Inbox } from 'lucide-react';
import type { SyncRecord } from '../../types';
import { UploadStatusBadge } from '../../shared/components/Badge';
import { EmptyState } from '../../shared/components/EmptyState';
import { formatRelativeTime } from '../../utils/time';

interface RecentActivityProps {
  history: SyncRecord[];
  onViewAll: () => void;
}

export function RecentActivity({ history, onViewAll }: RecentActivityProps) {
  const recent = history
    .slice()
    .sort((a, b) => b.createdAt - a.createdAt)
    .slice(0, 4);

  return (
    <section aria-labelledby="recent-activity-title">
      <div className="mb-2 flex items-center justify-between">
        <h2 id="recent-activity-title" className="text-xs font-semibold uppercase tracking-wider text-muted">
          Recent activity
        </h2>
        <button
          type="button"
          onClick={onViewAll}
          className="rounded-md px-1.5 py-0.5 text-xs font-medium text-primary transition-colors hover:bg-primary-soft focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/50"
        >
          View all
        </button>
      </div>

      {recent.length === 0 ? (
        <EmptyState
          compact
          icon={Inbox}
          title="No sync activity yet"
          description="Connect GitHub, then submit an accepted solution on LeetCode. Accepted uploads will appear here automatically."
        />
      ) : (
        <ul className="divide-y divide-line overflow-hidden rounded-2xl border border-line bg-surface shadow-card">
          {recent.map((record) => (
            <li key={record.submissionId} className="flex items-center gap-3 px-3.5 py-3">
              <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-surface-2 text-muted">
                <Clock3 className="h-4 w-4" aria-hidden="true" />
              </div>
              <div className="min-w-0 flex-1">
                <p className="truncate text-[13px] font-medium leading-5 text-ink" title={record.title}>
                  {record.title}
                </p>
                <p className="truncate text-[11px] leading-4 text-muted">
                  {record.language} · {formatRelativeTime(record.updatedAt)}
                </p>
              </div>
              <UploadStatusBadge record={record} />
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
