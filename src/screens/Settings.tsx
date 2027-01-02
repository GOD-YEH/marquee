import { useState } from 'react';
import { useApp, useAsync, useTitle, type SettingsPage } from '../ctx';
import { APP_VERSION } from '../api/jellyfin';
import Avatar from '../components/Avatar';
import { updateText, useUpdateState } from '../components/UpdateBanner';
import { BUILD_COMMIT, IN_PAGE_PLAYER, IS_MAC_APP, IS_WEB } from '../platform';
import { playerKeysChanged } from '../../electron/keys';
import PlayerKeys from './PlayerKeys';
import { HAS_DOWNLOADS, HERE, showDownloads, useDownloads } from '../downloads';
import { formatBytes, isComing } from '../../electron/downloadRules';
import { SHOW_IN } from './Downloads';
import Facts from '../components/Facts';
import { Group, LinkRow, PageRow, SetRow, SwitchRow } from '../components/Group';
import Picker from '../components/Picker';
import { QUALITIES, qualityName, savedQuality } from '../../electron/quality';
import { DOWNLOAD_SIZES, downloadSize, downloadSizeName } from '../../electron/smaller';
import { SEGMENT_NAMES, SEGMENT_TYPES, SKIP_LABELS, skipMode, skipSummary, type SkipMode } from '../../electron/segments';
import { saveSettings, useSettings } from '../settings';
import { notify } from '../toast';

const SKIP_CHOICES = (['button', 'auto', 'off'] as SkipMode[]).map((value) => ({ value, label: SKIP_LABELS[value] }));

const QUALITY_CHOICES = QUALITIES.map((value) => ({ value, label: qualityName(value) }));

const SIZE_CHOICES = DOWNLOAD_SIZES.map((value) => ({ value, label: downloadSizeName(value) }));

const MOD = document.documentElement.classList.contains('platform-mac') ? '⌘' : 'Ctrl +';
const APP_KEYS: { label: string; sub?: string; keys: string[] }[] = [
  { label: 'Search', keys: [`${MOD} F`] },
  { label: 'Settings', keys: [`${MOD} ,`] },
  { label: 'Go back', keys: ['Esc', 'Backspace'] },
  { label: 'Reload the page', keys: MOD === '⌘' ? ['⌘ R'] : ['Ctrl + R', 'F5'] },
  { label: 'Move between titles', keys: ['←', '↑', '↓', '→'] },
  { label: 'Open the selected title', keys: ['Enter'] },
  { label: 'Actions for the selected title', sub: 'Or right-click it', keys: ['Shift + F10'] },
  ...(HAS_DOWNLOADS ? [{ label: 'Select several', sub: 'Episodes of a season, or downloads', keys: [`${MOD} Click`] }] : []),
  { label: 'Go to a letter', sub: 'In a library sorted by title', keys: ['A – Z'] },
];
/** A phone or tablet without a mouse or trackpad most likely has no keyboard either. */
const HAS_KEYS = !IS_WEB || matchMedia('(any-pointer: fine)').matches;

/** Who's signed in, and to which server. */
function Account() {
  const { jf, signOut } = useApp();
  const { server, serverName, userId, userName } = jf.s;
  const me = useAsync(() => jf.me(), [jf]).data;
  return (
    <Group title="Account">
      <SetRow
        picture={<Avatar server={server} user={me ?? { Id: userId, Name: userName }} size={44} />}
        label={userName}
        sub={<Facts className="" of={{ name: serverName, address: server }} />}
      >
        <button className="btn glass sm" onClick={signOut}>
          Sign Out
        </button>
      </SetRow>
      <LinkRow label="Open Jellyfin in Your Browser" href={server} />
    </Group>
  );
}

/** How large downloads are, and where they're saved (desktop app): the folder, a way to change it, and to see it. */
function DownloadSettings() {
  const s = useSettings();
  const folder = useDownloads((d) => d.folder);
  const free = useDownloads((d) => formatBytes(d.freeBytes));
  const going = useDownloads((d) => d.entries.some(isComing));
  const choose = async () => {
    const r = await window.marquee.downloads!.chooseFolder();
    if (r.error) notify(r.error, 'error');
    else if (r.folder) notify('New downloads go to that folder now');
  };
  return (
    <Group
      title="Downloads"
      note={`${free} free there. ${
        going ? 'Downloads on their way finish where they started; new ones go to a new folder.' : `If you change the folder, titles already on ${HERE} stay where they are.`
      }`}
    >
      <SetRow label="Download Quality" sub="A smaller copy is made by your server as it comes down, so it takes longer">
        <Picker label="Download Quality" value={downloadSize(s?.downloadSize)} choices={SIZE_CHOICES} onChange={(size) => void saveSettings({ downloadSize: size })} />
      </SetRow>
      <SetRow label="Folder" sub={folder}>
        <button className="btn glass sm" onClick={() => showDownloads()}>
          {SHOW_IN}
        </button>
        <button className="btn glass sm" onClick={choose}>
          Change…
        </button>
      </SetRow>
    </Group>
  );
}

/** Windows: which mpv plays, and a way to use another one. */
function MpvSettings() {
  const s = useSettings();
  const [path, setPath] = useState(s?.mpvPath || '');
  const dirty = path.trim() !== (s?.mpvPath || '');
  return (
    <>
      <SetRow
        label="Plays with mpv"
        warn={!s?.mpvFound}
        sub={
          s?.mpvFound ||
          s?.mpvUnsupported ||
          (import.meta.env.DEV ? 'Not found. Run “npm run fetch-mpv” or set a path below.' : 'Not found. Reinstall Marquee, or set the path to mpv below.')
        }
      />
      <SetRow label="Use Another mpv">
        <form
          className="set-field"
          onSubmit={(e) => {
            e.preventDefault();
            if (dirty) void saveSettings({ mpvPath: path.trim() || undefined }).then(() => notify('Saved'));
          }}
        >
          <input
            value={path}
            placeholder={String.raw`C:\Tools\mpv\mpv.exe`}
            aria-label="Path to another mpv"
            spellCheck={false}
            onChange={(e) => setPath(e.target.value)}
          />
          <button className="btn glass sm" type="submit" disabled={!dirty}>
            Save
          </button>
        </form>
      </SetRow>
    </>
  );
}

/** What this is, whether there's a newer one, and where to read more. */
function About() {
  const update = useUpdateState();
  const version = `Marquee ${APP_VERSION}${IS_WEB ? ' for the web' : ''}`;
  return (
    <Group title="About" note={IS_MAC_APP && BUILD_COMMIT ? `Built from ${BUILD_COMMIT}.` : undefined}>
      <SetRow label={version} warn={update.status === 'error'} sub={!IS_WEB && updateText(update)}>
        {update.status === 'ready' || update.status === 'available' ? (
          <button className="btn primary sm" onClick={() => window.marquee.update.install()}>
            {update.status === 'ready' ? 'Restart to Update' : `Download ${update.version}`}
          </button>
        ) : (
          update.status !== 'off' && (
            <button
              className="btn glass sm"
              disabled={update.status === 'checking' || update.status === 'downloading'}
              onClick={() => window.marquee.update.check()}
            >
              Check for Updates
            </button>
          )
        )}
      </SetRow>
      <LinkRow label="Release Notes" href="https://github.com/GOD-YEH/marquee/releases" />
      <LinkRow label="Open-Source Licenses" href="https://github.com/GOD-YEH/marquee/blob/main/notices/THIRD_PARTY_NOTICES.md" />
    </Group>
  );
}

/** What the player does with intros, recaps and the like. */
function Skipping() {
  const skip = useSettings()?.skip;
  useTitle('Skipping');
  return (
    <div className="page settings">
      <h1>Skipping</h1>
      <Group note="Where your server has marked them, or an episode’s chapters are named for them. With another episode after this one, skipping the credits plays it.">
        {SEGMENT_TYPES.map((t) => (
          <SetRow key={t} label={SEGMENT_NAMES[t]}>
            <Picker label={SEGMENT_NAMES[t]} value={skipMode(skip, t)} choices={SKIP_CHOICES} onChange={(mode) => void saveSettings({ skip: { ...skip, [t]: mode } })} />
          </SetRow>
        ))}
      </Group>
    </div>
  );
}

/** Every key, and a way to change the player's. */
function Keys() {
  const s = useSettings();
  useTitle('Keyboard Shortcuts');
  return (
    <div className="page settings">
      <h1>Keyboard Shortcuts</h1>
      <Group title="On Every Page">
        {APP_KEYS.map(({ label, sub, keys }) => (
          <SetRow key={label} keys label={label} sub={sub}>
            {keys.map((k) => (
              <kbd key={k} className="key">
                {k}
              </kbd>
            ))}
          </SetRow>
        ))}
      </Group>
      <PlayerKeys custom={s?.playerKeys} onSave={(playerKeys) => saveSettings({ playerKeys })} />
    </div>
  );
}

/** What there is to choose. A long list has a page of its own, whose row says what's chosen there. */
function Main() {
  const { go } = useApp();
  const s = useSettings();
  useTitle('Settings');

  return (
    <div className="page settings">
      <h1>Settings</h1>
      <Account />

      <Group
        title="Playback"
        note={
          IN_PAGE_PLAYER &&
          `${IS_WEB ? 'Videos play in this browser.' : 'Videos play in Marquee’s built-in player.'} When it can’t play a file as it is, your server converts it, which can take a moment to start.`
        }
      >
        <SwitchRow label="Start in Full Screen" on={!!s?.fullscreen} onChange={(fullscreen) => void saveSettings({ fullscreen })} />
        <SwitchRow
          label="Play the Next Episode"
          sub="When one ends, after a short countdown"
          on={s?.autoplayNext ?? true}
          onChange={(autoplayNext) => void saveSettings({ autoplayNext })}
        />
        <PageRow label="Skipping" sub="Intros, credits and more" value={skipSummary(s?.skip)} onClick={() => go({ name: 'settings', page: 'skipping' })} />
        <SetRow label="Streaming Quality" sub="Auto plays the original, or something smaller when your connection can’t keep up">
          <Picker label="Streaming Quality" value={savedQuality(s?.quality)} choices={QUALITY_CHOICES} onChange={(quality) => void saveSettings({ quality })} />
        </SetRow>
        {!IN_PAGE_PLAYER && <MpvSettings />}
      </Group>

      {HAS_DOWNLOADS && <DownloadSettings />}

      {HAS_KEYS && (
        <Group title="Controls">
          <PageRow label="Keyboard Shortcuts" value={playerKeysChanged(s?.playerKeys) ? 'Custom' : undefined} onClick={() => go({ name: 'settings', page: 'keys' })} />
        </Group>
      )}

      <About />
    </div>
  );
}

export default function Settings({ page }: { page?: SettingsPage }) {
  if (page === 'skipping') return <Skipping />;
  if (page === 'keys') return <Keys />;
  return <Main />;
}
