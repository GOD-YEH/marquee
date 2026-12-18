import { useEffect, useState } from 'react';
import type { UpdateState } from '../../electron/types';
import { IS_MAC_APP } from '../platform';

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
      // The Mac app is built from the repo on this Mac; `npm run mac` rebuilds and reinstalls it.
      return IS_MAC_APP ? 'To update, run “npm run mac” in the Marquee folder.' : 'Updates are off in development builds.';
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
      return `Couldn't check for updates: ${s.message}`;
  }
}

/** A note in the corner once a new version is ready to install, or out (portable version). */
export default function UpdateBanner() {
  const s = useUpdateState();
  const [notNow, setNotNow] = useState<string | null>(null);
  if ((s.status !== 'ready' && s.status !== 'available') || notNow === s.version) return null;
  return (
    <div className="update-banner" role="status">
      <span>{s.status === 'ready' ? `Marquee ${s.version} is ready to install.` : `Marquee ${s.version} is out.`}</span>
      <button className="btn primary sm" onClick={() => window.marquee.update.install()}>
        {s.status === 'ready' ? 'Restart to Update' : 'Download'}
      </button>
      <button className="btn link small" onClick={() => setNotNow(s.version)}>
        Not now
      </button>
    </div>
  );
}
