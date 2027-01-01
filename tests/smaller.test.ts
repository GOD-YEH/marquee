// Smaller copies: when there is one, what's asked for and what's in it. Android is held to the same examples (SmallerTest.kt).
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { askForCopy, bytesOf, copied, copyOf, copyWith, DOWNLOAD_SIZES, downloadSize, downloadSizeName, inCopy } from '../electron/smaller';
import type { DownloadEntry } from '../electron/types';
import examples from './examples/smaller.json';

const source: any = examples.source;

test('the choices say what they take', () => {
  assert.deepEqual(Object.fromEntries(DOWNLOAD_SIZES.map((s) => [s, downloadSizeName(s)])), examples.names);
  assert.deepEqual([1080, 720, 'original', undefined, 480, '1080'].map(downloadSize), [1080, 720, 'original', 'original', 'original', 'original']);
});

for (const e of examples.worth)
  test(e.what, () => {
    const file = { Bitrate: e.bitrate, Size: e.size, RunTimeTicks: e.minutes * 600_000_000 };
    assert.equal(bytesOf(file, 'original'), e.size);
    for (const size of [1080, 720] as const) {
      assert.equal(bytesOf(file, size), e[size], String(size));
      assert.equal(!!copyOf(file, size), e[size] !== e.size);
    }
  });

for (const e of examples.copies)
  test(e.what, () => {
    const copy = copyWith(source, copyOf(source, e.size as 1080 | 720)!, { audioIndex: e.audio, subtitleIndex: e.subtitle });
    assert.deepEqual(JSON.parse(JSON.stringify(copy)), e.copy);
    const ask: any = askForCopy('ann', 'film', copy);
    assert.deepEqual([ask.AudioStreamIndex, ask.SubtitleStreamIndex, ask.MaxStreamingBitrate], [e.copy.audio, e.copy.drawn ?? -1, e.copy.bitrate]);
    assert.ok(!ask.EnableDirectPlay && !ask.EnableDirectStream && !ask.AllowVideoStreamCopy && !ask.AllowAudioStreamCopy, 'every piece is made anew');
    assert.ok(JSON.stringify(ask.DeviceProfile).includes(`"${e.copy.height}"`), 'the picture is no larger than that');
  });

test('its details are those of what comes down', () => {
  const is = copied(source, examples.copies[0].copy as any);
  assert.equal(is.Container, 'mp4');
  const one = copied(source, { ...examples.copies[0].copy, audio: 1 });
  assert.deepEqual([one.DefaultAudioStreamIndex, one.DefaultSubtitleStreamIndex], [examples.copied.audio, examples.copied.subtitle]);
  assert.equal(one.MediaStreams.length, examples.copied.streams.length);
  examples.copied.streams.forEach((want, i) => assert.deepEqual(Object.fromEntries(Object.keys(want).map((k) => [k, one.MediaStreams[i][k]])), want));
});

for (const e of examples.plays)
  test(`plays from the copy: ${e.what}`, () => {
    const copy = { ...examples.copies[0].copy, audio: 1, drawn: e.drawn ?? undefined };
    const entry = { copy, sourceId: 'film', item: { MediaSources: [copied(source, copy)] } } as unknown as DownloadEntry;
    const { audio, subtitle, byHand } = e.req as { audio?: number; subtitle?: number; byHand?: string[] };
    const is = inCopy(entry, { audioIndex: audio, subtitleIndex: subtitle, remember: byHand && { audio: byHand.includes('audio'), sub: byHand.includes('sub') } });
    assert.deepEqual(is ? JSON.parse(JSON.stringify({ audio: is.audioIndex, subtitle: is.subtitleIndex })) : null, e.is);
  });
