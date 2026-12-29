import { Logo } from '../../shared/components/Logo';
import { cn } from '../../utils/cn';
import { ROUTES, type RouteId } from '../routes';

interface TopbarProps {
  route: RouteId;
  onNavigate: (route: RouteId) => void;
}

/** Mobile/tablet header: compact brand row plus horizontally scrollable section tabs. */
export function Topbar({ route, onNavigate }: TopbarProps) {
  return (
    <header className="sticky top-0 z-30 border-b border-line bg-surface/95 backdrop-blur lg:hidden">
      <div className="flex items-center justify-between px-4 pb-2 pt-3">
        <Logo compact />
        <span className="text-[11px] font-medium text-muted">by SmartyVerse</span>
      </div>
      <nav aria-label="Dashboard sections" className="overflow-x-auto px-3 pb-2">
        <ul className="flex w-max gap-1">
          {ROUTES.map((item) => {
            const active = item.id === route;
            const Icon = item.icon;
            return (
              <li key={item.id}>
                <a
                  href={`#/${item.id}`}
                  aria-current={active ? 'page' : undefined}
                  onClick={(event) => {
                    event.preventDefault();
                    onNavigate(item.id);
                  }}
                  className={cn(
                    'inline-flex items-center gap-1.5 whitespace-nowrap rounded-lg px-2.5 py-1.5 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/50',
                    active ? 'bg-primary-soft text-primary' : 'text-muted hover:bg-surface-2 hover:text-ink',
                  )}
                >
                  <Icon className="h-3.5 w-3.5" aria-hidden="true" />
                  {item.label}
                </a>
              </li>
            );
          })}
        </ul>
      </nav>
    </header>
  );
}
