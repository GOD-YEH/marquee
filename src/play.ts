// Starting a video, having it ready before that, and offering to try again when one fails.
import { useCallback, useEffect, useRef, type PointerEvent } from 'react';
import { Early } from '../electron/early';
import { goesOnFrom, previewOf } from '../electron/playerInfo';
import type { PlayRequest } from '../electron/types';
import type { Item, Jellyfin, Session } from './api/jellyfin';
import type { AppCtx, PlayOptions } from './ctx';
import { clearToast, notify } from './toast';

/** Finding a show's next episode only gets a message when it takes longer than this. */
const SLOW_START_MS = 400;
/** What the pointer or the keyboard stays on for this long is likely to be pressed. */
const REST_MS = 100;

let resting: number | undefined;
const move = () => window.clearTimeout(resting);
/** Handlers for a button that plays something. `ready` is called once it's about to be pressed. */
export const onWay = (ready: () => void) => {
  const rest = () => {
    move();
    resting = window.setTimeout(ready, REST_MS);
  };
  return {
    onPointerEnter: (e: PointerEvent) => e.pointerType === 'mouse' && rest(),
    onPointerLeave: move,
    onPointerDown: (e: PointerEvent) => e.button === 0 && ready(),
    onFocus: rest,
    onBlur: move,
  };
};

const isGroup = (it: Item) => it.Type === 'Series' || it.Type === 'Season';

export function usePlay(jf: Jellyfin, session: Session, onExpired: () => void): Pick<AppCtx, 'play' | 'ready'> {
  /** The episodes that shows are up to, looked for ahead. They're soon others. */
  const episodes = useRef(new Early(undefined, 20_000));
  const episodeOf = useCallback((of: Item) => (of.Type === 'Series' ? jf.nextEpisode(of.Id) : jf.nextInSeason(of)), [jf]);

  const request = useCallback(
    (asked: Item, item: Item, opts: PlayOptions): PlayRequest => ({
      session,
      itemId: item.Id,
      item,
      // What the player shows until the video does: the title page's own picture, which is usually here.
      preview: { ...previewOf(session.server, item), backdrop: jf.backdrop(item)?.src },
      // Track and version choices only apply to the exact title they were made for.
      ...(!isGroup(asked) && { mediaSourceId: opts.mediaSourceId, audioIndex: opts.audioIndex, subtitleIndex: opts.subtitleIndex, remember: opts.remember }),
      startTicks: opts.startTicks ?? (opts.fromStart ? undefined : goesOnFrom(item)),
    }),
    [jf, session],
  );

  const ready = useCallback(
    async (asked: Item, opts: PlayOptions = {}) => {
      const item = !isGroup(asked) ? asked : await episodes.current.get(asked.Id, () => episodeOf(asked)).catch(() => undefined);
      if (item) window.marquee.player.prepare(request(asked, item, opts));
    },
    [episodeOf, request],
  );

  /** Plays what just stopped with an error, from where it was. Set by each play. */
  const again = useRef<(itemId: string, startTicks: number) => Promise<void>>();

  const play = useCallback(
    async function start(asked: Item, opts: PlayOptions = {}): Promise<void> {
      // The player opens at once; only finding a show's next episode comes before it.
      const slow = window.setTimeout(() => notify(`Starting ${asked.Name}…`), SLOW_START_MS);
      const retry = (message: string, run: () => Promise<void>) => notify(message, 'error', { label: 'Try Again', run: () => void run() });
      try {
        const item = !isGroup(asked) ? asked : await episodes.current.take(asked.Id, () => episodeOf(asked));
        window.clearTimeout(slow);
        if (!item) return notify(`${asked.Name} has no episodes yet.`, 'error');
        clearToast();
        again.current = async (itemId, startTicks) => {
          if (itemId === item.Id) return start(item, { ...opts, startTicks });
          // An episode that came up by itself: its details are the server's to give.
          await jf.item(itemId).then(
            (next) => start(next, { startTicks }),
            (e) => e?.status !== 401 && retry(e?.message || String(e), () => again.current!(itemId, startTicks)),
          );
        };
        const r = await window.marquee.player.play(request(asked, item, opts));
        if (!r.ok && r.status === 401) onExpired();
        else if (!r.ok && r.error) retry(r.error, () => start(item, opts));
      } catch (e: any) {
        if (e?.status !== 401) retry(e?.message || String(e), () => start(asked, opts));
      } finally {
        window.clearTimeout(slow);
      }
    },
    [jf, episodeOf, request, onExpired],
  );

  useEffect(() => {
    const off = window.marquee.player.onEvent((e) => {
      if (e.type !== 'error') return;
      const { at } = e;
      notify(e.message, 'error', at && { label: 'Try Again', run: () => void again.current?.(at.itemId, at.positionTicks) });
    });
    return () => {
      off();
      // Signed out: there's nobody left to try it for.
      again.current = undefined;
    };
  }, []);

  return { play, ready };
}
