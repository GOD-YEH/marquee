import { useEffect, useMemo, useState } from 'react';
import {
  episodeLabel,
  formatRuntime,
  mediaBadges,
  progressPct,
  remaining,
  TICKS_PER_SECOND,
  type Item,
  type MediaSource,
} from '../api/jellyfin';
import { useApp, useAsync } from '../ctx';
import { pickAudio, pickSub, type TrackMemory } from '../../electron/tracks';
import Img from '../components/Img';
import { onActivateKey } from '../components/Card';
import ErrorBox from '../components/ErrorBox';
import { SkeletonDetail, SkeletonEpisodes } from '../components/Skeleton';
import Row from '../components/Row';
import { CheckIcon, DownloadedIcon, DownloadIcon, HeartIcon, PlayIcon, RestartIcon, StarIcon } from '../components/Icons';
import Empty from '../components/Empty';
import { downloadLine, formatBytes, fraction, isActive, isDownloadable } from '../../electron/downloadRules';
import type { DownloadEntry } from '../../electron/types';
import { findDownload, HAS_DOWNLOADS, HERE, mediaUrl, savedItem, useDownloads } from '../downloads';

export default function Detail({ id, seasonId }: { id: string; seasonId?: string }) {
  const { jf, refreshKey, nameItem } = useApp();
  const [bump, setBump] = useState(0);
  // Without the server, a downloaded title opens with the details saved with it.
  const item = useAsync(
    () =>
      jf.item(id).catch(async (e) => {
        const saved = HAS_DOWNLOADS && e?.status == null ? findDownload(await window.marquee.downloads!.info(), id) : undefined;
        if (!saved) throw e;
        return { ...savedItem(saved), offline: true } as Item & { offline?: boolean };
      }),
    [jf, id, refreshKey, bump],
  );
  const name = item.data?.Type === 'Episode' && item.data.SeriesName ? `${item.data.SeriesName}: ${item.data.Name}` : item.data?.Name;
  useEffect(() => {
    if (name) nameItem(id, name);
  }, [id, name, nameItem]);

  if (item.error)
    return (
      <div className="page">
        <ErrorBox title="Couldn't load this title." detail={item.error} onRetry={item.reload} />
      </div>
    );
  if (!item.data) return <SkeletonDetail />;
  const it = item.data;

  const offline = !!(it as { offline?: boolean }).offline;

  return (
    <div className="detail">
      <Backdrop item={it} offline={offline} />
      <div className="detail-body">
        <Header item={it} onChanged={() => setBump((b) => b + 1)} />
        {it.Type === 'Series' && <Seasons series={it} initialSeason={seasonId} />}
        {!offline && it.People && it.People.length > 0 && <Cast item={it} />}
        {!offline && <Similar item={it} />}
      </div>
    </div>
  );
}

function Backdrop({ item, offline }: { item: Item; offline?: boolean }) {
  const { jf } = useApp();
  const downloads = useDownloads();
  // Without the server, a download's own artwork.
  const saved = offline ? findDownload(downloads, item.Id) : undefined;
  const src = saved ? (saved.art ? mediaUrl(saved, saved.art) : undefined) : jf.backdrop(item, 1920);
  return (
    <div className="detail-bg">
      {src && <div className="detail-bg-img" style={{ backgroundImage: `url("${src}")` }} />}
      <div className="detail-bg-shade" />
    </div>
  );
}

function Header({ item: it, onChanged }: { item: Item; onChanged: () => void }) {
  const { jf, play, go, notify } = useApp();
  const logo = jf.logo(it);
  const isPlayable = it.Type === 'Movie' || it.Type === 'Episode' || it.Type === 'Video' || it.Type === 'MusicVideo';
  const sources = it.MediaSources || [];
  const [srcId, setSrcId] = useState<string | undefined>(sources[0]?.Id);
  const source = sources.find((s) => s.Id === srcId) || sources[0];
  // Episodes start with the tracks chosen earlier in the same show.
  const memory = useAsync(
    () => (it.Type === 'Episode' && it.SeriesId ? window.marquee.tracks.get(it.SeriesId) : Promise.resolve(null)),
    [it.Id, it.SeriesId],
  );
  const tracks = useTracks(source, memory.data);
  const pct = progressPct(it);
  const hasResume = (it.UserData?.PlaybackPositionTicks || 0) > 30 * TICKS_PER_SECOND;

  // For series, "Play" plays next up — show which episode that is.
  const nextUp = useAsync(
    () => (it.Type === 'Series' ? jf.nextUp(1, it.Id).then((r) => r.Items[0]) : Promise.resolve(undefined)),
    [jf, it.Id, it.UserData?.Played],
  );

  const toggleWatched = async () => {
    try {
      await jf.setPlayed(it.Id, !it.UserData?.Played);
      onChanged();
    } catch (e: any) {
      notify(`Couldn't update watched status: ${e?.message || e}`, 'error');
    }
  };
  const toggleFav = async () => {
    try {
      await jf.setFavorite(it.Id, !it.UserData?.IsFavorite);
      onChanged();
    } catch (e: any) {
      notify(`Couldn't update Favorites: ${e?.message || e}`, 'error');
    }
  };

  const opts = { mediaSourceId: source?.Id, audioIndex: tracks.audio, subtitleIndex: tracks.sub, remember: tracks.touched };
  const badges = mediaBadges(source);

  return (
    <div className="detail-head">
      {it.Type === 'Episode' && it.SeriesName && (
        <button className="crumb" onClick={() => go({ name: 'detail', id: it.SeriesId!, seasonId: it.SeasonId })}>
          {it.SeriesName}
        </button>
      )}
      {logo && it.Type !== 'Episode' && !(it as { offline?: boolean }).offline ? (
        <img className="detail-logo" src={logo} alt={it.Name} />
      ) : (
        <h1 className="detail-title">{it.Name}</h1>
      )}
      <div className="meta-line">
        {it.Type === 'Episode' && <span>{episodeLabel(it)}</span>}
        {it.CommunityRating ? (
          <span className="rating">
            <StarIcon /> {it.CommunityRating.toFixed(1)}
          </span>
        ) : null}
        {it.CriticRating ? <span className="critic">{it.CriticRating}% critics</span> : null}
        {it.ProductionYear && <span>{yearSpan(it)}</span>}
        {it.OfficialRating && <span className="pill">{it.OfficialRating}</span>}
        {it.RunTimeTicks && it.Type !== 'Series' ? <span>{formatRuntime(it.RunTimeTicks)}</span> : null}
        {it.Type === 'Series' && it.ChildCount ? <span>{it.ChildCount} Season{it.ChildCount > 1 ? 's' : ''}</span> : null}
        {it.Genres?.slice(0, 3).map((g) => <span key={g}>{g}</span>)}
      </div>
      {badges.length > 0 && (
        <div className="badges">
          {badges.map((b) => (
            <span key={b} className="qbadge">
              {b}
            </span>
          ))}
        </div>
      )}
      {it.Taglines?.[0] && <p className="tagline">{it.Taglines[0]}</p>}
      {it.Overview && <p className="overview">{it.Overview}</p>}

      <div className="btns">
        {isPlayable && hasResume ? (
          <>
            <button className="btn primary" onClick={() => play(it, opts)}>
              <PlayIcon size={18} /> Resume
              <span className="btn-sub">{remaining(it)}</span>
            </button>
            <button className="btn glass" onClick={() => play(it, { ...opts, fromStart: true })}>
              <RestartIcon size={18} /> Start Over
            </button>
          </>
        ) : (
          <button className="btn primary" onClick={() => (it.Type === 'Series' ? play(nextUp.data || it) : play(it, opts))}>
            <PlayIcon size={18} />
            {it.Type === 'Series' && nextUp.data ? `Play ${episodeLabel(nextUp.data)}` : 'Play'}
          </button>
        )}
        <button
          className={`btn glass round ${it.UserData?.Played ? 'on' : ''}`}
          onClick={toggleWatched}
          title={it.UserData?.Played ? 'Mark unwatched' : 'Mark watched'}
          aria-label={it.UserData?.Played ? 'Mark unwatched' : 'Mark watched'}
          aria-pressed={!!it.UserData?.Played}
        >
          <CheckIcon size={18} />
        </button>
        <button
          className={`btn glass round ${it.UserData?.IsFavorite ? 'on fav' : ''}`}
          onClick={toggleFav}
          title={it.UserData?.IsFavorite ? 'Remove from Favorites' : 'Add to Favorites'}
          aria-label={it.UserData?.IsFavorite ? 'Remove from Favorites' : 'Add to Favorites'}
          aria-pressed={!!it.UserData?.IsFavorite}
        >
          <HeartIcon size={18} filled={it.UserData?.IsFavorite} />
        </button>
        {isPlayable && <DownloadButton item={it} sourceId={source?.Id} />}
      </div>
      {isPlayable && <DownloadStatus itemId={it.Id} />}
      {isPlayable && pct > 0 && pct < 100 && (
        <div className="progress wide">
          <div style={{ width: `${pct}%` }} />
        </div>
      )}

      {isPlayable && source && (
        <div className="pickers">
          {sources.length > 1 && (
            <label>
              <span>Version</span>
              <select value={source.Id} onChange={(e) => setSrcId(e.target.value)}>
                {sources.map((s) => (
                  <option key={s.Id} value={s.Id}>
                    {s.Name || s.Container}
                  </option>
                ))}
              </select>
            </label>
          )}
          {tracks.audioList.length > 0 && (
            <label>
              <span>Audio</span>
              <select value={tracks.audio ?? ''} onChange={(e) => tracks.setAudio(Number(e.target.value))}>
                {tracks.audioList.map((a) => (
                  <option key={a.Index} value={a.Index}>
                    {a.DisplayTitle || a.Language || `Track ${a.Index}`}
                  </option>
                ))}
              </select>
            </label>
          )}
          <label>
            <span>Subtitles</span>
            <select value={tracks.sub ?? -1} onChange={(e) => tracks.setSub(Number(e.target.value))}>
              <option value={-1}>Off</option>
              {tracks.subList.map((s) => (
                <option key={s.Index} value={s.Index}>
                  {s.DisplayTitle || s.Language || `Track ${s.Index}`}
                  {s.IsExternal && !/external/i.test(s.DisplayTitle || '') ? ' (external)' : ''}
                </option>
              ))}
            </select>
          </label>
          {source.Size ? <span className="muted file-info">{fileInfo(source)}</span> : null}
        </div>
      )}
    </div>
  );
}

/**
 * Download (desktop app, STANDARDS §11): a round button beside Watched and Favorite. While it
 * downloads a ring fills around it; once done it's lit. Either way it opens Downloads.
 */
function DownloadButton({ item: it, sourceId }: { item: Item; sourceId?: string }) {
  const { go, notify } = useApp();
  const downloads = useDownloads();
  const [starting, setStarting] = useState(false);
  if (!HAS_DOWNLOADS) return null;
  const e = findDownload(downloads, it.Id);
  if (!e && !isDownloadable(it)) return null;
  const going = !!e && isActive(e);
  const f = e ? fraction(e) : undefined;
  const label = !e ? 'Download' : e.state === 'done' ? `Downloaded to ${HERE}` : e.state === 'failed' ? 'Download again' : downloadLine(e);
  const start = async () => {
    setStarting(true);
    const why = await window.marquee.downloads!.start(it.Id, sourceId);
    setStarting(false);
    notify(why ?? `Downloading ${it.Name}`, why ? 'error' : 'info');
  };
  return (
    <button
      className={`btn glass round dl-btn ${e?.state === 'done' ? 'on' : ''}`}
      onClick={!e || e.state === 'failed' ? start : () => go({ name: 'downloads' })}
      disabled={starting}
      title={label}
      aria-label={label}
    >
      {e?.state === 'done' ? <DownloadedIcon size={18} /> : <DownloadIcon size={18} />}
      {going && (
        <svg className="dl-ring" viewBox="0 0 40 40" aria-hidden="true">
          <circle cx="20" cy="20" r="18.5" pathLength={100} strokeDasharray={`${Math.max(2, (f ?? 0) * 100)} 100`} />
        </svg>
      )}
    </button>
  );
}

/** The line under the buttons once a title is downloaded or on its way: "Downloaded to this computer · 2.8 GB". */
function DownloadStatus({ itemId }: { itemId: string }) {
  const downloads = useDownloads();
  const e = HAS_DOWNLOADS ? findDownload(downloads, itemId) : undefined;
  if (!e) return null;
  return (
    <div className={`dl-status ${e.state === 'failed' ? 'warn' : ''}`}>{e.state === 'done' ? `Downloaded to ${HERE} · ${formatBytes(e.total)}` : downloadLine(e)}</div>
  );
}

/** "Download Season" for the episodes not on this computer yet; once they all are, says so. */
function SeasonDownload({ episodes }: { episodes: Item[] }) {
  const { notify } = useApp();
  const downloads = useDownloads();
  const [starting, setStarting] = useState(false);
  if (!HAS_DOWNLOADS) return null;
  const can = episodes.filter(isDownloadable);
  if (!can.length) return null;
  const saved = (ep: Item): DownloadEntry | undefined => findDownload(downloads, ep.Id);
  const missing = can.filter((ep) => !saved(ep) || saved(ep)!.state === 'failed');
  const going = can.filter((ep) => saved(ep) && isActive(saved(ep)!)).length;
  if (!missing.length)
    return (
      <div className="season-download muted small">
        {going ? (going === 1 ? 'Downloading 1 episode' : `Downloading ${going} episodes`) : `This season is on ${HERE}`}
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
    if (why) notify(started > 0 ? `Downloading ${started} episodes. ${why}` : why, 'error');
    else notify(started === 1 ? 'Downloading 1 episode' : `Downloading ${started} episodes`);
  };
  return (
    <div className="season-download">
      <button className="btn glass sm" onClick={start} disabled={starting}>
        <DownloadIcon size={16} /> Download Season
        <span className="btn-sub">{[missing.length === 1 ? '1 episode' : `${missing.length} episodes`, size > 0 && formatBytes(size)].filter(Boolean).join(' · ')}</span>
      </button>
    </div>
  );
}

/** "2019–2023" for a show that has ended in a later year; otherwise the year it started. */
function yearSpan(it: Item) {
  const end = it.Type === 'Series' && it.EndDate ? new Date(it.EndDate).getFullYear() : NaN;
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
  const [audio, setAudio] = useState<number | undefined>(source?.DefaultAudioStreamIndex);
  const [sub, setSub] = useState<number>(source?.DefaultSubtitleStreamIndex ?? -1);
  // Pickers the user changed here. Only those are saved as the show's choice.
  const [touched, setTouched] = useState({ audio: false, sub: false });
  useEffect(() => {
    const streams = source?.MediaStreams || [];
    setAudio(pickAudio(streams, memory?.audio) ?? source?.DefaultAudioStreamIndex ?? audioList[0]?.Index);
    setSub(pickSub(streams, memory?.sub) ?? source?.DefaultSubtitleStreamIndex ?? -1);
    setTouched({ audio: false, sub: false });
  }, [source, audioList, memory]);
  return {
    audioList,
    subList,
    audio,
    sub,
    touched,
    setAudio: (v: number) => {
      setAudio(v);
      setTouched((t) => ({ ...t, audio: true }));
    },
    setSub: (v: number) => {
      setSub(v);
      setTouched((t) => ({ ...t, sub: true }));
    },
  };
}

function Seasons({ series, initialSeason }: { series: Item; initialSeason?: string }) {
  const { jf, refreshKey } = useApp();
  const seasons = useAsync(() => jf.seasons(series.Id).then((r) => r.Items), [jf, series.Id, refreshKey]);
  const [sel, setSel] = useState<string | undefined>(initialSeason);
  const list = seasons.data || [];

  useEffect(() => {
    if (sel || !list.length) return;
    // Default to the first season with unwatched episodes (skip Specials).
    const regular = list.filter((s) => s.IndexNumber !== 0);
    const pick = regular.find((s) => !s.UserData?.Played) || regular[0] || list[0];
    setSel(pick.Id);
  }, [list, sel]);

  if (seasons.error) return <ErrorBox title="Couldn't load the seasons." detail={seasons.error} onRetry={seasons.reload} />;
  if (!list.length) return null;
  return (
    <section className="seasons">
      <div className="season-tabs">
        {list.map((s) => (
          <button key={s.Id} className={s.Id === sel ? 'active' : ''} aria-pressed={s.Id === sel} onClick={() => setSel(s.Id)}>
            {s.Name}
            {s.UserData?.Played && <CheckIcon size={12} />}
          </button>
        ))}
      </div>
      {/* Keyed by season, so another season starts from its own loading state instead of showing the last one's episodes. */}
      {sel && <Episodes key={sel} seriesId={series.Id} seasonId={sel} />}
    </section>
  );
}

function Episodes({ seriesId, seasonId }: { seriesId: string; seasonId: string }) {
  const { jf, refreshKey } = useApp();
  const eps = useAsync(() => jf.episodes(seriesId, seasonId).then((r) => r.Items), [jf, seriesId, seasonId, refreshKey]);
  return (
    <div className="episodes">
      {eps.loading && !eps.data && <SkeletonEpisodes />}
      {eps.error && <ErrorBox title="Couldn't load the episodes." detail={eps.error} onRetry={eps.reload} />}
      {eps.data && eps.data.length === 0 && <Empty title="No episodes yet" text="Episodes added to this season on the server show up here." />}
      {eps.data && <SeasonDownload episodes={eps.data} />}
      {eps.data?.map((ep) => <EpisodeRow key={ep.Id} ep={ep} />)}
    </div>
  );
}

function EpisodeRow({ ep }: { ep: Item }) {
  const { jf, play, go } = useApp();
  const downloads = useDownloads();
  const pct = progressPct(ep);
  const saved = HAS_DOWNLOADS ? findDownload(downloads, ep.Id) : undefined;
  const savedText = !saved
    ? ''
    : saved.state === 'done'
      ? 'Downloaded'
      : saved.state === 'downloading'
        ? fraction(saved) != null
          ? `Downloading ${Math.floor(fraction(saved)! * 100)}%`
          : 'Downloading'
        : saved.state === 'failed'
          ? ''
          : 'Waiting to download';
  const open = () => go({ name: 'detail', id: ep.Id });
  return (
    <div className="episode" role="button" tabIndex={0} aria-label={`${episodeLabel(ep)}, ${ep.Name}`} onClick={open} onKeyDown={onActivateKey(open)}>
      <div className="episode-art">
        <Img src={jf.image(ep.Id, 'Primary', ep.ImageTags?.Primary, { maxWidth: 480 })} alt={ep.Name} fallback={episodeLabel(ep)} />
        {ep.UserData?.Played && (
          <span className="badge-check">
            <CheckIcon size={14} />
          </span>
        )}
        {pct > 0 && pct < 100 && (
          <div className="progress">
            <div style={{ width: `${pct}%` }} />
          </div>
        )}
        <div className="card-hover">
          <button
            className="card-play"
            onClick={(e) => {
              e.stopPropagation();
              play(ep);
            }}
            title="Play"
            aria-label={`Play ${ep.Name}`}
            tabIndex={-1}
          >
            <PlayIcon size={22} />
          </button>
        </div>
      </div>
      <div className="episode-info">
        <div className="episode-title">
          <span className="ep-num">{ep.IndexNumber ?? ''}</span>
          {ep.Name}
        </div>
        <div className="episode-meta muted small">
          {[formatRuntime(ep.RunTimeTicks), ep.PremiereDate ? new Date(ep.PremiereDate).toLocaleDateString() : '', pct > 0 && pct < 100 ? remaining(ep) : '', savedText]
            .filter(Boolean)
            .join(' · ')}
        </div>
        {ep.Overview && <p className="episode-overview">{ep.Overview}</p>}
      </div>
    </div>
  );
}

function Cast({ item }: { item: Item }) {
  const { jf, go } = useApp();
  const people = (item.People || []).filter((p) => p.Type === 'Actor' || p.Type === 'Director').slice(0, 24);
  if (!people.length) return null;
  return (
    <section className="row">
      <div className="row-head">
        <h2>Cast &amp; Crew</h2>
      </div>
      <div className="row-scroll people">
        {people.map((p) => (
          <button key={p.Id + (p.Role || '')} className="person" onClick={() => go({ name: 'person', id: p.Id, title: p.Name })}>
            <Img src={jf.personImage(p)} alt={p.Name} fallback={p.Name.split(' ').map((w) => w[0]).join('').slice(0, 2)} />
            <div className="person-name">{p.Name}</div>
            <div className="person-role">{p.Type === 'Director' ? 'Director' : p.Role}</div>
          </button>
        ))}
      </div>
    </section>
  );
}

function Similar({ item }: { item: Item }) {
  const { jf } = useApp();
  const sim = useAsync(
    () => (item.Type === 'Movie' || item.Type === 'Series' ? jf.similar(item.Id).then((r) => r.Items) : Promise.resolve([] as Item[])),
    [jf, item.Id],
  );
  return <Row title="More Like This" items={sim.data || []} />;
}
