// The title's artwork, shown from Play until the video's first picture, which it fades into. The
// in-page player puts it over the <video> (src/web/PlayerHost.tsx); on Windows the controls' window
// draws it over mpv's.
import { useState } from 'react';
import type { OverlayState } from '../../electron/types';
import { useExit } from '../motion';

/** How long it takes to fade into the picture (overlay.css, .ov-art). */
const LEAVE_MS = 380;

export default function Artwork({ s }: { s: OverlayState | null }) {
  const { shown, leaving } = useExit(s?.opening ? s.backdrop : undefined, LEAVE_MS);
  return shown ? <Picture key={shown} src={shown} leaving={leaving} /> : null;
}

function Picture({ src, leaving }: { src: string; leaving: boolean }) {
  // Usually the title page has it already: then it's there from the start, and opens with the player.
  const [had] = useState(() => {
    const img = new Image();
    img.src = src;
    return img.complete;
  });
  const [ready, setReady] = useState(had);
  return (
    <div className={['ov-art', had ? 'had' : '', ready && !leaving ? 'on' : ''].filter(Boolean).join(' ')} aria-hidden="true">
      <img src={src} alt="" onLoad={() => setReady(true)} />
    </div>
  );
}
