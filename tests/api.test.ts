import assert from 'node:assert/strict';
import { test } from 'node:test';
import { authHeader, cardLines, codecOf, countLabel, episodeLabel, findServer, formatDate, formatRuntime, itemLabel, Jellyfin, login, mediaBadges, progressPct, quickConnectStart, remaining, serverCandidates, setDeviceId, setDeviceName, yearOf, type Item } from '../src/api/jellyfin';
import { onReach } from '../src/reach';
import { json, serve } from './support/server';

(globalThis as any).window ??= globalThis;

const MIN = 600_000_000;
const item = (o: Partial<Item>) => ({ Id: 'x', Name: 'Name', Type: 'Movie', ...o }) as Item;

test('how many', () => {
  assert.deepEqual([0, 1, 2, 1500].map(countLabel), ['0 items', '1 item', '2 items', '1,500 items']);
});

test('lengths', () => {
  assert.deepEqual([undefined, 0, -5, MIN / 10, MIN * 42, MIN * 60, MIN * 112].map(formatRuntime), ['', '', '', '1m', '42m', '1h 0m', '1h 52m']);
});

test('how far along a title is', () => {
  const at = (min: number) => item({ RunTimeTicks: 100 * MIN, UserData: { PlaybackPositionTicks: min * MIN } });
  assert.equal(progressPct(at(25)), 25);
  assert.equal(remaining(at(25)), '1h 15m left');
  assert.equal(progressPct(at(0.4)), 0, 'it starts at its start');
  assert.equal(remaining(at(0.4)), '');
  assert.equal(remaining(at(99.9)), '');
});

test('dates are the server’s days', () => {
  // Midnight there, in our terms: the evening before, or the morning after.
  for (const iso of ['2022-01-07T00:00:00Z', '2022-01-06T16:00:00.0000000Z', '2022-01-07T05:00:00Z']) assert.equal(formatDate(iso), 'Jan 7, 2022', iso);
  assert.equal(yearOf('2021-12-31T16:00:00Z'), 2022);
  assert.equal(formatDate(undefined), '');
  assert.equal(formatDate('soon'), '');
});

test('what a card says', () => {
  const ep = item({ Type: 'Episode', Name: 'Fog Bank', SeriesName: 'Harbor Lights', ParentIndexNumber: 1, IndexNumber: 3 });
  assert.equal(episodeLabel(ep), 'S1 · E3');
  assert.deepEqual(cardLines(ep), { title: 'Harbor Lights', sub: 'S1 · E3 · Fog Bank' });
  assert.deepEqual(cardLines(item({ Type: 'Season', Name: 'Season 2', SeriesName: 'Harbor Lights', ProductionYear: 2024 })), { title: 'Harbor Lights', sub: 'Season 2 · 2024' });
  assert.deepEqual(cardLines(item({ Type: 'Episode', Name: 'Alone' })), { title: 'Alone', sub: '' });
  const film = item({ ProductionYear: 2023, RunTimeTicks: 100 * MIN, UserData: { PlaybackPositionTicks: 40 * MIN } });
  assert.equal(cardLines(film).sub, '2023');
  assert.equal(cardLines(film, true).sub, '1h 0m left');
  assert.equal(itemLabel(ep), 'Harbor Lights · Fog Bank');
  assert.equal(itemLabel(film), 'Name');
});

test('badges', () => {
  const src = (video: object, ...rest: object[]) => ({ MediaStreams: [{ Type: 'Video', ...video }, ...rest] }) as any;
  assert.deepEqual(
    mediaBadges(src({ Width: 3840, Codec: 'hevc', VideoRangeType: 'DOVIWithHDR10' }, { Type: 'Audio', Codec: 'truehd', Profile: 'Dolby TrueHD + Dolby Atmos', Channels: 8 }, { Type: 'Subtitle' })),
    ['4K', 'Dolby Vision', 'Atmos', '7.1', 'CC'],
  );
  assert.deepEqual(mediaBadges(src({ Width: 1920, Codec: 'h264', VideoRange: 'SDR' }, { Type: 'Audio', Codec: 'aac', Channels: 2 })), ['1080p', 'AAC', 'Stereo']);
  assert.deepEqual(mediaBadges(undefined), []);
  // The codec is for the file's own line, not a badge.
  assert.equal(codecOf(src({ Codec: 'hevc' })), 'HEVC');
  assert.equal(codecOf(src({ Codec: 'h264' })), 'H.264');
});

test('the addresses tried for what was typed', () => {
  assert.deepEqual(serverCandidates(' https://media.example.com/ '), ['https://media.example.com']);
  assert.deepEqual(serverCandidates('media.example.com'), ['https://media.example.com', 'http://media.example.com:8096', 'http://media.example.com']);
  assert.deepEqual(serverCandidates('example.com/jellyfin/'), ['https://example.com/jellyfin', 'http://example.com:8096/jellyfin', 'http://example.com/jellyfin']);
  assert.deepEqual(serverCandidates('nas:8096'), ['http://nas:8096', 'https://nas:8096']);
  assert.deepEqual(serverCandidates('nas:8920'), ['https://nas:8920', 'http://nas:8920']);
});

test('finds the server, also where it moved to', async (t) => {
  const info = { ServerName: 'Home', Version: '10.11.0', Id: 'abc' };
  const real = await serve(t, (_, res) => json(res, info));
  const moved = await serve(t, (q, res) => res.writeHead(302, { Location: real.url + q.path }).end());
  assert.deepEqual(await findServer(real.url), { server: real.url, info });
  assert.equal((await findServer(moved.url)).server, real.url, 'signing in has to go to where it is now');
  // "http://" is left out, as people do.
  assert.equal((await findServer(real.url.replace('http://', ''))).server, real.url);
});

test('says what’s wrong with an address', async (t) => {
  const other = await serve(t, (_, res) => res.end('<h1>Welcome to nginx!</h1>'));
  await assert.rejects(findServer(other.url), { message: 'That address answers, but it isn’t a Jellyfin server.' });
  other.close();
  await assert.rejects(findServer(other.url), { message: 'Couldn’t reach the server.' });
});

test('signing in', async (t) => {
  setDeviceId('device-1');
  setDeviceName('A "test"');
  const s = await serve(t, (_, res) => json(res, { AccessToken: 'secret', User: { Id: 'u1', Name: 'Ann' } }));
  assert.deepEqual(await login(s.url, 'ann', 'pw'), { server: s.url, token: 'secret', userId: 'u1', userName: 'Ann' });
  assert.equal(s.asked[0].path, '/Users/AuthenticateByName');
  assert.deepEqual(JSON.parse(s.asked[0].body), { Username: 'ann', Pw: 'pw' });
  assert.equal(s.asked[0].headers.authorization, 'MediaBrowser Client="Marquee", Device="A test", DeviceId="device-1", Version="0.0.0"');
  assert.match(authHeader('secret'), /, Token="secret"$/);
  s.answer = (_, res) => json(res, {}, 401);
  await assert.rejects(login(s.url, 'ann', 'wrong'), { message: 'That username and password don’t match.', status: 401 });
  // A server before 10.9 wants Quick Connect asked for another way.
  s.answer = (q, res) => (q.method === 'POST' ? json(res, {}, 405) : json(res, { Secret: 's', Code: '123456' }));
  assert.equal((await quickConnectStart(s.url)).Code, '123456');
});

test('a request says whether the server is there, and when the sign-in has ended', async (t) => {
  const news: string[] = [];
  t.after(onReach((n) => news.push(n)));
  let signedOut = 0;
  const s = await serve(t, (_, res) => json(res, { Items: [] }));
  const jf = new Jellyfin({ server: s.url, token: 't', userId: 'u', userName: 'Ann' }, () => signedOut++);
  await jf.get('/Items', { a: 1, b: undefined, c: '' });
  assert.equal(s.asked[0].path, '/Items?a=1');
  s.answer = (_, res) => json(res, {}, 500);
  await assert.rejects(jf.get('/Items'), { message: 'The server ran into a problem (error 500).' });
  assert.deepEqual(news, [], 'an answer that says no is an answer');
  s.answer = (_, res) => json(res, {}, 401);
  await assert.rejects(jf.get('/Items'), { status: 401 });
  assert.equal(signedOut, 1);
  s.close();
  await assert.rejects(jf.get('/Items'), { message: 'Couldn’t reach the server.', unreachable: true });
  await assert.rejects(jf.get('/Items'));
  assert.deepEqual(news, ['away'], 'told once');
});

test('what was taken out of Continue Watching is kept with the account', async (t) => {
  // As Jellyfin has them: more than what was put in, and all of it is wanted back.
  let prefs: any = { Id: 'x', SortBy: 'SortName', CustomPrefs: { skipForwardLength: '30000' } };
  const s = await serve(t, (r, res) => {
    if (r.method !== 'POST') return json(res, prefs);
    prefs = JSON.parse(r.body);
    res.writeHead(204).end();
  });
  const jf = new Jellyfin({ server: s.url, userId: 'me', token: 'k', userName: '' });
  assert.deepEqual(await jf.removed(), []);
  await Promise.all([jf.takeOut('film|2026-12-30T20:00:00|'), jf.takeOut('show||e5')]);
  assert.deepEqual(await jf.removed(), ['film|2026-12-30T20:00:00|', 'show||e5']);
  assert.deepEqual([prefs.SortBy, prefs.CustomPrefs.skipForwardLength], ['SortName', '30000']);
  // Another device took one out meanwhile.
  prefs.CustomPrefs.removedFromContinueWatching += ',other||o2';
  const all = ['show||e5', 'other||o2', 'film|2026-12-31T20:00:00|'];
  assert.deepEqual(await jf.takeOut(all[2]), all);
  assert.deepEqual(await jf.removed(), all);
  assert.ok(s.asked.every((r) => r.path === '/DisplayPreferences/marquee?userId=me&client=Marquee'));
  // One that doesn't get through doesn't hold up the next.
  const answer = s.answer;
  s.answer = (_r, res) => json(res, {}, 500);
  await assert.rejects(jf.takeOut('a||'));
  s.answer = answer;
  await jf.takeOut('b||');
  assert.equal((await jf.removed()).at(-1), 'b||');
});

test('a page asked for ahead isn’t asked for again, until something changes', async (t) => {
  const server = await serve(t, (_, res) => json(res, { Id: 'm', Name: 'Paper Lanterns', Type: 'Movie' }));
  const jf = new Jellyfin({ server: server.url, serverName: 'S', userId: 'u', userName: 'U', token: 't' } as any);
  jf.ahead(item({ Id: 'm' }));
  assert.equal((await jf.item('m')).Name, 'Paper Lanterns');
  assert.equal(server.asked.length, 1);
  await jf.item('m');
  assert.equal(server.asked.length, 2, 'it’s used once');
  jf.ahead(item({ Id: 'm' }));
  jf.changed();
  await jf.item('m');
  assert.equal(server.asked.length, 4);
});

test('a search that finds nothing by its letters finds what was probably meant', async (t) => {
  const films = [
    item({ Id: 'a', Name: 'Spider-Man' }), item({ Id: 'b', Name: 'Iron Man' }), item({ Id: 'c', Name: 'Le Fabuleux Destin', OriginalTitle: 'Amélie' }),
    item({ Id: 'd', Name: '流浪地球' }), item({ Id: 'e', Name: 'Crouching Tiger', OriginalTitle: '臥虎藏龍' }), item({ Id: 'f', Name: 'Long Way Home' }), item({ Id: 'g', Name: '恐龙' }),
  ];
  let names = 0;
  const server = await serve(t, (asked, res) => {
    const q = new URL(asked.path, 'http://x').searchParams;
    const [term, ids] = [q.get('searchTerm')?.toLowerCase(), q.get('ids')?.split(',')];
    if (!term && !ids) names++;
    const Items = ids ? films.filter((f) => ids.includes(f.Id)) : term ? films.filter((f) => f.Name.toLowerCase().includes(term)) : films;
    json(res, { Items, TotalRecordCount: Items.length });
  });
  const jf = new Jellyfin({ server: server.url, serverName: 'S', userId: 'u', userName: 'U', token: 't' } as any);
  const found = async (term: string) => (await jf.search(term)).Items.map((it) => it.Id);
  jf.readyNames();
  assert.deepEqual(await found('iron'), ['b']);
  assert.deepEqual([await found('spiderman'), await found('amelie'), await found('zebra')], [['a'], ['c'], []]);
  // In Chinese by how it's said, after what has the word in it, and never twice.
  assert.deepEqual([await found('liulang'), await found('wohucanglong'), await found('long'), await found('恐龍')], [['d'], ['e'], ['f', 'e', 'g'], ['g']]);
  assert.equal(names, 1, 'they’re kept');
});
