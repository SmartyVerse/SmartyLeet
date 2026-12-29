import { ArrowUpRight, BookOpen, Bug, ExternalLink, Heart, Lock, ShieldCheck, Sparkles } from 'lucide-react';
import { BRAND_GITHUB_URL, BRAND_ISSUES_URL, BRAND_NAME, BRAND_REPO_URL } from '../../shared/constants';
import { PageHeader } from '../../shared/components/PageHeader';
import { Card, CardContent, CardHeader } from '../../shared/components/Card';
import { LogoMark } from '../../shared/components/Logo';
import { GitHubIcon } from '../../shared/components/icons';
import type { PageProps } from '../types';

const PERMISSIONS = [
  {
    name: 'storage',
    why: 'Saves your settings, GitHub token, sync queue and history locally in this browser.',
  },
  {
    name: 'alarms',
    why: 'Wakes the background worker when a queued upload is due for an automatic retry.',
  },
  {
    name: 'notifications',
    why: 'Shows optional desktop notifications for successful uploads, permanent failures and expired tokens.',
  },
  {
    name: 'leetcode.com',
    why: 'Runs the content scripts that detect Accepted submissions and fetch your own submission details.',
  },
  {
    name: 'api.github.com',
    why: 'Validates your token and commits solutions, README.md and metadata.json to your repository.',
  },
];

export function AboutPage({ state }: PageProps) {
  const externalLink =
    'inline-flex items-center gap-1.5 text-sm font-medium text-primary hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/50 rounded';

  return (
    <div className="space-y-5">
      <PageHeader
        title="About"
        description="SmartyLeet is a local-first Chrome extension that turns accepted LeetCode solutions into a clean, organized GitHub repository."
      />

      <Card>
        <CardContent className="flex flex-col gap-5 pt-5 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-center gap-4">
            <LogoMark className="h-14 w-14" />
            <div>
              <h2 className="text-lg font-semibold tracking-tight text-ink">SmartyLeet</h2>
              <p className="text-sm text-muted">
                Version {state.version} · by {BRAND_NAME}
              </p>
              <p className="mt-1 text-xs text-muted">MIT License · © 2026 {BRAND_NAME}</p>
            </div>
          </div>
          <div className="flex flex-wrap gap-2">
            <a
              href={BRAND_REPO_URL}
              target="_blank"
              rel="noreferrer noopener"
              className="inline-flex h-10 items-center justify-center gap-2 rounded-xl border border-line bg-surface-2 px-4 text-sm font-medium text-ink transition-colors hover:bg-line/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/50"
            >
              <BookOpen className="h-4 w-4" aria-hidden="true" />
              Documentation
              <ExternalLink className="h-3.5 w-3.5 text-muted" aria-hidden="true" />
            </a>
            <a
              href={BRAND_ISSUES_URL}
              target="_blank"
              rel="noreferrer noopener"
              className="inline-flex h-10 items-center justify-center gap-2 rounded-xl border border-line bg-transparent px-4 text-sm font-medium text-ink transition-colors hover:bg-surface-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/50"
            >
              <Bug className="h-4 w-4" aria-hidden="true" />
              Report an issue
            </a>
          </div>
        </CardContent>
      </Card>

      <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
        <Card>
          <CardHeader
            title="What SmartyLeet does"
            icon={<Sparkles className="h-4 w-4" aria-hidden="true" />}
          />
          <CardContent className="space-y-3 text-sm leading-relaxed text-muted">
            <p>
              When LeetCode confirms that <span className="font-medium text-ink">your own</span> submission is{' '}
              <span className="font-medium text-ink">Accepted</span>, SmartyLeet retrieves the exact source
              code you submitted and queues it for upload.
            </p>
            <p>
              The background worker commits three files to your dedicated GitHub repository:{' '}
              <code className="rounded bg-surface-2 px-1 py-0.5 font-mono text-xs text-ink">
                solution.ext
              </code>{' '}
              (byte-for-byte source), a generated{' '}
              <code className="rounded bg-surface-2 px-1 py-0.5 font-mono text-xs text-ink">README.md</code>{' '}
              linking to the problem, and{' '}
              <code className="rounded bg-surface-2 px-1 py-0.5 font-mono text-xs text-ink">
                metadata.json
              </code>
              .
            </p>
            <p>
              Everything runs in your browser: there is no SmartyVerse backend, no telemetry, no analytics and
              no paid service. SmartyLeet talks only to{' '}
              <span className="font-medium text-ink">leetcode.com</span> (using the session you are already
              signed in to) and <span className="font-medium text-ink">api.github.com</span>.
            </p>
          </CardContent>
        </Card>

        <Card>
          <CardHeader
            title="Your data stays local"
            icon={<ShieldCheck className="h-4 w-4" aria-hidden="true" />}
          />
          <CardContent className="space-y-3 text-sm leading-relaxed text-muted">
            <p>
              GitHub tokens are handled only by the background service worker. They are never exposed to
              LeetCode pages, never returned to the popup or dashboard, never written to exports, and never
              logged.
            </p>
            <p className="flex items-start gap-2 rounded-xl border border-warning/25 bg-warning-soft px-3.5 py-3 text-xs leading-relaxed text-ink">
              <Lock className="mt-0.5 h-4 w-4 shrink-0 text-warning" aria-hidden="true" />
              <span>
                Chrome extension storage is not encrypted. Anyone with access to your unlocked browser profile
                can read stored extension data. Use a fine-grained token limited to your solutions repository,
                and disconnect or clear local data on shared computers.
              </span>
            </p>
            <p className="text-xs">
              Full details are in{' '}
              <code className="rounded bg-surface-2 px-1 py-0.5 font-mono text-[11px] text-ink">
                PRIVACY.md
              </code>{' '}
              in the SmartyLeet repository.
            </p>
          </CardContent>
        </Card>
      </div>

      <Card>
        <CardHeader
          title="Permissions explained"
          description="SmartyLeet requests only what it needs. It has no host access to any other website."
          icon={<Lock className="h-4 w-4" aria-hidden="true" />}
        />
        <CardContent>
          <dl className="grid grid-cols-1 gap-x-6 gap-y-3 md:grid-cols-2">
            {PERMISSIONS.map((permission) => (
              <div
                key={permission.name}
                className="rounded-xl border border-line bg-surface-2/40 px-3.5 py-3"
              >
                <dt className="font-mono text-xs font-semibold text-ink">{permission.name}</dt>
                <dd className="mt-1 text-xs leading-relaxed text-muted">{permission.why}</dd>
              </div>
            ))}
          </dl>
        </CardContent>
      </Card>

      <Card>
        <CardHeader title="Links & support" icon={<GitHubIcon className="h-4 w-4" />} />
        <CardContent className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          <a href={BRAND_GITHUB_URL} target="_blank" rel="noreferrer noopener" className={externalLink}>
            <Heart className="h-3.5 w-3.5" aria-hidden="true" />
            {BRAND_NAME} on GitHub
            <ArrowUpRight className="h-3.5 w-3.5" aria-hidden="true" />
          </a>
          <a href={BRAND_REPO_URL} target="_blank" rel="noreferrer noopener" className={externalLink}>
            <BookOpen className="h-3.5 w-3.5" aria-hidden="true" />
            SmartyLeet documentation
            <ArrowUpRight className="h-3.5 w-3.5" aria-hidden="true" />
          </a>
          <a href={BRAND_ISSUES_URL} target="_blank" rel="noreferrer noopener" className={externalLink}>
            <Bug className="h-3.5 w-3.5" aria-hidden="true" />
            Issues & bug reports
            <ArrowUpRight className="h-3.5 w-3.5" aria-hidden="true" />
          </a>
        </CardContent>
      </Card>
    </div>
  );
}
