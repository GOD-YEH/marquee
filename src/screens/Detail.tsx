import { useEffect, useMemo, useRef, useState } from 'react';
import {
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
import { pickAudio, pickSub, type TrackMemory } from '../../electron/tracks';
import Img from '../components/Img';
import Logo from '../components/Logo';
import { ArtMarks, imageWidth, onActivateKey } from '../components/Card';
import ErrorBox from '../components/ErrorBox';
import { SkeletonDetail, SkeletonEpisodes, SkeletonPeople, SkeletonRow } from '../components/Skeleton';
import Row, { Scroller } from '../components/Row';
import { CheckIcon, DownloadedIcon, DownloadIcon, HeartIcon, PlayIcon, RestartIcon, StarIcon } from '../components/Icons';
import Empty from '../components/Empty';
import { downloadLine, formatBytes, fraction, isActive, isComing, isDownloadable, needsHelp } from '../../electron/downloadRules';
import type { DownloadEntry, DownloadState } from '../../electron/types';
import { findDownload, HAS_DOWNLOADS, HERE, mediaUrl, savedItem, useDownload, useDownloads } from '../downloads';
import { useMarks } from '../marks';
import { Glide, reducedMotion, useSwap } from '../motion';
import { isMenuKey, useMenuPress } from '../press';
import { known, useCurrent } from '../titles';
import { notify } from '../toast';

/** A title opened from its download, without the server. */
type Saved = Item & { offline?: boolean };

const isVideo = (it: Item) => it.Type === 'Movie' || it.Type === 'Episode' || it.Type === 'Video' || it.Type === 'MusicVideo';
const inProgress = (it: Item) => !!carryOn(it);

/**
 * A title's page. It opens at once with what the list it was opened from knew (its name, facts and
 * overview, ready to play), and the rest (tracks, cast, file details) fills in where it belongs.
 */
export default function Detail({ id, seasonId }: { id: string; seasonId?: string }) {
  const { jf } = useApp();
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
        <ErrorBox title="Couldn’t load this title." detail={item.error} onRetry={item.reload} />
      </div>
    );
  if (!it) return <SkeletonDetail />;

  const whole = before.whole || it !== before.item;
  return (
    <div className="detail">
      <Backdrop item={it} />
      <div className="detail-body">
        <Header item={it} whole={whole} />
        {!whole && item.failed && <ErrorBox title="Couldn’t load everything about this title." detail={item.failed} onRetry={item.reload} />}
        {it.Type === 'Series' && <Seasons series={it} initialSeason={seasonId} />}
        {!it.offline && (whole ? <Cast people={it.People ?? []} /> : item.loading && <SkeletonPeople />)}
        {!it.offline && (it.Type === 'Movie' || it.Type === 'Series') && <Similar id={it.Id} />}
      </div>
    </div>
  );
}

function Backdrop({ item }: { item: Saved }) {
  const { jf } = useApp();
  const download = useDownload(item.Id);
  // Without the server, a download's own artwork.
  const saved = item.offline ? download : undefined;
  const wide = saved ? saved.art && { src: mediaUrl(saved, saved.art) } : jf.backdrop(item);
  // A home video or a title without a backdrop: its own picture, softened to sit behind text.
  const art = wide || (item.offline ? undefined : jf.landscape(item, 640));
  return (
    <div className="detail-bg" data-art-target aria-hidden="true">
      {art && <Img art={art} alt="" fallback="" wide className={wide ? '' : 'soft'} />}
      <div className="detail-bg-shade" />
    </div>
  );
}

function Header({ item, whole }: { item: Saved; whole: boolean }) {
  const { jf, play, go } = useApp();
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
  const pct = progressPct(it);
  const resume = video && inProgress(it);

  // For a show, Play plays the episode it's up to, and says which.
  const refreshKey = useRefreshWhenShown();
  const next = useAsync(() => (it.Type === 'Series' ? jf.nextEpisode(it.Id) : Promise.resolve(undefined)), [jf, it.Id, refreshKey, it.UserData?.Played]).data;
  const going = !!next && inProgress(next);

  const opts = { mediaSourceId: source?.Id, audioIndex: tracks.audio, subtitleIndex: tracks.sub, remember: tracks.touched };
  const badges = mediaBadges(source);
  // Room for what's still on its way, so nothing moves when it comes.
  const waits = video && !whole;

  return (
    <div className="detail-head">
      {it.Type === 'Episode' && it.SeriesName && (
        <button className="crumb" onClick={() => go({ name: 'detail', id: it.SeriesId!, seasonId: it.SeasonId })}>
          {it.SeriesName}
        </button>
      )}
      <Logo src={it.Type === 'Episode' || it.offline ? undefined : jf.logo(it)} name={it.Name} className="detail-title" />
      <div className="meta-line">
        {it.Type === 'Episode' && <span>{episodeLabel(it)}</span>}
        {it.CommunityRating ? (
          <span className="rating">
            <StarIcon /> {it.CommunityRating.toFixed(1)}
          </span>
        ) : null}
        {it.CriticRating ? <span className="critic">{it.CriticRating}% critics</span> : null}
        {it.Type === 'Episode' && it.PremiereDate ? <span>{formatDate(it.PremiereDate)}</span> : it.ProductionYear && <span>{yearSpan(it)}</span>}
        {it.OfficialRating && <span className="pill">{it.OfficialRating}</span>}
        {it.RunTimeTicks && it.Type !== 'Series' ? <span>{formatRuntime(it.RunTimeTicks)}</span> : null}
        {it.Type === 'Series' && it.ChildCount ? <span>{it.ChildCount === 1 ? '1 Season' : `${it.ChildCount} Seasons`}</span> : null}
        {it.Genres?.slice(0, 3).map((g) => <span key={g}>{g}</span>)}
      </div>
      {(badges.length > 0 || waits) && (
        <div className="badges">
          {badges.map((b) => (
            <span key={b} className="qbadge">
              {b}
            </span>
          ))}
          {waits && !badges.length && [40, 44, 56].map((w) => <span key={w} className="qbadge skel" style={{ width: w }} />)}
        </div>
      )}
      {it.Taglines?.[0] && <p className="tagline">{it.Taglines[0]}</p>}
      {it.Overview && <p className="overview">{it.Overview}</p>}

      <div className="btns">
        {it.Type === 'Series' ? (
          <button className="btn primary" onClick={() => play(next || it)}>
            <PlayIcon size={18} /> {next ? `${going ? 'Resume' : 'Play'} ${episodeLabel(next)}` : 'Play'}
            {going && <span className="btn-sub">{remaining(next)}</span>}
          </button>
        ) : (
          <button className="btn primary" onClick={() => play(it, opts)}>
            <PlayIcon size={18} /> {resume ? 'Resume' : 'Play'}
            {resume && <span className="btn-sub">{remaining(it)}</span>}
          </button>
        )}
        {resume && (
          <button className="btn glass" onClick={() => play(it, { ...opts, fromStart: true })}>
            <RestartIcon size={18} /> Start Over
          </button>
        )}
        <Marks item={it} />
        {video && <DownloadButton item={it} sourceId={source?.Id} />}
      </div>
      {video && <DownloadStatus itemId={it.Id} />}
      {video && pct > 0 && pct < 100 && (
        <div className="progress wide">
          <div style={{ width: `${pct}%` }} />
        </div>
      )}

      {video && (source || waits) && (
        <div className="pickers">
          {sources.length > 1 && (
            <label>
              <span>Version</span>
              <select value={source!.Id} onChange={(e) => setSrcId(e.target.value)}>
                {sources.map((s) => (
                  <option key={s.Id} value={s.Id}>
                    {s.Name || s.Container}
                  </option>
                ))}
              </select>
            </label>
          )}
          {(tracks.audioList.length > 0 || !source) && (
            <label>
              <span>Audio</span>
              {source ? (
                <select value={tracks.audio ?? ''} onChange={(e) => tracks.setAudio(Number(e.target.value))}>
                  {tracks.audioList.map((a, i) => (
                    <option key={a.Index} value={a.Index}>
                      {trackLine(streamTrack(a), i + 1)}
                    </option>
                  ))}
                </select>
              ) : (
                <div className="skel skel-field" />
              )}
            </label>
          )}
          <label>
            <span>Subtitles</span>
            {source ? (
              <select value={tracks.sub ?? -1} onChange={(e) => tracks.setSub(Number(e.target.value))}>
                <option value={-1}>Off</option>
                {tracks.subList.map((s, i) => (
                  <option key={s.Index} value={s.Index}>
                    {trackLine(streamTrack(s), i + 1)}
                  </option>
                ))}
              </select>
            ) : (
              <div className="skel skel-field" />
            )}
          </label>
          {source?.Size ? <span className="muted file-info">{fileInfo(source)}</span> : null}
        </div>
      )}
    </div>
  );
}

/** Watched and Favorite, as round buttons that answer at once. */
function Marks({ item }: { item: Item }) {
  const { played, favorite, togglePlayed, toggleFavorite } = useMarks(item);
  // The icon pops when it's switched on here, not when the page opens with it on.
  const [popped, setPopped] = useState('');
  const watch = played ? 'Mark as Unwatched' : 'Mark as Watched';
  const heart = favorite ? 'Remove from Favorites' : 'Add to Favorites';
  return (
    <>
      <button
        className={`btn glass round ${played ? 'on' : ''} ${popped === 'played' && played ? 'pop' : ''}`}
        onAnimationEnd={() => setPopped('')}
        onClick={() => {
          setPopped('played');
          void togglePlayed();
        }}
        title={watch}
        aria-label={watch}
        aria-pressed={played}
      >
        <CheckIcon size={18} />
      </button>
      <button
        className={`btn glass round ${favorite ? 'on fav' : ''} ${popped === 'favorite' && favorite ? 'pop' : ''}`}
        onAnimationEnd={() => setPopped('')}
        onClick={() => {
          setPopped('favorite');
          void toggleFavorite();
        }}
        title={heart}
        aria-label={heart}
        aria-pressed={favorite}
      >
        <HeartIcon size={18} filled={favorite} />
      </button>
    </>
  );
}

/**
 * Download (desktop app, STANDARDS §11): a round button beside Watched and Favorite. While it
 * downloads a ring fills around it; once done it's lit. Either way it opens Downloads.
 */
function DownloadButton({ item: it, sourceId }: { item: Item; sourceId?: string }) {
  const { place } = useApp();
  const e = useDownload(it.Id);
  const [starting, setStarting] = useState(false);
  if (!HAS_DOWNLOADS || (!e && !isDownloadable(it))) return null;
  const f = e ? fraction(e) : undefined;
  const label = !e ? 'Download' : e.state === 'done' ? `Downloaded to ${HERE}` : e.state === 'failed' ? 'Try the Download Again' : downloadLine(e);
  const start = async () => {
    setStarting(true);
    const why = await window.marquee.downloads!.start(it.Id, sourceId);
    setStarting(false);
    notify(why ?? `Downloading ${it.Name}`, why ? 'error' : 'info');
  };
  return (
    <button
      className={`btn glass round dl-btn ${e?.state === 'done' ? 'on' : ''}`}
      onClick={!e || e.state === 'failed' ? start : () => place({ name: 'downloads' })}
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
      {e.state === 'done' && !e.away ? `Downloaded to ${HERE} · ${formatBytes(e.total)}` : downloadLine(e, perSecond)}
    </div>
  );
}

const episodesLabel = (n: number) => (n === 1 ? '1 episode' : `${n} episodes`);

/** "Download Season" for the episodes not on this computer yet; once they all are, says so. */
function SeasonDownload({ episodes }: { episodes: Item[] }) {
  const can = episodes.filter(isDownloadable);
  // As one piece of text, which stays the same while only how far they are changes.
  const states = useDownloads((d) => can.map((ep) => findDownload(d, ep.Id)?.state ?? 'none').join()).split(',') as (DownloadState | 'none')[];
  const [starting, setStarting] = useState(false);
  if (!HAS_DOWNLOADS || !can.length) return null;
  const missing = can.filter((_, i) => states[i] === 'none' || states[i] === 'failed');
  const going = states.filter((state) => state !== 'none' && isActive({ state })).length;
  const paused = states.filter((state) => state === 'paused').length;
  if (!missing.length)
    return (
      <div className="season-download muted small">
        {going ? `Downloading ${episodesLabel(going)}` : paused ? `${episodesLabel(paused)} paused` : `This season is on ${HERE}`}
      </div>
    );
  const size = missing.reduce((n, ep) => n + (ep.MediaSources?.[0]?.Size || 0), 0);
  const start = async () => {
    setStarting(true);
    let started = 0;
    let why: string | null = null;
    for (const ep of missing) {
      const r = await window.marquee.downloads!.start(ep.Id);
      if (r == null) started++;
      else why ??= r;
    }
    setStarting(false);
    if (why) notify(started > 0 ? `Downloading ${episodesLabel(started)}. ${why}` : why, 'error');
    else notify(`Downloading ${episodesLabel(started)}`);
  };
  return (
    <div className="season-download">
      <button className="btn glass sm" onClick={start} disabled={starting}>
        <DownloadIcon size={16} /> Download Season
        <span className="btn-sub">{[episodesLabel(missing.length), size > 0 && formatBytes(size)].filter(Boolean).join(' · ')}</span>
      </button>
    </div>
  );
}

/** "2019–2023" for a show that has ended in a later year; otherwise the year it started. */
function yearSpan(it: Item) {
  const end = it.Type === 'Series' && it.EndDate ? yearOf(it.EndDate) : NaN;
  return end > (it.ProductionYear ?? end) ? `${it.ProductionYear}–${end}` : String(it.ProductionYear);
}

function fileInfo(s: MediaSource) {
  const gb = s.Size ? `${(s.Size / 1e9).toFixed(s.Size > 1e10 ? 0 : 1)} GB` : '';
  const mbps = s.Bitrate ? `${(s.Bitrate / 1e6).toFixed(1)} Mbps` : '';
  return [s.Container?.toUpperCase(), gb, mbps].filter(Boolean).join(' · ');
}

function useTracks(source?: MediaSource, memory?: TrackMemory | null) {
  const audioList = useMemo(() => (source?.MediaStreams || []).filter((s) => s.Type === 'Audio'), [source]);
  const subList = useMemo(() => (source?.MediaStreams || []).filter((s) => s.Type === 'Subtitle'), [source]);
  // Only what's chosen here is kept as the show's choice. Until then it's the show's, or the file's own default.
  const [mine, setMine] = useState<{ source?: string; audio?: number; sub?: number }>({});
  const here = mine.source === source?.Id ? mine : {};
  const streams = source?.MediaStreams || [];
  const audio = here.audio ?? pickAudio(streams, memory?.audio) ?? source?.DefaultAudioStreamIndex ?? audioList[0]?.Index;
  const sub = here.sub ?? pickSub(streams, memory?.sub) ?? source?.DefaultSubtitleStreamIndex ?? -1;
  return {
    audioList,
    subList,
    // Not known until the title's details are here: then the player goes by the same rules itself.
    audio: source && audio,
    sub: source && sub,
    touched: { audio: here.audio !== undefined, sub: here.sub !== undefined },
    setAudio: (v: number) => setMine({ ...here, source: source?.Id, audio: v }),
    setSub: (v: number) => setMine({ ...here, source: source?.Id, sub: v }),
  };
}

function Seasons({ series, initialSeason }: { series: Item; initialSeason?: string }) {
  const { jf } = useApp();
  const refreshKey = useRefreshWhenShown();
  const seasons = useAsync(() => jf.seasons(series.Id).then((r) => r.Items), [jf, series.Id, refreshKey]);
  const [chosen, setChosen] = useState<string | undefined>(initialSeason);
  const tabs = useRef<HTMLDivElement>(null);
  const list = seasons.data ?? [];
  // To start with, the first season with something left to watch (Specials only when that's all there is).
  const regular = list.filter((s) => s.IndexNumber !== 0);
  const [start, setStart] = useState<string>();
  if (!start && list.length) setStart((regular.find((s) => !s.UserData?.Played) || regular[0] || list[0]).Id);
  const sel = list.some((s) => s.Id === chosen) ? chosen : start;

  // Many seasons: keep the chosen one in sight.
  const placed = useRef(false);
  useEffect(() => {
    const row = tabs.current;
    const el = row?.querySelector<HTMLElement>('.on');
    if (!row || !el) return;
    row.scrollTo({ left: el.offsetLeft - (row.clientWidth - el.offsetWidth) / 2, behavior: placed.current && !reducedMotion() ? 'smooth' : 'auto' });
    placed.current = true;
  }, [sel, list.length]);

  if (seasons.error) return <ErrorBox title="Couldn’t load the seasons." detail={seasons.error} onRetry={seasons.reload} />;
  if (!seasons.data)
    return (
      <section className="seasons" aria-hidden="true">
        <div className="season-tabs">
          <div className="skel skel-tab" />
          <div className="skel skel-tab" />
        </div>
        <div className="episodes">
          <SkeletonEpisodes />
        </div>
      </section>
    );
  if (!sel) return <Empty title="No episodes yet" text="Episodes added to this show on the server show up here." />;
  return (
    <section className="seasons">
      <div className="season-tabs" ref={tabs}>
        <Glide on={sel} className="tab-glide" />
        {list.map((s) => (
          <SeasonTab key={s.Id} season={s} on={s.Id === sel} onPick={() => setChosen(s.Id)} />
        ))}
      </div>
      <Episodes seriesId={series.Id} seasonId={sel} />
    </section>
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

function Episodes({ seriesId, seasonId }: { seriesId: string; seasonId: string }) {
  const { jf } = useApp();
  const refreshKey = useRefreshWhenShown();
  /** The seasons looked at so far, so going back to one shows it at once. */
  const had = useRef(new Map<string, Item[]>());
  const eps = useAsync(
    () =>
      jf.episodes(seriesId, seasonId).then((r) => {
        had.current.set(seasonId, r.Items);
        return { season: seasonId, items: r.Items };
      }),
    [jf, seriesId, seasonId, refreshKey],
  );
  // While another season is on its way, the one you came from stays, dimmed.
  const mine = eps.data?.season === seasonId ? eps.data.items : had.current.get(seasonId);
  const items = mine ?? eps.data?.items;
  const failed = !mine && !eps.loading ? eps.failed : undefined;
  const list = useRef<HTMLDivElement>(null);
  useSwap(list, items && (mine ? seasonId : eps.data?.season));
  if (failed) return <ErrorBox title="Couldn’t load the episodes." detail={failed} onRetry={eps.reload} />;
  if (!items)
    return (
      <div className="episodes">
        <SkeletonEpisodes />
      </div>
    );
  return (
    <div ref={list} className={`episodes waits ${mine ? '' : 'stale'}`}>
      {!items.length && <Empty title="No episodes yet" text="Episodes added to this season on the server show up here." />}
      <SeasonDownload episodes={items} />
      {items.map((ep) => (
        <EpisodeRow key={ep.Id} episode={ep} />
      ))}
    </div>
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

function EpisodeRow({ episode }: { episode: Item }) {
  const { jf, play, go, openMenu } = useApp();
  const download = useDownload(episode.Id);
  const ep = useCurrent(episode);
  const pct = progressPct(ep);
  const open = (el: HTMLElement) => go({ name: 'detail', id: ep.Id }, el.querySelector('.episode-art'));
  const press = useMenuPress((x, y) => openMenu(ep, x, y));
  return (
    <div
      className="episode"
      role="button"
      tabIndex={0}
      aria-label={`${episodeLabel(ep)}, ${ep.Name}`}
      aria-haspopup="menu"
      onClick={(e) => open(e.currentTarget)}
      onKeyDown={(e) => {
        const el = e.currentTarget;
        if (isMenuKey(e)) {
          e.preventDefault();
          const r = el.getBoundingClientRect();
          openMenu(ep, r.left + 32, r.top + 32);
        } else onActivateKey(() => open(el))(e);
      }}
      {...press}
    >
      <div className="episode-art">
        <Img art={jf.primary(ep, imageWidth(300))} alt={ep.Name} fallback={episodeLabel(ep)} wide />
        <ArtMarks item={ep} onPlay={() => play(ep)} />
      </div>
      <div className="episode-info">
        <div className="episode-title">
          {ep.IndexNumber != null && <span className="ep-num">{ep.IndexNumber}</span>}
          {ep.Name}
        </div>
        <div className="episode-meta muted small">
          {[
            formatRuntime(ep.RunTimeTicks),
            formatDate(ep.PremiereDate),
            pct > 0 && pct < 100 ? remaining(ep) : '',
            savedLine(download),
          ]
            .filter(Boolean)
            .join(' · ')}
        </div>
        {ep.Overview && <p className="episode-overview">{ep.Overview}</p>}
      </div>
    </div>
  );
}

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
      <div className="row-head">
        <h2>Cast &amp; Crew</h2>
      </div>
      <Scroller className="people" count={cast.length}>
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

function Similar({ id }: { id: string }) {
  const { jf } = useApp();
  const sim = useAsync(() => jf.similar(id).then((r) => r.Items), [jf, id]);
  if (sim.error) return <ErrorBox title="Couldn’t load more like this." detail={sim.error} onRetry={sim.reload} />;
  return sim.data ? <Row title="More Like This" items={sim.data} /> : <SkeletonRow title="More Like This" />;
}
