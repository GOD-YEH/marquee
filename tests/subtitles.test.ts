import assert from 'node:assert/strict';
import { test, type TestContext } from 'node:test';
import { liftLowest } from '../src/web/assLift';
import { Subtitles, type Wanted } from '../src/web/subtitles';
import { cuesAt, parseAssText, parseVtt, type Cue } from '../src/web/vtt';
import { el, film, SAID } from './support/films';

const words = (c: Cue) => c.lines.map((l) => l.map((s) => s.text).join('')).join('\n');

test('WebVTT as Jellyfin writes it', () => {
  const cues = parseVtt(
    '\uFEFFWEBVTT\r\n\r\nRegion: id:subtitle width:80% lines:3\r\n\r\nNOTE nothing to say\r\n\r\n' +
      '2\r\n00:00:05.000 --> 00:00:07.500 region:subtitle line:90%\r\nSecond &amp; <i>last</i>\r\n\r\n' +
      '1\r\n00:01.250 --> 00:03.000 region:subtitle line:90%\r\n- One\r\n- <b>Two</b>\r\n',
  );
  assert.deepEqual(cues.map((c) => [c.start, c.end, words(c), c.at]), [
    [1.25, 3, '- One\n- Two', undefined],
    [5, 7.5, 'Second & last', undefined],
  ]);
  assert.deepEqual(cues[1].lines[0].map((s) => !!s.i), [false, true]);
  assert.equal(cues[0].lines[1][1].b, true);
});

test('subtitles go where the file says', () => {
  const at = (line: string, settings = '') => parseVtt(`WEBVTT\n\n00:01.000 --> 00:02.000${settings}\n${line}`)[0]?.at;
  assert.equal(at('{\\an8}Up here'), 'top');
  assert.equal(at('{\\an5}In the middle'), 'middle');
  assert.equal(at('{\\an2}Down here'), undefined);
  assert.equal(at('Up here', ' line:5%'), 'top');
  assert.equal(at('Up here', ' line:0'), 'top');
  assert.equal(at('Down here', ' line:90%'), undefined);
  assert.equal(at('Down here', ' line:-1'), undefined);
});

test('tags and entities never reach the screen as such', () => {
  const text = (line: string) => words(parseVtt(`WEBVTT\n\n00:01.000 --> 00:02.000\n${line}`)[0]);
  assert.equal(text('{\\an8}{\\i1}Hi\\hthere{\\i0}'), 'Hi there');
  assert.equal(text('<v Ann>Hello <c.yellow>you</c></v>'), 'Hello you');
  assert.equal(text('&lt;b&gt; &#39;x&#x27; &nope;'), "<b> 'x' &nope;");
  assert.equal(text('<img src=x onerror=alert(1)>ok'), 'ok');
  assert.equal(text('1 &lt; 2'), '1 < 2');
});

test('unreadable cues are left out, the rest is kept', () => {
  assert.deepEqual(parseVtt(''), []);
  const cues = parseVtt('WEBVTT\n\nx --> y\nnothing\n\n00:05.000 --> 00:04.000\nbackwards\n\n00:01.000 --> 00:02.000\n\n00:03.000 --> 00:04.000\nkept');
  assert.deepEqual(cues.map(words), ['kept']);
});

test('the cues at a moment', () => {
  const cues = parseVtt('WEBVTT\n\n00:01.000 --> 00:10.000\nlong\n\n00:02.000 --> 00:03.000\nshort');
  assert.deepEqual([0.5, 1, 2.5, 3, 10].map((t) => cuesAt(cues, t).map(words)), [[], ['long'], ['long', 'short'], ['long'], []]);
});

const ASS = `[Script Info]
PlayResY: 720

[V4+ Styles]
Format: Name, Fontname, Alignment
Style: Default,Arial,2
Style: Sign,Arial,8

[Events]
Format: Layer, Start, End, Style, Effect, Text
Dialogue: 0,0:00:03.00,0:00:04.50,Default,,Hello, {\\i1}you{\\i0}\\Nand you
Dialogue: 0,0:00:01.00,0:00:02.00,Sign,,THE HARBOR
Dialogue: 1,0:00:01.00,0:00:02.00,Sign,,{\\blur4}THE HARBOR
Dialogue: 0,0:00:05.00,0:00:06.00,Default,,{\\an5}Middle
Dialogue: 0,0:00:06.00,0:00:07.00,Default,,{\\pos(640,60)}Placed
Dialogue: 0,0:00:07.00,0:00:08.00,Default,,{\\p1}m 0 0 l 100 0{\\p0}
Dialogue: 0,0:00:08.00,0:00:09.00,Default,fx,k
Comment: 0,0:00:09.00,0:00:10.00,Default,,not said
`;

test('the words of a styled subtitle', () => {
  for (const text of [ASS, ASS.replaceAll('\n', '\r\n')])
    assert.deepEqual(parseAssText(text).map((c) => [c.start, c.end, words(c), c.at]), [
      [1, 2, 'THE HARBOR', 'top'], // once, though it's drawn twice
      [3, 4.5, 'Hello, you\nand you', undefined],
      [5, 6, 'Middle', 'middle'],
      [6, 7, 'Placed', 'top'],
    ]);
  // SSA counts the places in its own way: 6 is the top there.
  const ssa = '[V4 Styles]\nFormat: Name, Alignment\nStyle: Sign,6\n[Events]\nFormat: Marked, Start, End, Style, Text\nDialogue: Marked=0,0:00:01.00,0:00:02.00,Sign,Up';
  assert.equal(parseAssText(ssa)[0].at, 'top');
  assert.deepEqual(parseAssText('nothing like it'), []);
});

test('styled lines at the bottom move out of the controls’ way, and signs stay', () => {
  // What libass gives for each piece: width, height, x, y, and where its picture is.
  const piece = (y: number, h = 40) => [100, h, 200, y, 0, 0, 0, 0];
  const lifted = (...ys: number[]) => {
    const out = liftLowest(Int32Array.from(ys.flatMap((y) => piece(y))), 1000, 0.2);
    return ys.map((_, i) => out[i * 8 + 3]);
  };
  assert.deepEqual(lifted(930), [730]);
  assert.deepEqual(lifted(100, 880, 930), [100, 680, 730], 'both lines at the bottom, not the sign at the top');
  assert.deepEqual(lifted(600), [600], 'clear of them already');
  assert.deepEqual(liftLowest(Int32Array.from(piece(100, 890)), 1000, 0.2)[3], 100, 'a sign over the whole picture');
  assert.equal(liftLowest(new Int32Array(0), 1000, 0.2).length, 0);
});

// ---------------------------------------------------------------- where the player gets them (src/web/subtitles.ts)

/** A player's subtitles, and a server that answers for a film with some inside, as long as `there` says so. */
let films = 0;
function player(t: TestContext, { bytes = new Uint8Array(film()), parts = true, codec = 'subrip', slow = false } = {}) {
  const file = `film:${++films}`; // each server's is another
  const asked: string[] = [];
  const there = { file: true, server: true };
  t.mock.method(globalThis, 'fetch', async (url: string, init?: RequestInit) => {
    const range = /bytes=(\d+)-(\d+)/.exec(new Headers(init?.headers).get('Range') ?? '');
    asked.push(range ? 'part' : url);
    if (!there.file) throw new TypeError('Failed to fetch');
    if (url.startsWith('saved:')) return new Response('1\n00:00:01,000 --> 00:00:02,000\nSaved', { status: 200 });
    if (!parts) return new Response(bytes, { status: 200 });
    return new Response(bytes.slice(Number(range![1]), Number(range![2]) + 1), { status: 206 });
  });
  let drawn = 0;
  const notices: string[] = [];
  const subs = new Subtitles(() => void drawn++, (n) => notices.push(n));
  t.after(() => subs.close());
  const answers: (() => void)[] = [];
  const track = (index = 2, more: Partial<Wanted> = {}): Wanted => ({
    key: `m ${index}`,
    index,
    codec,
    styled: codec === 'ass',
    file,
    fonts: () => ['font:'],
    server: async (format, stopped) => {
      asked.push(format);
      if (slow) await new Promise<void>((r, stop) => (answers.push(r), stopped.addEventListener('abort', stop)));
      if (!there.server) return new Response('', { status: 500 });
      return new Response(format === 'vtt' ? 'WEBVTT\n\n00:00:01.000 --> 00:00:02.000\nFrom the server\n' : `${STYLES}\n[Events]\nFormat: Layer, Start, End, Style, Text\nDialogue: 0,0:00:01.00,0:00:02.00,Default,All of it`);
    },
    ...more,
  });
  return { subs, asked, there, notices, track, answers, drawn: () => drawn, settle: () => new Promise<void>((r) => setTimeout(r, 20)) };
}
const says = (s: Subtitles) => s.cues.map((c) => c.lines.map((l) => l.map((x) => x.text).join('')).join('/').slice(0, 20));
const STYLES = '[V4+ Styles]\nFormat: Name, Alignment\nStyle: Default,2\n';

test('subtitles inside a video come from its file, before the server is asked', async (t) => {
  const { subs, asked, track, settle, drawn } = player(t);
  subs.at(0);
  subs.show(track());
  await settle();
  assert.deepEqual(says(subs), ['Good evening.', 'Who’s there?/晚上好', 'It’s late & cold.', 'xxxxxxxxxxxxxxxxxxxx']);
  assert.ok(asked.every((x) => x === 'part'));
  // Off, and on again: nothing's fetched twice.
  const before = asked.length;
  const times = drawn();
  subs.show();
  assert.deepEqual(says(subs), []);
  subs.show(track());
  assert.equal(subs.cues.length, 4);
  assert.deepEqual([asked.length, drawn() - times], [before, 2]);
});

test('the server is asked for the rest once the video plays, and at once for a file beside it', async (t) => {
  const inside = player(t, { bytes: new Uint8Array(film(SAID, { near: false })) });
  inside.subs.show(inside.track());
  await inside.settle();
  assert.ok(!inside.asked.includes('vtt'));
  inside.subs.started();
  await inside.settle();
  assert.deepEqual([inside.asked.at(-1), says(inside.subs)], ['vtt', ['From the server']]);

  const whole = player(t, { parts: false });
  whole.subs.started();
  whole.subs.show(whole.track());
  await whole.settle();
  assert.deepEqual([whole.asked, says(whole.subs)], [['part', 'vtt'], ['From the server']]);

  const beside = player(t);
  beside.subs.show(beside.track(5, { file: undefined }));
  await beside.settle();
  assert.deepEqual([beside.asked, says(beside.subs)], [['vtt'], ['From the server']]);
});

test('an index that leaves some of them out: what it has stays until the server has them all', async (t) => {
  const { subs, track, settle, answers, asked } = player(t, { bytes: new Uint8Array(film(SAID, { tags: 9 })), slow: true });
  subs.show(track());
  subs.started();
  await settle();
  assert.ok(asked.includes('vtt'));
  assert.equal(subs.cues.length, 4);
  subs.show(track());
  assert.equal(subs.cues.length, 4);
  answers[0]!();
  await settle();
  assert.deepEqual(says(subs), ['From the server']);
});

test('a download’s own subtitles, then the ones in its file', async (t) => {
  const { subs, asked, track, settle, there } = player(t);
  subs.show(track(2, { saved: { url: 'saved:', format: 'srt' } }));
  await settle();
  assert.deepEqual([asked, says(subs)], [['saved:'], ['Saved']]);
  subs.close();
  assert.deepEqual(says(subs), []);
  there.server = false;
  subs.show(track());
  await settle();
  assert.equal(subs.cues.length, 4);
});

test('styled ones are drawn as they are, or as words', async (t) => {
  const lines = [{ at: 1000, lasts: 1500, text: '0,0,Default,,0,0,0,,{\\i1}Good{\\i0} evening' }, { at: 400_000, lasts: 1500, text: '1,0,Default,,0,0,0,,Bye' }];
  const { subs, track, settle } = player(t, { bytes: new Uint8Array(film(lines, { codec: 'S_TEXT/ASS', about: el(0x63a2, STYLES) })), codec: 'ass' });
  subs.show(track());
  await settle();
  const { ass } = subs;
  assert.deepEqual([ass!.lines.map((l) => l.said), ass!.fonts, says(subs)], [[lines[0]!.text], ['font:'], []]);
  // More come as the video goes on: the same track, so what draws it goes on too.
  subs.at(300);
  await settle();
  assert.equal(subs.ass, ass);
  assert.equal(ass!.lines.length, 2);
  // In the player's own style, and back.
  subs.show(track(2, { styled: false }));
  assert.deepEqual([subs.ass, says(subs)], [null, ['Good evening', 'Bye']]);
  subs.show(track());
  assert.equal(subs.ass, ass);
  // There's no font for them: their words from now on.
  assert.equal(subs.plain(ass!), true);
  subs.show(track());
  assert.deepEqual([subs.ass, says(subs)], [null, ['Good evening', 'Bye']]);
});

test('none to be had: it says so, and tries again when asked to', async (t) => {
  const { subs, track, settle, there, notices, asked } = player(t, { parts: false, codec: 'ass' });
  there.server = false;
  subs.started();
  subs.show(track());
  await settle();
  assert.deepEqual([asked, notices], [['part', 'ass', 'vtt'], ['Couldn’t load those subtitles']]);
  there.server = true;
  subs.show(track());
  await settle();
  assert.equal(subs.ass?.lines.length, 0);
  assert.match(subs.ass!.content, /All of it/);
});

test('it says that they’re loading when that takes long, and nothing about ones nobody wants anymore', async (t) => {
  const { subs, track, settle, notices, answers } = player(t, { parts: false, slow: true });
  await settle();
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const turn = () => new Promise<void>((r) => setImmediate(r));
  subs.show(track());
  for (let i = 0; i < 5; i++) await turn();
  t.mock.timers.tick(5000);
  assert.deepEqual(notices, [], 'the video isn’t there either');
  subs.started();
  for (let i = 0; i < 5; i++) await turn();
  t.mock.timers.tick(1500);
  assert.deepEqual(notices, ['Loading subtitles…']);
  subs.close();
  answers[0]!();
  for (let i = 0; i < 5; i++) await turn();
  assert.deepEqual([says(subs), notices.length], [[], 1]);
});
