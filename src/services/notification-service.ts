import type { SyncRecord } from '../types';
import { AUTH_NOTIFICATION_COOLDOWN_MS } from '../shared/constants';
import * as storage from './storage-service';
import { formatRelativeTime } from '../utils/time';

function truncate(value: string, max = 180): string {
  const clean = value.replace(/\s+/g, ' ').trim();
  return clean.length <= max ? clean : `${clean.slice(0, max - 1)}…`;
}

async function createNotification(id: string, title: string, message: string): Promise<void> {
  try {
    const api = globalThis.chrome?.notifications;
    if (!api?.create) return;
    const iconUrl = globalThis.chrome?.runtime?.getURL?.('icons/icon128.png');
    await api.create(id, {
      type: 'basic',
      iconUrl: iconUrl ?? 'icons/icon128.png',
      title: truncate(title, 60),
      message: truncate(message, 180),
      priority: 1,
    });
  } catch {
    // Notifications are best-effort; a missing OS notification service must never break syncing.
  }
}

async function notificationsEnabled(): Promise<boolean> {
  try {
    const settings = await storage.getSettings();
    return settings.notifications;
  } catch {
    return false;
  }
}

export async function notifySyncSuccess(record: SyncRecord): Promise<void> {
  if (!(await notificationsEnabled())) return;
  await createNotification(
    `sl-success-${record.submissionId}`,
    `Synced: ${record.title}`,
    `${record.language} solution uploaded to GitHub${record.github?.path ? ` at ${record.github.path}` : ''}.`,
  );
}

export async function notifySyncFailure(
  record: Pick<SyncRecord, 'submissionId' | 'title' | 'error'>,
): Promise<void> {
  if (!(await notificationsEnabled())) return;
  const missingCode = record.error?.code === 'CODE_UNAVAILABLE';
  await createNotification(
    `sl-failure-${record.submissionId}`,
    missingCode ? `Source code unavailable: ${record.title}` : `Sync failed: ${record.title}`,
    record.error?.message ?? 'SmartyLeet could not sync this submission. Open the dashboard to retry.',
  );
}

export async function notifyAuthExpired(): Promise<void> {
  if (!(await notificationsEnabled())) return;
  try {
    const now = Date.now();
    const meta = await storage.getMeta();
    if (meta.lastAuthNotificationAt && now - meta.lastAuthNotificationAt < AUTH_NOTIFICATION_COOLDOWN_MS) {
      return;
    }
    await storage.updateMeta({ lastAuthNotificationAt: now });
  } catch {
    // Continue to the notification even if throttle metadata cannot be saved.
  }
  await createNotification(
    'sl-auth-expired',
    'Reconnect GitHub',
    `Your GitHub token was rejected. Reconnect SmartyLeet to resume syncing (${formatRelativeTime(Date.now())}).`,
  );
}

export const notificationService = {
  notifySyncSuccess,
  notifySyncFailure,
  notifyAuthExpired,
};
