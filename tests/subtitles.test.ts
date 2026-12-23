import assert from 'node:assert/strict';
import { test } from 'node:test';
import { liftLowest } from '../src/web/assLift';
import { cuesAt, parseAssText, parseVtt, type Cue } from '../src/web/vtt';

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
