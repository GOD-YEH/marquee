import { useEffect, useState } from 'react';
import type { UpdateState } from '../../electron/types';
import { useExit } from '../motion';

/** How long the note takes to leave (styles.css, .update-banner.leaving). */
const LEAVE_MS = 160;

/** Where updating Marquee stands, kept current. */
export function useUpdateState() {
  const [s, setS] = useState<UpdateState>({ status: 'off' });
  useEffect(() => {
    let heard = false;
    const off = window.marquee.update.onState((x) => {
      heard = true;
      setS(x);
    });
    window.marquee.update.get().then((x) => !heard && setS(x));
    return off;
  }, []);
  return s;
}

/** One line for Settings. */
export function updateText(s: UpdateState) {
  switch (s.status) {
    case 'off':
      return 'This copy doesn’t update itself.';
    case 'idle':
      return 'Not checked yet.';
    case 'checking':
      return 'Checking…';
    case 'latest':
      return 'You have the latest version.';
    case 'downloading':
      return `Downloading ${s.version}… ${s.percent}%`;
    case 'ready':
      return `${s.version} is ready. It installs when you quit Marquee.`;
    case 'available':
      return `${s.version} is out.`;
    case 'error':
      return s.message;
  }
}

/**
 * A note in the corner once a new version is ready to install, or out (portable version). It keeps
 * quiet in Settings, which says the same.
 */
export default function UpdateBanner({ quiet }: { quiet: boolean }) {
  const s = useUpdateState();
  const [notNow, setNotNow] = useState<string | null>(null);
  const news = (s.status === 'ready' || s.status === 'available') && notNow !== s.version && !quiet;
  const { shown, leaving } = useExit(news ? s : null, LEAVE_MS);
  if (!shown) return null;
  const ready = shown.status === 'ready';
  return (
    <div className={`update-banner glassy thick ${leaving ? 'leaving' : ''}`} role="status">
      <span>{ready ? `Marquee ${shown.version} is ready to install` : `Marquee ${shown.version} is out`}</span>
      <button className="btn glass sm" onClick={() => setNotNow(shown.version)}>
        Not Now
      </button>
      <button className="btn primary sm" onClick={() => window.marquee.update.install()}>
        {ready ? 'Restart to Update' : 'Download'}
      </button>
    </div>
  );
}
