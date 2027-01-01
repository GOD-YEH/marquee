import { memo, useMemo, useRef, useState, type RefObject } from 'react';
import {
  codecOf,
  episodeLabel,
  formatDate,
  formatRuntime,
  mediaBadges,
  progressPct,
  remaining,
  yearOf,
  type Item,
  type MediaSource,
  type Person,
} from '../api/jellyfin';
import { useApp, useArrive, useAsync, useRefreshWhenShown, useTitle } from '../ctx';
import { streamTrack, trackLine } from '../../electron/names';
import { carryOn } from '../../electron/playerInfo';
import { firstTracks, type TrackMemory } from '../../electron/tracks';
import Img from '../components/Img';
import LinksButton from '../components/LinksButton';
import Logo from '../components/Logo';
import { ArtMarks, imageWidth } from '../components/Card';
import Clamp from '../components/Clamp';
import Either from '../components/Either';
import ErrorBox from '../components/ErrorBox';
import Facts, { Marks, seasonsLabel, stars } from '../components/Facts';
import { FavoriteButton, Mark, WatchedButton, WatchlistButton } from '../components/MarkButtons';
import Picker from '../components/Picker';
import { SkeletonDetail, SkeletonEpisodes, SkeletonPeople, SkeletonRow } from '../components/Skeleton';
import Row, { RowHead, Scroller } from '../components/Row';
import SelectBar, { Groups, PickMark, SelectButton } from '../components/SelectBar';
import Tabs from '../components/Tabs';
import { CheckIcon, ChevronRight, DownloadedIcon, DownloadIcon, PlayIcon, RestartIcon } from '../components/Icons';
import Empty from '../components/Empty';
import {
  ACTS_ON, countLabel, downloadLine, formatBytes, fraction, isActive, isComing, isDownloadable, needsHelp, ONCE_WATCHED, removedLine, roomFor, seasonGroups, sizeHere,
} from '../../electron/downloadRules';
import type { DownloadEntry, DownloadState } from '../../electron/types';
import { AHEAD } from '../../electron/following';
import { bytesOf, copyName, downloadSize } from '../../electron/smaller';
import { findDownload, followShow, HAS_DOWNLOADS, HERE, mediaUrl, savedItem, startDownloads, useDownload, useDownloads, useFollowing } from '../downloads';
import { canSave } from '../marks';
import { act, useSwap } from '../motion';
import { onWay, useReady } from '../play';
import { useSettings } from '../settings';
import { sayAfter, useRow, useSelection, type Selecting } from '../select';
import { known, useCurrent, userData } from '../titles';
import { notify } from '../toast';
import { useTone } from '../tone';

/** A title opened from its download, without the server. */
type Saved = Item & { offline?: boolean };

const isVideo = (it: Item) => it.Type === 'Movie' || it.Type === 'Episode' || it.Type === 'Video' || it.Type === 'MusicVideo';
const inProgress = (it: Item) => !!carryOn(it);

/**
 * A title's page. It opens at once with what the list it was opened from knew (its name, facts and
 * overview, ready to play), and the rest (tracks, cast, file details) fills in where it belongs.
 */
export default function Detail({ id, seasonId }: { id: string; seasonId?: string }) {
  const { jf, changed } = useApp();
  const refreshKey = useRefreshWhenShown();
  const [before] = useState(() => known(id));
  const item = useAsync<Saved>(
    () =>
      jf.item(id).catch(async (e) => {
        // Without the server, a downloaded title opens with the details saved with it.
        const saved = HAS_DOWNLOADS && e?.status == null ? findDownload(await window.marquee.downloads!.info(), id) : undefined;
        if (!saved) throw e;
        return { ...savedItem(saved), offline: true };
      }),
    [jf, id, refreshKey],
    before.item,
  );
  const it = item.data;
  useTitle(it && (it.Type === 'Episode' && it.SeriesName ? `${it.SeriesName}: ${it.Name}` : it.Name));

  if (item.error)
    return (
      <div className="page">
        <ErrorBox whole title="Couldn’t load this title" detail={item.error} onRetry={item.reload} />
      </div>
    );
  if (!it) return <SkeletonDetail />;

  const whole = before.whole || it !== before.item;
  return (
    <div className="detail">
      <Backdrop item={it} />
      <div className="detail-body">
        <Header item={it} waits={!whole && item.loading} />
        {/* One message for the whole page, and one button that tries all of it again. */}
        {!whole && item.failed && <ErrorBox title="Couldn’t load everything about this title" detail={item.failed} onRetry={changed} />}
        {it.Type === 'Series' && <Seasons series={it} initialSeason={seasonId} quiet={!whole} />}
        {it.Type === 'Episode' && !it.offline && <SameSeason episode={it} />}
        {!it.offline && (whole ? <Cast people={it.People ?? []} /> : item.loading && <SkeletonPeople />)}
        {!it.offline && (it.Type === 'Movie' || it.Type === 'Series') && <Similar id={it.Id} quiet={!whole} />}
      </div>
    </div>
  );
}

function Backdrop({ item }: { item: Saved }) {
  const { jf } = useApp();
  const download = useDownload(item.Id);
  // Without the server, a download's own artwork.
  const saved = item.offline ? download : undefined;
  const server = jf.backdrop(item);
  const wide = saved ? saved.art && { src: mediaUrl(saved, saved.art) } : server;
  // A home video or a title without a backdrop: its own picture, softened to sit behind text.
  const own = jf.landscape(item, 640);
  const art = wide || (item.offline ? undefined : own);
  useTone((server ?? own)?.hash);
  return (
    <div className="detail-bg" data-art-target aria-hidden="true">
      <div className="detail-pic">{art && <Img art={art} alt="" fallback="" wide className={wide ? '' : 'soft'} />}</div>
      <div className="detail-shade" />
    </div>
  );
}

function Header({ item, waits: more }: { item: Saved; waits: boolean }) {
  const { jf, play, ready, go } = useApp();
  const live = useCurrent(item);
  // Offline, where it was left on this computer is newer than what the server last said.
  const it: Saved = item.offline ? item : live;
  const video = isVideo(it);
  const sources = it.MediaSources || [];
  const [srcId, setSrcId] = useState<string>();
  const source = sources.find((s) => s.Id === srcId) || sources[0];
  // Episodes start with the tracks chosen earlier in the same show.
  const memory = useAsync(
    () => (it.Type === 'Episode' && it.SeriesId ? window.marquee.tracks.get(it.SeriesId) : Promise.resolve(null)),
    [it.Id, it.SeriesId],
  );
  const tracks = useTracks(source, memory.data);

  // For a show, Play plays the episode it's up to, and says which.
  const refreshKey = useRefreshWhenShown();
  const next = useAsync(() => (it.Type === 'Series' ? jf.nextEpisode(it.Id) : Promise.resolve(undefined)), [jf, it.Id, refreshKey, it.UserData?.Played, it.UserData?.UnplayedItemCount]).data;
  /** What the Play button plays, and whether that's from where it was left. */
  const plays = it.Type === 'Series' ? next : it;
  const resume = !!plays && inProgress(plays);

  const opts = { mediaSourceId: source?.Id, audioIndex: tracks.audio, subtitleIndex: tracks.sub, remember: tracks.touched };
  const playing: Parameters<typeof play> = it.Type === 'Series' ? [next || it] : [it, opts];
  useReady(plays && (video ? !more : it.Type === 'Series') ? [plays.Id, source?.Id, tracks.audio, tracks.sub, plays.UserData?.PlaybackPositionTicks].join(' ') : '', () => ready(...playing));
  // Room for what's still on its way, so nothing moves when it comes.
  const waits = video && more;
  const badges = mediaBadges(source);
  const rated = it.OfficialRating;
  const marks = badges.length || waits ? [rated, ...badges].filter((x) => !!x) as string[] : [];
  const aired = it.Type === 'Episode' && it.PremiereDate ? formatDate(it.PremiereDate) : it.ProductionYear && yearSpan(it);

  return (
    <div className="detail-head">
      {it.Type === 'Episode' && it.SeriesName && (
        <button className="crumb row-link" onClick={() => go({ name: 'detail', id: it.SeriesId!, seasonId: it.SeasonId })}>
          {it.SeriesName} <ChevronRight size={18} />
        </button>
      )}
      <Logo src={it.Type === 'Episode' || it.offline ? undefined : jf.logo(it)} name={it.Name} />
      <Facts
        of={{
          episode: it.Type === 'Episode' && episodeLabel(it),
          stars: stars(it),
          critics: it.CriticRating && `${it.CriticRating}% critics`,
          year: aired,
          length: it.Type !== 'Series' && formatRuntime(it.RunTimeTicks),
          seasons: seasonsLabel(it),
          genres: it.Genres?.slice(0, 3).join(', '),
          rated: !marks.length && rated,
        }}
      />
      <Marks of={marks} waits={waits && !badges.length} />
      {(it.Taglines?.[0] || it.Overview) && (
        <div className="words">
          {it.Taglines?.[0] && <p className="tagline">{it.Taglines[0]}</p>}
          {it.Overview && <Clamp text={it.Overview} lines={4} />}
        </div>
      )}

      <div className="btns">
        <button className="btn primary" onClick={() => play(...playing)} {...onWay(() => ready(...playing))}>
          <PlayIcon size={18} /> {resume ? 'Resume' : 'Play'}
          {it.Type === 'Series' && next && ` ${episodeLabel(next)}`}
          {resume && (
            <>
              <span className="btn-bar" aria-hidden="true">
                <i style={{ width: `${progressPct(plays)}%` }} />
              </span>
              <span className="btn-sub">{remaining(plays)}</span>
            </>
          )}
        </button>
        {video && resume && (
          <button className="btn glass round" onClick={() => play(it, { ...opts, fromStart: true })} {...onWay(() => ready(it, { ...opts, fromStart: true }))} title="Play from Start" aria-label="Play from Start">
            <RestartIcon size={18} />
          </button>
        )}
        {canSave(it) && <WatchlistButton item={it} />}
        <WatchedButton item={it} />
        <FavoriteButton item={it} />
        {video && <DownloadButton item={it} sourceId={source?.Id} tracks={opts} />}
        {it.Type === 'Series' && next?.CanDownload !== false && <FollowButton seriesId={it.Id} />}
        {!it.offline && <LinksButton item={it} />}
      </div>
      {video && <DownloadStatus itemId={it.Id} />}
      {it.Type === 'Series' && <FollowStatus seriesId={it.Id} />}

      {video && (source || waits) && (
        <div className="pickers">
          {sources.length > 1 && (
            <Picker named label="Version" value={source!.Id} onChange={setSrcId} choices={sources.map((s) => ({ value: s.Id, label: s.Name || s.Container || 'File' }))} />
          )}
          {source ? (
            <>
              {tracks.audioList.length > 0 && (
                <Picker
                  named
                  label="Audio"
                  value={tracks.audio ?? tracks.audioList[0].Index}
                  onChange={tracks.setAudio}
                  choices={tracks.audioList.map((a, i) => ({ value: a.Index, label: trackLine(streamTrack(a), i + 1) }))}
                />
              )}
              <Picker
                named
                label="Subtitles"
                value={tracks.sub ?? -1}
                onChange={tracks.setSub}
                choices={[{ value: -1, label: 'Off' }, ...tracks.subList.map((s, i) => ({ value: s.Index, label: trackLine(streamTrack(s), i + 1) }))]}
              />
              {source.Size ? (
                <div className="file-info">
                  <span className="picker-label">File</span>
                  <span className="picker-value">{fileInfo(source)}</span>
                </div>
              ) : null}
            </>
          ) : (
            // Room for them, so nothing moves when they're here.
            ['Audio', 'Subtitles', 'File'].map((label) => (
              <div key={label} className={label === 'File' ? 'file-info' : 'picker'} aria-hidden="true">
                <span className="picker-label">{label}</span>
                <span className="picker-value skel skel-line" />
              </div>
            ))
          )}
        </div>
      )}
    </div>
  );
}

/** The arrow of a download falls onto its line, 3 of the icon's 24 units under it. */
const FALLS = { translate: '0 3px' };

/**
 * Download (desktop app, STANDARDS §11): a round button beside Watched and Favorite. While it
 * downloads a ring fills around it; once done it's lit. Either way it opens Downloads.
 */
function DownloadButton({ item: it, sourceId, tracks }: { item: Item; sourceId?: string; tracks: { audioIndex?: number; subtitleIndex?: number } }) {
  const { place } = useApp();
  const e = useDownload(it.Id);
  const [starting, setStarting] = useState(false);
  if (!HAS_DOWNLOADS || (!e && !isDownloadable(it))) return null;
  const f = e ? fraction(e) : undefined;
  const label = !e ? 'Download' : e.state === 'done' ? `Downloaded to ${HERE}` : e.state === 'failed' ? 'Try the Download Again' : downloadLine(e);
  const start = async () => {
    setStarting(true);
    const why = await window.marquee.downloads!.start(it.Id, sourceId, { audioIndex: tracks.audioIndex, subtitleIndex: tracks.subtitleIndex });
    setStarting(false);
    notify(why ?? `Downloading ${it.Name}`, why ? 'error' : 'info');
  };
  return (
    <button
      className={`btn glass round dl-btn ${e?.state === 'done' ? 'on' : ''}`}
      onClick={(ev) => {
        if (e && e.state !== 'failed') return place({ name: 'downloads' });
        act(ev.currentTarget, FALLS, '.falls');
        void start();
      }}
      disabled={starting}
      title={label}
      aria-label={label}
    >
      {e?.state === 'done' ? <DownloadedIcon size={18} /> : <DownloadIcon size={18} />}
      {e && isComing(e) && (
        <svg className="dl-ring" viewBox="0 0 40 40" aria-hidden="true">
          <circle cx="20" cy="20" r="18.5" pathLength={100} strokeDasharray={`${Math.max(2, (f ?? 0) * 100)} 100`} />
        </svg>
      )}
    </button>
  );
}

/** The line under the buttons once a title is downloaded or on its way: "Downloaded to this computer · 2.8 GB". */
function DownloadStatus({ itemId }: { itemId: string }) {
  const e = useDownload(itemId);
  const perSecond = useDownloads((d) => (e?.state === 'downloading' ? d.perSecond : 0));
  if (!e) return null;
  return (
    <div className={`dl-status ${needsHelp(e) ? 'warn' : ''}`}>
      {e.state === 'done' && !e.away
        ? [`Downloaded to ${HERE}`, e.copy && copyName(e.copy), formatBytes(e.total), e.auto && ONCE_WATCHED].filter(Boolean).join(' · ')
        : downloadLine(e, perSecond)}
    </div>
  );
}

/** A show's own download button (STANDARDS §11): lit while its next episodes come by themselves. */
function FollowButton({ seriesId }: { seriesId: string }) {
  const on = !!useFollowing(seriesId);
  if (!HAS_DOWNLOADS) return null;
  return (
    <Mark on={on} look="dl-btn" label={on ? 'Stop Downloading Next Episodes' : 'Download Next Episodes'} onToggle={() => void followShow(seriesId, !on)}>
      <DownloadIcon size={18} />
    </Mark>
  );
}

/** And the line under the buttons while they do, or what keeps them from it. */
function FollowStatus({ seriesId }: { seriesId: string }) {
  const f = useFollowing(seriesId);
  return f ? <div className={`dl-status ${f.why ? 'warn' : ''}`}>{f.why ?? `Keeps the next ${AHEAD} episodes here until they’re watched`}</div> : null;
}

const episodesLabel = (n: number) => countLabel(n, 'episode');
/** What these come to, as large as downloads may be. */
function useSizeOf() {
  const size = downloadSize(useSettings()?.downloadSize);
  return (episodes: Item[]) => episodes.reduce((n, ep) => n + bytesOf(ep.MediaSources?.[0], size), 0);
}

/** One that can be downloaded, or is here or on its way already. */
const canChoose = (ep: Item, state?: string) => HAS_DOWNLOADS && (!!state || isDownloadable(ep));

/** "Download Season" for the episodes not on this computer yet; once they all are, says so. */
function SeasonDownload({ episodes, states }: { episodes: Item[]; states: (DownloadState | '')[] }) {
  const [starting, setStarting] = useState(false);
  const sizeOf = useSizeOf();
  const can = episodes.map((ep, i) => ({ ep, state: states[i] })).filter(({ ep }) => isDownloadable(ep));
  if (!can.length) return null;
  const missing = can.filter(({ state }) => !state || state === 'failed').map(({ ep }) => ep);
  const going = can.filter(({ state }) => state && isActive({ state })).length;
  const paused = can.filter(({ state }) => state === 'paused').length;
  if (!missing.length)
    return (
      <div className="season-saved">{going ? `Downloading ${episodesLabel(going)}` : paused ? `${episodesLabel(paused)} paused` : `This season is on ${HERE}`}</div>
    );
  const size = sizeOf(missing);
  const start = async () => {
    setStarting(true);
    const went = await startDownloads(missing.map((ep) => ep.Id));
    setStarting(false);
    notify(...went);
  };
  return (
    <button
      className="btn glass sm"
      onClick={(e) => {
        act(e.currentTarget, FALLS, '.falls');
        void start();
      }}
      disabled={starting}
    >
      <DownloadIcon size={16} /> Download Season
      <span className="btn-sub">{[episodesLabel(missing.length), size > 0 && formatBytes(size)].filter(Boolean).join(' · ')}</span>
    </button>
  );
}

/** "2019–2023" for a show that has ended in a later year; otherwise the year it started. */
function yearSpan(it: Item) {
  const end = it.Type === 'Series' && it.EndDate ? yearOf(it.EndDate) : NaN;
  return end > (it.ProductionYear ?? end) ? `${it.ProductionYear}–${end}` : String(it.ProductionYear);
}

function fileInfo(s: MediaSource) {
  const mbps = s.Bitrate ? `${(s.Bitrate / 1e6).toFixed(1)} Mbps` : '';
  return [s.Container?.toUpperCase(), codecOf(s), s.Size ? formatBytes(s.Size) : '', mbps].filter(Boolean).join(' · ');
}

function useTracks(source?: MediaSource, memory?: TrackMemory | null) {
  const audioList = useMemo(() => (source?.MediaStreams || []).filter((s) => s.Type === 'Audio'), [source]);
  const subList = useMemo(() => (source?.MediaStreams || []).filter((s) => s.Type === 'Subtitle'), [source]);
  // Only what's chosen here is kept as the show's choice. Until then it's the show's, or the file's own default.
  const [mine, setMine] = useState<{ source?: string; audio?: number; sub?: number }>({});
  const here = mine.source === source?.Id ? mine : {};
  const { audioIndex, subtitleIndex } = firstTracks({ audioIndex: here.audio, subtitleIndex: here.sub }, source, memory ?? undefined);
  return {
    audioList,
    subList,
    // Not known until the title's details are here: then the player goes by the same rules itself.
    audio: source && (audioIndex ?? audioList[0]?.Index),
    sub: source && subtitleIndex,
    touched: { audio: here.audio !== undefined, sub: here.sub !== undefined },
    setAudio: (v: number) => setMine({ ...here, source: source?.Id, audio: v }),
    setSub: (v: number) => setMine({ ...here, source: source?.Id, sub: v }),
  };
}

function Seasons({ series, initialSeason, quiet }: { series: Item; initialSeason?: string; quiet: boolean }) {
  const { jf } = useApp();
  const refreshKey = useRefreshWhenShown();
  const seasons = useAsync(() => jf.seasons(series.Id).then((r) => r.Items), [jf, series.Id, refreshKey]);
  const [chosen, setChosen] = useState<string | undefined>(initialSeason);
  const list = seasons.data ?? [];
  // To start with, the first season with something left to watch (Specials only when that's all there is).
  const regular = list.filter((s) => s.IndexNumber !== 0);
  const [start, setStart] = useState<string>();
  if (!start && list.length) setStart((regular.find((s) => !s.UserData?.Played) || regular[0] || list[0]).Id);
  const sel = list.some((s) => s.Id === chosen) ? chosen : start;

  if (seasons.error) return quiet ? null : <ErrorBox title="Couldn’t load the seasons" detail={seasons.error} onRetry={seasons.reload} />;
  if (!seasons.data)
    return (
      <section className="seasons" aria-hidden="true">
        <div className="seasons-head">
          <div className="skel skel-tab" />
        </div>
        <div className="episodes">
          <SkeletonEpisodes />
        </div>
      </section>
    );
  if (!sel) return <Empty title="No episodes yet" text="Episodes added to this show on the server show up here." />;
  return <Season series={series} list={list} sel={sel} onPick={setChosen} />;
}

/** The seasons to choose from, and the chosen one's episodes. */
function Season({ series, list, sel, onPick }: { series: Item; list: Item[]; sel: string; onPick: (id: string) => void }) {
  const { jf } = useApp();
  const refreshKey = useRefreshWhenShown();
  /** The seasons looked at so far, so going back to one shows it at once. */
  const had = useRef(new Map<string, Item[]>());
  const eps = useAsync(
    () =>
      jf.episodes(series.Id, sel).then((r) => {
        had.current.set(sel, r.Items);
        return { season: sel, items: r.Items };
      }),
    [jf, series.Id, sel, refreshKey],
  );
  // While another season is on its way, the one you came from stays, dimmed.
  const mine = eps.data?.season === sel ? eps.data.items : had.current.get(sel);
  const items = mine ?? eps.data?.items;
  const failed = !mine && !eps.loading ? eps.failed : undefined;
  const rows = useRef<HTMLDivElement>(null);
  useSwap(rows, items && (mine ? sel : eps.data?.season));
  // How their downloads stand, as one piece of text: that stays the same while only how far they are changes.
  const states = useDownloads((d) => (items ?? []).map((ep) => findDownload(d, ep.Id)?.state ?? '').join()).split(',') as (DownloadState | '')[];
  const able = (items ?? []).map((ep, i) => ({ id: ep.Id, played: !!userData(ep).Played, state: states[i] || undefined, ep })).filter(({ ep, state }) => canChoose(ep, state));
  const [chosen, does] = useSelection(able.map(({ id }) => id));
  const select = useRef<HTMLButtonElement>(null);
  return (
    <section className="seasons">
      <div className="seasons-head">
        <div className="season-names">
          {list.length > 1 ? (
            <Tabs label="Seasons" on={sel} count={list.length}>
              {list.map((s) => (
                <SeasonTab key={s.Id} season={s} on={s.Id === sel} onPick={() => onPick(s.Id)} />
              ))}
            </Tabs>
          ) : (
            <h2>{list[0].Name}</h2>
          )}
          <WatchedButton item={list.find((s) => s.Id === sel)!} />
        </div>
        {items && able.length > 0 && (
          <Either second={!!chosen} className={`head-side waits ${mine ? '' : 'stale'}`}>
            <div className="btns">
              <SeasonDownload episodes={items} states={states} />
              {able.length > 1 && <SelectButton does={does} list={rows} button={select} />}
            </div>
            <Groups groups={seasonGroups(able)} chosen={chosen} onPress={does.group} />
          </Either>
        )}
      </div>
      {failed ? (
        <ErrorBox title="Couldn’t load the episodes" detail={failed} onRetry={eps.reload} />
      ) : (
        <div ref={rows} className={`episodes waits ${mine || !items ? '' : 'stale'} ${chosen ? 'choosing' : ''}`}>
          {!items && <SkeletonEpisodes />}
          {items?.length === 0 && <Empty title="No episodes yet" text="Episodes added to this season on the server show up here." />}
          {items?.map((ep) => (
            <EpisodeRow key={ep.Id} episode={ep} chosen={chosen?.has(ep.Id)} does={does} />
          ))}
        </div>
      )}
      {/* What's chosen can be from any of the seasons looked at, and starts in their order. */}
      {HAS_DOWNLOADS && <SeasonBar series={series.Id} episodes={list.flatMap((s) => had.current.get(s.Id) ?? [])} chosen={chosen} does={does} from={select} />}
    </section>
  );
}

/** What can be done with the episodes chosen: `episodes` are all those there were to choose from. */
function SeasonBar({ series, episodes, chosen, does, from }: { series: string; episodes: Item[]; chosen: ReadonlySet<string> | null; does: Selecting; from: RefObject<HTMLButtonElement> }) {
  const d = useDownloads((all) => (chosen ? all : null));
  const sizeOf = useSizeOf();
  if (!d || !chosen) return <SelectBar bar={null} does={does} from={from} />;
  const picks = episodes.filter((ep) => chosen.has(ep.Id));
  const missing = picks.filter((ep) => ACTS_ON.Download(findDownload(d, ep.Id)?.state));
  const saved = picks.map((ep) => findDownload(d, ep.Id)).filter((e) => !!e);
  const [size, here] = [sizeOf(missing), sizeHere(saved)];
  const free = d.freeBytes > 0 && `${formatBytes(d.freeBytes)} free`;
  const download = async () => {
    does.end();
    sayAfter(...(await startDownloads(missing.map((ep) => ep.Id))));
  };
  const remove = () => {
    void window.marquee.downloads!.remove(saved.map((e) => e.itemId));
    does.end();
    sayAfter(removedLine(saved, HERE));
  };
  return (
    <SelectBar
      bar={{
        one: 'episode',
        chosen: picks.length,
        line: picks.length && !missing.length ? (here > 0 ? `${formatBytes(here)} on ${HERE}` : '') : [size > 0 && formatBytes(size), free].filter(Boolean).join(' · '),
        warn: !!free && size > roomFor(d.freeBytes, d.entries),
        actions: [
          { name: 'Download', of: missing.length, run: () => void download() },
          ...(d.entries.some((e) => e.item?.SeriesId === series) ? [{ name: 'Remove' as const, of: saved.length, run: remove, asks: here > 0 ? `Frees ${formatBytes(here)}` : '' }] : []),
        ],
      }}
      does={does}
      from={from}
    />
  );
}

function SeasonTab({ season, on, onPick }: { season: Item; on: boolean; onPick: () => void }) {
  const { UserData } = useCurrent(season);
  return (
    <button className={on ? 'on' : ''} aria-pressed={on} onClick={onPick}>
      {season.Name}
      {UserData?.Played && <CheckIcon size={12} />}
    </button>
  );
}

/** The rest of an episode's season, with it in its place among them. */
function SameSeason({ episode: { Id, SeriesId, SeasonId, SeasonName } }: { episode: Item }) {
  const { jf } = useApp();
  const refreshKey = useRefreshWhenShown();
  const eps = useAsync(
    () => (SeriesId && SeasonId ? jf.episodes(SeriesId, SeasonId).then((r) => r.Items) : Promise.resolve([])),
    [jf, SeriesId, SeasonId, refreshKey],
  );
  const title = SeasonName ? `More from ${SeasonName}` : 'More Episodes';
  if (eps.error || !SeasonId) return null;
  if (!eps.data) return <SkeletonRow title={title} variant="landscape" />;
  if (eps.data.length < 2) return null;
  return (
    <Row
      title={title}
      items={eps.data}
      variant="landscape"
      now={Id}
      lines={(ep) => ({
        title: [ep.IndexNumber, ep.Name].filter((x) => x != null).join('. '),
        sub: [formatRuntime(ep.RunTimeTicks), remaining(ep)].filter(Boolean).join(' · '),
      })}
    />
  );
}

/** What an episode's line says about its download: "Downloaded", "Downloading 40%". */
function savedLine(e?: DownloadEntry) {
  if (!e || e.state === 'failed') return '';
  if (e.state === 'done') return 'Downloaded';
  if (e.state === 'paused') return 'Download paused';
  if (e.state !== 'downloading') return 'Waiting to download';
  const f = fraction(e);
  return f == null ? 'Downloading' : `Downloading ${Math.floor(f * 100)}%`;
}

/** Drawn again only when something about it changes, or whether it's chosen (undefined until some are being chosen). */
const EpisodeRow = memo(function EpisodeRow({ episode, chosen, does }: { episode: Item; chosen?: boolean; does: Selecting }) {
  const { jf, play, go, openMenu } = useApp();
  const download = useDownload(episode.Id);
  const ep = useCurrent(episode);
  const can = canChoose(ep, download?.state);
  const select = can ? () => does.begin(ep.Id) : undefined;
  const row = useRow<HTMLDivElement>({
    id: ep.Id,
    chosen,
    can,
    does,
    open: (el) => go({ name: 'detail', id: ep.Id }, el.querySelector('.episode-art')),
    menu: (el, at) => {
      const r = el.getBoundingClientRect();
      openMenu(ep, at?.x ?? r.left + 32, at?.y ?? r.top + 32, { select });
    },
  });
  return (
    <div className="episode" aria-label={`${episodeLabel(ep)}, ${ep.Name}`} {...row}>
      <div className="episode-art">
        <Img art={jf.primary(ep, imageWidth(300))} alt={ep.Name} fallback={episodeLabel(ep)} wide />
        <ArtMarks item={ep} onPlay={() => play(ep)} from={{ select }} />
        {can && <PickMark />}
      </div>
      <div className="episode-info">
        <div className="episode-title">
          {ep.IndexNumber != null && <span className="ep-num">{ep.IndexNumber}</span>}
          {ep.Name}
        </div>
        <div className="episode-meta">
          {[
            formatRuntime(ep.RunTimeTicks),
            formatDate(ep.PremiereDate),
            remaining(ep),
            savedLine(download),
          ]
            .filter(Boolean)
            .join(' · ')}
        </div>
        {ep.Overview && <p className="episode-overview">{ep.Overview}</p>}
      </div>
    </div>
  );
});

/** Everyone named once, with every part they had: "Ada Holt", "Director · Mara". */
function castOf(people: Person[]) {
  const by = new Map<string, { person: Person; parts: string[] }>();
  for (const p of people) {
    if (p.Type !== 'Actor' && p.Type !== 'GuestStar' && p.Type !== 'Director') continue;
    const part = p.Type === 'Director' ? 'Director' : p.Role || '';
    const seen = by.get(p.Id);
    if (!seen) by.set(p.Id, { person: p, parts: [part] });
    else if (!seen.parts.includes(part)) seen.parts.push(part);
  }
  return [...by.values()].slice(0, 30).map(({ person, parts }) => ({ person, part: parts.filter(Boolean).join(' · ') }));
}

const initials = (name: string) =>
  name
    .split(/\s+/)
    .map((w) => w[0])
    .join('')
    .slice(0, 2);

function Cast({ people }: { people: Person[] }) {
  const { jf, go } = useApp();
  const arrive = useArrive();
  const cast = useMemo(() => castOf(people), [people]);
  if (!cast.length) return null;
  return (
    <section className={`row ${arrive}`}>
      <RowHead title="Cast & Crew" />
      <Scroller className="people" ids={cast.map((c) => c.person.Id)}>
        {cast.map(({ person: p, part }) => (
          <button
            key={p.Id}
            className="person"
            title={part ? `${p.Name}, ${part}` : p.Name}
            onClick={(e) => go({ name: 'person', id: p.Id, title: p.Name }, e.currentTarget.querySelector('.person-art'))}
          >
            <span className="person-art">
              <Img art={jf.personImage(p, imageWidth(104))} alt="" fallback={initials(p.Name)} />
            </span>
            <span className="person-name">{p.Name}</span>
            <span className="person-role">{part}</span>
          </button>
        ))}
      </Scroller>
    </section>
  );
}

function Similar({ id, quiet }: { id: string; quiet: boolean }) {
  const { jf } = useApp();
  const sim = useAsync(() => jf.similar(id).then((r) => r.Items), [jf, id]);
  if (sim.error) return quiet ? null : <ErrorBox title="Couldn’t load more like this" detail={sim.error} onRetry={sim.reload} />;
  return sim.data ? <Row title="More Like This" items={sim.data} /> : <SkeletonRow title="More Like This" />;
}
