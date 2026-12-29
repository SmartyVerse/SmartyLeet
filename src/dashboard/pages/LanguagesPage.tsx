import { Code2, Inbox } from 'lucide-react';
import { SUPPORTED_LANGUAGES } from '../../utils/language';
import { PageHeader } from '../../shared/components/PageHeader';
import { Card, CardContent, CardHeader } from '../../shared/components/Card';
import { EmptyState } from '../../shared/components/EmptyState';
import { languageColor, summarizeLanguages } from '../components/charts';
import type { PageProps } from '../types';

export function LanguagesPage({ state, history, historyLoaded }: PageProps) {
  const summaries = summarizeLanguages(history);
  const totalSynced = summaries.reduce((sum, item) => sum + item.submissions, 0);
  const usedIds = new Set(summaries.map((item) => item.languageId));

  return (
    <div className="space-y-5">
      <PageHeader
        title="Languages"
        description="Which languages your synced accepted submissions use. Counts include only uploads confirmed by GitHub."
      />

      <div className="grid grid-cols-1 gap-5 xl:grid-cols-5">
        <Card className="xl:col-span-3">
          <CardHeader
            title="Your languages"
            description={
              totalSynced > 0
                ? `${totalSynced} synced submission${totalSynced === 1 ? '' : 's'} across ${summaries.length} language${summaries.length === 1 ? '' : 's'}.`
                : 'No synced submissions yet.'
            }
            icon={<Code2 className="h-4 w-4" aria-hidden="true" />}
          />
          <CardContent>
            {!historyLoaded ? (
              <div className="py-12 text-center text-sm text-muted">Loading languages…</div>
            ) : summaries.length === 0 ? (
              <EmptyState
                compact
                icon={Inbox}
                title="Nothing synced yet"
                description="Once GitHub confirms an upload, its language is counted here. Queued or failed jobs are intentionally excluded."
              />
            ) : (
              <ul className="space-y-4">
                {summaries.map((entry, index) => (
                  <li key={entry.language}>
                    <div className="mb-1.5 flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
                      <span className="flex items-center gap-2 text-sm font-medium text-ink">
                        <span
                          className={`h-2.5 w-2.5 rounded-sm ${languageColor(index)}`}
                          aria-hidden="true"
                        />
                        {entry.language}
                      </span>
                      <span className="text-xs tabular-nums text-muted">
                        {entry.submissions} submission{entry.submissions === 1 ? '' : 's'} · {entry.problems}{' '}
                        problem
                        {entry.problems === 1 ? '' : 's'} · {entry.share}%
                      </span>
                    </div>
                    <div
                      className="h-2.5 overflow-hidden rounded-full bg-surface-2"
                      role="img"
                      aria-label={`${entry.language}: ${entry.share}% of synced submissions`}
                    >
                      <div
                        className={`h-full rounded-full ${languageColor(index)}`}
                        style={{ width: `${Math.max(entry.share, 3)}%` }}
                      />
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </CardContent>
        </Card>

        <Card className="xl:col-span-2">
          <CardHeader
            title="Supported languages"
            description="SmartyLeet maps each of these to a fixed, safe file extension. Anything else is rejected without uploading."
          />
          <CardContent>
            <ul className="grid grid-cols-1 gap-x-4 gap-y-1.5 sm:grid-cols-2 xl:grid-cols-1">
              {SUPPORTED_LANGUAGES.map((language) => {
                const used = usedIds.has(language.id);
                return (
                  <li
                    key={language.id}
                    className="flex items-center justify-between gap-2 rounded-lg px-2 py-1.5 text-sm odd:bg-surface-2/40"
                  >
                    <span className="flex items-center gap-2 text-ink">
                      <span
                        className={`h-1.5 w-1.5 rounded-full ${used ? 'bg-success' : 'bg-line'}`}
                        aria-hidden="true"
                      />
                      {language.name}
                      {used && <span className="sr-only">(synced at least once)</span>}
                    </span>
                    <code className="rounded-md bg-surface-2 px-1.5 py-0.5 font-mono text-[11px] text-muted">
                      .{language.extension}
                    </code>
                  </li>
                );
              })}
            </ul>
            <p className="mt-4 text-[11px] leading-relaxed text-muted">
              Queue currently holds {state.queue.pending + state.queue.retrying + state.queue.processing}{' '}
              active job
              {state.queue.pending + state.queue.retrying + state.queue.processing === 1 ? '' : 's'}. The
              dashboard counts only submissions confirmed as synced.
            </p>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
