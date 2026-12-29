import { useState, type FormEvent } from 'react';
import {
  Bell,
  CloudDownload,
  Copy,
  FolderTree,
  Monitor,
  Moon,
  RefreshCw,
  Sun,
  Trash2,
  Wand2,
  Zap,
} from 'lucide-react';
import type { DuplicateStrategy, FolderStructure, ThemePreference } from '../../types';
import { buildProblemDirectory, solutionFileName } from '../../utils/slug';
import { resolveLanguage, type ResolvedLanguage } from '../../utils/language';
import { PageHeader } from '../../shared/components/PageHeader';
import { Card, CardContent, CardHeader } from '../../shared/components/Card';
import { Button } from '../../shared/components/Button';
import { Modal } from '../../shared/components/Modal';
import { Toggle } from '../../shared/components/Toggle';
import { useToast } from '../../shared/components/Toast';
import { sendRequest } from '../../shared/platform';
import { cn } from '../../utils/cn';
import type { PageProps } from '../types';

const INPUT_CLASS =
  'h-10 w-full rounded-xl border border-line bg-surface px-3 text-sm text-ink placeholder:text-muted/80 outline-none transition-colors focus:border-primary focus:ring-2 focus:ring-primary/25';

const THEME_OPTIONS: Array<{ id: ThemePreference; label: string; icon: typeof Monitor }> = [
  { id: 'system', label: 'System', icon: Monitor },
  { id: 'light', label: 'Light', icon: Sun },
  { id: 'dark', label: 'Dark', icon: Moon },
];

const FOLDER_OPTIONS: Array<{ id: FolderStructure; label: string; hint: string }> = [
  { id: 'difficulty', label: 'By difficulty', hint: 'Easy/Two-Sum/solution.py' },
  { id: 'language', label: 'By language', hint: 'Python/Two-Sum/solution.py' },
  { id: 'flat', label: 'Flat (one folder per problem)', hint: 'Two-Sum/solution.py' },
];

const DUPLICATE_OPTIONS: Array<{ id: DuplicateStrategy; label: string; hint: string }> = [
  {
    id: 'keep-both',
    label: 'Keep both',
    hint: 'Never overwrite. A different accepted solution becomes solution-2.py, solution-3.py, and so on.',
  },
  {
    id: 'overwrite',
    label: 'Overwrite',
    hint: 'Replace the existing solution file for that problem and language, using its current SHA.',
  },
  {
    id: 'skip',
    label: 'Skip',
    hint: 'Mark the job as failed with a clear message when a different solution already exists.',
  },
];

const DEMO_LANGUAGE: ResolvedLanguage = resolveLanguage('python') ?? {
  id: 'python',
  canonicalName: 'Python',
  folderName: 'Python',
  extension: 'py',
};

export function SettingsPage({ state, applyState, refresh }: PageProps) {
  const { settings } = state;
  const { showToast } = useToast();
  const [savingKey, setSavingKey] = useState<string | null>(null);
  const [submissionId, setSubmissionId] = useState('');
  const [problemSlug, setProblemSlug] = useState('');
  const [manualBusy, setManualBusy] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [clearOpen, setClearOpen] = useState(false);
  const [clearing, setClearing] = useState(false);

  const updateSetting = async <K extends keyof typeof settings>(
    key: K,
    value: (typeof settings)[K],
  ): Promise<void> => {
    if (savingKey) return;
    setSavingKey(String(key));
    const response = await sendRequest({ type: 'UPDATE_SETTINGS', patch: { [key]: value } });
    setSavingKey(null);
    if (response.ok) {
      applyState(response.data);
      showToast('Setting saved.', 'success');
    } else {
      showToast(response.error.message, 'error');
    }
  };

  const handleManualSync = async (event: FormEvent<HTMLFormElement>): Promise<void> => {
    event.preventDefault();
    const id = submissionId.trim();
    const slug = problemSlug.trim();
    if (id && !/^[1-9]\d{0,19}$/.test(id)) {
      showToast('Submission ID must be a positive number, for example 1234567890.', 'error');
      return;
    }
    if (slug && !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug)) {
      showToast('Problem slug must look like two-sum (lowercase letters, numbers and hyphens).', 'error');
      return;
    }
    setManualBusy(true);
    const response = await sendRequest({
      type: 'MANUAL_SYNC',
      ...(id ? { submissionId: id } : {}),
      ...(slug ? { problemSlug: slug } : {}),
    });
    setManualBusy(false);
    if (response.ok) {
      applyState(response.data.state);
      showToast(response.data.message, 'success');
      if (id) setSubmissionId('');
    } else {
      showToast(response.error.message, 'error');
    }
    await refresh();
  };

  const handleExport = async (): Promise<void> => {
    setExporting(true);
    const response = await sendRequest({ type: 'EXPORT_DATA' });
    setExporting(false);
    if (!response.ok) {
      showToast(response.error.message, 'error');
      return;
    }
    try {
      const json = JSON.stringify(response.data, null, 2);
      const blob = new Blob([json], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement('a');
      const stamp = new Date().toISOString().slice(0, 10);
      anchor.href = url;
      anchor.download = `smartyleet-export-${stamp}.json`;
      document.body.appendChild(anchor);
      anchor.click();
      anchor.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      showToast(
        `Exported settings, history and queue metadata (${response.data.history.length} history record${response.data.history.length === 1 ? '' : 's'}). Tokens and source code are never included.`,
        'success',
      );
    } catch {
      showToast('Could not create the export file in this browser.', 'error');
    }
  };

  const handleClearData = async (): Promise<void> => {
    setClearing(true);
    const response = await sendRequest({ type: 'CLEAR_LOCAL_DATA', confirm: true });
    setClearing(false);
    if (response.ok) {
      applyState(response.data);
      setClearOpen(false);
      showToast('All local SmartyLeet data was cleared, including the GitHub token.', 'success');
    } else {
      showToast(response.error.message, 'error');
    }
  };

  const folderPreview = `${buildProblemDirectory({
    structure: settings.folderStructure,
    difficulty: 'Easy',
    slug: 'two-sum',
    language: DEMO_LANGUAGE,
  })}/${solutionFileName(DEMO_LANGUAGE)}`;

  return (
    <div className="space-y-5">
      <PageHeader
        title="Settings"
        description="Control automatic syncing, how files are organized in GitHub, and what SmartyLeet stores on this device."
      />

      <div className="grid grid-cols-1 gap-5 xl:grid-cols-2">
        <Card>
          <CardHeader
            title="Automation & appearance"
            description="Changes apply immediately and are saved in this browser."
            icon={<Zap className="h-4 w-4" aria-hidden="true" />}
          />
          <CardContent className="space-y-5">
            <div className="flex items-start justify-between gap-4">
              <div>
                <p className="text-sm font-medium text-ink">Automatic sync</p>
                <p className="mt-0.5 text-xs leading-relaxed text-muted">
                  Queue Accepted LeetCode submissions as soon as they are detected. When off, only Sync Now
                  and Manual Sync fetch and upload anything.
                </p>
              </div>
              <Toggle
                checked={settings.autoSync}
                onChange={(value) => void updateSetting('autoSync', value)}
                label="Automatic sync"
                disabled={savingKey !== null}
              />
            </div>

            <div className="flex items-start justify-between gap-4 border-t border-line pt-4">
              <div>
                <p className="flex items-center gap-1.5 text-sm font-medium text-ink">
                  <Bell className="h-3.5 w-3.5 text-muted" aria-hidden="true" />
                  Desktop notifications
                </p>
                <p className="mt-0.5 text-xs leading-relaxed text-muted">
                  Show a browser notification when a submission syncs, permanently fails, or the GitHub token
                  needs to be reconnected.
                </p>
              </div>
              <Toggle
                checked={settings.notifications}
                onChange={(value) => void updateSetting('notifications', value)}
                label="Desktop notifications"
                disabled={savingKey !== null}
              />
            </div>

            <div className="border-t border-line pt-4">
              <p className="text-sm font-medium text-ink">Theme</p>
              <p className="mt-0.5 text-xs text-muted">System follows your operating system setting live.</p>
              <div
                role="group"
                aria-label="Theme preference"
                className="mt-3 inline-flex w-full max-w-xs gap-1 rounded-xl border border-line bg-surface-2/50 p-1"
              >
                {THEME_OPTIONS.map((option) => {
                  const Icon = option.icon;
                  const active = settings.theme === option.id;
                  return (
                    <button
                      key={option.id}
                      type="button"
                      aria-pressed={active}
                      disabled={savingKey !== null}
                      onClick={() => void updateSetting('theme', option.id)}
                      className={cn(
                        'inline-flex flex-1 items-center justify-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/50 disabled:opacity-60',
                        active
                          ? 'bg-surface text-primary shadow-sm ring-1 ring-line'
                          : 'text-muted hover:text-ink',
                      )}
                    >
                      <Icon className="h-3.5 w-3.5" aria-hidden="true" />
                      {option.label}
                    </button>
                  );
                })}
              </div>
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardHeader
            title="Repository layout"
            description="Controls where new uploads go. Existing files in GitHub are never moved."
            icon={<FolderTree className="h-4 w-4" aria-hidden="true" />}
          />
          <CardContent className="space-y-5">
            <div>
              <label htmlFor="folder-structure" className="mb-1.5 block text-sm font-medium text-ink">
                Folder structure
              </label>
              <select
                id="folder-structure"
                value={settings.folderStructure}
                disabled={savingKey !== null}
                onChange={(event) =>
                  void updateSetting('folderStructure', event.target.value as FolderStructure)
                }
                className={cn(INPUT_CLASS, 'disabled:opacity-60')}
              >
                {FOLDER_OPTIONS.map((option) => (
                  <option key={option.id} value={option.id}>
                    {option.label}
                  </option>
                ))}
              </select>
              <div className="mt-2 flex items-start gap-2 rounded-xl border border-line bg-surface-2/50 px-3 py-2.5 text-xs">
                <Copy className="mt-0.5 h-3.5 w-3.5 shrink-0 text-muted" aria-hidden="true" />
                <div className="min-w-0">
                  <p className="text-muted">Example path for a new Easy problem in Python:</p>
                  <code className="mt-0.5 block break-all font-mono text-[11px] text-ink">
                    {folderPreview}
                  </code>
                </div>
              </div>
            </div>

            <fieldset className="border-t border-line pt-4">
              <legend className="text-sm font-medium text-ink">
                When a different solution already exists
              </legend>
              <p className="mb-3 mt-0.5 text-xs leading-relaxed text-muted">
                Re-syncing the same submission ID is always deduplicated and never creates a second commit.
                This choice applies when a different accepted submission targets the same problem and
                language.
              </p>
              <div className="space-y-2">
                {DUPLICATE_OPTIONS.map((option) => {
                  const active = settings.duplicateStrategy === option.id;
                  return (
                    <label
                      key={option.id}
                      className={cn(
                        'flex cursor-pointer items-start gap-3 rounded-xl border p-3 transition-colors',
                        active ? 'border-primary/40 bg-primary-soft/50' : 'border-line hover:bg-surface-2/50',
                      )}
                    >
                      <input
                        type="radio"
                        name="duplicate-strategy"
                        value={option.id}
                        checked={active}
                        disabled={savingKey !== null}
                        onChange={() => void updateSetting('duplicateStrategy', option.id)}
                        className="mt-0.5 h-4 w-4 accent-[var(--sl-primary)]"
                      />
                      <span className="min-w-0">
                        <span className="block text-sm font-medium text-ink">{option.label}</span>
                        <span className="mt-0.5 block text-xs leading-relaxed text-muted">{option.hint}</span>
                      </span>
                    </label>
                  );
                })}
              </div>
            </fieldset>
          </CardContent>
        </Card>
      </div>

      <Card>
        <CardHeader
          title="Manual sync"
          description="Fallback for when automatic detection was missed. SmartyLeet uses the signed-in session of an open LeetCode problem tab to retrieve your own accepted submission."
          icon={<Wand2 className="h-4 w-4" aria-hidden="true" />}
        />
        <CardContent>
          <form
            onSubmit={(event) => void handleManualSync(event)}
            className="grid grid-cols-1 gap-3 md:grid-cols-[1fr_1fr_auto] md:items-end"
          >
            <div>
              <label htmlFor="manual-submission-id" className="mb-1.5 block text-xs font-medium text-ink">
                Submission ID <span className="font-normal text-muted">(optional)</span>
              </label>
              <input
                id="manual-submission-id"
                value={submissionId}
                onChange={(event) => setSubmissionId(event.target.value)}
                placeholder="e.g. 1234567890 — from /submissions/1234567890/"
                inputMode="numeric"
                autoComplete="off"
                className={cn(INPUT_CLASS, 'font-mono text-[13px]')}
              />
            </div>
            <div>
              <label htmlFor="manual-problem-slug" className="mb-1.5 block text-xs font-medium text-ink">
                Problem slug <span className="font-normal text-muted">(optional)</span>
              </label>
              <input
                id="manual-problem-slug"
                value={problemSlug}
                onChange={(event) => setProblemSlug(event.target.value)}
                placeholder="e.g. two-sum"
                autoComplete="off"
                autoCapitalize="none"
                spellCheck={false}
                className={cn(INPUT_CLASS, 'font-mono text-[13px]')}
              />
            </div>
            <Button
              type="submit"
              loading={manualBusy}
              icon={<RefreshCw className="h-4 w-4" aria-hidden="true" />}
            >
              Manual Sync
            </Button>
          </form>
          <ul className="mt-3 space-y-1 text-xs leading-relaxed text-muted">
            <li>
              • Leave both fields empty to sync the newest accepted submission on the active LeetCode problem
              tab.
            </li>
            <li>
              • Enter a submission ID to fetch that exact Accepted submission. The problem slug is verified
              when provided.
            </li>
            <li>
              • Only Accepted submissions owned by the signed-in LeetCode account are eligible. Nothing is
              uploaded if verification fails.
            </li>
          </ul>
        </CardContent>
      </Card>

      <Card>
        <CardHeader
          title="Data & privacy"
          description="Everything SmartyLeet stores lives in this browser's extension storage. Nothing is sent to SmartyVerse."
          icon={<CloudDownload className="h-4 w-4" aria-hidden="true" />}
        />
        <CardContent className="grid grid-cols-1 gap-4 md:grid-cols-2">
          <div className="flex flex-col items-start justify-between gap-3 rounded-xl border border-line bg-surface-2/40 p-4">
            <div>
              <p className="text-sm font-medium text-ink">Export local data</p>
              <p className="mt-1 text-xs leading-relaxed text-muted">
                Download a JSON file with your settings, public GitHub connection info, sync history and queue
                metadata. The GitHub token and source code are never included.
              </p>
            </div>
            <Button
              variant="secondary"
              loading={exporting}
              onClick={() => void handleExport()}
              icon={<CloudDownload className="h-4 w-4" aria-hidden="true" />}
            >
              Export JSON
            </Button>
          </div>

          <div className="flex flex-col items-start justify-between gap-3 rounded-xl border border-danger/25 bg-danger-soft/40 p-4">
            <div>
              <p className="text-sm font-medium text-ink">Clear all local data</p>
              <p className="mt-1 text-xs leading-relaxed text-muted">
                Deletes the stored GitHub token, settings, sync queue and history from this browser. Your
                GitHub repository and LeetCode account are not touched.
              </p>
            </div>
            <Button
              variant="danger"
              onClick={() => setClearOpen(true)}
              icon={<Trash2 className="h-4 w-4" aria-hidden="true" />}
            >
              Clear data
            </Button>
          </div>
        </CardContent>
      </Card>

      <Modal
        open={clearOpen}
        onClose={() => {
          if (!clearing) setClearOpen(false);
        }}
        title="Clear all local SmartyLeet data?"
        description="This cannot be undone. It removes the GitHub token from this browser."
        size="sm"
        footer={
          <>
            <Button variant="secondary" onClick={() => setClearOpen(false)} disabled={clearing}>
              Cancel
            </Button>
            <Button
              variant="danger"
              loading={clearing}
              onClick={() => void handleClearData()}
              icon={<Trash2 className="h-4 w-4" aria-hidden="true" />}
            >
              Clear everything
            </Button>
          </>
        }
      >
        <ul className="list-disc space-y-1.5 pl-5 text-sm leading-relaxed text-muted">
          <li>GitHub token, account and selected repository are deleted.</li>
          <li>Sync queue, history, stats and custom settings are reset to defaults.</li>
          <li>Files already uploaded to GitHub remain untouched.</li>
          <li>Any in-progress upload is allowed to finish first.</li>
        </ul>
      </Modal>
    </div>
  );
}
