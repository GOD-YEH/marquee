import { useCallback, useEffect, useImperativeHandle, useLayoutEffect, useRef, useState, type Ref } from 'react';
import type { Item } from '../api/jellyfin';
import Card from './Card';
import { SkeletonCard } from './Skeleton';

/** Rows are drawn this far beyond the window, as a part of its height. */
const AHEAD = 0.75;
/** The name and the line under a poster (styles.css, --card-meta-h). */
const META = 48;
/** How far down the window a row goes when the list is sent to it: clear of the header. */
const BELOW_HEADER = 88;

export interface GridHandle {
  /** Brings the title at this place to the top of the window. */
  goTo: (i: number) => void;
}

/**
 * A grid of posters of any length: as tall as the whole list, with only the rows in and near the window
 * in the page. Titles still on their way are grey cards. Resizing the window keeps your place.
 */
export default function Grid({
  total,
  at,
  onRange,
  onTop,
  handle,
}: {
  total: number;
  /** The title at a place in the list, once it's here. */
  at: (i: number) => Item | undefined;
  /** The places drawn now, whenever that changes. */
  onRange?: (from: number, to: number) => void;
  /** The last place in the row at the top of the window: a row where a letter starts counts as that letter's. */
  onTop?: (i: number) => void;
  handle?: Ref<GridHandle>;
}) {
  const ref = useRef<HTMLDivElement>(null);
  /** Columns, a row's height and the gap under it: what the stylesheet's grid comes to at this width. */
  const [size, setSize] = useState({ cols: 0, row: 0, gap: 0 });
  const [rows, setRows] = useState({ from: 0, to: 0 });
  /** What's at the top of the window, to get back to when the columns change. */
  const anchor = useRef({ i: 0, off: 0 });
  const cb = useRef({ onRange, onTop });
  cb.current = { onRange, onTop };

  const look = useCallback(() => {
    const el = ref.current;
    if (!el?.offsetWidth || !size.cols) return; // hidden, or not measured yet
    const stride = size.row + size.gap;
    const top = el.getBoundingClientRect().top;
    const all = Math.ceil(total / size.cols);
    const inside = (r: number) => Math.max(0, Math.min(all, r));
    const from = inside(Math.floor((-top - innerHeight * AHEAD) / stride));
    const to = inside(Math.ceil((innerHeight * (1 + AHEAD) - top) / stride));
    setRows((r) => (r.from === from && r.to === to ? r : { from, to }));
    const past = BELOW_HEADER - top;
    const first = inside(Math.floor((past + size.gap) / stride));
    anchor.current = { i: past > 0 ? first * size.cols : 0, off: past > 0 ? past - first * stride : 0 };
    cb.current.onTop?.(past > 0 ? Math.min(total, (first + 1) * size.cols) - 1 : 0);
  }, [size, total]);

  useLayoutEffect(() => {
    const el = ref.current!;
    const measure = () => {
      if (!el.offsetWidth) return;
      const css = getComputedStyle(el);
      const tracks = css.gridTemplateColumns.split(' ');
      const next = { cols: tracks.length, row: parseFloat(tracks[0]) * 1.5 + META, gap: parseFloat(css.rowGap) };
      setSize((s) => (s.cols === next.cols && Math.abs(s.row - next.row) < 0.5 && s.gap === next.gap ? s : next));
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const placed = useRef(0);
  useLayoutEffect(() => {
    if (!size.cols) return;
    const was = placed.current;
    placed.current = size.cols * 1e6 + size.row;
    const { i, off } = anchor.current;
    // The window changed size: the title that was at the top still is.
    if (was && was !== placed.current && i > 0) {
      const top = ref.current!.getBoundingClientRect().top + scrollY;
      window.scrollTo({ top: top + Math.floor(i / size.cols) * (size.row + size.gap) + off - BELOW_HEADER });
    }
    look();
  }, [size, look]);

  useEffect(() => {
    window.addEventListener('scroll', look, { passive: true });
    window.addEventListener('resize', look);
    return () => {
      window.removeEventListener('scroll', look);
      window.removeEventListener('resize', look);
    };
  }, [look]);

  const from = rows.from * size.cols;
  const to = Math.min(total, rows.to * size.cols);
  useEffect(() => {
    if (to > from) cb.current.onRange?.(from, to);
  }, [from, to]);

  useImperativeHandle(
    handle,
    () => ({
      goTo: (i) => {
        const top = ref.current!.getBoundingClientRect().top + scrollY;
        window.scrollTo({ top: i ? top + Math.floor(i / size.cols) * (size.row + size.gap) - BELOW_HEADER : 0 });
      },
    }),
    [size],
  );

  const stride = size.row + size.gap;
  return (
    <div
      ref={ref}
      className="grid fixed"
      style={size.cols ? { height: Math.max(0, Math.ceil(total / size.cols) * stride - size.gap), paddingTop: rows.from * stride, gridAutoRows: size.row } : undefined}
    >
      {Array.from({ length: Math.max(0, to - from) }, (_, k) => {
        const it = at(from + k);
        return it ? <Card key={from + k} item={it} /> : <SkeletonCard key={from + k} />;
      })}
    </div>
  );
}
