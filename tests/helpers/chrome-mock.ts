import { vi } from 'vitest';

type StorageChange = { oldValue?: unknown; newValue?: unknown };
type StorageListener = (changes: Record<string, StorageChange>, areaName: string) => void;

function globToRegExp(pattern: string): RegExp {
  const escaped = pattern.replace(/[.+?^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*');
  return new RegExp(`^${escaped}$`);
}

export interface ChromeMock {
  store: Map<string, unknown>;
  runtimeId: string;
  runtime: {
    id: string;
    getURL: ReturnType<typeof vi.fn>;
    getManifest: ReturnType<typeof vi.fn>;
    sendMessage: ReturnType<typeof vi.fn>;
    onMessage: { addListener: ReturnType<typeof vi.fn>; removeListener: ReturnType<typeof vi.fn> };
  };
  storage: {
    local: {
      get: ReturnType<typeof vi.fn>;
      set: ReturnType<typeof vi.fn>;
      remove: ReturnType<typeof vi.fn>;
      clear: ReturnType<typeof vi.fn>;
    };
    onChanged: { addListener: ReturnType<typeof vi.fn>; removeListener: ReturnType<typeof vi.fn> };
    listeners: Set<StorageListener>;
  };
  alarms: {
    create: ReturnType<typeof vi.fn>;
    clear: ReturnType<typeof vi.fn>;
    onAlarm: { addListener: ReturnType<typeof vi.fn> };
  };
  notifications: {
    create: ReturnType<typeof vi.fn>;
    clear: ReturnType<typeof vi.fn>;
    onClicked: { addListener: ReturnType<typeof vi.fn> };
  };
  tabs: {
    query: ReturnType<typeof vi.fn>;
    sendMessage: ReturnType<typeof vi.fn>;
    create: ReturnType<typeof vi.fn>;
  };
  setTabs: (tabs: Array<Partial<chrome.tabs.Tab>>) => void;
  seed: (values: Record<string, unknown>) => void;
  snapshot: () => Record<string, unknown>;
  install: () => ChromeMock;
}

/**
 * Minimal, dependency-free `chrome.*` mock covering exactly the APIs SmartyLeet
 * uses. Storage is an in-memory map; listeners are recorded as spies.
 */
export function createChromeMock(
  options: { runtimeId?: string; manifestVersion?: string; tabs?: Array<Partial<chrome.tabs.Tab>> } = {},
): ChromeMock {
  const store = new Map<string, unknown>();
  const runtimeId = options.runtimeId ?? 'smartyleet-test-extension';
  let tabs: Array<Partial<chrome.tabs.Tab>> = (options.tabs ?? []).map((tab, index) => ({
    id: index + 1,
    active: index === 0,
    ...tab,
  }));
  const listeners = new Set<StorageListener>();

  const notify = (changes: Record<string, StorageChange>): void => {
    if (Object.keys(changes).length === 0) return;
    for (const listener of Array.from(listeners)) listener(changes, 'local');
  };

  const local = {
    get: vi.fn(async (keys?: string | string[] | Record<string, unknown> | null) => {
      if (keys === undefined || keys === null) return Object.fromEntries(store);
      if (typeof keys === 'string') return store.has(keys) ? { [keys]: store.get(keys) } : {};
      if (Array.isArray(keys)) {
        const result: Record<string, unknown> = {};
        for (const key of keys) if (store.has(key)) result[key] = store.get(key);
        return result;
      }
      const result: Record<string, unknown> = {};
      for (const [key, fallback] of Object.entries(keys)) {
        result[key] = store.has(key) ? store.get(key) : fallback;
      }
      return result;
    }),
    set: vi.fn(async (items: Record<string, unknown>) => {
      const changes: Record<string, StorageChange> = {};
      for (const [key, value] of Object.entries(items)) {
        // Chrome storage serializes values; clone so tests cannot mutate stored objects by reference.
        const stored = value === undefined ? undefined : JSON.parse(JSON.stringify(value));
        changes[key] = { oldValue: store.get(key), newValue: stored };
        store.set(key, stored);
      }
      notify(changes);
    }),
    remove: vi.fn(async (keys: string | string[]) => {
      const list = Array.isArray(keys) ? keys : [keys];
      const changes: Record<string, StorageChange> = {};
      for (const key of list) {
        if (store.has(key)) {
          changes[key] = { oldValue: store.get(key) };
          store.delete(key);
        }
      }
      notify(changes);
    }),
    clear: vi.fn(async () => {
      const changes: Record<string, StorageChange> = {};
      for (const [key, value] of store) changes[key] = { oldValue: value };
      store.clear();
      notify(changes);
    }),
  };

  const mock: ChromeMock = {
    store,
    runtimeId,
    runtime: {
      id: runtimeId,
      getURL: vi.fn((path: string) => `chrome-extension://${runtimeId}/${path}`),
      getManifest: vi.fn(() => ({ version: options.manifestVersion ?? '1.0.0' })),
      sendMessage: vi.fn(async () => undefined),
      onMessage: { addListener: vi.fn(), removeListener: vi.fn() },
    },
    storage: {
      local,
      onChanged: {
        addListener: vi.fn((listener: StorageListener) => listeners.add(listener)),
        removeListener: vi.fn((listener: StorageListener) => listeners.delete(listener)),
      },
      listeners,
    },
    alarms: {
      create: vi.fn(),
      clear: vi.fn(async () => true),
      onAlarm: { addListener: vi.fn() },
    },
    notifications: {
      create: vi.fn(async () => 'notification-id'),
      clear: vi.fn(async () => true),
      onClicked: { addListener: vi.fn() },
    },
    tabs: {
      query: vi.fn(async (queryInfo: { url?: string | string[] } = {}) => {
        if (queryInfo.url) {
          const patterns = (Array.isArray(queryInfo.url) ? queryInfo.url : [queryInfo.url]).map(globToRegExp);
          return tabs.filter(
            (tab) =>
              typeof tab.url === 'string' && patterns.some((pattern) => pattern.test(tab.url as string)),
          );
        }
        return tabs.slice();
      }),
      sendMessage: vi.fn(async () => undefined),
      create: vi.fn(async (props: chrome.tabs.CreateProperties) => ({ id: 900, ...props })),
    },
    setTabs(nextTabs) {
      tabs = nextTabs.map((tab, index) => ({ id: index + 1, active: index === 0, ...tab }));
    },
    seed(values) {
      for (const [key, value] of Object.entries(values)) store.set(key, value);
    },
    snapshot() {
      return Object.fromEntries(store);
    },
    install() {
      Object.defineProperty(globalThis, 'chrome', {
        value: mock,
        configurable: true,
        writable: true,
      });
      return mock;
    },
  };

  return mock;
}

/** Returns a sender that passes the background worker's extension-page check. */
export function extensionSender(mock: ChromeMock): chrome.runtime.MessageSender {
  return {
    id: mock.runtimeId,
    url: `chrome-extension://${mock.runtimeId}/dashboard.html`,
  } as chrome.runtime.MessageSender;
}

/** Returns a sender that passes the background worker's LeetCode content-script check. */
export function leetcodeSender(
  mock: ChromeMock,
  tabId = 1,
  url = 'https://leetcode.com/problems/two-sum/',
): chrome.runtime.MessageSender {
  return {
    id: mock.runtimeId,
    url,
    tab: { id: tabId, url } as chrome.tabs.Tab,
  } as chrome.runtime.MessageSender;
}
