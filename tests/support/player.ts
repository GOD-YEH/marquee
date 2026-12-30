// The Windows player (electron/playback.ts) for the tests, without Electron's windows: with a stand-in for mpv
// (tests/playback.test.ts), or with the real one and a real server (tests/server).
import type { TestContext } from 'node:test';
import { Playback } from '../../electron/playback';
import type { OverlayState, PictureMode, PlayerEvent, PlayRequest, Session } from '../../electron/types';

type Options = ConstructorParameters<typeof Playback>[0];

/** The player with everything it told the app. `mpv`: the program to start. `more`: what's not as usual. */
export function playerWith(t: Pick<TestContext, 'after'>, session: Session, mpv: string, more: Partial<Options> = {}) {
  const it = {
    state: {} as OverlayState,
    statuses: [] as string[],
    /** The short notes over the video. */
    notes: [] as string[],
    events: [] as PlayerEvent[],
    /** Every mpv there has been, by its process. */
    pids: [] as number[],
    onScreen: false,
    /** How long the program for the controls' page takes to start. */
    preparing: 0,
    volume: { level: 100, muted: false },
    mode: 'standard' as PictureMode,
    remembered: [] as object[],
    count: (type: PlayerEvent['type']) => it.events.filter((e) => e.type === type).length,
    play: (itemId: string, more: Partial<PlayRequest> = {}) => it.playback.play({ session, itemId, ...more }),
    prepare: (itemId: string) => it.playback.prepare({ session, itemId }),
    playback: undefined as unknown as Playback,
  };
  let noted: number | undefined;
  it.playback = new Playback({
    version: '0',
    mpvExe: () => mpv,
    configDir: () => undefined,
    inputConf: () => undefined,
    deviceId: () => 'tests',
    fullscreen: () => false,
    prefs: () => ({}),
    savePref: () => undefined,
    volume: () => it.volume,
    saveVolume: (v) => (it.volume = v),
    trackMemory: () => undefined,
    rememberTracks: (_series, patch) => it.remembered.push(patch),
    pictureMode: () => it.mode,
    savePictureMode: (mode) => (it.mode = mode),
    quality: () => undefined,
    local: async () => null,
    autoplayNext: () => true,
    windows: {
      prepare: () => new Promise((r) => setTimeout(r, it.preparing)),
      attach: async (pid) => {
        it.pids.push(pid);
        it.onScreen = true;
      },
      send: (channel, state) => {
        if (channel !== 'overlay:state') return;
        it.state = structuredClone(state as OverlayState);
        const status = it.state.status ?? '';
        if (it.statuses.at(-1) !== status) it.statuses.push(status);
        const { notice } = it.state;
        if (notice && notice.id !== noted) it.notes.push(notice.text);
        noted = notice?.id;
      },
      act: () => undefined,
      close: () => (it.onScreen = false),
    },
    emit: (e) => it.events.push(e),
    ...more,
  });
  t.after(() => it.playback.kill());
  return it;
}
