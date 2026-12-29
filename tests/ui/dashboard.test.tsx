// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { ToastProvider } from '../../src/shared/components/Toast';
import { App } from '../../src/dashboard/App';
import { NOW, FakeBackend, makeRecord, type PlatformMock } from '../helpers/fake-backend';

const platform = vi.hoisted<PlatformMock>(() => ({
  sendRequest: vi.fn(),
  openDashboardPage: vi.fn(),
  subscribeToStateChanges: vi.fn(),
  isExtensionContext: vi.fn(),
}));

vi.mock('../../src/shared/platform', () => platform);

function renderAt(hash: string) {
  window.history.replaceState(null, '', `/${hash}`);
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

/** Sidebar and the mobile topbar both render every route link; click the sidebar one. */
function clickNav(label: string) {
  fireEvent.click(screen.getAllByRole('link', { name: label })[0]);
}

beforeEach(() => {
  vi.clearAllMocks();
  window.scrollTo = vi.fn() as unknown as typeof window.scrollTo;
  window.history.replaceState(null, '', '/');
  document.documentElement.className = '';
  URL.createObjectURL = vi.fn(() => 'blob:smartyleet-export');
  URL.revokeObjectURL = vi.fn();
  new FakeBackend().install(platform);
});

afterEach(() => {
  cleanup();
});

describe('dashboard shell and overview', () => {
  it('shows real empty states, setup guidance and hash navigation between pages', async () => {
    renderAt('#/overview');

    expect(await screen.findByRole('heading', { level: 1, name: 'Overview' })).toBeInTheDocument();
    expect(document.title).toBe('Overview · SmartyLeet');

    // No repository is connected, so real setup guidance is shown instead of fake data.
    expect(
      screen.getByText(
        'Connect GitHub and select a dedicated repository. After that, every accepted LeetCode submission syncs automatically.',
      ),
    ).toBeInTheDocument();
    expect(screen.getByText('No submissions synced yet')).toBeInTheDocument();
    expect(screen.getByText('No languages yet')).toBeInTheDocument();
    expect(screen.getByText('Problems synced').nextElementSibling).toHaveTextContent(/^0$/);
    expect(screen.getByText('Synced submissions').nextElementSibling).toHaveTextContent(/^0$/);
    expect(screen.getByText('Sync success rate').nextElementSibling).toHaveTextContent('—');
    expect(screen.getByText('The queue is empty.')).toBeInTheDocument();

    // Navigating via the hash router updates the page and the document title.
    clickNav('Settings');
    expect(await screen.findByRole('heading', { level: 1, name: 'Settings' })).toBeInTheDocument();
    expect(document.title).toBe('Settings · SmartyLeet');
    expect(window.location.hash).toBe('#/settings');

    clickNav('About');
    expect(await screen.findByRole('heading', { level: 1, name: 'About' })).toBeInTheDocument();
    expect(screen.getByText('Version 1.0.1 · by SmartyVerse')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Documentation' })).toHaveAttribute(
      'href',
      'https://github.com/SmartyVerse/SmartyLeet',
    );
    expect(screen.getByText(/Chrome extension storage is not encrypted/)).toBeInTheDocument();

    clickNav('GitHub');
    expect(await screen.findByRole('heading', { level: 1, name: 'GitHub' })).toBeInTheDocument();
    expect(screen.getByLabelText('GitHub fine-grained personal access token')).toBeInTheDocument();
    expect(requestsOfType('LIST_REPOSITORIES')).toHaveLength(0);
  });

  it('shows synced history on the overview and lets the user filter problems', async () => {
    new FakeBackend({
      connected: true,
      repo: true,
      settings: { autoSync: true },
      stats: {
        totalProblems: 2,
        easy: 1,
        medium: 1,
        hard: 0,
        syncedSubmissions: 2,
        failedSubmissions: 0,
        pendingSubmissions: 0,
        syncRate: 100,
        lastSyncedAt: NOW - 30_000,
      },
      history: [
        makeRecord({
          submissionId: '500002',
          title: 'Add Two Numbers',
          problemSlug: 'add-two-numbers',
          difficulty: 'Medium',
          language: 'C++',
          languageId: 'cpp',
          updatedAt: NOW - 20_000,
          github: {
            path: 'Medium/Add-Two-Numbers/solution.cpp',
            url: 'https://github.com/octocat/SmartyLeet/blob/main/Medium/Add-Two-Numbers/solution.cpp',
            fileName: 'solution.cpp',
            commitSha: 'def456',
            commitUrl: 'https://github.com/octocat/SmartyLeet/commit/def456',
            files: {
              solution: 'Medium/Add-Two-Numbers/solution.cpp',
              readme: 'Medium/Add-Two-Numbers/README.md',
              metadata: 'Medium/Add-Two-Numbers/metadata.json',
            },
          },
        }),
        makeRecord({ submissionId: '500001' }),
      ],
    }).install(platform);

    renderAt('#/overview');
    expect(await screen.findByRole('heading', { level: 1, name: 'Overview' })).toBeInTheDocument();

    expect(screen.queryByText(/Connect GitHub and select a dedicated repository/)).not.toBeInTheDocument();
    expect(screen.getAllByText('octocat/SmartyLeet').length).toBeGreaterThan(0);
    expect(screen.getByText('Problems synced').nextElementSibling).toHaveTextContent(/^2$/);
    expect(screen.getByText('Synced submissions').nextElementSibling).toHaveTextContent(/^2$/);
    expect(screen.getByText('Sync success rate').nextElementSibling).toHaveTextContent(/^100%$/);
    expect(screen.getAllByText('Two Sum').length).toBeGreaterThan(0);
    expect(screen.getAllByText('Add Two Numbers').length).toBeGreaterThan(0);
    expect(screen.getByText('Python3')).toBeInTheDocument();
    expect(screen.getByText('C++')).toBeInTheDocument();
    expect(screen.getAllByRole('link', { name: 'View file' })).toHaveLength(2);

    clickNav('Problems');
    expect(await screen.findByRole('heading', { level: 1, name: 'Problems' })).toBeInTheDocument();
    expect(screen.getByText('Showing 2 of 2 problems.')).toBeInTheDocument();
    expect(screen.getByText('Easy/Two-Sum/solution.py')).toBeInTheDocument();
    expect(screen.getByText('Medium/Add-Two-Numbers/solution.cpp')).toBeInTheDocument();
    expect(screen.getAllByRole('link', { name: 'Open on LeetCode' })).toHaveLength(2);
    expect(screen.getAllByRole('link', { name: 'View solution' })).toHaveLength(2);

    // Filtering uses the real records and shows a genuine empty-filter state.
    fireEvent.change(screen.getByRole('searchbox', { name: 'Search problems' }), {
      target: { value: 'zig' },
    });
    expect(screen.getByText('Showing 0 of 2 problems matching your filters.')).toBeInTheDocument();
    expect(screen.getByText('No problems match these filters')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Reset filters' }));
    expect(screen.getByText('Showing 2 of 2 problems.')).toBeInTheDocument();

    clickNav('Activity');
    expect(await screen.findByRole('heading', { level: 1, name: 'Activity' })).toBeInTheDocument();
    expect(screen.getByText('Two Sum')).toBeInTheDocument();
    expect(screen.getByText('Add Two Numbers')).toBeInTheDocument();
    expect(screen.getAllByRole('link', { name: 'Commit' })).toHaveLength(2);
    expect(screen.getByText('Queue: 0 pending · 0 retrying · 0 processing')).toBeInTheDocument();

    clickNav('Languages');
    expect(await screen.findByRole('heading', { level: 1, name: 'Languages' })).toBeInTheDocument();
    expect(screen.getByText('2 synced submissions across 2 languages.')).toBeInTheDocument();
    expect(screen.getByText('Rust')).toBeInTheDocument();
    expect(screen.queryByText('Nothing synced yet')).not.toBeInTheDocument();
  });

  it('retries a failed submission from the activity timeline and refreshes the data', async () => {
    new FakeBackend({
      connected: true,
      repo: true,
      history: [
        makeRecord({
          submissionId: '500009',
          status: 'failed',
          syncedAt: undefined,
          github: undefined,
          attempts: 5,
          error: { code: 'GITHUB_SERVER_ERROR', message: 'GitHub returned an error (500).', retryable: true },
        }),
      ],
    }).install(platform);

    renderAt('#/activity');
    expect(await screen.findByRole('heading', { level: 1, name: 'Activity' })).toBeInTheDocument();
    expect(screen.getByText('GitHub returned an error (500).')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Retry sync' }));

    await waitFor(() =>
      expect(requestsOfType('RETRY_JOB')).toEqual([{ type: 'RETRY_JOB', submissionId: '500009' }]),
    );
    expect(await screen.findByText('Submission 500009 queued for another sync attempt.')).toBeInTheDocument();
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Retry sync' })).not.toBeInTheDocument());
    expect(screen.queryByText('GitHub returned an error (500).')).not.toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Commit' })).toBeInTheDocument();
  });
});

describe('GitHub page', () => {
  it('connects with a pasted token, lists repositories and selects a writable one', async () => {
    renderAt('#/github');
    expect(await screen.findByRole('heading', { level: 1, name: 'GitHub' })).toBeInTheDocument();

    const token = 'github_pat_FAKE_TOKEN_FOR_UI_TESTS_1234567890';
    const input = screen.getByLabelText('GitHub fine-grained personal access token');
    expect(input).toHaveAttribute('type', 'password');

    fireEvent.click(screen.getByRole('button', { name: 'Show token' }));
    expect(input).toHaveAttribute('type', 'text');

    fireEvent.change(input, { target: { value: `  ${token}  ` } });
    fireEvent.click(screen.getByRole('button', { name: 'Connect GitHub' }));

    await waitFor(() =>
      expect(requestsOfType('CONNECT_GITHUB')).toEqual([{ type: 'CONNECT_GITHUB', token }]),
    );

    // Connected view + repository list loaded from the backend.
    expect(await screen.findByRole('button', { name: 'Test connection' })).toBeInTheDocument();
    expect(screen.getAllByText('@octocat').length).toBeGreaterThan(0);
    expect(screen.getByText('Token verified')).toBeInTheDocument();
    expect(await screen.findByText('read-only-notes')).toBeInTheDocument();
    expect(
      screen.getByText('No repository selected yet. Pick one from the list below or create a new one.'),
    ).toBeInTheDocument();
    expect(requestsOfType('LIST_REPOSITORIES')).toHaveLength(1);
    // The token form is unmounted once connected, and the token never appears in the DOM.
    expect(screen.queryByLabelText('GitHub fine-grained personal access token')).not.toBeInTheDocument();
    expect(document.body.innerHTML).not.toContain(token);

    const readOnlyRow = screen.getByText('read-only-notes').closest('li');
    expect(readOnlyRow).not.toBeNull();
    expect(within(readOnlyRow as HTMLElement).getByRole('button', { name: 'Select' })).toBeDisabled();
    expect(within(readOnlyRow as HTMLElement).getByText('Read-only')).toBeInTheDocument();

    const selectButtons = screen.getAllByRole('button', { name: 'Select' }) as HTMLButtonElement[];
    const writableButton = selectButtons.find((button) => !button.disabled);
    expect(writableButton).toBeDefined();
    fireEvent.click(writableButton as HTMLButtonElement);

    await waitFor(() =>
      expect(requestsOfType('SELECT_REPOSITORY')).toEqual([
        { type: 'SELECT_REPOSITORY', owner: 'octocat', name: 'SmartyLeet' },
      ]),
    );
    expect(await screen.findByText('Push access')).toBeInTheDocument();
    expect(screen.getByText('Current')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /Open on GitHub/ })).toHaveAttribute(
      'href',
      'https://github.com/octocat/SmartyLeet',
    );

    fireEvent.click(screen.getByRole('button', { name: 'Test connection' }));
    // Shown both inline in the connection card and as a toast.
    expect(
      (await screen.findAllByText('GitHub connection is valid and write access was verified.')).length,
    ).toBeGreaterThan(0);
    expect(requestsOfType('TEST_CONNECTION')).toHaveLength(1);
  });

  it('reports an invalid token without storing it or leaving the connect form', async () => {
    renderAt('#/github');
    await screen.findByRole('heading', { level: 1, name: 'GitHub' });

    const badToken = 'github_pat_invalid_token_for_tests';
    fireEvent.change(screen.getByLabelText('GitHub fine-grained personal access token'), {
      target: { value: badToken },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Connect GitHub' }));

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'GitHub did not accept this token. Check that it has not expired and was copied completely.',
    );
    expect(screen.getByLabelText('GitHub fine-grained personal access token')).toBeInTheDocument();
    expect(screen.queryByText('@octocat')).not.toBeInTheDocument();
    expect(requestsOfType('LIST_REPOSITORIES')).toHaveLength(0);
  });

  it('creates a confirmed repository from the dialog and selects it', async () => {
    new FakeBackend({ connected: true, repo: true }).install(platform);
    renderAt('#/github');
    await screen.findByRole('heading', { level: 1, name: 'GitHub' });
    await screen.findByText('read-only-notes');

    fireEvent.click(screen.getByRole('button', { name: 'Create repository' }));
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByText('Create a GitHub repository')).toBeInTheDocument();
    expect(within(dialog).getByLabelText('Repository name')).toHaveValue('SmartyLeet');

    fireEvent.change(within(dialog).getByLabelText('Repository name'), {
      target: { value: 'LeetCode-Archive' },
    });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Create repository' }));

    await waitFor(() =>
      expect(requestsOfType('CREATE_REPOSITORY')).toEqual([
        { type: 'CREATE_REPOSITORY', name: 'LeetCode-Archive', isPrivate: true, confirmed: true },
      ]),
    );
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(
      await screen.findByText('Repository octocat/LeetCode-Archive was created and selected.'),
    ).toBeInTheDocument();
    expect(screen.getAllByText('octocat/LeetCode-Archive').length).toBeGreaterThan(0);
  });

  it('disconnects only after confirmation in the dialog', async () => {
    new FakeBackend({ connected: true, repo: true }).install(platform);
    renderAt('#/github');
    await screen.findByRole('button', { name: 'Test connection' });

    fireEvent.click(screen.getByRole('button', { name: 'Disconnect' }));
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByText('Disconnect GitHub?')).toBeInTheDocument();
    expect(requestsOfType('DISCONNECT_GITHUB')).toHaveLength(0);

    fireEvent.click(within(dialog).getByRole('button', { name: 'Disconnect' }));

    await waitFor(() => expect(requestsOfType('DISCONNECT_GITHUB')).toHaveLength(1));
    expect(
      await screen.findByText('GitHub disconnected and the stored token was deleted from this browser.'),
    ).toBeInTheDocument();
    expect(await screen.findByRole('button', { name: 'Connect GitHub' })).toBeInTheDocument();
    expect(screen.queryByText('@octocat')).not.toBeInTheDocument();
  });

  it('shows the reconnect banner and form when the token needs re-authentication', async () => {
    new FakeBackend({ connected: true, repo: true, needsReauth: true }).install(platform);
    renderAt('#/github');

    expect(await screen.findByText('GitHub rejected the stored token.')).toBeInTheDocument();
    expect(screen.getByText('Reconnect required')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Reconnect GitHub' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Create repository' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Update token' })).not.toBeInTheDocument();
  });

  it('keeps write-permission guidance visible with a link to manage tokens when selection fails', async () => {
    const backend = new FakeBackend({ connected: true, repo: false }).install(platform);
    backend.selectError = {
      code: 'GITHUB_PERMISSION_DENIED',
      message:
        'The token cannot write to this repository. On GitHub, edit the fine-grained token and set Repository permissions → Contents: Read and write for this repository (organization repositories may also require owner approval). Then reconnect the token here and select the repository again.',
    };
    renderAt('#/github');
    await screen.findByRole('heading', { level: 1, name: 'GitHub' });
    await screen.findByText('read-only-notes');

    const selectButtons = screen.getAllByRole('button', { name: 'Select' }) as HTMLButtonElement[];
    const writableButton = selectButtons.find((button) => !button.disabled);
    expect(writableButton).toBeDefined();
    fireEvent.click(writableButton as HTMLButtonElement);

    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent('The token cannot write to this repository.');
    expect(alert).toHaveTextContent('Contents: Read and write');
    expect(within(alert).getByRole('link', { name: /Manage tokens on GitHub/ })).toHaveAttribute(
      'href',
      'https://github.com/settings/personal-access-tokens',
    );
    expect(requestsOfType('SELECT_REPOSITORY')).toHaveLength(1);
    // No repository was selected and the guidance stays on screen.
    expect(screen.queryByText('Current')).not.toBeInTheDocument();
    expect(screen.getByRole('alert')).toBeInTheDocument();
  });

  it('lets a connected user replace the token without disconnecting', async () => {
    new FakeBackend({ connected: true, repo: true }).install(platform);
    renderAt('#/github');
    await screen.findByRole('heading', { level: 1, name: 'GitHub' });
    await screen.findByText('read-only-notes');

    expect(screen.queryByLabelText('GitHub fine-grained personal access token')).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Update token' }));

    const input = await screen.findByLabelText('GitHub fine-grained personal access token');
    const newToken = 'github_pat_NEW_TOKEN_FOR_UI_TESTS_1234567890';
    fireEvent.change(input, { target: { value: newToken } });
    fireEvent.click(screen.getByRole('button', { name: 'Save token' }));

    await waitFor(() =>
      expect(requestsOfType('CONNECT_GITHUB')).toEqual([{ type: 'CONNECT_GITHUB', token: newToken }]),
    );
    expect(
      await screen.findByText(
        'Connected to GitHub as @octocat. Repository octocat/SmartyLeet is still selected.',
      ),
    ).toBeInTheDocument();
    await waitFor(() =>
      expect(screen.queryByLabelText('GitHub fine-grained personal access token')).not.toBeInTheDocument(),
    );
    expect(screen.getByRole('button', { name: 'Update token' })).toBeInTheDocument();
    expect(document.body.innerHTML).not.toContain(newToken);
  });
});

describe('Settings page', () => {
  it('saves automation, layout, duplicate and theme settings through the background worker', async () => {
    new FakeBackend({ connected: true, repo: true }).install(platform);
    renderAt('#/settings');
    expect(await screen.findByRole('heading', { level: 1, name: 'Settings' })).toBeInTheDocument();

    const autoSync = screen.getByRole('switch', { name: 'Automatic sync' });
    expect(autoSync).toHaveAttribute('aria-checked', 'true');
    fireEvent.click(autoSync);
    await waitFor(() =>
      expect(requestsOfType('UPDATE_SETTINGS')).toContainEqual({
        type: 'UPDATE_SETTINGS',
        patch: { autoSync: false },
      }),
    );
    await waitFor(() => expect(autoSync).toHaveAttribute('aria-checked', 'false'));

    fireEvent.change(screen.getByLabelText('Folder structure'), { target: { value: 'language' } });
    await waitFor(() =>
      expect(requestsOfType('UPDATE_SETTINGS')).toContainEqual({
        type: 'UPDATE_SETTINGS',
        patch: { folderStructure: 'language' },
      }),
    );
    expect(await screen.findByText('Python/Easy/Two-Sum/solution.py')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('radio', { name: /Overwrite/ }));
    await waitFor(() =>
      expect(requestsOfType('UPDATE_SETTINGS')).toContainEqual({
        type: 'UPDATE_SETTINGS',
        patch: { duplicateStrategy: 'overwrite' },
      }),
    );

    fireEvent.click(screen.getByRole('button', { name: 'Dark' }));
    await waitFor(() =>
      expect(requestsOfType('UPDATE_SETTINGS')).toContainEqual({
        type: 'UPDATE_SETTINGS',
        patch: { theme: 'dark' },
      }),
    );
    await waitFor(() => expect(document.documentElement).toHaveClass('dark'));
    expect(screen.getByRole('button', { name: 'Dark' })).toHaveAttribute('aria-pressed', 'true');
  });

  it('validates manual sync input before sending it and supports an ID-based manual sync', async () => {
    new FakeBackend({ connected: true, repo: true }).install(platform);
    renderAt('#/settings');
    await screen.findByRole('heading', { level: 1, name: 'Settings' });

    const idInput = screen.getByLabelText(/Submission ID/);
    fireEvent.change(idInput, { target: { value: 'not-a-number' } });
    fireEvent.click(screen.getByRole('button', { name: 'Manual Sync' }));

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Submission ID must be a positive number, for example 1234567890.',
    );
    expect(requestsOfType('MANUAL_SYNC')).toHaveLength(0);

    fireEvent.change(idInput, { target: { value: '1234567890' } });
    fireEvent.click(screen.getByRole('button', { name: 'Manual Sync' }));

    await waitFor(() =>
      expect(requestsOfType('MANUAL_SYNC')).toEqual([{ type: 'MANUAL_SYNC', submissionId: '1234567890' }]),
    );
    expect(await screen.findByText('Manual sync finished for submission 1234567890.')).toBeInTheDocument();
    await waitFor(() => expect(idInput).toHaveValue(''));
  });

  it('exports data without tokens or code and clears all local data only after confirmation', async () => {
    new FakeBackend({
      connected: true,
      repo: true,
      history: [makeRecord({ submissionId: '500001' })],
    }).install(platform);
    const clickSpy = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => undefined);
    renderAt('#/settings');
    await screen.findByRole('heading', { level: 1, name: 'Settings' });

    fireEvent.click(screen.getByRole('button', { name: 'Export JSON' }));
    await waitFor(() => expect(requestsOfType('EXPORT_DATA')).toHaveLength(1));
    expect(
      await screen.findByText(
        'Exported settings, history and queue metadata (1 history record). Tokens and source code are never included.',
      ),
    ).toBeInTheDocument();
    expect(URL.createObjectURL).toHaveBeenCalledTimes(1);
    expect(clickSpy).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByRole('button', { name: 'Clear data' }));
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByText('Clear all local SmartyLeet data?')).toBeInTheDocument();
    expect(requestsOfType('CLEAR_LOCAL_DATA')).toHaveLength(0);

    fireEvent.click(within(dialog).getByRole('button', { name: 'Clear everything' }));
    await waitFor(() =>
      expect(requestsOfType('CLEAR_LOCAL_DATA')).toEqual([{ type: 'CLEAR_LOCAL_DATA', confirm: true }]),
    );
    expect(
      await screen.findByText('All local SmartyLeet data was cleared, including the GitHub token.'),
    ).toBeInTheDocument();
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    // Settings are back to defaults after clearing; the switch reflects the reset state.
    expect(screen.getByRole('switch', { name: 'Automatic sync' })).toHaveAttribute('aria-checked', 'true');
    expect(screen.getByLabelText(/Submission ID/)).toHaveValue('');
  });
});
