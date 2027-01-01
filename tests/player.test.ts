import assert from 'node:assert/strict';
import { test } from 'node:test';
import { blankState, carryOn, chapterAt, chapterFrom, fileForStills, following, followsOn, goesOnFrom, isHdr, knows, nearNext, previewOf, ReportQueue, shapeOf, titles, trickplayFor } from '../electron/playerInfo';
import type { PlayRequest } from '../electron/types';
import resuming from './examples/resuming.json';

const TICKS = 10_000_000;

test('reports arrive one after another, and a slow server isn’t flooded', async () => {
  const sent: string[] = [];
  const q = new ReportQueue();
  let letGo = () => {};
  const slow = new Promise<void>((r) => (letGo = r));
  assert.equal(q.pending, null);
  void q.add(async () => {
    await slow;
    sent.push('playing');
  });
  const left = q.add(async () => void sent.push('progress'), true);
  const failed = q.add(() => Promise.reject(new Error('no')));
  const last = q.add(async () => void sent.push('stopped'));
  await left;
  assert.equal(sent.length, 0, 'the regular one is left out while others wait');
  assert.ok(q.pending);
  letGo();
  await failed; // one that fails doesn't hold up the rest
  await last;
  assert.deepEqual(sent, ['playing', 'stopped']);
  assert.equal(q.pending, null);
  await q.add(async () => void sent.push('progress'), true);
  assert.deepEqual(sent, ['playing', 'stopped', 'progress']);
});

test('HDR', () => {
  const video = (o: object) => ({ MediaStreams: [{ Type: 'Audio' }, { Type: 'Video', ...o }] });
  assert.equal(isHdr(video({ VideoRange: 'HDR', VideoRangeType: 'HDR10' })), true);
  assert.equal(isHdr(video({ VideoRange: 'HDR', VideoRangeType: 'DOVI' })), true);
  assert.equal(isHdr(video({ VideoRange: 'SDR', VideoRangeType: 'SDR' })), false);
  assert.equal(isHdr(video({ VideoRange: 'Unknown', VideoRangeType: 'Unknown' })), false);
  assert.equal(isHdr(video({})), false);
  assert.equal(isHdr(undefined), false);
});

test('the picture’s size before the file is open, where the server’s numbers are the picture’s', () => {
  const video = (o: object) => ({ MediaStreams: [{ Type: 'Audio' }, { Type: 'Video', Width: 1920, Height: 804, ...o }] });
  assert.deepEqual(shapeOf(video({})), { width: 1920, height: 804 });
  assert.equal(shapeOf(video({ IsAnamorphic: true })), null);
  assert.equal(shapeOf(video({ Rotation: -90 })), null);
  assert.equal(shapeOf(video({ Height: undefined })), null);
  assert.equal(shapeOf(undefined), null);
});

test('after the last special there’s nothing', () => {
  const ep = (s: number, e: number) => ({ Id: `s${s}e${e}`, ParentIndexNumber: s, IndexNumber: e });
  // The server's list has the specials first.
  assert.equal(followsOn(ep(0, 2), ep(1, 1)), false);
  assert.equal(followsOn(ep(0, 1), ep(0, 2)), true);
  assert.equal(followsOn(ep(0, 2), ep(1, 5)), true, 'one set between two episodes is followed by the second');
  assert.equal(followsOn(ep(1, 4), ep(2, 1)), true);
  assert.equal(followsOn(ep(1, 4), ep(1, 4)), false);
  assert.equal(followsOn(ep(1, 4), undefined), false);
});

test('where a title carries on', () => {
  const left = (at: number, length = 3600) => ({ RunTimeTicks: length * TICKS, UserData: { PlaybackPositionTicks: at * TICKS } });
  assert.equal(carryOn(left(600)), 600 * TICKS);
  assert.equal(carryOn(left(30)), undefined, 'the first half minute is the start');
  assert.equal(carryOn(left(31)), 31 * TICKS);
  assert.equal(carryOn(left(3590)), undefined, 'nothing left to see');
  assert.equal(carryOn({ UserData: { PlaybackPositionTicks: 600 * TICKS } }), 600 * TICKS, 'length unknown');
  assert.equal(carryOn({}), undefined);
  assert.equal(carryOn(undefined), undefined);
});

for (const x of resuming as { what: string; at: number; length: number; lastPlayed?: string; now: string; from: number }[])
  test(x.what, () => {
    const item = { RunTimeTicks: x.length * TICKS, UserData: { PlaybackPositionTicks: x.at * TICKS, LastPlayedDate: x.lastPlayed } };
    assert.equal(goesOnFrom(item, Date.parse(x.now)) ?? 0, x.from * TICKS);
  });

test('the next episode is made ready near the end, once this one is here', () => {
  const s = { ...blankState(), duration: 1400, position: 1300, bufferedTo: 1400 };
  assert.equal(nearNext(s), false);
  assert.equal(nearNext({ ...s, position: 1345 }), true);
  assert.equal(nearNext({ ...s, prompt: { kind: 'next', title: '', code: '', auto: true } }), true, 'it’s offered already');
  assert.equal(nearNext({ ...s, position: 1345, bufferedTo: 1348 }), false, 'the connection has enough to do');
  assert.equal(nearNext({ ...s, position: 1345, bufferedTo: 1356 }), true);
  assert.equal(nearNext({ ...s, position: 1398, bufferedTo: 1399.5 }), true);
  assert.equal(nearNext({ ...s, position: 1345, paused: true }), false);
  assert.equal(nearNext(blankState()), false);

  const session = { server: 'http://nas', userId: 'u' } as PlayRequest['session'];
  const next = { Id: 'e2', Type: 'Episode', Name: 'Two', SeriesName: 'The Show', RunTimeTicks: 1400 * TICKS, UserData: { PlaybackPositionTicks: 300 * TICKS } };
  const req = following({ req: { session, itemId: 'e1', subtitleIndex: 4 }, next });
  assert.deepEqual([req.session, req.itemId, req.startTicks, req.subtitleIndex, req.preview!.title], [session, 'e2', 300 * TICKS, undefined, 'The Show']);
});

test('what a screen has of a title is enough when it’s all of it', () => {
  const req = (item?: object) => ({ session: {}, itemId: 'm', item }) as PlayRequest;
  assert.equal(knows(req()), false);
  assert.equal(knows(req({ MediaSources: [{}] })), false, 'as lists have it');
  assert.equal(knows(req({ Chapters: [], MediaSources: [] })), false);
  assert.equal(knows(req({ Chapters: [], MediaSources: [{}] })), true);
});

test('chapters', () => {
  const starts = [0, 60, 120];
  assert.equal(chapterFrom(starts, 10, 1), 60);
  assert.equal(chapterFrom(starts, 130, 1), undefined, 'none after the last');
  assert.equal(chapterFrom(starts, 70, -1), 60, 'back to its start');
  assert.equal(chapterFrom(starts, 61, -1), 0, 'it has only just begun: the one before');
  assert.equal(chapterFrom(starts, 1, -1), 0);
  const s = { chapters: starts, chapterNames: ['Opening', ' The Harbor ', ''] };
  assert.deepEqual([5, 60, 125].map((t) => chapterAt(s, t)), ['Opening', 'The Harbor', '']);
  assert.equal(chapterAt({ chapters: starts }, 5), '');
});

test('titles', () => {
  const ep = { Type: 'Episode', Name: 'Signal Fire', SeriesName: 'Harbor Lights', ParentIndexNumber: 1, IndexNumber: 2 };
  assert.deepEqual(titles(ep), { title: 'Harbor Lights', subtitle: 'S1 · E2 · Signal Fire' });
  assert.deepEqual(titles({ ...ep, IndexNumber: undefined }), { title: 'Harbor Lights', subtitle: 'Signal Fire' });
  assert.deepEqual(titles({ Type: 'Movie', Name: 'Low Tide', ProductionYear: 2023 }), { title: 'Low Tide', subtitle: '2023' });
});

test('what the player shows before the server answers', () => {
  const p = previewOf('http://server', { Id: 'm', Type: 'Movie', Name: 'Low Tide', ProductionYear: 2023, RunTimeTicks: 90 * TICKS, BackdropImageTags: ['a b'] });
  assert.deepEqual(p, {
    title: 'Low Tide',
    subtitle: '2023',
    backdrop: 'http://server/Items/m/Images/Backdrop?tag=a%20b&quality=90&maxWidth=1920',
    duration: 90,
  });
  const ep = { Id: 'e', Type: 'Episode', Name: 'One', SeriesName: 'Show', ParentBackdropItemId: 's', ParentBackdropImageTags: ['t'] };
  assert.match(previewOf('', ep).backdrop!, /^\/Items\/s\/Images\/Backdrop\?tag=t/);
  assert.equal(previewOf('', { ...ep, ParentBackdropImageTags: [] }).backdrop, undefined);
  assert.equal(blankState({ title: 'x' }).title, 'x');
  assert.equal(blankState().opening, true);
});

test('seek bar thumbnails', () => {
  const size = { Width: 320, Height: 180, TileWidth: 10, TileHeight: 10, ThumbnailCount: 50, Interval: 10_000 };
  const id = 'a1b2c3d4e5f60718293a4b5c6d7e8f90';
  const item = { Trickplay: { [id]: { 160: { ...size, Width: 160 }, 480: { ...size, Width: 480 }, 320: size } } };
  assert.deepEqual(trickplayFor(item, id), { sourceId: id, width: 320, view: { width: 320, height: 180, cols: 10, rows: 10, count: 50, interval: 10_000 } });
  assert.equal(trickplayFor(item, 'a1b2c3d4-e5f6-0718-293a-4b5c6d7e8f90')?.sourceId, id, 'ids match with or without dashes');
  assert.equal(trickplayFor({ Trickplay: { [id]: { 160: { ...size, Width: 160 } } } }, id)?.width, 160, 'only small ones: the largest');
  assert.equal(trickplayFor(item, 'other'), undefined);
  assert.equal(trickplayFor({}, id), undefined);
  assert.equal(trickplayFor({ Trickplay: { [id]: { 320: { ...size, ThumbnailCount: 0 } } } }, id), undefined);
});

test('pictures out of the file only where they would be right', () => {
  const file = (VideoRangeType?: string, IsRemote = false) => ({ IsRemote, MediaStreams: [{ Type: 'Video', VideoRangeType }] });
  for (const range of [undefined, 'SDR', 'HDR10', 'HLG', 'DOVIWithHDR10']) assert.equal(fileForStills(file(range), 'http://nas/1'), 'http://nas/1');
  assert.equal(fileForStills(file('DOVI'), 'http://nas/1'), undefined, 'Dolby Vision’s own colours');
  assert.equal(fileForStills(file('SDR', true), 'http://nas/1'), undefined, 'another server’s');
  assert.equal(fileForStills({ MediaStreams: [{ Type: 'Audio' }] }, 'http://nas/1'), undefined, 'no video');
  assert.equal(fileForStills(undefined, 'http://nas/1'), undefined);
});
