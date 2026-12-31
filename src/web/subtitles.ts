// The words of the video in the page's player: where they come from, and what there is of them so far.
//
// - A download's are in files beside it.
// - The ones inside a video are read out of its file, a few minutes ahead (filmsubs.ts), so they're here about as soon as
//   the picture is.
// - The rest comes from the server: files beside the video, and tracks the video's index leaves out. For one of those the
//   server reads the whole video first, so it's asked once the video plays.
//
// What came once is kept while the title is open: going back to a track, or on in another quality, shows it at once.
import { assFile, LinesNear, subtitlesIn, type FilmSubtitles, type Line, type SubtitleTrack } from '../filmsubs';
import { indexAt, NoParts, partsOf, within } from '../parts';
import { cueOf, parseAssText, parseVtt, type Cue } from './vtt';

/** A styled track (ASS or SSA) for libass to draw, and the addresses of the fonts attached to the video. */
export interface AssTrack {
  /** The file, or its head when the lines come a few at a time. */
  content: string;
  /** Those that have come so far. It only grows. */
  lines: Line[];
  fonts: string[];
}

/** Styled formats, as the server calls them. */
export const STYLED = new Set(['ass', 'ssa']);

/** A track to show, and the places it can come from. */
export interface Wanted {
  /** Which it is, among the title's. */
  key: string;
  /** Its number among the file's streams, and what it's stored as. */
  index: number;
  codec: string;
  /** To be drawn the way the file has it, rather than in the player's own style. */
  styled: boolean;
  /** The file a download has for it. */
  saved?: { url: string; format: string };
  /** The video's file, when it's inside that. */
  file?: string;
  /** Not when it isn't worth the server reading a whole video for it. */
  server?(format: 'ass' | 'vtt', stopped: AbortSignal): Promise<Response>;
  fonts(): string[];
  /** Nobody has chosen it (electron/said.ts), so nobody waits for it, and nothing is said when it can't be had. */
  unasked?: boolean;
}

/** What there is of a track: all of it, or the lines so far. */
interface Kept {
  ass: boolean;
  content: string;
  lines: Line[];
  near?: LinesNear;
  track?: AssTrack;
  /** Nothing here can draw its styles. */
  plain?: boolean;
  /** Its words as cues, and how many of the lines those are of. */
  cues?: Cue[];
  read: number;
}

/** The server may have to read a whole film for them. */
const SERVER_MS = 5 * 60_000;
/** A proxy in front of it may give up waiting before that. The server reads on, so it's asked again, so many times. */
const GAVE_UP = [504, 524];
const TRIES = 6;
/** When none has come for so long, counted from when the video plays, it says that they're on their way. */
const SLOW_MS = 1500;

export class Subtitles {
  /** The words of the chosen track. None when it's off, part of the picture, or drawn by libass. */
  cues: Cue[] = [];
  /** The chosen track when libass draws it. */
  ass: AssTrack | null = null;
  private wanted?: Wanted;
  private now = 0;
  private kept = new Map<string, Kept>();
  private coming = new Set<string>();
  private films = new Map<string, Promise<FilmSubtitles | undefined>>();
  private closing = new AbortController();
  private playing = signal();
  private slow?: ReturnType<typeof setTimeout>;

  constructor(
    /** There's something else to draw. */
    private changed: () => void,
    private say: (notice: string) => void,
  ) {}

  /** Shows a track from now on, or none. */
  show(w?: Wanted) {
    this.wanted = w;
    clearTimeout(this.slow);
    const kept = w && this.kept.get(w.key);
    if (kept) return this.draw(w, kept);
    this.hand([], null);
    if (!w) return;
    this.prepare(w);
    void this.playing.given.then(() => {
      if (!w.unasked && this.wanted === w && this.coming.has(w.key)) this.slow = setTimeout(() => this.say('Loading subtitles…'), SLOW_MS);
    });
  }

  /** There's something of it already. */
  has(key: string) {
    return this.kept.has(key);
  }

  /** Fetches a track that's about to be shown. */
  prepare(w: Wanted) {
    if (this.kept.has(w.key) || this.coming.has(w.key)) return;
    this.coming.add(w.key);
    void this.fetch(w, this.closing.signal);
  }

  /** The video is here now, in seconds. */
  at(now: number) {
    this.now = now;
    if (this.wanted) this.kept.get(this.wanted.key)?.near?.at(now);
  }

  /** The video plays: now the server has time for more. */
  started() {
    this.playing.give();
  }

  /** Another title opens, or none. */
  close() {
    this.closing.abort();
    this.closing = new AbortController();
    this.playing = signal();
    this.kept.clear();
    this.coming.clear();
    this.films.clear();
    this.show();
  }

  /** Nothing here can draw what a styled track says (Chinese without its font, in a browser): its words, then, in the page's own fonts. */
  plain(track: AssTrack): boolean {
    const w = this.wanted;
    const kept = w && this.kept.get(w.key);
    if (!kept || this.ass !== track) return false;
    kept.plain = true;
    this.draw(w, kept);
    return true;
  }

  // ---------- Where they come from ----------

  private async fetch(w: Wanted, closing: AbortSignal) {
    if (w.saved) {
      const content = await fetch(w.saved.url, { signal: closing }).then((r) => (r.ok ? r.text() : undefined)).catch(() => undefined);
      if (content != null) return this.keep(w, { ass: w.saved.format === 'ass', content, lines: [], read: 0 }, closing);
    }
    const track = w.file ? (await this.inFile(w.file, closing))?.track(w.index, w.codec) : undefined;
    if (closing.aborted) return;
    if (track) this.follow(w, track, closing);
    else await this.fromServer(w, closing);
  }

  private inFile(file: string, closing: AbortSignal) {
    let film = this.films.get(file);
    if (!film) {
      film = subtitlesIn(partsOf(file, closing), indexAt(file, closing)).catch((e) => {
        // It may answer the next time.
        if (!(e instanceof NoParts)) this.films.delete(file);
        return undefined;
      });
      this.films.set(file, film);
    }
    return film;
  }

  /** Has the lines of a track come as the video needs them. */
  private follow(w: Wanted, track: SubtitleTrack, closing: AbortSignal) {
    const kept: Kept = { ass: track.kind === 'ass', content: track.head, lines: [], read: 0 };
    const lost = () => {
      this.coming.add(w.key);
      void this.fromServer(w, closing, near);
    };
    const near = (kept.near = new LinesNear(
      track,
      (lines) => {
        kept.lines.push(...lines);
        this.keep(w, kept, closing);
      },
      lost,
    ));
    closing.addEventListener('abort', () => near.close());
    near.at(this.now);
    // Nobody says anything for minutes. That's an answer too.
    if (near.idle) this.keep(w, kept, closing);
    // Some of them are better than none until the server has read them all.
    void this.playing.given.then(() => track.complete()).then((all) => all || near.over || lost(), () => undefined);
  }

  /** `instead`: what has brought them until now. */
  private async fromServer(w: Wanted, closing: AbortSignal, instead?: LinesNear) {
    if (w.file) await this.playing.given;
    // Styled ones as the file has them. What every server can make is the words.
    for (const format of !w.server ? [] : STYLED.has(w.codec) ? (['ass', 'vtt'] as const) : (['vtt'] as const)) {
      const content = await this.ask(w, format, closing);
      if (content == null) continue;
      instead?.close();
      return this.keep(w, { ass: format === 'ass', content, lines: [], read: 0 }, closing);
    }
    if (closing.aborted) return;
    this.coming.delete(w.key);
    if (w.unasked || this.wanted?.key !== w.key || this.kept.get(w.key)?.lines.length) return;
    clearTimeout(this.slow);
    this.say('Couldn’t load those subtitles');
  }

  private async ask(w: Wanted, format: 'ass' | 'vtt', closing: AbortSignal) {
    for (let tries = 0; tries < TRIES && !closing.aborted; tries++) {
      try {
        const [status, text] = await within(SERVER_MS, closing, async (stopped) => {
          const r = await w.server!(format, stopped);
          return [r.status, r.ok ? await r.text() : undefined] as const;
        });
        if (text != null || !GAVE_UP.includes(status)) return text;
      } catch {
        return undefined;
      }
    }
    return undefined;
  }

  // ---------- What there is to draw ----------

  private keep(w: Wanted, kept: Kept, closing: AbortSignal) {
    if (closing.aborted) return;
    this.coming.delete(w.key);
    this.kept.set(w.key, kept);
    if (this.wanted?.key !== w.key) return;
    clearTimeout(this.slow);
    this.draw(this.wanted, kept);
  }

  private draw(w: Wanted, kept: Kept) {
    kept.near?.at(this.now);
    if (kept.ass && w.styled && !kept.plain) this.hand([], (kept.track ??= { content: kept.content, lines: kept.lines, fonts: w.fonts() }));
    else this.hand(cuesOf(kept), null);
  }

  private hand(cues: Cue[], ass: AssTrack | null) {
    if (!cues.length && !this.cues.length && !ass && !this.ass) return;
    this.cues = cues;
    this.ass = ass;
    this.changed();
  }
}

function cuesOf(kept: Kept): Cue[] {
  const { ass, content, lines, near } = kept;
  if (!near) return (kept.cues ??= ass ? parseAssText(content) : parseVtt(content));
  const more = lines.slice(kept.read);
  kept.read = lines.length;
  const cues = ass ? parseAssText(assFile(content, more)) : more.flatMap((l) => cueOf(l.start, l.end, l.said) ?? []);
  return (kept.cues = [...(kept.cues ?? []), ...cues].sort((a, b) => a.start - b.start));
}

/** Something to wait for that happens once. */
function signal() {
  let give!: () => void;
  const given = new Promise<void>((r) => (give = r));
  return { given, give };
}
