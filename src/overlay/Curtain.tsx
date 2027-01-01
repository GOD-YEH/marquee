// Black, from Play until the video's first picture, which it fades into: there's nothing to look at that has to be got
// rid of before the film. The in-page player has it over the <video> (src/web/PlayerHost.tsx); on Windows the controls'
// window draws it over mpv's.
import { useRef } from 'react';
import type { OverlayState } from '../../electron/types';
import { useExit } from '../motion';

export default function Curtain({ s }: { s: OverlayState | null }) {
  const { shown, leaving } = useExit(s?.opening || undefined, '--t-base');
  // The player comes with it. Between two videos it comes over the last one.
  const first = useRef(true);
  const comes = !first.current;
  if (s && !s.opening) first.current = false;
  return shown ? <div className={['ov-curtain', comes ? 'comes' : '', leaving ? 'leaving' : ''].filter(Boolean).join(' ')} aria-hidden="true" /> : null;
}
