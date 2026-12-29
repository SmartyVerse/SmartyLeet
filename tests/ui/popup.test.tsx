// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { ToastProvider } from '../../src/shared/components/Toast';
import { App } from '../../src/popup/App';
import { FakeBackend, NOW, makeRecord, type PlatformMock } from '../helpers/fake-backend';

const platform = vi.hoisted<PlatformMock>(() => ({
  sendRequest: vi.fn(),
  openDashboardPage: vi.fn(),
  subscribeToStateChanges: vi.fn(),
  isExtensionContext: vi.fn(),
}));

vi.mock('../../src/shared/platform', () => platform);

function renderPopup() {
  return render(
    <ToastProvider>
      <App />
    </ToastProvider>,
  );
}

function requestsOfType(type: string) {
  return platform.sendRequest.mock.calls
    .map(([request]) => request)
    .filter((request) => request.type === type);
}

let backend: FakeBackend;

beforeEach(() => {
  vi.clearAllMocks();
  backend = new FakeBackend().install(platform);
});

afterEach(() => {
  cleanup();
});

describe('popup — disconnected and empty states', () => {
  it('shows the real empty state instead of placeholder statistics', async () => {
    renderPopup();

    expect(await screen.findByText('Not connected')).toBeInTheDocument();
    expect(
      screen.getByText('Connect GitHub to start syncing accepted submissions automatically.'),
    ).toBeInTheDocument();
    expect(screen.getByText('No repository selected')).toBeInTheDocument();
    expect(screen.getByText('GitHub is not connected yet')).toBeInTheDocument();
    expect(screen.getByText('No sync activity yet')).toBeInTheDocument();

    const stats = screen.getByLabelText('Synced problem statistics');
    for (const label of ['Total synced', 'Easy', 'Medium', 'Hard']) {
      expect(within(stats).getByText(label)).toBeInTheDocument();
    }
    expect(within(stats).getAllByText('0')).toHaveLength(4);
    expect(platform.sendRequest).toHaveBeenCalledWith({ type: 'GET_STATE' });
    expect(platform.sendRequest).toHaveBeenCalledWith({ type: 'GET_HISTORY' });
    expect(platform.subscribeToStateChanges).toHaveBeenCalledTimes(1);
  });

  it('opens the right dashboard pages from every navigation affordance', async () => {
    renderPopup();
    await screen.findByText('Not connected');

    fireEvent.click(screen.getByRole('button', { name: 'Connect GitHub' }));
    fireEvent.click(screen.getByTitle('GitHub connection'));
    fireEvent.click(screen.getByRole('button', { name: 'View all' }));
    fireEvent.click(screen.getByRole('button', { name: 'Open settings' }));
    fireEvent.click(screen.getByRole('button', { name: 'Settings' }));
    fireEvent.click(screen.getByRole('button', { name: /Open Dashboard/ }));

    const targets = platform.openDashboardPage.mock.calls.map(([route]) => route);
    expect(targets).toEqual(['github', 'github', 'activity', 'settings', 'settings', 'overview']);
  });

  it('recovers from a background worker failure with Try again', async () => {
    backend.stateError = 'The background worker did not respond.';
    renderPopup();

    expect(await screen.findByText('The background worker did not respond.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Try again' })).toBeInTheDocument();

    backend.stateError = null;
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));

    expect(await screen.findByText('Not connected')).toBeInTheDocument();
    expect(screen.queryByText('The background worker did not respond.')).not.toBeInTheDocument();
  });
});

describe('popup — connected state and actions', () => {
  it('shows the connected account, selected repository and real synced data', async () => {
    backend = new FakeBackend({
      connected: true,
      repo: true,
      stats: {
        totalProblems: 2,
        easy: 1,
        medium: 1,
        hard: 0,
        syncedSubmissions: 3,
        failedSubmissions: 0,
        pendingSubmissions: 0,
        syncRate: 100,
        lastSyncedAt: NOW - 30_000,
      },
      history: [
        makeRecord({
          submissionId: '500002',
          title: 'Add Two Numbers',
          language: 'C++',
          difficulty: 'Medium',
        }),
        makeRecord({ submissionId: '500001' }),
      ],
    }).install(platform);

    renderPopup();

    expect(await screen.findByText('Connected')).toBeInTheDocument();
    expect(screen.getByText('octocat/SmartyLeet')).toBeInTheDocument();
    expect(screen.getByText('Signed in as @octocat')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Connect GitHub' })).not.toBeInTheDocument();

    const stats = screen.getByLabelText('Synced problem statistics');
    expect(within(stats).getByText('Total synced').nextElementSibling).toHaveTextContent(/^2$/);
    expect(within(stats).getByText('Easy').nextElementSibling).toHaveTextContent(/^1$/);
    expect(within(stats).getByText('Medium').nextElementSibling).toHaveTextContent(/^1$/);
    expect(within(stats).getByText('Hard').nextElementSibling).toHaveTextContent(/^0$/);

    expect(screen.getByText('Two Sum')).toBeInTheDocument();
    expect(screen.getByText('Add Two Numbers')).toBeInTheDocument();
    expect(screen.getAllByText('Synced')).toHaveLength(2);
    expect(screen.queryByText('No sync activity yet')).not.toBeInTheDocument();
  });

  it('turns automatic sync off through the toggle and reflects the saved state', async () => {
    backend = new FakeBackend({ connected: true, repo: true }).install(platform);
    renderPopup();
    await screen.findByText('Connected');

    const toggle = screen.getByRole('switch', { name: 'Automatic synchronization' });
    expect(toggle).toHaveAttribute('aria-checked', 'true');

    fireEvent.click(toggle);

    await waitFor(() =>
      expect(requestsOfType('UPDATE_SETTINGS')).toEqual([
        { type: 'UPDATE_SETTINGS', patch: { autoSync: false } },
      ]),
    );
    await waitFor(() => expect(toggle).toHaveAttribute('aria-checked', 'false'));
    expect(await screen.findByText('Automatic sync is off.')).toBeInTheDocument();
    expect(screen.getByText('Off · use Sync Now or Manual Sync')).toBeInTheDocument();
  });

  it('runs Sync Now, applies the returned state and shows the result message', async () => {
    backend = new FakeBackend({ connected: true, repo: true }).install(platform);
    backend.syncNowMessage = 'Synced 1 submission.';
    renderPopup();
    await screen.findByText('Connected');

    fireEvent.click(screen.getByRole('button', { name: 'Sync Now' }));

    expect(await screen.findByText('Synced 1 submission.')).toBeInTheDocument();
    expect(requestsOfType('SYNC_NOW')).toHaveLength(1);
    // Initial load + the refresh after Sync Now.
    await waitFor(() => expect(requestsOfType('GET_STATE').length).toBeGreaterThanOrEqual(2));
  });

  it('prompts for reconnection when GitHub rejected the stored token', async () => {
    backend = new FakeBackend({ connected: true, repo: true, needsReauth: true }).install(platform);
    renderPopup();

    expect(await screen.findByText('Reconnect')).toBeInTheDocument();
    expect(
      screen.getByText('GitHub rejected the stored token. Reconnect to resume syncing.'),
    ).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Reconnect GitHub' })).toBeInTheDocument();
    expect(screen.queryByText('Connected')).not.toBeInTheDocument();
  });

  it('prompts for repository selection when connected without a repository', async () => {
    backend = new FakeBackend({ connected: true, repo: false }).install(platform);
    renderPopup();

    expect((await screen.findAllByText('Choose repository')).length).toBeGreaterThan(0);
    expect(
      screen.getByText('Choose or create your SmartyLeet repository to finish setup.'),
    ).toBeInTheDocument();
    expect(screen.getAllByRole('button', { name: 'Choose repository' })).toHaveLength(2);
    expect(screen.queryByText('Connected')).not.toBeInTheDocument();
  });
});
