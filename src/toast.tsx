// Short messages at the bottom of the window (docs/STANDARDS.md §4): one at a time, gone by
// themselves, or at a click.
import { useEffect, useSyncExternalStore } from 'react';
import { useExit } from './motion';

type Kind = 'info' | 'error';
type Msg = { id: number; text: string; kind: Kind };

const STAY_MS: Record<Kind, number> = { info: 3500, error: 7000 };
/** How long it takes to leave (styles.css, .toast.leaving). */
const LEAVE_MS = 160;

let current: Msg | null = null;
let count = 0;
const listeners = new Set<() => void>();
const set = (m: Msg | null) => {
  current = m;
  listeners.forEach((l) => l());
};

/** Shows a short message at the bottom of the window. */
export const notify = (text: string, kind: Kind = 'info') => set({ id: ++count, text, kind });
export const clearToast = () => set(null);

export default function Toast() {
  const now = useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => current,
  );
  const { shown, leaving } = useExit(now, LEAVE_MS);
  useEffect(() => {
    if (!now) return;
    const t = window.setTimeout(clearToast, STAY_MS[now.kind]);
    return () => window.clearTimeout(t);
  }, [now]);
  if (!shown) return null;
  return (
    <div
      key={shown.id}
      className={`toast ${shown.kind} ${leaving ? 'leaving' : ''}`}
      role={shown.kind === 'error' ? 'alert' : 'status'}
      title="Dismiss"
      onClick={clearToast}
    >
      {shown.text}
    </div>
  );
}
