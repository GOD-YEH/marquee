import { useEffect, useState, type ReactNode } from 'react';
import { useApp } from '../ctx';
import { APP_VERSION } from '../api/jellyfin';
import { updateText, useUpdateState } from '../components/UpdateBanner';
import { BUILD_COMMIT, IN_PAGE_PLAYER, IS_MAC_APP, IS_WEB } from '../platform';
import PlayerKeys from './PlayerKeys';
import { HAS_DOWNLOADS, HERE, useDownloads } from '../downloads';
import { formatBytes } from '../../electron/downloadRules';
import { SHOW_IN } from './Downloads';
import { FolderIcon } from '../components/Icons';
import { SEGMENT_NAMES, SEGMENT_TYPES, skipMode, type SkipMode } from '../../electron/segments';

const SKIP_CHOICES: [SkipMode, string][] = [
  ['button', 'Show Skip Button'],
  ['auto', 'Skip Automatically'],
  ['off', 'Don’t Skip'],
];

type S = Awaited<ReturnType<typeof window.marquee.settings.get>>;

/** One settings row: a label column and a value column, the same widths in every panel. */
function Row({ label, children, warn }: { label?: ReactNode; children: ReactNode; warn?: boolean }) {
  return (
    <div className="set-row">
      <span className="set-label">{label}</span>
      <div className={`set-value ${warn ? 'warn' : ''}`}>{children}</div>
    </div>
  );
}

const MOD = typeof document !== 'undefined' && document.documentElement.classList.contains('platform-mac') ? '⌘' : 'Ctrl +';
const APP_KEYS = [
  [`${MOD} F`, 'Search'],
  [`${MOD} ,`, 'Settings'],
  ['Esc / Backspace', 'Go back'],
  ['Enter', 'Open the selected title'],
  ['Shift + F10', 'Actions for the selected title (or right-click)'],
];


/** Where downloads are saved (desktop app): the folder, a way to change it, and to see it. */
function DownloadSettings() {
  const { notify } = useApp();
  const d = useDownloads();
  const [saved, setSaved] = useState(false);
  const choose = async () => {
    const r = await window.marquee.downloads!.chooseFolder();
    if (r.error) notify(r.error, 'error');
    if (!r.folder) return;
    setSaved(true);
    window.setTimeout(() => setSaved(false), 1500);
  };
  const going = d.entries.some((e) => e.state !== 'done' && e.state !== 'failed');
  return (
    <section className="panel">
      <h2>Downloads</h2>
      <Row label="Save downloads in">
        <span className="set-path">{d.folder}</span>
        {saved && <span className="set-hint">Saved.</span>}
      </Row>
      <Row>
        <button className="btn glass" onClick={choose}>
          Change Folder…
        </button>
        <button className="btn glass" onClick={() => window.marquee.downloads!.show()}>
          <FolderIcon size={16} /> {SHOW_IN}
        </button>
      </Row>
      <Row label="Space">
        {formatBytes(d.freeBytes)} free there.{' '}
        {going ? 'Downloads on their way finish where they started; new ones go to the new folder.' : `Titles already on ${HERE} stay where they are.`}
      </Row>
    </section>
  );
}

export default function Settings() {
  const { jf, signOut } = useApp();
  const [s, setS] = useState<S | null>(null);
  const [mpvPath, setMpvPath] = useState('');
  const [saved, setSaved] = useState<keyof S | null>(null);
  const update = useUpdateState();

  const load = () =>
    window.marquee.settings.get().then((x) => {
      setS(x);
      setMpvPath(x.mpvPath || '');
    });
  useEffect(() => {
    load();
  }, []);

  // Say "Saved." beside the setting that changed, not always under Fullscreen.
  const save = async (patch: Partial<S>) => {
    await window.marquee.settings.set(patch);
    await load();
    const key = Object.keys(patch)[0] as keyof S;
    setSaved(key);
    window.setTimeout(() => setSaved((k) => (k === key ? null : k)), 1500);
  };
  const mpvDirty = mpvPath.trim() !== (s?.mpvPath || '');

  return (
    <div className="page settings">
      <h1>Settings</h1>

      <section className="panel">
        <h2>Account</h2>
        <Row label="Server">
          {jf.s.serverName ? `${jf.s.serverName} · ` : ''}
          {jf.s.server}
        </Row>
        <Row label="Signed in as">{jf.s.userName}</Row>
        <Row>
          <button className="btn glass" onClick={signOut}>
            Sign Out
          </button>
        </Row>
      </section>

      <section className="panel">
        <h2>Player</h2>
        {IN_PAGE_PLAYER ? (
          <Row label="Playback">
            {IS_WEB ? 'Videos play in this browser.' : 'Videos play in Marquee’s built-in player.'} When it can’t play a file as it
            is, your server converts it, which can take a moment to start.
          </Row>
        ) : (
          <>
            <Row label="mpv in use" warn={!s?.mpvFound}>
              {s?.mpvFound ||
                s?.mpvUnsupported ||
                (import.meta.env.DEV ? 'Not found. Run “npm run fetch-mpv” or set a path below.' : 'Not found. Reinstall Marquee, or set the path to mpv below.')}
            </Row>
            <Row label="Custom mpv path">
              <form
                className="field-row"
                onSubmit={(e) => {
                  e.preventDefault();
                  if (mpvDirty) save({ mpvPath: mpvPath.trim() || undefined });
                }}
              >
                <input
                  value={mpvPath}
                  placeholder={String.raw`C:\Tools\mpv\mpv.exe (optional)`}
                  aria-label="Custom mpv path"
                  spellCheck={false}
                  onChange={(e) => setMpvPath(e.target.value)}
                />
                <button className="btn glass" type="submit" disabled={!mpvDirty}>
                  Save
                </button>
              </form>
              {saved === 'mpvPath' && <span className="set-hint">Saved.</span>}
            </Row>
          </>
        )}
        <Row label="Fullscreen">
          <input
            type="checkbox"
            className="switch"
            id="set-fullscreen"
            checked={!!s?.fullscreen}
            onChange={(e) => save({ fullscreen: e.target.checked })}
          />
          <label htmlFor="set-fullscreen">Start playback in fullscreen</label>
          {saved === 'fullscreen' && <span className="set-hint">Saved.</span>}
        </Row>
      </section>

      <section className="panel">
        <h2>Skipping</h2>
        <Row label="">
          Intros, recaps, previews, commercials and credits, where your server has marked them. With an episode after this one, skipping the
          credits plays it.
        </Row>
        {SEGMENT_TYPES.map((t) => (
          <Row key={t} label={SEGMENT_NAMES[t]}>
            <select
              value={skipMode(s?.skip, t)}
              aria-label={SEGMENT_NAMES[t]}
              onChange={(e) => save({ skip: { ...(s?.skip || {}), [t]: e.target.value as SkipMode } })}
            >
              {SKIP_CHOICES.map(([v, label]) => (
                <option key={v} value={v}>
                  {label}
                </option>
              ))}
            </select>
            {saved === 'skip' && <span className="set-hint">Saved.</span>}
          </Row>
        ))}
      </section>

      {HAS_DOWNLOADS && <DownloadSettings />}

      <section className="panel">
        <h2>About</h2>
        <Row label="Version">
          Marquee {APP_VERSION}
          {IS_WEB ? ' for the web' : ''}
          {IS_MAC_APP && BUILD_COMMIT ? ` for Mac, built from ${BUILD_COMMIT}` : ''}
        </Row>
        {!IS_WEB && (
          <Row label="Updates" warn={update.status === 'error'}>
            {updateText(update)}
          </Row>
        )}
        <Row>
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
          <a className="btn glass" href="https://github.com/GOD-YEH/marquee/releases" target="_blank" rel="noreferrer">
            Release Notes
          </a>
        </Row>
      </section>

      <section className="panel">
        <h2>App Keys</h2>
        <div className="keys">
          {APP_KEYS.map(([k, v]) => (
            <div key={k} className="key-row">
              <kbd>{k}</kbd>
              <span>{v}</span>
            </div>
          ))}
        </div>
      </section>

      <PlayerKeys custom={s?.playerKeys} onSave={(playerKeys) => save({ playerKeys })} />
    </div>
  );
}
