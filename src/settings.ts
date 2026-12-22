// The app's settings, for every screen: read once as the app starts, so a page showing them opens with
// them, and changed at once.
import { useSyncExternalStore } from 'react';

type Saved = Awaited<ReturnType<typeof window.marquee.settings.get>>;

let now: Saved | null = null;
const listeners = new Set<() => void>();
const set = (s: Saved) => {
  now = s;
  listeners.forEach((l) => l());
  return s;
};

export const loadSettings = () => window.marquee.settings.get().then(set);

export async function saveSettings(patch: Partial<Saved>) {
  if (now) set({ ...now, ...patch });
  await window.marquee.settings.set(patch);
  // What was saved, with what follows from it (the mpv found at a new path).
  await loadSettings();
}

export const useSettings = () =>
  useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => now,
  );
