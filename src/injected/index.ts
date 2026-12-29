/**
 * MAIN-world page bridge.
 *
 * This script runs in LeetCode's own JavaScript context at document_start and
 * passively observes the page's own submission requests/responses. It only
 * reads the `submission_id`, final state and status code for requests to the
 * page's submit/check endpoints. It never reads cookies, tokens, page storage
 * or source code, and it only posts small non-sensitive events to the isolated
 * content script via window.postMessage.
 */
(() => {
  const INSTALL_FLAG = '__smartyLeetPageBridge_v1__';
  const SOURCE = 'smarty-leet-page';

  interface WindowWithBridge extends Window {
    [INSTALL_FLAG]?: boolean;
  }

  const bridgeWindow = window as WindowWithBridge;
  if (bridgeWindow[INSTALL_FLAG]) return;
  try {
    Object.defineProperty(window, INSTALL_FLAG, {
      value: true,
      enumerable: false,
      configurable: false,
      writable: false,
    });
  } catch {
    bridgeWindow[INSTALL_FLAG] = true;
  }

  type PageEvent =
    | { kind: 'SUBMISSION_CREATED'; submissionId: string; problemSlug: string }
    | {
        kind: 'SUBMISSION_STATUS';
        submissionId: string;
        state: string;
        statusCode: number | null;
      };

  const SUBMIT_PATTERN = /^\/problems\/([a-z0-9]+(?:-[a-z0-9]+)*)\/submit\/?$/;
  const CHECK_PATTERN = /^\/submissions\/detail\/([1-9]\d*)\/check\/?$/;

  function postEvent(event: PageEvent): void {
    try {
      window.postMessage({ source: SOURCE, version: 1, event }, window.location.origin);
    } catch {
      // The page may be navigating away; dropping the event is safe.
    }
  }

  function parseLeetCodeUrl(rawUrl: string): URL | null {
    try {
      const url = new URL(rawUrl, window.location.href);
      if (url.origin !== window.location.origin) return null;
      if (url.protocol !== 'https:' && url.protocol !== 'http:') return null;
      return url;
    } catch {
      return null;
    }
  }

  function toSubmissionId(value: unknown): string | null {
    if (typeof value === 'number' && Number.isInteger(value) && value > 0) return String(value);
    if (typeof value === 'string' && /^[1-9]\d{0,19}$/.test(value)) return value;
    return null;
  }

  function toStatusCode(value: unknown): number | null {
    if (typeof value === 'number' && Number.isFinite(value)) return value;
    if (typeof value === 'string' && /^\d+$/.test(value)) return Number(value);
    return null;
  }

  function isInteresting(url: URL | null, method: string): boolean {
    if (!url) return false;
    if (SUBMIT_PATTERN.test(url.pathname) && method === 'POST') return true;
    if (CHECK_PATTERN.test(url.pathname) && method === 'GET') return true;
    return false;
  }

  function inspectResponse(method: string, rawUrl: string, data: unknown, explicitUrl?: URL | null): void {
    const url = explicitUrl ?? parseLeetCodeUrl(rawUrl);
    if (!url || !isInteresting(url, method) || typeof data !== 'object' || data === null) return;
    const record = data as Record<string, unknown>;

    const submitMatch = SUBMIT_PATTERN.exec(url.pathname);
    if (submitMatch && method === 'POST') {
      const submissionId = toSubmissionId(record.submission_id);
      if (submissionId) {
        postEvent({ kind: 'SUBMISSION_CREATED', submissionId, problemSlug: submitMatch[1] });
      }
      return;
    }

    const checkMatch = CHECK_PATTERN.exec(url.pathname);
    if (checkMatch && method === 'GET') {
      const state = typeof record.state === 'string' ? record.state.toUpperCase() : '';
      const statusCode = toStatusCode(record.status_code);
      if (state === 'SUCCESS' || (state === '' && statusCode !== null)) {
        postEvent({
          kind: 'SUBMISSION_STATUS',
          submissionId: checkMatch[1],
          state: state || 'SUCCESS',
          statusCode,
        });
      }
    }
  }

  // --- fetch hook ---------------------------------------------------------
  const originalFetch = window.fetch;
  if (typeof originalFetch === 'function') {
    window.fetch = async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
      let rawUrl = '';
      let method = 'GET';
      let parsed: URL | null = null;
      try {
        if (typeof input === 'string') rawUrl = input;
        else if (input instanceof URL) rawUrl = input.toString();
        else rawUrl = input.url;
        parsed = parseLeetCodeUrl(rawUrl);
        method = (
          init?.method ??
          (typeof input === 'object' && input !== null && 'method' in input ? input.method : 'GET')
        ).toUpperCase();
      } catch {
        parsed = null;
      }

      const response = await originalFetch.call(window, input, init);
      if (parsed && isInteresting(parsed, method)) {
        try {
          response
            .clone()
            .json()
            .then((data: unknown) => inspectResponse(method, rawUrl, data, parsed))
            .catch(() => undefined);
        } catch {
          // Response body was already consumed or unavailable; ignore.
        }
      }
      return response;
    };
  }

  // --- XMLHttpRequest hook ------------------------------------------------
  const xhrMeta = new WeakMap<XMLHttpRequest, { method: string; rawUrl: string; parsed: URL | null }>();
  type OpenFn = (
    this: XMLHttpRequest,
    method: string,
    url: string | URL,
    async?: boolean,
    username?: string | null,
    password?: string | null,
  ) => void;
  const originalOpen = XMLHttpRequest.prototype.open as OpenFn;
  const originalSend = XMLHttpRequest.prototype.send;

  XMLHttpRequest.prototype.open = function (
    this: XMLHttpRequest,
    method: string,
    url: string | URL,
    async?: boolean,
    username?: string | null,
    password?: string | null,
  ): void {
    try {
      const rawUrl = typeof url === 'string' ? url : url.toString();
      xhrMeta.set(this, {
        method: String(method).toUpperCase(),
        rawUrl,
        parsed: parseLeetCodeUrl(rawUrl),
      });
    } catch {
      // Ignore malformed requests; the original open() will surface any real error.
    }
    originalOpen.call(this, method, url, async ?? true, username ?? null, password ?? null);
  };

  XMLHttpRequest.prototype.send = function (
    this: XMLHttpRequest,
    body?: Document | XMLHttpRequestBodyInit | null,
  ): void {
    const meta = xhrMeta.get(this);
    if (meta && isInteresting(meta.parsed, meta.method)) {
      this.addEventListener('load', () => {
        try {
          let data: unknown;
          if (this.responseType === '' || this.responseType === 'text') {
            data = JSON.parse(this.responseText) as unknown;
          } else if (this.responseType === 'json') {
            data = this.response;
          } else {
            return;
          }
          inspectResponse(meta.method, meta.rawUrl, data, meta.parsed);
        } catch {
          // Non-JSON or unreadable responses are not submission verdicts.
        }
      });
    }
    originalSend.call(this, body);
  };
})();
