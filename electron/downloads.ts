// Downloads on the desktop (docs/STANDARDS.md §11): movies and episodes saved to a folder the user
// picks, to watch without a connection. One file at a time, going on from where it stopped
// (electron/fileFetch.ts) and trying as long as it takes while the server is away, with subtitles,
// artwork and what can be skipped beside it. The list lives in userData/downloads.json; each person
// signed in sees only their own. A smaller copy comes in pieces instead (electron/pieceFetch.ts), and the
// next episodes of the shows chosen for it come by themselves (electron/following.ts). Where a download
// was left is kept here and sent to the server once it answers ("the newer place wins"). The same design
// as Android's download/Downloads.kt.
import { net } from 'electron';
import fs from 'node:fs';
import path from 'node:path';
import { Readable } from 'node:stream';
import {
  containerExt,
  downloadBaseName,
  downloadError,
  downloadKey,
  formatBytes,
  isActive,
  isComing,
  isDownloadable,
  nextDownloadedEpisode,
  placeOf,
  positionSync,
  readDownloads,
  roomFor,
  SPARE_BYTES,
  subtitlesToSave,
  withPlace,
} from './downloadRules';
import { cutLooseEnd, FileFetch, partSize, patiently, retryAfter, sizeOf, Speed, type Fetched } from './fileFetch';
import { AHEAD, ahead, at, leftBehind, watchedOnes } from './following';
import { fetchJson, isUnreachable, REQUEST_TIMEOUT_MS } from './http';
import { PieceFetch } from './pieceFetch';
import { saveFile } from './saveFile';
import { askForCopy, bytesOf, copied, copyOf, copyWith, type DownloadSize } from './smaller';
import { findRepeated, segmentsFrom, ticksOf, withChapters } from './segments';
import { firstTracks, type TrackMemory } from './tracks';
import type { DownloadEntry, DownloadPatch, DownloadPlace, DownloadsInfo, Follow, LocalMedia, Session } from './types';

/** The address scheme the app serves downloaded files on (videos, subtitles, artwork). */
export const MEDIA_SCHEME = 'marquee-media';

/** Times in a row the server may answer with an error before a download stops and waits for Try Again. */
const MAX_TRIES = 6;
/** A place saved this recently is still being watched: the player tells the server itself. */
const WATCHING_MS = 15_000;
/** How long after a download its intro and credits may still turn up on the server, which looks for them overnight. */
const MARKING_MS = 7 * 24 * 60 * 60_000;
/** The details a download keeps, for its page offline and for matching tracks. */
const ITEM_FIELDS = 'Overview,Genres,MediaSources,MediaStreams,Chapters,CanDownload,PrimaryImageAspectRatio';

const GONE = 'The file isn’t on this computer any more.';
const NO_COPY = 'Your server can’t make a smaller copy. Choose Original for Download Quality in Settings to download the file as it is.';
/** How often shows are looked at for new episodes while nothing else has them looked at. */
const LOOK_MS = 3 * 60 * 60_000;

interface Options {
  /** downloads.json */
  file: string;
  /** Where new downloads go. */
  folder: () => string;
  session: () => Session | null;
  authHeader: (s: Session) => string;
  deviceId: () => string;
  /** How large new ones may be. */
  size: () => DownloadSize;
  /** What was chosen earlier in a show, for the sound of a smaller copy. */
  trackMemory: (seriesId: string) => TrackMemory | undefined;
  /** The player can't read subtitles out of every file (the Mac app's in-page player), so those are saved too. */
  saveEmbeddedSubtitles: boolean;
  /** The list changed: tell the screens. */
  emit: (info: DownloadsInfo) => void;
  /** One came further down, or was left somewhere else. */
  patch: (patch: DownloadPatch) => void;
  /** A file is coming down (or no longer): the computer shouldn't fall asleep over it. */
  busy: (on: boolean) => void;
}

export class Downloads {
  private all: DownloadEntry[] = [];
  private follows: Follow[] = [];
  /** What keeps a show's next episodes from coming, by the show. */
  private held = new Map<string, string>();
  private running = false;
  private wakeUp?: () => void;
  private tries = new Map<string, number>();
  /** The download being fetched, so pausing or removing it (or quitting) can stop it. */
  private current?: { key: string; fetch: FileFetch | PieceFetch; over: Promise<unknown> };
  private perSecond = 0;
  private free = 0;
  /** Set by stop() (quitting, signing out) until the next resume(). */
  private stopped = false;
  private starting = new Set<string>();
  private removing = new Set<Promise<void>>();
  private looking?: Promise<void>;
  private syncing?: Promise<boolean>;
  private looksAhead?: Promise<void>;
  private looksAgain?: Promise<void>;
  /** The title that was played last, until the player is closed: its file stays where it is. */
  private open?: string;
  /** Titles whose subtitles and artwork are coming down now. */
  private extras = new Map<string, Promise<void>>();
  /** Subtitles, artwork and segments the server had none of: not asked for again until the next start. */
  private noLuck = new Set<string>();
  /** The partial files can be gone on with. */
  private ready: Promise<unknown>;
  private again?: NodeJS.Timeout;

  constructor(private opts: Options) {
    this.ready = Promise.all(this.load().map(cutLooseEnd)).then(() => this.look());
  }

  // ---------- Reading the list ----------

  /**
   * Whether a download belongs to the person signed in. By their id alone, which no two servers share:
   * the same server under another address (at home, away) still has their downloads.
   */
  private mine(e: DownloadEntry, s = this.opts.session()) {
    return !!s && e.userId === s.userId;
  }

  entries(): DownloadEntry[] {
    const s = this.opts.session();
    return this.all.filter((e) => this.mine(e, s));
  }

  entry(itemId: string): DownloadEntry | undefined {
    return this.entries().find((e) => e.itemId === itemId);
  }

  private snapshot(): DownloadsInfo {
    const following = this.followed().map(({ seriesId }) => ({ seriesId, why: this.held.get(seriesId) }));
    return { entries: this.entries(), perSecond: this.perSecond, folder: this.opts.folder(), freeBytes: this.free, following };
  }

  /** As it's known now. A drive can take its time to answer: what it says comes after. */
  info(): DownloadsInfo {
    void this.look().then(() => this.measure());
    return this.snapshot();
  }

  /** How much of what's still coming is here, 0 to 1, or -1 when nothing is on its way. */
  progress(): number {
    const coming = this.entries().filter(isActive);
    const total = coming.reduce((n, e) => n + e.total, 0);
    return total > 0 ? coming.reduce((n, e) => n + e.bytes, 0) / total : -1;
  }

  /** A downloaded title ready to play, or null when it isn't here (yet, or any more). */
  async local(itemId: string): Promise<LocalMedia | null> {
    const e = this.entry(itemId);
    if (!e || e.state !== 'done') return null;
    const file = path.join(e.folder, e.file);
    if (!(await isFile(file))) {
      void this.look();
      return null;
    }
    const url = (name: string) => `${MEDIA_SCHEME}://dl/${encodeURIComponent(e.itemId)}/${encodeURIComponent(name)}`;
    const subtitles: LocalMedia['subtitles'] = [];
    for (const x of e.subtitles) {
      const at = path.join(e.folder, x.file);
      if (await isFile(at)) subtitles.push({ index: x.index, url: url(x.file), path: at, format: path.extname(x.file).slice(1) });
    }
    return { entry: e, url: url(e.file), path: file, subtitles };
  }

  /** The downloaded episode after this one, for Up Next without a connection. */
  nextEpisode(item: any): any | undefined {
    return nextDownloadedEpisode(this.entries(), item);
  }

  // ---------- Starting, pausing, removing ----------

  /**
   * Starts downloading an item (the version `sourceId`, or its first). `tracks`: what's chosen on its
   * page, for a smaller copy, which has one sound. Returns why it couldn't, or null once it's on its way.
   * One that stopped or was paused goes on from what's here; one that's already coming down, or here, is
   * left as it is.
   */
  async start(itemId: string, sourceId?: string, tracks: Tracks = {}): Promise<string | null> {
    const s = this.opts.session();
    if (!s) return 'Sign in to download.';
    const had = this.entry(itemId);
    if (had) {
      if (had.state !== 'failed' && had.state !== 'paused') return null;
      if (!startsAnew(had) && (!sourceId || sourceId === had.sourceId)) {
        this.goOn([itemId]);
        return null;
      }
      sourceId ??= had.sourceId; // another version now, or another size
    }
    // Asked for by hand: it may come by itself again too.
    if (this.follows.some((f) => f.userId === s.userId && f.skip.includes(itemId)))
      this.follows = this.follows.map((f) => (f.userId === s.userId ? { ...f, skip: f.skip.filter((id) => id !== itemId) } : f));
    return this.begin(s, itemId, sourceId, tracks);
  }

  private async begin(s: Session, itemId: string, sourceId?: string, tracks: Tracks = {}, auto = false): Promise<string | null> {
    const key = downloadKey({ userId: s.userId, itemId });
    if (this.starting.has(key)) return null;
    this.starting.add(key);
    try {
      return await this.add(s, itemId, sourceId, tracks, auto);
    } finally {
      this.starting.delete(key);
    }
  }

  private async add(s: Session, itemId: string, sourceId: string | undefined, tracks: Tracks, auto: boolean): Promise<string | null> {
    let item: any;
    try {
      item = await this.api(s, `/Items/${encodeURIComponent(itemId)}?userId=${s.userId}&fields=${ITEM_FIELDS}`);
    } catch (e: any) {
      return e?.message || 'Couldn’t reach the server.';
    }
    if (item?.CanDownload === false) return 'The server doesn’t allow downloads for your account.';
    if (!isDownloadable(item)) return 'This title can’t be downloaded.';
    const files: any[] = (item.MediaSources || []).filter((m: any) => !m.IsRemote);
    const source = files.find((m) => m.Id === sourceId) || files[0];

    const root = this.opts.folder();
    const cant = `Marquee can’t save to ${root}. Choose another folder in Settings.`;
    try {
      await fs.promises.mkdir(root, { recursive: true });
    } catch {
      return cant;
    }
    const size = bytesOf(source, this.opts.size());
    const limit = copyOf(source, this.opts.size());
    const memory = item.Type === 'Episode' && item.SeriesId ? this.opts.trackMemory(item.SeriesId) : undefined;
    const copy = limit && copyWith(source, limit, firstTracks(tracks, source, memory));
    // Its details are those of what comes down.
    if (copy) item = { ...item, MediaSources: [copied(source, copy)] };
    const room = roomFor(await freeBytes(root), this.all);
    if (size > room) return `There isn’t enough space: ${item.Name} needs ${formatBytes(size)} and ${formatBytes(Math.max(0, room + SPARE_BYTES))} is free.`;

    // It takes the place of the one there was.
    const had = this.entry(itemId);
    if (had) this.forget([had]);
    const base = downloadBaseName(item);
    let folder: string;
    try {
      folder = await this.freeFolder(root, base);
      await fs.promises.mkdir(folder, { recursive: true });
    } catch {
      return cant;
    }
    if (this.opts.session()?.userId !== s.userId) return null; // signed out meanwhile
    const entry: DownloadEntry = {
      itemId: item.Id,
      server: s.server,
      userId: s.userId,
      item,
      sourceId: source.Id,
      ...(copy && { copy }),
      ...(auto && { auto }),
      folder,
      file: `${base}.${copy ? 'mp4' : containerExt(source.Container)}`,
      state: 'queued',
      bytes: 0,
      total: size,
      subtitles: [],
      positionTicks: item.UserData?.PlaybackPositionTicks || 0,
      played: !!item.UserData?.Played,
      unsynced: false,
      positionAt: Date.now(),
      addedAt: Date.now(),
    };
    this.update([...this.all.filter((e) => downloadKey(e) !== downloadKey(entry)), entry]);
    this.kick();
    void this.fetchExtras(s, entry);
    return null;
  }

  /**
   * A folder in `root` for the title: "Low Tide (2023)", else "Low Tide (2023) 2"… Never one that
   * something else is in: the folder may be the person's own library, with a file of the same name.
   */
  private async freeFolder(root: string, base: string): Promise<string> {
    // One just removed may be about to go.
    await Promise.all(this.removing);
    const taken = new Set(this.all.map((e) => path.resolve(e.folder)));
    for (let n = 1; ; n++) {
      const dir = path.join(root, n === 1 ? base : `${base} ${n}`);
      const inIt = await fs.promises.readdir(dir).catch((e) => (e?.code === 'ENOENT' ? [] : ['?']));
      if (!inIt.length && !taken.has(path.resolve(dir))) return dir;
    }
  }

  // These take as many as were chosen, and change the list once.

  /** Goes on with those that were paused, stopped or are waiting to try again, from what's here already. */
  goOn(itemIds: string[]) {
    for (const e of this.entries().filter((x) => itemIds.includes(x.itemId) && startsAnew(x))) void this.anew(e);
    const keys = this.keysOf(itemIds, (e) => e.state !== 'done' && e.state !== 'downloading' && !startsAnew(e));
    keys.forEach((key) => this.tries.delete(key));
    this.change(keys, { state: 'queued', error: undefined });
    this.kick();
  }

  /** Asks for it once more, as large as it may be by now. */
  private async anew(e: DownloadEntry) {
    const s = this.opts.session();
    const why = s && (await this.begin(s, e.itemId, e.sourceId, { audioIndex: e.copy?.audio, subtitleIndex: e.copy?.drawn }, e.auto));
    if (why) this.change(downloadKey(e), { error: why });
  }

  pause(itemIds: string[]) {
    const keys = this.keysOf(itemIds, isActive);
    this.change(keys, { state: 'paused', error: undefined });
    if (this.current && keys.has(this.current.key)) this.current.fetch.cancel();
    // Another may be waiting behind them.
    this.wakeUp?.();
  }

  /** Removes downloads (or cancels them): their files go, and their folders if nothing else is in them. */
  remove(itemIds: string[]) {
    const gone = this.entries().filter((e) => itemIds.includes(e.itemId));
    // One that would only come again by itself stays away.
    const not = gone.filter((e) => !e.played).map((e) => e.itemId);
    this.follows = this.follows.map((f) => {
      const some = not.filter((id) => gone.some((e) => e.itemId === id && e.userId === f.userId && e.item?.SeriesId === f.seriesId) && !f.skip.includes(id));
      return some.length ? { ...f, skip: [...f.skip, ...some] } : f;
    });
    this.forget(gone);
    void this.lookAhead();
  }

  // ---------- The next episodes of a show, by themselves (electron/following.ts) ----------

  private followed() {
    const s = this.opts.session();
    return this.follows.filter((f) => f.userId === s?.userId);
  }

  /**
   * Keeps the next episodes of a show here from now on, or no longer. Resolves to what keeps the first of them from
   * coming, or null. Afterwards, those that are here stay, and those still on their way don't come.
   */
  async follow(seriesId: string, on: boolean): Promise<string | null> {
    const s = this.opts.session();
    if (!s) return 'Sign in to download.';
    const others = this.follows.filter((f) => f.userId !== s.userId || f.seriesId !== seriesId);
    this.held.delete(seriesId);
    if (on) {
      this.follows = [...others, { userId: s.userId, seriesId, skip: [] }];
      this.update(this.all);
      await this.lookAhead();
      return this.held.get(seriesId) ?? null;
    }
    this.follows = others;
    const its = (e: DownloadEntry) => this.mine(e, s) && !!e.auto && e.item?.SeriesId === seriesId;
    const coming = this.all.filter((e) => its(e) && e.state !== 'done');
    this.all = this.all.map((e) => (its(e) ? { ...e, auto: undefined } : e));
    if (coming.length) this.forget(coming);
    else this.update(this.all);
    return null;
  }

  /** Looks at every show that's followed: what has been watched goes, and the next ones come. Once more when it's asked for meanwhile. */
  lookAhead(): Promise<void> {
    if (this.looksAhead)
      return (this.looksAgain ??= this.looksAhead.then(() => {
        this.looksAgain = undefined;
        return this.lookAhead();
      }));
    return (this.looksAhead = this.lookAheadNow()
      .catch((e) => console.error('Looking at the next episodes failed:', e))
      .finally(() => (this.looksAhead = undefined)));
  }

  private async lookAheadNow() {
    await this.ready;
    const s = this.opts.session();
    if (!s || this.stopped) return;
    this.forget(watchedOnes(this.entries(), this.open));
    for (const { seriesId } of this.followed()) {
      const held = await this.lookAt(s, seriesId).catch(() => this.held.get(seriesId));
      if (this.opts.session()?.userId !== s.userId) return;
      if (held === this.held.get(seriesId)) continue;
      if (held) this.held.set(seriesId, held);
      else this.held.delete(seriesId);
      this.opts.emit(this.snapshot());
    }
  }

  /** One show. Resolves to what keeps an episode from coming. */
  private async lookAt(s: Session, seriesId: string): Promise<string | undefined> {
    const id = encodeURIComponent(seriesId);
    const [last, next] = await Promise.all([
      this.api(s, `/Items?userId=${s.userId}&parentId=${id}&recursive=true&includeItemTypes=Episode&sortBy=DatePlayed&sortOrder=Descending&limit=1&enableTotalRecordCount=false`),
      this.api(s, `/Shows/NextUp?userId=${s.userId}&seriesId=${id}&limit=1&enableResumable=true&disableFirstEpisode=false`),
    ]);
    const first = at(last?.Items?.[0], next?.Items?.[0]);
    // All of it has been watched.
    if (!first) return undefined;
    const from = await this.api(s, `/Shows/${id}/Episodes?userId=${s.userId}&startItemId=${encodeURIComponent(first.Id)}&limit=${AHEAD * 8}&isMissing=false&fields=MediaSources,CanDownload`);
    const follow = () => this.followed().find((f) => f.seriesId === seriesId);
    const wanted = ahead(from?.Items ?? [], follow()?.skip ?? []);
    for (const episode of wanted) {
      if (!follow() || this.stopped) return undefined;
      if (this.entry(episode)) continue;
      const why = await this.begin(s, episode, undefined, {}, true);
      if (why) return why;
    }
    if (follow()) this.forget(leftBehind(this.entries(), seriesId, wanted, this.open));
    return undefined;
  }

  /** The signed-in person's downloads among `itemIds` that `which` is true for. */
  private keysOf(itemIds: string[], which: (e: DownloadEntry) => boolean) {
    return new Set(this.entries().filter((e) => itemIds.includes(e.itemId) && which(e)).map(downloadKey));
  }

  private forget(gone: DownloadEntry[]) {
    if (!gone.length) return;
    const keys = new Set(gone.map(downloadKey));
    const cur = this.current && keys.has(this.current.key) ? this.current : undefined;
    cur?.fetch.cancel();
    keys.forEach((key) => this.tries.delete(key));
    this.update(this.all.filter((e) => !keys.has(downloadKey(e))));
    this.wakeUp?.();
    const work = (async () => {
      // A stopped download closes its file first (Windows won't delete an open one).
      await cur?.over.catch(() => undefined);
      for (const e of gone) await deleteFiles(e).catch((err) => console.error('Removing a download’s files failed:', err));
      await this.measure();
    })();
    this.removing.add(work);
    void work.finally(() => this.removing.delete(work));
  }

  // ---------- The worker: one download at a time while any is waiting ----------

  /** Goes on with what's left: someone signed in, the server answers again, the computer woke up. */
  resume() {
    this.stopped = false;
    this.again ??= setInterval(() => void this.lookAhead(), LOOK_MS);
    this.again.unref?.();
    if (this.entries().some((e) => e.state === 'stopped'))
      this.update(this.all.map((e) => (this.mine(e) && e.state === 'stopped' ? { ...e, state: 'queued' as const, error: undefined } : e)));
    this.kick();
  }

  /** Stops the download in progress (quitting, signing out); it goes on from there next time. */
  stop() {
    this.stopped = true;
    clearInterval(this.again);
    this.again = undefined;
    const cur = this.current;
    cur?.fetch.cancel();
    // Quitting doesn't wait for the worker to say so.
    if (cur) this.change(cur.key, { state: 'queued' });
    this.wakeUp?.();
  }

  private next(): DownloadEntry | undefined {
    // Only the signed-in person's: someone else's wait for them to sign in.
    return this.stopped ? undefined : this.entries().find((e) => isActive(e) && e.state !== 'stopped');
  }

  /** Starts the worker, or wakes it. */
  private kick() {
    this.wakeUp?.();
    if (this.running || !this.next()) return;
    this.running = true;
    this.work().then(
      () => {
        this.running = false;
        this.kick(); // one may have been added just as it found nothing left to do
      },
      (e) => {
        this.running = false;
        console.error('Downloads stopped:', e);
      },
    );
  }

  /** Waits, until something changes that may help. */
  private rest(ms: number) {
    return new Promise<void>((resolve) => {
      const done = () => {
        clearTimeout(timer);
        this.wakeUp = undefined;
        resolve();
      };
      const timer = setTimeout(done, ms);
      this.wakeUp = done;
    });
  }

  private async work() {
    await this.ready;
    for (;;) {
      const s = this.opts.session();
      const next = this.next();
      if (!s || !next) return;
      if (!net.isOnline()) {
        const waits = (e: DownloadEntry) => this.mine(e, s) && isActive(e) && e.state !== 'stopped';
        if (this.all.some((e) => waits(e) && e.state !== 'waiting')) this.update(this.all.map((e) => (waits(e) ? { ...e, state: 'waiting' as const, error: undefined } : e)));
        await this.rest(60_000);
        continue;
      }
      const key = downloadKey(next);
      this.change(key, { state: 'downloading', error: undefined });
      const r = await this.fetchVideo(s, next);
      const now = this.all.find((e) => downloadKey(e) === key);
      if (r.kind === 'done') {
        this.tries.delete(key);
        this.change(key, { state: 'done', bytes: r.size, total: r.size, error: undefined });
        if (now) void this.fetchExtras(s, now);
        // Those it takes the place of can go.
        if (now?.auto) void this.lookAhead();
      } else if (r.kind === 'cancelled') {
        // Paused, removed, signed out or quitting: the list says which.
        if (now?.state === 'downloading') this.change(key, { state: 'queued' });
      } else if (r.kind === 'failed') {
        this.tries.delete(key);
        // The others would hear the same. They go on once someone signs in.
        if (r.why === 'server' && r.status === 401)
          this.update(this.all.map((e) => (e.userId === next.userId && isActive(e) ? { ...e, state: 'stopped' as const, error: downloadError(401) } : e)));
        else
          this.change(key, {
            state: 'failed',
            error:
              r.why === 'server'
                ? downloadError(r.status)
                : r.why === 'copy'
                  ? NO_COPY
                  : r.why === 'space'
                    ? 'There isn’t enough space on this computer.'
                    : `Marquee can’t save to ${path.dirname(next.folder)}. Check that its drive is connected.`,
          });
      } else {
        // As long as more of it comes each time, it may be cut off as often as it likes.
        const n = r.moved ? 1 : (this.tries.get(key) ?? 0) + 1;
        this.tries.set(key, n);
        if (r.status && n >= MAX_TRIES) {
          this.tries.delete(key);
          this.change(key, { state: 'failed', error: next.copy ? 'Your server couldn’t convert this video.' : downloadError(r.status) });
        } else if (now && isActive(now)) {
          this.change(key, { state: 'retrying' });
          await this.rest(retryAfter(n));
        }
      }
    }
  }

  private async fetchVideo(s: Session, e: DownloadEntry): Promise<Fetched> {
    const key = downloadKey(e);
    const speed = new Speed();
    let measured = Date.now();
    const here = (bytes: number, change: Partial<DownloadEntry> = {}) => {
      this.perSecond = speed.add(performance.now(), bytes);
      this.patch(key, { bytes, ...change });
      if (Date.now() - measured < 10_000) return;
      measured = Date.now();
      void this.measure();
    };
    const common = {
      headers: { Authorization: this.opts.authHeader(s) },
      target: path.join(e.folder, e.file),
      room: async () => (await freeBytes(e.folder)) - SPARE_BYTES,
    };
    const { copy } = e;
    const fetch = copy
      ? new PieceFetch({
          ...common,
          ask: async (signal) => {
            const body = JSON.stringify(askForCopy(s.userId, e.sourceId, copy));
            const info = await this.api(s, `/Items/${encodeURIComponent(e.itemId)}/PlaybackInfo?userId=${s.userId}`, { method: 'POST', body, signal });
            const made = ((info?.MediaSources || []) as any[]).find((m) => m.Id === e.sourceId)?.TranscodingUrl;
            return made && { url: s.server + made, session: info.PlaySessionId };
          },
          release: ({ session }) => {
            const of = new URLSearchParams({ deviceId: this.opts.deviceId(), playSessionId: session ?? '' });
            if (session) void this.api(s, `/Videos/ActiveEncodings?${of}`, { method: 'DELETE' }).catch(() => undefined);
          },
          // How large it gets shows as it comes.
          onBytes: (bytes, total) => here(bytes, { total }),
        })
      : new FileFetch({
          ...common,
          url: `${s.server}/Items/${encodeURIComponent(e.sourceId)}/Download`,
          stamp: e.stamp,
          // Until the server has answered once, it's what the library says, which can be out of date.
          size: e.stamp ? e.total : 0,
          onAnswer: (total, stamp) => this.change(key, { total: total || e.total, stamp }),
          onBytes: (bytes) => here(bytes),
        });
    const over = fetch.run();
    this.current = { key, fetch, over };
    this.opts.busy(true);
    try {
      const r = await over;
      this.perSecond = 0;
      // The last of it was never told.
      if (r.kind !== 'done') this.patch(key, { bytes: await partSize(path.join(e.folder, e.file)) });
      return r;
    } finally {
      this.opts.busy(false);
      this.current = undefined;
    }
  }

  // ---------- What comes with a video ----------

  /** Artwork, what can be skipped and subtitles, saved with the video. What didn't come is fetched again by sync(). */
  private fetchExtras(s: Session, e: DownloadEntry): Promise<void> {
    const key = downloadKey(e);
    const before = this.extras.get(key);
    const all = (before ?? Promise.resolve())
      .then(() => this.fetchExtrasNow(s, key))
      .finally(() => {
        if (this.extras.get(key) === all) this.extras.delete(key);
      });
    this.extras.set(key, all);
    return all;
  }

  private async fetchExtrasNow(s: Session, key: string) {
    const here = () => this.all.find((x) => downloadKey(x) === key);
    let e = here();
    if (e && !e.art) await this.fetchArt(s, e);
    if ((e = here())) await this.fetchSegments(s, e);
    if (!(e = here())) return; // removed meanwhile
    // The server is busy with the copy until then.
    if (e.copy && e.state !== 'done') return;
    const source = (e.item?.MediaSources || []).find((m: any) => m.Id === e!.sourceId);
    // For those inside the file the server has to read all of it, so they wait until the video is here.
    for (const sub of subtitlesToSave(source, this.opts.saveEmbeddedSubtitles && e.state === 'done')) {
      if (e.subtitles.some((x) => x.index === sub.index)) continue;
      const file = `subtitle-${sub.index}.${sub.format}`;
      const url = `${s.server}/Videos/${encodeURIComponent(e.itemId)}/${encodeURIComponent(e.sourceId)}/Subtitles/${sub.index}/0/Stream.${sub.format}`;
      const saved = await this.fetchSmall(s, url, file, e.folder);
      if (!(e = here())) return;
      if (saved) this.change(key, { subtitles: [...e.subtitles.filter((x) => x.index !== sub.index), { index: sub.index, file }] });
    }
  }

  private async fetchArt(s: Session, e: DownloadEntry) {
    const url = landscape(s.server, e.item);
    if (!url) return;
    // Named for what arrives: servers send JPEG, some pictures are PNG or SVG.
    const name = await this.fetchSmall(s, url, (type) => `art.${/png/.test(type) ? 'png' : /svg/.test(type) ? 'svg' : 'jpg'}`, e.folder);
    if (name) this.change(downloadKey(e), { art: name });
  }

  /** Where the intro, the credits and so on are, for Skip without a connection. */
  private async fetchSegments(s: Session, e: DownloadEntry) {
    if (e.segments && (e.segments.length || Date.now() - e.addedAt > MARKING_MS)) return;
    const what = `segments ${e.itemId}`;
    if (this.noLuck.has(what)) return;
    let marked: any[];
    try {
      marked = (await this.api(s, `/MediaSegments/${encodeURIComponent(e.itemId)}`))?.Items ?? [];
    } catch (err) {
      // An answer that says no comes from a server without them (before 10.10).
      if (isUnreachable(err)) return;
      marked = [];
    }
    // The episodes around it aren't there without a connection: what they tell is saved with it.
    const more = await findRepeated(withChapters(segmentsFrom(marked), e.item), e.item, (path) => this.api(s, `${path}&userId=${s.userId}`)).catch(() => []);
    const segments = [...marked.map(({ Type, StartTicks, EndTicks }) => ({ Type, StartTicks, EndTicks })), ...more.map(ticksOf)];
    if (!segments.length) this.noLuck.add(what);
    this.change(downloadKey(e), { segments });
  }

  /** Saves a small file (a subtitle, the artwork) into `folder`. Resolves to its name, or null. */
  private async fetchSmall(s: Session, url: string, name: string | ((type: string) => string), folder: string): Promise<string | null> {
    if (this.noLuck.has(url)) return null;
    try {
      const res = await fetch(url, { headers: { Authorization: this.opts.authHeader(s) }, signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS * 4) });
      if (!res.ok) {
        this.noLuck.add(url);
        await res.body?.cancel();
        return null;
      }
      const data = Buffer.from(await res.arrayBuffer());
      const file = typeof name === 'string' ? name : name(res.headers.get('content-type') || '');
      const to = path.join(folder, file);
      await fs.promises.writeFile(`${to}.part`, data);
      await patiently(() => fs.promises.rename(`${to}.part`, to));
      return file;
    } catch {
      return null;
    }
  }

  // ---------- Watching ----------

  /**
   * Where a downloaded title was left here, as the player reports it: first with `synced` false, then
   * again once the server has heard. Reaching the credits (90%) counts as watched, like the server.
   */
  savePosition(itemId: string, positionTicks: number, synced: boolean) {
    const e = this.entry(itemId);
    if (!e) return;
    const runtime = Number(e.item?.RunTimeTicks) || 0;
    const ended = runtime > 0 && positionTicks >= runtime * 0.9;
    const at = ended ? 0 : Math.round(positionTicks);
    this.open = itemId;
    if (!synced) this.place(e, { positionTicks: at, played: e.played || ended, unsynced: true, positionAt: Date.now() });
    // It may have gone on since, which the server hears next.
    else if (e.unsynced && e.positionTicks === at) {
      this.place(e, { ...placeOf(e), unsynced: false });
      // The one after the next can come.
      if (e.played) void this.lookAhead();
    }
  }

  /**
   * Once the server answers. Where downloads were left without a connection goes to it, and what was
   * watched somewhere else since comes here: the newer place wins (positionSync). Subtitles and artwork
   * that didn't come down the first time are fetched, downloads waiting for the server go on, and the
   * next episodes come. True when the server learned something, so the screens showing it can reload.
   * `closed`: nothing is playing any more.
   */
  sync(closed = false): Promise<boolean> {
    if (closed) this.open = undefined;
    return (this.syncing ??= this.syncNow().finally(() => {
      this.syncing = undefined;
      void this.lookAhead();
    }));
  }

  private async syncNow(): Promise<boolean> {
    const s = this.opts.session();
    if (!s) return false;
    await this.look();
    const ids = this.entries().map((e) => e.itemId);
    if (!ids.length) return false;
    const asked = Date.now();
    const there: any[] = [];
    try {
      // An address has room for about two hundred ids.
      for (let i = 0; i < ids.length; i += 100) there.push(...((await this.api(s, `/Items?userId=${s.userId}&ids=${ids.slice(i, i + 100).join(',')}`))?.Items ?? []));
    } catch {
      return false;
    }
    this.resume();
    let told = false;
    for (const item of there) {
      const e = this.entry(item.Id);
      if (!e || (e.unsynced && Date.now() - e.positionAt < WATCHING_MS)) continue;
      const what = positionSync(e, item, asked);
      if (what === 'adopt')
        this.place(e, { positionTicks: item.UserData.PlaybackPositionTicks || 0, played: !!item.UserData.Played, unsynced: false, positionAt: asked });
      else if (what === 'send') {
        try {
          if (e.played && e.positionTicks === 0) await this.api(s, `/UserPlayedItems/${encodeURIComponent(e.itemId)}?userId=${s.userId}`, { method: 'POST' });
          else
            await this.api(s, '/Sessions/Playing/Stopped', {
              method: 'POST',
              body: JSON.stringify({ ItemId: e.itemId, MediaSourceId: e.sourceId, PositionTicks: e.positionTicks, IsPaused: true, PlayMethod: 'DirectPlay' }),
            });
          const now = this.entry(e.itemId);
          if (now?.positionAt === e.positionAt) this.place(now, { ...placeOf(now), unsynced: false });
          told = true;
        } catch {
          /* next time */
        }
      }
    }
    for (const e of this.entries()) if (e.state === 'done' && !e.away) await this.fetchExtras(s, e);
    return told;
  }

  // ---------- Serving files to the page (marquee-media://dl/<item>/<file>) ----------

  /** Serves a downloaded file to the in-page player and the Downloads page, with ranges for seeking. Only files a download made. */
  async serve(req: Request): Promise<Response> {
    const u = new URL(req.url);
    let itemId: string | undefined, name: string | undefined;
    try {
      [itemId, name] = u.pathname.split('/').filter(Boolean).map(decodeURIComponent);
    } catch {
      return new Response(null, { status: 404 }); // an address with a broken %-escape
    }
    const e = u.host === 'dl' && itemId ? this.entry(itemId) : undefined;
    const allowed = e && name && (name === e.file || name === e.art || e.subtitles.some((x) => x.file === name));
    const file = allowed ? path.join(e.folder, name) : '';
    if (!file || !(await isFile(file))) return new Response('Not found', { status: 404 });
    const size = await sizeOf(file);
    const type = contentType(name);
    const head = { 'Content-Type': type, 'Accept-Ranges': 'bytes', 'Access-Control-Allow-Origin': '*' };
    const m = /^bytes=(\d*)-(\d*)$/.exec(req.headers.get('range') || '');
    if (m && (m[1] || m[2])) {
      const start = m[1] ? Number(m[1]) : Math.max(0, size - Number(m[2]));
      const end = m[1] && m[2] ? Math.min(Number(m[2]), size - 1) : size - 1;
      if (start >= size || end < start) return new Response(null, { status: 416, headers: { ...head, 'Content-Range': `bytes */${size}` } });
      return new Response(Readable.toWeb(fs.createReadStream(file, { start, end })) as ReadableStream, {
        status: 206,
        headers: { ...head, 'Content-Length': String(end - start + 1), 'Content-Range': `bytes ${start}-${end}/${size}` },
      });
    }
    return new Response(Readable.toWeb(fs.createReadStream(file)) as ReadableStream, { status: 200, headers: { ...head, 'Content-Length': String(size) } });
  }

  // ---------- The list ----------

  /** Changes one of them, or each of several. */
  private change(which: string | ReadonlySet<string>, now: Partial<DownloadEntry>) {
    const is = (e: DownloadEntry) => (typeof which === 'string' ? downloadKey(e) === which : which.has(downloadKey(e)));
    if (this.all.some(is)) this.update(this.all.map((e) => (is(e) ? { ...e, ...now } : e)));
  }

  private update(next: DownloadEntry[]) {
    this.all = next;
    saveFile(this.opts.file, JSON.stringify({ entries: next, follows: this.follows }, null, 1));
    this.opts.emit(this.snapshot());
  }

  private place(e: DownloadEntry, place: DownloadPlace) {
    this.patch(downloadKey(e), place);
    saveFile(this.placesFile, JSON.stringify({ places: Object.fromEntries(this.all.map((x) => [downloadKey(x), placeOf(x)])) }));
  }

  /** Changes one without saving the list, which is long: how far it is, or where it was left. */
  private patch(key: string, change: Partial<DownloadEntry>) {
    this.all = this.all.map((e) => (downloadKey(e) === key ? { ...e, ...change } : e));
    const e = this.all.find((x) => downloadKey(x) === key);
    if (e && this.mine(e)) this.opts.patch({ itemId: e.itemId, change, perSecond: this.perSecond });
  }

  /** The room left where new downloads go: told when it's no longer what the screens show. */
  async measure() {
    const before = formatBytes(this.free);
    this.free = await freeBytes(this.opts.folder());
    if (formatBytes(this.free) !== before) this.opts.emit(this.snapshot());
  }

  /** Where titles were left, on its own: it changes every few seconds of watching, and the list is long. */
  private get placesFile() {
    return path.join(path.dirname(this.opts.file), 'downloads-places.json');
  }

  /** Reads the list. Returns the files Marquee was cut off in the middle of. */
  private load(): string[] {
    let text: string;
    try {
      text = fs.readFileSync(this.opts.file, 'utf8');
    } catch {
      return []; // none yet
    }
    const saved = readDownloads(text);
    this.follows = saved.follows;
    // The next change writes the list anew, so one that can't be read (all of) is kept aside.
    if (!saved.whole) fs.copyFile(this.opts.file, `${this.opts.file}.unreadable`, () => undefined);
    let places: Record<string, DownloadPlace> = {};
    try {
      places = JSON.parse(fs.readFileSync(this.placesFile, 'utf8')).places ?? {};
    } catch {
      /* none yet */
    }
    const entries = saved.entries.map((e) => withPlace(e, places[downloadKey(e)]));
    this.all = entries.map((e) => (isActive(e) ? { ...e, state: 'queued' as const, error: undefined } : e));
    return entries.filter((e) => e.state === 'downloading').map((e) => path.join(e.folder, e.file));
  }

  /** Resolves once the list agrees with what's on the disks: drives come and go, and people move and delete files. */
  look(): Promise<void> {
    return (this.looking ??= this.lookNow().finally(() => (this.looking = undefined)));
  }

  private async lookNow() {
    // One that changed in the meantime (its artwork came) is looked at again.
    while (!(await this.lookOnce()));
  }

  private async lookOnce(): Promise<boolean> {
    const found = new Map<DownloadEntry, Partial<DownloadEntry>>();
    for (const e of this.all) {
      const file = path.join(e.folder, e.file);
      if (isComing(e)) {
        if (e.state === 'downloading') continue;
        const bytes = await partSize(file);
        if (bytes !== e.bytes) found.set(e, { bytes });
      } else if (await isFile(file)) {
        // Back again: its drive is connected, or the file was put back.
        if (e.state === 'failed' && (await sizeOf(file)) === e.total) found.set(e, { state: 'done', bytes: e.total, error: undefined });
        else if (e.away) found.set(e, { away: undefined });
      } else if (e.state === 'done') {
        const connected = await fs.promises.stat(driveOf(e.folder)).then(
          () => true,
          () => false,
        );
        if (connected) found.set(e, { state: 'failed', error: GONE, bytes: 0, stamp: undefined, away: undefined, subtitles: [], art: undefined });
        else if (!e.away) found.set(e, { away: true });
      }
    }
    const still = this.all.filter((e) => found.has(e)).length;
    if (still) this.update(this.all.map((e) => (found.has(e) ? { ...e, ...found.get(e) } : e)));
    return still === found.size;
  }

  private api(s: Session, p: string, init: RequestInit = {}) {
    return fetchJson(s.server + p, { ...init, headers: { Authorization: this.opts.authHeader(s), 'Content-Type': 'application/json', ...(init.headers || {}) } });
  }
}

/** A copy the server didn't make: nothing of it is here to go on from, and another size may have been chosen since. */
const startsAnew = (e: DownloadEntry) => e.state === 'failed' && !!e.copy && !e.bytes;

/** What's chosen on a title's page. */
interface Tracks {
  audioIndex?: number;
  subtitleIndex?: number;
}

// ---------- Files ----------

const isFile = (p: string) =>
  fs.promises.stat(p).then(
    (st) => st.isFile(),
    () => false,
  );

/** The drive `p` is on: "E:\" or a network share on Windows, "/Volumes/Films" for another drive on a Mac. */
const driveOf = (p: string) => (process.platform === 'win32' ? path.parse(p).root : (/^\/(Volumes|mnt|(run\/)?media\/[^/]+)\/[^/]+/.exec(p)?.[0] ?? '/'));

/**
 * Deletes what Marquee saved for `e`, and its folder if that leaves it empty. Nothing else in there is
 * touched: the folder is somewhere the person chose.
 */
async function deleteFiles(e: DownloadEntry) {
  const own = new Set([e.file, `${e.file}.part`]);
  // Subtitles and artwork may still have been on their way when it was removed, so they go by their names.
  const extra = /^(subtitle-\d+\.(srt|ass)|art\.(jpg|png|svg))(\.part)?$/;
  for (const d of await fs.promises.readdir(e.folder, { withFileTypes: true }).catch(() => []))
    if (d.isFile() && (own.has(d.name) || extra.test(d.name))) await patiently(() => fs.promises.rm(path.join(e.folder, d.name), { force: true }));
  await fs.promises.rmdir(e.folder).catch(() => undefined);
}

/** Free space on the disk holding `dir` (or the nearest folder above it that exists). */
async function freeBytes(dir: string): Promise<number> {
  let d = path.resolve(dir);
  for (;;) {
    try {
      const st = await fs.promises.statfs(d);
      return st.bavail * st.bsize;
    } catch {
      const up = path.dirname(d);
      if (up === d) return 0;
      d = up;
    }
  }
}

function contentType(name: string): string {
  const ext = path.extname(name).toLowerCase();
  if (ext === '.mp4' || ext === '.m4v') return 'video/mp4';
  if (ext === '.webm') return 'video/webm';
  if (ext === '.mov') return 'video/quicktime';
  if (ext === '.mkv') return 'video/x-matroska';
  if (ext === '.jpg') return 'image/jpeg';
  if (ext === '.png') return 'image/png';
  if (ext === '.svg') return 'image/svg+xml';
  if (ext === '.srt' || ext === '.ass' || ext === '.ssa' || ext === '.vtt') return 'text/plain; charset=utf-8';
  return 'application/octet-stream';
}

/** A wide picture for the Downloads page: the episode's own, the title's thumb or backdrop, else its poster. */
function landscape(server: string, it: any): string | undefined {
  const img = (id: string | undefined, type: string, tag: string | undefined) =>
    id && tag ? `${server}/Items/${encodeURIComponent(id)}/Images/${type}?tag=${encodeURIComponent(tag)}&maxWidth=640&quality=90` : undefined;
  if (it?.Type === 'Episode' && it.ImageTags?.Primary) return img(it.Id, 'Primary', it.ImageTags.Primary);
  return (
    img(it?.Id, 'Thumb', it?.ImageTags?.Thumb) ||
    img(it?.ParentThumbItemId, 'Thumb', it?.ParentThumbImageTag) ||
    img(it?.Id, 'Backdrop', it?.BackdropImageTags?.[0]) ||
    img(it?.ParentBackdropItemId, 'Backdrop', it?.ParentBackdropImageTags?.[0]) ||
    img(it?.Id, 'Primary', it?.ImageTags?.Primary) ||
    img(it?.SeriesId, 'Primary', it?.SeriesPrimaryImageTag)
  );
}
