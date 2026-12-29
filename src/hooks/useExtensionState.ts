import { useCallback, useEffect, useRef, useState } from 'react';
import type { ExtensionState, SyncRecord } from '../types';
import { sendRequest, subscribeToStateChanges } from '../shared/platform';

export interface ExtensionData {
  state: ExtensionState | null;
  history: SyncRecord[];
  historyLoaded: boolean;
  loading: boolean;
  error: string | null;
  refresh: () => Promise<void>;
  applyState: (state: ExtensionState) => void;
  refreshSilently: () => Promise<void>;
}

interface UseExtensionStateOptions {
  includeHistory?: boolean;
  pollIntervalMs?: number;
}

/**
 * Loads state (and optionally history) from the background worker, keeps it
 * fresh via chrome.storage change events and a gentle visible-tab poll, and
 * exposes an explicit refresh for user actions.
 */
export function useExtensionState(options: UseExtensionStateOptions = {}): ExtensionData {
  const { includeHistory = true, pollIntervalMs = 20_000 } = options;
  const [state, setState] = useState<ExtensionState | null>(null);
  const [history, setHistory] = useState<SyncRecord[] | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const requestIdRef = useRef(0);
  const debounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  // All state updates happen after the first `await`, so calling `load` from
  // the mount effect never triggers a synchronous cascading render.
  const load = useCallback(async (): Promise<void> => {
    const requestId = ++requestIdRef.current;
    try {
      const [stateResponse, historyResponse] = await Promise.all([
        sendRequest({ type: 'GET_STATE' }),
        includeHistory ? sendRequest({ type: 'GET_HISTORY' }) : Promise.resolve(null),
      ]);
      if (requestId !== requestIdRef.current) return;
      if (stateResponse.ok) {
        setState(stateResponse.data);
        setError(null);
      } else {
        setError(stateResponse.error.message);
      }
      if (historyResponse) {
        if (historyResponse.ok) {
          setHistory(historyResponse.data);
        } else {
          setError(historyResponse.error.message);
        }
      }
    } catch {
      if (requestId === requestIdRef.current) {
        setError('Could not load SmartyLeet data. Reload the page and try again.');
      }
    } finally {
      if (requestId === requestIdRef.current) setLoading(false);
    }
  }, [includeHistory]);

  const refresh = useCallback(async (): Promise<void> => {
    setLoading(true);
    await load();
  }, [load]);
  const refreshSilently = load;

  useEffect(() => {
    // `loading` already starts as true, so the initial load needs no spinner
    // toggle. Defer it to a task so state never updates synchronously inside
    // the effect body.
    const initial = window.setTimeout(() => void load(), 0);
    const scheduleSilentRefresh = (): void => {
      if (debounceRef.current !== null) clearTimeout(debounceRef.current);
      debounceRef.current = setTimeout(() => {
        debounceRef.current = null;
        void load();
      }, 180);
    };
    const unsubscribe = subscribeToStateChanges(scheduleSilentRefresh);
    const onFocus = (): void => scheduleSilentRefresh();
    const onVisibility = (): void => {
      if (document.visibilityState === 'visible') scheduleSilentRefresh();
    };
    window.addEventListener('focus', onFocus);
    document.addEventListener('visibilitychange', onVisibility);
    const timer =
      pollIntervalMs > 0
        ? window.setInterval(() => {
            if (document.visibilityState === 'visible') void load();
          }, pollIntervalMs)
        : null;
    return () => {
      window.clearTimeout(initial);
      unsubscribe();
      window.removeEventListener('focus', onFocus);
      document.removeEventListener('visibilitychange', onVisibility);
      if (timer !== null) window.clearInterval(timer);
      if (debounceRef.current !== null) clearTimeout(debounceRef.current);
    };
  }, [load, pollIntervalMs]);

  const applyState = useCallback((next: ExtensionState): void => {
    setState(next);
    setError(null);
  }, []);

  return {
    state,
    history: history ?? [],
    historyLoaded: history !== null,
    loading,
    error,
    refresh,
    applyState,
    refreshSilently,
  };
}
