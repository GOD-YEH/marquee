// window.marquee's player and controls when the player runs in the page instead of in mpv:
// the web version (bridge.ts) and the desktop app on macOS (src/macPlayer.ts).
import { Superseded } from '../../electron/playerInfo';
import type { MarqueeApi } from '../../electron/preload';
import type { WebPlayer } from './player';

/** window.marquee's player and controls for a player that runs in the page: the web version's, and the Mac app's. */
export function inPagePlayerApi(engine: WebPlayer): Pick<MarqueeApi, 'player' | 'overlay'> {
  return {
    player: {
      play: async (req) => {
        try {
          await engine.play(req);
          return { ok: true };
        } catch (e: any) {
          // Closed while it was opening, or another video was started since: nothing went wrong.
          if (e instanceof Superseded) return { ok: true };
          void engine.stop();
          return { ok: false, error: e?.message || String(e), status: e?.status };
        }
      },
      prepare: (req) => void engine.prepare(req),
      stop: () => engine.stop(),
      onEvent: (cb) => engine.onEvent(cb),
    },
    overlay: {
      getState: async () => engine.getState(),
      cmd: (c) => engine.command(c),
      // The desktop player blurs the video behind the controls through mpv; in the page CSS does it.
      glass: () => undefined,
      // A browser tab has no window buttons; the Mac app passes its own in (src/macPlayer.ts).
      windowButtons: () => undefined,
      passThrough: () => undefined,
      fitVideo: () => undefined,
      // Keys reach the controls directly in the page.
      onKey: () => () => undefined,
      onActive: () => () => undefined,
      emptied: () => undefined,
      onTurning: () => () => undefined,
      onState: (cb) => engine.onState(cb),
    },
  };
}
