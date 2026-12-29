import { useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  ArrowUpRight,
  CheckCircle2,
  CircleAlert,
  Clock3,
  ExternalLink,
  Inbox,
  Layers3,
  RefreshCw,
  TrendingUp,
} from 'lucide-react';
import { GitHubIcon } from '../../shared/components/icons';
import { PageHeader } from '../../shared/components/PageHeader';
import { Card, CardContent, CardHeader } from '../../shared/components/Card';
import { StatCard } from '../../shared/components/StatCard';
import { Button } from '../../shared/components/Button';
import { DifficultyBadge, UploadStatusBadge } from '../../shared/components/Badge';
import { EmptyState } from '../../shared/components/EmptyState';
import { useToast } from '../../shared/components/Toast';
import { sendRequest } from '../../shared/platform';
import { formatRelativeTime } from '../../utils/time';
import { DailyActivityChart, languageColor, summarizeLanguages } from '../components/charts';
import type { PageProps } from '../types';
import type { RouteId } from '../routes';

interface OverviewPageProps extends PageProps {
  onNavigate: (route: RouteId) => void;
}

export function OverviewPage({
  state,
  history,
  historyLoaded,
  applyState,
  refresh,
  onNavigate,
}: OverviewPageProps) {
  const { stats, github, queue, settings } = state;
  const { showToast } = useToast();
  const [syncing, setSyncing] = useState(false);
  const languages = summarizeLanguages(history).slice(0, 5);
  const recent = history
    .slice()
    .sort((a, b) => b.createdAt - a.createdAt)
    .slice(0, 6);
  const activeJobs = queue.pending + queue.retrying + queue.processing;

  const handleSyncNow = async (): Promise<void> => {
    setSyncing(true);
    const response = await sendRequest({ type: 'SYNC_NOW' });
    if (response.ok) {
      applyState(response.data.state);
      showToast(response.data.message, 'success');
    } else {
      showToast(response.error.message, 'error');
    }
    await refresh();
    setSyncing(false);
  };

  const setup = github.needsReauth
    ? {
        tone: 'warning' as const,
        message:
          'GitHub rejected the stored token. Reconnect with a fresh fine-grained token to resume syncing queued submissions.',
        action: 'Reconnect GitHub',
      }
    : !github.connected
      ? {
          tone: 'info' as const,
          message:
            'Connect GitHub and select a dedicated repository. After that, every accepted LeetCode submission syncs automatically.',
          action: 'Connect GitHub',
        }
      : !github.repo
        ? {
            tone: 'warning' as const,
            message:
              'Your GitHub account is connected. Choose or create the repository that should receive your solutions.',
            action: 'Choose repository',
          }
        : null;

  return (
    <div className="space-y-6">
      <PageHeader
        title="Overview"
        description="A live picture of your accepted LeetCode submissions and their GitHub uploads."
        actions={
          <>
            {github.repo && (
              <a
                href={github.repo.htmlUrl}
                target="_blank"
                rel="noreferrer noopener"
                className="inline-flex h-10 items-center gap-2 rounded-xl border border-line bg-surface px-4 text-sm font-medium text-ink transition-colors hover:bg-surface-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/50"
              >
                <GitHubIcon className="h-4 w-4" aria-hidden="true" />
                <span className="max-w-[180px] truncate">{github.repo.fullName}</span>
                <ExternalLink className="h-3.5 w-3.5 text-muted" aria-hidden="true" />
              </a>
            )}
            <Button
              loading={syncing}
              onClick={() => void handleSyncNow()}
              icon={<RefreshCw className="h-4 w-4" aria-hidden="true" />}
            >
              Sync Now
            </Button>
          </>
        }
      />

      {setup && (
        <div
          role="status"
          className={
            setup.tone === 'warning'
              ? 'flex flex-col gap-3 rounded-2xl border border-warning/30 bg-warning-soft p-4 sm:flex-row sm:items-center sm:justify-between'
              : 'flex flex-col gap-3 rounded-2xl border border-info/25 bg-info-soft p-4 sm:flex-row sm:items-center sm:justify-between'
          }
        >
          <div className="flex items-start gap-2.5">
            <AlertTriangle
              className={
                setup.tone === 'warning'
                  ? 'mt-0.5 h-4 w-4 shrink-0 text-warning'
                  : 'mt-0.5 h-4 w-4 shrink-0 text-info'
              }
              aria-hidden="true"
            />
            <p className="text-sm leading-relaxed text-ink">{setup.message}</p>
          </div>
          <Button size="sm" className="shrink-0" onClick={() => onNavigate('github')}>
            {setup.action}
          </Button>
        </div>
      )}

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard
          label="Problems synced"
          value={stats.totalProblems}
          icon={Layers3}
          tone="primary"
          hint={`${stats.easy} Easy · ${stats.medium} Medium · ${stats.hard} Hard`}
        />
        <StatCard
          label="Synced submissions"
          value={stats.syncedSubmissions}
          icon={CheckCircle2}
          tone="success"
          hint={`Last upload ${stats.lastSyncedAt ? formatRelativeTime(stats.lastSyncedAt) : 'not yet'}`}
        />
        <StatCard
          label="Pending / failed"
          value={`${activeJobs} / ${stats.failedSubmissions}`}
          icon={activeJobs > 0 ? Clock3 : CircleAlert}
          tone={stats.failedSubmissions > 0 ? 'danger' : activeJobs > 0 ? 'warning' : 'neutral'}
          hint={
            stats.failedSubmissions > 0
              ? 'Failed uploads never block new ones. Retry from Problems or Activity.'
              : activeJobs > 0
                ? 'Jobs are queued and processed automatically in order.'
                : 'The queue is empty.'
          }
        />
        <StatCard
          label="Sync success rate"
          value={stats.syncedSubmissions + stats.failedSubmissions === 0 ? '—' : `${stats.syncRate}%`}
          icon={TrendingUp}
          tone="primary"
          hint={
            stats.syncedSubmissions + stats.failedSubmissions === 0
              ? 'Shown after your first finished sync.'
              : `${stats.syncedSubmissions} synced of ${stats.syncedSubmissions + stats.failedSubmissions} finished attempts.`
          }
        />
      </div>

      <div className="grid grid-cols-1 gap-5 xl:grid-cols-3">
        <Card className="xl:col-span-2">
          <CardHeader
            title="Sync activity"
            description="Accepted submissions synced and failed over the last 7 days."
          />
          <CardContent>
            {historyLoaded ? (
              <DailyActivityChart history={history} />
            ) : (
              <div className="flex h-44 items-center justify-center text-sm text-muted">
                Loading activity…
              </div>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader
            title="Languages"
            description="Share of synced submissions by language."
            action={
              <button
                type="button"
                onClick={() => onNavigate('languages')}
                className="rounded-md px-2 py-1 text-xs font-medium text-primary transition-colors hover:bg-primary-soft focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/50"
              >
                Details
              </button>
            }
          />
          <CardContent>
            {!historyLoaded ? (
              <div className="flex h-40 items-center justify-center text-sm text-muted">
                Loading languages…
              </div>
            ) : languages.length === 0 ? (
              <EmptyState
                compact
                icon={Inbox}
                title="No languages yet"
                description="Languages appear after your first accepted submission is synced."
              />
            ) : (
              <ul className="space-y-3.5">
                {languages.map((entry, index) => (
                  <li key={entry.language}>
                    <div className="mb-1 flex items-center justify-between gap-2 text-xs">
                      <span className="truncate font-medium text-ink">{entry.language}</span>
                      <span className="shrink-0 tabular-nums text-muted">
                        {entry.submissions} · {entry.share}%
                      </span>
                    </div>
                    <div className="h-2 overflow-hidden rounded-full bg-surface-2">
                      <div
                        className={`h-full rounded-full ${languageColor(index)}`}
                        style={{ width: `${Math.max(entry.share, 4)}%` }}
                      />
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </CardContent>
        </Card>
      </div>

      <Card>
        <CardHeader
          title="Recent activity"
          description="The latest accepted submissions seen by SmartyLeet."
          action={
            <button
              type="button"
              onClick={() => onNavigate('activity')}
              className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-xs font-medium text-primary transition-colors hover:bg-primary-soft focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/50"
            >
              View all
              <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          }
        />
        <CardContent className="pt-2">
          {!historyLoaded ? (
            <div className="py-8 text-center text-sm text-muted">Loading activity…</div>
          ) : recent.length === 0 ? (
            <EmptyState
              icon={history.length === 0 ? Inbox : Clock3}
              title="No submissions synced yet"
              description={
                settings.autoSync
                  ? 'Keep automatic sync on, open a LeetCode problem, and submit an Accepted solution. SmartyLeet uploads it and lists it here.'
                  : 'Automatic sync is currently off. Turn it on in Settings, or use Sync Now while a LeetCode problem tab is open.'
              }
              action={
                <Button size="sm" variant="secondary" onClick={() => onNavigate('settings')}>
                  Open settings
                </Button>
              }
            />
          ) : (
            <ul className="divide-y divide-line">
              {recent.map((record) => (
                <li key={record.submissionId} className="flex flex-wrap items-center gap-3 py-3 first:pt-1">
                  <div className="min-w-0 flex-1 basis-52">
                    <div className="flex flex-wrap items-center gap-2">
                      <p className="truncate text-sm font-medium text-ink" title={record.title}>
                        {record.title}
                      </p>
                      <DifficultyBadge difficulty={record.difficulty} />
                    </div>
                    <p className="mt-0.5 truncate text-xs text-muted">
                      {record.language} · submission #{record.submissionId} ·{' '}
                      {formatRelativeTime(record.syncedAt ?? record.updatedAt)}
                    </p>
                    {record.status === 'failed' && record.error && (
                      <p className="mt-1 text-xs leading-relaxed text-danger">{record.error.message}</p>
                    )}
                  </div>
                  <UploadStatusBadge record={record} />
                  {record.github?.url ? (
                    <a
                      href={record.github.url}
                      target="_blank"
                      rel="noreferrer noopener"
                      className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-xs font-medium text-primary transition-colors hover:bg-primary-soft focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/50"
                    >
                      View file
                      <ArrowUpRight className="h-3.5 w-3.5" aria-hidden="true" />
                    </a>
                  ) : record.status !== 'synced' ? (
                    <button
                      type="button"
                      onClick={() => onNavigate(record.status === 'failed' ? 'problems' : 'activity')}
                      className="rounded-lg px-2 py-1 text-xs font-medium text-primary transition-colors hover:bg-primary-soft focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/50"
                    >
                      {record.status === 'failed' ? 'Retry' : 'Details'}
                    </button>
                  ) : null}
                </li>
              ))}
            </ul>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
