// Minimal typed Jellyfin REST client used by the renderer.
import type { Session } from '../../electron/types';
import { fetchJson } from '../../electron/http';

export type { Session };

export interface UserData {
  PlaybackPositionTicks?: number;
  PlayedPercentage?: number;
  Played?: boolean;
  IsFavorite?: boolean;
  UnplayedItemCount?: number;
}

export interface MediaStream {
  Index: number;
  Type: 'Video' | 'Audio' | 'Subtitle' | string;
  Codec?: string;
  Language?: string;
  DisplayTitle?: string;
  Title?: string;
  IsExternal?: boolean;
  IsDefault?: boolean;
  IsForced?: boolean;
  Width?: number;
  Height?: number;
  VideoRange?: string;
  VideoRangeType?: string;
  Channels?: number;
  ChannelLayout?: string;
  Profile?: string;
}

export interface MediaSource {
  Id: string;
  Name?: string;
  Container?: string;
  Size?: number;
  Bitrate?: number;
  MediaStreams?: MediaStream[];
  DefaultAudioStreamIndex?: number;
  DefaultSubtitleStreamIndex?: number;
  /** A link to somewhere else (a stream URL), not a file on the server: can't be downloaded. */
  IsRemote?: boolean;
}

export interface Person {
  Id: string;
  Name: string;
  Role?: string;
  Type?: string;
  PrimaryImageTag?: string;
}

export interface Item {
  Id: string;
  Name: string;
  Type: string;
  CollectionType?: string;
  Overview?: string;
  Taglines?: string[];
  ProductionYear?: number;
  PremiereDate?: string;
  OfficialRating?: string;
  CommunityRating?: number;
  CriticRating?: number;
  RunTimeTicks?: number;
  Genres?: string[];
  Studios?: { Name: string }[];
  People?: Person[];
  ImageTags?: Record<string, string>;
  BackdropImageTags?: string[];
  ParentBackdropItemId?: string;
  ParentBackdropImageTags?: string[];
  ParentThumbItemId?: string;
  ParentThumbImageTag?: string;
  ParentLogoItemId?: string;
  ParentLogoImageTag?: string;
  SeriesId?: string;
  SeriesName?: string;
  SeriesPrimaryImageTag?: string;
  SeasonId?: string;
  SeasonName?: string;
  IndexNumber?: number;
  ParentIndexNumber?: number;
  ChildCount?: number;
  UserData?: UserData;
  MediaSources?: MediaSource[];
  PrimaryImageAspectRatio?: number;
  Status?: string;
  EndDate?: string;
  /** false when the server doesn't allow this account to download it. */
  CanDownload?: boolean;
}

export interface ItemsResult {
  Items: Item[];
  TotalRecordCount: number;
}

export const APP_VERSION = __APP_VERSION__;
export const TICKS_PER_SECOND = 10_000_000;

export const ITEM_FIELDS = [
  'Overview',
  'PrimaryImageAspectRatio',
  'Genres',
  'Taglines',
  'Studios',
  'ChildCount',
  'MediaSources',
  'MediaStreams',
  'People',
  'ParentId',
  'CanDownload',
].join(',');

const LIST_FIELDS = 'Overview,PrimaryImageAspectRatio,ChildCount,Genres';

export function normalizeServer(input: string) {
  let s = input.trim().replace(/\/+$/, '');
  if (!/^https?:\/\//i.test(s)) s = `http://${s}`;
  return s;
}

let deviceIdCache = '';
export function setDeviceId(id: string) {
  deviceIdCache = id;
}

/** How this device shows in the server's dashboard (Devices, Activity). The web app names the browser. */
let deviceName = 'Windows';
export function setDeviceName(name: string) {
  deviceName = name.replace(/"/g, '');
}

export function authHeader(token?: string) {
  let h = `MediaBrowser Client="Marquee", Device="${deviceName}", DeviceId="${deviceIdCache}", Version="${APP_VERSION}"`;
  if (token) h += `, Token="${token}"`;
  return h;
}

async function request<T>(server: string, path: string, token?: string, init: RequestInit = {}): Promise<T> {
  return fetchJson<T>(
    server + path,
    { ...init, headers: { Authorization: authHeader(token), 'Content-Type': 'application/json', ...(init.headers || {}) } },
    (status) => (status === 401 && token ? 'You were signed out by the server.' : `Server returned HTTP ${status}`),
  );
}

export async function publicInfo(server: string) {
  return request<{ ServerName: string; Version: string; Id: string }>(server, '/System/Info/Public');
}

type AuthResult = { AccessToken: string; User: { Id: string; Name: string } };

export async function login(server: string, username: string, password: string): Promise<Session> {
  try {
    const r = await request<AuthResult>(server, '/Users/AuthenticateByName', undefined, {
      method: 'POST',
      body: JSON.stringify({ Username: username, Pw: password }),
    });
    return { server, token: r.AccessToken, userId: r.User.Id, userName: r.User.Name };
  } catch (e: any) {
    if (e?.status === 401) throw Object.assign(new Error('Invalid username or password'), { status: 401 });
    throw e;
  }
}

// ---- Quick Connect: sign in by approving a 6-digit code in another Jellyfin app.

export async function quickConnectEnabled(server: string) {
  try {
    return (await request<boolean>(server, '/QuickConnect/Enabled')) === true;
  } catch {
    return false;
  }
}

export async function quickConnectStart(server: string) {
  type Started = { Secret: string; Code: string };
  try {
    return await request<Started>(server, '/QuickConnect/Initiate', undefined, { method: 'POST' });
  } catch (e: any) {
    // Servers before 10.9 used GET here.
    if (e?.status === 405) return request<Started>(server, '/QuickConnect/Initiate');
    throw e;
  }
}

/** True once the code has been approved. Fails with status 404 when the code has expired. */
export async function quickConnectApproved(server: string, secret: string) {
  const r = await request<{ Authenticated: boolean }>(server, `/QuickConnect/Connect${qs({ secret })}`);
  return r?.Authenticated === true;
}

export async function quickConnectLogin(server: string, secret: string): Promise<Session> {
  const r = await request<AuthResult>(server, '/Users/AuthenticateWithQuickConnect', undefined, {
    method: 'POST',
    body: JSON.stringify({ Secret: secret }),
  });
  return { server, token: r.AccessToken, userId: r.User.Id, userName: r.User.Name };
}

function qs(params: Record<string, string | number | boolean | undefined>) {
  const p = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) if (v !== undefined && v !== '') p.set(k, String(v));
  const s = p.toString();
  return s ? `?${s}` : '';
}

export class Jellyfin {
  /** `onUnauthorized` runs when the server rejects the token (sign-in expired or revoked). */
  constructor(
    public s: Session,
    private onUnauthorized?: () => void,
  ) {}

  private call<T>(path: string, init?: RequestInit) {
    return request<T>(this.s.server, path, this.s.token, init).catch((e) => {
      if (e?.status === 401) this.onUnauthorized?.();
      throw e;
    });
  }

  get<T>(path: string, params: Record<string, string | number | boolean | undefined> = {}) {
    return this.call<T>(path + qs(params));
  }

  post<T>(path: string, body?: unknown) {
    return this.call<T>(path, { method: 'POST', body: body ? JSON.stringify(body) : undefined });
  }

  del<T>(path: string) {
    return this.call<T>(path, { method: 'DELETE' });
  }

  logout() {
    // Not this.post: signing out with a token that's already invalid isn't an "expired" event.
    return request(this.s.server, '/Sessions/Logout', this.s.token, { method: 'POST' }).catch(() => undefined);
  }

  views() {
    return this.get<ItemsResult>('/UserViews', { userId: this.s.userId });
  }

  resume(limit = 16) {
    return this.get<ItemsResult>('/UserItems/Resume', {
      userId: this.s.userId,
      limit,
      fields: LIST_FIELDS,
      mediaTypes: 'Video',
      enableImageTypes: 'Primary,Backdrop,Thumb,Logo',
    });
  }

  nextUp(limit = 16, seriesId?: string) {
    return this.get<ItemsResult>('/Shows/NextUp', {
      userId: this.s.userId,
      limit,
      seriesId,
      fields: LIST_FIELDS,
      enableResumable: false,
      disableFirstEpisode: false,
    });
  }

  latest(parentId: string, limit = 20) {
    return this.get<Item[]>('/Items/Latest', {
      userId: this.s.userId,
      parentId,
      limit,
      fields: LIST_FIELDS,
      groupItems: true,
    });
  }

  items(params: Record<string, string | number | boolean | undefined>) {
    return this.get<ItemsResult>('/Items', { userId: this.s.userId, fields: LIST_FIELDS, ...params });
  }

  item(id: string) {
    return this.get<Item>(`/Items/${id}`, { userId: this.s.userId, fields: ITEM_FIELDS });
  }

  seasons(seriesId: string) {
    return this.get<ItemsResult>(`/Shows/${seriesId}/Seasons`, { userId: this.s.userId, fields: LIST_FIELDS });
  }

  episodes(seriesId: string, seasonId: string) {
    return this.get<ItemsResult>(`/Shows/${seriesId}/Episodes`, {
      userId: this.s.userId,
      seasonId,
      fields: `${LIST_FIELDS},MediaSources,CanDownload`,
    });
  }

  similar(id: string, limit = 12) {
    return this.get<ItemsResult>(`/Items/${id}/Similar`, { userId: this.s.userId, limit, fields: LIST_FIELDS });
  }

  search(term: string, limit = 40) {
    return this.items({
      searchTerm: term,
      recursive: true,
      limit,
      includeItemTypes: 'Movie,Series,Episode,BoxSet',
    });
  }

  /** Everything the user has hearted (people come from favoritePeople). */
  favorites() {
    return this.items({
      recursive: true,
      isFavorite: true,
      includeItemTypes: 'Movie,Series,Episode,BoxSet,Video,MusicVideo',
      sortBy: 'SortName',
      sortOrder: 'Ascending',
      limit: 500,
    }).then((r) => r.Items);
  }

  favoritePeople() {
    return this.get<ItemsResult>('/Persons', { userId: this.s.userId, isFavorite: true, limit: 100 }).then((r) =>
      r.Items.map((p) => ({ ...p, Type: 'Person' })),
    );
  }

  searchPeople(term: string, limit = 12) {
    return this.get<ItemsResult>('/Persons', { searchTerm: term, limit, userId: this.s.userId });
  }

  setPlayed(id: string, played: boolean) {
    const p = `/UserPlayedItems/${id}?userId=${this.s.userId}`;
    return played ? this.post(p) : this.del(p);
  }

  setFavorite(id: string, fav: boolean) {
    const p = `/UserFavoriteItems/${id}?userId=${this.s.userId}`;
    return fav ? this.post(p) : this.del(p);
  }

  /** Builds an image URL. Returns undefined if the item doesn't have that image. */
  image(
    id: string | undefined,
    type: 'Primary' | 'Backdrop' | 'Thumb' | 'Logo',
    tag: string | undefined,
    opts: { maxWidth?: number; maxHeight?: number; quality?: number } = {},
  ) {
    if (!id || !tag) return undefined;
    return `${this.s.server}/Items/${id}/Images/${type}${qs({ tag, quality: opts.quality ?? 90, ...opts })}`;
  }

  // ---- Artwork helpers that fall back to parent (series) images ----

  poster(it: Item, w = 400) {
    if (it.ImageTags?.Primary && it.Type !== 'Episode') return this.image(it.Id, 'Primary', it.ImageTags.Primary, { maxWidth: w });
    if (it.SeriesId && it.SeriesPrimaryImageTag) return this.image(it.SeriesId, 'Primary', it.SeriesPrimaryImageTag, { maxWidth: w });
    return this.image(it.Id, 'Primary', it.ImageTags?.Primary, { maxWidth: w });
  }

  backdrop(it: Item, w = 1920) {
    if (it.BackdropImageTags?.length) return this.image(it.Id, 'Backdrop', it.BackdropImageTags[0], { maxWidth: w });
    if (it.ParentBackdropItemId && it.ParentBackdropImageTags?.length)
      return this.image(it.ParentBackdropItemId, 'Backdrop', it.ParentBackdropImageTags[0], { maxWidth: w });
    return undefined;
  }

  /** Landscape art for "Continue Watching" style cards. */
  landscape(it: Item, w = 640) {
    if (it.Type === 'Episode' && it.ImageTags?.Primary) return this.image(it.Id, 'Primary', it.ImageTags.Primary, { maxWidth: w });
    if (it.ImageTags?.Thumb) return this.image(it.Id, 'Thumb', it.ImageTags.Thumb, { maxWidth: w });
    if (it.ParentThumbItemId && it.ParentThumbImageTag) return this.image(it.ParentThumbItemId, 'Thumb', it.ParentThumbImageTag, { maxWidth: w });
    return this.backdrop(it, w) || this.poster(it, w);
  }

  logo(it: Item, w = 800) {
    if (it.ImageTags?.Logo) return this.image(it.Id, 'Logo', it.ImageTags.Logo, { maxWidth: w });
    if (it.ParentLogoItemId && it.ParentLogoImageTag) return this.image(it.ParentLogoItemId, 'Logo', it.ParentLogoImageTag, { maxWidth: w });
    return undefined;
  }

  personImage(p: Person, w = 240) {
    return this.image(p.Id, 'Primary', p.PrimaryImageTag, { maxWidth: w });
  }
}

// ---- Formatting helpers ----

export function formatRuntime(ticks?: number) {
  if (!ticks || ticks < 0) return '';
  // At least a minute, so under half a minute to go isn't "0m left".
  const mins = Math.max(1, Math.round(ticks / TICKS_PER_SECOND / 60));
  const h = Math.floor(mins / 60);
  const m = mins % 60;
  return h ? `${h}h ${m}m` : `${m}m`;
}

export function remaining(it: Item) {
  const pos = it.UserData?.PlaybackPositionTicks || 0;
  if (!it.RunTimeTicks || !pos) return '';
  const left = Math.max(0, it.RunTimeTicks - pos);
  return `${formatRuntime(left)} left`;
}

export function episodeLabel(it: Item) {
  if (it.Type !== 'Episode') return '';
  const s = it.ParentIndexNumber != null ? `S${it.ParentIndexNumber}` : '';
  const e = it.IndexNumber != null ? `E${it.IndexNumber}` : '';
  return `${s}${s && e ? ' · ' : ''}${e}`;
}

/** The show an episode or season belongs to, when the server says. */
function showName(it: Item) {
  return (it.Type === 'Episode' || it.Type === 'Season') && it.SeriesName ? it.SeriesName : undefined;
}

/**
 * A card's two lines. Episodes and seasons lead with the show's name, so a card never reads only
 * "Season 2" or an episode's name: the show, then "S1 · E3 · Fog Bank" or "Season 2 · 2024".
 */
export function cardLines(it: Item, landscape = false): { title: string; sub: string } {
  const show = showName(it);
  const year = it.ProductionYear ? String(it.ProductionYear) : '';
  let sub: string;
  if (it.Type === 'Episode') sub = [episodeLabel(it), show ? it.Name : ''].filter(Boolean).join(' · ');
  else if (show) sub = [it.Name, year].filter(Boolean).join(' · ');
  else if (landscape && progressPct(it) > 0) sub = remaining(it);
  else sub = year;
  return { title: show ?? it.Name, sub };
}

/** An item's full name for menus and tooltips: "Show · Season 2" for seasons and episodes. */
export function itemLabel(it: Item) {
  const show = showName(it);
  return show ? `${show} · ${it.Name}` : it.Name;
}

export function progressPct(it: Item) {
  const ud = it.UserData;
  if (!ud) return 0;
  if (ud.PlayedPercentage) return ud.PlayedPercentage;
  if (ud.PlaybackPositionTicks && it.RunTimeTicks) return (ud.PlaybackPositionTicks / it.RunTimeTicks) * 100;
  return 0;
}

/** Quality badges (4K, HDR, Dolby Vision, Atmos, 5.1 ...) for a media source. */
export function mediaBadges(src?: MediaSource): string[] {
  if (!src?.MediaStreams) return [];
  const out: string[] = [];
  const v = src.MediaStreams.find((s) => s.Type === 'Video');
  if (v?.Width) {
    if (v.Width >= 3800) out.push('4K');
    else if (v.Width >= 1900) out.push('1080p');
    else if (v.Width >= 1260) out.push('720p');
    else out.push('SD');
  }
  const range = `${v?.VideoRangeType || v?.VideoRange || ''}`.toUpperCase();
  if (range.includes('DOVI')) out.push('Dolby Vision');
  else if (range.includes('HDR10PLUS')) out.push('HDR10+');
  else if (range.includes('HDR') || range.includes('HLG') || range.includes('PQ')) out.push('HDR');
  if (v?.Codec) out.push(v.Codec.toUpperCase().replace('H264', 'H.264'));
  const a = src.MediaStreams.find((s) => s.Type === 'Audio' && (s.IsDefault ?? true)) || src.MediaStreams.find((s) => s.Type === 'Audio');
  if (a) {
    const t = `${a.DisplayTitle || ''} ${a.Profile || ''}`.toLowerCase();
    if (t.includes('atmos')) out.push('Atmos');
    else if (a.Codec) out.push(a.Codec.toUpperCase().replace('EAC3', 'DD+').replace('AC3', 'DD').replace('TRUEHD', 'TrueHD'));
    if (a.Channels) out.push(a.Channels >= 8 ? '7.1' : a.Channels >= 6 ? '5.1' : a.Channels === 2 ? 'Stereo' : `${a.Channels}ch`);
  }
  if (src.MediaStreams.some((s) => s.Type === 'Subtitle')) out.push('CC');
  return [...new Set(out)];
}
