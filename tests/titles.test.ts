// The same rules as Android's (core, TitlesTest.kt).
import assert from 'node:assert/strict';
import { beforeEach, test } from 'node:test';
import type { Item, Jellyfin, UserData } from '../src/api/jellyfin';
import { forget, known, learn, learnDownload, refreshTitles, setFavorite, setPlayed, setSaved, userData } from '../src/titles';
import { isSaved } from '../src/watchlist';

beforeEach(forget);

const now = () => performance.now();
const film = (data?: UserData, more: Partial<Item> = {}) => ({ Id: 'm', Name: 'Low Tide', Type: 'Movie', UserData: data, ...more }) as Item;
const show = { Id: 's', Name: 'Show', Type: 'Series', UserData: { UnplayedItemCount: 2 } } as Item;
const season = { Id: 's1', Name: 'Season 1', Type: 'Season', SeriesId: 's', UserData: { UnplayedItemCount: 2 } } as Item;
const ep = (n: number) => ({ Id: `e${n}`, Name: `Ep ${n}`, Type: 'Episode', SeriesId: 's', SeasonId: 's1', UserData: { Played: false, PlaybackPositionTicks: 500 } }) as Item;
/** A server that does what it's told, and says no when `no` is set. */
const server = (no = false) => {
  const asked: string[][] = [];
  const answer = async () => {
    if (no) throw new Error('no');
  };
  return { asked, jf: { setPlayed: answer, setFavorite: answer, setSaved: answer, byIds: async (ids: string[]) => void asked.push(ids) } as unknown as Jellyfin };
};

test('older answers never replace newer ones', () => {
  const early = now();
  learn([film({ Played: true })], early + 10);
  learn([film({ Played: false })], early);
  assert.equal(userData(film()).Played, true);
  learn([film({ Played: false })], early + 20);
  assert.equal(userData(film()).Played, false);
});

test('a list doesn’t forget what the title page knew', () => {
  learn([film(undefined, { Overview: 'A long story' })], now(), true);
  learn([film({ Played: true })], now());
  const { item, whole } = known('m');
  assert.equal(item?.Overview, 'A long story');
  assert.equal(item?.UserData?.Played, true);
  assert.equal(whole, true);
  assert.deepEqual(known('other'), { item: undefined, whole: false });
});

test('marking a show marks its episodes at once', async () => {
  learn([show, season, ep(1), ep(2)], now());
  const { jf, asked } = server();
  const done = setPlayed(jf, show, true);
  // Before the server has said anything.
  for (const it of [ep(1), ep(2)]) assert.deepEqual(userData(it), { Played: true, PlaybackPositionTicks: 0 });
  assert.equal(userData(season).UnplayedItemCount, 0);
  await done;
  assert.deepEqual(asked, [['s', 's1']], 'how many are left is the server’s to say');
});

test('goes back when the server says no', async () => {
  learn([film({ PlaybackPositionTicks: 700, IsFavorite: true })], now());
  const { jf } = server(true);
  const done = setPlayed(jf, film(), true);
  assert.equal(userData(film()).Played, true);
  await assert.rejects(done);
  assert.deepEqual(userData(film()), { PlaybackPositionTicks: 700, IsFavorite: true });
  await assert.rejects(setFavorite(jf, film(), false));
  assert.equal(userData(film()).IsFavorite, true);
});

test('an answer from before a change is left aside', async () => {
  learn([film({ IsFavorite: false })], now());
  const asked = now();
  const done = setFavorite(server().jf, film(), true);
  learn([film({ IsFavorite: false })], asked + 0.001);
  assert.equal(userData(film()).IsFavorite, true);
  await done;
  learn([film({ IsFavorite: false })], asked);
  assert.equal(userData(film()).IsFavorite, true);
});

test('where a download was left counts like news from the server', () => {
  learn([film({ PlaybackPositionTicks: 100, IsFavorite: true })], now());
  learnDownload({ itemId: 'm', positionTicks: 900, played: false } as any, now() + 1);
  assert.deepEqual(userData(film()), { PlaybackPositionTicks: 900, Played: false, IsFavorite: true });
  learnDownload({ itemId: 'm', positionTicks: 1, played: false } as any, 0);
  assert.equal(userData(film()).PlaybackPositionTicks, 900);
});

test('after playing, the season and the show are asked too', async () => {
  learn([show, season, ep(1)], now());
  const { jf, asked } = server();
  await refreshTitles(jf, ['e1']);
  await refreshTitles(jf, []);
  assert.deepEqual(asked, [['e1', 's1', 's']]);
});

test('saved for later at once, and off again when the server says no', async () => {
  learn([film({ PlaybackPositionTicks: 700 })], now());
  const done = setSaved(server().jf, film(), true);
  assert.ok(isSaved(userData(film())), 'before the server has said anything');
  await done;
  assert.equal(userData(film()).PlaybackPositionTicks, 700);
  await assert.rejects(setSaved(server(true).jf, film(), false));
  assert.ok(isSaved(userData(film())), 'it’s still there');
  await setSaved(server().jf, film(), false);
  assert.ok(!isSaved(userData(film())));
});
