import type { ExportBundle, ExtensionState, Settings } from '../types';
import type { ApiResponse, RequestDataMap, UiRequest } from '../types/messages';
import { DEFAULT_SETTINGS, EXTENSION_VERSION } from './constants';

/**
 * Development-only bridge used by `npm run dev` when the UI is previewed in a
 * normal browser tab. It is never active inside the Chrome extension and
 * contains no sample statistics or fake activity.
 */
const DEV_SETTINGS_KEY = 'smartyleet:dev-settings';

function loadDevSettings(): Settings {
  try {
    const raw = localStorage.getItem(DEV_SETTINGS_KEY);
    if (!raw) return { ...DEFAULT_SETTINGS };
    return { ...DEFAULT_SETTINGS, ...(JSON.parse(raw) as Partial<Settings>) };
  } catch {
    return { ...DEFAULT_SETTINGS };
  }
}

function devState(): ExtensionState {
  return {
    settings: loadDevSettings(),
    github: {
      connected: false,
      needsReauth: false,
      account: null,
      repo: null,
    },
    stats: {
      totalProblems: 0,
      easy: 0,
      medium: 0,
      hard: 0,
      syncedSubmissions: 0,
      failedSubmissions: 0,
      pendingSubmissions: 0,
      syncRate: 0,
      lastSyncedAt: null,
    },
    queue: { pending: 0, retrying: 0, processing: 0, failed: 0, total: 0 },
    lastSyncAttemptAt: null,
    version: EXTENSION_VERSION,
  };
}

function fail<T>(message: string): ApiResponse<T> {
  return { ok: false, error: { code: 'DEV_PREVIEW', message } };
}

export async function handleDevRequest(request: UiRequest): Promise<ApiResponse<unknown>> {
  switch (request.type) {
    case 'GET_STATE':
      return { ok: true, data: devState() };
    case 'GET_HISTORY':
      return { ok: true, data: [] };
    case 'UPDATE_SETTINGS': {
      const current = loadDevSettings();
      const next = { ...current, ...request.patch };
      try {
        localStorage.setItem(DEV_SETTINGS_KEY, JSON.stringify(next));
      } catch {
        // Preview-only persistence; ignore storage denial.
      }
      return { ok: true, data: devState() };
    }
    case 'CLEAR_LOCAL_DATA': {
      try {
        localStorage.removeItem(DEV_SETTINGS_KEY);
      } catch {
        // Ignore.
      }
      return { ok: true, data: devState() };
    }
    case 'EXPORT_DATA': {
      const bundle: ExportBundle = {
        exportedAt: new Date().toISOString(),
        extensionVersion: EXTENSION_VERSION,
        settings: loadDevSettings(),
        github: devState().github,
        history: [],
        queue: [],
        note: 'Development preview export. No GitHub token is ever included.',
      };
      return { ok: true, data: bundle };
    }
    default:
      return fail(
        'This action needs the Chrome extension runtime. Run “npm run build” and load the dist/ folder as an unpacked extension.',
      );
  }
}

// Compile-time guard: every request type must still be handled by this switch's default.
export type DevBridgeRequestCoverage = keyof RequestDataMap;
