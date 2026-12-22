// Requests to Jellyfin, shared by the app (src/api), the desktop player (playback.ts) and the
// web player (src/web/player.ts). Plain fetch, so it runs in Electron's main process and in a page.

/** A request still unanswered after this long is given up, so a stalled server shows an error instead of loading forever. */
export const REQUEST_TIMEOUT_MS = 30_000;

/** A failure to reach the server at all (or in time), rather than an answer that says no. Worth trying again. */
export const unreachable = (message: string) => Object.assign(new Error(message), { unreachable: true });
export const isUnreachable = (e: any): boolean => e?.unreachable === true;

/** A failed request in words people can act on, in place of the engine's ("Failed to fetch", "fetch failed"). HTTP errors, which carry a `status`, pass through. */
export function readableError(e: any): Error {
  if (typeof e?.status === 'number' || isUnreachable(e)) return e;
  if (e?.name === 'TimeoutError') return unreachable('The server took too long to answer.');
  if (e?.name === 'AbortError') return e;
  return unreachable("Couldn't reach the server.");
}

/**
 * fetch with a time limit, reading the reply as JSON (null when empty). An HTTP error is thrown
 * with its `status`, worded by `httpError`.
 */
export async function fetchJson<T = any>(url: string, init: RequestInit, httpError: (status: number) => string): Promise<T> {
  let text: string;
  try {
    const res = await fetch(url, { ...init, signal: init.signal ?? AbortSignal.timeout(REQUEST_TIMEOUT_MS) });
    if (!res.ok) throw Object.assign(new Error(httpError(res.status)), { status: res.status });
    text = await res.text();
  } catch (e) {
    throw readableError(e);
  }
  try {
    return (text ? JSON.parse(text) : null) as T;
  } catch {
    throw new Error("The server's reply couldn't be read.");
  }
}
