import { useState, type ReactNode } from 'react';
import { useApp, useTitle } from '../ctx';
import { APP_VERSION } from '../api/jellyfin';
import { updateText, useUpdateState } from '../components/UpdateBanner';
import { BUILD_COMMIT, IN_PAGE_PLAYER, IS_MAC_APP, IS_WEB } from '../platform';
import PlayerKeys from './PlayerKeys';
import { HAS_DOWNLOADS, HERE, showDownloads, useDownloads } from '../downloads';
import { formatBytes, isComing } from '../../electron/downloadRules';
import { SHOW_IN } from './Downloads';
import { FolderIcon } from '../components/Icons';
import { SEGMENT_NAMES, SEGMENT_TYPES, skipMode, type SkipMode } from '../../electron/segments';
import { saveSettings, useSettings } from '../settings';
import { notify } from '../toast';

const SKIP_CHOICES: [SkipMode, string][] = [
  ['button', 'Show Skip Button'],
  ['auto', 'Skip Automatically'],
  ['off', 'Don’t Skip'],
];

/** One settings row: a label column and a value column, the same widths in every panel. */
function Row({ label, children, warn }: { label?: ReactNode; children: ReactNode; warn?: boolean }) {
  return (
    <div className="set-row">
      <span className="set-label">{label}</span>
      <div className={`set-value ${warn ? 'warn' : ''}`}>{children}</div>
    </div>
  );
}

/** A setting that's on or off, with what on means beside it. */
function Switch({ id, on, onChange, children }: { id: string; on: boolean; onChange: (on: boolean) => void; children: ReactNode }) {
  return (
    <>
      <input type="checkbox" role="switch" className="switch" id={id} checked={on} onChange={(e) => onChange(e.target.checked)} />
      <label htmlFor={id}>{children}</label>
    </>
  );
}

const MOD = document.documentElement.classList.contains('platform-mac') ? '⌘' : 'Ctrl +';
const APP_KEYS = [
  [`${MOD} F`, 'Search'],
  [`${MOD} ,`, 'Settings'],
  ['Esc / Backspace', 'Go back'],
  ['← ↑ ↓ →', 'Move between titles'],
  ['Enter', 'Open the selected title'],
  ['Shift + F10', 'Actions for the selected title (or right-click)'],
  ['A – Z', 'In a library sorted by title, go to that letter'],
];
/** A phone or tablet without a mouse or trackpad most likely has no keyboard either. */
const HAS_KEYS = !IS_WEB || matchMedia('(any-pointer: fine)').matches;

/** Where downloads are saved (desktop app): the folder, a way to change it, and to see it. */
function DownloadSettings() {
  const folder = useDownloads((d) => d.folder);
  const free = useDownloads((d) => formatBytes(d.freeBytes));
  const going = useDownloads((d) => d.entries.some(isComing));
  const choose = async () => {
    const r = await window.marquee.downloads!.chooseFolder();
    if (r.error) notify(r.error, 'error');
    else if (r.folder) notify('New downloads go to that folder now.');
  };
  return (
    <section className="panel">
      <h2>Downloads</h2>
      <Row label="Save downloads in">
        <span className="set-path">{folder}</span>
      </Row>
      <Row>
        <button className="btn glass" onClick={choose}>
          Change Folder…
        </button>
        <button className="btn glass" onClick={() => showDownloads()}>
          <FolderIcon size={16} /> {SHOW_IN}
        </button>
      </Row>
      <Row label="Space">
        {free} free there.{' '}
        {going ? 'Downloads on their way finish where they started; new ones go to the new folder.' : `Titles already on ${HERE} stay where they are.`}
      </Row>
    </section>
  );
}

/** Windows: which mpv plays, and a way to use another one. */
function MpvSettings() {
  const s = useSettings();
  const [path, setPath] = useState(s?.mpvPath || '');
  const dirty = path.trim() !== (s?.mpvPath || '');
  return (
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
            if (dirty) void saveSettings({ mpvPath: path.trim() || undefined }).then(() => notify('Saved.'));
          }}
        >
          <input
            value={path}
            placeholder={String.raw`C:\Tools\mpv\mpv.exe (optional)`}
            aria-label="Custom mpv path"
            spellCheck={false}
            onChange={(e) => setPath(e.target.value)}
          />
          <button className="btn glass" type="submit" disabled={!dirty}>
            Save
          </button>
        </form>
      </Row>
    </>
  );
}

export default function Settings() {
  const { jf, signOut } = useApp();
  const s = useSettings();
  const update = useUpdateState();
  useTitle('Settings');

  return (
    <div className="page settings">
      <h1>Settings</h1>
      <div className="settings-columns">
        <div>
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
                {IS_WEB ? 'Videos play in this browser.' : 'Videos play in Marquee’s built-in player.'} When it can’t play a file as it is, your
                server converts it, which can take a moment to start.
              </Row>
            ) : (
              <MpvSettings />
            )}
            <Row label="Fullscreen">
              <Switch id="set-fullscreen" on={!!s?.fullscreen} onChange={(fullscreen) => void saveSettings({ fullscreen })}>
                Start playback in fullscreen
              </Switch>
            </Row>
            <Row label="Next episode">
              <Switch id="set-autoplay" on={s?.autoplayNext ?? true} onChange={(autoplayNext) => void saveSettings({ autoplayNext })}>
                Play the next episode when one ends
              </Switch>
            </Row>
          </section>

          <section className="panel">
            <h2>Skipping</h2>
            <p className="set-hint panel-intro">
              Intros, recaps, previews, commercials and credits, where your server has marked them. With another episode after this one,
              skipping the credits plays it.
            </p>
            {SEGMENT_TYPES.map((t) => (
              <Row key={t} label={SEGMENT_NAMES[t]}>
                <select
                  value={skipMode(s?.skip, t)}
                  aria-label={SEGMENT_NAMES[t]}
                  onChange={(e) => void saveSettings({ skip: { ...(s?.skip || {}), [t]: e.target.value as SkipMode } })}
                >
                  {SKIP_CHOICES.map(([v, label]) => (
                    <option key={v} value={v}>
                      {label}
                    </option>
                  ))}
                </select>
              </Row>
            ))}
          </section>

          {HAS_DOWNLOADS && <DownloadSettings />}
        </div>
        <div>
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
              <a className="btn glass" href="https://github.com/GOD-YEH/marquee/blob/main/notices/THIRD_PARTY_NOTICES.md" target="_blank" rel="noreferrer">
                Open-Source Licenses
              </a>
            </Row>
          </section>

          {HAS_KEYS && (
            <>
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
              <PlayerKeys custom={s?.playerKeys} onSave={(playerKeys) => saveSettings({ playerKeys })} />
            </>
          )}
        </div>
      </div>
    </div>
  );
}
