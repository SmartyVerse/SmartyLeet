import type { ComponentType } from 'react';
import { Code2, History, Info, LayoutDashboard, LibraryBig, Settings2 } from 'lucide-react';
import { GitHubIcon } from '../shared/components/icons';

type RouteIcon = ComponentType<{ className?: string; 'aria-hidden'?: boolean | 'true' | 'false' }>;

export type RouteId = 'overview' | 'problems' | 'activity' | 'languages' | 'github' | 'settings' | 'about';

export interface DashboardRoute {
  id: RouteId;
  label: string;
  description: string;
  icon: RouteIcon;
  group: 'main' | 'manage';
}

export const ROUTES: DashboardRoute[] = [
  {
    id: 'overview',
    label: 'Overview',
    description: 'Sync health, statistics and recent uploads',
    icon: LayoutDashboard,
    group: 'main',
  },
  {
    id: 'problems',
    label: 'Problems',
    description: 'Every problem with a synced or pending submission',
    icon: LibraryBig,
    group: 'main',
  },
  {
    id: 'activity',
    label: 'Activity',
    description: 'Sync timeline, retries and error details',
    icon: History,
    group: 'main',
  },
  {
    id: 'languages',
    label: 'Languages',
    description: 'Which languages you solve in',
    icon: Code2,
    group: 'main',
  },
  {
    id: 'github',
    label: 'GitHub',
    description: 'Connection, repository and write access',
    icon: GitHubIcon,
    group: 'manage',
  },
  {
    id: 'settings',
    label: 'Settings',
    description: 'Automation, duplicates, folders and local data',
    icon: Settings2,
    group: 'manage',
  },
  {
    id: 'about',
    label: 'About',
    description: 'Version, privacy and support',
    icon: Info,
    group: 'manage',
  },
];

export function parseRouteHash(hash: string): RouteId {
  const normalized = hash.replace(/^#\/?/, '').split(/[?/]/)[0]?.toLowerCase() ?? '';
  return ROUTES.some((route) => route.id === normalized) ? (normalized as RouteId) : 'overview';
}

export function routeHref(route: RouteId): string {
  return `#/${route}`;
}

export function getRoute(route: RouteId): DashboardRoute {
  return ROUTES.find((item) => item.id === route) ?? ROUTES[0];
}
