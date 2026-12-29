import type { PublicGitHubState } from '../../types';
import { Logo } from '../../shared/components/Logo';
import { GitHubIcon } from '../../shared/components/icons';
import { cn } from '../../utils/cn';
import { ROUTES, routeHref, type RouteId } from '../routes';

interface SidebarProps {
  route: RouteId;
  github: PublicGitHubState;
  onNavigate: (route: RouteId) => void;
}

export function Sidebar({ route, github, onNavigate }: SidebarProps) {
  const groups: Array<{ label: string; items: typeof ROUTES }> = [
    { label: 'Workspace', items: ROUTES.filter((item) => item.group === 'main') },
    { label: 'Manage', items: ROUTES.filter((item) => item.group === 'manage') },
  ];

  const connectionLabel = github.needsReauth
    ? 'Reconnect GitHub'
    : !github.connected
      ? 'GitHub not connected'
      : !github.repo
        ? 'Choose a repository'
        : github.repo.fullName;

  return (
    <aside className="sticky top-0 hidden h-screen w-[248px] shrink-0 flex-col border-r border-line bg-surface lg:flex">
      <div className="px-5 pb-5 pt-6">
        <Logo />
      </div>

      <nav aria-label="Dashboard sections" className="flex-1 space-y-5 overflow-y-auto px-3 pb-4">
        {groups.map((group) => (
          <div key={group.label}>
            <p className="px-3 pb-1.5 text-[10px] font-semibold uppercase tracking-[0.14em] text-muted">
              {group.label}
            </p>
            <ul className="space-y-0.5">
              {group.items.map((item) => {
                const active = item.id === route;
                const Icon = item.icon;
                return (
                  <li key={item.id}>
                    <a
                      href={routeHref(item.id)}
                      aria-current={active ? 'page' : undefined}
                      onClick={(event) => {
                        event.preventDefault();
                        onNavigate(item.id);
                      }}
                      className={cn(
                        'group flex items-center gap-2.5 rounded-xl px-3 py-2 text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/50',
                        active
                          ? 'bg-primary-soft text-primary'
                          : 'text-muted hover:bg-surface-2 hover:text-ink',
                      )}
                    >
                      <Icon className="h-[18px] w-[18px] shrink-0" aria-hidden="true" />
                      <span className="flex-1">{item.label}</span>
                      {item.id === 'github' && github.needsReauth && (
                        <span className="h-2 w-2 rounded-full bg-warning" aria-label="Attention needed" />
                      )}
                    </a>
                  </li>
                );
              })}
            </ul>
          </div>
        ))}
      </nav>

      <div className="p-3">
        <a
          href={routeHref('github')}
          onClick={(event) => {
            event.preventDefault();
            onNavigate('github');
          }}
          className={cn(
            'block rounded-xl border px-3 py-2.5 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/50',
            github.needsReauth
              ? 'border-warning/30 bg-warning-soft'
              : 'border-line bg-surface-2/60 hover:bg-surface-2',
          )}
        >
          <div className="flex items-center gap-2">
            <GitHubIcon className="h-3.5 w-3.5 shrink-0 text-muted" />
            <span className="text-[11px] font-semibold uppercase tracking-wider text-muted">GitHub</span>
            <span
              className={cn(
                'ml-auto h-1.5 w-1.5 rounded-full',
                github.needsReauth
                  ? 'bg-warning'
                  : github.connected && github.repo
                    ? 'bg-success'
                    : github.connected
                      ? 'bg-warning'
                      : 'bg-muted/50',
              )}
              aria-hidden="true"
            />
          </div>
          <p className="mt-1 truncate text-xs font-medium text-ink" title={connectionLabel}>
            {connectionLabel}
          </p>
          {github.account && <p className="truncate text-[11px] text-muted">@{github.account.login}</p>}
        </a>
        <p className="mt-3 px-1 text-[10px] leading-4 text-muted">
          SmartyLeet v1.0 · Local-first
          <br />
          by SmartyVerse
        </p>
      </div>
    </aside>
  );
}
