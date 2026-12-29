export function formatDateTime(timestamp: number | string | null | undefined): string {
  if (timestamp === null || timestamp === undefined) return '—';
  const date = typeof timestamp === 'number' ? new Date(timestamp) : new Date(timestamp);
  if (Number.isNaN(date.getTime())) return '—';
  return new Intl.DateTimeFormat(undefined, {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  }).format(date);
}

export function formatShortDate(timestamp: number): string {
  const date = new Date(timestamp);
  if (Number.isNaN(date.getTime())) return '—';
  return new Intl.DateTimeFormat(undefined, { month: 'short', day: 'numeric' }).format(date);
}

export function formatDayKey(timestamp: number): string {
  const date = new Date(timestamp);
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${date.getFullYear()}-${month}-${day}`;
}

export function formatRelativeTime(timestamp: number | null | undefined, now = Date.now()): string {
  if (!timestamp) return 'Never';
  const deltaSeconds = Math.round((timestamp - now) / 1000);
  const abs = Math.abs(deltaSeconds);
  if (abs < 45) return 'Just now';
  const formatter = new Intl.RelativeTimeFormat(undefined, { numeric: 'auto' });
  if (abs < 3600) return formatter.format(Math.round(deltaSeconds / 60), 'minute');
  if (abs < 86_400) return formatter.format(Math.round(deltaSeconds / 3600), 'hour');
  if (abs < 2_592_000) return formatter.format(Math.round(deltaSeconds / 86_400), 'day');
  if (abs < 31_536_000) return formatter.format(Math.round(deltaSeconds / 2_592_000), 'month');
  return formatter.format(Math.round(deltaSeconds / 31_536_000), 'year');
}

export function startOfDay(timestamp: number): number {
  const date = new Date(timestamp);
  date.setHours(0, 0, 0, 0);
  return date.getTime();
}

export function formatDurationMs(ms: number): string {
  if (ms < 1000) return `${Math.max(0, Math.round(ms))} ms`;
  if (ms < 60_000) return `${Math.round(ms / 1000)} s`;
  if (ms < 3_600_000) return `${Math.round(ms / 60_000)} min`;
  return `${(ms / 3_600_000).toFixed(1)} h`;
}
