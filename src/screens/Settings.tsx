import { useEffect, useState } from 'react';
import { useApp } from '../ctx';
import { APP_VERSION } from '../api/jellyfin';
import { updateText, useUpdateState } from '../components/UpdateBanner';

type S = Awaited<ReturnType<typeof window.marquee.settings.get>>;

export default function Settings() {
  const { jf, signOut } = useApp();
  const [s, setS] = useState<S | null>(null);
  const [mpvPath, setMpvPath] = useState('');
  const [saved, setSaved] = useState(false);
  const update = useUpdateState();

  const load = () =>
    window.marquee.settings.get().then((x) => {
      setS(x);
      setMpvPath(x.mpvPath || '');
    });
  useEffect(() => {
    load();
  }, []);

  const save = async (patch: Partial<S>) => {
    await window.marquee.settings.set(patch);
    await load();
    setSaved(true);
    setTimeout(() => setSaved(false), 1500);
  };

  return (
    <div className="page settings">
      <h1>Settings</h1>

      <section className="panel">
        <h2>Account</h2>
        <div className="kv">
          <span>Server</span>
          <span>
            {jf.s.serverName ? `${jf.s.serverName} · ` : ''}
            {jf.s.server}
          </span>
        </div>
        <div className="kv">
          <span>Signed in as</span>
          <span>{jf.s.userName}</span>
        </div>
        <button className="btn glass" onClick={signOut}>
          Sign Out
        </button>
      </section>

      <section className="panel">
        <h2>Player</h2>
        <div className="kv">
          <span>mpv in use</span>
          <span className={s?.mpvFound ? '' : 'warn'}>{s?.mpvFound || 'Not found. Run “npm run fetch-mpv” or set a path below.'}</span>
        </div>
        <label className="field">
          <span>Custom mpv.exe path (optional)</span>
          <div className="field-row">
            <input value={mpvPath} placeholder={String.raw`C:\Tools\mpv\mpv.exe`} onChange={(e) => setMpvPath(e.target.value)} />
            <button className="btn glass" onClick={() => save({ mpvPath: mpvPath.trim() || undefined })}>
              Save
            </button>
          </div>
        </label>
        <label className="toggle">
          <input type="checkbox" checked={!!s?.fullscreen} onChange={(e) => save({ fullscreen: e.target.checked })} />
          <span>Start playback in fullscreen</span>
        </label>
        {saved && <div className="muted">Saved.</div>}
      </section>

      <section className="panel">
        <h2>About</h2>
        <div className="kv">
          <span>Version</span>
          <span>Marquee {APP_VERSION}</span>
        </div>
        <div className="kv">
          <span>Updates</span>
          <span className={update.status === 'error' ? 'warn' : ''}>{updateText(update)}</span>
        </div>
        <div className="btns">
          {update.status === 'ready' || update.status === 'available' ? (
            <button className="btn primary" onClick={() => window.marquee.update.install()}>
              {update.status === 'ready' ? 'Restart to Update' : `Download ${update.version}`}
            </button>
          ) : (
            update.status !== 'off' && (
              <button
                className="btn glass"
                disabled={update.status === 'checking' || update.status === 'downloading'}
                onClick={() => window.marquee.update.check()}
              >
                Check for Updates
              </button>
            )
          )}
          <a className="btn link" href="https://github.com/GOD-YEH/marquee/releases" target="_blank" rel="noreferrer">
            Release notes
          </a>
        </div>
      </section>

      <section className="panel">
        <h2>Player Keys</h2>
        <div className="keys">
          {[
            ['Space', 'Play / pause'],
            ['← / →', 'Back / forward 10 s'],
            ['Shift + ← / →', 'Back / forward 1 min'],
            ['↑ / ↓', 'Volume up / down'],
            ['M', 'Mute'],
            ['A', 'Next audio track'],
            ['S', 'Next subtitle track'],
            ['Z / X', 'Subtitle delay −/+ 0.1 s'],
            ['Enter', 'Skip intro / play next'],
            ['N', 'Play next episode'],
            ['F / double-click', 'Toggle fullscreen'],
            ['I', 'Playback stats'],
            ['Esc', 'Exit fullscreen, then stop'],
            ['Q', 'Stop and return'],
          ].map(([k, v]) => (
            <div key={k} className="kv">
              <kbd>{k}</kbd>
              <span>{v}</span>
            </div>
          ))}
        </div>
      </section>
    </div>
  );
}
