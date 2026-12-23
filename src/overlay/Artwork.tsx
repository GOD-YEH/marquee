// The title's artwork, shown from Play until the video's first picture, which it fades into. The
// in-page player puts it over the <video> (src/web/PlayerHost.tsx); on Windows the controls' window
// draws it over mpv's.
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { OverlayState } from '../../electron/types';
import { useExit } from '../motion';
import type { FromPage } from '../web/fromPage';

/** How long it takes to fade into the picture (overlay.css, .ov-art). */
const LEAVE_MS = 380;

/** `from`: the same picture on the page the player opens from. Only the first one comes from there. */
export default function Artwork({ s, from }: { s: OverlayState | null; from?: FromPage }) {
  const { shown, leaving } = useExit(s?.opening ? s.backdrop : undefined, LEAVE_MS);
  const first = useRef(from);
  useEffect(() => void (first.current = undefined), []);
  return shown ? <Picture key={shown} src={shown} leaving={leaving} from={first.current} /> : null;
}

function Picture({ src, leaving, from }: { src: string; leaving: boolean; from?: FromPage }) {
  const [page] = useState(from);
  // Usually the title page has it already: then it's there from the start, and opens with the player.
  const [had] = useState(() => {
    if (page) return true;
    const img = new Image();
    img.src = src;
    return img.complete;
  });
  const [ready, setReady] = useState(had);
  const ref = useRef<HTMLImageElement>(null);
  useLayoutEffect(() => page?.bring(ref.current!), []);
  return (
    <div className={['ov-art', had ? 'had' : '', page ? 'whole' : '', ready && !leaving ? 'on' : ''].filter(Boolean).join(' ')} aria-hidden="true">
      <img ref={ref} src={page?.src ?? src} alt="" onLoad={() => setReady(true)} style={page && ({ '--ratio': page.ratio } as React.CSSProperties)} />
    </div>
  );
}
