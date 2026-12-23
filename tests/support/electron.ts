// Stands in for Electron in the tests (scripts/test.mjs puts it in Electron's place): only what the
// tested files ask of it.
let online = true;
/** Whether this computer has a network, as far as the tested code can tell. */
export const setOnline = (on: boolean) => {
  online = on;
};
export const net = { isOnline: () => online };
export const screen = { getDisplayMatching: () => ({ displayFrequency: 60 }) };
let stillness = false;
/** Whether the person asked for less movement. */
export const setStillness = (on: boolean) => {
  stillness = on;
};
export const systemPreferences = { getAnimationSettings: () => ({ prefersReducedMotion: stillness }) };
export const app = { isPackaged: false, getVersion: () => '0.0.0' };
export const shell = { openExternal: async () => undefined };
