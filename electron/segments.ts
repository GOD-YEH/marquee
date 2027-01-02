// Skipping parts of a video (docs/STANDARDS.md §8 "Skipping"): Jellyfin's media segments
// (intros, recaps, previews, commercials and credits, from the server's segment providers), those an
// episode's chapters are named for or that its season repeats, and what to do in each, as chosen in Settings › Skipping. Shared
// by mpv's side (electron/playback.ts) and the in-page player (src/web/player.ts); Android has the
// same rules in core/Segments.kt.

type SegmentType = 'Intro' | 'Recap' | 'Preview' | 'Commercial' | 'Outro';
export const SEGMENT_TYPES: SegmentType[] = ['Intro', 'Recap', 'Preview', 'Commercial', 'Outro'];

/** Show a Skip button, skip by itself, or leave it alone. */
export type SkipMode = 'button' | 'auto' | 'off';
export type SkipPrefs = Partial<Record<SegmentType, SkipMode>>;

/** Settings rows, in order: what a segment is called there. */
export const SEGMENT_NAMES: Record<SegmentType, string> = {
  Intro: 'Intros',
  Recap: 'Recaps',
  Preview: 'Previews',
  Commercial: 'Commercials',
  Outro: 'Credits',
};

const NOUN: Record<SegmentType, string> = { Intro: 'Intro', Recap: 'Recap', Preview: 'Preview', Commercial: 'Commercial', Outro: 'Credits' };
export const skipLabel = (t: SegmentType) => `Skip ${NOUN[t]}`;
export const skippedLabel = (t: SegmentType) => `Skipped ${NOUN[t]}`;

export const skipMode = (prefs: SkipPrefs | undefined, t: SegmentType): SkipMode => prefs?.[t] ?? 'button';

export const SKIP_LABELS: Record<SkipMode, string> = { button: 'Show Skip Button', auto: 'Skip Automatically', off: 'Don’t Skip' };

/** What's chosen, in a word: what goes for all of them, or that they differ. */
export function skipSummary(prefs: SkipPrefs | undefined): string {
  const modes = new Set(SEGMENT_TYPES.map((t) => skipMode(prefs, t)));
  return modes.size > 1 ? 'Custom' : SKIP_LABELS[[...modes][0]];
}

/** A part of the video, in seconds. */
export interface Segment {
  type: SegmentType;
  start: number;
  end: number;
}

const TICKS = 10_000_000;

/** The server's segments (`/MediaSegments/{id}`) that Marquee knows, in order, with no empty ones. */
export function segmentsFrom(items: { Type?: string; StartTicks?: number; EndTicks?: number }[] | undefined): Segment[] {
  return (items || [])
    .filter((x) => SEGMENT_TYPES.includes(x.Type as SegmentType) && (x.EndTicks ?? 0) > (x.StartTicks ?? 0))
    .map((x) => ({ type: x.Type as SegmentType, start: (x.StartTicks ?? 0) / TICKS, end: (x.EndTicks ?? 0) / TICKS }))
    .sort((a, b) => a.start - b.start);
}

/** One as the server has them, which is how they're saved with a download. */
export const ticksOf = (s: Segment) => ({ Type: s.type, StartTicks: Math.round(s.start * TICKS), EndTicks: Math.round(s.end * TICKS) });

/** Chinese, Japanese and Korean letters. A name in two languages often just has both: "片头 Opening". */
const CJK = '[\\u3005\\u3040-\\u30ff\\u3400-\\u9fff\\uac00-\\ud7af]+';
const IN_CJK = new RegExp(CJK, 'g');
/** In English the first words say it, up to what follows a colon, a dash or the like: a song's name, say. */
const AFTER_NAME = new RegExp(`${CJK}|[:|"“”「」『』()[\\]–—-]+`);

/** What chapters are called that can be skipped. The whole name says it: "Opening Night" is a part of the story. */
const CALLED: [SegmentType, RegExp][] = [
  ['Intro', /^((intro|opening|op|ncop)( (theme|song|music|credits?|titles?|sequence|animation))*|(main )?titles|title sequence|theme song)$/],
  ['Intro', /^(片[头頭]曲?|オープニング(テーマ|曲)?|오프닝)$/],
  ['Recap', /^(recap|previously( on .+)?|last time( on .+)?|the story so far)$/],
  ['Recap', /^(前情提要|前情回[顾顧]|上集回[顾顧]|(前回の)?あらすじ)$/],
  ['Preview', /^((next )?(episode )?preview|next (time|episode)( on .+)?)$/],
  ['Preview', /^(([下次][集回期])?[预預予]告)$/],
  ['Commercial', /^(commercials?( breaks?)?|ad breaks?|cm)$/],
  ['Outro', /^((outro|ending|ed|nced)( (theme|song|music|credits?|titles?|sequence|animation))*|((end|closing) )?credits|(end|closing) (titles?|theme|song))$/],
  ['Outro', /^(片尾曲?|エンディング(テーマ|曲)?|엔딩)$/],
];

/** What kind of part a chapter of this name is, if it's one to skip. */
export function kindOfChapter(name: string): SegmentType | undefined {
  const plain = name.normalize('NFKC').toLowerCase();
  const words = plain.split(AFTER_NAME).map((x) => x.replace(/\bchapter\b|[^a-z]+/g, ' ').trim().replace(/ +/g, ' '));
  const said = [...(plain.match(IN_CJK) ?? []), words.find(Boolean) ?? ''];
  return CALLED.find(([, called]) => said.some((x) => called.test(x)))?.[0];
}

/** How long a chapter is that's what its name says: an intro of five seconds isn't worth a button, and one of ten minutes isn't one. */
const SHORTEST_S = 10;
const LONGEST_S = 240;

/**
 * With the parts of an episode that its chapters are named for, of each kind the server hasn't
 * `marked`. A movie's "Opening" is a scene.
 */
export function withChapters(marked: Segment[], item: Video): Segment[] {
  if (item.Type !== 'Episode') return marked;
  const starts = (item.Chapters ?? []).map((c) => (c.StartPositionTicks ?? 0) / TICKS);
  const named = (item.Chapters ?? []).flatMap((c, n): Segment[] => {
    const type = kindOfChapter(c.Name ?? '');
    const [start, end] = [starts[n], starts[n + 1] ?? (item.RunTimeTicks ?? 0) / TICKS];
    return type && end - start >= SHORTEST_S && end - start <= LONGEST_S && !marked.some((m) => m.type === type) ? [{ type, start, end }] : [];
  });
  return [...marked, ...named].sort((a, b) => a.start - b.start);
}

/** What's looked at of an item here. */
interface Video {
  Id?: string;
  Type?: string;
  SeriesId?: string;
  SeasonId?: string;
  IndexNumber?: number | null;
  RunTimeTicks?: number;
  Chapters?: { Name?: string; StartPositionTicks?: number }[];
}

/** An opening or an ending is a song cut for television: a minute and a half, in nearly every show. */
const SONG_S = { from: 80, to: 100 };
/** Two that are the same differ by no more than where the cut is. */
const SAME_S = 1.5;
const lengthOf = (s: Segment) => s.end - s.start;

/** The chapters of that length whose names say nothing: a number or a time, or the word that another has with another number ("Chapter 3"). */
function songsIn(item: Video): Segment[] {
  const all = item.Chapters ?? [];
  const words = all.map((c) => (c.Name ?? '').normalize('NFKC').toLowerCase().replace(/[^\p{L}]+/gu, ''));
  const length = (item.RunTimeTicks ?? 0) / TICKS;
  const starts = [...all.map((c) => (c.StartPositionTicks ?? 0) / TICKS), length];
  return words.flatMap((word, n): Segment[] => {
    const s: Segment = { type: starts[n]! < length / 2 ? 'Intro' : 'Outro', start: starts[n]!, end: starts[n + 1]! };
    const nameless = !word || words.some((w, i) => i !== n && w === word);
    return nameless && lengthOf(s) >= SONG_S.from && lengthOf(s) <= SONG_S.to ? [s] : [];
  });
}

/** What could be the opening or the ending, where nothing says so yet. */
const unsaid = (known: Segment[], item: Video) =>
  item.Type === 'Episode' ? songsIn(item).filter((s) => !known.some((k) => k.type === s.type || (k.start < s.end && s.start < k.end))) : [];

/**
 * The opening and the ending of an episode whose chapters have no names: one as long as a song, in
 * the same half of most of the `others` around it too. When two could be it, neither is.
 */
export function repeatedIn(known: Segment[], item: Video, others: Video[]): Segment[] {
  const theirs = others.filter((o) => o.Id !== item.Id && (o.Chapters?.length ?? 0) > 1).map(songsIn);
  const enough = Math.max(2, Math.ceil(theirs.length / 2));
  const again = (s: Segment) => theirs.filter((o) => o.some((x) => x.type === s.type && Math.abs(lengthOf(x) - lengthOf(s)) <= SAME_S)).length;
  const found = unsaid(known, item).filter((s) => again(s) >= enough);
  return found.filter((s) => found.every((x) => x === s || x.type !== s.type));
}

/** Finds those, with a look at the episodes around this one if it's worth one. `get` asks the server for them. */
export async function findRepeated(known: Segment[], item: Video, get: (path: string) => Promise<{ Items?: Video[] } | undefined>): Promise<Segment[]> {
  if (!item.SeriesId || !item.SeasonId || !unsaid(known, item).length) return [];
  const around = async (from: number) =>
    (await get(`/Shows/${item.SeriesId}/Episodes?seasonId=${item.SeasonId}&isMissing=false&fields=Chapters&enableImages=false&enableUserData=false&startIndex=${from}&limit=12`))?.Items ?? [];
  // Openings change in the course of a long season. Its numbers may go on from the one before, though.
  const from = Math.max(0, (item.IndexNumber ?? 0) - 7);
  const others = await around(from);
  return repeatedIn(known, item, from && others.length < 3 ? await around(0) : others);
}

/** How long until a server that couldn't say what's marked is asked again. */
const AGAIN_MS = [3_000, 10_000, 30_000, 60_000];

/**
 * Finds out what can be skipped in the video that plays, and gives it to `keep`: at once what a
 * download has `saved` of it and its chapters tell, then what the server says, and then what the
 * episodes around it tell, which `get` asks for. A server that can't say is asked again, for as long
 * as this video is `still` on.
 */
export async function findSegments(o: {
  ask: () => Promise<{ Items?: Parameters<typeof segmentsFrom>[0] } | undefined>;
  saved?: Parameters<typeof segmentsFrom>[0];
  get?: Parameters<typeof findRepeated>[2];
  item: () => Video;
  still: () => boolean;
  keep: (segments: Segment[]) => void;
  again?: number[];
}): Promise<void> {
  let known: Segment[] = [];
  const keep = (marked: typeof o.saved) => o.keep((known = withChapters(segmentsFrom(marked), o.item())));
  const lookAround = async () => {
    const more = o.get && (await findRepeated(known, o.item(), o.get).catch(() => []));
    if (more?.length && o.still()) o.keep([...known, ...more].sort((a, b) => a.start - b.start));
  };
  keep(o.saved);
  for (const wait of [...(o.again ?? AGAIN_MS), undefined]) {
    try {
      const marked = (await o.ask())?.Items;
      keep(marked);
      return lookAround();
    } catch (e: any) {
      // One older than 10.10 doesn't know the question.
      if (e?.status >= 400 && e.status < 500) return lookAround();
      if (wait === undefined) return;
    }
    await new Promise((done) => setTimeout(done, wait));
    if (!o.still()) return;
  }
}

export const segmentKey = (s: Segment) => `${s.type}@${s.start}`;

/** Credits, or a look at the next episode, that run to the end: skipping them means the next episode or nothing. */
const isLast = (s: Segment, duration: number) => (s.type === 'Outro' || s.type === 'Preview') && duration > 0 && s.end >= duration - 10;

/**
 * What the player does at `t` seconds:
 * - `button`: show Skip (Intro, Recap…); pressing it goes to the segment's end.
 * - `auto`: skip it now, once (`done` holds the segments already skipped, so going back into one
 *   shows its button instead of skipping again).
 * - `next`: show Up Next. From the credits or the preview that run to the end, else the last 30 seconds.
 * - `auto-next`: those set to skip by themselves, with an episode after: play it now.
 */
type SegmentAction =
  | { kind: 'none' }
  | { kind: 'button'; seg: Segment }
  | { kind: 'auto'; seg: Segment }
  | { kind: 'next' }
  | { kind: 'auto-next'; seg: Segment };

export function segmentAt(
  t: number,
  duration: number,
  segs: Segment[],
  prefs: SkipPrefs | undefined,
  hasNext: boolean,
  done: ReadonlySet<string>,
): SegmentAction {
  for (const seg of segs) {
    // The last second of a segment isn't worth a button.
    if (t < seg.start || t >= seg.end - 1) continue;
    const mode = skipMode(prefs, seg.type);
    if (mode === 'off') continue;
    if (isLast(seg, duration)) {
      if (!hasNext) continue; // nothing after them to skip to
      if (mode === 'auto' && !done.has(segmentKey(seg))) return { kind: 'auto-next', seg };
      return { kind: 'next' };
    }
    if (mode === 'auto' && !done.has(segmentKey(seg))) return { kind: 'auto', seg };
    return { kind: 'button', seg };
  }
  // No credits marked to the end, or they're set to Off: Up Next for the last 30 seconds.
  if (hasNext && duration > 120 && t >= duration - 30 && t < duration) return { kind: 'next' };
  return { kind: 'none' };
}
