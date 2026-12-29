import { QUEUE_ALARM_NAME } from '../shared/constants';
import * as storage from '../services/storage-service';
import type { QueueManager } from './queue-manager';

export async function clearQueueAlarm(): Promise<void> {
  try {
    await Promise.resolve(globalThis.chrome?.alarms?.clear(QUEUE_ALARM_NAME));
  } catch {
    // Alarms are an optimization; processing on startup and manual sync still works.
  }
}

/**
 * Schedules a single wake-up for the earliest future retry. When the service
 * worker is alive jobs are processed immediately, so alarms only exist to wake
 * a terminated worker or recover after a browser restart.
 */
export async function scheduleWakeForQueue(queue: QueueManager, now = Date.now()): Promise<void> {
  const alarms = globalThis.chrome?.alarms;
  const connection = await storage.getConnection().catch(() => null);
  if (!alarms || !connection?.token || !connection.repo || connection.needsReauth) {
    await clearQueueAlarm();
    return;
  }
  const nextAt = await queue.getNextScheduledAt();
  try {
    await Promise.resolve(alarms.clear(QUEUE_ALARM_NAME));
    if (nextAt !== null && nextAt > now) {
      // Chrome may coalesce alarms; requesting `now + 1s` avoids scheduling in the past.
      await Promise.resolve(alarms.create(QUEUE_ALARM_NAME, { when: Math.max(now + 1_000, nextAt) }));
    }
  } catch {
    // Ignore alarm errors; the next user interaction or worker start will resume the queue.
  }
}
