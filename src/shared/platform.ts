import type { ApiResponse, RequestDataMap, UiRequest } from '../types/messages';
import { PAGE_PATHS } from './constants';

export function isExtensionContext(): boolean {
  return (
    typeof chrome !== 'undefined' &&
    Boolean(chrome.runtime?.id) &&
    typeof chrome.runtime?.sendMessage === 'function'
  );
}

/**
 * Typed wrapper around chrome.runtime.sendMessage. In extension pages the
 * background worker is the only recipient. In `npm run dev` the small
 * dev-bridge keeps UI previews functional without faking product data.
 */
export async function sendRequest<T extends UiRequest>(
  request: T,
): Promise<ApiResponse<RequestDataMap[T['type']]>> {
  if (isExtensionContext()) {
    try {
      const response = (await chrome.runtime.sendMessage(request)) as
        ApiResponse<RequestDataMap[T['type']]> | undefined;
      if (!response || typeof response !== 'object' || typeof response.ok !== 'boolean') {
        return {
          ok: false,
          error: {
            code: 'RUNTIME_ERROR',
            message: 'The SmartyLeet background worker did not respond. Reload the extension and try again.',
          },
        };
      }
      return response;
    } catch {
      return {
        ok: false,
        error: {
          code: 'RUNTIME_ERROR',
          message:
            'Could not reach the SmartyLeet background worker. Reload the extension page and try again.',
        },
      };
    }
  }

  if (import.meta.env.DEV) {
    const { handleDevRequest } = await import('./dev-bridge');
    return (await handleDevRequest(request)) as ApiResponse<RequestDataMap[T['type']]>;
  }

  return {
    ok: false,
    error: {
      code: 'RUNTIME_UNAVAILABLE',
      message: 'SmartyLeet must be loaded as a Chrome extension to sync submissions.',
    },
  };
}

export async function openDashboardPage(route = 'overview'): Promise<void> {
  if (isExtensionContext()) {
    const url = chrome.runtime.getURL(`${PAGE_PATHS.dashboard}#/${route}`);
    try {
      await chrome.tabs.create({ url });
    } catch {
      window.open(url, '_blank', 'noopener');
    }
    return;
  }
  window.open(`/${PAGE_PATHS.dashboard}#/${route}`, '_blank', 'noopener');
}

/** Subscribes to background-driven storage changes so open pages stay live. */
export function subscribeToStateChanges(listener: () => void): () => void {
  if (
    !isExtensionContext() ||
    !chrome.storage?.onChanged ||
    typeof chrome.storage.onChanged.addListener !== 'function'
  ) {
    return () => undefined;
  }
  const handler = (changes: Record<string, chrome.storage.StorageChange>, areaName: string): void => {
    if (areaName !== 'local') return;
    if (Object.keys(changes).some((key) => key.startsWith('sl:'))) listener();
  };
  chrome.storage.onChanged.addListener(handler);
  return () => chrome.storage.onChanged.removeListener(handler);
}
