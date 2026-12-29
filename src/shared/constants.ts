import type { Settings } from '../types';

export const APP_NAME = 'SmartyLeet';
export const BRAND_NAME = 'SmartyVerse';
export const EXTENSION_VERSION = '1.0.2';

export const GITHUB_API_ORIGIN = 'https://api.github.com';
export const GITHUB_API_VERSION = '2022-11-28';
export const GITHUB_WEB_ORIGIN = 'https://github.com';
export const LEETCODE_ORIGIN = 'https://leetcode.com';
export const LEETCODE_GRAPHQL_URL = `${LEETCODE_ORIGIN}/graphql/`;
export const DEFAULT_REPO_NAME = 'SmartyLeet';
export const BRAND_REPO_URL = 'https://github.com/SmartyVerse/SmartyLeet';
export const BRAND_ISSUES_URL = 'https://github.com/SmartyVerse/SmartyLeet/issues';
export const FINE_GRAINED_TOKEN_URL = 'https://github.com/settings/personal-access-tokens/new';
export const FINE_GRAINED_TOKENS_URL = 'https://github.com/settings/personal-access-tokens';
export const BRAND_GITHUB_URL = 'https://github.com/SmartyVerse';

export const STORAGE_KEYS = {
  settings: 'sl:settings',
  github: 'sl:github',
  queue: 'sl:queue',
  history: 'sl:history',
  meta: 'sl:meta',
} as const;

export const DEFAULT_SETTINGS: Settings = {
  autoSync: true,
  notifications: true,
  theme: 'system',
  duplicateStrategy: 'keep-both',
  folderStructure: 'difficulty',
};

export const MAX_SYNC_ATTEMPTS = 5;
export const BACKOFF_BASE_MS = 15_000;
export const BACKOFF_FACTOR = 2;
export const BACKOFF_MAX_MS = 15 * 60_000;
export const MAX_RATE_LIMIT_WAIT_MS = 60 * 60_000;
export const GITHUB_REQUEST_TIMEOUT_MS = 20_000;
export const MAX_SOLUTION_BYTES = 512_000;
export const MAX_QUEUE_JOBS = 100;
export const MAX_HISTORY_RECORDS = 500;

export const QUEUE_ALARM_NAME = 'smartyleet-queue';
export const AUTH_NOTIFICATION_COOLDOWN_MS = 60 * 60_000;

export const PAGE_PATHS = {
  popup: 'popup.html',
  dashboard: 'dashboard.html',
} as const;
