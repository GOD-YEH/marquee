// The same rules as Android's (core, SegmentsTest.kt).
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { findRepeated, findSegments, kindOfChapter, repeatedIn, segmentAt, segmentKey, segmentsFrom, skipLabel, skippedLabel, skipSummary, withChapters, type Segment, type SkipPrefs } from '../electron/segments';
import chapters from './examples/chapters.json';
import summaries from './examples/skipping.json';

const recap: Segment = { type: 'Recap', start: 0, end: 30 };
const intro: Segment = { type: 'Intro', start: 30, end: 90 };
const credits: Segment = { type: 'Outro', start: 1200, end: 1295 };
const at = (t: number, o: { segs?: Segment[]; prefs?: SkipPrefs; next?: boolean; done?: Segment[]; length?: number } = {}) =>
  segmentAt(t, o.length ?? 1300, o.segs ?? [recap, intro, credits], o.prefs, o.next ?? true, new Set(o.done?.map(segmentKey)));

test('keeps the kinds it knows, in order', () => {
  const seg = (Type: string, from: number, to: number) => ({ Type, StartTicks: from * 1e7, EndTicks: to * 1e7 });
  assert.deepEqual(segmentsFrom([seg('Outro', 100, 120), seg('Unknown', 0, 10), seg('Intro', 5, 20), seg('Recap', 30, 30)]), [
    { type: 'Intro', start: 5, end: 20 },
    { type: 'Outro', start: 100, end: 120 },
  ]);
  assert.deepEqual(segmentsFrom(undefined), []);
  assert.equal(skipLabel('Outro'), 'Skip Credits');
  assert.equal(skippedLabel('Intro'), 'Skipped Intro');
});

const parts = (list: (string | number)[][]) => list.map(([type, start, end]) => ({ type, start, end }) as Segment);

test('a chapter’s name says whether it’s one to skip', () => {
  for (const x of chapters.names) assert.equal(kindOfChapter(x.name) ?? null, x.is, x.name);
});

test('an episode’s chapters add what the server hasn’t marked', () => {
  for (const x of chapters.videos) {
    const item = { Type: x.type, RunTimeTicks: x.length * 1e7, Chapters: x.chapters.map(([at, Name]) => ({ StartPositionTicks: Number(at) * 1e7, Name: String(Name) })) };
    assert.deepEqual(withChapters(parts(x.marked), item), parts(x.parts), x.why);
  }
  assert.deepEqual(withChapters([intro], { Type: 'Episode' }), [intro]);
});

/** An episode whose chapters begin there. Without `names` they're what a server calls those that have none. */
const episode = (Id: string, length: number, starts: number[], names?: string[]) => ({
  Id, Type: 'Episode', SeriesId: 's', SeasonId: 's1', IndexNumber: 3, RunTimeTicks: length * 1e7,
  Chapters: starts.map((at, n) => ({ Name: names?.[n] ?? `Chapter ${n + 1}`, StartPositionTicks: at * 1e7 })),
});

test('chapters without names: what’s as long as a song in most of the episodes', () => {
  for (const x of chapters.seasons) {
    const marked = parts(x.marked);
    const found = repeatedIn(marked, episode('e', x.length, x.chapters, x.names), x.others.map((starts, n) => episode(`o${n}`, x.length, starts)));
    assert.deepEqual([...marked, ...found].sort((a, b) => a.start - b.start), parts(x.parts), x.why);
  }
});

test('the episodes around it are only asked for when it’s worth it', async () => {
  const asked: string[] = [];
  const season = ['a', 'b', 'c'].map((id) => episode(id, 1420, [0, 90, 700]));
  const look = (item: object, known: Segment[] = [], answer = season) => findRepeated(known, item, async (path) => (asked.push(path), { Items: answer }));
  const song = [{ type: 'Intro', start: 0, end: 90 }];
  assert.deepEqual(await look(season[0]), song);
  assert.match(asked[0], /^\/Shows\/s\/Episodes\?seasonId=s1&.*fields=Chapters.*startIndex=0/);
  assert.deepEqual([await look(season[0], [intro]), await look({ ...season[0], Type: 'Movie' }), await look(episode('d', 1420, [0, 300]))], [[], [], []]);
  assert.equal(asked.length, 1);
  // The fortieth of a season may be its fifteenth: then it's the beginning of it.
  asked.length = 0;
  await look({ ...season[0], IndexNumber: 40 }, [], []);
  assert.deepEqual(asked.map((x) => /startIndex=(\d+)/.exec(x)![1]), ['33', '0']);
});

test('a server that couldn’t say what’s marked is asked again, while the video is on', async () => {
  const item = { Type: 'Episode', RunTimeTicks: 1e10, Chapters: [{ Name: 'Opening', StartPositionTicks: 0 }, { Name: 'Part A', StartPositionTicks: 9e8 }] };
  const [named, marked] = [parts([['Intro', 0, 90]]), parts([['Intro', 2, 88]])];
  const marks = { Items: [{ Type: 'Intro', StartTicks: 2e7, EndTicks: 88e7 }] };
  const run = async (answers: (object | Error)[], o: { saved?: typeof marks.Items; on?: number } = {}) => {
    const kept: Segment[][] = [];
    let asked = 0;
    await findSegments({
      ask: async () => {
        const a = answers[asked++];
        if (a instanceof Error) throw a;
        return a;
      },
      saved: o.saved,
      item: () => item,
      still: () => asked < (o.on ?? 9),
      keep: (s) => void kept.push(s),
      again: [1, 1],
    });
    return { asked, kept };
  };
  const [away, old] = [new Error('away'), Object.assign(new Error('old'), { status: 404 })];
  assert.deepEqual(await run([marks]), { asked: 1, kept: [named, marked] }, 'the names do until it answers');
  assert.deepEqual(await run([away, marks]), { asked: 2, kept: [named, marked] });
  assert.deepEqual(await run([away, away, away]), { asked: 3, kept: [named] }, 'not for ever');
  assert.deepEqual(await run([old]), { asked: 1, kept: [named] }, 'one that doesn’t know the question isn’t asked twice');
  assert.deepEqual(await run([away, marks], { on: 1 }), { asked: 1, kept: [named] }, 'another video is on by now');
  assert.deepEqual((await run([old], { saved: marks.Items })).kept, [marked], 'a download has its own');
});

test('what’s chosen, in a word', () => {
  assert.equal(skipSummary(undefined), 'Show Skip Button');
  for (const x of summaries) assert.equal(skipSummary(x.prefs as SkipPrefs), x.says, JSON.stringify(x.prefs));
});

test('shows the button until the last second', () => {
  assert.deepEqual(at(0), { kind: 'button', seg: recap });
  assert.deepEqual(at(30), { kind: 'button', seg: intro });
  assert.deepEqual(at(88.9), { kind: 'button', seg: intro });
  assert.deepEqual(at(89), { kind: 'none' });
  assert.deepEqual(at(600), { kind: 'none' });
});

test('skips by itself, but only once', () => {
  const prefs: SkipPrefs = { Intro: 'auto', Recap: 'off' };
  assert.deepEqual(at(10, { prefs }), { kind: 'none' });
  assert.deepEqual(at(40, { prefs }), { kind: 'auto', seg: intro });
  assert.deepEqual(at(40, { prefs, done: [intro] }), { kind: 'button', seg: intro });
});

test('credits up to the end mean the next episode', () => {
  const prefs: SkipPrefs = { Outro: 'auto' };
  assert.deepEqual(at(1210), { kind: 'next' });
  assert.deepEqual(at(1210, { next: false }), { kind: 'none' });
  assert.deepEqual(at(1210, { prefs }), { kind: 'auto-next', seg: credits });
  assert.deepEqual(at(1210, { prefs, done: [credits] }), { kind: 'next' });
  // With a scene after them they're skipped like any other part.
  const early: Segment = { type: 'Outro', start: 1100, end: 1200 };
  assert.deepEqual(at(1150, { segs: [early] }), { kind: 'button', seg: early });
  // After a look at the next episode comes the next episode.
  const preview: Segment = { type: 'Preview', start: 1200, end: 1298 };
  assert.deepEqual(at(1150, { segs: [early, preview] }), { kind: 'button', seg: early });
  assert.deepEqual(at(1210, { segs: [early, preview] }), { kind: 'next' });
  assert.deepEqual(at(1210, { segs: [early, preview], next: false }), { kind: 'none' });
  assert.deepEqual(at(1210, { segs: [early, preview], prefs: { Preview: 'auto' } }), { kind: 'auto-next', seg: preview });
});

test('without credits, Up Next comes in the last half minute', () => {
  assert.deepEqual(at(1269, { segs: [] }), { kind: 'none' });
  assert.deepEqual(at(1270, { segs: [] }), { kind: 'next' });
  assert.deepEqual(at(1270, { segs: [], next: false }), { kind: 'none' });
  assert.deepEqual(at(100, { segs: [], length: 120 }), { kind: 'none' }, 'a clip of two minutes has no room for it');
});
