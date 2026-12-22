// Downloads on the desktop (docs/STANDARDS.md §11): movies and episodes saved to a folder the user
// picks, to watch without a connection. One file at a time, from where it stopped (an HTTP range on
// "<name>.part"), with its subtitles and artwork beside it. The list lives in userData/downloads.json;
// each person signed in sees only their own. Where a download was left is kept here and sent to the
// server once it answers ("the newer place wins"). The same design as Android's download/Downloads.kt.
import { net } from 'electron';
import { once } from 'node:events';
import fs from 'node:fs';
import path from 'node:path';
import { Readable } from 'node:stream';
import {
  containerExt,
  downloadBaseName,
  downloadError,
  downloadTitle,
  formatBytes,
  isActive,
  isDownloadable,
  nextDownloadedEpisode,
  positionSync,
  subtitlesToSave,
} from './downloadRules';
import { REQUEST_TIMEOUT_MS, fetchJson } from './http';
import type { DownloadEntry, DownloadsInfo, LocalMedia, Session } from './types';

/** The address scheme the app serves downloaded files on (videos, subtitles, artwork). */
export const MEDIA_SCHEME = 'marquee-media';

/** Kept free on the disk beyond what downloads need. */
const SPARE_BYTES = 500e6;
/** Tries before a download that can't reach the server is marked as stopped. */
const MAX_TRIES = 6;
/** No data for this long means the connection has stalled: it's dropped and tried again. */
const STALL_MS = 60_000;
/** The details a download keeps, for its page offline and for matching tracks. */
const ITEM_FIELDS = 'Overview,Genres,MediaSources,MediaStreams,Chapters,CanDownload,PrimaryImageAspectRatio';

type Outcome = { kind: 'done'; size: number } | { kind: 'retry' } | { kind: 'gone' } | { kind: 'fail'; why: string };

export class Downloads {
  private all: DownloadEntry[];
  private running = false;
  /** kick() was called while the worker ran, so it looks once more before it rests. */
  private again = false;
  private wakeUp?: () => void;
  private tries = new Map<string, number>();
  /** The download being fetched, so removing it (or quitting) can stop it. */
  private current?: { itemId: string; ctl: AbortController; why?: 'gone' | 'stop' | 'stall' };
  /** Set by stop() (quitting, signing out) until the next kick(). */
  private stopped = false;
  private emitTimer?: NodeJS.Timeout;

  constructor(
    private opts: {
      /** downloads.json */
      file: string;
      /** Where new downloads go. */
      folder: () => string;
      session: () => Session | null;
      authHeader: (s: Session) => string;
      /** The player can't read subtitles from inside the file (the Mac app's in-page player), so those are saved too. */
      saveEmbeddedSubtitles: boolean;
      /** The list changed: tell the screens. */
      emit: (info: DownloadsInfo) => void;
    },
  ) {
    this.all = this.load().map((e) => (e.state === 'done' || e.state === 'failed' ? e : { ...e, state: 'queued' as const }));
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

  info(): DownloadsInfo {
    return { entries: this.entries(), folder: this.opts.folder(), freeBytes: freeBytes(this.opts.folder()) };
  }

  /** A downloaded title ready to play, or null when it isn't here (yet). */
  local(itemId: string): LocalMedia | null {
    const e = this.entry(itemId);
    if (!e || e.state !== 'done') return null;
    const file = path.join(e.folder, e.file);
    if (!isFile(file)) return null;
    const url = (name: string) => `${MEDIA_SCHEME}://dl/${encodeURIComponent(e.itemId)}/${encodeURIComponent(name)}`;
    return {
      entry: e,
      url: url(e.file),
      path: file,
      subtitles: e.subtitles
        .filter((x) => isFile(path.join(e.folder, x.file)))
        .map((x) => ({ index: x.index, url: url(x.file), path: path.join(e.folder, x.file), format: path.extname(x.file).slice(1) })),
    };
  }

  /** The downloaded episode after this one, for Up Next without a connection. */
  nextEpisode(item: any): any | undefined {
    return nextDownloadedEpisode(this.entries(), item);
  }

  // ---------- Starting ----------

  /** Starts downloading an item (the version `sourceId`, or its first). Returns why it couldn't, or null once it's on its way. */
  async start(itemId: string, sourceId?: string): Promise<string | null> {
    const s = this.opts.session();
    if (!s) return 'Sign in to download.';
    const had = this.entry(itemId);
    if (had && had.state !== 'failed') return null;
    // Trying a stopped one again carries on from what it already has.
    if (had) {
      this.tries.delete(itemId);
      this.change(itemId, (e) => ({ ...e, state: 'queued', error: undefined }));
      this.kick();
      return null;
    }

    let item: any;
    try {
      item = await this.api(s, `/Items/${encodeURIComponent(itemId)}?userId=${s.userId}&fields=${ITEM_FIELDS}`);
    } catch (e: any) {
      return e?.message || "Couldn't reach the server.";
    }
    if (item?.CanDownload === false) return "The server doesn't allow downloads for your account.";
    if (!isDownloadable(item)) return "This title can't be downloaded.";
    const sources: any[] = item.MediaSources || [];
    const source = sources.find((m) => m.Id === sourceId && !m.IsRemote) || sources.find((m) => !m.IsRemote);

    const root = this.opts.folder();
    try {
      fs.mkdirSync(root, { recursive: true });
    } catch {
      return `Marquee can't save to ${root}. Choose another folder in Settings.`;
    }
    // Room for this one and what the others still have to bring.
    const size = Number(source.Size) || 0;
    const pending = this.entries()
      .filter(isActive)
      .reduce((n, e) => n + Math.max(0, e.total - e.bytes), 0);
    const free = freeBytes(root);
    if (size + pending + SPARE_BYTES > free)
      return `There isn't enough space: ${item.Name} needs ${formatBytes(size)} and ${formatBytes(Math.max(0, free - pending))} is free.`;

    const base = downloadBaseName(item);
    const folder = this.freeFolder(root, base);
    try {
      fs.mkdirSync(folder, { recursive: true });
    } catch {
      return `Marquee can't save to ${root}. Choose another folder in Settings.`;
    }
    const entry: DownloadEntry = {
      itemId: item.Id,
      server: s.server,
      userId: s.userId,
      item,
      sourceId: source.Id,
      folder,
      file: `${base}.${containerExt(source.Container)}`,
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
    this.update([...this.all.filter((e) => !(this.mine(e, s) && e.itemId === item.Id)), entry]);
    this.kick();
    // Artwork now, for the Downloads page; subtitles once the video is here (the server may have to read the whole file for them).
    void this.fetchArt(s, entry);
    return null;
  }

  /** A folder named after the title in `root` that no other download uses: "Low Tide (2023)", else "Low Tide (2023) 2"… */
  private freeFolder(root: string, base: string): string {
    const taken = new Set(this.all.map((e) => path.resolve(e.folder)));
    for (let n = 1; ; n++) {
      const dir = path.join(root, n === 1 ? base : `${base} ${n}`);
      if (!taken.has(path.resolve(dir))) return dir;
    }
  }

  // ---------- The worker: one download at a time while any is waiting ----------

  /** Starts the worker if it isn't running, or wakes it (sign-in, a new download, the network back). */
  kick() {
    this.stopped = false;
    this.wakeUp?.();
    if (this.running) {
      this.again = true;
      return;
    }
    this.running = true;
    this.again = false;
    this.work().then(
      () => {
        this.running = false;
        // Something was added just as the worker found nothing left to do.
        if (this.again && !this.stopped) this.kick();
      },
      (e) => {
        this.running = false;
        console.error('Downloads stopped:', e);
      },
    );
  }

  private sleep(ms: number) {
    return new Promise<void>((resolve) => {
      const t = setTimeout(done, ms);
      function done() {
        clearTimeout(t);
        resolve();
      }
      this.wakeUp = done;
    });
  }

  private async work() {
    for (;;) {
      if (this.stopped) return;
      // Only the signed-in person's: someone else's wait for them to sign in.
      const s = this.opts.session();
      if (!s) return;
      const next = this.entries().find(isActive);
      if (!next) return;
      if (!net.isOnline()) {
        this.update(this.all.map((e) => (this.mine(e, s) && isActive(e) ? { ...e, state: 'waiting' as const } : e)));
        await this.sleep(30_000);
        continue;
      }
      this.change(next.itemId, (e) => ({ ...e, state: 'downloading', error: undefined }));
      const r = await this.fetchVideo(s, next);
      if (r.kind === 'done') {
        this.tries.delete(next.itemId);
        this.change(next.itemId, (e) => ({ ...e, state: 'done', bytes: r.size, total: r.size, error: undefined }));
        const e = this.entry(next.itemId);
        if (e) await this.fetchExtras(s, e);
      } else if (r.kind === 'fail') {
        this.tries.delete(next.itemId);
        this.change(next.itemId, (e) => ({ ...e, state: 'failed', error: r.why }));
      } else if (r.kind === 'retry') {
        const n = (this.tries.get(next.itemId) || 0) + 1;
        this.tries.set(next.itemId, n);
        if (n >= MAX_TRIES) {
          this.tries.delete(next.itemId);
          this.change(next.itemId, (e) => ({ ...e, state: 'failed', error: "Couldn't reach the server." }));
        } else {
          this.change(next.itemId, (e) => ({ ...e, state: 'retrying' }));
          // 5 s, 10 s, 20 s… or sooner if something changes.
          await this.sleep(5_000 * 2 ** (n - 1));
        }
      } else if (this.stopped || !this.opts.session()) {
        // Stopped for quitting or signing out: it carries on from here next time.
        this.change(next.itemId, (e) => (isActive(e) ? { ...e, state: 'queued' } : e));
        return;
      }
      // Otherwise it was removed: on to the next.
    }
  }

  /** Fetches the video into "<name>.part", from where it stopped, then gives it its name. */
  private async fetchVideo(s: Session, e: DownloadEntry): Promise<Outcome> {
    try {
      fs.mkdirSync(e.folder, { recursive: true });
    } catch {
      return { kind: 'fail', why: `Marquee can't save to ${path.dirname(e.folder)}. Choose another folder in Settings.` };
    }
    const target = path.join(e.folder, e.file);
    const part = `${target}.part`;
    let have = fileSize(part);
    const ctl = new AbortController();
    const cur: NonNullable<Downloads['current']> = { itemId: e.itemId, ctl };
    this.current = cur;
    let stall: NodeJS.Timeout | undefined;
    const watch = () => {
      clearTimeout(stall);
      stall = setTimeout(() => {
        cur.why = 'stall';
        ctl.abort();
      }, STALL_MS);
    };
    try {
      watch();
      const res = await fetch(`${s.server}/Items/${encodeURIComponent(e.sourceId)}/Download`, {
        headers: { Authorization: this.opts.authHeader(s), ...(have > 0 ? { Range: `bytes=${have}-` } : {}) },
        signal: ctl.signal,
      });
      if (res.status === 416 && have > 0 && e.total > 0 && have >= e.total) return this.finish(part, target);
      if (!res.ok) {
        await res.body?.cancel().catch(() => undefined);
        return res.status >= 500 || res.status === 408 || res.status === 429 ? { kind: 'retry' } : { kind: 'fail', why: downloadError(res.status) };
      }
      // The server may not pick up mid-file: then it starts again.
      const append = res.status === 206 && have > 0;
      if (!append) have = 0;
      const length = Number(res.headers.get('content-length')) || 0;
      const total = length > 0 ? have + length : e.total;
      if (length > 0 && length + SPARE_BYTES > freeBytes(e.folder)) {
        await res.body?.cancel().catch(() => undefined);
        return { kind: 'fail', why: "There isn't enough space on this computer." };
      }
      const out = fs.createWriteStream(part, { flags: append ? 'a' : 'w' });
      // A failed write (the disk gone or full, no permission) stops the download with its reason.
      let writeError: NodeJS.ErrnoException | undefined;
      out.on('error', (err) => {
        writeError = err;
        ctl.abort();
      });
      const closed = once(out, 'close').catch(() => undefined);
      let bytes = have;
      let shown = 0;
      try {
        for await (const chunk of res.body as unknown as AsyncIterable<Uint8Array>) {
          watch();
          if (writeError) break;
          if (!out.write(chunk)) await Promise.race([once(out, 'drain'), closed]);
          bytes += chunk.length;
          const now = Date.now();
          if (now - shown > 500) {
            shown = now;
            this.progress(e.itemId, bytes, total);
          }
        }
      } catch (x) {
        throw writeError ?? x;
      } finally {
        out.end();
        await closed;
      }
      if (writeError) throw writeError;
      if (total > 0 && fileSize(part) < total) return { kind: 'retry' };
      return this.finish(part, target);
    } catch (x: any) {
      if (cur.why === 'gone' || cur.why === 'stop') return { kind: 'gone' };
      if (x?.code === 'ENOSPC') return { kind: 'fail', why: "There isn't enough space on this computer." };
      if (x?.code === 'EACCES' || x?.code === 'EPERM' || x?.code === 'EROFS')
        return { kind: 'fail', why: `Marquee can't save to ${path.dirname(e.folder)}. Choose another folder in Settings.` };
      return { kind: 'retry' };
    } finally {
      clearTimeout(stall);
      if (this.current === cur) this.current = undefined;
    }
  }

  private finish(part: string, target: string): Outcome {
    try {
      fs.renameSync(part, target);
      return { kind: 'done', size: fileSize(target) };
    } catch {
      return { kind: 'fail', why: "The file couldn't be saved." };
    }
  }

  private progress(itemId: string, bytes: number, total: number) {
    this.change(itemId, (e) => ({ ...e, bytes, total }), true);
  }

  /** Subtitles and artwork, saved beside the video. Missing ones are fetched again by sync(). */
  private async fetchExtras(s: Session, e: DownloadEntry) {
    const source = (e.item?.MediaSources || []).find((m: any) => m.Id === e.sourceId);
    const saved = [...e.subtitles];
    for (const sub of subtitlesToSave(source, this.opts.saveEmbeddedSubtitles)) {
      if (saved.some((x) => x.index === sub.index)) continue;
      const file = `subtitle-${sub.index}.${sub.format}`;
      const url = `${s.server}/Videos/${encodeURIComponent(e.itemId)}/${encodeURIComponent(e.sourceId)}/Subtitles/${sub.index}/0/Stream.${sub.format}`;
      if (await this.fetchSmall(s, url, file, e.folder)) saved.push({ index: sub.index, file });
      if (!this.entry(e.itemId)) return; // removed meanwhile
    }
    if (saved.length !== e.subtitles.length) this.change(e.itemId, (x) => ({ ...x, subtitles: saved }));
    if (!e.art) await this.fetchArt(s, e);
  }

  private async fetchArt(s: Session, e: DownloadEntry) {
    const url = landscape(s.server, e.item);
    if (!url) return;
    // Named for what arrives: servers send JPEG, some pictures are PNG or SVG.
    const name = await this.fetchSmall(s, url, (type) => `art.${/png/.test(type) ? 'png' : /svg/.test(type) ? 'svg' : 'jpg'}`, e.folder);
    if (name && this.entry(e.itemId)) this.change(e.itemId, (x) => ({ ...x, art: name }));
  }

  /** Saves a small file (a subtitle, the artwork) into `folder`. Resolves to its name, or null. */
  private async fetchSmall(s: Session, url: string, name: string | ((type: string) => string), folder: string): Promise<string | null> {
    try {
      const res = await fetch(url, { headers: { Authorization: this.opts.authHeader(s) }, signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS * 4) });
      if (!res.ok) return null;
      const data = Buffer.from(await res.arrayBuffer());
      const file = typeof name === 'string' ? name : name(res.headers.get('content-type') || '');
      const to = path.join(folder, file);
      fs.mkdirSync(folder, { recursive: true });
      fs.writeFileSync(`${to}.part`, data);
      fs.renameSync(`${to}.part`, to);
      return file;
    } catch {
      return null;
    }
  }

  // ---------- Removing and stopping ----------

  /** Removes a download (or cancels it): its files go, and its folder if nothing else is in it. */
  remove(itemId: string) {
    const e = this.entry(itemId);
    if (e) this.forget(e);
  }

  private forget(e: DownloadEntry) {
    if (this.current?.itemId === e.itemId) {
      this.current.why = 'gone';
      this.current.ctl.abort();
    }
    this.tries.delete(e.itemId);
    this.update(this.all.filter((x) => x !== e && !(x.itemId === e.itemId && x.server === e.server && x.userId === e.userId)));
    // Only the files Marquee made: the folder is somewhere the user chose, so nothing else in it is touched.
    const files = [e.file, `${e.file}.part`, ...e.subtitles.map((x) => x.file), ...['jpg', 'png', 'svg'].flatMap((x) => [`art.${x}`, `art.${x}.part`])];
    // A moment first, so a stopped download has closed its file (Windows won't delete an open one).
    setTimeout(() => {
      try {
        for (const f of files) fs.rmSync(path.join(e.folder, f), { force: true });
        // Subtitles still on their way when it was removed.
        for (const d of fs.readdirSync(e.folder, { withFileTypes: true }))
          if (d.isFile() && /^subtitle-\d+\.(srt|ass)(\.part)?$/.test(d.name)) fs.rmSync(path.join(e.folder, d.name), { force: true });
        fs.rmdirSync(e.folder); // only if empty
      } catch {
        /* already gone, or the user keeps other things there */
      }
    }, 300);
  }

  /** Stops the download in progress (quitting, signing out); it carries on from there next time. */
  stop() {
    this.stopped = true;
    this.wakeUp?.();
    if (this.current) {
      this.current.why = 'stop';
      this.current.ctl.abort();
    }
  }

  // ---------- Watching ----------

  /**
   * Where a downloaded title was left here. Reaching the credits (90%) counts as watched, like the
   * server. It stays unsynced until a report reaches the server.
   */
  savePosition(itemId: string, positionTicks: number, synced: boolean) {
    const e = this.entry(itemId);
    if (!e) return;
    const runtime = Number(e.item?.RunTimeTicks) || 0;
    const ended = runtime > 0 && positionTicks >= runtime * 0.9;
    this.change(itemId, (x) => ({
      ...x,
      positionTicks: ended ? 0 : Math.round(positionTicks),
      played: x.played || ended,
      unsynced: !synced,
      positionAt: Date.now(),
    }));
  }

  /**
   * Once the server answers: where downloads were left without a connection goes to it (unless the
   * title was played somewhere else since; then this computer takes the server's place), and
   * subtitles or artwork that didn't come down the first time are fetched. True when a place moved
   * either way, so the screens showing it can reload.
   */
  async sync(): Promise<boolean> {
    const s = this.opts.session();
    if (!s) return false;
    let moved = false;
    for (const e of this.entries()) {
      if (e.unsynced) {
        let server: any;
        try {
          server = await this.api(s, `/Items/${encodeURIComponent(e.itemId)}?userId=${s.userId}`);
        } catch {
          return moved; // still offline
        }
        const playedAt = Date.parse(server?.UserData?.LastPlayedDate || '');
        const what = positionSync(e, Number.isFinite(playedAt) ? playedAt : undefined);
        if (what === 'adopt') {
          this.change(e.itemId, (x) => ({
            ...x,
            positionTicks: server.UserData?.PlaybackPositionTicks || 0,
            played: !!server.UserData?.Played,
            unsynced: false,
            item: { ...server, MediaSources: x.item?.MediaSources, CanDownload: x.item?.CanDownload },
          }));
          moved = true;
        } else if (what === 'send') {
          try {
            if (e.played && e.positionTicks === 0) await this.api(s, `/UserPlayedItems/${encodeURIComponent(e.itemId)}?userId=${s.userId}`, { method: 'POST' });
            else
              await this.api(s, '/Sessions/Playing/Stopped', {
                method: 'POST',
                body: JSON.stringify({ ItemId: e.itemId, MediaSourceId: e.sourceId, PositionTicks: e.positionTicks, IsPaused: true, PlayMethod: 'DirectPlay' }),
              });
            this.change(e.itemId, (x) => ({ ...x, unsynced: false }));
            moved = true;
          } catch {
            /* next time */
          }
        }
      }
      const source = (e.item?.MediaSources || []).find((m: any) => m.Id === e.sourceId);
      const missing = subtitlesToSave(source, this.opts.saveEmbeddedSubtitles).length > e.subtitles.length;
      if (e.state === 'done' && (missing || !e.art)) await this.fetchExtras(s, e);
    }
    return moved;
  }

  // ---------- Serving files to the page (marquee-media://dl/<item>/<file>) ----------

  /** Serves a downloaded file to the in-page player and the Downloads page, with ranges for seeking. Only files a download made. */
  serve(req: Request): Response {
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
    if (!file || !isFile(file)) return new Response('Not found', { status: 404 });
    const size = fileSize(file);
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

  // ---------- Saving the list ----------

  private change(itemId: string, fn: (e: DownloadEntry) => DownloadEntry, progressOnly = false) {
    const s = this.opts.session();
    this.update(
      this.all.map((e) => (e.itemId === itemId && this.mine(e, s) ? fn(e) : e)),
      progressOnly,
    );
  }

  private update(next: DownloadEntry[], progressOnly = false) {
    this.all = next;
    // Progress alone isn't written to disk every half second; the next state change saves it.
    if (!progressOnly) this.save();
    // Screens hear at most every 300 ms while it downloads, at once for anything else.
    if (progressOnly) {
      if (this.emitTimer) return;
      this.emitTimer = setTimeout(() => {
        this.emitTimer = undefined;
        this.opts.emit(this.info());
      }, 300);
    } else {
      clearTimeout(this.emitTimer);
      this.emitTimer = undefined;
      this.opts.emit(this.info());
    }
  }

  private load(): DownloadEntry[] {
    try {
      const list = JSON.parse(fs.readFileSync(this.opts.file, 'utf8'))?.entries;
      return Array.isArray(list) ? list : [];
    } catch {
      return [];
    }
  }

  private save() {
    try {
      fs.mkdirSync(path.dirname(this.opts.file), { recursive: true });
      fs.writeFileSync(`${this.opts.file}.tmp`, JSON.stringify({ entries: this.all }, null, 1));
      fs.renameSync(`${this.opts.file}.tmp`, this.opts.file);
    } catch (e) {
      console.error("Couldn't save the downloads list:", e);
    }
  }

  private api(s: Session, p: string, init: RequestInit = {}) {
    return fetchJson(
      s.server + p,
      { ...init, headers: { Authorization: this.opts.authHeader(s), 'Content-Type': 'application/json', ...(init.headers || {}) } },
      (status) => (status === 401 ? 'You were signed out by the server.' : `The server returned an error (HTTP ${status}).`),
    );
  }

  /** For messages: "Harbor Lights · S1 · E2 · Signal Fire". */
  title(itemId: string): string {
    return downloadTitle(this.entry(itemId)?.item);
  }
}

// ---------- Files ----------

function isFile(p: string) {
  try {
    return fs.statSync(p).isFile();
  } catch {
    return false;
  }
}

function fileSize(p: string) {
  try {
    return fs.statSync(p).size;
  } catch {
    return 0;
  }
}

/** Free space on the disk holding `dir` (or the nearest folder above it that exists). */
export function freeBytes(dir: string): number {
  let d = path.resolve(dir);
  for (;;) {
    try {
      const st = fs.statfsSync(d);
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
