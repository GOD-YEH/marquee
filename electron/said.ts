// "What did they say?" Skipping back a little shows what's said there, in the language it's said in, up to where one
// came from. Then it goes again. Nobody has to have chosen subtitles for that, and it chooses none: the sheet, what the
// server hears and what's kept for the show all stay as they were. The rules are Android's too (core, Said.kt), with the
// same examples (tests/examples/said.json).
import { isImageSub, langKey, type StreamInfo } from './tracks';

/** Someone who goes back further than this wants to see it again, not to catch a line. */
const MOST_S = 30.5;
/** The last line can be read to its end. */
export const READ_S = 2;

/**
 * Until where, in seconds, what's said shows after a skip from `from` to `to`; undefined when it doesn't. `until` is what
 * that was before the skip: presses add up, and one ahead leaves it as long as it isn't reached.
 */
export function saidUntil(from: number, to: number, until?: number): number | undefined {
  const end = to < from ? Math.max(from, until ?? 0) : until;
  return end !== undefined && inside(to, end) ? end : undefined;
}

/** Whether `at` is still in the part that's shown again. */
export const inside = (at: number, until: number) => at < until && until - at <= MOST_S;
/** Whether what's said can go again: the part is over, or the video has gone somewhere else. */
export const isOver = (at: number, until: number) => at > until + READ_S || until - at > MOST_S + 1;

/** Subtitles with only what's in another language, on signs, or sung. Whoever has those on has none for the rest. */
const PARTLY = /\b(forced|signs?|songs?)\b/i;
const partly = (s: StreamInfo) => !!s.IsForced || PARTLY.test(s.Title || '');

/**
 * The subtitles that say what's heard in the sound at `audio`: in its language and with all of it, rather text than
 * pictures, rather the words alone than every sound as well. Undefined when there are none, and when subtitles are on
 * anyway (`sub`). `can`: whether they can be here at once.
 */
export function saidIn<T extends StreamInfo>(streams: T[], audio: number | undefined, sub: number | undefined, can: (s: T) => boolean): number | undefined {
  const subtitles = streams.filter((s) => s.Type === 'Subtitle');
  const on = subtitles.find((s) => s.Index === sub);
  if (on && !partly(on)) return undefined;
  const lang = langKey(streams.find((s) => s.Type === 'Audio' && (audio === undefined || s.Index === audio))?.Language);
  if (!lang) return undefined;
  const less = (s: T) => (s.IsHearingImpaired || /\b(sdh|cc)\b/i.test(s.Title || '') ? 1 : 0) + (isImageSub(s.Codec) ? 2 : 0);
  const all = subtitles.filter((s) => langKey(s.Language) === lang && !partly(s) && !/comment/i.test(s.Title || '') && can(s));
  return all.sort((a, b) => less(a) - less(b))[0]?.Index;
}
