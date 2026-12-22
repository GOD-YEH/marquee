// Starting a video, and offering to try again when one fails.
import { useCallback, useEffect, useRef } from 'react';
import { carryOn, previewOf } from '../electron/playerInfo';
import type { Item, Jellyfin, Session } from './api/jellyfin';
import type { AppCtx, PlayOptions } from './ctx';
import { clearToast, notify } from './toast';

/** Finding a show's next episode only gets a message when it takes longer than this. */
const SLOW_START_MS = 400;

export function usePlay(jf: Jellyfin, session: Session, onExpired: () => void): AppCtx['play'] {
  /** Plays what just stopped with an error, from where it was. Set by each play. */
  const again = useRef<(itemId: string, startTicks: number) => Promise<void>>();

  const play = useCallback(
    async function start(asked: Item, opts: PlayOptions = {}): Promise<void> {
      // The player opens at once; only finding a show's next episode comes before it.
      const slow = window.setTimeout(() => notify(`Starting ${asked.Name}…`), SLOW_START_MS);
      const group = asked.Type === 'Series' || asked.Type === 'Season';
      const retry = (message: string, run: () => Promise<void>) => notify(message, 'error', { label: 'Try Again', run: () => void run() });
      try {
        const item = !group ? asked : await (asked.Type === 'Series' ? jf.nextEpisode(asked.Id) : jf.nextInSeason(asked));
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
        const r = await window.marquee.player.play({
          session,
          itemId: item.Id,
          // What the player shows until the video does: the title page's own picture, which is usually here.
          preview: { ...previewOf(session.server, item), backdrop: jf.backdrop(item)?.src },
          // Track and version choices only apply to the exact title they were made for.
          ...(!group && { mediaSourceId: opts.mediaSourceId, audioIndex: opts.audioIndex, subtitleIndex: opts.subtitleIndex, remember: opts.remember }),
          startTicks: opts.startTicks ?? (opts.fromStart ? undefined : carryOn(item)),
        });
        if (!r.ok && r.status === 401) onExpired();
        else if (!r.ok && r.error) retry(r.error, () => start(item, opts));
      } catch (e: any) {
        if (e?.status !== 401) retry(e?.message || String(e), () => start(asked, opts));
      } finally {
        window.clearTimeout(slow);
      }
    },
    [jf, session, onExpired],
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

  return play;
}
