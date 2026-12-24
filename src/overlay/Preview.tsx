// What shows over the timeline for the moment under the pointer or the finger: when it is, the chapter it's in, and a
// picture of it. The server's own when it has made some (trickplay), otherwise one made here out of the file (stills.ts).
import { useEffect, useLayoutEffect, useReducer, useRef, useState, type RefObject } from 'react';
import { chapterAt } from '../../electron/playerInfo';
import type { OverlayState, TrickplayView } from '../../electron/types';
import { fmt } from './bits';
import { roomFor, Stills } from './stills';

/** Which thumbnail shows time `t` (seconds): its sheet, and its column and row in that sheet. */
export function thumbAt(tp: TrickplayView, t: number) {
  const i = Math.min(tp.count - 1, Math.max(0, Math.floor((t * 1000) / tp.interval)));
  const perSheet = tp.cols * tp.rows;
  const k = i % perSheet;
  return { sheet: Math.floor(i / perSheet), col: k % tp.cols, row: Math.floor(k / tp.cols) };
}

/**
 * Loads the server's sheets of thumbnails as they're needed, and gives each one's pixel size once it has loaded. (A
 * server may make the last sheet smaller, so sizes are measured.) `failed`: the last one asked for couldn't be had.
 */
function useSheet(url: string | undefined, sheet: number | undefined) {
  const [sizes, setSizes] = useState<Record<string, { w: number; h: number }>>({});
  const [failed, setFailed] = useState(false);
  const started = useRef(new Set<string>());
  const src = url && sheet != null ? url.replace('{sheet}', String(sheet)) : undefined;
  useEffect(() => {
    if (!src || started.current.has(src)) return;
    started.current.add(src);
    const img = new Image();
    img.onload = () => {
      setFailed(false);
      setSizes((m) => ({ ...m, [src]: { w: img.naturalWidth, h: img.naturalHeight } }));
    };
    img.onerror = () => {
      setFailed(true);
      // Try again on a later hover (server busy, network blip).
      setTimeout(() => started.current.delete(src), 5000);
    };
    img.src = src;
  }, [src]);
  // A new video: forget the old one's sheets.
  useEffect(() => {
    started.current = new Set();
    setSizes({});
    setFailed(false);
  }, [url]);
  return { failed, sheet: src && sizes[src] ? { src, ...sizes[src] } : undefined };
}

function useStills(file: string | undefined) {
  const [stills, setStills] = useState<Stills>();
  const [, draw] = useReducer((n: number) => n + 1, 0);
  useEffect(() => {
    if (!file) return;
    const made = new Stills(file, draw);
    setStills(made);
    return () => {
      made.close();
      setStills(undefined);
    };
  }, [file]);
  return stills;
}

/** One thumbnail out of a sheet. */
const Thumb = ({ tp, at, sheet, scale }: { tp: TrickplayView; at: ReturnType<typeof thumbAt>; sheet: { src: string; w: number; h: number }; scale: number }) => (
  <div
    className="tl-picture"
    style={{
      backgroundImage: `url("${sheet.src}")`,
      backgroundSize: `${sheet.w * scale}px ${sheet.h * scale}px`,
      backgroundPosition: `${-at.col * tp.width * scale}px ${-at.row * tp.height * scale}px`,
    }}
  />
);

/** `at`: the place on the timeline, from 0 to 1, or null when there's none to show. */
export default function Preview({ s, at, track }: { s: OverlayState; at: number | null; track: RefObject<HTMLElement> }) {
  const t = at != null && s.duration > 0 ? at * s.duration : undefined;
  const file = useStills(s.file);
  const own = file && !file.none ? file : undefined;
  // A file on this computer goes first, then what the server has ready, then the server's file.
  const tp = own && !/^https?:/.test(s.file!) ? undefined : s.trickplay;
  const thumb = tp && t != null ? thumbAt(tp, t) : undefined;
  const { sheet, failed } = useSheet(tp?.url, thumb?.sheet);
  const stills = tp && !failed ? undefined : own;

  useEffect(() => {
    if (t != null) stills?.want(t);
  }, [stills, t]);
  // The pointer is on its way to the timeline, and the file's index can be read meanwhile.
  useEffect(() => {
    const bar = track.current?.closest('.ov-dock');
    const near = () => stills?.want();
    bar?.addEventListener('pointerenter', near);
    return () => bar?.removeEventListener('pointerenter', near);
  }, [stills, track]);
  const still = t != null ? stills?.at(t) : undefined;
  const canvas = useRef<HTMLCanvasElement>(null);
  useLayoutEffect(() => {
    if (!canvas.current || !still) return;
    Object.assign(canvas.current, { width: still.width, height: still.height });
    canvas.current.getContext('2d')!.drawImage(still, 0, 0);
  }, [still, at == null]);

  // It stays between the ends of the bar.
  const tip = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    if (!tip.current || !track.current || at == null) return;
    const [bar, half] = [track.current.clientWidth, tip.current.offsetWidth / 2];
    tip.current.style.left = `${Math.min(Math.max(at * bar, half), Math.max(half, bar - half))}px`;
  });

  if (at == null) return null;
  const shape = stills ? stills.shape : failed ? undefined : tp;
  const room = shape && roomFor(shape);
  // The chapter under the pointer, when the video names them.
  const chapter = chapterAt(s, at * (s.duration || 1));
  return (
    <div ref={tip} className={`g solid tl-tip ${room || chapter ? 'has-more' : ''}`}>
      {room && (
        <div className="tl-thumb" style={room}>
          {still ? <canvas ref={canvas} className="tl-picture" /> : !stills && tp && thumb && sheet && <Thumb tp={tp} at={thumb} sheet={sheet} scale={room.width / tp.width} />}
        </div>
      )}
      {chapter && <div className="tl-chapter">{chapter}</div>}
      {fmt(at * (s.duration || 1))}
    </div>
  );
}
