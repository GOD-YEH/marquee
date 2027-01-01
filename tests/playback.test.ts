// The Windows player's engine (electron/playback.ts). It plays with a stand-in for mpv
// (support/mpv.mjs), from a small server whose connection can be cut, slowed and stalled.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, describe, test, type TestContext } from 'node:test';
import { LOOK, TOO_SLOW } from '../electron/playback';
import { RECONNECTING, RETRY_MS, Superseded, TICKS } from '../electron/playerInfo';
import { comingDown, LIMITS, NOT_CONVERTED, type Quality } from '../electron/quality';
import type { LocalMedia } from '../electron/types';
import { playerWith } from './support/player';
import { json, serve, until } from './support/server';

const MPV = path.resolve('tests/support/mpv.mjs');

// Off Windows a pipe's name is that of a socket file in the current folder.
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'marquee-mpv-'));
process.chdir(dir);
after(() => {
  process.chdir(os.tmpdir());
  fs.rmSync(dir, { recursive: true, force: true });
});
RETRY_MS.splice(0, RETRY_MS.length, 20, 40, 80);
TOO_SLOW.ms = 100;
// A second of a video that plays 20 times as fast.
LOOK.ms = 50;

const stream = (Index: number, Type: string, Codec: string, Language?: string) => ({ Index, Type, Codec, Language, IsExternal: false, ...(Type === 'Audio' && { Channels: 2 }) });
const STREAMS = [stream(0, 'Video', 'h264'), stream(1, 'Audio', 'aac', 'eng'), stream(2, 'Audio', 'aac', 'fre'), stream(3, 'Subtitle', 'subrip', 'eng'), stream(4, 'Subtitle', 'ass', 'ger'), stream(5, 'Subtitle', 'pgssub', 'fre')];
const episode = (n: number) => ({ Type: 'Episode', Name: `Part ${n}`, SeriesId: 's', SeriesName: 'The Show', ParentIndexNumber: 1, IndexNumber: n });

/**
 * A server with a movie "m" and a show of two episodes, "e1" and "e2". Videos are 1000 bytes a second, whatever
 * their quality, and count as the 8.2 Mbps of the files, or as what the server was told to keep to.
 */
async function jellyfin(t: TestContext) {
  const it = {
    url: '',
    /** The length it gives, in seconds. */
    length: 100,
    /** The connection breaks here (seconds), the first time or `always`; or goes quiet instead. */
    cut: undefined as undefined | { at: number; always?: boolean; quiet?: boolean; down?: boolean },
    /** It doesn't answer anything. How often it was asked meanwhile. */
    down: false,
    refused: 0,
    /** How long a video takes to begin. */
    wait: 0,
    /** Where each request for the video began, in seconds, and what it was for: "file 40", "1.5 Mbps 40". */
    from: [] as number[],
    streams: [] as string[],
    /** Bits a second that the connection carries, for each second of the video. As many as there are unless it's set. */
    line: undefined as number | undefined,
    /** Whether it makes something smaller of a video: "badly" is that it says so, and then nothing comes. */
    converts: true as boolean | 'badly',
    /** What it was asked to make, "1.5 Mbps, sound 2, subtitle -1", and what of that it was told to stop making, by number. */
    asks: [] as string[],
    freed: [] as string[],
    /** The subtitles it was asked for by themselves, and how long it takes over them. It has none when that's less than nothing. */
    subtitles: [] as string[],
    subtitleWait: 0,
    /** Subtitles that are files beside the video. */
    beside: [] as object[],
    /** The address of a video that's kept on another server. */
    elsewhere: undefined as string | undefined,
    /** How long it takes to say what it knows about a title. */
    detailsWait: 0,
    /** What it was asked about videos: "details m", "file m". */
    asked: [] as string[],
    /** Who asked for the last video, and for the last subtitles. */
    authorization: '',
    subtitlesFor: '',
    reports: [] as { what: string; [field: string]: any }[],
    at: (what: string) => it.reports.filter((r) => r.what === what).map((r) => Math.round(r.PositionTicks / TICKS)),
  };
  const items: Record<string, any> = { m: { Type: 'Movie', Name: 'The Movie' }, e1: episode(1), e2: episode(2) };
  const item = (id: string) => ({ Id: id, RunTimeTicks: it.length * TICKS, ...items[id] });
  const server = await serve(t, async (asked, res) => {
    const { pathname } = new URL(asked.path, 'http://x');
    if (it.down) return void (it.refused++, res.destroy());
    const part = pathname.split('/');
    if (part[2] === 'ActiveEncodings') {
      it.freed.push(/playSessionId=(\w+)/.exec(asked.path)![1]);
      return void res.writeHead(204).end();
    }
    if (part[4] === 'Subtitles') {
      it.subtitles.push(`${part[5]} ${part[7]}`);
      it.subtitlesFor = asked.headers.authorization ?? '';
      await moment(it.subtitleWait);
      return void res.writeHead(it.subtitleWait < 0 ? 404 : 200).end('WEBVTT');
    }
    if (/^videos$/i.test(part[1])) {
      const total = it.length * 1000;
      const from = Number(/bytes=(\d+)/.exec(asked.headers.range || '')?.[1] ?? 0);
      const bitrate = Number(/bitrate=(\d+)/.exec(asked.path)?.[1] ?? 0);
      it.from.push(from / 1000);
      it.streams.push(`${bitrate ? `${bitrate / 1e6} Mbps` : 'file'} ${Math.round(from / 1000)}`);
      if (bitrate && it.converts === 'badly') return void res.writeHead(500).end();
      it.authorization = asked.headers.authorization ?? '';
      await new Promise((r) => setTimeout(r, it.wait));
      res.writeHead(206, { 'Content-Range': `bytes ${from}-${total - 1}/${total}`, 'Content-Length': total - from });
      const cut = it.cut;
      if (it.line) {
        const speed = Number(/deviceId=(\d+)x/.exec(asked.path)![1]);
        let [left, last] = [total - from, performance.now()];
        const timer = setInterval(() => {
          const passed = (performance.now() - last) / 1000;
          last += passed * 1000;
          const now = Math.min(left, Math.round((passed * speed * 1000 * it.line!) / (bitrate || 8_200_000)));
          res.write(Buffer.alloc(now));
          if (!(left -= now)) res.end();
        }, 5);
        return void res.on('close', () => clearInterval(timer));
      }
      if (!cut || (from >= cut.at * 1000 && !cut.always)) return void res.end(Buffer.alloc(total - from));
      res.write(Buffer.alloc(Math.max(0, cut.at * 1000 - from)));
      if (cut.down) it.down = true;
      if (!cut.quiet) setTimeout(() => res.destroy(), 30);
      return;
    }
    if (part[1] === 'Sessions') {
      it.reports.push({ what: part[3] || 'Playing', ...JSON.parse(asked.body) });
      return void res.writeHead(204).end();
    }
    if (part[1] === 'Shows') return json(res, { Items: [item('e1'), item('e2')].slice(asked.path.includes('startItemId=e2') ? 1 : 0) });
    if (part[1] === 'MediaSegments') return json(res, { Items: [] });
    if (part[3] === 'PlaybackInfo') {
      const source = { Id: part[2], Container: 'mkv', Bitrate: 8_200_000, MediaStreams: [...STREAMS, ...it.beside], DefaultAudioStreamIndex: 2, ...(it.elsewhere && { IsRemote: true, Path: it.elsewhere }) };
      const ask = JSON.parse(asked.body);
      it.asked.push(`file ${part[2]}`);
      if (ask.EnableDirectPlay) return json(res, { PlaySessionId: 'p', MediaSources: [source] });
      it.asks.push(`${ask.MaxStreamingBitrate / 1e6} Mbps, sound ${ask.AudioStreamIndex}, subtitle ${ask.SubtitleStreamIndex}`);
      const PlaySessionId = `made${it.asks.length}`;
      const deviceId = /DeviceId="([^"]*)"/.exec(asked.headers.authorization!)![1];
      const TranscodingUrl = it.converts ? `/videos/${part[2]}/master.m3u8?deviceId=${deviceId}&bitrate=${ask.MaxStreamingBitrate}&PlaySessionId=${PlaySessionId}` : undefined;
      return json(res, { PlaySessionId, MediaSources: [{ ...source, TranscodingUrl }] });
    }
    if (part[1] === 'Items') {
      it.asked.push(`details ${part[2]}`);
      await moment(it.detailsWait);
      return json(res, item(part[2]));
    }
    json(res, {});
  });
  it.url = server.url;
  return it;
}

/**
 * The player, `speed` times as fast as life. Its mpv takes `quitMs` to end, and shows `late` % of the frames too late,
 * of a video that may have no sound (`silent`). It takes `slow` ms to change tracks. `quality`: what Settings says.
 */
const player = (t: TestContext, server: { url: string }, speed = 1, { quitMs = 0, late = 0, silent = false, slow = 0, quality = undefined as Quality | undefined, local = undefined as LocalMedia | undefined } = {}) =>
  playerWith(t, { server: server.url, token: 'secret', userId: 'u', userName: 'U' }, MPV, {
    configDir: () => dir,
    deviceId: () => `${speed}x${quitMs}x${late}x${silent ? 1 : 0}x${slow}`,
    quality: () => quality,
    local: async (id) => (local?.entry.itemId === id ? local : null),
  });

const running = (pid: number) => {
  try {
    return process.kill(pid, 0);
  } catch {
    return false;
  }
};
/** What the video does by itself takes this long to show. */
const moment = (ms = 60) => new Promise((r) => setTimeout(r, ms));

// A script can't take mpv.exe's place on Windows. There the real one is tested (tests/windows).
// Each test starts a player of its own. All of them at once are too much for a small machine, and what has to be there in time isn't.
const AT_ONCE = Math.max(4, os.availableParallelism() * 2);

describe('the Windows player', { skip: process.platform === 'win32', concurrency: AT_ONCE }, () => {
  test('a video plays from where it was left to its end, and the server hears of it', async (t) => {
    const server = await jellyfin(t);
    const p = player(t, server, 50);
    await p.play('m', { startTicks: 40 * TICKS });
    assert.equal(p.state.loading, false);
    assert.equal(p.state.title, 'The Movie');
    assert.equal(p.state.duration, 100);
    assert.deepEqual(server.from, [40]);
    assert.equal(server.authorization, 'MediaBrowser Token="secret"');
    await until(() => p.state.opening === false);
    await until(() => p.count('ended'));
    assert.equal(p.count('started'), 1);
    assert.equal(p.count('error'), 0);
    assert.deepEqual(server.at('Playing'), [40]);
    assert.deepEqual(server.at('Stopped'), [100]);
    assert.equal(p.onScreen, false);
    await until(() => !running(p.pids[0]));
  });

  test('a video started right after closing another one plays', async (t) => {
    const server = await jellyfin(t);
    const p = player(t, server, 1, { quitMs: 300 });
    await p.play('m');
    p.playback.stop();
    assert.equal(p.onScreen, false, 'the player goes at once');
    await p.play('e1');
    assert.equal(p.state.title, 'The Show');
    await until(() => !running(p.pids[0]));
    await moment();
    assert.equal(p.pids.length, 2);
    assert.ok(running(p.pids[1]) && p.onScreen, 'the first one ending doesn’t take the second with it');
    assert.equal(p.count('started'), 2);
    assert.equal(p.count('ended'), 1);
  });

  test('closed from its own window, and the next video started before it has quite ended', async (t) => {
    const server = await jellyfin(t);
    const p = player(t, server, 1, { quitMs: 300 });
    await p.play('m');
    const [mpv] = (p.playback as any).all;
    await mpv.command('quit').catch(() => undefined); // it may be gone before it has answered
    await until(() => !mpv.alive);
    assert.equal(p.onScreen, false, 'the player goes at once');
    assert.ok(running(p.pids[0]));
    await p.play('e1');
    await until(() => !running(p.pids[0]));
    await moment();
    assert.ok(running(p.pids[1]) && p.onScreen);
    assert.equal(p.state.title, 'The Show');
    assert.equal(p.count('error'), 0);
  });

  test('two started at once share one player, and the last one plays', async (t) => {
    const server = await jellyfin(t);
    const p = player(t, server);
    const first = assert.rejects(p.play('m'), Superseded);
    await p.play('e2');
    await first;
    assert.equal(p.pids.length, 1);
    assert.equal(p.state.subtitle?.includes('Part 2'), true);
    await until(() => server.reports.length);
    await until(() => server.reports.length);
    await moment();
    assert.deepEqual(server.reports.map((r) => `${r.what} ${r.ItemId}`), ['Playing e2']);
  });

  test('closed while it’s still starting', async (t) => {
    const server = await jellyfin(t);
    const p = player(t, server);
    for (const [ms, preparing] of [[0, 0], [30, 0], [60, 0], [120, 0], [30, 60]]) {
      p.preparing = preparing;
      const before = p.pids.length;
      const gone = p.play('m').catch((e) => assert.ok(e instanceof Superseded, String(e)));
      await moment(ms);
      p.playback.stop();
      await gone;
      assert.equal(p.onScreen, false);
      if (preparing) assert.equal(p.pids.length, before, 'before the controls are there, no player is started');
    }
    await until(() => !p.pids.some(running));
    assert.equal(p.count('error'), 0);
  });

  test('a connection that drops for a moment: the video goes on from there', async (t) => {
    const server = await jellyfin(t);
    server.cut = { at: 30, down: true };
    const p = player(t, server, 50);
    await p.play('m');
    await until(() => p.state.status === RECONNECTING);
    assert.equal(p.state.buffering, true);
    assert.equal(Math.round(p.state.position), 30);
    server.down = false;
    await until(() => p.count('ended'));
    assert.deepEqual(p.statuses, ['', RECONNECTING, '']);
    assert.deepEqual(server.from, [0, 30]);
    assert.deepEqual(server.at('Stopped'), [100]);
    assert.equal(p.count('error'), 0);
    assert.equal(p.pids.length, 1);
  });

  test('paused and moved while the connection is down', async (t) => {
    const server = await jellyfin(t);
    server.cut = { at: 30, down: true };
    const p = player(t, server, 50);
    await p.play('m');
    await until(() => p.state.status === RECONNECTING);
    p.playback.command({ type: 'toggle-pause' });
    p.playback.command({ type: 'seek', to: 60 });
    assert.equal(p.state.paused, true);
    server.down = false;
    await until(() => !p.state.status);
    await moment();
    assert.equal(p.state.paused, true);
    assert.equal(p.state.position, 60);
    p.playback.command({ type: 'toggle-pause' });
    await until(() => p.count('ended'));
    assert.deepEqual(server.at('Stopped'), [100]);
  });

  test('a server that stays away: the player says so, and where it was', async (t) => {
    const server = await jellyfin(t);
    server.cut = { at: 30, down: true };
    const p = player(t, server, 50);
    await p.play('m');
    await until(() => p.count('error'));
    const e = p.events.find((x) => x.type === 'error')!;
    assert.deepEqual(e, { type: 'error', message: 'The connection to the server was lost.', at: { itemId: 'm', positionTicks: 30 * TICKS } });
    assert.equal(p.onScreen, false);
  });

  test('a video that’s shorter than it says ends where it ends', async (t) => {
    const server = await jellyfin(t);
    server.cut = { at: 40, always: true };
    const p = player(t, server, 100);
    await p.play('m');
    await until(() => p.count('ended'));
    assert.equal(p.count('error'), 0);
    assert.deepEqual(server.from, [0, 40, 40], 'read on from there, then opened again there');
  });

  test('a connection that goes quiet', async (t) => {
    const server = await jellyfin(t);
    server.cut = { at: 30, quiet: true, down: true };
    const p = player(t, server, 50);
    await p.play('m');
    await until(() => p.state.buffering);
    assert.equal(p.state.status, undefined, 'only the spinner at first');
    await until(() => p.state.status === RECONNECTING, 8_000);
    server.down = false;
    await until(() => p.count('ended'));
    assert.deepEqual(server.from, [0, 30]);
    assert.deepEqual(server.at('Stopped'), [100]);
  });

  test('what’s pressed while a video opens is how it starts', async (t) => {
    const server = await jellyfin(t);
    server.wait = 200;
    const p = player(t, server);
    const playing = p.play('m');
    p.playback.command({ type: 'seek-rel', by: 20 }); // mpv isn't even there
    p.playback.command({ type: 'toggle-pause' });
    await until(() => server.from.length); // mpv is asking for it
    p.playback.command({ type: 'seek-rel', by: 30 });
    await playing;
    await moment();
    assert.equal(p.state.paused, true);
    assert.equal(p.state.position, 50);
    await until(() => server.reports.length);
    assert.equal(server.reports[0].IsPaused, true);
    assert.deepEqual(server.at('Playing'), [50]);
  });

  test('Pause shows at once and is told to the server once, also from the keyboard’s own key', async (t) => {
    const server = await jellyfin(t);
    const p = player(t, server);
    await p.play('m');
    const press = () => p.playback.command({ type: 'toggle-pause' });
    press();
    assert.equal(p.state.paused, true);
    press();
    press();
    assert.equal(p.state.paused, true);
    await moment();
    assert.equal(p.state.paused, true, 'mpv’s answers don’t turn it back');
    assert.equal(await (p.playback as any).mpv.get('pause'), true);
    await (p.playback as any).mpv.command('cycle', 'pause'); // Windows hands that key to mpv
    await until(() => !p.state.paused);
    await until(() => server.reports.length > 4);
    await moment();
    assert.deepEqual(server.reports.slice(1).map((r) => r.EventName), ['Pause', 'Unpause', 'Pause', 'Unpause']);
  });

  test('a press of the keyboard’s Play key counts once, whoever Windows gives it to', async (t) => {
    const server = await jellyfin(t);
    const p = player(t, server);
    await p.play('m');
    const page = () => p.playback.command({ type: 'toggle-pause', mediaKey: true });
    const windows = () => (p.playback as any).mpv.command('cycle', 'pause');
    const all = () => new Promise((r) => setTimeout(r, 350));
    let paused = false;
    const said = async (how: string) => {
      paused = !paused;
      await all();
      assert.equal(p.state.paused, paused, how);
      assert.equal(await (p.playback as any).mpv.get('pause'), paused, how);
    };
    page();
    await windows();
    await said('the controls first, then mpv');
    await windows();
    await until(() => !p.state.paused);
    page();
    await said('mpv first, then the controls');
    page();
    await said('only the controls: another player has Windows’ ear');
    await windows();
    await said('only mpv: Marquee is in the background');
    assert.deepEqual(server.reports.slice(1).map((r) => r.EventName), ['Pause', 'Unpause', 'Pause', 'Unpause']);
  });

  test('the sound it starts with isn’t taken for the person’s choice; one picked is', async (t) => {
    const server = await jellyfin(t);
    const p = player(t, server);
    await p.play('e1');
    await until(() => server.reports.length);
    await moment();
    const selected = () => p.state.tracks.filter((x) => x.selected).map((x) => `${x.type} ${x.lang}`);
    assert.deepEqual(selected(), ['audio fre'], 'the server’s choice, without subtitles');
    assert.equal(server.reports.length, 1);
    assert.equal(server.reports[0].AudioStreamIndex, 2);
    assert.deepEqual(p.remembered, []);
    p.playback.command({ type: 'aid', id: 1 });
    await until(() => server.reports.length === 2);
    p.playback.command({ type: 'sid', id: 2 });
    await until(() => server.reports.length === 3);
    assert.deepEqual(selected(), ['audio eng', 'sub ger']);
    assert.deepEqual(server.reports.slice(1).map((r) => [r.EventName, r.AudioStreamIndex, r.SubtitleStreamIndex]), [
      ['AudioTrackChange', 1, -1],
      ['SubtitleTrackChange', 1, 4],
    ]);
    assert.equal(p.remembered.length, 2);
  });

  test('each press of S goes on to the next one, also while mpv still changes', async (t) => {
    const server = await jellyfin(t);
    const p = player(t, server, 1, { slow: 150 });
    await p.play('e1', { subtitleIndex: 3 });
    await until(() => p.state.tracks.some((x) => x.type === 'sub' && x.selected));
    const told: string[] = [];
    for (let i = 0; i < 4; i++) {
      p.playback.command({ type: 'cycle', prop: 'sub' });
      await moment(20);
      told.push(p.state.notice!.text);
    }
    assert.equal(new Set(told).size, 4, told.join(', '));
    // Back where it was, in the sheet too, and from there S goes on as ever.
    await moment(900);
    const now = p.state.tracks.find((x) => x.type === 'sub' && x.selected)?.id;
    assert.equal(now, 1);
    p.playback.command({ type: 'cycle', prop: 'sub' });
    await until(() => p.state.tracks.find((x) => x.type === 'sub' && x.selected)?.id === 2);
  });

  test('the next episode follows in the same player', async (t) => {
    const server = await jellyfin(t);
    const p = player(t, server, 100);
    await p.play('e1');
    await until(() => p.count('ended'));
    assert.equal(p.pids.length, 1);
    assert.deepEqual(server.reports.filter((r) => /Playing|Stopped/.test(r.what)).map((r) => `${r.what} ${r.ItemId}`), ['Playing e1', 'Stopped e1', 'Playing e2', 'Stopped e2']);
    assert.deepEqual(server.at('Stopped'), [100, 100]);
  });

  test('what was asked for while the pointer rested on Play isn’t asked for again', async (t) => {
    const server = await jellyfin(t);
    const p = player(t, server);
    await p.prepare('m');
    await p.prepare('m');
    assert.deepEqual(server.asked.sort(), ['details m', 'file m']);
    await p.play('m');
    assert.equal(p.state.title, 'The Movie');
    assert.deepEqual(server.asked, ['details m', 'file m']);
    // The next time it may have changed.
    await p.play('m');
    assert.equal(server.asked.length, 4);
  });

  test('the title page’s own details do', async (t) => {
    const server = await jellyfin(t);
    const p = player(t, server);
    const item = { Id: 'm', Type: 'Movie', Name: 'As the page has it', RunTimeTicks: 100 * TICKS, Chapters: [], MediaSources: [{ Id: 'm' }] };
    await p.play('m', { item });
    assert.equal(p.state.title, 'As the page has it');
    assert.deepEqual(server.asked, ['file m']);
    // A card on Home has only some of them.
    await p.play('m', { item: { ...item, Chapters: undefined } });
    assert.equal(p.state.title, 'The Movie');
  });

  test('a smaller one is asked for ahead too', async (t) => {
    const server = await jellyfin(t);
    const p = player(t, server, 1, { quality: 480 });
    await p.prepare('m');
    assert.deepEqual(server.asks, ['0.7 Mbps, sound 2, subtitle -1']);
    await p.play('m');
    assert.equal(server.asks.length, 1);
    assert.deepEqual(server.streams, ['0.7 Mbps 0']);
  });

  test('a downloaded title doesn’t wait for the server', async (t) => {
    const server = await jellyfin(t);
    server.detailsWait = 300;
    // (The stand-in for mpv only reads from a server.)
    const file = `${server.url}/videos/saved?deviceId=1x0x0x0`;
    const item = { Id: 'm', Type: 'Movie', Name: 'As it was saved', RunTimeTicks: 100 * TICKS, MediaSources: [{ Id: 'm', Container: 'mkv', MediaStreams: STREAMS }] };
    const p = player(t, server, 1, { local: { path: file, subtitles: [], entry: { itemId: 'm', sourceId: 'm', item } } as unknown as LocalMedia });
    const opening = p.play('m');
    await until(() => p.state.title === 'As it was saved');
    await opening;
    // What the server has to say of it comes in while it plays.
    await until(() => p.state.title === 'The Movie');
    assert.deepEqual(server.asked, ['details m']);
  });

  const FILE = { ...stream(6, 'Subtitle', 'pgssub', 'ita'), IsExternal: true };
  const shown = (p: ReturnType<typeof player>) => p.state.tracks.find((x) => x.type === 'sub' && x.selected)?.lang;

  test('subtitles that are a file of their own come with the picture', async (t) => {
    const server = await jellyfin(t);
    server.beside = [FILE, { ...FILE, Index: 7, Codec: 'subrip', Language: 'spa' }];
    const p = player(t, server);
    await p.play('e1', { subtitleIndex: 6 });
    assert.equal(shown(p), 'ita');
    await until(() => server.subtitles.length === 2);
    assert.deepEqual(server.subtitles, ['6 Stream.pgssub', '7 Stream.srt']);
    await moment();
    assert.equal(shown(p), 'ita');
    assert.deepEqual(p.remembered, []);
  });

  /** What mpv itself shows, whatever the sheet says. */
  const drawn = (p: ReturnType<typeof player>) => (p.playback as any).mpv.get('sid');
  const chosen = (server: { reports: { [field: string]: any }[] }) => server.reports.filter((r) => /TrackChange/.test(r.EventName ?? ''));

  test('a skip back shows what’s said up to where one came from, and nobody has chosen that', async (t) => {
    const server = await jellyfin(t);
    const p = player(t, server, 10);
    await p.play('e1');
    p.playback.command({ type: 'seek', to: 50 });
    await until(() => p.state.position >= 50);
    await moment();
    assert.equal(await drawn(p), 'no');
    p.playback.command({ type: 'seek-rel', by: -10 });
    await until(async () => (await drawn(p)) === 3); // French, as the sound is
    assert.ok(p.state.position < 50);
    assert.equal(shown(p), undefined, 'the sheet still says Off');
    await until(async () => (await drawn(p)) === 'no', 3000);
    assert.ok(p.state.position > 51, `up to ${p.state.position}`);
    await moment();
    assert.equal(shown(p), undefined);
    assert.deepEqual([chosen(server), p.remembered, p.notes], [[], [], []]);
  });

  test('a skip right after a jump goes on from there', async (t) => {
    const server = await jellyfin(t);
    const p = player(t, server);
    await p.play('e1');
    for (const [to, by] of [[50, -10], [80, 10]]) {
      p.playback.command({ type: 'seek', to });
      p.playback.command({ type: 'seek-rel', by });
      await moment(300);
      assert.ok(Math.abs(p.state.position - to - by) < 3, `${to} and ${by}: ${p.state.position}`);
    }
  });

  test('a skip ahead shows nothing, nor does a long way back', async (t) => {
    const server = await jellyfin(t);
    const p = player(t, server);
    await p.play('e1');
    p.playback.command({ type: 'seek', to: 80 });
    await until(() => p.state.position >= 80);
    for (const by of [10, -60]) {
      p.playback.command({ type: 'seek-rel', by });
      await moment(80);
      assert.equal(await drawn(p), 'no', `${by}`);
    }
  });

  test('subtitles chosen while those show stay, also when they’re the same', async (t) => {
    for (const [id, lang] of [[3, 'fre'], [2, 'ger']] as const) {
      const server = await jellyfin(t);
      const p = player(t, server);
      await p.play('e1');
      p.playback.command({ type: 'seek', to: 50 });
      await until(() => p.state.position >= 50);
      p.playback.command({ type: 'seek-rel', by: -10 });
      await until(async () => (await drawn(p)) === 3);
      p.playback.command({ type: 'sid', id });
      await until(() => shown(p) === lang);
      p.playback.command({ type: 'seek', to: 90 });
      await until(() => p.state.position >= 90);
      await moment(80);
      assert.deepEqual([await drawn(p), shown(p)], [id, lang]);
      assert.equal(p.remembered.length, 1);
      assert.equal(chosen(server).length, 1);
    }
  });

  test('where only foreign lines are on, those are back afterwards', async (t) => {
    const server = await jellyfin(t);
    server.beside = [{ ...FILE, Codec: 'subrip', Language: 'fre', IsForced: true }];
    const p = player(t, server, 10);
    await p.play('e1', { subtitleIndex: 6 });
    await until(async () => (await drawn(p)) === 4);
    p.playback.command({ type: 'seek', to: 50 });
    await until(() => p.state.position >= 50);
    p.playback.command({ type: 'seek-rel', by: -10 });
    await until(async () => (await drawn(p)) === 3);
    assert.equal(p.state.tracks.find((x) => x.type === 'sub' && x.selected)?.id, 4);
    await until(async () => (await drawn(p)) === 4, 3000);
    await moment();
    assert.deepEqual([chosen(server), p.remembered], [[], []]);
  });

  test('a video that’s kept on another server isn’t told who’s watching', async (t) => {
    const server = await jellyfin(t);
    const other = await serve(t, (_, res) => res.writeHead(206, { 'Content-Range': 'bytes 0-99999/100000', 'Content-Length': 100_000 }).end(Buffer.alloc(100_000)));
    server.elsewhere = `${other.url}/film.mkv`;
    server.beside = [FILE];
    const p = player(t, server);
    await p.play('e1', { subtitleIndex: 6 });
    await until(() => shown(p) === 'ita');
    assert.deepEqual(other.asked.map((x) => [x.path, x.headers.authorization]), [['/film.mkv', undefined]]);
    // Its subtitles come from the server, which has to know.
    assert.equal(server.subtitlesFor, 'MediaBrowser Token="secret"');
  });

  test('the video doesn’t wait for slow ones, and shows them once they’re there', async (t) => {
    const server = await jellyfin(t);
    server.beside = [FILE];
    server.subtitleWait = 6_000; // a busy machine takes three seconds to begin
    const p = player(t, server);
    const began = performance.now();
    await p.play('e1', { subtitleIndex: 6 });
    assert.ok(performance.now() - began < 5_500, 'it started without them');
    assert.equal(shown(p), undefined);
    await moment(200);
    assert.deepEqual(p.remembered, [], 'nobody chose to have none');
    await until(() => shown(p) === 'ita', 10_000);
    await moment();
    assert.deepEqual(p.remembered, []);
    assert.deepEqual(server.reports.map((r) => r.SubtitleStreamIndex).filter((x) => x !== 6), []);
  });

  test('ones that can’t be had: the player says so, and that isn’t taken for a choice either', async (t) => {
    const server = await jellyfin(t);
    server.beside = [FILE];
    server.subtitleWait = -1;
    const p = player(t, server);
    await p.play('e1', { subtitleIndex: 6 });
    await until(() => p.notes.includes('Couldn’t load those subtitles'));
    await moment();
    assert.equal(shown(p), undefined);
    assert.deepEqual(p.remembered, []);
  });

  test('something else picked while they’re on their way', async (t) => {
    for (const [pick, then, index] of [['no', undefined, -1], [2, 'ger', 4]] as const) {
      const server = await jellyfin(t);
      server.beside = [FILE];
      server.subtitleWait = 900;
      const p = player(t, server);
      await p.play('e1', { subtitleIndex: 6 });
      p.playback.command({ type: 'sid', id: pick });
      await until(() => p.remembered.length === 1);
      await until(() => p.state.tracks.some((x) => x.external));
      await moment();
      assert.equal(shown(p), then);
      assert.equal(p.remembered.length, 1);
      assert.equal(server.reports.at(-1)!.SubtitleStreamIndex, index);
    }
  });

  test('the next episode is asked about before this one ends', async (t) => {
    const server = await jellyfin(t);
    const p = player(t, server, 10);
    await p.play('e1', { startTicks: 30 * TICKS });
    await until(() => p.state.hasNext);
    assert.equal(server.asked.filter((x) => x.endsWith('e2')).length, 0);
    await until(() => server.asked.filter((x) => x.endsWith('e2')).length === 2);
    // The player's own: what the controls were told last is up to a quarter of a second old, which is 2.5 s here.
    const at = (p.playback as any).state.position as number;
    assert.ok(at > 39 && at < 60, `at ${at} s of 100`);
    p.playback.command({ type: 'next' });
    await until(() => p.count('started') === 2);
    assert.equal(server.asked.filter((x) => x.endsWith('e2')).length, 2, 'and not again');
  });

  test('the Stop key of a keyboard closes the player, also while a video opens', async (t) => {
    const server = await jellyfin(t);
    const p = player(t, server);
    const stopKey = () => (p.playback as any).mpv.command('stop');
    await p.play('m');
    await stopKey();
    await until(() => p.count('ended') === 1);
    server.wait = 5_000;
    const opening = assert.rejects(p.play('m'), Superseded);
    await until(() => server.from.length === 2);
    await stopKey();
    await opening;
    assert.equal(p.onScreen, false);
    assert.equal(p.count('error'), 0);
  });

  test('a video that can’t be opened says why', async (t) => {
    const server = await jellyfin(t);
    const p = player(t, server);
    await p.play('m');
    server.down = true;
    // The server's own answers come from what it said before; only the video fails.
    const mpv = (p.playback as any).mpv;
    await assert.rejects(mpv.open(`${server.url}/Videos/m/stream`, {}, 2_000), /loading failed/);
  });

  test('a player that breaks down', async (t) => {
    const server = await jellyfin(t);
    const p = player(t, server);
    await p.play('m', { startTicks: 20 * TICKS });
    process.kill(p.pids[0], 'SIGKILL');
    await until(() => p.count('ended') && p.count('error'));
    const e = p.events.find((x) => x.type === 'error') as any;
    assert.equal(e.message, 'The video player stopped unexpectedly.');
    assert.equal(e.at.itemId, 'm');
    assert.deepEqual(server.at('Stopped'), [20]);
    await p.play('m');
    assert.ok(running(p.pids[1]));
  });

  test('the statistics box, which stays for the next episode', async (t) => {
    const server = await jellyfin(t);
    const p = player(t, server);
    const toggle = () => p.playback.command({ type: 'stats' });
    await p.play('e1');
    toggle();
    await until(() => p.state.stats);
    assert.deepEqual(p.state.stats?.map((x) => x.replace(/99\.\d s$/, '100.0 s')), [
      'Playback: Direct (the original file)',
      'Picture: 1920×1080 · H.264 · 23.976 fps · HDR',
      'Shown at: 1920×800 · 60 Hz',
      'Decoded by: The graphics card (d3d11va)',
      'Audio: AAC · Stereo · French',
      'File: MKV · 8.2 Mbps',
      'Buffered ahead: 100.0 s',
      'Dropped frames: 0',
      'Picture mode: Standard',
    ]);
    await p.play('e2');
    assert.ok(p.state.stats);
    toggle();
    assert.equal(p.state.stats, undefined);
    await moment();
    assert.equal(p.state.stats, undefined);
  });

  test('a computer that can’t keep up gets a lighter picture, the next video from its start', async (t) => {
    const server = await jellyfin(t);
    const p = player(t, server, 1, { late: 30 });
    const get = (name: string) => (p.playback as any).mpv.get(name).catch(() => undefined);
    const [glass, picture] = ['~~/shaders/marquee-glass.glsl', '~~/shaders/marquee-colour.glsl'];
    await p.play('m');
    assert.equal(await get('profile'), undefined);
    assert.deepEqual(await get('glsl-shaders'), [glass, picture]);
    // A machine with too much to do measures unevenly: it may take a few looks more, or think it hopeless at once.
    let first = '';
    await until(async () => (first = await get('profile')), 20_000);
    if (first === 'marquee-lighter') assert.equal(p.state.glass, true);
    await until(async () => (await get('profile')) === 'marquee-lightest', 20_000);
    await until(async () => !(await get('glsl-shaders')).length);
    assert.equal(p.state.glass, false, 'the controls have to do without the glass');
    p.playback.command({ type: 'stats' });
    await until(() => p.state.stats?.includes('Drawn: As lightly as possible, for this computer’s graphics'));
    p.playback.command({ type: 'picture-mode', mode: 'vivid' });
    await until(async () => String(await get('glsl-shaders')) === picture);
    p.playback.stop();
    await p.play('e1');
    assert.equal(await get('profile'), 'marquee-lightest');
    assert.equal(p.state.glass, false);
    await until(async () => String(await get('glsl-shaders')) === picture);
    assert.equal(await get('glsl-shader-opts'), 'mq_mode=1');
  });

  test('a video without sound that plays in slow motion gets a lighter picture too', async (t) => {
    const server = await jellyfin(t);
    const p = player(t, server, 1, { late: 75, silent: true });
    const profile = () => (p.playback as any).mpv.get('profile').catch(() => undefined);
    await p.play('m');
    await until(async () => (await profile()) === 'marquee-lightest');
    const [at, t0] = [p.state.position, Date.now()];
    await until(() => p.state.position > at + 0.5);
    assert.ok(Date.now() - t0 < 1200, 'then it keeps up'); // slowly it would take two seconds
  });

  test('frames that come late after a jump don’t count, nor do paused ones', async (t) => {
    const server = await jellyfin(t);
    const p = player(t, server, 1, { late: 30 });
    await p.play('m');
    for (let i = 0; i < 10; i++) {
      p.playback.command({ type: 'seek-rel', by: 1 });
      await moment(60);
    }
    p.playback.command({ type: 'toggle-pause' });
    await moment(500);
    assert.equal(await (p.playback as any).mpv.get('profile').catch(() => undefined), undefined);
  });

  test('the volume is kept, however soon it’s closed', async (t) => {
    const server = await jellyfin(t);
    const p = player(t, server);
    await p.play('m');
    p.playback.command({ type: 'volume', value: 55 });
    await until(() => p.state.volume === 55);
    p.playback.stop();
    assert.deepEqual(p.volume, { level: 55, muted: false });
  });

  test('quitting: nothing stays behind, and the server hears where it was', async (t) => {
    const server = await jellyfin(t);
    const p = player(t, server, 1, { quitMs: 5_000 });
    await p.play('m', { startTicks: 20 * TICKS });
    await p.playback.finish();
    assert.deepEqual(server.at('Stopped'), [20]);
    await until(() => !running(p.pids[0]), 1_000);
  });
});

describe('the quality a video plays in on Windows', { skip: process.platform === 'win32', concurrency: true }, () => {
  type Player = ReturnType<typeof player>;
  const pick = (p: Player, quality: Quality) => p.playback.command({ type: 'quality', quality });
  const mpv = (p: Player) => (p.playback as any).mpv;
  /** The subtitle on the picture that came beside the video, by the server's number. */
  const beside = async (p: Player) => {
    const sub = (await mpv(p).get('track-list')).find((x: any) => x.type === 'sub' && x.selected);
    return sub && Number(/Subtitles\/(\d+)/.exec(sub['external-filename'])?.[1]);
  };
  const kinds = (server: { streams: string[] }) => server.streams.map((x) => x.replace(/ \d+$/, ''));

  test('a limit from Settings: the server makes a smaller one, with the sound and subtitles by its own numbers', async (t) => {
    const server = await jellyfin(t);
    const p = player(t, server, 1, { quality: 4_000_000 });
    await p.play('m', { startTicks: 40 * TICKS, subtitleIndex: 3 });
    assert.deepEqual(server.asks, ['4 Mbps, sound 2, subtitle 3']);
    assert.deepEqual(server.streams, ['4 Mbps 40']);
    assert.deepEqual(p.state.quality, { chosen: 4_000_000, now: LIMITS[3], limits: LIMITS.slice(3), file: 'H.264 · 8.2 Mbps' });
    assert.equal(p.state.file, undefined, 'the timeline’s pictures aren’t made of the large file meanwhile');
    assert.deepEqual(p.state.tracks.map((x) => `${x.type} ${x.id}${x.selected ? ' on' : ''}`), ['audio 1', 'audio 2 on', 'sub 3 on', 'sub 4', 'sub 5']);
    await until(async () => (await beside(p)) === 3);
    assert.deepEqual(server.subtitles, ['3 Stream.srt']);
    p.playback.command({ type: 'stats' });
    await until(() => p.state.stats?.includes('Playback: Converted by the server to 720p, at most 4 Mbps'));
    p.playback.stop();
    await until(() => server.at('Stopped').length && server.freed.length);
    assert.deepEqual(server.reports.map((r) => `${r.what} ${r.PlayMethod} ${r.PlaySessionId}`), ['Playing Transcode made1', 'Stopped Transcode made1']);
    assert.deepEqual(server.freed, ['made1']);
    assert.deepEqual(p.notes, []);
  });

  test('another one while it plays: on from the same place, and still paused', async (t) => {
    const server = await jellyfin(t);
    const p = player(t, server);
    await p.play('m', { startTicks: 40 * TICKS });
    p.playback.command({ type: 'toggle-pause' });
    await moment();
    const at = Math.round(p.state.position);
    pick(p, 1_500_000);
    assert.equal(p.state.quality?.chosen, 1_500_000, 'the choice shows at once');
    assert.equal(p.state.buffering, true);
    await until(() => !p.state.buffering);
    assert.deepEqual(server.streams, ['file 40', `1.5 Mbps ${at}`]);
    assert.equal(p.state.paused, true);
    assert.equal(await mpv(p).get('pause'), true);
    assert.equal(Math.round(p.state.position), at);
    pick(p, 'original');
    await until(() => server.streams.length === 3 && !p.state.buffering);
    assert.equal(server.streams[2], `file ${at}`);
    assert.equal(p.state.quality?.now, undefined);
    assert.match(p.state.file!, /\/Videos\/m\/stream\?static=true/);
    assert.deepEqual(server.freed, ['made1']);
    p.playback.command({ type: 'toggle-pause' });
    await until(() => p.state.position > at + 0.7);
    assert.equal(p.count('started'), 1);
    assert.equal(p.count('error'), 0);
    assert.equal(server.at('Playing').length, 1);
    assert.deepEqual(p.notes, []);
  });

  test('what’s picked stays for the next episode, until the player is closed', async (t) => {
    const server = await jellyfin(t);
    const p = player(t, server);
    await p.play('e1');
    pick(p, 1_500_000);
    await until(() => server.streams.length === 2 && !p.state.buffering && p.state.hasNext);
    p.playback.command({ type: 'next' });
    await until(() => p.state.subtitle?.includes('Part 2') && p.count('started') === 2);
    assert.deepEqual(kinds(server), ['file', '1.5 Mbps', '1.5 Mbps']);
    assert.deepEqual(server.freed, ['made1']);
    p.playback.stop();
    await p.play('e1');
    assert.equal(server.streams[3], 'file 0');
    assert.equal(p.state.quality?.chosen, 'auto');
  });

  test('a server that doesn’t convert: the file plays, and the player says so', async (t) => {
    const server = await jellyfin(t);
    server.converts = false;
    const p = player(t, server, 1, { quality: 1_500_000 });
    await p.play('m');
    assert.deepEqual(server.streams, ['file 0']);
    assert.deepEqual(p.notes, [NOT_CONVERTED]);
    assert.equal(p.state.quality?.chosen, 'original');
    await until(() => server.reports.length);
    assert.equal(server.reports[0].PlayMethod, 'DirectPlay');
    assert.deepEqual(server.freed, []);
  });

  test('a smaller one that never comes: the file plays, or goes on where it was', async (t) => {
    const server = await jellyfin(t);
    server.converts = 'badly';
    const p = player(t, server, 1, { quality: 1_500_000 });
    await p.play('m');
    assert.deepEqual(server.streams, ['1.5 Mbps 0', 'file 0']);
    assert.deepEqual(p.notes, [NOT_CONVERTED]);
    p.playback.stop();
    server.streams.length = 0;
    const other = player(t, server);
    await other.play('m', { startTicks: 40 * TICKS });
    other.playback.command({ type: 'toggle-pause' });
    pick(other, 4_000_000);
    await until(() => server.streams.length === 3 && !other.state.buffering);
    assert.deepEqual(server.streams, ['file 40', '4 Mbps 40', 'file 40']);
    assert.match(other.notes[0], /^Couldn’t switch\. /);
    assert.equal(other.state.quality?.chosen, 'auto');
    assert.equal(other.state.paused, true);
    assert.equal(other.count('error'), 0);
  });

  test('Auto comes down when the connection doesn’t keep up, starts the next one there, and is back up at a jump', async (t) => {
    const server = await jellyfin(t);
    server.line = 6_000_000;
    const p = player(t, server, 20);
    await p.play('e1');
    await until(() => p.state.quality?.now);
    assert.deepEqual(p.state.quality?.now, LIMITS[3]);
    assert.equal(p.state.quality?.chosen, 'auto');
    assert.deepEqual(p.notes, [comingDown(LIMITS[3])]);
    await until(() => server.streams.length === 2 && !p.state.buffering);
    const { position } = p.state;
    assert.ok(position > 1 && position < 40, `it was at ${position}`);
    await until(() => p.state.position > position + 20);
    assert.deepEqual(kinds(server), ['file', '4 Mbps'], 'and there it stays');
    p.playback.stop();

    await p.play('e2', { startTicks: 50 * TICKS });
    assert.equal(server.streams[2], '4 Mbps 50', 'the connection is known now');
    p.playback.command({ type: 'toggle-pause' });
    // It's a better one now, and what it has read shows it. Unpaused, for it to be looked at.
    server.line = 80_000_000;
    p.playback.command({ type: 'toggle-pause' });
    await until(() => (p.playback as any).quality.pace.speed > 20_000_000);
    await until(() => (p.state.bufferedTo ?? 0) > 95);
    p.playback.command({ type: 'seek', to: 90 });
    await moment(100);
    assert.equal(server.streams.length, 3, 'what’s here already isn’t loaded again');
    p.playback.command({ type: 'seek', to: 10 });
    await until(() => server.streams.length === 4 && !p.state.buffering);
    assert.equal(server.streams[3], 'file 10');
    assert.equal(p.state.quality?.now, undefined);
    assert.equal(p.notes.length, 1);
  });

  test('Auto on a server that doesn’t convert: it says so, and plays on', async (t) => {
    const server = await jellyfin(t);
    server.converts = false;
    server.line = 6_000_000;
    const p = player(t, server, 20);
    await p.play('e1');
    await until(() => p.notes.length === 2);
    assert.deepEqual(p.notes, [comingDown(LIMITS[3]!), NOT_CONVERTED]);
    await until(() => !p.state.buffering);
    const { position } = p.state;
    await until(() => p.state.position > position + 20);
    assert.deepEqual(kinds(server), ['file', 'file'], 'it isn’t tried again and again');
    assert.equal(p.state.quality?.now, undefined);
    assert.equal(p.notes.length, 2);
  });

  test('picked while the video still opens: it opens with that', async (t) => {
    const server = await jellyfin(t);
    server.wait = 200;
    const p = player(t, server);
    const playing = p.play('m', { startTicks: 40 * TICKS }).catch((e) => assert.ok(e instanceof Superseded, String(e)));
    await until(() => server.streams.length);
    pick(p, 1_500_000);
    await playing;
    await until(() => !p.state.loading && server.reports.length);
    assert.deepEqual(server.streams, ['file 40', '1.5 Mbps 40']);
    assert.deepEqual(server.reports.map((r) => `${r.what} ${r.PlayMethod}`), ['Playing Transcode']);
    assert.equal(p.count('started'), 1);
  });

  test('picked while the connection is down: it goes on with that once it’s back', async (t) => {
    const server = await jellyfin(t);
    server.cut = { at: 30, down: true };
    const p = player(t, server, 50);
    await p.play('m');
    await until(() => p.state.status === RECONNECTING);
    const { refused } = server;
    pick(p, 1_500_000);
    await until(() => server.refused > refused);
    server.down = false;
    await until(() => p.count('ended'));
    assert.deepEqual(server.streams, ['file 0', '1.5 Mbps 30']);
    assert.equal(p.count('error'), 0);
    assert.deepEqual(server.at('Stopped'), [100]);
  });

  test('subtitles that are pictures are drawn into it, and the others come beside it', async (t) => {
    const server = await jellyfin(t);
    const p = player(t, server, 1, { quality: 4_000_000 });
    await p.play('e1', { subtitleIndex: 5 });
    assert.deepEqual(server.asks, ['4 Mbps, sound 2, subtitle 5']);
    p.playback.command({ type: 'stats' });
    await until(() => p.state.stats?.includes('Playback: Converted by the server to 720p, at most 4 Mbps, subtitles burned in'));
    assert.deepEqual(server.subtitles, []);

    p.playback.command({ type: 'sid', id: 4 });
    await until(async () => server.asks.length === 2 && !p.state.buffering && (await beside(p)) === 4);
    assert.equal(server.asks[1], '4 Mbps, sound 2, subtitle 4', 'made again, without the ones in the picture');
    p.playback.command({ type: 'sid', id: 3 });
    await until(async () => (await beside(p)) === 3);
    p.playback.command({ type: 'sid', id: 'no' });
    await until(async () => (await beside(p)) === undefined);
    p.playback.command({ type: 'sid', id: 4 });
    await until(async () => (await beside(p)) === 4);
    assert.equal(server.asks.length, 2, 'text doesn’t need another video');
    assert.deepEqual(server.subtitles, ['4 Stream.ass', '3 Stream.srt'], 'each comes once');

    p.playback.command({ type: 'aid', id: 1 });
    await until(async () => server.asks.length === 3 && !p.state.buffering && (await beside(p)) === 4);
    assert.equal(server.asks[2], '4 Mbps, sound 1, subtitle 4');
    assert.deepEqual(p.state.tracks.filter((x) => x.selected).map((x) => x.id), [1, 4]);
    await until(() => server.reports.length === 6);
    assert.deepEqual(server.reports.slice(1).map((r) => `${r.EventName} ${r.AudioStreamIndex} ${r.SubtitleStreamIndex}`), [
      'SubtitleTrackChange 2 4', 'SubtitleTrackChange 2 3', 'SubtitleTrackChange 2 -1', 'SubtitleTrackChange 2 4', 'AudioTrackChange 1 4',
    ]);
    assert.equal(p.remembered.length, 5, 'and counts for the rest of the show');
    assert.deepEqual(server.freed, ['made1', 'made2']);
  });
});
