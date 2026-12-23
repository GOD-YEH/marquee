// The same names as Android's (core, NamesTest.kt).
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { channelsName, codecName, languageName, streamTrack, trackLabel, trackLine, trackNotice } from '../electron/names';
import type { TrackInfo } from '../electron/types';

test('languages', () => {
  const said: Record<string, string> = {
    jpn: 'Japanese', ja: 'Japanese', JPN: 'Japanese', chi: 'Chinese', zho: 'Chinese', ger: 'German', deu: 'German', rum: 'Romanian',
    yue: 'Cantonese', 'pt-BR': 'Portuguese (Brazil)', zh_Hans: 'Chinese (Simplified)', und: '', mis: '', qaa: 'Original', xyz: 'XYZ', '': '',
  };
  for (const [code, name] of Object.entries(said)) assert.equal(languageName(code), name, code);
  assert.equal(languageName(undefined), '');
});

test('codecs and channels', () => {
  assert.equal(codecName('truehd', 'Dolby TrueHD + Dolby Atmos'), 'TrueHD Atmos');
  assert.equal(codecName('EAC3'), 'DD+');
  assert.equal(codecName('dts', 'DTS-HD MA'), 'DTS-HD MA');
  assert.equal(codecName('dts', 'DTS-HD MA + DTS:X'), 'DTS:X');
  assert.equal(codecName('dts', 'DTS'), 'DTS');
  assert.equal(codecName('pcm_s24le'), 'PCM');
  assert.equal(codecName('h264', 'High'), 'H.264');
  assert.equal(codecName('flac'), 'FLAC');
  assert.equal(codecName('hdmv_pgs_subtitle'), 'PGS');
  assert.equal(codecName(undefined), '');
  assert.deepEqual([0, 1, 2, 6, 7, 8, 12].map(channelsName), ['', 'Mono', 'Stereo', '5.1', '6.1', '7.1', '7.1']);
});

test('tracks', () => {
  const line = (s: any, number = 1) => trackLine(streamTrack(s), number);
  assert.deepEqual(trackLabel(streamTrack({ Language: 'eng', Codec: 'aac', Channels: 2 }), 1), { main: 'English', extra: 'AAC Stereo' });
  assert.equal(line({ Language: 'jpn', Title: 'Commentary', Codec: 'eac3', Channels: 6 }), 'Japanese · Commentary · DD+ 5.1');
  assert.equal(line({ Language: 'en', Codec: 'subrip', IsForced: true, IsExternal: true, Title: 'movie.en.srt' }), 'English · SRT · Forced · External');
  assert.equal(line({ Title: 'Signs', Codec: 'PGSSUB' }, 3), 'Signs · PGS');
  assert.equal(line({}, 3), 'Track 3');
  assert.equal(line({ Language: 'und', Codec: 'aac', Channels: 2 }, 2), 'Track 2 · AAC Stereo');
  assert.equal(line({ Language: 'eng', Codec: 'subrip', IsHearingImpaired: true }), 'English · SRT · SDH');
  // What the name already says isn't said twice.
  assert.equal(line({ Language: 'eng', Title: 'Surround 5.1', Codec: 'ac3', Channels: 6 }), 'English · Surround 5.1 · DD');
  assert.equal(line({ Language: 'eng', Title: 'TrueHD 7.1 Atmos', Codec: 'truehd', Profile: 'Dolby TrueHD + Dolby Atmos', Channels: 8 }), 'English · TrueHD 7.1 Atmos');
  assert.equal(line({ Language: 'eng', Title: 'Add-on', Codec: 'ac3', Channels: 2 }), 'English · Add-on · DD Stereo');
});

test('what’s said when a key changes the track', () => {
  const subs = [
    { Language: 'eng', Codec: 'subrip' },
    { Language: 'chi', Codec: 'subrip' },
    { Language: 'eng', Codec: 'ass' },
  ].map((s, i): TrackInfo => ({ id: i + 2, type: 'sub', ...streamTrack(s) }));
  assert.deepEqual([2, 3, 4].map((id) => trackNotice(subs, id)), ['Subtitles: English · SRT', 'Subtitles: Chinese', 'Subtitles: English · ASS']);
  assert.equal(trackNotice(subs, -1), 'Subtitles off');
  assert.equal(trackNotice([{ id: 1, type: 'audio', lang: 'jpn', codec: 'aac', channels: 2 }], 1), 'Audio: Japanese');
});
