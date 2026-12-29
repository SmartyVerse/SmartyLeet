import { useMemo, useState } from 'react';
import { ArrowUpRight, ExternalLink, FilterX, LibraryBig, RotateCw, Search } from 'lucide-react';
import type { SyncRecord } from '../../types';
import { leetcodeProblemUrl } from '../../utils/metadata';
import { formatRelativeTime } from '../../utils/time';
import { PageHeader } from '../../shared/components/PageHeader';
import { Button } from '../../shared/components/Button';
import { DifficultyBadge, UploadStatusBadge } from '../../shared/components/Badge';
import { EmptyState } from '../../shared/components/EmptyState';
import { useToast } from '../../shared/components/Toast';
import { sendRequest } from '../../shared/platform';
import { cn } from '../../utils/cn';
import type { PageProps } from '../types';

type SortKey = 'recent' | 'title' | 'difficulty';
type StatusFilter = 'all' | 'synced' | 'pending' | 'failed';

const DIFFICULTY_ORDER: Record<SyncRecord['difficulty'], number> = {
  Easy: 0,
  Medium: 1,
  Hard: 2,
  Unknown: 3,
};

const SELECT_CLASS =
  'h-10 rounded-xl border border-line bg-surface px-3 text-sm text-ink outline-none transition-colors focus:border-primary focus:ring-2 focus:ring-primary/25';

interface ProblemGroup {
  slug: string;
  title: string;
  difficulty: SyncRecord['difficulty'];
  records: SyncRecord[];
  latestAt: number;
  languages: string[];
}

function groupProblems(history: SyncRecord[]): ProblemGroup[] {
  const groups = new Map<string, ProblemGroup>();
  const sorted = history.slice().sort((a, b) => b.updatedAt - a.updatedAt);
  for (const record of sorted) {
    const existing = groups.get(record.problemSlug);
    if (existing) {
      existing.records.push(record);
      existing.latestAt = Math.max(existing.latestAt, record.updatedAt);
      if (!existing.languages.includes(record.language)) existing.languages.push(record.language);
      if (existing.difficulty === 'Unknown' && record.difficulty !== 'Unknown') {
        existing.difficulty = record.difficulty;
      }
    } else {
      groups.set(record.problemSlug, {
        slug: record.problemSlug,
        title: record.title,
        difficulty: record.difficulty,
        records: [record],
        latestAt: record.updatedAt,
        languages: [record.language],
      });
    }
  }
  return Array.from(groups.values());
}

export function ProblemsPage({ history, historyLoaded, refresh }: PageProps) {
  const { showToast } = useToast();
  const [query, setQuery] = useState('');
  const [difficulty, setDifficulty] = useState<'all' | 'Easy' | 'Medium' | 'Hard'>('all');
  const [language, setLanguage] = useState('all');
  const [status, setStatus] = useState<StatusFilter>('all');
  const [sort, setSort] = useState<SortKey>('recent');
  const [retryingId, setRetryingId] = useState<string | null>(null);

  const groups = useMemo(() => groupProblems(history), [history]);
  const languages = useMemo(
    () => Array.from(new Set(history.map((record) => record.language))).sort((a, b) => a.localeCompare(b)),
    [history],
  );

  const filtered = useMemo(() => {
    const needle = query.trim().toLowerCase();
    const list = groups.filter((group) => {
      if (difficulty !== 'all' && group.difficulty !== difficulty) return false;
      if (language !== 'all' && !group.languages.includes(language)) return false;
      if (status !== 'all' && !group.records.some((record) => record.status === status)) return false;
      if (needle) {
        const haystack = `${group.title} ${group.slug} ${group.languages.join(' ')}`.toLowerCase();
        if (!haystack.includes(needle)) return false;
      }
      return true;
    });
    return list.sort((a, b) => {
      if (sort === 'title') return a.title.localeCompare(b.title);
      if (sort === 'difficulty') {
        return (
          DIFFICULTY_ORDER[a.difficulty] - DIFFICULTY_ORDER[b.difficulty] || a.title.localeCompare(b.title)
        );
      }
      return b.latestAt - a.latestAt;
    });
  }, [groups, query, difficulty, language, status, sort]);

  const filtersActive = query.trim() !== '' || difficulty !== 'all' || language !== 'all' || status !== 'all';

  const clearFilters = (): void => {
    setQuery('');
    setDifficulty('all');
    setLanguage('all');
    setStatus('all');
    setSort('recent');
  };

  const handleRetry = async (submissionId: string): Promise<void> => {
    setRetryingId(submissionId);
    const response = await sendRequest({ type: 'RETRY_JOB', submissionId });
    setRetryingId(null);
    if (response.ok) {
      showToast(response.data.message, 'success');
    } else {
      showToast(response.error.message, 'error');
    }
    await refresh();
  };

  return (
    <div className="space-y-5">
      <PageHeader
        title="Problems"
        description="Every problem SmartyLeet has seen an Accepted submission for, grouped with its languages, upload status and repository links."
      />

      <div className="rounded-2xl border border-line bg-surface p-4 shadow-card">
        <div className="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-[minmax(0,1.6fr)_repeat(4,minmax(0,1fr))_auto]">
          <label className="relative block">
            <span className="sr-only">Search problems</span>
            <Search
              className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted"
              aria-hidden="true"
            />
            <input
              type="search"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="Search title, slug or language…"
              className="h-10 w-full rounded-xl border border-line bg-surface pl-9 pr-3 text-sm text-ink placeholder:text-muted/80 outline-none transition-colors focus:border-primary focus:ring-2 focus:ring-primary/25"
            />
          </label>
          <label>
            <span className="sr-only">Filter by difficulty</span>
            <select
              value={difficulty}
              onChange={(event) => setDifficulty(event.target.value as typeof difficulty)}
              className={cn(SELECT_CLASS, 'w-full')}
            >
              <option value="all">All difficulties</option>
              <option value="Easy">Easy</option>
              <option value="Medium">Medium</option>
              <option value="Hard">Hard</option>
            </select>
          </label>
          <label>
            <span className="sr-only">Filter by language</span>
            <select
              value={language}
              onChange={(event) => setLanguage(event.target.value)}
              className={cn(SELECT_CLASS, 'w-full')}
            >
              <option value="all">All languages</option>
              {languages.map((item) => (
                <option key={item} value={item}>
                  {item}
                </option>
              ))}
            </select>
          </label>
          <label>
            <span className="sr-only">Filter by status</span>
            <select
              value={status}
              onChange={(event) => setStatus(event.target.value as StatusFilter)}
              className={cn(SELECT_CLASS, 'w-full')}
            >
              <option value="all">Any status</option>
              <option value="synced">Synced</option>
              <option value="pending">Pending</option>
              <option value="failed">Failed</option>
            </select>
          </label>
          <label>
            <span className="sr-only">Sort problems</span>
            <select
              value={sort}
              onChange={(event) => setSort(event.target.value as SortKey)}
              className={cn(SELECT_CLASS, 'w-full')}
            >
              <option value="recent">Recently updated</option>
              <option value="title">Title A–Z</option>
              <option value="difficulty">Difficulty</option>
            </select>
          </label>
          <Button
            variant="ghost"
            className="h-10"
            onClick={clearFilters}
            disabled={!filtersActive}
            icon={<FilterX className="h-4 w-4" aria-hidden="true" />}
          >
            Reset
          </Button>
        </div>
        <p className="mt-3 text-xs text-muted" aria-live="polite">
          Showing {filtered.length} of {groups.length} problem{groups.length === 1 ? '' : 's'}
          {filtersActive ? ' matching your filters' : ''}.
        </p>
      </div>

      {!historyLoaded ? (
        <div className="rounded-2xl border border-line bg-surface py-16 text-center text-sm text-muted shadow-card">
          Loading problems…
        </div>
      ) : groups.length === 0 ? (
        <EmptyState
          icon={LibraryBig}
          title="No problems recorded yet"
          description="When an Accepted LeetCode submission is detected (or you run Manual Sync), the problem appears here with a link to its solution on GitHub."
        />
      ) : filtered.length === 0 ? (
        <EmptyState
          icon={FilterX}
          title="No problems match these filters"
          description="Try a different search term or reset the filters to see all recorded problems."
          action={
            <Button size="sm" variant="secondary" onClick={clearFilters}>
              Reset filters
            </Button>
          }
        />
      ) : (
        <ul className="space-y-3">
          {filtered.map((group) => (
            <li key={group.slug}>
              <article className="rounded-2xl border border-line bg-surface p-4 shadow-card sm:p-5">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <h2 className="text-[15px] font-semibold tracking-tight text-ink">{group.title}</h2>
                      <DifficultyBadge difficulty={group.difficulty} />
                    </div>
                    <p className="mt-0.5 font-mono text-xs text-muted">{group.slug}</p>
                  </div>
                  <a
                    href={leetcodeProblemUrl(group.slug)}
                    target="_blank"
                    rel="noreferrer noopener"
                    className="inline-flex items-center gap-1 rounded-lg border border-line bg-surface-2 px-2.5 py-1.5 text-xs font-medium text-ink transition-colors hover:bg-line/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/50"
                  >
                    Open on LeetCode
                    <ExternalLink className="h-3.5 w-3.5 text-muted" aria-hidden="true" />
                  </a>
                </div>

                <ul className="mt-3 divide-y divide-line rounded-xl border border-line bg-surface-2/35">
                  {group.records.map((record) => (
                    <li
                      key={record.submissionId}
                      className="flex flex-wrap items-center gap-x-3 gap-y-2 px-3.5 py-3"
                    >
                      <div className="min-w-0 flex-1 basis-48">
                        <p className="text-sm font-medium text-ink">{record.language}</p>
                        <p className="text-xs text-muted">
                          #{record.submissionId} · {record.source === 'manual' ? 'Manual' : 'Auto'} ·{' '}
                          {formatRelativeTime(record.syncedAt ?? record.updatedAt)}
                          {record.attempts > 0 && record.status !== 'synced'
                            ? ` · ${record.attempts} attempt${record.attempts === 1 ? '' : 's'}`
                            : ''}
                        </p>
                        {record.github?.path && (
                          <p
                            className="mt-0.5 truncate font-mono text-[11px] text-muted"
                            title={record.github.path}
                          >
                            {record.github.path}
                          </p>
                        )}
                        {record.status === 'failed' && record.error && (
                          <p className="mt-1.5 text-xs leading-relaxed text-danger">{record.error.message}</p>
                        )}
                        {record.status === 'pending' && record.error && (
                          <p className="mt-1.5 text-xs leading-relaxed text-warning">
                            Last attempt: {record.error.message}
                          </p>
                        )}
                      </div>

                      <div className="flex shrink-0 flex-wrap items-center gap-2">
                        <UploadStatusBadge record={record} />
                        {record.status === 'synced' && record.github?.url && (
                          <a
                            href={record.github.url}
                            target="_blank"
                            rel="noreferrer noopener"
                            className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-xs font-medium text-primary transition-colors hover:bg-primary-soft focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/50"
                          >
                            View solution
                            <ArrowUpRight className="h-3.5 w-3.5" aria-hidden="true" />
                          </a>
                        )}
                        {record.status === 'failed' && (
                          <Button
                            size="sm"
                            variant="secondary"
                            loading={retryingId === record.submissionId}
                            disabled={retryingId !== null && retryingId !== record.submissionId}
                            onClick={() => void handleRetry(record.submissionId)}
                            icon={<RotateCw className="h-3.5 w-3.5" aria-hidden="true" />}
                          >
                            Retry
                          </Button>
                        )}
                      </div>
                    </li>
                  ))}
                </ul>
              </article>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
