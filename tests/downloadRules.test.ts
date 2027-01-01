// The same rules as Android's (core, DownloadsTest.kt).
import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  actionLabel, ACTS_ON, containerExt, downloadBaseName, downloadError, downloadGroups, downloadLine, formatBytes, fraction, isActive, isDownloadable,
  needsHelp, nextDownloadedEpisode, placeOf, positionSync, pressed, readDownloads, removedLine, roomFor, seasonGroups, sortDownloads, SPARE_BYTES,
  stretch, subtitlesToSave, timeLeft, withPlace,
} from '../electron/downloadRules';
import type { DownloadEntry, DownloadState } from '../electron/types';

const ep = (id: string, season: number, n: number, series = 'show') => ({ Id: id, Name: `Ep ${n}`, Type: 'Episode', SeriesId: series, SeriesName: 'Show', ParentIndexNumber: season, IndexNumber: n });
const entry = (item: any, o: Partial<DownloadEntry> = {}): DownloadEntry => ({
  itemId: item.Id, server: 's', userId: 'u', item, sourceId: 'src', folder: '/x', file: 'x.mkv', state: 'done', bytes: 0, total: 0,
  subtitles: [], positionTicks: 0, played: false, unsynced: false, positionAt: 0, addedAt: 0, ...o,
});

test('file names are safe everywhere', () => {
  const name = (o: object) => downloadBaseName({ Type: 'Movie', ...o });
  assert.equal(name({ Name: 'Spider-Man: Into the Spider/Verse?', ProductionYear: 2018 }), 'Spider-Man Into the Spider Verse (2018)');
  assert.equal(downloadBaseName({ Type: 'Episode', Name: 'Fog Bank', SeriesName: 'Harbor Lights', ParentIndexNumber: 1, IndexNumber: 3 }), 'Harbor Lights - S1 E3 - Fog Bank');
  assert.equal(name({ Name: 'CON' }), 'CON_', 'Windows keeps that name for itself');
  assert.equal(name({ Name: 'Trailing dots...' }), 'Trailing dots');
  assert.equal(name({ Name: '???' }), 'video');
  assert.equal(name({ Name: '../../etc/passwd' }), '.. .. etc passwd');
  assert.equal(name({ Name: '千と千尋の神隠し', ProductionYear: 2001 }), '千と千尋の神隠し (2001)');
  assert.ok(name({ Name: 'x'.repeat(200) }).length <= 80);
  assert.deepEqual(['mov,mp4,m4a,3gp', 'matroska,webm', 'avi', undefined, '../x'].map(containerExt), ['mp4', 'mkv', 'avi', 'mkv', 'x']);
});

test('text subtitles come along, pictures can’t', () => {
  const source = {
    MediaStreams: [
      { Type: 'Audio', Index: 1 },
      { Type: 'Subtitle', Index: 2, Codec: 'subrip', IsExternal: true },
      { Type: 'Subtitle', Index: 3, Codec: 'ass', IsExternal: true },
      { Type: 'Subtitle', Index: 4, Codec: 'PGSSUB', IsExternal: true },
      { Type: 'Subtitle', Index: 5, Codec: 'mov_text', IsExternal: false, IsTextSubtitleStream: true },
      { Type: 'Subtitle', Index: 6, Codec: 'odd', IsExternal: true, IsTextSubtitleStream: false },
    ],
  };
  assert.deepEqual(subtitlesToSave(source, false), [{ index: 2, format: 'srt' }, { index: 3, format: 'ass' }]);
  assert.deepEqual(subtitlesToSave(source, true).map((s) => s.index), [2, 3, 5], 'also from inside the file for a player that can’t read them there');
  assert.deepEqual(subtitlesToSave(undefined, true), []);
});

test('what can be downloaded', () => {
  const film = { Type: 'Movie', MediaSources: [{}] };
  assert.equal(isDownloadable(film), true);
  assert.equal(isDownloadable({ ...film, CanDownload: false }), false);
  assert.equal(isDownloadable({ ...film, MediaSources: [{ IsRemote: true }] }), false);
  assert.equal(isDownloadable({ ...film, Type: 'Series' }), false);
  assert.equal(isDownloadable({ ...film, MediaSources: [] }), false);
});

test('lines and sizes read well', () => {
  assert.deepEqual([-1, 512e3, 740e6, 9.8e9, 48.3e9].map(formatBytes), ['0 KB', '512 KB', '740 MB', '9.8 GB', '48 GB']);
  const e = entry({ Id: 'm', Type: 'Movie', RunTimeTicks: 90 * 600_000_000 }, { state: 'downloading', bytes: 420e6, total: 1e9 });
  const line = (o: Partial<DownloadEntry>, perSecond = 0) => downloadLine({ ...e, ...o }, perSecond);
  assert.equal(line({}), '42% of 1.0 GB');
  assert.equal(line({}, 1e6), '42% of 1.0 GB · 10m left');
  assert.equal(line({ total: 0 }), '420 MB so far');
  assert.equal(line({ state: 'paused' }), 'Paused · 42% of 1.0 GB');
  assert.equal(line({ state: 'paused', bytes: 0 }), 'Paused');
  assert.equal(line({ state: 'waiting' }), 'Waiting for a connection');
  assert.equal(line({ state: 'retrying' }), 'Waiting for the server');
  assert.equal(line({ state: 'done' }), '1h 30m · 1.0 GB');
  assert.equal(line({ state: 'done', away: true }), 'Its drive isn’t connected');
  assert.equal(line({ state: 'failed', error: downloadError(403) }), 'The server doesn’t allow downloads for your account.');
  assert.equal(timeLeft(1e6, 1e6), '1m left');
  assert.equal(timeLeft(10e9, 1e6), '2h 47m left');
  assert.equal(timeLeft(10e9, 0), '');
  assert.equal(fraction({ ...e, total: 0 }), undefined);
});

test('which go on by themselves, and which need help', () => {
  const states = ['queued', 'downloading', 'waiting', 'retrying', 'stopped', 'paused', 'done', 'failed'] as const;
  assert.deepEqual(states.filter((state) => !isActive({ state })), ['paused', 'done', 'failed']);
  assert.deepEqual(states.filter((state) => needsHelp(entry({ Id: 'x' }, { state }))), ['failed']);
  assert.ok(needsHelp(entry({ Id: 'x' }, { away: true })));
});

test('those still coming are listed first, then by show and episode', () => {
  const list = [
    entry(ep('b', 1, 2)),
    entry(ep('a', 1, 1)),
    entry({ Id: 'apple', Name: 'Apple', Type: 'Movie' }),
    entry({ Id: 'late', Name: 'A', Type: 'Movie' }, { state: 'downloading', addedAt: 2 }),
    entry({ Id: 'early', Name: 'Z', Type: 'Movie' }, { state: 'failed', addedAt: 1 }),
  ];
  assert.deepEqual(sortDownloads(list).map((e) => e.itemId), ['early', 'late', 'apple', 'a', 'b']);
});

test('the next downloaded episode', () => {
  const list = [
    entry(ep('s1e1', 1, 1)), entry(ep('s1e4', 1, 4)), entry(ep('s2e1', 2, 1)), entry(ep('other', 1, 2, 'other')),
    entry(ep('s1e3', 1, 3), { state: 'downloading' }), entry(ep('s1e2', 1, 2), { away: true }), entry(ep('s0e2', 0, 2)),
  ];
  const after = (season: number, n: number) => nextDownloadedEpisode(list, ep('x', season, n))?.Id;
  assert.equal(after(1, 1), 's1e4', 'those not here are passed over');
  assert.equal(after(1, 4), 's2e1');
  assert.equal(after(2, 1), undefined);
  assert.equal(after(0, 1), 's0e2');
  assert.equal(after(0, 2), undefined, 'nothing follows the last special');
});

test('the newer place wins', () => {
  const at = Date.parse('2025-12-19T08:00:15.758Z');
  const e = entry(ep('a', 1, 2), { positionTicks: 600, positionAt: at });
  const there = (ticks: number, LastPlayedDate?: string, Played = false) => ({ UserData: { PlaybackPositionTicks: ticks, Played, LastPlayedDate } });
  const [before, after] = ['2025-12-19T08:00:14.0000000Z', '2025-12-19T08:00:17.0000000Z'];
  // Watched here without a connection.
  const here = { ...e, unsynced: true };
  assert.equal(positionSync(here, there(100, before), at + 5000), 'send');
  assert.equal(positionSync(here, there(0), at + 5000), 'send');
  assert.equal(positionSync(here, there(900, after), at + 5000), 'adopt');
  // Watched somewhere else since.
  assert.equal(positionSync(e, there(900, after), at + 5000), 'adopt');
  assert.equal(positionSync(e, there(0, after, true), at + 5000), 'adopt');
  assert.equal(positionSync(e, there(600, after), at + 5000), 'nothing');
  // Played here since the question was asked, or nothing said about it.
  assert.equal(positionSync(e, there(100, before), at - 5000), 'nothing');
  assert.equal(positionSync(e, {}, at + 5000), 'nothing');
});

test('a list that’s partly unreadable keeps the rest', () => {
  const list = [entry(ep('a', 1, 1)), entry(ep('b', 1, 2), { stamp: '"abc"', state: 'paused' })];
  const text = JSON.stringify({ entries: list });
  assert.deepEqual(readDownloads(text), { entries: JSON.parse(text).entries, follows: [], whole: true });
  const odd = readDownloads(text.replace('"itemId":"a"', '"itemId":{}'));
  assert.equal(odd.whole, false);
  assert.deepEqual(odd.entries.map((e) => e.itemId), ['b']);
  assert.deepEqual(readDownloads('{"entries":[{'), { entries: [], follows: [], whole: false });
  assert.deepEqual(readDownloads(''), { entries: [], follows: [], whole: false });
  const shows = { entries: [], follows: [{ userId: 'u', seriesId: 'show', skip: ['a', 1] }, { userId: 'u' }, null, { userId: 'u', seriesId: 'b', at: 3 }] };
  assert.deepEqual(readDownloads(JSON.stringify(shows)).follows, [{ userId: 'u', seriesId: 'show', skip: ['a', '1'] }, { userId: 'u', seriesId: 'b', skip: [] }]);
});

test('places are kept apart, and the newer one counts', () => {
  const e = entry(ep('a', 1, 1), { positionTicks: 100, positionAt: 1000 });
  const later = placeOf({ ...e, positionTicks: 700, unsynced: true, positionAt: 9000 });
  assert.equal(withPlace(e, later).positionTicks, 700);
  assert.equal(withPlace(e, later).unsynced, true);
  assert.equal(withPlace({ ...e, positionAt: 10_000 }, later).positionTicks, 100);
  assert.equal(withPlace(e, undefined), e);
});

// ---------- Choosing several at once ----------

const STATES: (DownloadState | undefined)[] = [undefined, 'queued', 'downloading', 'waiting', 'retrying', 'stopped', 'paused', 'done', 'failed'];

test('Downloads offers what’s watched, and each show with more than one', () => {
  const film = (Id: string) => ({ Id, Name: Id, Type: 'Movie' });
  const show = (id: string, name: string) => ({ ...ep(id, 1, 1, name), SeriesName: name });
  const list = [
    entry(show('z1', 'Zebra')), entry(film('m1'), { played: true }), entry(show('a1', 'apple')), entry(show('z2', 'Zebra'), { state: 'queued', played: true }),
    entry(show('a2', 'apple')), entry(show('one', 'Once')),
  ];
  assert.deepEqual(downloadGroups(list), [
    { name: 'All', ids: ['z1', 'm1', 'a1', 'z2', 'a2', 'one'] },
    { name: 'Watched', ids: ['m1'] }, // what’s on its way has no tick yet
    { name: 'apple', ids: ['a1', 'a2'] },
    { name: 'Zebra', ids: ['z1', 'z2'] },
  ]);
  // What all of them are says nothing.
  assert.deepEqual(downloadGroups(list.slice(0, 1)).map((g) => g.name), ['All']);
  assert.deepEqual(downloadGroups([list[0]!, list[3]!]).map((g) => g.name), ['All']);
  assert.deepEqual(downloadGroups([entry(film('m'), { played: true })]).map((g) => g.name), ['All']);
});

test('a season offers what isn’t watched yet, and what’s here', () => {
  const list = [
    { id: 'a', played: true, state: 'done' as const },
    { id: 'b', played: false, state: 'downloading' as const },
    { id: 'c', played: false },
  ];
  assert.deepEqual(seasonGroups(list), [
    { name: 'All', ids: ['a', 'b', 'c'] },
    { name: 'Unwatched', ids: ['b', 'c'] },
    { name: 'Downloaded', ids: ['a'] },
  ]);
  assert.deepEqual(seasonGroups(list.slice(1)).map((g) => g.name), ['All']);
});

test('a press chooses, and lets go again', () => {
  const after = (chosen: string[], ids: string[]) => [...pressed(new Set(chosen), ids)].sort();
  assert.deepEqual(after([], ['a']), ['a']);
  assert.deepEqual(after(['a', 'b'], ['a']), ['b']);
  // A group with some of it chosen gets the rest. What else is chosen stays.
  assert.deepEqual(after(['a', 'x'], ['a', 'b']), ['a', 'b', 'x']);
  assert.deepEqual(after(['a', 'b', 'x'], ['a', 'b']), ['x']);
  assert.deepEqual(stretch(['a', 'b', 'c', 'd'], 'b', 'd'), ['b', 'c', 'd']);
  assert.deepEqual(stretch(['a', 'b', 'c', 'd'], 'c', 'a'), ['a', 'b', 'c']);
  assert.deepEqual(stretch(['a', 'b'], 'gone', 'b'), ['b']);
  assert.deepEqual(stretch(['a', 'b'], undefined, 'b'), ['b']);
});

test('which of those chosen an action is for', () => {
  const on = (name: keyof typeof ACTS_ON) => STATES.filter(ACTS_ON[name]);
  assert.deepEqual(on('Download'), [undefined, 'failed']);
  assert.deepEqual(on('Pause'), ['queued', 'downloading', 'waiting', 'retrying', 'stopped']);
  assert.deepEqual(on('Resume'), ['paused', 'failed']);
  assert.deepEqual(on('Remove'), STATES.slice(1));
  assert.deepEqual([[0, 3], [2, 3], [3, 3], [0, 0]].map(([of, chosen]) => actionLabel('Pause', of!, chosen!)), ['Pause', 'Pause 2', 'Pause', 'Pause']);
});

test('says what was removed', () => {
  const e = (state: DownloadState) => entry({ Id: 'x', Name: 'Low Tide' }, { state });
  assert.equal(removedLine([e('done')], 'this computer'), 'Removed Low Tide from this computer');
  assert.equal(removedLine([e('failed')], 'this computer'), 'Removed Low Tide');
  assert.equal(removedLine([e('paused')], 'this computer'), 'Cancelled Low Tide');
  assert.equal(removedLine([e('done'), e('paused')], 'this computer'), 'Removed 2 downloads');
});

test('new downloads have the room that the others leave', () => {
  const list = [entry({ Id: 'a' }, { total: 5e9, bytes: 5e9 }), entry({ Id: 'b' }, { state: 'paused', total: 3e9, bytes: 1e9 }), entry({ Id: 'c' }, { state: 'failed', total: 9e9 })];
  assert.equal(roomFor(20e9, list), 18e9 - SPARE_BYTES);
});

test('a smaller copy, and one of a show’s next episodes, say what they are', () => {
  const e = entry({ Id: 'm', Type: 'Movie', RunTimeTicks: 90 * 600_000_000 }, { copy: { bitrate: 1, width: 1920, height: 1080 }, state: 'downloading', bytes: 420e6, total: 1e9 });
  assert.equal(downloadLine(e), '42% of about 1.0 GB', 'how large it gets is known once it’s made');
  assert.equal(downloadLine({ ...e, state: 'done' }), '1h 30m · 1080p · 1.0 GB');
  assert.equal(downloadLine({ ...e, state: 'done', auto: true, copy: undefined }), '1h 30m · 1.0 GB · Removed once watched');
});
