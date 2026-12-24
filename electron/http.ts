// Requests to Jellyfin, shared by the app (src/api), the desktop player (playback.ts) and the
// web player (src/web/player.ts). Plain fetch, so it runs in Electron's main process and in a page.

/** A request still unanswered after this long is given up, so a stalled server shows an error instead of loading forever. */
export const REQUEST_TIMEOUT_MS = 30_000;

/** A failure to reach the server at all (or in time), rather than an answer that says no. Worth trying again. */
export const unreachable = (message: string) => Object.assign(new Error(message), { unreachable: true });
export const isUnreachable = (e: any): boolean => e?.unreachable === true;

/** What an error answer from the server means. */
export function httpMessage(status: number): string {
  if (status === 401) return 'You were signed out by the server.';
  if (status === 403) return 'The server doesn’t allow your account to do that.';
  if (status === 404) return 'The server couldn’t find that. It may have been removed.';
  return status >= 500 ? `The server ran into a problem (error ${status}).` : `The server turned that down (error ${status}).`;
}

/** A failed request in words people can act on, in place of the engine's ("Failed to fetch", "fetch failed"). HTTP errors, which carry a `status`, pass through. */
export function readableError(e: any): Error {
  if (typeof e?.status === 'number' || isUnreachable(e)) return e;
  if (e?.name === 'TimeoutError') return unreachable('The server took too long to answer.');
  if (e?.name === 'AbortError') return e;
  return unreachable('Couldn’t reach the server.');
}

/** Whether an address is on the signed-in server (which may sit under a path, as https://host/jellyfin). The sign-in goes nowhere else. */
export function onServer(url: string, server: string): boolean {
  try {
    // Compared as addresses, not text: "HTTP://NAS:80" and "http://nas/" are the same place.
    const at = new URL(url);
    const base = new URL(server);
    const root = base.pathname.replace(/\/+$/, '');
    return at.origin === base.origin && (at.pathname === root || at.pathname.startsWith(`${root}/`));
  } catch {
    return false;
  }
}

/** Whether the server is there at all. Any answer counts, but it has to come soon. */
export const answers = (server: string): Promise<boolean> =>
  fetch(`${server}/System/Info/Public`, { cache: 'no-store', signal: AbortSignal.timeout(4_000) }).then(
    () => true,
    () => false,
  );

/**
 * fetch with a time limit, reading the reply as JSON (null when empty). An error answer is thrown
 * with its `status`.
 */
export async function fetchJson<T = any>(url: string, init: RequestInit): Promise<T> {
  let text: string;
  try {
    const res = await fetch(url, { ...init, signal: init.signal ?? AbortSignal.timeout(REQUEST_TIMEOUT_MS) });
    if (!res.ok) throw Object.assign(new Error(httpMessage(res.status)), { status: res.status });
    text = await res.text();
  } catch (e) {
    throw readableError(e);
  }
  try {
    return (text ? JSON.parse(text) : null) as T;
  } catch {
    throw new Error('The server’s reply couldn’t be read.');
  }
}
