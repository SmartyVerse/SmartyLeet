import { useEffect } from 'react';
import { AlertTriangle, RefreshCw } from 'lucide-react';
import { useExtensionState } from '../hooks/useExtensionState';
import { useHashRoute } from '../hooks/useHashRoute';
import { useTheme } from '../hooks/useTheme';
import { Logo } from '../shared/components/Logo';
import { Button } from '../shared/components/Button';
import { Spinner } from '../shared/components/Spinner';
import { Sidebar } from './components/Sidebar';
import { Topbar } from './components/Topbar';
import { OverviewPage } from './pages/OverviewPage';
import { ProblemsPage } from './pages/ProblemsPage';
import { ActivityPage } from './pages/ActivityPage';
import { LanguagesPage } from './pages/LanguagesPage';
import { GitHubPage } from './pages/GitHubPage';
import { SettingsPage } from './pages/SettingsPage';
import { AboutPage } from './pages/AboutPage';
import { getRoute, type RouteId } from './routes';
import type { PageProps } from './types';

export function App() {
  const [route, navigate] = useHashRoute();
  const { state, history, historyLoaded, loading, error, refresh, applyState } = useExtensionState();
  useTheme(state?.settings.theme);
  const routeMeta = getRoute(route);

  useEffect(() => {
    document.title = `${routeMeta.label} · SmartyLeet`;
  }, [routeMeta.label]);

  if (loading && !state) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-canvas">
        <div className="flex flex-col items-center gap-3 text-sm text-muted">
          <Spinner className="h-6 w-6" />
          <span>Loading SmartyLeet…</span>
        </div>
      </div>
    );
  }

  if (!state) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-canvas px-6">
        <div className="w-full max-w-md rounded-2xl border border-line bg-surface p-6 text-center shadow-card">
          <Logo className="justify-center" />
          <p className="mt-4 text-sm leading-relaxed text-muted">
            {error ?? 'SmartyLeet state is unavailable. Reload the extension and try again.'}
          </p>
          <Button
            className="mt-4"
            onClick={() => void refresh()}
            icon={<RefreshCw className="h-4 w-4" aria-hidden="true" />}
          >
            Try again
          </Button>
        </div>
      </div>
    );
  }

  const pageProps: PageProps = { state, history, historyLoaded, applyState, refresh };

  const renderPage = (active: RouteId) => {
    switch (active) {
      case 'overview':
        return <OverviewPage {...pageProps} onNavigate={navigate} />;
      case 'problems':
        return <ProblemsPage {...pageProps} />;
      case 'activity':
        return <ActivityPage {...pageProps} />;
      case 'languages':
        return <LanguagesPage {...pageProps} />;
      case 'github':
        return <GitHubPage {...pageProps} />;
      case 'settings':
        return <SettingsPage {...pageProps} />;
      case 'about':
        return <AboutPage {...pageProps} />;
      default:
        return <OverviewPage {...pageProps} onNavigate={navigate} />;
    }
  };

  return (
    <div className="flex min-h-screen bg-canvas text-ink">
      <Sidebar route={route} github={state.github} onNavigate={navigate} />
      <div className="flex min-w-0 flex-1 flex-col">
        <Topbar route={route} onNavigate={navigate} />
        <main className="mx-auto w-full max-w-7xl flex-1 px-4 py-6 sm:px-6 lg:px-8 lg:py-8">
          {error && (
            <div
              role="alert"
              className="mb-5 flex flex-col gap-3 rounded-2xl border border-warning/30 bg-warning-soft px-4 py-3 text-sm text-ink sm:flex-row sm:items-center sm:justify-between"
            >
              <span className="flex items-start gap-2">
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-warning" aria-hidden="true" />
                {error}
              </span>
              <Button size="sm" variant="secondary" onClick={() => void refresh()}>
                Refresh
              </Button>
            </div>
          )}

          <div key={route} className="animate-fade-up">
            {renderPage(route)}
          </div>
        </main>
        <footer className="border-t border-line px-4 py-4 text-center text-[11px] text-muted sm:px-6 lg:px-8">
          SmartyLeet v{state.version} · Local-first · No telemetry · Not affiliated with LeetCode or GitHub
        </footer>
      </div>
    </div>
  );
}
