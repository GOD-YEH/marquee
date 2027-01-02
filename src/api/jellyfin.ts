// Minimal typed Jellyfin REST client used by the renderer.
import { Early } from '../../electron/early';
import { channelsName, codecName, sizeName } from '../../electron/names';
import { carryOn } from '../../electron/playerInfo';
import type { Session } from '../../electron/types';
import { fetchJson, isUnreachable, readableError } from '../../electron/http';
import { named, nearest } from '../near';
import { Chinese, inChinese } from '../pinyin';
import { reached } from '../reach';
import { learn } from '../titles';
import { withRemoval } from '../watching';

export type { Session };

export interface UserData {
  /** How much of it has been watched: for a show, of its episodes. */
  PlayedPercentage?: number;
  PlaybackPositionTicks?: number;
  Played?: boolean;
  IsFavorite?: boolean;
  UnplayedItemCount?: number;
  LastPlayedDate?: string;
  /** Whether it's on the watchlist, and since when (src/watchlist.ts). */
  Rating?: number | null;
}

interface MediaStream {
  Index: number;
  Type: 'Video' | 'Audio' | 'Subtitle' | string;
  Codec?: string;
  Language?: string;
  DisplayTitle?: string;
  Title?: string;
  IsExternal?: boolean;
  IsDefault?: boolean;
  IsForced?: boolean;
  IsHearingImpaired?: boolean;
  Width?: number;
  Height?: number;
  VideoRange?: string;
  VideoRangeType?: string;
  Channels?: number;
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
  ImageBlurHashes?: Item['ImageBlurHashes'];
}

export interface Item {
  Id: string;
  Name: string;
  /** What it's called where it's from. */
  OriginalTitle?: string;
  /** The name it's sorted by, without "The" and the like. */
  SortName?: string;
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
  /** By kind of picture and its tag: a few letters that draw a soft version of it (src/blurhash.ts). */
  ImageBlurHashes?: Partial<Record<string, Record<string, string>>>;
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
  Status?: string;
  EndDate?: string;
  /** A person's birthplace. */
  ProductionLocations?: string[];
  /** false when the server doesn't allow this account to download it. */
  CanDownload?: boolean;
  ServerId?: string;
  /** Its pages elsewhere, such as TMDB's (src/links.ts). */
  ExternalUrls?: { Name?: string; Url?: string }[];
}

interface ItemsResult {
  Items: Item[];
  TotalRecordCount: number;
}

export const APP_VERSION = __APP_VERSION__;
const TICKS_PER_SECOND = 10_000_000;

const ITEM_FIELDS = [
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
  'ProductionLocations',
  'ExternalUrls',
  // For the player, which then needn't ask for the title again (electron/types.ts, PlayRequest).
  'Chapters',
  'Trickplay',
].join(',');

const LIST_FIELDS = 'Overview,PrimaryImageAspectRatio,ChildCount,Genres,Taglines';

/** The addresses worth trying for what was typed, best first: people leave out "https://" and the port. */
export function serverCandidates(input: string): string[] {
  const s = input.trim().replace(/\/+$/, '');
  if (/^https?:\/\//i.test(s)) return [s];
  const [host, ...path] = s.split('/');
  const rest = path.length ? `/${path.join('/')}` : '';
  const port = /:(\d+)$/.exec(host)?.[1];
  if (port) return port === '443' || port === '8920' ? [`https://${s}`, `http://${s}`] : [`http://${s}`, `https://${s}`];
  return [`https://${s}`, `http://${host}:8096${rest}`, `http://${s}`];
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
  return fetchJson<T>(server + path, { ...init, headers: { Authorization: authHeader(token), 'Content-Type': 'application/json', ...(init.headers || {}) } });
}

type PublicInfo = { ServerName: string; Version: string; Id: string };
const INFO_PATH = '/System/Info/Public';
/** How long an address gets to answer, and how long a better one still gets once another has. */
const FIND_MS = 8000;
const BETTER_MS = 1200;

/** Asks one address whether a Jellyfin server is there. */
async function askServer(base: string): Promise<{ server: string; info: PublicInfo }> {
  let res: Response;
  let info: PublicInfo | null = null;
  try {
    res = await fetch(base + INFO_PATH, { signal: AbortSignal.timeout(FIND_MS) });
    info = res.ok ? await res.json().catch(() => null) : null;
  } catch (e) {
    throw readableError(e);
  }
  if (!info?.Id || !info.Version) throw Object.assign(new Error('That address answers, but it isn’t a Jellyfin server.'), { answered: true });
  // A server that moved (to https, usually) sends us on to its new address. Signing in has to go
  // there directly: a browser that is sent on doesn't take the username and password along.
  const at = res.url.toLowerCase().endsWith(INFO_PATH.toLowerCase()) ? res.url.slice(0, -INFO_PATH.length) : base;
  return { server: at, info };
}

/** Finds the server for what was typed: every likely address is asked at once, and the best that answers wins. */
export function findServer(input: string): Promise<{ server: string; info: PublicInfo }> {
  const bases = serverCandidates(input);
  return new Promise((resolve, reject) => {
    const waiting = new Set(bases.keys());
    let best: { i: number; found: { server: string; info: PublicInfo } } | undefined;
    let error: any;
    let timer = 0;
    const settle = () => {
      window.clearTimeout(timer);
      if (best) resolve(best.found);
      else reject(error);
    };
    bases.forEach((base, i) =>
      askServer(base)
        .then(
          (found) => {
            if (!best || i < best.i) best = { i, found };
          },
          (e) => {
            if (!error || e?.answered) error = e;
          },
        )
        .then(() => {
          waiting.delete(i);
          const better = best && [...waiting].some((k) => k < best!.i);
          if (best ? !better : !waiting.size) settle();
          else if (best && !timer) timer = window.setTimeout(settle, BETTER_MS);
        }),
    );
  });
}

/** Someone the server shows on its sign-in page (each person can be left off it). */
export interface PublicUser {
  Id: string;
  Name: string;
  HasPassword?: boolean;
  PrimaryImageTag?: string;
}

export const publicUsers = (server: string) => request<PublicUser[]>(server, '/Users/Public').then((l) => (Array.isArray(l) ? l : []));

export const userImage = (server: string, u: PublicUser, w: number): Art | undefined =>
  u.PrimaryImageTag ? { src: `${server}/UserImage${qs({ userId: u.Id, tag: u.PrimaryImageTag, quality: 90, maxWidth: w })}` } : undefined;

type AuthResult = { AccessToken: string; User: { Id: string; Name: string } };

export async function login(server: string, username: string, password: string): Promise<Session> {
  try {
    const r = await request<AuthResult>(server, '/Users/AuthenticateByName', undefined, {
      method: 'POST',
      body: JSON.stringify({ Username: username, Pw: password }),
    });
    return { server, token: r.AccessToken, userId: r.User.Id, userName: r.User.Name };
  } catch (e: any) {
    if (e?.status === 401) throw Object.assign(new Error('That username and password don’t match.'), { status: 401 });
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

/** What was asked for ahead of a page is used for so long. */
const AHEAD_MS = 10_000;
/** What has a page of its own (src/screens/Detail.tsx). */
const PAGES = new Set(['Movie', 'Episode', 'Video', 'MusicVideo', 'Series', 'Season']);

/** What can be found by a name that isn't quite right, and how long the library's names are good for. */
const NAMED = new Set(['Movie', 'Series', 'BoxSet']);
const NAMES_MS = 10 * 60_000;
/** How long something that was found waits for titles in Chinese that are said so. */
const MORE_MS = 1000;

type Preferences = { CustomPrefs?: Record<string, string | null> } | null;
const REMOVED = 'removedFromContinueWatching';
const removedIn = (p: Preferences) => (p?.CustomPrefs?.[REMOVED] ?? '').split(',').filter(Boolean);

export class Jellyfin {
  /** `onUnauthorized` runs when the server rejects the token (sign-in expired or revoked). */
  constructor(
    public s: Session,
    private onUnauthorized?: () => void,
  ) {}

  /** How many answers are still on their way. */
  waiting = 0;

  private call<T>(path: string, init?: RequestInit) {
    this.waiting++;
    return request<T>(this.s.server, path, this.s.token, init).then(
      (r) => {
        reached(true);
        return r;
      },
      (e) => {
        if (e?.status === 401) this.onUnauthorized?.();
        reached(!isUnreachable(e));
        throw e;
      },
    ).finally(() => this.waiting--);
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

  /** get for a list of titles, which src/titles.ts then knows. */
  private async list<T extends ItemsResult | Item[]>(path: string, params: Record<string, string | number | boolean | undefined>): Promise<T> {
    const asked = performance.now();
    const r = await this.get<T>(path, params);
    learn((Array.isArray(r) ? r : r?.Items) ?? [], asked);
    return r;
  }

  logout() {
    // Not this.post: signing out with a token that's already invalid isn't an "expired" event.
    return request(this.s.server, '/Sessions/Logout', this.s.token, { method: 'POST' }).catch(() => undefined);
  }

  /** Who's signed in, with their picture. */
  me() {
    return this.get<PublicUser>('/Users/Me');
  }

  views() {
    return this.get<ItemsResult>('/UserViews', { userId: this.s.userId });
  }

  resume(limit = 16) {
    return this.list<ItemsResult>('/UserItems/Resume', {
      userId: this.s.userId,
      limit,
      fields: LIST_FIELDS,
      mediaTypes: 'Video',
      enableImageTypes: 'Primary,Backdrop,Thumb,Logo',
    });
  }

  /** What an app wants to remember for an account, which the server keeps for it. */
  private get prefs() {
    return `/DisplayPreferences/marquee${qs({ userId: this.s.userId, client: 'Marquee' })}`;
  }

  /** What was taken out of Continue Watching (src/watching.ts). */
  async removed() {
    return removedIn(await this.get<Preferences>(this.prefs));
  }

  private early = new Early(undefined, AHEAD_MS);

  /** Has what a title's page opens with on its way: it's likely to be opened. */
  ahead(it: Item) {
    const id = it.Type === 'Season' ? it.SeriesId : it.Id;
    if (!id || !PAGES.has(it.Type)) return;
    void this.early.get(`item ${id}`, () => this.askItem(id)).catch(() => undefined);
    if (it.Type === 'Series' || it.Type === 'Season') {
      void this.early.get(`seasons ${id}`, () => this.askSeasons(id)).catch(() => undefined);
      void this.early.get(`next ${id}`, () => this.askNextEpisode(id)).catch(() => undefined);
    }
    const art = this.backdrop(it);
    if (art) new Image().src = art.src;
  }

  /** Something changed on the server: what was asked ahead is older than that. */
  changed() {
    this.early.clear();
  }

  private lastTakenOut: Promise<unknown> = Promise.resolve();

  /** One more, and what it is with that. They go one after the other, each from what's there by then: another device adds to it too. */
  takeOut(one: string) {
    const done = this.lastTakenOut.then(async () => {
      const p = await this.get<Preferences>(this.prefs);
      const all = withRemoval(removedIn(p), one);
      await this.post(this.prefs, { ...p, CustomPrefs: { ...p?.CustomPrefs, [REMOVED]: all.join() } });
      return all;
    });
    this.lastTakenOut = done.catch(() => undefined);
    return done;
  }

  /** The next episode of each show being watched, without those already started (they're in resume()). */
  nextUp(limit = 16) {
    return this.list<ItemsResult>('/Shows/NextUp', {
      userId: this.s.userId,
      limit,
      fields: LIST_FIELDS,
      enableResumable: false,
      // While no show is being watched, older servers fill the list with the first episodes of others otherwise.
      disableFirstEpisode: true,
    });
  }

  /**
   * The episode a show's Play button plays: the one stopped halfway if that's the last thing watched,
   * else the next in line, else (all watched) the first. Specials only when there's nothing else.
   */
  nextEpisode(seriesId: string): Promise<Item | undefined> {
    return this.early.take(`next ${seriesId}`, () => this.askNextEpisode(seriesId));
  }
  private async askNextEpisode(seriesId: string): Promise<Item | undefined> {
    const [last, next] = await Promise.all([
      this.items({
        parentId: seriesId,
        recursive: true,
        includeItemTypes: 'Episode',
        sortBy: 'DatePlayed',
        sortOrder: 'Descending',
        limit: 1,
        enableTotalRecordCount: false,
        fields: `${LIST_FIELDS},CanDownload`,
      }).catch(() => null),
      this.list<ItemsResult>('/Shows/NextUp', {
        userId: this.s.userId,
        limit: 1,
        seriesId,
        fields: `${LIST_FIELDS},CanDownload`,
        // Without this, a show whose next episode was started has no next episode at all.
        enableResumable: true,
        disableFirstEpisode: false,
      }),
    ]);
    const stopped = last?.Items[0];
    if (stopped?.UserData?.PlaybackPositionTicks && !stopped.UserData.Played) return stopped;
    if (next.Items[0]) return next.Items[0];
    const seasons = (await this.seasons(seriesId)).Items;
    const season = firstUnwatched(seasons.filter((s) => s.IndexNumber !== 0)) ?? seasons[0];
    return season && firstUnwatched((await this.episodes(seriesId, season.Id)).Items);
  }

  /** The episode a season's Play button plays. */
  nextInSeason(season: Item): Promise<Item | undefined> {
    return this.episodes(season.SeriesId!, season.Id).then((r) => firstUnwatched(r.Items));
  }

  latest(parentId: string, limit = 20) {
    return this.list<Item[]>('/Items/Latest', {
      userId: this.s.userId,
      parentId,
      limit,
      fields: LIST_FIELDS,
      groupItems: true,
    });
  }

  items(params: Record<string, string | number | boolean | undefined>) {
    return this.list<ItemsResult>('/Items', { userId: this.s.userId, fields: LIST_FIELDS, ...params });
  }

  /** Titles by id, a hundred at a time (longer addresses are refused by some proxies). */
  async byIds(ids: string[]) {
    for (let i = 0; i < ids.length; i += 100) await this.items({ ids: ids.slice(i, i + 100).join(',') });
  }

  item(id: string) {
    return this.early.take(`item ${id}`, () => this.askItem(id));
  }
  private async askItem(id: string) {
    const asked = performance.now();
    const it = await this.get<Item>(`/Items/${id}`, { userId: this.s.userId, fields: ITEM_FIELDS });
    learn([it], asked, true);
    // Its cast, as far as this says: enough for a person's page to open with their photo.
    learn((it.People ?? []).map(asItem), asked);
    return it;
  }

  seasons(seriesId: string) {
    return this.early.take(`seasons ${seriesId}`, () => this.askSeasons(seriesId));
  }
  private askSeasons(seriesId: string) {
    return this.list<ItemsResult>(`/Shows/${seriesId}/Seasons`, { userId: this.s.userId, fields: LIST_FIELDS, isMissing: false });
  }

  episodes(seriesId: string, seasonId: string) {
    return this.list<ItemsResult>(`/Shows/${seriesId}/Episodes`, {
      userId: this.s.userId,
      seasonId,
      fields: `${LIST_FIELDS},MediaSources,CanDownload`,
      // Not the ones the server only knows should exist: they can't be played.
      isMissing: false,
    });
  }

  similar(id: string, limit = 12) {
    return this.list<ItemsResult>(`/Items/${id}/Similar`, { userId: this.s.userId, limit, fields: LIST_FIELDS });
  }

  async search(term: string, limit = 40) {
    const found = await this.items({
      searchTerm: term,
      recursive: true,
      limit,
      includeItemTypes: 'Movie,Series,Episode,BoxSet',
    });
    const hit = found.Items.some((it) => NAMED.has(it.Type));
    // Nothing is called that: what was probably meant instead. And those in Chinese that are said so, after what is.
    const more = this.others(term, hit, new Set(found.Items.map((it) => it.Id))).catch(() => [] as Item[]);
    // What was found doesn't wait for a large library's names.
    const others = await (hit ? Promise.race([more, new Promise<Item[]>((done) => setTimeout(done, MORE_MS, []))]) : more);
    return { ...found, Items: hit ? [...found.Items, ...others] : [...others, ...found.Items] };
  }

  /** What the library's titles are called. They're asked for when Search opens, and again after a while. */
  private names = new Early(undefined, NAMES_MS);

  /** Has the names here by the time something is typed. */
  readyNames() {
    this.called().catch(() => undefined);
  }

  private called() {
    return this.names.get('all', () =>
      this.get<ItemsResult>('/Items', {
        userId: this.s.userId,
        recursive: true,
        includeItemTypes: [...NAMED].join(','),
        fields: 'OriginalTitle',
        sortBy: 'SortName',
        sortOrder: 'Ascending',
        enableImages: false,
        enableUserData: false,
        enableTotalRecordCount: false,
      }).then(async (r) => {
        const all = r.Items.map((it) => ({ id: it.Id, names: [it.Name, it.OriginalTitle ?? ''] }));
        // How the characters are said is a list of its own, and only who has titles in Chinese needs it.
        const chinese = all.some((t) => t.names.some(inChinese)) ? new Chinese((await import('../../shared/pinyin.txt?raw')).default) : undefined;
        return { near: all.map((t) => named(t.id, t.names)), chinese, said: chinese ? all.flatMap((t) => chinese.named(t.id, t.names) ?? []) : [] };
      }),
    );
  }

  private async others(term: string, hit: boolean, here: Set<string>): Promise<Item[]> {
    const { near, chinese, said } = await this.called();
    const ids = [...new Set([...(chinese?.find(term, said) ?? []), ...(hit ? [] : nearest(term, near))])].filter((id) => !here.has(id));
    if (!ids.length) return [];
    const { Items } = await this.items({ ids: ids.join(',') });
    return ids.flatMap((id) => Items.find((it) => it.Id === id) ?? []);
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

  /** The films and shows that are saved for later, and some that have been watched since (src/watchlist.ts). The newest in the library first. */
  saved() {
    return this.items({ recursive: true, filters: 'Likes', includeItemTypes: 'Movie,Series', sortBy: 'DateCreated,SortName', sortOrder: 'Descending', limit: 500 }).then((r) => r.Items);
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

  /** What's kept with a title that's on the watchlist (src/watchlist.ts), or nothing any more. */
  setSaved(id: string, rating: number | undefined) {
    const u = `userId=${this.s.userId}`;
    return rating === undefined ? this.del(`/UserItems/${id}/Rating?${u}`) : this.post(`/UserItems/${id}/UserData?${u}`, { Rating: rating });
  }

  // ---- Artwork: undefined when there's none. Episodes and seasons fall back to their show's.

  private art(it: Item | undefined, id: string | undefined, type: 'Primary' | 'Backdrop' | 'Thumb' | 'Logo', tag: string | undefined, w: number): Art | undefined {
    if (!id || !tag) return undefined;
    return { src: `${this.s.server}/Items/${id}/Images/${type}${qs({ tag, quality: 90, maxWidth: w })}`, hash: it?.ImageBlurHashes?.[type]?.[tag] };
  }

  /** A title's own main picture: a poster, an episode's still, a person's photo, a library's tile. */
  primary(it: Item, w = 400) {
    return this.art(it, it.Id, 'Primary', it.ImageTags?.Primary, w);
  }

  poster(it: Item, w = 400) {
    return (it.Type !== 'Episode' && this.primary(it, w)) || this.art(it, it.SeriesId, 'Primary', it.SeriesPrimaryImageTag, w) || this.primary(it, w);
  }

  backdrop(it: Item, w = SCREEN_W) {
    return this.art(it, it.Id, 'Backdrop', it.BackdropImageTags?.[0], w) ?? this.art(it, it.ParentBackdropItemId, 'Backdrop', it.ParentBackdropImageTags?.[0], w);
  }

  /** Wide artwork, for "Continue Watching" style cards. */
  landscape(it: Item, w = 640) {
    return (
      (it.Type === 'Episode' ? this.primary(it, w) : undefined) ??
      this.art(it, it.Id, 'Thumb', it.ImageTags?.Thumb, w) ??
      this.art(it, it.ParentThumbItemId, 'Thumb', it.ParentThumbImageTag, w) ??
      this.backdrop(it, w) ??
      this.poster(it, w)
    );
  }

  logo(it: Item, w = 800) {
    return (this.art(it, it.Id, 'Logo', it.ImageTags?.Logo, w) ?? this.art(it, it.ParentLogoItemId, 'Logo', it.ParentLogoImageTag, w))?.src;
  }

  personImage(p: Person, w = 240) {
    return this.primary(asItem(p), w);
  }
}

/** Someone in a title's cast, as the item they are. */
const asItem = (p: Person): Item => ({
  Id: p.Id,
  Name: p.Name,
  Type: 'Person',
  ImageTags: p.PrimaryImageTag ? { Primary: p.PrimaryImageTag } : undefined,
  ImageBlurHashes: p.ImageBlurHashes,
});

/** How wide a picture that fills the window is asked for: one of a few sizes, so the server keeps few copies. */
const SCREEN_W = (() => {
  if (typeof innerWidth !== 'number') return 1920;
  // On a phone it's across the top of the screen only.
  const css = innerWidth < 720 ? 960 : Math.max(innerWidth, (innerHeight * 16) / 9);
  return [1280, 1920, 2560].find((w) => w >= 0.8 * css * Math.min(2, devicePixelRatio || 1)) ?? 3840;
})();

/** A picture's address, and the soft version of it to show until it's there. */
export interface Art {
  src: string;
  hash?: string;
}

/** The first one not watched yet, or the first when all are. */
const firstUnwatched = (list: Item[]): Item | undefined => list.find((x) => !x.UserData?.Played) ?? list[0];

// ---- Formatting helpers ----

export function formatRuntime(ticks?: number) {
  if (!ticks || ticks < 0) return '';
  // At least a minute, so under half a minute to go isn't "0m left".
  const mins = Math.max(1, Math.round(ticks / TICKS_PER_SECOND / 60));
  const h = Math.floor(mins / 60);
  const m = mins % 60;
  return h ? `${h}h ${m}m` : `${m}m`;
}

/** How far along a title is, 0 to 100: 0 when playing it starts at its start. */
export function progressPct(it: Item) {
  const at = carryOn(it);
  return at && it.RunTimeTicks ? (at / it.RunTimeTicks) * 100 : 0;
}

/** "1h 20m left", or nothing when playing it starts at its start. */
export function remaining(it: Item) {
  const at = carryOn(it);
  return at && it.RunTimeTicks ? `${formatRuntime(it.RunTimeTicks - at)} left` : '';
}

/** "1,500": Marquee speaks English everywhere, so its numbers do too. */
export const number = (n: number) => n.toLocaleString('en-US');
/** "1 item", "1,500 items". */
export const countLabel = (n: number) => (n === 1 ? '1 item' : `${number(n)} items`);

const DAY = 86_400_000;
/** The day a date stands for: servers keep it as midnight where they are, turned into UTC, so it's the nearest UTC midnight. */
const dayOf = (iso?: string) => new Date(Math.round(Date.parse(iso ?? '') / DAY) * DAY);

/** A release date or birthday: "Jan 7, 2022". */
export function formatDate(iso?: string) {
  const d = dayOf(iso);
  return isNaN(+d) ? '' : d.toLocaleDateString('en-US', { timeZone: 'UTC', year: 'numeric', month: 'short', day: 'numeric' });
}

export const yearOf = (iso?: string) => dayOf(iso).getUTCFullYear();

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
  else sub = (landscape && remaining(it)) || year;
  return { title: show ?? it.Name, sub };
}

/** An item's full name for menus and tooltips: "Show · Season 2" for seasons and episodes. */
export function itemLabel(it: Item) {
  const show = showName(it);
  return show ? `${show} · ${it.Name}` : it.Name;
}

/** How its picture is coded, for the line about the file: "HEVC". */
export function codecOf(src?: MediaSource) {
  const codec = src?.MediaStreams?.find((s) => s.Type === 'Video')?.Codec;
  return codec ? codecName(codec) : '';
}

/** Quality badges (4K, HDR, Dolby Vision, Atmos, 5.1 ...) for a media source. */
export function mediaBadges(src?: MediaSource): string[] {
  if (!src?.MediaStreams) return [];
  const out: string[] = [];
  const v = src.MediaStreams.find((s) => s.Type === 'Video');
  if (v?.Width) out.push(sizeName(v.Width));
  const range = `${v?.VideoRangeType || v?.VideoRange || ''}`.toUpperCase();
  if (range.includes('DOVI')) out.push('Dolby Vision');
  else if (range.includes('HDR10PLUS')) out.push('HDR10+');
  else if (range.includes('HDR') || range.includes('HLG') || range.includes('PQ')) out.push('HDR');
  const a = src.MediaStreams.find((s) => s.Type === 'Audio' && (s.IsDefault ?? true)) || src.MediaStreams.find((s) => s.Type === 'Audio');
  if (a) {
    const t = `${a.DisplayTitle || ''} ${a.Profile || ''}`.toLowerCase();
    if (t.includes('atmos')) out.push('Atmos');
    else if (a.Codec) out.push(codecName(a.Codec, a.Profile));
    if (a.Channels) out.push(channelsName(a.Channels));
  }
  if (src.MediaStreams.some((s) => s.Type === 'Subtitle')) out.push('CC');
  return [...new Set(out)];
}
