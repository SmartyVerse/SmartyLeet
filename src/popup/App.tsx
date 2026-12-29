import { useState } from 'react';
import { AlertTriangle, ArrowUpRight, LayoutDashboard, RefreshCw, Settings2, Zap } from 'lucide-react';
import { useExtensionState } from '../hooks/useExtensionState';
import { useTheme } from '../hooks/useTheme';
import { openDashboardPage, sendRequest } from '../shared/platform';
import { Button } from '../shared/components/Button';
import { Logo } from '../shared/components/Logo';
import { GitHubIcon } from '../shared/components/icons';
import { Spinner } from '../shared/components/Spinner';
import { Toggle } from '../shared/components/Toggle';
import { useToast } from '../shared/components/Toast';
import { RecentActivity } from './components/RecentActivity';
import { StatGrid } from './components/StatGrid';
import { cn } from '../utils/cn';

function connectionCopy(needsReauth: boolean, connected: boolean, hasRepo: boolean): string {
  if (needsReauth) return 'Reconnect';
  if (!connected) return 'Not connected';
  if (!hasRepo) return 'Choose repository';
  return 'Connected';
}

export function App() {
  const { state, history, loading, error, refresh, applyState } = useExtensionState({
    includeHistory: true,
    pollIntervalMs: 15_000,
  });
  const [busy, setBusy] = useState<'sync' | 'toggle' | null>(null);
  const { showToast } = useToast();
  useTheme(state?.settings.theme);

  if (loading && !state) {
    return (
      <main className="flex min-h-[560px] w-[380px] items-center justify-center bg-canvas text-muted">
        <div className="flex flex-col items-center gap-2 text-sm">
          <Spinner className="h-5 w-5" />
          <span>Loading SmartyLeet…</span>
        </div>
      </main>
    );
  }

  if (!state) {
    return (
      <main className="flex min-h-[560px] w-[380px] flex-col items-center justify-center gap-3 bg-canvas px-6 text-center">
        <Logo compact subtitle={false} />
        <p className="text-sm text-muted">
          {error ?? 'SmartyLeet state is unavailable. Reload the extension and try again.'}
        </p>
        <Button size="sm" onClick={() => void refresh()} icon={<RefreshCw className="h-3.5 w-3.5" />}>
          Try again
        </Button>
      </main>
    );
  }

  const { github, settings, stats, queue } = state;
  const statusLabel = connectionCopy(github.needsReauth, github.connected, Boolean(github.repo));
  const statusTone = github.needsReauth
    ? 'bg-warning'
    : github.connected && github.repo
      ? 'bg-success'
      : github.connected
        ? 'bg-warning'
        : 'bg-muted/50';
  const setupMessage = github.needsReauth
    ? 'GitHub rejected the stored token. Reconnect to resume syncing.'
    : !github.connected
      ? 'Connect GitHub to start syncing accepted submissions automatically.'
      : !github.repo
        ? 'Choose or create your SmartyLeet repository to finish setup.'
        : null;
  const queuedJobs = queue.pending + queue.retrying + queue.processing;

  const handleToggleAutoSync = async (next: boolean): Promise<void> => {
    setBusy('toggle');
    const response = await sendRequest({ type: 'UPDATE_SETTINGS', patch: { autoSync: next } });
    setBusy(null);
    if (response.ok) {
      applyState(response.data);
      showToast(next ? 'Automatic sync is on.' : 'Automatic sync is off.', 'success');
    } else {
      showToast(response.error.message, 'error');
    }
  };

  const handleSyncNow = async (): Promise<void> => {
    setBusy('sync');
    const response = await sendRequest({ type: 'SYNC_NOW' });
    if (response.ok) {
      applyState(response.data.state);
      showToast(response.data.message, 'success');
    } else {
      showToast(response.error.message, 'error');
    }
    await refresh();
    setBusy(null);
  };

  return (
    <main className="w-[380px] max-w-full bg-canvas pb-4 text-ink">
      <header className="flex items-center justify-between gap-3 border-b border-line bg-surface px-4 py-3">
        <Logo compact />
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => void openDashboardPage('github')}
            title="GitHub connection"
            className="inline-flex items-center gap-1.5 rounded-full border border-line bg-surface-2 px-2.5 py-1 text-[11px] font-medium text-muted transition-colors hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/50"
          >
            <span className={cn('h-1.5 w-1.5 rounded-full', statusTone)} aria-hidden="true" />
            {statusLabel}
          </button>
          <Button
            variant="ghost"
            size="icon"
            aria-label="Open settings"
            title="Settings"
            onClick={() => void openDashboardPage('settings')}
          >
            <Settings2 className="h-4 w-4" aria-hidden="true" />
          </Button>
        </div>
      </header>

      <div className="space-y-4 px-4 pt-4">
        {error && (
          <div className="flex items-start gap-2 rounded-xl border border-warning/30 bg-warning-soft px-3 py-2 text-xs text-warning">
            <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            <span>{error}</span>
          </div>
        )}

        {setupMessage && (
          <div className="rounded-2xl border border-warning/30 bg-warning-soft p-3.5">
            <div className="flex items-start gap-2.5">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-warning" aria-hidden="true" />
              <div className="min-w-0 flex-1">
                <p className="text-xs leading-relaxed text-ink">{setupMessage}</p>
                <Button
                  size="sm"
                  className="mt-2.5"
                  onClick={() => void openDashboardPage('github')}
                  icon={<GitHubIcon className="h-3.5 w-3.5" aria-hidden="true" />}
                >
                  {github.needsReauth
                    ? 'Reconnect GitHub'
                    : github.connected
                      ? 'Choose repository'
                      : 'Connect GitHub'}
                </Button>
              </div>
            </div>
          </div>
        )}

        <section
          className="rounded-2xl border border-line bg-surface p-4 shadow-card"
          aria-label="Sync status"
        >
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-2.5">
              <div
                className={cn(
                  'flex h-9 w-9 items-center justify-center rounded-xl',
                  settings.autoSync ? 'bg-primary-soft text-primary' : 'bg-surface-2 text-muted',
                )}
              >
                <Zap className="h-[18px] w-[18px]" aria-hidden="true" />
              </div>
              <div>
                <p className="text-sm font-semibold leading-5 text-ink">Automatic sync</p>
                <p className="text-[11px] text-muted">
                  {settings.autoSync
                    ? 'On · accepted solutions upload automatically'
                    : 'Off · use Sync Now or Manual Sync'}
                </p>
              </div>
            </div>
            <Toggle
              checked={settings.autoSync}
              onChange={(next) => void handleToggleAutoSync(next)}
              label="Automatic synchronization"
              disabled={busy === 'toggle'}
            />
          </div>

          <div className="mt-3.5 flex items-center justify-between gap-3 rounded-xl border border-line bg-surface-2/60 px-3 py-2.5">
            <div className="flex min-w-0 items-center gap-2.5">
              <GitHubIcon className="h-4 w-4 shrink-0 text-muted" aria-hidden="true" />
              <div className="min-w-0">
                <p className="truncate text-xs font-medium text-ink">
                  {github.repo ? github.repo.fullName : 'No repository selected'}
                </p>
                <p className="truncate text-[11px] text-muted">
                  {github.account ? `Signed in as @${github.account.login}` : 'GitHub is not connected yet'}
                </p>
              </div>
            </div>
            {queuedJobs > 0 && (
              <span className="shrink-0 rounded-full bg-info-soft px-2 py-0.5 text-[11px] font-medium text-info">
                {queuedJobs} queued
              </span>
            )}
          </div>
        </section>

        <StatGrid stats={stats} />

        <RecentActivity history={history} onViewAll={() => void openDashboardPage('activity')} />

        <div className="grid grid-cols-2 gap-2.5">
          <Button
            variant="primary"
            className="col-span-2"
            onClick={() => void openDashboardPage('overview')}
            icon={<LayoutDashboard className="h-4 w-4" aria-hidden="true" />}
          >
            Open Dashboard
            <ArrowUpRight className="h-3.5 w-3.5 opacity-70" aria-hidden="true" />
          </Button>
          <Button
            variant="secondary"
            loading={busy === 'sync'}
            onClick={() => void handleSyncNow()}
            icon={<RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />}
          >
            Sync Now
          </Button>
          <Button
            variant="outline"
            onClick={() => void openDashboardPage('settings')}
            icon={<Settings2 className="h-3.5 w-3.5" aria-hidden="true" />}
          >
            Settings
          </Button>
        </div>

        <p className="pt-0.5 text-center text-[10px] leading-4 text-muted">
          Local-first · No telemetry · Your GitHub token stays in the background worker
        </p>
      </div>
    </main>
  );
}
