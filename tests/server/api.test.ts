// The client of the desktop and the web (src/api/jellyfin.ts) with a real Jellyfin server: everything it asks for, and
// what comes back. One after the other, as one person would go through the app.
import assert from 'node:assert/strict';
import { before, test } from 'node:test';
import { codecOf, findServer, Jellyfin, login, mediaBadges, publicUsers, quickConnectApproved, quickConnectEnabled, quickConnectLogin, quickConnectStart, setDeviceId, userImage, type Art, type Item } from '../../src/api/jellyfin';
import { carryOn, chaptersOf, followsOn, TICKS, trickplayFor } from '../../electron/playerInfo';
import { langKey } from '../../electron/tracks';
import { linksOf } from '../../src/links';
import { RANDOM } from '../../src/picks';
import { continueWatching, removal, toAsk } from '../../src/watching';
import { isSaved, savedAs, savedAt, watchlist } from '../../src/watchlist';
import { named, names, real, signIn, since } from './real';

/** The film the server knows nothing about is called what its folder is. */
const PLAIN = 'The Quiet Orchard (2021)';

let jf: Jellyfin;
before(async () => {
  jf = await signIn('api');
});

/** Tells the server that `it` was watched up to `seconds`, as the players do. */
async function watch(it: Item, seconds: number, as = jf) {
  const said = { ItemId: it.Id, MediaSourceId: it.Id, PositionTicks: seconds * TICKS, PlayMethod: 'DirectPlay', CanSeek: true };
  await as.post('/Sessions/Playing', { ...said, PositionTicks: 0 });
  await as.post('/Sessions/Playing/Progress', { ...said, EventName: 'TimeUpdate' });
  await as.post('/Sessions/Playing/Stopped', said);
}
/** What Home's row says, asked for as Home asks. */
async function row(as = jf) {
  const removed = await as.removed();
  const [resume, next] = await Promise.all([as.resume(toAsk(removed)), as.nextUp(toAsk(removed))]);
  return { cards: continueWatching(resume.Items, next.Items, removed), resume: resume.Items, next: next.Items };
}
/** A picture that comes, and its first bytes say it's one. */
async function comes(art: Art | undefined, hash = true) {
  assert.ok(art, 'there’s a picture');
  if (hash) assert.match(art.hash ?? '', /^.{20,}$/, 'with a soft version of it');
  const res = await fetch(art.src);
  assert.equal(res.status, 200, art.src);
  assert.match(res.headers.get('content-type')!, /^image\//);
  return (await res.arrayBuffer()).byteLength;
}

test('it’s found by what people type, and shows who may sign in', async () => {
  const found = await findServer(real.url.replace('http://', ''));
  assert.equal(found.server, real.url);
  assert.equal(found.info.Version, real.version);
  assert.equal(found.info.ServerName, 'Checks');
  const shown = await publicUsers(real.url);
  assert.deepEqual(names(shown).sort(), [real.people.guest.name, real.people.web.name].sort());
  assert.ok(shown.every((u) => u.HasPassword));
  assert.equal(userImage(real.url, shown[0], 96), undefined, 'nobody has a picture');
});

test('a wrong password, and the right one', async () => {
  const { name, password } = real.people.api;
  await assert.rejects(login(real.url, name, `${password}?`), { status: 401, message: 'That username and password don’t match.' });
  assert.equal((await jf.me()).Name, name);
  assert.equal((await jf.me()).Id, jf.s.userId);
});

test('Quick Connect: a code that’s approved elsewhere signs in', async () => {
  assert.equal(await quickConnectEnabled(real.url), true);
  // Whoever asks for the code is who's signed in, and signing in again on the same device ends what it had before.
  setDeviceId('checks-quick');
  const { Secret, Code } = await quickConnectStart(real.url);
  assert.match(Code, /^\d{6}$/);
  assert.equal(await quickConnectApproved(real.url, Secret), false);
  await jf.post(`/QuickConnect/Authorize?code=${Code}`);
  assert.equal(await quickConnectApproved(real.url, Secret), true);
  const s = await quickConnectLogin(real.url, Secret);
  setDeviceId('checks-api');
  assert.equal(s.userName, real.people.api.name);
  assert.equal((await new Jellyfin(s).me()).Id, jf.s.userId);
  await assert.rejects(quickConnectApproved(real.url, 'nothing'), { status: 404 });
  assert.equal((await jf.me()).Id, jf.s.userId, 'the device it was approved on is still signed in');
});

test('somebody who hasn’t watched anything has nothing to continue', async () => assert.deepEqual((await row()).cards, []));

test('the libraries, and what’s in them', async () => {
  const views = (await jf.views()).Items;
  assert.deepEqual(views.map((v) => [v.Name, v.CollectionType]).sort(), [['Movies', 'movies'], ['Shows', 'tvshows']]);
  const [movies, shows] = ['movies', 'tvshows'].map((t) => views.find((v) => v.CollectionType === t)!);
  assert.deepEqual(names(await jf.latest(movies.Id)).sort(), ['Northbound', 'Paper Lanterns', PLAIN]);
  // A show with several new episodes is one card. When one of them is newer than all the rest there, 10.11 says that one.
  assert.deepEqual((await jf.latest(shows.Id)).map((x) => x.SeriesName ?? x.Name).sort(), ['Deep Winter Radio', 'Harbor Lights']);

  const list = async (parentId: string, sortBy: string, sortOrder: string, more = {}) => {
    const r = await jf.items({ parentId, includeItemTypes: parentId === movies.Id ? 'Movie' : 'Series', recursive: true, sortBy, sortOrder, startIndex: 0, limit: 60, ...more });
    assert.equal(r.TotalRecordCount, r.Items.length);
    return names(r.Items);
  };
  // "The" doesn't count.
  assert.deepEqual(await list(movies.Id, 'SortName', 'Ascending'), ['Northbound', 'Paper Lanterns', PLAIN]);
  assert.deepEqual(await list(movies.Id, 'PremiereDate,ProductionYear,SortName', 'Descending'), ['Paper Lanterns', 'Northbound', PLAIN]);
  assert.deepEqual((await list(movies.Id, 'CommunityRating,SortName', 'Descending')).slice(0, 2), ['Northbound', 'Paper Lanterns']);
  assert.equal((await list(movies.Id, 'DateCreated,SortName', 'Descending')).length, 3);
  assert.equal((await list(movies.Id, 'Random', 'Ascending')).length, 3);
  assert.equal((await list(shows.Id, 'DateLastContentAdded,SortName', 'Descending')).length, 2);
  assert.deepEqual(await list(movies.Id, 'SortName', 'Ascending', { genres: 'Adventure' }), ['Northbound']);
  assert.equal((await list(movies.Id, 'SortName', 'Ascending', { isPlayed: false })).length, 3);
  const genres = await jf.get<{ Items: Item[] }>('/Genres', { parentId: movies.Id, userId: jf.s.userId });
  assert.deepEqual(names(genres.Items), ['Adventure', 'Drama', 'Romance']);
});

test('the picks at the top of Home', async () => {
  // Only what has a wide picture and a description, watched or not.
  assert.deepEqual(names((await jf.items(RANDOM)).Items).sort(), ['Harbor Lights', 'Northbound']);
});

test('a film’s page', async () => {
  const film = await jf.item((await named(jf, 'Northbound')).Id);
  assert.equal(film.ProductionYear, 2023);
  assert.equal(film.OfficialRating, 'PG-13');
  assert.equal(film.CommunityRating, 7.8);
  assert.deepEqual(film.Genres, ['Adventure', 'Drama']);
  assert.deepEqual(film.Taglines, ['Every map leaves something out.']);
  assert.match(film.Overview!, /^A cartographer/);
  assert.deepEqual(names(film.Studios!), ['Lantern House']);
  assert.deepEqual(film.People!.map((p) => [p.Name, p.Type, p.Role ?? '']), [['Ava Chen', 'Actor', 'Mara'], ['Tomas Reyes', 'Actor', 'The Pilot'], ['Ida Holm', 'Director', '']]);
  assert.equal(Math.round(film.RunTimeTicks! / TICKS), 360);
  assert.equal(film.CanDownload, true);
  // 10.9 knows it on Trakt as well.
  assert.deepEqual(linksOf(film).map((l) => l.name).filter((name) => name !== 'Trakt'), ['TMDB', 'IMDb']);
  assert.deepEqual(chaptersOf(film), { chapters: [0, 90, 240], chapterNames: ['Setting Out', 'The Crossing', 'Landfall'] });

  const [source] = film.MediaSources!;
  assert.equal(source.Container, 'mkv');
  assert.ok(source.Size! > 50_000_000 && source.Bitrate! > 2_000_000, `${source.Size} bytes, ${source.Bitrate} bits a second`);
  assert.equal(codecOf(source), 'H.264');
  assert.deepEqual(mediaBadges(source), ['720p', 'AAC', 'Stereo', 'CC']);
  const tracks = source.MediaStreams!.filter((s) => s.Type === 'Audio' || s.Type === 'Subtitle').map((s) => [s.Type, s.Codec, langKey(s.Language), !!s.IsExternal]);
  assert.deepEqual(tracks.sort(), [
    ['Audio', 'aac', 'eng', false],
    ['Audio', 'ac3', 'fre', false],
    ['Subtitle', 'ass', 'eng', false],
    ['Subtitle', 'subrip', 'chi', false],
    ['Subtitle', 'subrip', 'eng', false],
    ['Subtitle', 'subrip', 'ger', true],
  ]);

  // The pictures for the timeline: the first sheet comes, and is one.
  const t = trickplayFor(film, source.Id)!;
  assert.ok(t, 'the server has made them');
  assert.equal(t.width, 320);
  const sheet = await fetch(`${real.url}/Videos/${film.Id}/Trickplay/${t.width}/0.jpg?mediaSourceId=${t.sourceId}`, { headers: { Authorization: `MediaBrowser Token="${jf.s.token}"` } });
  assert.equal(sheet.status, 200);
  assert.ok((await sheet.arrayBuffer()).byteLength > 5000);

  // Nothing of the kind on one it knows nothing about.
  const plain = await jf.item((await named(jf, PLAIN)).Id);
  assert.equal(plain.ProductionYear, 2021);
  assert.deepEqual(linksOf(plain), []);
  assert.deepEqual(plain.People, []);
});

test('its pictures', async () => {
  const film = await jf.item((await named(jf, 'Northbound')).Id);
  for (const art of [jf.primary(film), jf.poster(film), jf.backdrop(film)]) await comes(art);
  await comes({ src: jf.logo(film)! }, false);
  // Smaller ones are asked for, and smaller ones come.
  assert.ok((await comes(jf.poster(film, 100))) < (await comes(jf.poster(film, 500))));
  const plain = await named(jf, PLAIN);
  assert.equal(jf.backdrop(plain), undefined);
  const [season] = (await jf.seasons((await named(jf, 'Harbor Lights')).Id)).Items;
  await comes(jf.poster(season));
  const episode = await named(jf, 'Fog Bank');
  await comes(jf.landscape(episode));
  await comes(jf.poster(episode));
});

test('a show: its seasons, its episodes and what Play plays', async () => {
  const show = await named(jf, 'Harbor Lights');
  assert.equal((await jf.item(show.Id)).OfficialRating, 'TV-14');
  const seasons = (await jf.seasons(show.Id)).Items;
  assert.deepEqual(seasons.map((s) => [s.IndexNumber, s.SeriesName]).sort(), [[0, 'Harbor Lights'], [1, 'Harbor Lights'], [2, 'Harbor Lights']]);
  const first = seasons.find((s) => s.IndexNumber === 1)!;
  const episodes = (await jf.episodes(show.Id, first.Id)).Items;
  assert.deepEqual(episodes.map((e) => [e.ParentIndexNumber, e.IndexNumber, e.Name]), [[1, 1, 'Fog Bank'], [1, 2, 'Low Water'], [1, 3, 'The Keeper']]);
  assert.ok(episodes.every((e) => e.CanDownload && e.MediaSources?.length && e.SeriesId === show.Id));

  assert.equal((await jf.nextEpisode(show.Id))?.Name, 'Fog Bank', 'nothing is watched yet');
  await watch(episodes[0], 120);
  assert.equal((await jf.nextEpisode(show.Id))?.Name, 'Fog Bank', 'it was stopped halfway');
  await watch(episodes[0], 325);
  assert.equal((await jf.nextEpisode(show.Id))?.Name, 'Low Water');
  await jf.setPlayed(first.Id, true);
  assert.equal((await jf.nextEpisode(show.Id))?.Name, 'Second Light', 'the whole season is watched');
  assert.equal((await jf.item(first.Id)).UserData?.Played, true);
  assert.equal((await jf.nextInSeason(first))?.Name, 'Fog Bank');

  // What follows an episode, as the players ask for it.
  const after = async (it: Item) => {
    const r = await jf.get<{ Items: Item[] }>(`/Shows/${show.Id}/Episodes`, { userId: jf.s.userId, startItemId: it.Id, limit: 2, isMissing: false, fields: 'MediaSources' });
    return followsOn(it, r.Items[1]) ? r.Items[1].Name : undefined;
  };
  assert.equal(await after(episodes[0]), 'Low Water');
  assert.equal(await after(episodes[2]), 'Second Light', 'on into the next season');
  assert.equal(await after(await named(jf, 'The Making Of')), undefined, 'nothing after a special');
  assert.equal(await after(await named(jf, 'Undertow')), undefined);
  await jf.setPlayed(show.Id, false);
  assert.equal((await jf.nextEpisode(show.Id))?.Name, 'Fog Bank');
});

test('searching', async () => {
  assert.deepEqual(names((await jf.search('north')).Items), ['Northbound']);
  assert.deepEqual(names((await jf.search('fog')).Items), ['Fog Bank']);
  assert.deepEqual(names((await jf.search('harbor')).Items), ['Harbor Lights']);
  assert.deepEqual((await jf.search('nothing like it')).Items, []);
  // Not quite what it's called.
  assert.deepEqual(names((await jf.search('paperlantrens')).Items), ['Paper Lanterns']);
  const [person] = (await jf.searchPeople('ava')).Items;
  assert.equal(person.Name, 'Ava Chen');
  const films = await jf.items({ personIds: person.Id, recursive: true, includeItemTypes: 'Movie,Series', sortBy: 'PremiereDate,ProductionYear', sortOrder: 'Descending' });
  assert.deepEqual(names(films.Items), ['Paper Lanterns', 'Northbound']);
  assert.ok(Array.isArray((await jf.similar((await named(jf, 'Northbound')).Id)).Items));
});

test('favorites, of titles and of people', async () => {
  const film = await named(jf, 'Paper Lanterns');
  const [person] = (await jf.searchPeople('tomas')).Items;
  await jf.setFavorite(film.Id, true);
  await jf.setFavorite(person.Id, true);
  assert.deepEqual(names(await jf.favorites()), ['Paper Lanterns']);
  assert.deepEqual((await jf.favoritePeople()).map((p) => [p.Name, p.Type]), [['Tomas Reyes', 'Person']]);
  assert.equal((await jf.item(film.Id)).UserData?.IsFavorite, true);
  await jf.setFavorite(film.Id, false);
  await jf.setFavorite(person.Id, false);
  assert.deepEqual([await jf.favorites(), await jf.favoritePeople()], [[], []]);
});

test('watched, and where something was left', async () => {
  const film = await named(jf, 'Northbound');
  await jf.setPlayed(film.Id, true);
  assert.equal((await jf.item(film.Id)).UserData?.Played, true);
  await jf.setPlayed(film.Id, false);
  await watch(film, 200);
  const left = await jf.item(film.Id);
  assert.equal(left.UserData?.Played, false);
  assert.equal(carryOn(left)! / TICKS, 200);
  await watch(film, 355);
  const over = await jf.item(film.Id);
  assert.equal(over.UserData?.Played, true, 'as good as over is watched');
  assert.equal(carryOn(over), undefined);
  await jf.setPlayed(film.Id, false);
});

test('the watchlist: saved on one device, there on another, and gone once it’s watched', async () => {
  const [film, show, plain] = [await named(jf, 'Northbound'), await named(jf, 'Harbor Lights'), await named(jf, PLAIN)];
  const list = async (as = jf) => names(watchlist(await as.saved(), (await row(as)).cards));
  const now = Date.now();
  assert.deepEqual(await list(), []);
  await jf.setSaved(film.Id, savedAs(now - 5000, false));
  await jf.setSaved(show.Id, savedAs(now, false));
  assert.deepEqual(await list(await signIn('api', 'another device')), ['Harbor Lights', 'Northbound'], 'the last one saved is first');
  // To the second, and nothing else about it has changed.
  const kept = (await jf.item(film.Id)).UserData!;
  assert.equal(savedAt(kept.Rating), Math.floor((now - 5000) / 1000));
  assert.deepEqual([kept.Played, kept.IsFavorite, kept.PlaybackPositionTicks], [false, false, 0]);

  await watch(film, 100);
  assert.deepEqual(await list(), ['Harbor Lights'], 'it’s in Continue Watching while it’s being watched');
  await watch(film, 355);
  assert.equal((await jf.item(film.Id)).UserData?.Rating, kept.Rating, 'watching it leaves the number as it is');
  assert.deepEqual(await list(), ['Harbor Lights'], 'and it has been watched');
  // To be watched again.
  await jf.setSaved(film.Id, savedAs(Date.now() + 1000, true));
  assert.deepEqual(await list(), ['Northbound', 'Harbor Lights']);
  await new Promise((r) => setTimeout(r, 2100));
  await watch(film, 355);
  assert.deepEqual(await list(), ['Harbor Lights']);
  await jf.setPlayed(film.Id, false);

  await jf.setPlayed(show.Id, true);
  assert.deepEqual(await list(), ['Northbound'], 'a show that’s watched goes, and a film that’s unwatched again is back');
  await jf.setPlayed(show.Id, false);

  // What other apps do for the same.
  await jf.post(`/UserItems/${plain.Id}/Rating?userId=${jf.s.userId}&likes=true`);
  assert.deepEqual((await list()).at(-1), PLAIN);
  for (const it of [film, show, plain]) await jf.setSaved(it.Id, undefined);
  assert.deepEqual(await jf.saved(), []);
  assert.equal(isSaved((await jf.item(film.Id)).UserData!), false);
});

test('Continue Watching lets go of what’s taken out, on every device, until it’s played again', async () => {
  const [film, plain, one, two] = [await named(jf, 'Northbound'), await named(jf, PLAIN), await named(jf, 'Fog Bank'), await named(jf, 'Low Water')];
  await watch(plain, 100);
  await watch(one, 328);
  await new Promise((r) => setTimeout(r, 1100));
  await watch(film, 100);
  let now = await row();
  assert.deepEqual(names(now.cards), ['Northbound', PLAIN, 'Low Water']);

  assert.deepEqual(await jf.removed(), []);
  const kept = await jf.takeOut(removal(now.cards[0], now.resume, now.next));
  assert.match(kept[0], new RegExp(`^${film.Id}\\|\\d{4}-\\d\\d-\\d\\dT\\d\\d:\\d\\d:\\d\\d\\|$`));
  await jf.takeOut(removal(now.cards[2], now.resume, now.next));
  assert.deepEqual(names((await row()).cards), [PLAIN]);
  // The account has it, wherever it's signed in.
  const other = await signIn('api', 'another device');
  assert.deepEqual(names((await row(other)).cards), [PLAIN]);
  // Nothing else about it has changed.
  assert.equal(carryOn(await jf.item(film.Id))! / TICKS, 100);
  assert.equal((await jf.nextEpisode(one.SeriesId!))?.Name, 'Low Water');
  // What other apps keep there is theirs.
  assert.equal((await jf.get<any>('/DisplayPreferences/marquee', { userId: jf.s.userId, client: 'another' })).CustomPrefs?.removedFromContinueWatching, undefined);

  await new Promise((r) => setTimeout(r, 1100));
  await watch(film, 150);
  assert.deepEqual(names((await row()).cards), ['Northbound', PLAIN], 'it was played again');
  await watch(two, 328);
  now = await row();
  assert.deepEqual(names(now.cards), ['Northbound', PLAIN, 'The Keeper'], 'another episode comes next');
});

test('an account that may not download is told so', async () => {
  const guest = await signIn('guest');
  assert.equal((await guest.item((await named(guest, 'Northbound')).Id)).CanDownload, false);
});

test('what can be skipped is asked for, if the server knows of that', async () => {
  const film = await named(jf, 'Northbound');
  if (since('10.10')) assert.deepEqual((await jf.get<{ Items: unknown[] }>(`/MediaSegments/${film.Id}`)).Items, []);
  else await assert.rejects(jf.get(`/MediaSegments/${film.Id}`), { status: 404 });
});

test('signed out is signed out', async () => {
  const gone = await signIn('api', 'a device that signs out');
  await gone.logout();
  let told = 0;
  const after = new Jellyfin(gone.s, () => told++);
  await assert.rejects(after.views(), { status: 401 });
  assert.equal(told, 1);
  assert.equal((await jf.views()).Items.length, 2, 'the others are still signed in');
});
