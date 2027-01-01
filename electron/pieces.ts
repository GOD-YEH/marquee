// A smaller copy of a video comes from the server in pieces of a few seconds, made one after the other (HLS). This puts them
// into one MP4 file that plays and jumps like any other, and goes on after a break from the piece it stopped at. The same
// rules as Android's core/Pieces.kt.
//
// The file: what it holds (ftyp, moov), then an index for each of its tracks, then the pieces. The index (sidx) has a line for
// each piece, which is what lets a player jump, and here it's also the record of what has come: until the file is whole it's
// marked as free space, with the lines of the pieces that are still to come left at nothing.
//
// After a break the server begins at a whole picture, which can be seconds before the piece that was asked for, and some count
// the time from nothing again. So each piece gets its right time here, and what comes twice is left out.

/** A track of the file: its number, and how many parts a second of it has. */
export interface Track {
  id: number;
  scale: number;
}

interface Box {
  type: string;
  at: number;
  /** Where what's in it starts. */
  from: number;
  end: number;
}

const text = (b: Uint8Array, at: number) => String.fromCharCode(...b.subarray(at, at + 4));
const view = (b: Uint8Array) => new DataView(b.buffer, b.byteOffset, b.byteLength);

/** The boxes in this part of an MP4. One that doesn't fit ends the list. */
function boxes(b: Uint8Array, from = 0, end = b.length): Box[] {
  const v = view(b);
  const all: Box[] = [];
  for (let at = from; at + 8 <= end; ) {
    let size = v.getUint32(at);
    let head = 8;
    if (size === 1 && at + 16 <= end) [size, head] = [Number(v.getBigUint64(at + 8)), 16];
    if (size < head || at + size > end) break;
    all.push({ type: text(b, at + 4), at, from: at + head, end: at + size });
    at += size;
  }
  return all;
}
const inside = (b: Uint8Array, box: Box | undefined, ...path: string[]): Box | undefined =>
  path.reduce<Box | undefined>((x, type) => x && boxes(b, x.from, x.end).find((y) => y.type === type), box);

/** What a file holds, as its first piece says: its tracks, and how the picture and the sound are packed (which every piece has to match). */
export function readHead(head: Uint8Array): { tracks: Track[]; packed: string } | undefined {
  const moov = boxes(head).find((x) => x.type === 'moov');
  if (!moov) return undefined;
  const v = view(head);
  const tracks: Track[] = [];
  let packed = '';
  for (const trak of boxes(head, moov.from, moov.end).filter((x) => x.type === 'trak')) {
    const [tkhd, mdhd, stsd] = [inside(head, trak, 'tkhd'), inside(head, trak, 'mdia', 'mdhd'), inside(head, trak, 'mdia', 'minf', 'stbl', 'stsd')];
    if (!tkhd || !mdhd || !stsd) return undefined;
    // Both start with a version: in 1, the two dates before these are twice as long.
    const after = (box: Box) => box.from + 4 + (head[box.from] === 1 ? 16 : 8);
    const track = { id: v.getUint32(after(tkhd)), scale: v.getUint32(after(mdhd)) };
    tracks.push(track);
    packed += `${track.id} ${track.scale} ${Array.from(head.subarray(stsd.from, stsd.end), (n) => n.toString(16)).join(' ')}\n`;
  }
  return tracks.length ? { tracks, packed } : undefined;
}

/** What goes into the file of a piece: the video itself, without the labels for sending it on its own. Empty when it isn't one. */
export function contentOf(piece: Uint8Array): Uint8Array {
  const parts = boxes(piece).filter((x) => x.type === 'moof' || x.type === 'mdat');
  if (parts[0]?.type !== 'moof') return new Uint8Array();
  const all = new Uint8Array(parts.reduce((n, x) => n + x.end - x.at, 0));
  let at = 0;
  for (const x of parts) {
    all.set(piece.subarray(x.at, x.end), at);
    at += x.end - x.at;
  }
  return all;
}

/** A number for each track, by the track's own: a time in its parts of a second, mostly. */
export type PerTrack = Map<number, number>;

/** How far a track's own time is from the film's, as the first piece says (elst): each time the server begins anew it can be another. */
export function clockOf(head: Uint8Array): PerTrack {
  const clock: PerTrack = new Map();
  const moov = boxes(head).find((x) => x.type === 'moov');
  const mvhd = inside(head, moov, 'mvhd');
  const tracks = readHead(head)?.tracks;
  if (!moov || !mvhd || !tracks) return clock;
  const v = view(head);
  const film = v.getUint32(mvhd.from + (head[mvhd.from] === 1 ? 20 : 12));
  boxes(head, moov.from, moov.end)
    .filter((x) => x.type === 'trak')
    .forEach((trak, k) => {
      const { id, scale } = tracks[k];
      const elst = inside(head, trak, 'edts', 'elst');
      const long = elst && head[elst.from] === 1;
      let time = 0;
      for (let i = 0, n = elst ? v.getUint32(elst.from + 4) : 0; i < n; i++) {
        const at = elst!.from + 8 + i * (long ? 20 : 12);
        const lasts = long ? Number(v.getBigUint64(at)) : v.getUint32(at);
        const starts = long ? Number(v.getBigInt64(at + 8)) : v.getInt32(at + 4);
        // Nothing at first, then the track from this moment of its own.
        if (starts < 0) time += (lasts * scale) / film;
        else {
          time -= starts;
          break;
        }
      }
      clock.set(id, time);
    });
  return clock;
}

/** Some of a track's pictures or sounds, one after the other (trun). */
interface Run {
  /** Where it says how many there are, and where their bytes start. */
  countAt: number;
  bytesAt?: number;
  /** Where the line of the first is, and how long a line is. */
  from: number;
  line: number;
  count: number;
  lasts: (i: number) => number;
  /** Undefined when it isn't said. */
  size: (i: number) => number | undefined;
}

/** What a piece has of one track (traf). */
interface Stretch {
  id: number;
  box: Box;
  /** When it begins, and where that's said. */
  time: number;
  set: (time: number) => void;
  runs: Run[];
}

function stretches(piece: Uint8Array): Stretch[] {
  const v = view(piece);
  const all: Stretch[] = [];
  for (const moof of boxes(piece).filter((x) => x.type === 'moof'))
    for (const box of boxes(piece, moof.from, moof.end).filter((x) => x.type === 'traf')) {
      const [tfhd, tfdt] = [inside(piece, box, 'tfhd'), inside(piece, box, 'tfdt')];
      if (!tfhd || !tfdt) continue;
      const told = v.getUint32(tfhd.from);
      let at = tfhd.from + 8 + (told & 1 ? 8 : 0) + (told & 2 ? 4 : 0);
      const usual = (flag: number) => (told & flag ? v.getUint32((at += 4) - 4) : undefined);
      const [lasts, size] = [usual(8) ?? 0, usual(16)];
      const runs = boxes(piece, box.from, box.end)
        .filter((x) => x.type === 'trun')
        .map(({ from: start }): Run => {
          const has = v.getUint32(start);
          const from = start + 8 + (has & 1 ? 4 : 0) + (has & 4 ? 4 : 0);
          const line = [0x100, 0x200, 0x400, 0x800].filter((x) => has & x).length * 4;
          return {
            countAt: start + 4,
            bytesAt: has & 1 ? start + 8 : undefined,
            from,
            line,
            count: v.getUint32(start + 4),
            lasts: (i) => (has & 0x100 ? v.getUint32(from + i * line) : lasts),
            size: (i) => (has & 0x200 ? v.getUint32(from + i * line + (has & 0x100 ? 4 : 0)) : size),
          };
        });
      const long = piece[tfdt.from] === 1;
      all.push({
        id: v.getUint32(tfhd.from + 4),
        box,
        time: long ? Number(v.getBigInt64(tfdt.from + 4)) : v.getUint32(tfdt.from + 4),
        set: (time) => (long ? v.setBigInt64(tfdt.from + 4, BigInt(time)) : v.setUint32(tfdt.from + 4, time)),
        runs,
      });
    }
  return all;
}

const free = (b: Uint8Array, at: number) => [...'free'].forEach((c, i) => (b[at + 4 + i] = c.charCodeAt(0)));

/** When each track begins and ends in a piece. */
export function timesOf(piece: Uint8Array): Map<number, { from: number; to: number }> {
  const times = new Map<number, { from: number; to: number }>();
  for (const { id, time, runs } of stretches(piece)) {
    let to = time;
    for (const run of runs) for (let i = 0; i < run.count; i++) to += run.lasts(i);
    times.set(id, { from: times.get(id)?.from ?? time, to });
  }
  return times;
}

/**
 * Gives a piece its right time, in place: `by` is what's added for each track. What's before the film's beginning goes: a
 * server can have a moment of silence there, and not every player takes a time below nothing.
 */
export function setTime(piece: Uint8Array, by: PerTrack) {
  const v = view(piece);
  for (const { id, time: was, set, runs } of stretches(piece)) {
    let time = was + Math.round(by.get(id) ?? 0);
    for (const run of runs) {
      if (run.bytesAt == null) break;
      let gone = 0;
      let bytes = 0;
      for (let size; time < 0 && gone < run.count && run.lasts(gone) && (size = run.size(gone)) != null; gone++) {
        bytes += size;
        time += run.lasts(gone);
      }
      if (!gone) break;
      v.setUint32(run.countAt, run.count - gone);
      v.setInt32(run.bytesAt, v.getInt32(run.bytesAt) + bytes);
      piece.copyWithin(run.from, run.from + gone * run.line, run.from + run.count * run.line);
    }
    set(Math.max(0, time));
  }
}

/** Leaves out of a piece, in place, what each track has from the time in `at` on. False when that was all of it: then it's free space. */
export function endAt(piece: Uint8Array, at: PerTrack): boolean {
  const v = view(piece);
  let left = false;
  for (const { id, box, time, runs } of stretches(piece)) {
    const end = at.get(id) ?? Infinity;
    let now = time;
    let some = false;
    for (const run of runs) {
      let keep = 0;
      for (; keep < run.count && now < end; keep++) now += run.lasts(keep);
      if (keep < run.count) v.setUint32(run.countAt, keep);
      some ||= keep > 0;
    }
    if (!some) free(piece, box.at);
    left ||= some;
  }
  if (!left) {
    v.setUint32(0, piece.length);
    free(piece, 0);
  }
  return left;
}

const HEAD = 32;
const LINE = 12;
/** How much of the file the index takes, for so many pieces. */
export const indexSize = (tracks: number, pieces: number) => tracks * (HEAD + LINE * pieces);

/** The index while the file isn't whole, which says what's here of it: `sizes` has those pieces, and `seconds` what the server's list says of all. */
export function recordOf(tracks: Track[], seconds: number[], sizes: number[]): Uint8Array {
  return written(
    tracks.map(({ scale }) => {
      let time = 0;
      const ends = seconds.map((s) => Math.round((time += s) * scale));
      return { from: 0, lines: ends.map((end, i) => ({ size: sizes[i] ?? 0, lasts: end - (ends[i - 1] ?? 0) })) };
    }),
    tracks,
    seconds.length,
    'free',
    0,
  );
}

/** A piece in the file: how large it is, and when its tracks begin and end, as it says itself. */
export interface Put {
  size: number;
  times: ReturnType<typeof timesOf>;
}

/** The index of a whole file, for players. There's room for `count` lines: what's left of it stays free. */
export function indexOf(tracks: Track[], count: number, pieces: Put[]): Uint8Array {
  // Free space belongs to what's before it.
  let ahead = 0;
  const all: Put[] = [];
  for (const { size, times } of pieces) {
    if (times.size) all.push({ size, times });
    else if (all.length) all[all.length - 1].size += size;
    else ahead += size;
  }
  return written(
    tracks.map(({ id }) => {
      let end = 0;
      const froms = all.map(({ times }) => {
        const from = times.get(id)?.from ?? end;
        end = times.get(id)?.to ?? end;
        return from;
      });
      return { from: froms[0] ?? 0, lines: all.map(({ size }, i) => ({ size, lasts: Math.max(0, (froms[i + 1] ?? end) - froms[i]) })) };
    }),
    tracks,
    count,
    'sidx',
    ahead,
  );
}

function written(tables: { from: number; lines: { size: number; lasts: number }[] }[], tracks: Track[], count: number, type: string, ahead: number) {
  const each = indexSize(1, count);
  const all = new Uint8Array(each * tracks.length);
  const v = view(all);
  const mark = (at: number, name: string) => [...name].forEach((c, i) => (all[at + i] = c.charCodeAt(0)));
  tables.forEach(({ from, lines }, k) => {
    const at = k * each;
    const size = indexSize(1, lines.length);
    v.setUint32(at, size);
    mark(at + 4, type);
    v.setUint32(at + 12, tracks[k].id);
    v.setUint32(at + 16, tracks[k].scale);
    v.setUint32(at + 20, from);
    // From the end of this to the first piece.
    v.setUint32(at + 24, all.length - at - size + ahead);
    v.setUint16(at + 30, lines.length);
    lines.forEach((l, i) => {
      const line = at + HEAD + i * LINE;
      v.setUint32(line, l.size);
      v.setUint32(line + 4, l.lasts);
      // It begins with a whole picture.
      v.setUint32(line + 8, 0x90000000);
    });
    if (size < each) {
      v.setUint32(at + size, each - size);
      mark(at + size + 4, 'free');
    }
  });
  return all;
}

/** What's here of a file, and for how many pieces it was made: `begun` is how it starts, at least as far as the end of its index. Undefined when it isn't one of these. */
export function readBegun(begun: Uint8Array, size: number): { head: Uint8Array; sizes: number[]; count: number; seconds: number } | undefined {
  const moov = boxes(begun).find((x) => x.type === 'moov');
  const index = moov && boxes(begun, moov.end)[0];
  if (!moov || index?.type !== 'free' || index.end - index.at < HEAD) return undefined;
  const v = view(begun);
  const lines = v.getUint16(index.at + 30);
  const head = begun.subarray(0, moov.end);
  const tracks = readHead(head)?.tracks.length ?? 0;
  if (index.end - index.at !== indexSize(1, lines) || !tracks) return undefined;
  const sizes: number[] = [];
  let end = moov.end + indexSize(tracks, lines);
  let time = 0;
  for (let i = 0; i < lines; i++) {
    const line = index.at + HEAD + i * LINE;
    time += v.getUint32(line + 4);
    const bytes = v.getUint32(line);
    // One that never reached the disk, or only a part of it, comes again.
    if (!bytes || sizes.length < i || end + bytes > size) continue;
    sizes.push(bytes);
    end += bytes;
  }
  return { head, sizes, count: lines, seconds: time / v.getUint32(index.at + 16) };
}

/** A list of pieces (m3u8): where each is and how many seconds it takes, and where the one is that says what they hold. */
export interface Pieces {
  head: string;
  urls: string[];
  seconds: number[];
}

/** Where the piece would be that comes `n` after the last one on the list, if the server has made more. `seconds`: when it begins. */
export function afterLast(last: string, n: number, seconds: number): string | undefined {
  const url = new URL(last);
  const after = url.pathname.replace(/(\d+)(\.\w+)$/, (_, number, type) => `${Number(number) + n}${type}`);
  if (after === url.pathname) return undefined;
  url.pathname = after;
  if (url.searchParams.has('runtimeTicks')) url.searchParams.set('runtimeTicks', String(Math.round(seconds * 1e7)));
  return url.toString();
}

/** Reads such a list, or the address of it from a list of lists. */
export function readList(list: string, url: string): Pieces | { list: string } | undefined {
  const lines = list.split(/\r?\n/).map((l) => l.trim());
  const at = (path: string) => new URL(path, url).toString();
  const after = (i: number) => lines.slice(i + 1).find((l) => l && !l.startsWith('#'));
  const better = lines.findIndex((l) => l.startsWith('#EXT-X-STREAM-INF'));
  if (better >= 0) {
    const first = after(better);
    return first ? { list: at(first) } : undefined;
  }
  const head = lines.map((l) => /^#EXT-X-MAP:.*URI="([^"]+)"/.exec(l)?.[1]).find(Boolean);
  const pieces = { urls: [] as string[], seconds: [] as number[] };
  lines.forEach((l, i) => {
    const seconds = Number(/^#EXTINF:([\d.]+)/.exec(l)?.[1]);
    const path = seconds > 0 && after(i);
    if (!path) return;
    pieces.urls.push(at(path));
    pieces.seconds.push(seconds);
  });
  return head && pieces.urls.length ? { head: at(head), ...pieces } : undefined;
}
