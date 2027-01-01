// The player's keyboard shortcuts: what each action is called, its default keys, and the user's
// own choices on top (Settings > Keyboard Shortcuts). Shared by the controls in every app
// (src/overlay/PlayerOverlay.tsx) and, on Windows, by the key file mpv gets (mpvInputConf), so a
// key works the same whether the controls or mpv's window has focus.
//
// A key is written as a combo: modifiers in a fixed order, then the key as KeyboardEvent.key gives
// it, letters in lower case and the space bar as "Space". For example "Space", "k",
// "Shift+ArrowLeft", "Ctrl+Alt+p".

export type PlayerAction =
  | 'play-pause'
  | 'back'
  | 'forward'
  | 'back-long'
  | 'forward-long'
  | 'volume-up'
  | 'volume-down'
  | 'mute'
  | 'fullscreen'
  | 'audio-next'
  | 'sub-next'
  | 'sub-delay-less'
  | 'sub-delay-more'
  | 'confirm'
  | 'next'
  | 'stats'
  | 'close';

export const PLAYER_ACTIONS: readonly { id: PlayerAction; label: string; keys: readonly string[] }[] = [
  { id: 'play-pause', label: 'Play / pause', keys: ['Space', 'k'] },
  { id: 'back', label: 'Back 10 s', keys: ['ArrowLeft'] },
  { id: 'forward', label: 'Forward 10 s', keys: ['ArrowRight'] },
  { id: 'back-long', label: 'Back 1 min', keys: ['Shift+ArrowLeft'] },
  { id: 'forward-long', label: 'Forward 1 min', keys: ['Shift+ArrowRight'] },
  { id: 'volume-up', label: 'Volume up', keys: ['ArrowUp'] },
  { id: 'volume-down', label: 'Volume down', keys: ['ArrowDown'] },
  { id: 'mute', label: 'Mute', keys: ['m'] },
  { id: 'fullscreen', label: 'Full screen', keys: ['f'] },
  { id: 'audio-next', label: 'Next audio track', keys: ['a'] },
  { id: 'sub-next', label: 'Next subtitle track', keys: ['s'] },
  { id: 'sub-delay-less', label: 'Subtitles 0.1 s earlier', keys: ['z'] },
  { id: 'sub-delay-more', label: 'Subtitles 0.1 s later', keys: ['x'] },
  { id: 'confirm', label: 'Skip intro / play next', keys: ['Enter'] },
  { id: 'next', label: 'Next episode', keys: ['n'] },
  { id: 'stats', label: 'Statistics', keys: ['i'] },
  { id: 'close', label: 'Close the player', keys: ['Backspace', 'q'] },
];

/** Actions that go on for as long as their key is held. The others count once for each press. */
export const HELD: ReadonlySet<PlayerAction> = new Set<PlayerAction>(['back', 'forward', 'back-long', 'forward-long', 'volume-up', 'volume-down', 'sub-delay-less', 'sub-delay-more']);

/** Actions that say in a note what they did. They don't bring the controls, which would only cover the picture: those just stay when they're up. */
export const NOTED: ReadonlySet<PlayerAction> = new Set<PlayerAction>([...HELD, 'mute', 'audio-next', 'sub-next']);

/** Keys that always do the same thing and can't be reassigned: Esc steps back out, media keys play. */
export const FIXED_KEYS = ['Escape', 'MediaPlayPause'];

/** The user's changes: an action's keys in place of its defaults. Actions left out keep their defaults. */
export type KeyMap = Partial<Record<PlayerAction, string[]>>;

/** Every action's keys, the user's choices over the defaults. */
export function playerKeys(custom?: KeyMap): Record<PlayerAction, string[]> {
  const out = {} as Record<PlayerAction, string[]>;
  for (const a of PLAYER_ACTIONS) out[a.id] = custom?.[a.id] ? [...custom[a.id]!] : [...a.keys];
  return out;
}

export const playerKeysChanged = (custom?: KeyMap) => PLAYER_ACTIONS.some((a) => custom?.[a.id]);

/** The action a combo runs, if any. */
export function actionFor(combo: string, keys: Record<PlayerAction, string[]>): PlayerAction | undefined {
  return (Object.keys(keys) as PlayerAction[]).find((a) => keys[a].includes(combo));
}

const MODIFIERS = new Set(['Shift', 'Control', 'Alt', 'Meta', 'CapsLock', 'Fn', 'FnLock', 'Hyper', 'Super', 'OS', 'AltGraph']);

/** The combo for a key press, or null for a lone modifier or a key that can't be told apart. */
export function comboOf(e: { key: string; code?: string; shiftKey: boolean; ctrlKey: boolean; altKey: boolean; metaKey: boolean }): string | null {
  let key = e.key;
  if (!key || MODIFIERS.has(key) || key === 'Unidentified' || key === 'Dead') return null;
  // Option/Alt turns letters into symbols on a Mac (Option+F types ƒ): name the key that was pressed.
  if (e.altKey && e.code && /^Key[A-Z]$/.test(e.code)) key = e.code.slice(3);
  if (e.altKey && e.code && /^Digit\d$/.test(e.code)) key = e.code.slice(5);
  if (key === ' ') key = 'Space';
  let shift = e.shiftKey;
  if (key.length === 1) {
    if (/[a-z]/i.test(key)) key = key.toLowerCase();
    // Shift is already in the character for symbols ("?" is Shift+/), so it isn't named again.
    else shift = false;
  }
  return [e.ctrlKey && 'Ctrl', e.altKey && 'Alt', shift && 'Shift', e.metaKey && 'Meta', key].filter(Boolean).join('+');
}

const NAMES: Record<string, string> = {
  Space: 'Space',
  ArrowLeft: '←',
  ArrowRight: '→',
  ArrowUp: '↑',
  ArrowDown: '↓',
  Enter: 'Enter',
  Escape: 'Esc',
  Backspace: 'Backspace',
  Delete: 'Delete',
  PageUp: 'Page Up',
  PageDown: 'Page Down',
  MediaPlayPause: 'Play/Pause key',
};

/** How a combo is shown: "Shift + ←", "⌘ ⇧ K" on a Mac. */
export function comboLabel(combo: string, mac: boolean): string {
  const parts = combo.split('+');
  // A combo ending in "+" (the plus key itself) splits into an empty last part.
  const key = combo.endsWith('+') ? '+' : parts.pop()!;
  const mods = combo.endsWith('+') ? parts.slice(0, -2) : parts;
  const name = NAMES[key] ?? (key.length === 1 ? key.toUpperCase() : key);
  if (mac) {
    const sym: Record<string, string> = { Ctrl: '⌃', Alt: '⌥', Shift: '⇧', Meta: '⌘' };
    return [...mods.map((m) => sym[m] ?? m), name].join(' ');
  }
  return [...mods.map((m) => (m === 'Meta' ? 'Win' : m)), name].join(' + ');
}

// ---------- mpv (Windows) ----------

const MPV_NAMES: Record<string, string> = {
  Space: 'SPACE',
  ArrowLeft: 'LEFT',
  ArrowRight: 'RIGHT',
  ArrowUp: 'UP',
  ArrowDown: 'DOWN',
  Enter: 'ENTER',
  Escape: 'ESC',
  Backspace: 'BS',
  Tab: 'TAB',
  Delete: 'DEL',
  Insert: 'INS',
  Home: 'HOME',
  End: 'END',
  PageUp: 'PGUP',
  PageDown: 'PGDWN',
  MediaPlayPause: 'PLAYPAUSE',
  '#': 'SHARP',
};

/** A combo in mpv's input.conf spelling ("Shift+LEFT", "K" for Shift+k), or null if mpv has no name for it. */
export function mpvKey(combo: string): string | null {
  const parts = combo.endsWith('+') ? [...combo.slice(0, -2).split('+').filter(Boolean), '+'] : combo.split('+');
  const key = parts.pop()!;
  const mods = parts;
  let name = MPV_NAMES[key] ?? (/^F\d{1,2}$/.test(key) ? key : key.length === 1 ? key : null);
  if (!name) return null;
  // mpv writes Shift+letter as the capital letter.
  if (/^[a-z]$/.test(name) && mods.includes('Shift')) {
    name = name.toUpperCase();
    mods.splice(mods.indexOf('Shift'), 1);
  }
  return [...mods, name].join('+');
}

/**
 * mpv's key file: every key of every action, plus the fixed ones, sent on to the controls as the
 * same combo the controls would see (see Playback, "marquee-key"), so both read one key map.
 */
export function mpvInputConf(custom?: KeyMap): string {
  const lines = ['# Written by Marquee from Settings > Keyboard Shortcuts. Changes here are overwritten.'];
  const keys = playerKeys(custom);
  const combos = new Set([...Object.values(keys).flat(), ...FIXED_KEYS]);
  for (const combo of combos) {
    const k = mpvKey(combo);
    // mpv takes a message once for each press unless told that it may repeat.
    const held = HELD.has(actionFor(combo, keys)!) ? 'repeatable ' : '';
    if (k) lines.push(`${k} ${held}script-message marquee-key ${JSON.stringify(combo)}`);
  }
  if (combos.has('Enter')) lines.push('KP_ENTER script-message marquee-key "Enter"');
  lines.push('MBTN_LEFT_DBL cycle fullscreen');
  // The close button of mpv's window, which is a key to mpv like any other.
  lines.push('CLOSE_WIN quit');
  return lines.join('\n') + '\n';
}
