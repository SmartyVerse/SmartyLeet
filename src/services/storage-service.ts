import type { Settings, StoredGitHubConnection, StorageMeta, SyncJob, SyncRecord } from '../types';
import { DEFAULT_SETTINGS, STORAGE_KEYS } from '../shared/constants';
import { AppError } from '../utils/errors';
import { isRecord, validateSettingsPatch } from '../utils/validation';

const LOCAL = () => {
  const area = globalThis.chrome?.storage?.local;
  if (!area) {
    throw new AppError(
      'STORAGE_ERROR',
      'Extension storage is unavailable. Reload the extension and try again.',
    );
  }
  return area;
};

async function storageGet<T>(key: string, fallback: T): Promise<T> {
  try {
    const result = await LOCAL().get(key);
    const value = result[key];
    return value === undefined ? fallback : (value as T);
  } catch (error) {
    throw new AppError('STORAGE_ERROR', 'Could not read local extension data. Please try again.', {
      detail: error instanceof Error ? error.message : String(error),
    });
  }
}

async function storageSet(key: string, value: unknown): Promise<void> {
  try {
    await LOCAL().set({ [key]: value });
  } catch (error) {
    throw new AppError('STORAGE_ERROR', 'Could not save local extension data. Storage may be full.', {
      detail: error instanceof Error ? error.message : String(error),
    });
  }
}

function normalizeSettings(raw: unknown): Settings {
  if (!isRecord(raw)) return { ...DEFAULT_SETTINGS };
  const settings: Settings = { ...DEFAULT_SETTINGS };
  for (const key of Object.keys(DEFAULT_SETTINGS) as Array<keyof Settings>) {
    if (!(key in raw)) continue;
    const patch = validateSettingsPatch({ [key]: raw[key] });
    if (patch && key in patch) {
      (settings as unknown as Record<string, unknown>)[key] = patch[key];
    }
  }
  return settings;
}

export async function getSettings(): Promise<Settings> {
  return normalizeSettings(await storageGet<unknown>(STORAGE_KEYS.settings, null));
}

export async function saveSettings(settings: Settings): Promise<void> {
  await storageSet(STORAGE_KEYS.settings, normalizeSettings(settings));
}

export async function getConnection(): Promise<StoredGitHubConnection | null> {
  const raw = await storageGet<unknown>(STORAGE_KEYS.github, null);
  if (!isRecord(raw)) return null;
  if (typeof raw.token !== 'string' || !isRecord(raw.account) || typeof raw.account.login !== 'string') {
    return null;
  }
  return raw as unknown as StoredGitHubConnection;
}

export async function saveConnection(connection: StoredGitHubConnection): Promise<void> {
  await storageSet(STORAGE_KEYS.github, connection);
}

export async function clearConnection(): Promise<void> {
  await LOCAL().remove(STORAGE_KEYS.github);
}

export async function getQueue(): Promise<SyncJob[]> {
  const raw = await storageGet<unknown>(STORAGE_KEYS.queue, []);
  return Array.isArray(raw) ? (raw as SyncJob[]) : [];
}

export async function saveQueue(queue: SyncJob[]): Promise<void> {
  await storageSet(STORAGE_KEYS.queue, queue);
}

export async function getHistory(): Promise<SyncRecord[]> {
  const raw = await storageGet<unknown>(STORAGE_KEYS.history, []);
  return Array.isArray(raw) ? (raw as SyncRecord[]) : [];
}

export async function saveHistory(history: SyncRecord[]): Promise<void> {
  await storageSet(STORAGE_KEYS.history, history);
}

export async function getMeta(): Promise<StorageMeta> {
  const raw = await storageGet<unknown>(STORAGE_KEYS.meta, null);
  if (!isRecord(raw)) return { installedAt: Date.now() };
  return {
    installedAt: typeof raw.installedAt === 'number' ? raw.installedAt : Date.now(),
    lastSyncAttemptAt: typeof raw.lastSyncAttemptAt === 'number' ? raw.lastSyncAttemptAt : undefined,
    lastAuthNotificationAt:
      typeof raw.lastAuthNotificationAt === 'number' ? raw.lastAuthNotificationAt : undefined,
  };
}

export async function saveMeta(meta: StorageMeta): Promise<void> {
  await storageSet(STORAGE_KEYS.meta, meta);
}

export async function updateMeta(patch: Partial<StorageMeta>): Promise<StorageMeta> {
  const current = await getMeta();
  const next = { ...current, ...patch };
  await saveMeta(next);
  return next;
}

export async function ensureInitialized(): Promise<void> {
  const existing = await storageGet<unknown>(STORAGE_KEYS.meta, null);
  if (!isRecord(existing)) {
    await saveMeta({ installedAt: Date.now() });
  }
}

/** Removes every key owned by SmartyLeet, including the stored GitHub token. */
export async function clearAllData(): Promise<void> {
  try {
    await LOCAL().clear();
  } catch (error) {
    throw new AppError('STORAGE_ERROR', 'Could not clear local extension data. Please try again.', {
      detail: error instanceof Error ? error.message : String(error),
    });
  }
}
