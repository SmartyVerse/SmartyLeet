import { useMemo, useState } from 'react';
import { AlertCircle, ArrowUpRight, CheckCircle2, Clock3, History, RotateCw, XCircle } from 'lucide-react';
import type { SyncRecord } from '../../types';
import { formatDateTime, formatRelativeTime } from '../../utils/time';
import { PageHeader } from '../../shared/components/PageHeader';
import { Button } from '../../shared/components/Button';
import { DifficultyBadge, UploadStatusBadge } from '../../shared/components/Badge';
import { EmptyState } from '../../shared/components/EmptyState';
import { useToast } from '../../shared/components/Toast';
import { sendRequest } from '../../shared/platform';
import { cn } from '../../utils/cn';
import type { PageProps } from '../types';

type ActivityFilter = 'all' | 'synced' | 'pending' | 'failed';

function matchesFilter(record: SyncRecord, filter: ActivityFilter): boolean {
  if (filter === 'all') return true;
  if (filter === 'synced') return record.status === 'synced';
  if (filter === 'failed') return record.status === 'failed';
  return record.status === 'pending';
}

function statusMeta(record: SyncRecord): {
  label: string;
  icon: typeof CheckCircle2;
  ring: string;
  iconColor: string;
} {
  if (record.status === 'synced') {
    return { label: 'Synced', icon: CheckCircle2, ring: 'bg-success-soft', iconColor: 'text-success' };
  }
  if (record.status === 'failed') {
    return { label: 'Failed', icon: XCircle, ring: 'bg-danger-soft', iconColor: 'text-danger' };
  }
  if (record.error) {
    return { label: 'Retrying', icon: RotateCw, ring: 'bg-warning-soft', iconColor: 'text-warning' };
  }
  return { label: 'Queued', icon: Clock3, ring: 'bg-info-soft', iconColor: 'text-info' };
}

export function ActivityPage({ state, history, historyLoaded, refresh }: PageProps) {
  const { showToast } = useToast();
  const [filter, setFilter] = useState<ActivityFilter>('all');
  const [retryingId, setRetryingId] = useState<string | null>(null);

  const sorted = useMemo(
    () => history.slice().sort((a, b) => b.updatedAt - a.updatedAt || b.createdAt - a.createdAt),
    [history],
  );
  const counts = useMemo(
    () => ({
      all: sorted.length,
      synced: sorted.filter((record) => record.status === 'synced').length,
      pending: sorted.filter((record) => record.status === 'pending').length,
      failed: sorted.filter((record) => record.status === 'failed').length,
    }),
    [sorted],
  );
  const visible = sorted.filter((record) => matchesFilter(record, filter));

  const tabs: Array<{ id: ActivityFilter; label: string; count: number }> = [
    { id: 'all', label: 'All', count: counts.all },
    { id: 'synced', label: 'Synced', count: counts.synced },
    { id: 'pending', label: 'Pending', count: counts.pending },
    { id: 'failed', label: 'Failed', count: counts.failed },
  ];

  const handleRetry = async (submissionId: string): Promise<void> => {
    setRetryingId(submissionId);
    const response = await sendRequest({ type: 'RETRY_JOB', submissionId });
    setRetryingId(null);
    if (response.ok) showToast(response.data.message, 'success');
    else showToast(response.error.message, 'error');
    await refresh();
  };

  return (
    <div className="space-y-5">
      <PageHeader
        title="Activity"
        description="A complete timeline of accepted submissions, upload confirmations, automatic retries and failures."
      />

      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div
          role="tablist"
          aria-label="Filter activity"
          className="inline-flex w-fit flex-wrap gap-1 rounded-xl border border-line bg-surface p-1"
        >
          {tabs.map((tab) => (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={filter === tab.id}
              onClick={() => setFilter(tab.id)}
              className={cn(
                'inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/50',
                filter === tab.id
                  ? 'bg-primary-soft text-primary'
                  : 'text-muted hover:bg-surface-2 hover:text-ink',
              )}
            >
              {tab.label}
              <span className="rounded-full bg-surface-2 px-1.5 text-[10px] tabular-nums text-muted">
                {tab.count}
              </span>
            </button>
          ))}
        </div>
        <p className="text-xs text-muted">
          Queue: {state.queue.pending} pending · {state.queue.retrying} retrying · {state.queue.processing}{' '}
          processing
          {state.lastSyncAttemptAt ? ` · last attempt ${formatRelativeTime(state.lastSyncAttemptAt)}` : ''}
        </p>
      </div>

      {!historyLoaded ? (
        <div className="rounded-2xl border border-line bg-surface py-16 text-center text-sm text-muted shadow-card">
          Loading activity…
        </div>
      ) : sorted.length === 0 ? (
        <EmptyState
          icon={History}
          title="No sync activity yet"
          description="Accepted submissions detected on LeetCode are listed here with their upload result. Nothing is recorded until a submission is accepted."
        />
      ) : visible.length === 0 ? (
        <EmptyState
          icon={History}
          title={`No ${filter} activity`}
          description={
            filter === 'failed'
              ? 'No failed uploads — every recorded submission has synced or is still queued.'
              : 'Try another filter to see the rest of your sync timeline.'
          }
          action={
            <Button size="sm" variant="secondary" onClick={() => setFilter('all')}>
              Show all activity
            </Button>
          }
        />
      ) : (
        <ol className="relative space-y-3 border-l border-line pl-5 sm:pl-6">
          {visible.map((record) => {
            const meta = statusMeta(record);
            const Icon = meta.icon;
            const failed = record.status === 'failed';
            return (
              <li key={record.submissionId} className="relative">
                <span
                  className={cn(
                    'absolute -left-[33px] top-5 flex h-6 w-6 items-center justify-center rounded-full ring-4 ring-canvas sm:-left-[37px]',
                    meta.ring,
                  )}
                >
                  <Icon className={cn('h-3.5 w-3.5', meta.iconColor)} aria-hidden="true" />
                </span>
                <article className="rounded-2xl border border-line bg-surface p-4 shadow-card sm:p-5">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <h2 className="text-sm font-semibold tracking-tight text-ink">{record.title}</h2>
                        <DifficultyBadge difficulty={record.difficulty} />
                        <UploadStatusBadge record={record} />
                      </div>
                      <p className="mt-1 text-xs text-muted">
                        {record.language} · submission #{record.submissionId} ·{' '}
                        {record.source === 'manual' ? 'Manual sync' : 'Automatic'} ·{' '}
                        <span title={formatDateTime(record.updatedAt)}>
                          {formatRelativeTime(record.updatedAt)}
                        </span>
                      </p>
                    </div>
                    <div className="flex shrink-0 flex-wrap gap-2">
                      {record.status === 'synced' && record.github?.url && (
                        <a
                          href={record.github.url}
                          target="_blank"
                          rel="noreferrer noopener"
                          className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-line bg-surface-2 px-3 text-xs font-medium text-ink transition-colors hover:bg-line/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/50"
                        >
                          Solution
                          <ArrowUpRight className="h-3.5 w-3.5 text-muted" aria-hidden="true" />
                        </a>
                      )}
                      {record.status === 'synced' && record.github?.commitUrl && (
                        <a
                          href={record.github.commitUrl}
                          target="_blank"
                          rel="noreferrer noopener"
                          className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-line bg-surface-2 px-3 text-xs font-medium text-ink transition-colors hover:bg-line/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/50"
                        >
                          Commit
                          <ArrowUpRight className="h-3.5 w-3.5 text-muted" aria-hidden="true" />
                        </a>
                      )}
                      {failed && (
                        <Button
                          size="sm"
                          variant="secondary"
                          loading={retryingId === record.submissionId}
                          disabled={retryingId !== null && retryingId !== record.submissionId}
                          onClick={() => void handleRetry(record.submissionId)}
                          icon={<RotateCw className="h-3.5 w-3.5" aria-hidden="true" />}
                        >
                          Retry sync
                        </Button>
                      )}
                    </div>
                  </div>

                  {record.status === 'synced' && record.github && (
                    <dl className="mt-3 grid grid-cols-1 gap-2 rounded-xl border border-line bg-surface-2/40 px-3.5 py-3 text-xs sm:grid-cols-2">
                      <div className="min-w-0">
                        <dt className="text-muted">Uploaded files</dt>
                        <dd
                          className="mt-0.5 truncate font-mono text-[11px] text-ink"
                          title={record.github.files.solution}
                        >
                          {record.github.files.solution}
                        </dd>
                      </div>
                      <div className="min-w-0">
                        <dt className="text-muted">Commit</dt>
                        <dd
                          className="mt-0.5 truncate font-mono text-[11px] text-ink"
                          title={record.github.commitSha}
                        >
                          {record.github.commitSha.slice(0, 12)}
                        </dd>
                      </div>
                    </dl>
                  )}

                  {record.status !== 'synced' && record.error && (
                    <div
                      className={cn(
                        'mt-3 flex items-start gap-2 rounded-xl border px-3.5 py-3 text-xs leading-relaxed',
                        failed
                          ? 'border-danger/25 bg-danger-soft text-ink'
                          : 'border-warning/25 bg-warning-soft text-ink',
                      )}
                    >
                      <AlertCircle
                        className={cn('mt-0.5 h-3.5 w-3.5 shrink-0', failed ? 'text-danger' : 'text-warning')}
                        aria-hidden="true"
                      />
                      <div className="min-w-0">
                        <p className="font-medium">
                          {failed ? 'Upload failed' : 'Last attempt did not finish'}
                        </p>
                        <p className="mt-0.5 break-words">{record.error.message}</p>
                        <p className="mt-1 text-[11px] text-muted">
                          {record.attempts} attempt{record.attempts === 1 ? '' : 's'}
                          {record.error.code ? ` · ${record.error.code}` : ''}
                        </p>
                      </div>
                    </div>
                  )}

                  {record.status === 'pending' && !record.error && (
                    <p className="mt-3 rounded-xl border border-info/20 bg-info-soft px-3.5 py-2.5 text-xs leading-relaxed text-ink">
                      Waiting in the sync queue. SmartyLeet processes jobs in order and retries transient
                      GitHub errors automatically.
                    </p>
                  )}
                </article>
              </li>
            );
          })}
        </ol>
      )}
    </div>
  );
}
