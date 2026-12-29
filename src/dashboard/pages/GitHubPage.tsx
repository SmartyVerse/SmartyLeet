import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import {
  AlertTriangle,
  ArrowUpRight,
  CheckCircle2,
  ExternalLink,
  Eye,
  EyeOff,
  Globe,
  KeyRound,
  Lock,
  Plus,
  RefreshCw,
  Search,
  ShieldCheck,
  Unlink,
} from 'lucide-react';
import type { ExtensionState, RepositoryOption } from '../../types';
import { DEFAULT_REPO_NAME, FINE_GRAINED_TOKENS_URL, FINE_GRAINED_TOKEN_URL } from '../../shared/constants';
import { GitHubIcon } from '../../shared/components/icons';
import { PageHeader } from '../../shared/components/PageHeader';
import { Card, CardContent, CardHeader } from '../../shared/components/Card';
import { Button } from '../../shared/components/Button';
import { Badge } from '../../shared/components/Badge';
import { Modal } from '../../shared/components/Modal';
import { Toggle } from '../../shared/components/Toggle';
import { useToast } from '../../shared/components/Toast';
import { sendRequest } from '../../shared/platform';
import { formatRelativeTime } from '../../utils/time';
import { cn } from '../../utils/cn';
import type { PageProps } from '../types';

const INPUT_CLASS =
  'h-10 w-full rounded-xl border border-line bg-surface px-3 text-sm text-ink placeholder:text-muted/80 outline-none transition-colors focus:border-primary focus:ring-2 focus:ring-primary/25';

interface ConnectFormProps {
  onConnected: (state: ExtensionState, login: string) => void;
  buttonLabel?: string;
}

/** Token entry is intentionally local component state and is cleared as soon as it is sent. */
function ConnectForm({ onConnected, buttonLabel = 'Connect GitHub' }: ConnectFormProps) {
  const [token, setToken] = useState('');
  const [showToken, setShowToken] = useState(false);
  const [connecting, setConnecting] = useState(false);
  const { showToast } = useToast();

  const handleSubmit = async (event: FormEvent<HTMLFormElement>): Promise<void> => {
    event.preventDefault();
    const trimmed = token.trim();
    if (trimmed.length === 0) {
      showToast('Paste a GitHub fine-grained personal access token first.', 'error');
      return;
    }
    setConnecting(true);
    const response = await sendRequest({ type: 'CONNECT_GITHUB', token: trimmed });
    setConnecting(false);
    if (response.ok) {
      setToken('');
      setShowToken(false);
      const login = response.data.github.account?.login ?? 'GitHub';
      onConnected(response.data, login);
    } else {
      showToast(response.error.message, 'error');
    }
  };

  return (
    <form onSubmit={(event) => void handleSubmit(event)} className="space-y-4">
      <div>
        <label htmlFor="github-token" className="mb-1.5 block text-xs font-medium text-ink">
          GitHub fine-grained personal access token
        </label>
        <div className="flex flex-col gap-2 sm:flex-row">
          <div className="relative min-w-0 flex-1">
            <KeyRound
              className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted"
              aria-hidden="true"
            />
            <input
              id="github-token"
              name="github-token"
              type={showToken ? 'text' : 'password'}
              value={token}
              onChange={(event) => setToken(event.target.value)}
              placeholder="github_pat_…"
              autoComplete="off"
              autoCapitalize="none"
              autoCorrect="off"
              spellCheck={false}
              aria-describedby="github-token-help"
              className={cn(INPUT_CLASS, 'pl-9 pr-11 font-mono text-[13px]')}
            />
            <button
              type="button"
              onClick={() => setShowToken((value) => !value)}
              aria-label={showToken ? 'Hide token' : 'Show token'}
              title={showToken ? 'Hide token' : 'Show token'}
              className="absolute right-1.5 top-1/2 flex h-8 w-8 -translate-y-1/2 items-center justify-center rounded-lg text-muted transition-colors hover:bg-surface-2 hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/50"
            >
              {showToken ? (
                <EyeOff className="h-4 w-4" aria-hidden="true" />
              ) : (
                <Eye className="h-4 w-4" aria-hidden="true" />
              )}
            </button>
          </div>
          <Button
            type="submit"
            loading={connecting}
            className="shrink-0"
            icon={<GitHubIcon className="h-4 w-4" aria-hidden="true" />}
          >
            {buttonLabel}
          </Button>
        </div>
        <p id="github-token-help" className="mt-1.5 text-xs leading-relaxed text-muted">
          The token is validated directly with GitHub, stored only in this browser&apos;s extension storage
          (unencrypted), and never shown in logs, exports or the interface again.
        </p>
      </div>

      <div className="rounded-xl border border-line bg-surface-2/50 p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="flex items-center gap-1.5 text-xs font-semibold text-ink">
            <ShieldCheck className="h-3.5 w-3.5 text-primary" aria-hidden="true" />
            Recommended fine-grained token settings
          </h3>
          <a
            href={FINE_GRAINED_TOKEN_URL}
            target="_blank"
            rel="noreferrer noopener"
            className="inline-flex items-center gap-1 text-xs font-medium text-primary hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/50"
          >
            Create fine-grained token
            <ExternalLink className="h-3 w-3" aria-hidden="true" />
          </a>
        </div>
        <ul className="mt-2.5 space-y-1.5 text-xs leading-relaxed text-muted">
          <li>
            <span className="font-medium text-ink">Repository access:</span> Only select repositories → your
            dedicated <code className="rounded bg-surface px-1 py-px font-mono text-[11px]">SmartyLeet</code>{' '}
            repository (or All repositories if you have not created it yet).
          </li>
          <li>
            <span className="font-medium text-ink">Repository permissions:</span>{' '}
            <code className="rounded bg-surface px-1 py-px font-mono text-[11px]">
              Contents: Read and write
            </code>{' '}
            — required to upload solutions.{' '}
            <code className="rounded bg-surface px-1 py-px font-mono text-[11px]">Metadata: Read-only</code>{' '}
            is added automatically.
          </li>
          <li>
            <span className="font-medium text-ink">Optional:</span>{' '}
            <code className="rounded bg-surface px-1 py-px font-mono text-[11px]">
              Administration: Read and write
            </code>{' '}
            only if you want SmartyLeet to create the repository for you from this dashboard.
          </li>
          <li>
            <span className="font-medium text-ink">Account permissions:</span> none are needed.
          </li>
        </ul>
      </div>
    </form>
  );
}

export function GitHubPage({ state, applyState }: PageProps) {
  const { github } = state;
  const { showToast } = useToast();
  const [repos, setRepos] = useState<RepositoryOption[] | null>(null);
  const [repoError, setRepoError] = useState<string | null>(null);
  const [loadingRepos, setLoadingRepos] = useState(false);
  const [repoQuery, setRepoQuery] = useState('');
  const [writableOnly, setWritableOnly] = useState(false);
  const [selectingKey, setSelectingKey] = useState<string | null>(null);
  const [selectError, setSelectError] = useState<string | null>(null);
  const [replaceTokenOpen, setReplaceTokenOpen] = useState(false);
  const [testing, setTesting] = useState(false);
  const [testResult, setTestResult] = useState<{ ok: boolean; message: string } | null>(null);
  const [disconnecting, setDisconnecting] = useState(false);
  const [disconnectOpen, setDisconnectOpen] = useState(false);
  const [createOpen, setCreateOpen] = useState(false);
  const [newRepoName, setNewRepoName] = useState(DEFAULT_REPO_NAME);
  const [newRepoPrivate, setNewRepoPrivate] = useState(true);
  const [creating, setCreating] = useState(false);
  const [createError, setCreateError] = useState<string | null>(null);

  const connected = github.connected;
  const accountLogin = github.account?.login ?? null;

  const loadRepositories = useCallback(async (): Promise<void> => {
    setLoadingRepos(true);
    setRepoError(null);
    setSelectError(null);
    const response = await sendRequest({ type: 'LIST_REPOSITORIES' });
    setLoadingRepos(false);
    if (response.ok) {
      setRepos(response.data);
    } else {
      setRepoError(response.error.message);
      setRepos(null);
    }
  }, []);

  useEffect(() => {
    // The connected view (and its repository state) is only mounted while a
    // GitHub account is connected; disconnecting resets it in handleDisconnect.
    // Defer the fetch to a task so the loading state never updates synchronously
    // inside the effect body.
    if (!connected) return;
    const timer = window.setTimeout(() => void loadRepositories(), 0);
    return () => window.clearTimeout(timer);
  }, [connected, accountLogin, loadRepositories]);

  const filteredRepos = useMemo(() => {
    const needle = repoQuery.trim().toLowerCase();
    return (repos ?? []).filter((repo) => {
      if (writableOnly && !repo.canPush) return false;
      if (!needle) return true;
      return `${repo.fullName} ${repo.owner}`.toLowerCase().includes(needle);
    });
  }, [repos, repoQuery, writableOnly]);

  const handleConnected = (next: ExtensionState, login: string): void => {
    applyState(next);
    setTestResult(null);
    setSelectError(null);
    setReplaceTokenOpen(false);
    showToast(
      next.github.repo
        ? `Connected to GitHub as @${login}. Repository ${next.github.repo.fullName} is still selected.`
        : `Connected to GitHub as @${login}. Choose or create a repository next.`,
      'success',
    );
  };

  const handleSelect = async (repo: RepositoryOption): Promise<void> => {
    const key = repo.fullName;
    setSelectingKey(key);
    const response = await sendRequest({
      type: 'SELECT_REPOSITORY',
      owner: repo.owner,
      name: repo.name,
    });
    setSelectingKey(null);
    if (response.ok) {
      applyState(response.data);
      setTestResult(null);
      setSelectError(null);
      showToast(
        `Repository ${repo.fullName} is ready. README.md and .gitignore are created only if missing, and write access passed a check.`,
        'success',
      );
    } else {
      // Keep the guidance visible next to the repository list instead of only
      // flashing a toast, so the user can follow the link to their tokens.
      setSelectError(response.error.message);
    }
  };

  const handleTest = async (): Promise<void> => {
    setTesting(true);
    setTestResult(null);
    const response = await sendRequest({ type: 'TEST_CONNECTION' });
    setTesting(false);
    if (response.ok) {
      applyState(response.data.state);
      setTestResult({ ok: true, message: response.data.message });
      showToast(response.data.message, 'success');
    } else {
      setTestResult({ ok: false, message: response.error.message });
      showToast(response.error.message, 'error');
    }
  };

  const handleDisconnect = async (): Promise<void> => {
    setDisconnecting(true);
    const response = await sendRequest({ type: 'DISCONNECT_GITHUB' });
    setDisconnecting(false);
    if (response.ok) {
      applyState(response.data);
      setDisconnectOpen(false);
      setTestResult(null);
      setRepos(null);
      setRepoError(null);
      setSelectError(null);
      setReplaceTokenOpen(false);
      showToast('GitHub disconnected and the stored token was deleted from this browser.', 'success');
    } else {
      showToast(response.error.message, 'error');
    }
  };

  const openCreateModal = (): void => {
    setNewRepoName(DEFAULT_REPO_NAME);
    setNewRepoPrivate(true);
    setCreateError(null);
    setCreateOpen(true);
  };

  const handleCreate = async (event: FormEvent<HTMLFormElement>): Promise<void> => {
    event.preventDefault();
    const name = newRepoName.trim();
    if (!/^[A-Za-z0-9._-]{1,100}$/.test(name)) {
      setCreateError('Use 1–100 letters, numbers, dots, hyphens, or underscores.');
      return;
    }
    setCreating(true);
    setCreateError(null);
    const response = await sendRequest({
      type: 'CREATE_REPOSITORY',
      name,
      isPrivate: newRepoPrivate,
      confirmed: true,
    });
    setCreating(false);
    if (response.ok) {
      applyState(response.data);
      setCreateOpen(false);
      setTestResult(null);
      const created = response.data.github.repo;
      showToast(
        created
          ? `Repository ${created.fullName} was created and selected.`
          : 'Repository created and selected.',
        'success',
      );
    } else {
      setCreateError(response.error.message);
    }
  };

  const selectedFullName = github.repo?.fullName ?? null;

  return (
    <div className="space-y-5">
      <PageHeader
        title="GitHub"
        description="Connect a fine-grained token, then choose the dedicated repository that will receive your accepted solutions."
      />

      {github.needsReauth && (
        <div
          role="alert"
          className="flex items-start gap-2.5 rounded-2xl border border-warning/30 bg-warning-soft p-4"
        >
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-warning" aria-hidden="true" />
          <div className="min-w-0 text-sm leading-relaxed text-ink">
            <p className="font-medium">GitHub rejected the stored token.</p>
            <p className="mt-0.5 text-muted">
              Queued uploads are paused and kept safely on this device. Paste a new token below — your
              repository selection is kept when the new token can access it.
            </p>
          </div>
        </div>
      )}

      {!connected && (
        <Card>
          <CardHeader
            title="Connect GitHub"
            description="SmartyLeet talks directly to the GitHub REST API from your browser. There is no SmartyVerse server."
            icon={<GitHubIcon className="h-4 w-4" aria-hidden="true" />}
          />
          <CardContent>
            <ConnectForm onConnected={handleConnected} />
          </CardContent>
        </Card>
      )}

      {connected && github.account && (
        <>
          <Card>
            <CardHeader
              title="Connection"
              description="Your token lives only in the background service worker's local storage."
              icon={<GitHubIcon className="h-4 w-4" aria-hidden="true" />}
              action={
                <Badge
                  tone={github.needsReauth ? 'warning' : 'success'}
                  icon={
                    github.needsReauth ? (
                      <AlertTriangle className="h-3 w-3" aria-hidden="true" />
                    ) : (
                      <CheckCircle2 className="h-3 w-3" aria-hidden="true" />
                    )
                  }
                >
                  {github.needsReauth ? 'Reconnect required' : 'Token verified'}
                </Badge>
              }
            />
            <CardContent className="space-y-4">
              <div className="flex flex-col gap-4 rounded-xl border border-line bg-surface-2/40 p-4 sm:flex-row sm:items-center sm:justify-between">
                <div className="flex min-w-0 items-center gap-3">
                  <span
                    aria-hidden="true"
                    className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-gradient-to-br from-slate-700 to-slate-900 text-sm font-semibold uppercase text-white"
                  >
                    {github.account.login.slice(0, 1)}
                  </span>
                  <div className="min-w-0">
                    <p className="truncate text-sm font-semibold text-ink">@{github.account.login}</p>
                    <p className="text-xs text-muted">
                      Connected {github.connectedAt ? formatRelativeTime(github.connectedAt) : 'recently'}
                      {github.lastVerifiedAt
                        ? ` · last verified ${formatRelativeTime(github.lastVerifiedAt)}`
                        : ''}
                    </p>
                  </div>
                </div>
                <div className="flex flex-wrap gap-2">
                  <Button
                    variant="secondary"
                    size="sm"
                    loading={testing}
                    onClick={() => void handleTest()}
                    icon={<RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />}
                  >
                    Test connection
                  </Button>
                  {!github.needsReauth && (
                    <Button
                      variant="secondary"
                      size="sm"
                      onClick={() => setReplaceTokenOpen((value) => !value)}
                      icon={<KeyRound className="h-3.5 w-3.5" aria-hidden="true" />}
                      aria-expanded={replaceTokenOpen}
                    >
                      {replaceTokenOpen ? 'Cancel token update' : 'Update token'}
                    </Button>
                  )}
                  <Button
                    variant="ghost"
                    size="sm"
                    className="text-danger hover:bg-danger-soft hover:text-danger"
                    onClick={() => setDisconnectOpen(true)}
                    icon={<Unlink className="h-3.5 w-3.5" aria-hidden="true" />}
                  >
                    Disconnect
                  </Button>
                </div>
              </div>

              {testResult && (
                <div
                  role="status"
                  className={cn(
                    'flex items-start gap-2 rounded-xl border px-3.5 py-3 text-xs leading-relaxed',
                    testResult.ok
                      ? 'border-success/25 bg-success-soft text-ink'
                      : 'border-danger/25 bg-danger-soft text-ink',
                  )}
                >
                  {testResult.ok ? (
                    <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-success" aria-hidden="true" />
                  ) : (
                    <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-danger" aria-hidden="true" />
                  )}
                  <span>{testResult.message}</span>
                </div>
              )}

              <div className="rounded-xl border border-line p-4">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="min-w-0">
                    <p className="text-[11px] font-semibold uppercase tracking-wider text-muted">
                      Selected repository
                    </p>
                    {github.repo ? (
                      <>
                        <p className="mt-1 flex flex-wrap items-center gap-2 text-sm font-semibold text-ink">
                          {github.repo.fullName}
                          <Badge tone={github.repo.private ? 'neutral' : 'info'}>
                            {github.repo.private ? 'Private' : 'Public'}
                          </Badge>
                          {github.repo.canPush ? (
                            <Badge tone="success">Push access</Badge>
                          ) : (
                            <Badge tone="danger">Read-only</Badge>
                          )}
                        </p>
                        <p className="mt-1 text-xs text-muted">
                          Default branch <code className="font-mono">{github.repo.defaultBranch}</code> ·
                          uploads go to the repository&apos;s default branch.
                        </p>
                      </>
                    ) : (
                      <p className="mt-1 text-sm text-muted">
                        No repository selected yet. Pick one from the list below or create a new one.
                      </p>
                    )}
                  </div>
                  {github.repo && (
                    <a
                      href={github.repo.htmlUrl}
                      target="_blank"
                      rel="noreferrer noopener"
                      className="inline-flex h-9 shrink-0 items-center gap-1.5 rounded-xl border border-line bg-surface px-3 text-xs font-medium text-ink transition-colors hover:bg-surface-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/50"
                    >
                      Open on GitHub
                      <ArrowUpRight className="h-3.5 w-3.5 text-muted" aria-hidden="true" />
                    </a>
                  )}
                </div>
              </div>

              {!github.needsReauth && replaceTokenOpen && (
                <div className="rounded-xl border border-line bg-surface-2/40 p-4">
                  <h3 className="mb-1 text-sm font-semibold text-ink">Update GitHub token</h3>
                  <p className="mb-3 text-xs leading-relaxed text-muted">
                    Paste a new fine-grained token, or the same token after changing its permissions on
                    GitHub. Your repository selection is kept when the new token can write to it.
                  </p>
                  <ConnectForm onConnected={handleConnected} buttonLabel="Save token" />
                </div>
              )}

              {github.needsReauth && (
                <div className="rounded-xl border border-line bg-surface-2/40 p-4">
                  <h3 className="mb-3 text-sm font-semibold text-ink">Reconnect GitHub</h3>
                  <ConnectForm onConnected={handleConnected} buttonLabel="Reconnect GitHub" />
                </div>
              )}
            </CardContent>
          </Card>

          <Card>
            <CardHeader
              title="Choose a repository"
              description="Only repositories your token can access are listed. The Writable badge reflects your GitHub account's access; the token's Contents: Read and write permission is verified when you select a repository."
              action={
                <Button
                  variant="secondary"
                  size="sm"
                  loading={loadingRepos}
                  onClick={() => void loadRepositories()}
                  icon={<RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />}
                >
                  Refresh
                </Button>
              }
            />
            <CardContent className="space-y-3">
              <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
                <label className="relative block min-w-0 flex-1">
                  <span className="sr-only">Search repositories</span>
                  <Search
                    className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted"
                    aria-hidden="true"
                  />
                  <input
                    type="search"
                    value={repoQuery}
                    onChange={(event) => setRepoQuery(event.target.value)}
                    placeholder="Search repositories by owner or name…"
                    className={cn(INPUT_CLASS, 'pl-9')}
                  />
                </label>
                <label className="flex shrink-0 items-center gap-2 text-xs font-medium text-muted">
                  <Toggle
                    checked={writableOnly}
                    onChange={setWritableOnly}
                    label="Show only repositories with write access"
                  />
                  Writable only
                </label>
              </div>

              {repoError && (
                <div
                  role="alert"
                  className="flex flex-col gap-3 rounded-xl border border-danger/25 bg-danger-soft px-3.5 py-3 text-xs leading-relaxed text-ink sm:flex-row sm:items-center sm:justify-between"
                >
                  <span>{repoError}</span>
                  <Button size="sm" variant="secondary" onClick={() => void loadRepositories()}>
                    Try again
                  </Button>
                </div>
              )}

              {selectError && (
                <div
                  role="alert"
                  className="flex flex-col gap-3 rounded-xl border border-danger/25 bg-danger-soft px-3.5 py-3 text-xs leading-relaxed text-ink sm:flex-row sm:items-start sm:justify-between"
                >
                  <span className="flex items-start gap-2">
                    <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-danger" aria-hidden="true" />
                    <span>{selectError}</span>
                  </span>
                  <a
                    href={FINE_GRAINED_TOKENS_URL}
                    target="_blank"
                    rel="noreferrer noopener"
                    className="inline-flex shrink-0 items-center gap-1 rounded font-medium text-primary hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/50"
                  >
                    Manage tokens on GitHub
                    <ExternalLink className="h-3 w-3" aria-hidden="true" />
                  </a>
                </div>
              )}

              {loadingRepos && repos === null ? (
                <div className="rounded-xl border border-dashed border-line py-10 text-center text-sm text-muted">
                  Loading repositories from GitHub…
                </div>
              ) : repos !== null && filteredRepos.length === 0 ? (
                <div className="rounded-xl border border-dashed border-line px-4 py-8 text-center text-sm text-muted">
                  {repos.length === 0
                    ? 'No repositories are visible to this token. Create one below.'
                    : 'No repositories match your search or filters.'}
                </div>
              ) : repos !== null ? (
                <ul className="max-h-[420px] space-y-2 overflow-y-auto pr-1">
                  {filteredRepos.map((repo) => {
                    const current = selectedFullName === repo.fullName;
                    const busy = selectingKey === repo.fullName;
                    return (
                      <li
                        key={repo.fullName}
                        className={cn(
                          'flex flex-col gap-3 rounded-xl border p-3.5 sm:flex-row sm:items-center sm:justify-between',
                          current ? 'border-primary/40 bg-primary-soft/50' : 'border-line bg-surface',
                        )}
                      >
                        <div className="flex min-w-0 items-start gap-2.5">
                          <span className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-surface-2 text-muted">
                            {repo.private ? (
                              <Lock className="h-4 w-4" aria-hidden="true" />
                            ) : (
                              <Globe className="h-4 w-4" aria-hidden="true" />
                            )}
                          </span>
                          <div className="min-w-0">
                            <p className="truncate text-sm font-semibold text-ink">{repo.name}</p>
                            <p className="truncate text-xs text-muted">
                              {repo.owner}
                              {repo.private ? ' · Private' : ' · Public'}
                              {repo.updatedAt
                                ? ` · updated ${formatRelativeTime(Date.parse(repo.updatedAt))}`
                                : ''}
                            </p>
                          </div>
                        </div>
                        <div className="flex shrink-0 flex-wrap items-center gap-2">
                          {repo.canPush ? (
                            <Badge tone="success">Writable</Badge>
                          ) : (
                            <Badge tone="neutral">Read-only</Badge>
                          )}
                          {current ? (
                            <Badge
                              tone="primary"
                              icon={<CheckCircle2 className="h-3 w-3" aria-hidden="true" />}
                            >
                              Current
                            </Badge>
                          ) : (
                            <Button
                              size="sm"
                              variant="secondary"
                              loading={busy}
                              disabled={!repo.canPush || (selectingKey !== null && !busy)}
                              title={
                                repo.canPush
                                  ? undefined
                                  : 'Your GitHub account has read-only access to this repository.'
                              }
                              onClick={() => void handleSelect(repo)}
                            >
                              Select
                            </Button>
                          )}
                        </div>
                      </li>
                    );
                  })}
                </ul>
              ) : null}

              {!github.needsReauth && (
                <div className="flex flex-col gap-3 rounded-xl border border-line bg-surface-2/40 p-4 sm:flex-row sm:items-center sm:justify-between">
                  <div>
                    <p className="text-sm font-medium text-ink">Need a dedicated repository?</p>
                    <p className="mt-0.5 text-xs leading-relaxed text-muted">
                      SmartyLeet can create one named <code className="font-mono">SmartyLeet</code> on @
                      {github.account.login}&apos;s account if your token has{' '}
                      <span className="font-medium text-ink">Administration: Read and write</span>. You can
                      also create it manually on GitHub and select it from the list.
                    </p>
                  </div>
                  <Button
                    variant="outline"
                    className="shrink-0"
                    onClick={openCreateModal}
                    icon={<Plus className="h-4 w-4" aria-hidden="true" />}
                  >
                    Create repository
                  </Button>
                </div>
              )}
            </CardContent>
          </Card>
        </>
      )}

      <Card>
        <CardHeader title="How syncing works" icon={<ShieldCheck className="h-4 w-4" aria-hidden="true" />} />
        <CardContent>
          <ol className="grid grid-cols-1 gap-3 text-xs leading-relaxed text-muted sm:grid-cols-2 xl:grid-cols-4">
            {[
              {
                title: '1 · Solve on LeetCode',
                body: 'Submit as usual. SmartyLeet only reacts when LeetCode confirms the verdict is Accepted — test runs and other verdicts are ignored.',
              },
              {
                title: '2 · Verify it is yours',
                body: 'The exact submitted source code and metadata are fetched using your signed-in LeetCode session, then checked against your username.',
              },
              {
                title: '3 · Upload safely',
                body: 'The solution, README.md and metadata.json are committed through the GitHub REST API. Existing files are never overwritten silently.',
              },
              {
                title: '4 · Retry without duplicates',
                body: 'Transient GitHub failures retry automatically with backoff. Each submission ID is synced at most once; failures can be retried manually.',
              },
            ].map((step) => (
              <li key={step.title} className="rounded-xl border border-line bg-surface-2/40 p-3.5">
                <p className="text-xs font-semibold text-ink">{step.title}</p>
                <p className="mt-1">{step.body}</p>
              </li>
            ))}
          </ol>
        </CardContent>
      </Card>

      <Modal
        open={createOpen}
        onClose={() => {
          if (!creating) setCreateOpen(false);
        }}
        title="Create a GitHub repository"
        description={`SmartyLeet will create a new repository on @${github.account?.login ?? 'your account'} and select it for syncing.`}
      >
        <form onSubmit={(event) => void handleCreate(event)} className="space-y-4">
          <div>
            <label htmlFor="new-repo-name" className="mb-1.5 block text-xs font-medium text-ink">
              Repository name
            </label>
            <input
              id="new-repo-name"
              value={newRepoName}
              onChange={(event) => setNewRepoName(event.target.value)}
              placeholder={DEFAULT_REPO_NAME}
              maxLength={100}
              autoComplete="off"
              spellCheck={false}
              className={cn(INPUT_CLASS, 'font-mono text-[13px]')}
            />
          </div>

          <div className="flex items-center justify-between gap-3 rounded-xl border border-line bg-surface-2/40 px-3.5 py-3">
            <div>
              <p className="text-sm font-medium text-ink">
                {newRepoPrivate ? 'Private repository' : 'Public repository'}
              </p>
              <p className="mt-0.5 text-xs text-muted">
                {newRepoPrivate
                  ? 'Only you (and collaborators you invite) can see your solutions.'
                  : 'Anyone on the internet can see your solutions and commit history.'}
              </p>
            </div>
            <Toggle
              checked={newRepoPrivate}
              onChange={setNewRepoPrivate}
              label="Make the new repository private"
            />
          </div>

          <div className="flex items-start gap-2 rounded-xl border border-warning/30 bg-warning-soft px-3.5 py-3 text-xs leading-relaxed text-ink">
            <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-warning" aria-hidden="true" />
            <p>
              Creating a repository requires the token to have{' '}
              <span className="font-medium">Administration: Read and write</span>. If GitHub denies the
              request, create the repository manually on github.com and select it from the list instead —
              uploads only need <span className="font-medium">Contents: Read and write</span>.
            </p>
          </div>

          {createError && (
            <div
              role="alert"
              className="flex items-start gap-2 rounded-xl border border-danger/25 bg-danger-soft px-3.5 py-3 text-xs leading-relaxed text-ink"
            >
              <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-danger" aria-hidden="true" />
              <span>{createError}</span>
            </div>
          )}

          <div className="flex flex-col-reverse gap-2 pt-1 sm:flex-row sm:justify-end">
            <Button variant="secondary" onClick={() => setCreateOpen(false)} disabled={creating}>
              Cancel
            </Button>
            <Button type="submit" loading={creating} icon={<Plus className="h-4 w-4" aria-hidden="true" />}>
              Create repository
            </Button>
          </div>
        </form>
      </Modal>

      <Modal
        open={disconnectOpen}
        onClose={() => {
          if (!disconnecting) setDisconnectOpen(false);
        }}
        title="Disconnect GitHub?"
        description="This permanently removes the stored token and account details from this browser."
        size="sm"
        footer={
          <>
            <Button variant="secondary" onClick={() => setDisconnectOpen(false)} disabled={disconnecting}>
              Cancel
            </Button>
            <Button
              variant="danger"
              loading={disconnecting}
              onClick={() => void handleDisconnect()}
              icon={<Unlink className="h-4 w-4" aria-hidden="true" />}
            >
              Disconnect
            </Button>
          </>
        }
      >
        <ul className="list-disc space-y-1.5 pl-5 text-sm leading-relaxed text-muted">
          <li>Queued uploads stay on this device and pause until you reconnect.</li>
          <li>Sync history remains in your dashboard; you can clear it separately in Settings.</li>
          <li>Nothing is deleted from your GitHub repository.</li>
        </ul>
      </Modal>
    </div>
  );
}
