// A smaller copy of a video comes from the server in pieces of a few seconds, made one after the other (HLS). This puts them
// into one MP4 file that plays and jumps like any other, and goes on after a break from the piece it stopped at. The same
// rules as Android's core/Pieces.kt.
//
// The file: what it holds (ftyp, moov), then an index for each of its tracks, then the pieces. The index (sidx) has a line for
// each piece, which is what lets a player jump, and here it's also the record of what has come: until the file is whole it's
// marked as free space, with the lines of the pieces that are still to come left at nothing.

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
export function contentOf(piece: Uint8Array): Uint8Array[] {
  const parts = boxes(piece).filter((x) => x.type === 'moof' || x.type === 'mdat');
  return parts[0]?.type === 'moof' ? parts.map((x) => piece.subarray(x.at, x.end)) : [];
}

const HEAD = 32;
const LINE = 12;
/** How much of the file the index takes, for so many pieces. */
export const indexSize = (tracks: number, pieces: number) => tracks * (HEAD + LINE * pieces);

/**
 * The index: for each track, how large each piece is and how long it takes. `sizes` has those that are here. `whole`: it's
 * to be read by players, with those only. The room for others is left free then.
 */
export function indexOf(tracks: Track[], seconds: number[], sizes: number[], whole: boolean): Uint8Array {
  const each = indexSize(1, seconds.length);
  const all = new Uint8Array(each * tracks.length);
  const v = view(all);
  const mark = (at: number, type: string) => [...type].forEach((c, i) => (all[at + i] = c.charCodeAt(0)));
  const lines = whole ? sizes.length : seconds.length;
  tracks.forEach(({ id, scale }, k) => {
    const at = k * each;
    const size = indexSize(1, lines);
    v.setUint32(at, size);
    mark(at + 4, whole ? 'sidx' : 'free');
    v.setUint32(at + 12, id);
    v.setUint32(at + 16, scale);
    // From the end of this to the first piece.
    v.setUint32(at + 24, all.length - at - size);
    v.setUint16(at + 30, lines);
    let time = 0;
    let before = 0;
    for (let i = 0; i < lines; i++) {
      time += seconds[i];
      const now = Math.round(time * scale);
      const line = at + HEAD + i * LINE;
      v.setUint32(line, sizes[i] ?? 0);
      v.setUint32(line + 4, now - before);
      // It begins with a whole picture.
      v.setUint32(line + 8, 0x90000000);
      before = now;
    }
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
