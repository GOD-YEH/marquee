// A small fake Jellyfin server for developing and testing Marquee without a
// real server. It implements only the endpoints the app uses, with made-up
// movies and shows, generated artwork, a generated sample video (made with the
// bundled mpv or with ffmpeg), subtitles in SRT and ASS, intro/outro segments and playback
// progress tracking.
//
//   npm run mock          -> http://127.0.0.1:8097   (sign in as tester / test)
//
// Quick Connect: the console prints each code with the command that approves
// it, standing in for another signed-in Jellyfin app.
//
// It answers apps on this computer and in its emulators that look for a server (UDP port 7359). With MOCK_ADDRESS=http://…
// it gives that address, and answers the whole network. The emulator needs http://10.0.2.2:8097; a real phone or TV
// gets to http://127.0.0.1:8097 after: adb reverse tcp:8097 tcp:8097
//
// While it runs, answers can be slowed or made to fail, to see loading and error states:
//   curl "http://127.0.0.1:8097/mock?latency=800&fail=/Shows/NextUp,/Items/Latest"
//   curl "http://127.0.0.1:8097/mock?junk=m-4"   (m-4's own file can't be read; converted, it plays)
//   curl "http://127.0.0.1:8097/mock?file=m-4:mpeg2.mkv"  (m-4 is that file in .mock-media, described as
//      ffprobe finds it. mpeg2.mkv is made here: a picture phones and browsers can't show. Any other can be put there.)
//   curl "http://127.0.0.1:8097/mock?kbps=200"   (downloads come at 200 KB a second)
//   curl "http://127.0.0.1:8097/mock?line=5000"  (what's played comes at 5000 kbit a second in all. The titles claim more
//      than the sample takes; with file=m-4:big.mp4, which is made then, one takes what it says: 1080p at 8 Mbit/s)
//   curl "http://127.0.0.1:8097/mock?kept=s-2-s1-e4"  (this one may not be downloaded)
//   curl "http://127.0.0.1:8097/mock?convert=no" (nothing is converted, as for an account that may not)
//   curl "http://127.0.0.1:8097/mock?subs=8000&file=m-4:subs.mkv"  (m-4's subtitles are inside its video, and take 8 s the
//      first time they're asked for: a real server reads the whole file for them, which takes it minutes with a large one.
//      The titles' own are files beside the video. subs.mkv, made here, has English, Chinese and a styled one inside)
//   curl "http://127.0.0.1:8097/mock?replaced=m-4"  (m-4's file is another one now, to a download half done or a video that plays)
//   curl "http://127.0.0.1:8097/mock?gone=m-4"   (m-4's file isn't there any more)
//   curl "http://127.0.0.1:8097/mock?closed=yes"   (a page on another address may play its videos, but not read their pictures)
//   curl "http://127.0.0.1:8097/mock?away=yes"   (the server is off: every connection is cut, but for /mock)
//   curl "http://127.0.0.1:8097/mock?log=all"    (requests.log has every request, when it came and how long it took)
//   curl "http://127.0.0.1:8097/mock"            (back to normal)
// Two movies have the sound tracks they say, and are converted for a player that doesn't list the one
// it asks for, as on a real server: "After the Rain" (E-AC-3, AAC and DTS), and "Saltwater Hymn", in
// Japanese and English, for someone who set English as the one to hear though it comes second. Every
// other file is H.264 with one AAC track.
// MOCK_SHOWCASE=1 is the library in the README's pictures: more titles, as long as real ones, several begun.
// MOCK_BIG=1500 adds a library of that many movies. MOCK_REDIRECT_PORT=8098 opens a second port that
// sends everything on to this one, as a server that moved to https does. MOCK_CHROME=9222 has a Chrome
// with that debugging port draw the apps' pictures (browsers draw theirs themselves).
//
// Requests to /Sessions/* are logged to .mock-media/requests.log.
import http from 'node:http';
import dgram from 'node:dgram';
import fs from 'node:fs';
import path from 'node:path';
import { randomBytes } from 'node:crypto';
import { execFileSync, spawn, spawnSync } from 'node:child_process';
import { artwork, colourAt } from './mock-art.mjs';
import { artPng, trickplayPng } from './mock-pictures.mjs';

const PORT = Number(process.env.MOCK_PORT || 8097);
const SERVER = { Id: 'mock-server', Name: 'Mock Jellyfin' };
const ROOT = path.resolve('.mock-media');
const TICKS = 10_000_000;
const DURATION = 180; // seconds of the sample video
const USER = { Id: 'u-tester', Name: 'tester', HasPassword: true, PrimaryImageTag: 'p' };
// Also on the sign-in page: someone without a password.
const KID = { Id: 'u-kid', Name: 'Junior', HasPassword: false };
const PASSWORD = 'test';
const TOKEN = process.env.MOCK_TOKEN || 'mock-token-0123456789'; // start with another MOCK_TOKEN to test an expired sign-in
// Downloads: MOCK_NO_DOWNLOADS=1 refuses them (as for an account without the download permission);
// MOCK_DOWNLOAD_KBPS slows them, to watch progress.
const NO_DOWNLOADS = process.env.MOCK_NO_DOWNLOADS === '1';
const DOWNLOAD_KBPS = Number(process.env.MOCK_DOWNLOAD_KBPS || 0);
// MOCK_REAL_SIZES=1 reports the sample file's real size, so a phone with little room can download it.
const REAL_SIZES = process.env.MOCK_REAL_SIZES === '1';
const BIG = Number(process.env.MOCK_BIG || 0);
const SHOWCASE = process.env.MOCK_SHOWCASE === '1';

// ---------------------------------------------------------------- media
fs.mkdirSync(ROOT, { recursive: true });
const ffmpeg = ['ffmpeg', '/opt/homebrew/bin/ffmpeg'].find((x) => spawnSync(x, ['-version'], { stdio: 'ignore' }).status === 0);
// On Windows there's the mpv that Marquee brings, which writes videos as well as it plays them.
const mpv = [path.resolve('resources/mpv/mpv.com')].find((x) => process.platform === 'win32' && fs.existsSync(x));
const MPV_WRITES = ['--no-config', '--msg-level=all=error', '--ovc=libx264', '--oac=aac'];
const VIDEO = path.join(ROOT, 'sample.mkv');
if (!fs.existsSync(VIDEO)) {
  // The seed makes it the same film every time. Left to chance, one in 140 was a single color where a check looks for a picture.
  const picture = `gradients=s=1280x720:r=24:d=${DURATION}:speed=0.008:c0=0x203a8f:c1=0xd9822b:c2=0x2f8f6b:c3=0x7a3fa0:n=4:seed=12`;
  const sound = `sine=f=220:d=${DURATION}`;
  if (mpv) {
    console.log('Generating sample video with mpv…');
    execFileSync(mpv, [...MPV_WRITES, `av://lavfi:${picture}`, `--audio-file=av://lavfi:${sound}`, `--o=${VIDEO}`, '--ovcopts=preset=veryfast,crf=28']);
  } else if (ffmpeg) {
    console.log('Generating sample video with ffmpeg…');
    execFileSync(ffmpeg, ['-y', '-loglevel', 'error', '-f', 'lavfi', '-i', picture, '-f', 'lavfi', '-i', sound, '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '28', '-pix_fmt', 'yuv420p', '-c:a', 'aac', VIDEO], { stdio: 'inherit' });
  } else {
    console.error('The sample video is made with mpv (npm run fetch-mpv, on Windows) or with ffmpeg, and neither is here.');
    process.exit(1);
  }
}

// What the server sends when it converts: a playlist of fragmented MP4 pieces, H.264 and HEVC, as
// Jellyfin makes them. Needs ffmpeg; without it, only what's to be smaller is converted (with mpv).
const HLS = {};
const HLS_OUT = ['-c:a', 'aac', '-ac', '2', '-f', 'hls', '-hls_segment_type', 'fmp4', '-hls_time', '3', '-hls_playlist_type', 'vod', '-master_pl_name', 'master.m3u8'];
for (const [name, video] of Object.entries({
  h264: ['-c:v', 'libx264', '-preset', 'veryfast', '-pix_fmt', 'yuv420p'],
  hevc: process.platform === 'darwin' ? ['-c:v', 'hevc_videotoolbox', '-b:v', '2M', '-tag:v', 'hvc1'] : ['-c:v', 'libx265', '-preset', 'ultrafast', '-tag:v', 'hvc1'],
})) {
  const dir = path.join(ROOT, `hls-${name}`);
  if (ffmpeg && !fs.existsSync(path.join(dir, 'master.m3u8'))) {
    fs.mkdirSync(dir, { recursive: true });
    console.log(`Generating a converted ${name} stream with ffmpeg…`);
    spawnSync(ffmpeg, ['-y', '-loglevel', 'error', '-i', VIDEO, '-map', '0:v:0', '-map', '0:a:0', ...video, '-g', '72', ...HLS_OUT, 'main.m3u8'], { cwd: dir, stdio: 'inherit' });
  }
  if (fs.existsSync(path.join(dir, 'master.m3u8'))) HLS[name] = dir;
}

// Files with several sound tracks, each a tone of its own, to hear which one plays: English is 220 Hz
// (its commentary 440), Japanese 330.
const withSound = (name, tracks) => {
  const file = path.join(ROOT, name);
  if (ffmpeg && !fs.existsSync(file)) {
    console.log(`Generating ${name} with ffmpeg…`);
    const each = (f) => tracks.flatMap(f);
    const tones = each((t) => ['-f', 'lavfi', '-i', `sine=f=${t.tone}:d=${DURATION}`]);
    const sound = each((t, i) => ['-map', `${i + 1}`, `-c:a:${i}`, t.codec, `-ac:a:${i}`, `${t.channels}`, `-metadata:s:a:${i}`, `language=${t.language}`]);
    spawnSync(ffmpeg, ['-y', '-loglevel', 'error', '-i', VIDEO, ...tones, '-map', '0:v:0', '-c:v', 'copy', ...sound, '-strict', '-2', file], { stdio: 'inherit' });
  }
  return file;
};
const TRACKS = withSound('tracks.mkv', [
  { tone: 220, codec: 'eac3', channels: 6, language: 'eng' },
  { tone: 330, codec: 'aac', channels: 2, language: 'jpn' },
  { tone: 440, codec: 'dca', channels: 6, language: 'eng' },
]);
const LANGUAGES = withSound('languages.mkv', [
  { tone: 330, codec: 'aac', channels: 2, language: 'jpn' },
  { tone: 220, codec: 'aac', channels: 2, language: 'eng' },
]);
// And converted: the same picture with the sound that was asked for.
for (const [name, file, track] of [['h264-jpn', LANGUAGES, 0], ['h264-commentary', TRACKS, 2]]) {
  const dir = path.join(ROOT, `hls-${name}`);
  if (HLS.h264 && fs.existsSync(file) && !fs.existsSync(path.join(dir, 'master.m3u8'))) {
    fs.mkdirSync(dir, { recursive: true });
    console.log(`Generating a converted ${name} stream with ffmpeg…`);
    spawnSync(ffmpeg, ['-y', '-loglevel', 'error', '-i', path.join(HLS.h264, 'main.m3u8'), '-i', file, '-map', '0:v:0', '-map', `1:a:${track}`, '-c:v', 'copy', ...HLS_OUT, 'main.m3u8'], { cwd: dir, stdio: 'inherit' });
  }
  if (fs.existsSync(path.join(dir, 'master.m3u8'))) HLS[name] = dir;
}

/**
 * A stream for a player that asks for no more than so many bits a second and so many lines: really that much smaller. It's
 * made the first time it's asked for, which takes some seconds as on a real server, and kept.
 */
const smaller = new Map();
const makeSmaller = (file, track, { bitrate, height }) => {
  const name = `${path.parse(file).name}-${track}-${height}p-${Math.round(bitrate / 1000)}k`;
  const dir = path.join(ROOT, `hls-${name}`);
  const make = () =>
    new Promise((made) => {
      if (fs.existsSync(path.join(dir, 'master.m3u8'))) return made(dir);
      fs.mkdirSync(dir, { recursive: true });
      const most = Math.round(Math.max(bitrate - 128_000, bitrate / 2) / 1000);
      const size = `scale=-2:min(${height}\\,ih)`;
      if (!ffmpeg) {
        // Its list of what there is comes last, by hand: once that's there, everything is.
        const list = `#EXTM3U\n#EXT-X-VERSION:7\n#EXT-X-STREAM-INF:BANDWIDTH=${bitrate}\nmain.m3u8\n`;
        const picture = [`--vf=lavfi=[${size},format=yuv420p]`, `--ovcopts=preset=superfast,crf=23,maxrate=${most}k,bufsize=${most}k,g=72`];
        const pieces = ['--of=hls', '--ofopts=hls_time=3,hls_playlist_type=vod,hls_segment_type=fmp4', '--o=main.m3u8'];
        const how = [...MPV_WRITES, file, `--aid=${track + 1}`, '--audio-channels=stereo', ...picture, ...pieces];
        return spawn(mpv, how, { cwd: dir, stdio: 'inherit' }).on('close', () => (fs.writeFileSync(path.join(dir, 'master.m3u8'), list), made(dir)));
      }
      const picture = ['-vf', size, '-c:v', 'libx264', '-preset', 'superfast', '-pix_fmt', 'yuv420p', '-crf', '23', '-maxrate', `${most}k`, '-bufsize', `${most}k`];
      spawn(ffmpeg, ['-y', '-loglevel', 'error', '-i', file, '-map', '0:v:0', '-map', `0:a:${track}`, ...picture, '-g', '72', ...HLS_OUT, 'main.m3u8'], { cwd: dir, stdio: 'inherit' }).on('close', () => made(dir));
    });
  if (!smaller.has(name)) smaller.set(name, make());
  return name;
};

/** A file that takes as much as it says, for a line that's too slow for it (/mock?line=): a minute and a half of 1080p at 8 Mbit/s. */
const BIG_FILE = path.join(ROOT, 'big.mp4');
const makeBig = () => {
  if (fs.existsSync(BIG_FILE)) return;
  console.log(`Generating big.mp4 with ${ffmpeg ? 'ffmpeg' : 'mpv'}…`);
  const [picture, sound] = ['testsrc2=s=1920x1080:r=24:d=90,noise=alls=12:allf=t', 'sine=f=220:d=90'];
  if (!ffmpeg) {
    const how = '--ovcopts=preset=ultrafast,b=8M,minrate=8M,maxrate=8M,bufsize=8M,g=72';
    return execFileSync(mpv, [...MPV_WRITES, `av://lavfi:${picture},format=yuv420p`, `--audio-file=av://lavfi:${sound}`, how, '--ofopts=movflags=+faststart', `--o=${BIG_FILE}`]);
  }
  const inputs = [picture, sound].flatMap((i) => ['-f', 'lavfi', '-i', i]);
  const rate = ['-b:v', '8M', '-minrate', '8M', '-maxrate', '8M', '-bufsize', '8M'];
  spawnSync(ffmpeg, ['-y', '-loglevel', 'error', ...inputs, '-c:v', 'libx264', '-preset', 'ultrafast', '-pix_fmt', 'yuv420p', ...rate, '-g', '72', '-c:a', 'aac', '-movflags', '+faststart', BIG_FILE], { stdio: 'inherit' });
};

// A picture phones and browsers have no decoder for.
const MPEG2 = path.join(ROOT, 'mpeg2.mkv');
if (ffmpeg && !fs.existsSync(MPEG2)) {
  console.log('Generating mpeg2.mkv with ffmpeg…');
  spawnSync(ffmpeg, ['-y', '-loglevel', 'error', '-i', VIDEO, '-map', '0:v:0', '-map', '0:a:0', '-c:v', 'mpeg2video', '-q:v', '6', '-c:a', 'copy', MPEG2], { stdio: 'inherit' });
}

const srtTime = (s) => {
  const ms = Math.round(s * 1000);
  const p = (n, w = 2) => String(n).padStart(w, '0');
  return `${p(Math.floor(ms / 3600000))}:${p(Math.floor(ms / 60000) % 60)}:${p(Math.floor(ms / 1000) % 60)},${p(ms % 1000, 3)}`;
};
const assTime = (s) => {
  const cs = Math.round(s * 100);
  const p = (n) => String(n).padStart(2, '0');
  return `${Math.floor(cs / 360000)}:${p(Math.floor(cs / 6000) % 60)}:${p(Math.floor(cs / 100) % 60)}.${p(cs % 100)}`;
};
const EN_LINES = [
  'Subtitle check: plain SRT text.',
  'The harbor lights come on at dusk.',
  'Have you seen the lighthouse keeper?',
  'We should leave before the tide turns.',
  'This line is a little longer, to see how wrapping looks on screen.',
  '{\\an8}This one goes to the top of the picture.',
];
const ZH_LINES = ['字幕测试：这是一行中文字幕。', '港口的灯在黄昏时亮起。', '你见过灯塔的守护人吗？', '我们应该在涨潮之前离开。', '这一句稍微长一点，用来看看换行的效果。', '没有人记得是谁建造了那座桥。'];
if (SHOWCASE) EN_LINES.splice(0, EN_LINES.length, 'The light went out at nine.', 'It has never gone out before.', 'Then somebody put it out.', 'We cross tonight, or not at all.', 'Every light has a story.');
const srt = (lines) =>
  Array.from({ length: Math.floor((SHOWCASE ? 9000 : DURATION) / 5) }, (_, i) => `${i + 1}\n${srtTime(i * 5 + 0.5)} --> ${srtTime(i * 5 + 4.5)}\n${lines[i % lines.length]}\n`).join('\n');
fs.writeFileSync(path.join(ROOT, 'en.srt'), srt(EN_LINES));
fs.writeFileSync(path.join(ROOT, 'zh.srt'), srt(ZH_LINES));
fs.writeFileSync(
  path.join(ROOT, 'styled.ass'),
  `[Script Info]
ScriptType: v4.00+
PlayResX: 1920
PlayResY: 1080

[V4+ Styles]
Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding
Style: Default,Georgia,64,&H0000E1FF,&H000000FF,&H00402000,&H80000000,0,1,0,0,100,100,0,0,1,3,1,2,40,40,50,1
Style: Sign,Trebuchet MS,48,&H00FFFFFF,&H000000FF,&H00804000,&H00000000,1,0,0,0,100,100,2,0,1,2,0,8,40,40,60,1
Style: Attached,Liberation Sans,44,&H00FFFFFF,&H000000FF,&H00000000,&H00000000,1,0,0,0,100,100,0,0,1,2,0,7,60,40,60,1
Style: CJK,Mock Missing Font,56,&H00FFFFFF,&H000000FF,&H00000000,&H80000000,0,0,0,0,100,100,0,0,1,3,1,2,40,40,120,1

[Events]
Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text
${Array.from({ length: Math.floor(DURATION / 5) }, (_, i) => `Dialogue: 0,${assTime(i * 5 + 0.5)},${assTime(i * 5 + 4.5)},Default,,0,0,0,,Styled ASS line ${i + 1} (Georgia, italic, amber)`).join('\n')}
${Array.from({ length: Math.floor(DURATION / 10) }, (_, i) => `Dialogue: 1,${assTime(i * 10)},${assTime(i * 10 + 8)},Sign,,0,0,0,,{\\fad(300,300)}SIGN: Harbor Station`).join('\n')}
${Array.from({ length: Math.floor(DURATION / 10) }, (_, i) => `Dialogue: 2,${assTime(i * 10)},${assTime(i * 10 + 8)},Attached,,0,0,0,,In the attached font (Liberation Sans)`).join('\n')}
${Array.from({ length: Math.floor(DURATION / 5) }, (_, i) => `Dialogue: 0,${assTime(i * 5 + 0.5)},${assTime(i * 5 + 4.5)},CJK,,0,0,0,,${ZH_LINES[i % ZH_LINES.length]}`).join('\n')}
`,
);

// ---------------------------------------------------------------- library
/** The sample with those subtitles inside. */
const SUBS = path.join(ROOT, 'subs.mkv');
if (ffmpeg && !SHOWCASE && !fs.existsSync(SUBS)) {
  console.log('Generating subs.mkv with ffmpeg…');
  const files = ['en.srt', 'zh.srt', 'styled.ass'].map((f) => path.join(ROOT, f));
  const names = [['eng', 'English'], ['chi', 'Chinese'], ['eng', 'Styled']].flatMap(([language, title], i) => [`-metadata:s:s:${i}`, `language=${language}`, `-metadata:s:s:${i}`, `title=${title}`]);
  spawnSync(ffmpeg, ['-y', '-loglevel', 'error', '-i', VIDEO, ...files.flatMap((f) => ['-i', f]), '-map', '0', '-map', '1', '-map', '2', '-map', '3', '-c', 'copy', ...names, '-disposition:s:0', 'default', SUBS], { stdio: 'inherit' });
}

const now = Date.now();
const day = 86400000;
let seq = 0;
const iso = (d) => new Date(d).toISOString();
const PALETTE = [
  ['#1d3b8b', '#d9822b'],
  ['#0f5257', '#f2c14e'],
  ['#3d1e6d', '#e0607e'],
  ['#14213d', '#4ea8de'],
  ['#2d6a4f', '#b7e4c7'],
  ['#5f0f40', '#fb8b24'],
  ['#22223b', '#c9ada7'],
  ['#003049', '#d62828'],
];

const people = [
  ['p-ava', 'Ava Chen'],
  ['p-marcus', 'Marcus Hale'],
  ['p-lena', 'Lena Ortiz'],
  ['p-kenji', 'Kenji Mori'],
  ['p-priya', 'Priya Nair'],
  ['p-sam', 'Sam Ruiz'],
].map(([Id, Name]) => ({ Id, Name, Type: 'Person', ImageTags: { Primary: 'p' }, Overview: `${Name} is a fictional actor who only exists on this mock server.` }));
Object.assign(people[0], { PremiereDate: iso(Date.UTC(1978, 2, 4)), ProductionLocations: ['Bergen, Norway'] });
Object.assign(people[1], { PremiereDate: iso(Date.UTC(1941, 9, 21)), EndDate: iso(Date.UTC(2019, 4, 2)) });
// A biography long enough to be cut short on the person page.
people[0].Overview +=
  ' ' +
  [
    'Born in a town that was drawn on the back of an envelope, Ava first appeared in a school play about the weather.',
    'The part had no lines, and the reviews singled out how convincingly it was not said.',
    'A run of small roles followed: a passenger, a second passenger, and the voice of a lift.',
    'Northbound made the name known to people who do not exist, and Paper Lanterns kept it there.',
    'Between films there is a small workshop, a large dog and a collection of tide tables.',
    'Asked about the secret of a long career, the answer has always been the same: arrive early, bring lunch, and never argue with a lighthouse.',
  ].join(' ');
const cast = (i) => [
  { ...people[i % 5], Role: 'Captain Ward', Type: 'Actor', PrimaryImageTag: 'p' },
  { ...people[(i + 1) % 5], Role: 'Iris', Type: 'Actor', PrimaryImageTag: 'p' },
  { ...people[(i + 2) % 5], Role: 'The Keeper', Type: 'Actor', PrimaryImageTag: 'p' },
  { ...people[5], Role: '', Type: 'Director', PrimaryImageTag: 'p' },
];

const streams = (hdr = true) => [
  { Index: 0, Type: 'Video', Codec: hdr ? 'hevc' : 'h264', Width: hdr ? 3840 : 1920, Height: hdr ? 2160 : 1080, VideoRange: hdr ? 'HDR' : 'SDR', VideoRangeType: hdr ? 'HDR10' : 'SDR', IsDefault: true, RealFrameRate: 24, AverageFrameRate: 24 },
  { Index: 1, Type: 'Audio', Codec: hdr ? 'truehd' : 'aac', Language: 'eng', DisplayTitle: hdr ? 'English - Dolby TrueHD Atmos 7.1' : 'English - AAC - 5.1', Profile: hdr ? 'Dolby TrueHD + Dolby Atmos' : 'LC', Channels: hdr ? 8 : 6, IsDefault: true },
  { Index: 2, Type: 'Subtitle', Codec: 'subrip', Language: 'eng', DisplayTitle: 'English - SRT - External', IsExternal: true },
  { Index: 3, Type: 'Subtitle', Codec: 'subrip', Language: 'chi', DisplayTitle: 'Chinese - SRT - External', IsExternal: true },
  { Index: 4, Type: 'Subtitle', Codec: 'ass', Language: 'eng', DisplayTitle: 'English Styled - ASS - External', IsExternal: true },
  { Index: 5, Type: 'Audio', Codec: 'aac', Language: 'jpn', DisplayTitle: 'Japanese - AAC - Stereo', Channels: 2 },
];
/**
 * The movies whose file has the sound their details say: one with a track most players can't decode
 * first, and one in two languages, for someone who set the second as the one to hear.
 */
const OWN_SOUND = {
  'After the Rain': {
    file: TRACKS,
    hears: 1,
    audio: [
      { Codec: 'eac3', Language: 'eng', DisplayTitle: 'English - Dolby Digital+ - 5.1', Channels: 6, IsDefault: true },
      { Codec: 'aac', Language: 'jpn', DisplayTitle: 'Japanese - AAC - Stereo', Channels: 2 },
      { Codec: 'dts', Language: 'eng', Title: 'Commentary', DisplayTitle: 'Commentary - English - DTS - 5.1', Channels: 6 },
    ],
  },
  'Saltwater Hymn': {
    file: LANGUAGES,
    hears: 2,
    audio: [
      { Codec: 'aac', Language: 'jpn', DisplayTitle: 'Japanese - AAC - Stereo', Channels: 2, IsDefault: true },
      { Codec: 'aac', Language: 'eng', DisplayTitle: 'English - AAC - Stereo', Channels: 2 },
    ],
  },
};
const ownSound = (id, name) => {
  const own = OWN_SOUND[name];
  if (!own || !fs.existsSync(own.file)) return undefined;
  const [video, ...rest] = streams(false);
  const subtitles = rest.filter((s) => s.Type === 'Subtitle');
  return {
    ...source(id, 'Default', false),
    ...(REAL_SIZES && { Size: fs.statSync(own.file).size }),
    MediaStreams: [video, ...own.audio.map((s) => ({ Type: 'Audio', ...s })), ...subtitles].map((s, Index) => ({ ...s, Index })),
    DefaultAudioStreamIndex: own.hears,
    DefaultSubtitleStreamIndex: own.audio.length + 1,
  };
};
/** The file behind a title. */
const fileOf = (id) => {
  const file = slow.files.get(id) ?? OWN_SOUND[items.get(id)?.Name]?.file;
  return file && fs.existsSync(file) ? file : VIDEO;
};
const TYPES = { '.mkv': 'video/x-matroska', '.webm': 'video/webm', '.avi': 'video/x-msvideo', '.ts': 'video/mp2t' };
const typeOf = (file) => TYPES[path.extname(file)] ?? 'video/mp4';
/** What ffprobe finds in a file. Without it there's only what's known of the one that mpv makes. */
const probe = (file) => {
  if (ffmpeg) return JSON.parse(execFileSync(ffmpeg.replace(/ffmpeg$/, 'ffprobe'), ['-v', 'error', '-show_streams', '-show_format', '-of', 'json', file]));
  if (file !== BIG_FILE) throw new Error('it isn’t here');
  const size = fs.statSync(file).size;
  return {
    streams: [
      { index: 0, codec_type: 'video', codec_name: 'h264', width: 1920, height: 1080, pix_fmt: 'yuv420p' },
      { index: 1, codec_type: 'audio', codec_name: 'aac', channels: 1, channel_layout: 'mono' },
    ],
    format: { duration: 90, size, bit_rate: Math.round((size * 8) / 90) },
  };
};
/** "24000/1001" as Jellyfin gives it. */
const rateOf = (said) => {
  const [n, of = 1] = String(said ?? '').split('/').map(Number);
  return n / of || undefined;
};
/** That in Jellyfin's words. */
const describe = (id, file) => {
  const found = probe(file);
  const kinds = { video: 'Video', audio: 'Audio', subtitle: 'Subtitle' };
  const MediaStreams = found.streams.map((s) => ({
    Index: s.index,
    Type: kinds[s.codec_type] ?? 'Data',
    Codec: s.codec_name,
    Profile: s.profile,
    Language: s.tags?.language,
    Title: s.tags?.title,
    DisplayTitle: [s.tags?.language, s.codec_name.toUpperCase(), s.channel_layout].filter(Boolean).join(' - '),
    Channels: s.channels,
    IsDefault: !!s.disposition?.default,
    ...(s.codec_type === 'video' && { Width: s.width, Height: s.height, BitDepth: /1[02]/.test(s.pix_fmt) ? 10 : 8, RealFrameRate: rateOf(s.r_frame_rate), AverageFrameRate: rateOf(s.avg_frame_rate), VideoRange: 'SDR', VideoRangeType: 'SDR' }),
  }));
  return {
    RunTimeTicks: Math.round(found.format.duration * TICKS),
    MediaSources: [
      {
        ...source(id, 'Default', false),
        Container: path.extname(file).slice(1),
        Size: Number(found.format.size),
        Bitrate: Number(found.format.bit_rate),
        MediaStreams,
        DefaultAudioStreamIndex: MediaStreams.find((s) => s.Type === 'Audio')?.Index,
        DefaultSubtitleStreamIndex: MediaStreams.find((s) => s.Type === 'Subtitle' && s.IsDefault)?.Index ?? -1,
      },
    ],
  };
};
/** The converted stream's sound: that of the track asked for, where the file's tracks differ. */
const soundOf = (id, m, audio) => {
  const s = m.MediaStreams.find((x) => x.Type === 'Audio' && x.Index === (audio ?? m.DefaultAudioStreamIndex));
  return !OWN_SOUND[items.get(id)?.Name] ? '' : s?.Title ? '-commentary' : s?.Language === 'jpn' ? '-jpn' : '';
};
/** Which of its file's sound tracks that is. The sample has one, whatever a title says. */
const trackOf = (id, m, audio) =>
  fileOf(id) === VIDEO ? 0 : Math.max(0, m.MediaStreams.filter((s) => s.Type === 'Audio').findIndex((s) => s.Index === (audio ?? m.DefaultAudioStreamIndex)));
/** What a player asks the server to keep to, when the file takes more: so many bits a second, and the lines its profile allows whatever the codec. */
const limitIn = (ask, m) => {
  const bitrate = Math.min(...[ask.MaxStreamingBitrate, ask.DeviceProfile?.MaxStreamingBitrate].filter((n) => n > 0));
  const rules = (ask.DeviceProfile?.CodecProfiles || []).filter((c) => c.Type === 'Video' && !c.Codec).flatMap((c) => c.Conditions);
  return bitrate < m.Bitrate ? { bitrate, height: Math.min(1080, ...rules.filter((r) => r.Property === 'Height').map((r) => Number(r.Value))) } : undefined;
};
/** Whether a profile's conditions for a codec hold, by Jellyfin's own rule: what isn't known counts as fine. */
const meets = (conditions, s) =>
  conditions.every(({ Condition, Property, Value }) => {
    const is = { VideoBitDepth: s.BitDepth, Width: s.Width, Height: s.Height, VideoProfile: s.Profile, VideoRangeType: s.VideoRangeType, AudioChannels: s.Channels, AudioProfile: s.Profile }[Property];
    if (is == null || is === 'Unknown') return true;
    const any = Value.toLowerCase().split('|').includes(String(is).toLowerCase());
    return Condition === 'LessThanEqual' ? is <= Number(Value) : Condition === 'NotEquals' ? !any : Condition === 'Equals' || Condition === 'EqualsAny' ? any : true;
  });
/** Whether a player that sent this profile plays a file with these streams as it is, listening to `audio`. */
const playsAsIs = (profile, m, audio) => {
  const sound = m.MediaStreams.find((s) => s.Type === 'Audio' && s.Index === (audio ?? m.DefaultAudioStreamIndex));
  const picture = m.MediaStreams.find((s) => s.Type === 'Video');
  const has = (list, x) => !list || !x || list.split(',').includes(x);
  if (!profile) return true;
  const keeps = (type, s) => (profile.CodecProfiles || []).filter((p) => p.Type === type && p.Codec === s?.Codec).every((p) => meets(p.Conditions, s));
  const fits = keeps('Video', picture) && keeps('VideoAudio', sound);
  return fits && (profile.DirectPlayProfiles || []).some((p) => p.Type === 'Video' && has(p.Container, m.Container) && has(p.VideoCodec, picture?.Codec) && has(p.AudioCodec, sound?.Codec));
};
const source = (id, name = 'Default', hdr = true) => ({
  Id: id,
  Name: name,
  Container: 'mkv',
  Size: REAL_SIZES ? fs.statSync(VIDEO).size : hdr ? 48_300_000_000 : 9_800_000_000,
  Bitrate: hdr ? 58_000_000 : 12_000_000,
  MediaStreams: streams(hdr),
  DefaultAudioStreamIndex: 1,
  DefaultSubtitleStreamIndex: 2,
  // A font attached to the file, as MKVs with styled subtitles carry: the styled track's "Attached" style uses it.
  MediaAttachments: [{ Index: 0, Codec: 'woff2', MimeType: 'font/woff2', FileName: 'LiberationSans.woff2', DeliveryUrl: `/Videos/${id}/${id}/Attachments/0` }],
});

const items = new Map();
const add = (it) => (items.set(it.Id, it), it);

const MOVIES = [
  ['Northbound', 2023, 'PG-13', 7.8, 'A cartographer follows a hand-drawn map north, chasing a coastline that no satellite has ever photographed.', ['Adventure', 'Drama']],
  ['The Quiet Orchard', 2021, 'PG', 7.1, 'Three sisters return to the family orchard for one last harvest, and find the trees remember more than they do.', ['Drama', 'Family']],
  ['Paper Lanterns', 2024, 'PG-13', 8.2, 'In a city where every light is handmade, a lantern maker discovers one that refuses to go out.', ['Fantasy', 'Romance']],
  ['Signal & Noise', 2022, 'R', 6.9, 'A radio engineer intercepts a broadcast from a station that closed forty years ago.', ['Thriller', 'Mystery']],
  ['Glass Harbor', 2020, 'PG-13', 7.4, 'When the harbor freezes overnight, a ferry crew has one day to bring the island home.', ['Drama', 'Thriller']],
  ['Saltwater Hymn', 2019, 'PG', 6.6, 'A choir from a fishing village enters a national competition with a song nobody can explain.', ['Music', 'Drama']],
  ['Low Tide', 2023, 'R', 7.0, 'Two detectives, one shoreline and a tide table that keeps lying.', ['Crime', 'Mystery']],
  ['After the Rain', 2024, 'PG-13', 7.9, 'A delivery rider and a stranded tourist cross a city in one long, rain-soaked night.', ['Romance', 'Comedy']],
];
if (SHOWCASE)
  MOVIES.push(
    ['Emberfall', 2023, 'PG-13', 7.6, 'A mountain wakes, and the two people who can read it haven’t spoken in years.', ['Adventure', 'Drama']],
    ['Slow Comet', 2022, 'PG', 7.3, 'It passes once in nine hundred years. She has eleven nights to learn how to look.', ['Science Fiction', 'Drama']],
    ['The Kite Keeper', 2021, 'PG', 7.7, 'On an island without wind, a boy inherits four hundred kites.', ['Family', 'Adventure']],
    ['Winter Parallel', 2024, 'R', 7.2, 'Two search parties leave the same cabin. Only one of them set out this year.', ['Thriller', 'Mystery']],
    ['Midnight Ferry', 2020, 'PG-13', 6.9, 'The last crossing of the season carries nine passengers, and lands with ten.', ['Mystery', 'Romance']],
    ['House on the Ridge', 2023, 'R', 6.8, 'The lights were on before the wires were.', ['Horror', 'Mystery']],
    ['Second Dusk', 2019, 'R', 7.5, 'A witness remembers the same evening twice, and only one of them happened.', ['Crime', 'Thriller']],
    ['Copper Sky', 2023, 'PG-13', 7.4, 'A water carrier crosses the dry sea with a map drawn for boats.', ['Adventure', 'Drama']],
    ['Far Orbit', 2024, 'PG-13', 8.1, 'The supply ship is six years late, and right on time.', ['Science Fiction', 'Adventure']],
    ['The Long Estuary', 2018, 'PG', 7.0, 'A pilot guides one last ship up the river she grew up on.', ['Drama']],
    ['Neon Monsoon', 2022, 'R', 7.1, 'One courier, one parcel and a city under a metre of water.', ['Action', 'Crime']],
    ['Moth Season', 2021, 'PG-13', 7.2, 'Every hundredth summer the forest lights itself.', ['Fantasy', 'Mystery']],
    ['Quiet Engines', 2020, 'PG', 6.7, 'The night shift of a clock factory finds the hour nobody made.', ['Drama', 'History']],
    ['A Field of Static', 2023, 'PG-13', 7.3, 'A farmer’s new antenna picks up tomorrow’s weather, and then tomorrow’s news.', ['Science Fiction', 'Thriller']],
    ['Salt Cathedral', 2017, 'PG', 6.9, 'Four climbers and one bell, a day’s walk from any road.', ['Adventure', 'History']],
    ['Blue Meridian', 2024, 'PG-13', 7.8, 'A solo sailor hears a second heartbeat on the sonar.', ['Adventure', 'Drama']],
  );
MOVIES.forEach(([Name, ProductionYear, OfficialRating, CommunityRating, Overview, Genres], i) => {
  const Id = `m-${i + 1}`;
  const twoVersions = Name === 'Glass Harbor';
  add({
    Id,
    Name,
    SortName: Name.replace(/^The /, ''),
    Type: 'Movie',
    ParentId: 'v-movies',
    ProductionYear,
    PremiereDate: iso(Date.UTC(ProductionYear, i % 12, 10)),
    DateCreated: iso(now - i * 3 * day),
    OfficialRating,
    CommunityRating,
    CriticRating: 70 + ((i * 7) % 28),
    Overview,
    Taglines: [['Some maps draw themselves.', 'Every light has a story.', 'The tide always returns.'][i % 3]],
    Genres,
    Studios: [{ Name: 'Mock Pictures' }],
    People: cast(i),
    RunTimeTicks: DURATION * TICKS,
    ImageTags: { Primary: 'p', Logo: 'l', Thumb: 't' },
    BackdropImageTags: ['b'],
    PrimaryImageAspectRatio: 2 / 3,
    Chapters: ['Opening', 'The Letter', 'Crossing', 'What the Tide Left', 'Home'].map((Name, k) => ({ StartPositionTicks: k * 36 * TICKS, Name })),
    MediaSources: twoVersions ? [source(Id, '4K HDR', true), source(`${Id}-1080`, '1080p', false)] : [ownSound(Id, Name) ?? source(Id, 'Default', i % 2 === 0)],
    _palette: PALETTE[i % PALETTE.length],
  });
});

const SHOWS = [
  ['Harbor Lights', 2022, 'TV-14', 8.4, 'A lighthouse town where every keeper has kept one secret too many.', ['Drama', 'Mystery'], [4, 4]],
  ['Starfall Academy', 2024, 'TV-PG', 8.0, 'Students of a floating academy study the stars, and the stars study them back.', ['Animation', 'Fantasy'], [6]],
];
if (SHOWCASE)
  SHOWS.push(
    ['Lantern Street', 2023, 'TV-14', 8.3, 'Six neighbours, one street, and a lamp that’s lit every night by nobody.', ['Drama', 'Mystery'], [6]],
    ['The Cartographers', 2021, 'TV-PG', 7.8, 'A map room at the end of the empire keeps drawing places that aren’t there yet.', ['Adventure', 'History'], [5]],
    ['Deep Winter Radio', 2022, 'TV-MA', 8.1, 'Four months of night, one transmitter, and a voice that answers a little too soon.', ['Thriller', 'Science Fiction'], [6]],
  );
// One in Chinese, whose files have chapters without names.
else SHOWS.push(['潮汐小镇', 2023, 'TV-PG', 7.9, 'A town that moves with the tide, and the postman who has to find it every morning.', ['Drama', 'Comedy'], [4]]);
const nameless = (show) => !SHOWCASE && show === 's-3';
// Starfall Academy isn't marked for skipping: its chapters are named for it, as in many files. (In the README's pictures it is.)
const named = (show) => !SHOWCASE && show === 's-2';
SHOWS.forEach(([Name, ProductionYear, OfficialRating, CommunityRating, Overview, Genres, seasons], si) => {
  const sid = `s-${si + 1}`;
  const pal = PALETTE[(si + 3) % PALETTE.length];
  add({
    Id: sid,
    Name,
    SortName: Name,
    Type: 'Series',
    ParentId: 'v-shows',
    ProductionYear,
    PremiereDate: iso(Date.UTC(ProductionYear, 2, 1)),
    // The other way round than their newest episodes came: what's new goes by those.
    DateCreated: iso(now - (100 - si) * day),
    DateLastMediaAdded: iso(now - si * day),
    OfficialRating,
    CommunityRating,
    Overview,
    Genres,
    People: cast(si + 2),
    ChildCount: seasons.length,
    Status: 'Continuing',
    ImageTags: { Primary: 'p', Logo: 'l', Thumb: 't' },
    BackdropImageTags: ['b'],
    _palette: pal,
  });
  // Harbor Lights has Specials (season 0) too, which Jellyfin lists first.
  const numbered = si === 0 ? [[0, 2], ...seasons.map((n, k) => [k + 1, n])] : seasons.map((n, k) => [k + 1, n]);
  numbered.forEach(([number, count]) => {
    const k = number - 1;
    const seasonId = `${sid}-s${number}`;
    const seasonName = number ? `Season ${number}` : 'Specials';
    add({ Id: seasonId, Name: seasonName, Type: 'Season', SeriesId: sid, SeriesName: Name, IndexNumber: number, ImageTags: { Primary: 'p' }, _palette: pal });
    for (let e = 1; e <= count; e++) {
      add({
        Id: `${seasonId}-e${e}`,
        Name: number ? ['The Keeper', 'Low Water', 'Signal Fire', 'Fog Bank', 'Night Shift', 'First Light'][(e + k) % 6] : ['Behind the Light', 'The Lost Reel'][e - 1],
        Type: 'Episode',
        SeriesId: sid,
        SeriesName: Name,
        SeasonId: seasonId,
        SeasonName: seasonName,
        IndexNumber: e,
        ParentIndexNumber: number,
        ProductionYear,
        // A server keeps the date as midnight where it is, turned into UTC: here one east of Greenwich.
        PremiereDate: iso(Date.UTC(ProductionYear, Math.max(0, k) * 3, number ? e * 7 : 200 + e) - 8 * 3600e3),
        DateCreated: iso(now - (seq++ % 9) * day),
        OverviewSource: 1,
        Overview: `Episode ${e} of ${number ? `season ${number}` : 'the specials'}. Something changes in town, and nobody wants to say it out loud.`,
        RunTimeTicks: DURATION * TICKS,
        ImageTags: { Primary: 'p' },
        Chapters: (named(sid)
          ? [[0, '片头 Opening'], [20, '正片 Episode'], [150, '片尾 Ending'], [165, '预告 Preview']]
          : nameless(sid)
          ? [0, 3 + e, 88 + e, 140].map((at, c) => [at, `Chapter ${c + 1}`])
          : ['Cold Open', 'Titles', 'The Harbor', 'After Dark'].map((Name, c) => [c * 45, Name])
        ).map(([at, Name]) => ({ StartPositionTicks: at * TICKS, Name })),
        SeriesPrimaryImageTag: 'p',
        ParentBackdropItemId: sid,
        ParentBackdropImageTags: ['b'],
        ParentLogoItemId: sid,
        ParentLogoImageTag: 'l',
        ParentThumbItemId: sid,
        ParentThumbImageTag: 't',
        MediaSources: [source(`${seasonId}-e${e}`, 'Default', si === 0)],
        _palette: pal,
      });
    }
  });
});
for (const p of people) items.set(p.Id, { ...p, _palette: PALETTE[people.indexOf(p) % PALETTE.length] });
// As long as films and episodes are, with their chapters spread over that, and episodes no larger than a phone takes.
if (SHOWCASE)
  [...items.values()].filter((it) => it.MediaSources).forEach((it, i) => {
    const minutes = it.Type === 'Movie' ? 92 + ((i * 17) % 47) : 44 + ((i * 5) % 14);
    it.RunTimeTicks = minutes * 60 * TICKS;
    it.Chapters = it.Chapters?.map((c, k, all) => ({ ...c, StartPositionTicks: Math.round((k / all.length) * minutes * 60) * TICKS }));
    if (it.Type === 'Episode') for (const m of it.MediaSources) Object.assign(m, { Size: (1300 + ((i * 7) % 9) * 90) * 1e6, Bitrate: 4_000_000 });
  });

// A large library, for paging, jumping to a letter and scrolling.
if (BIG) {
  const A = ['Amber', 'Broken', 'Crimson', 'Distant', 'Electric', 'Forgotten', 'Golden', 'Hollow', 'Iron', 'Jade', 'Kind', 'Lonely', 'Midnight', 'Northern', 'Open', 'Paper', 'Quiet', 'Restless', 'Silver', 'Tall', 'Unwritten', 'Velvet', 'Winter', 'Young'];
  const B = ['Archive', 'Bridge', 'Comet', 'Door', 'Engine', 'Forest', 'Garden', 'Hour', 'Island', 'Journey', 'Kingdom', 'Letter', 'Mirror', 'Night', 'Orchard', 'Passage', 'River', 'Station', 'Tower', 'Voyage'];
  for (let i = 0; i < BIG; i++) {
    // Every pair of words once, in a mixed order, then again with a number.
    const n = (i * 7) % (A.length * B.length);
    const again = Math.floor(i / (A.length * B.length));
    const Name = `${A[n % A.length]} ${B[Math.floor(n / A.length)]}${again ? ` ${again + 1}` : ''}`;
    const Id = `b-${i + 1}`;
    const ProductionYear = 1960 + (i % 64);
    add({
      Id, Name, SortName: Name, Type: 'Movie', ParentId: 'v-archive', ProductionYear,
      PremiereDate: iso(Date.UTC(ProductionYear, i % 12, 1 + (i % 28))), DateCreated: iso(now - (30 + i) * day), OfficialRating: 'PG', CommunityRating: 5 + (i % 45) / 10,
      Overview: 'One of many, to see how a large library behaves.', Genres: [['Drama', 'Comedy', 'Mystery', 'Adventure'][i % 4]], People: cast(i), RunTimeTicks: DURATION * TICKS,
      ImageTags: { Primary: 'p' }, BackdropImageTags: ['b'], PrimaryImageAspectRatio: 2 / 3, MediaSources: [source(Id, 'Default', false)], _palette: PALETTE[i % PALETTE.length],
    });
  }
}

// Trickplay (scrubbing thumbnails): a thumbnail every 10 s in sheets of 4 × 4. The last
// sheet is shorter, like older servers make it. "Northbound" has none, to test without.
const TRICKPLAY = { Width: 320, Height: 180, TileWidth: 4, TileHeight: 4, ThumbnailCount: DURATION / 10, Interval: 10_000, Bandwidth: 0 };
for (const it of items.values())
  if (it.MediaSources && it.Name !== 'Northbound' && !SHOWCASE) it.Trickplay = Object.fromEntries(it.MediaSources.map((s) => [s.Id, { 320: TRICKPLAY }]));

/** One trickplay sheet as an SVG: each cell shows its thumbnail number and time, so a preview can be checked by eye. */
function trickplaySheet(n) {
  const { Width: w, Height: h, TileWidth: cols, TileHeight: rows, ThumbnailCount: count, Interval } = TRICKPLAY;
  const first = n * cols * rows;
  const cells = Math.min(cols * rows, count - first);
  if (!(cells > 0)) return null;
  const sheetRows = Math.ceil(cells / cols);
  let body = '';
  for (let k = 0; k < cells; k++) {
    const i = first + k;
    const x = (k % cols) * w;
    const y = Math.floor(k / cols) * h;
    const t = (i * Interval) / 1000;
    body += `<rect x="${x}" y="${y}" width="${w}" height="${h}" fill="hsl(${(i * 37) % 360} 55% 38%)"/>`;
    body += `<text x="${x + w / 2}" y="${y + h / 2 - 8}" font-size="56" font-weight="700" text-anchor="middle" dominant-baseline="middle" fill="#fff" font-family="sans-serif">#${i}</text>`;
    body += `<text x="${x + w / 2}" y="${y + h / 2 + 44}" font-size="28" text-anchor="middle" dominant-baseline="middle" fill="#fff" font-family="sans-serif">${Math.floor(t / 60)}:${String(t % 60).padStart(2, '0')}</text>`;
  }
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${cols * w}" height="${sheetRows * h}">${body}</svg>`;
}

const views = [
  { Id: 'v-movies', Name: 'Movies', Type: 'CollectionFolder', CollectionType: 'movies', ImageTags: { Primary: 'p' }, _palette: PALETTE[0] },
  { Id: 'v-shows', Name: 'Shows', Type: 'CollectionFolder', CollectionType: 'tvshows', ImageTags: { Primary: 'p' }, _palette: PALETTE[2] },
  ...(BIG ? [{ Id: 'v-archive', Name: 'Archive', Type: 'CollectionFolder', CollectionType: 'movies', ImageTags: { Primary: 'p' }, _palette: PALETTE[6] }] : []),
  // A kind Marquee can't show: it must never be offered.
  { Id: 'v-music', Name: 'Music', Type: 'CollectionFolder', CollectionType: 'music', ImageTags: { Primary: 'p' }, _palette: PALETTE[7] },
];
for (const v of views) items.set(v.Id, v);

// BlurHash: each picture as a few letters, which apps draw as a soft stand-in until the picture is
// there. Jellyfin sends them with every item; these are worked out from the artwork's own colours.
const B83 = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz#$%*+,-.:;=?@[]^_{|}~';
const b83 = (n, len) => Array.from({ length: len }, (_, i) => B83[Math.floor(n / 83 ** (len - 1 - i)) % 83]).join('');
const toLinear = (v) => ((v /= 255) <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
const toSrgb = (v) => Math.round(255 * ((v = Math.min(1, Math.max(0, v))) <= 0.0031308 ? v * 12.92 : 1.055 * v ** (1 / 2.4) - 0.055));
function blurhash(colour, w, h, cx, cy) {
  const px = [];
  for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) px.push(colour((i + 0.5) / w, (j + 0.5) / h).map(toLinear));
  const parts = [];
  for (let j = 0; j < cy; j++)
    for (let i = 0; i < cx; i++) {
      const sum = [0, 0, 0];
      px.forEach((p, n) => {
        const k = Math.cos((Math.PI * i * ((n % w) + 0.5)) / w) * Math.cos((Math.PI * j * (Math.floor(n / w) + 0.5)) / h);
        for (let c = 0; c < 3; c++) sum[c] += p[c] * k;
      });
      parts.push(sum.map((v) => (v * (i || j ? 2 : 1)) / px.length));
    }
  const [dc, ...ac] = parts;
  const most = Math.max(...ac.flat().map(Math.abs));
  const q = Math.max(0, Math.min(82, Math.floor(most * 166 - 0.5)));
  const max = (q + 1) / 166;
  const level = (v) => Math.max(0, Math.min(18, Math.floor(Math.sign(v / max) * Math.abs(v / max) ** 0.5 * 9 + 9.5)));
  return b83(cx - 1 + (cy - 1) * 9, 1) + b83(q, 1) + b83((toSrgb(dc[0]) << 16) | (toSrgb(dc[1]) << 8) | toSrgb(dc[2]), 4) + ac.map(([r, g, bl]) => b83(level(r) * 361 + level(g) * 19 + level(bl), 2)).join('');
}
const hashes = new Map();
const hashOf = (it, wide) => {
  const key = `${it.SeriesName ?? it.Name} ${wide}`;
  const colour = (x, y) => colourAt(it, x, y, wide);
  if (!hashes.has(key)) hashes.set(key, wide ? blurhash(colour, 32, 18, 5, 3) : blurhash(colour, 20, 30, 3, 4));
  return hashes.get(key);
};
/** As Jellyfin sends them: by kind of picture, then by the picture's tag (a parent's pictures too). */
function blurHashes(it) {
  if (!it._palette) return undefined;
  const wide = hashOf(it, true);
  const own = ['Episode', 'CollectionFolder'].includes(it.Type) ? wide : hashOf(it, false);
  return { Primary: { p: own }, Backdrop: { b: wide }, Thumb: { t: wide } };
}

// ---------------------------------------------------------------- user data
const quickRequests = new Map(); // Quick Connect: secret -> { code, approved }
const userData = new Map(); // id -> { PlaybackPositionTicks, Played, IsFavorite, LastPlayedDate }
const ud = (id) => {
  if (!userData.has(id)) userData.set(id, { PlaybackPositionTicks: 0, Played: false, IsFavorite: false, PlayCount: 0, LastPlayedDate: null });
  return userData.get(id);
};
// Seed: one movie half-watched, one watched, first two episodes of Harbor Lights watched.
Object.assign(ud('m-3'), { PlaybackPositionTicks: 70 * TICKS, LastPlayedDate: iso(now - 3600e3) });
Object.assign(ud('m-6'), { Played: true, PlayCount: 1 });
Object.assign(ud('s-1-s1-e1'), { Played: true, PlayCount: 1, LastPlayedDate: iso(now - 2 * day) });
Object.assign(ud('s-1-s1-e2'), { Played: true, PlayCount: 1, LastPlayedDate: iso(now - day) });
// Favorites: a movie, a show, an episode and a person.
for (const id of ['m-2', 's-2', 's-1-s1-e3', 'p-ava']) ud(id).IsFavorite = true;
if (SHOWCASE)
  [['m-3', 0.38], ['m-5', 0.63], ['s-3-s1-e2', 0.71], ['m-10', 0.22], ['s-5-s1-e4', 0.45], ['m-24', 0.12]].forEach(([id, part], i) =>
    Object.assign(ud(id), { PlaybackPositionTicks: Math.round((items.get(id).RunTimeTicks / TICKS) * part) * TICKS, LastPlayedDate: iso(now - (1 + i * 5) * 3600e3) }),
  );

const preferences = new Map(); // /DisplayPreferences: which and whose -> all of it

const episodesOf = (seriesId) => [...items.values()].filter((x) => x.Type === 'Episode' && x.SeriesId === seriesId);

// What Jellyfin leaves out of a list unless it's asked for (the item's own address has everything).
const ASKED_FOR = ['CanDownload', 'Chapters', 'ChildCount', 'DateCreated', 'ExternalUrls', 'Genres', 'MediaSources', 'Overview', 'ParentId', 'People', 'PrimaryImageAspectRatio', 'SortName', 'Studios', 'Taglines', 'Trickplay'];
/** An item as a list gives it: with the fields that were asked for. */
const listed = (q) => {
  const fields = (q.get('fields') || '').split(',');
  return (it) => {
    const out = withUserData(it);
    for (const f of ASKED_FOR) if (!fields.includes(f)) delete out[f];
    return out;
  };
};

/** Its pages elsewhere, under the names servers have given them. Glass Harbor's are on none. */
function externalUrls(it) {
  const kind = { Movie: 'movie', Series: 'tv', Person: 'person' }[it.Type];
  if (!kind || it.Name === 'Glass Harbor') return [];
  const n = [...it.Id].reduce((sum, c) => sum + c.charCodeAt(0), 0);
  return [
    { Name: 'IMDb', Url: `https://www.imdb.com/${kind === 'person' ? 'name/nm' : 'title/tt'}${String(n).padStart(7, '0')}` },
    { Name: 'TheMovieDb', Url: `https://www.themoviedb.org/${kind}/${n}` },
    ...(kind === 'tv' ? [{ Name: 'TheTVDB', Url: `https://thetvdb.com/?tab=series&id=${n}` }] : []),
  ];
}

function withUserData(it) {
  const out = { ...it, ImageBlurHashes: blurHashes(it), ServerId: 'mock', ExternalUrls: externalUrls(it) };
  delete out._palette;
  if (['Movie', 'Episode'].includes(it.Type)) {
    const u = ud(it.Id);
    out.CanDownload = !NO_DOWNLOADS && !slow.kept.includes(it.Id);
    out.UserData = { ...u, PlayedPercentage: u.PlaybackPositionTicks && it.RunTimeTicks ? (u.PlaybackPositionTicks / it.RunTimeTicks) * 100 : undefined };
  } else if (it.Type === 'Series' || it.Type === 'Season') {
    const eps = it.Type === 'Series' ? episodesOf(it.Id) : episodesOf(it.SeriesId).filter((e) => e.SeasonId === it.Id);
    const unplayed = eps.filter((e) => !ud(e.Id).Played).length;
    out.UserData = { Played: unplayed === 0, UnplayedItemCount: unplayed, IsFavorite: ud(it.Id).IsFavorite, Rating: ud(it.Id).Rating };
  } else if (it.Type === 'Person') out.UserData = { IsFavorite: ud(it.Id).IsFavorite };
  return out;
}

// ---------------------------------------------------------------- artwork (mock-art.mjs)
// Browsers get it as SVG. Apps can't draw that: with MOCK_CHROME=<port>, a Chrome started with
// --remote-debugging-port draws it for them, and without it they get plainer pictures (mock-pictures.mjs).
const CHROME = Number(process.env.MOCK_CHROME || 0);
const drawn = new Map(); // what's been drawn, by picture and size
let painter; // the page in Chrome that draws
function paint(svg, width, clear) {
  painter ??= (async () => {
    const page = await (await fetch(`http://127.0.0.1:${CHROME}/json/new?about:blank`, { method: 'PUT' })).json();
    const ws = new WebSocket(page.webSocketDebuggerUrl);
    await new Promise((ok, no) => (ws.addEventListener('open', ok), ws.addEventListener('error', no)));
    const asked = [];
    ws.addEventListener('message', (e) => {
      const m = JSON.parse(e.data);
      asked[m.id]?.(m.result?.result?.value);
    });
    // Chrome went away: whoever is waiting gets the plain pictures, and the next one asks again.
    ws.addEventListener('close', () => (asked.forEach((ok) => ok('')), (painter = undefined)));
    return (expression) =>
      new Promise((ok) => ws.send(JSON.stringify({ id: asked.push(ok) - 1, method: 'Runtime.evaluate', params: { expression, awaitPromise: true, returnByValue: true } })));
  })();
  return painter.then(async (run) => {
    const url = await run(`(async () => {
      const img = new Image();
      img.src = 'data:image/svg+xml;base64,${Buffer.from(svg).toString('base64')}';
      await img.decode();
      const w = Math.min(${width || 1920}, img.naturalWidth);
      const c = Object.assign(document.createElement('canvas'), { width: w, height: Math.round((img.naturalHeight / img.naturalWidth) * w) });
      c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
      return c.toDataURL(${clear ? "'image/png'" : "'image/jpeg', 0.9"});
    })()`);
    return Buffer.from(url.split(',')[1], 'base64');
  });
}

// ---------------------------------------------------------------- http
const log = (line) => {
  fs.appendFileSync(path.join(ROOT, 'requests.log'), `${new Date().toISOString()} ${line}\n`);
  console.log(line);
};
// Like Jellyfin, which allows any site by default (its CorsHosts setting is "*"): on every response,
// video included, so the web player's upscaling can read the frames.
const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'Authorization, Content-Type, Range, X-Emby-Token, X-Emby-Authorization',
  'Access-Control-Allow-Methods': 'GET, HEAD, POST, DELETE, OPTIONS',
};
const send = (res, code, body, type = 'application/json') => {
  res.writeHead(code, { 'Content-Type': type, ...CORS });
  res.end(body === undefined ? '' : typeof body === 'string' || Buffer.isBuffer(body) ? body : JSON.stringify(body));
};
/** Browsers say they take SVG in an image's Accept header; apps get a PNG. */
const showsSvg = (req) => /svg/.test(req.headers.accept || '');
const sendArt = async (req, res, it, type, maxWidth) => {
  if (showsSvg(req)) return send(res, 200, artwork(it, type), 'image/svg+xml');
  const plain = () => send(res, 200, artPng(it, type, it._palette || PALETTE[0], maxWidth), 'image/png');
  if (!CHROME) return plain();
  const key = `${it.Id ?? it.Name} ${type} ${maxWidth}`;
  if (!drawn.has(key)) drawn.set(key, paint(artwork(it, type), maxWidth, type === 'Logo'));
  const picture = await drawn.get(key).catch(() => undefined);
  return picture ? send(res, 200, picture, type === 'Logo' ? 'image/png' : 'image/jpeg') : plain();
};
// Like Jellyfin 12, which accepts only the Authorization header (MediaBrowser scheme) and the ApiKey
// parameter. MOCK_LEGACY_AUTH=1 also takes the old ways (X-Emby-Token, X-Emby-Authorization, api_key),
// as Jellyfin 10.x and a 12 server with EnableLegacyAuthorization switched back on do.
const LEGACY_AUTH = process.env.MOCK_LEGACY_AUTH === '1';
const authed = (req, q) => {
  const a = req.headers.authorization || '';
  if (/^MediaBrowser\s/i.test(a) && a.includes(`Token="${TOKEN}"`)) return true;
  if (q.get('ApiKey') === TOKEN) return true;
  if (!LEGACY_AUTH) {
    if (req.headers['x-emby-token'] || req.headers['x-emby-authorization'] || q.get('api_key'))
      log(`refused  old sign-in method (${req.headers['x-emby-token'] ? 'X-Emby-Token' : req.headers['x-emby-authorization'] ? 'X-Emby-Authorization' : 'api_key'}) on ${req.url.split('?')[0]}`);
    return false;
  }
  return (req.headers['x-emby-authorization'] || '').includes(`Token="${TOKEN}"`) || req.headers['x-emby-token'] === TOKEN || q.get('api_key') === TOKEN;
};
const readBody = (req) =>
  new Promise((r) => {
    let d = '';
    req.on('data', (c) => (d += c));
    req.on('end', () => {
      try {
        r(d ? JSON.parse(d) : {});
      } catch {
        r({});
      }
    });
  });

function sortItems(list, sortBy = 'SortName', order = 'Ascending') {
  const key = sortBy.split(',')[0];
  const val = (x) =>
    key === 'DateCreated' ? x.DateCreated : key === 'DatePlayed' ? ud(x.Id).LastPlayedDate || '' : key === 'DateLastContentAdded' ? x.DateLastMediaAdded || '' : key === 'PremiereDate' ? x.PremiereDate || '' : key === 'CommunityRating' ? x.CommunityRating || 0 : key === 'Random' ? Math.random() : (x.SortName || x.Name).toLowerCase();
  // Asked for each once: a random one would be another every time it's compared.
  const by = new Map(list.map((x) => [x, val(x)]));
  const out = [...list].sort((a, b) => (by.get(a) < by.get(b) ? -1 : by.get(a) > by.get(b) ? 1 : 0));
  return order === 'Descending' ? out.reverse() : out;
}
const page = (list, q) => {
  const start = Number(q.get('startIndex') || 0);
  const limit = Number(q.get('limit') ?? 1000);
  return { Items: list.slice(start, start + limit).map(listed(q)), TotalRecordCount: list.length, StartIndex: start };
};

function queryItems(q) {
  let list = [...items.values()].filter((x) => ['Movie', 'Series', 'Episode', 'Season'].includes(x.Type));
  const ids = q.get('ids');
  if (ids) return ids.split(',').map((id) => items.get(id)).filter(Boolean);
  const types = q.get('includeItemTypes');
  const parent = q.get('parentId');
  if (types) list = list.filter((x) => types.split(',').includes(x.Type));
  if (parent) list = list.filter((x) => x.ParentId === parent || x.SeriesId === parent || x.SeasonId === parent);
  if (!types && !parent) list = list.filter((x) => x.Type !== 'Season');
  const term = q.get('searchTerm');
  if (term) list = list.filter((x) => x.Name.toLowerCase().includes(term.toLowerCase()) || (x.SeriesName || '').toLowerCase().includes(term.toLowerCase()));
  const person = q.get('personIds');
  if (person) list = list.filter((x) => (x.People || []).some((p) => p.Id === person));
  const genres = q.get('genres');
  if (genres) list = list.filter((x) => (x.Genres || []).includes(genres));
  if (q.get('isPlayed')) list = list.filter((x) => !!withUserData(x).UserData?.Played === (q.get('isPlayed') === 'true'));
  if (q.get('isFavorite') === 'true' || (q.get('filters') || '').split(',').includes('IsFavorite')) list = list.filter((x) => ud(x.Id).IsFavorite);
  if ((q.get('filters') || '').split(',').includes('Likes')) list = list.filter((x) => ud(x.Id).Rating >= 6.5);
  if (q.get('imageTypes') === 'Backdrop') list = list.filter((x) => x.BackdropImageTags?.length);
  const before = q.get('nameLessThan')?.toLowerCase();
  if (before) list = list.filter((x) => (x.SortName || x.Name).toLowerCase() < before);
  return sortItems(list, q.get('sortBy') || 'SortName', q.get('sortOrder') || 'Ascending');
}

/** As TVSeriesManager does it: the first unwatched episode after the last watched one, never a special. */
function nextUpFor(seriesId, resumable) {
  const order = (e) => e.ParentIndexNumber * 1000 + e.IndexNumber;
  const eps = episodesOf(seriesId).filter((e) => e.ParentIndexNumber > 0).sort((a, b) => order(a) - order(b));
  const lastPlayed = eps.map((e) => ud(e.Id).Played).lastIndexOf(true);
  const next = eps.slice(lastPlayed + 1).find((e) => !ud(e.Id).Played);
  // Without enableResumable, a show whose next episode was started isn't in Next Up at all.
  return next && !resumable && ud(next.Id).PlaybackPositionTicks > 0 ? undefined : next;
}

// Set while it runs, at /mock (see the top of this file).
const slow = { latency: 0, fail: [], junk: [], files: new Map(), replaced: [], gone: [], away: false, closed: false, kept: [], kbps: DOWNLOAD_KBPS, line: 0, converts: true, subs: 0, all: false };
const TEXT_SUBS = ['subrip', 'srt', 'ass', 'ssa', 'vtt', 'webvtt', 'mov_text', 'ttml'];
/** The videos whose subtitles have been read out of them, or are being. */
const readOut = new Map();
/** A subtitle's file: what the title's own file has there or, where it only claims to have one, one of ours. */
const subtitlesOf = (id, track) => {
  const film = fileOf(id);
  const kind = ['ass', 'ssa'].includes(track.Codec) ? 'ass' : 'srt';
  if (!ffmpeg || !slow.files.has(id) || track.IsExternal) return path.join(ROOT, kind === 'ass' ? 'styled.ass' : track.Language === 'chi' ? 'zh.srt' : 'en.srt');
  const file = path.join(ROOT, `${path.parse(film).name}-${track.Index}.${kind}`);
  if (!fs.existsSync(file)) execFileSync(ffmpeg, ['-y', '-loglevel', 'error', '-i', film, '-map', `0:${track.Index}`, ...(kind === 'ass' ? ['-c', 'copy'] : []), file]);
  return file;
};
/** Sends what's played, over a line that carries so much and no more for all of it together. It may change while a video plays. */
let busyUntil = 0;
let lineChanges = Promise.withResolvers();
const play = async (res, file, range) => {
  const stream = fs.createReadStream(file, { ...range, highWaterMark: slow.line ? 16_384 : 65_536 });
  const closed = new Promise((r) => res.once('close', r));
  void closed.then(() => stream.destroy());
  try {
    for await (const chunk of stream) {
      if (slow.line) {
        // A timer that's a little late is made up for.
        busyUntil = Math.max(busyUntil, Date.now() - 100) + (chunk.length * 8) / slow.line;
        await Promise.race([new Promise((r) => setTimeout(r, Math.min(busyUntil - Date.now(), 1e9))), lineChanges.promise, closed]);
      }
      if (!res.write(chunk)) await Promise.race([new Promise((r) => res.once('drain', r)), closed]);
    }
    res.end();
  } catch {
    /* the player has had enough of it */
  }
};
/** Titles as they were before they became another file ("m-4:mpeg2.mkv"). */
const usual = new Map();
const swapFiles = (list) => {
  for (const [id, was] of usual) Object.assign(items.get(id), was);
  slow.files = new Map(list.map((x) => x.split(':')).map(([id, name]) => [id, path.join(ROOT, path.basename(name))]));
  for (const [id, file] of slow.files) {
    if (file === BIG_FILE) makeBig();
    const it = items.get(id);
    usual.set(id, usual.get(id) ?? { MediaSources: it.MediaSources, RunTimeTicks: it.RunTimeTicks });
    Object.assign(it, describe(id, file));
  }
};

/** When a title's file was changed last. */
const modifiedOf = (id) => new Date(Date.UTC(2026, 0, slow.replaced.includes(id) ? 2 : 1)).toUTCString();

const sockets = new Set();
const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, `http://${req.headers.host}`);
  const q = url.searchParams;
  const p = url.pathname.replace(/\/+$/, '') || '/';
  const parts = p.split('/').filter(Boolean);
  if (slow.away && p !== '/mock') return req.socket.destroy();
  if (req.method === 'OPTIONS') return send(res, 204);
  if (p === '/mock') {
    slow.latency = Number(q.get('latency') || 0);
    slow.fail = (q.get('fail') || '').split(',').filter(Boolean);
    slow.junk = (q.get('junk') || '').split(',').filter(Boolean);
    try {
      swapFiles((q.get('file') || '').split(',').filter(Boolean));
    } catch (e) {
      return send(res, 400, { error: `ffprobe couldn't read that: ${e.message}` });
    }
    slow.replaced = (q.get('replaced') || '').split(',').filter(Boolean);
    slow.gone = (q.get('gone') || '').split(',').filter(Boolean);
    slow.away = q.get('away') === 'yes';
    slow.closed = q.get('closed') === 'yes';
    if (slow.away) for (const s of sockets) if (s !== req.socket) s.destroy();
    slow.kept = (q.get('kept') || '').split(',').filter(Boolean);
    slow.kbps = Number(q.get('kbps') || DOWNLOAD_KBPS);
    slow.line = Number(q.get('line') || 0);
    busyUntil = 0;
    lineChanges.resolve();
    lineChanges = Promise.withResolvers();
    slow.converts = q.get('convert') !== 'no';
    slow.subs = Number(q.get('subs') || 0);
    slow.all = q.get('log') === 'all';
    readOut.clear();
    return send(res, 200, { ...slow, files: [...slow.files] });
  }
  const picture = parts[0] === 'Items' && parts[2] === 'Images';
  if (slow.all) {
    const [came, what] = [performance.now(), `${req.method} ${p} ${req.headers.range || ''}`.trimEnd()];
    log(`asked    ${what}`);
    res.on('close', () => log(`answered ${what} after ${Math.round(performance.now() - came)} ms${res.writableFinished ? '' : ', broken off'}`));
  }
  if (slow.latency) await new Promise((r) => setTimeout(r, picture ? slow.latency / 2 : slow.latency));
  if (slow.fail.some((x) => p.includes(x))) return send(res, 500, { error: 'made to fail' });

  // ---- public
  if (p === '/System/Info/Public') return send(res, 200, { ServerName: SERVER.Name, Version: '10.10.3', Id: SERVER.Id, ProductName: 'Jellyfin Server' });
  if (p === '/Users/Public') return send(res, 200, [USER, KID]);
  if (p === '/UserImage') return sendArt(req, res, { Name: USER.Name, Type: 'User' }, 'Primary', Number(q.get('maxWidth')));
  if (p === '/Users/AuthenticateByName' && req.method === 'POST') {
    const b = await readBody(req);
    if (b.Username === KID.Name && !b.Pw) return send(res, 200, { AccessToken: TOKEN, User: KID, ServerId: 'mock-server' });
    if (b.Username === USER.Name && b.Pw === PASSWORD) return send(res, 200, { AccessToken: TOKEN, User: USER, ServerId: 'mock-server' });
    return send(res, 401, { error: 'bad credentials' });
  }
  if (p === '/QuickConnect/Enabled') return send(res, 200, true);
  if (p === '/QuickConnect/Initiate' && req.method === 'POST') {
    const code = String(100000 + Math.floor(Math.random() * 900000));
    const secret = randomBytes(16).toString('hex');
    quickRequests.set(secret, { code, approved: false });
    log(`quick    code=${code}  approve: curl -X POST "http://127.0.0.1:${PORT}/QuickConnect/Authorize?code=${code}" -H 'Authorization: MediaBrowser Token="${TOKEN}"'`);
    return send(res, 200, { Secret: secret, Code: code, Authenticated: false, DateAdded: iso(Date.now()) });
  }
  if (p === '/QuickConnect/Connect') {
    const r = quickRequests.get(q.get('secret') || '');
    return r ? send(res, 200, { Authenticated: r.approved, Code: r.code }) : send(res, 404);
  }
  if (p === '/Users/AuthenticateWithQuickConnect' && req.method === 'POST') {
    const b = await readBody(req);
    if (!quickRequests.get(b.Secret)?.approved) return send(res, 401, { error: 'not approved' });
    quickRequests.delete(b.Secret);
    return send(res, 200, { AccessToken: TOKEN, User: USER, ServerId: 'mock-server' });
  }
  if (parts[0] === 'Items' && parts[2] === 'Images') {
    const it = items.get(parts[1]);
    if (!it) return send(res, 404);
    return sendArt(req, res, it, parts[3], Number(q.get('maxWidth')));
  }

  // ---- everything else needs the token: the Authorization header or ApiKey, as on Jellyfin 12
  if (!authed(req, q)) {
    log(`401 ${req.method} ${p}`);
    return send(res, 401, { error: 'unauthorized' });
  }

  if (p === '/Users/Me') return send(res, 200, USER);
  if (p === '/Sessions/Logout') return send(res, 204);
  if (p === '/QuickConnect/Authorize' && req.method === 'POST') {
    const r = [...quickRequests.values()].find((x) => x.code === q.get('code'));
    if (!r) return send(res, 404, { error: 'unknown code' });
    r.approved = true;
    return send(res, 200, true);
  }
  if (p === '/UserViews') return send(res, 200, { Items: views.map(withUserData), TotalRecordCount: views.length });
  if (p === '/UserItems/Resume') {
    const list = [...items.values()]
      .filter((x) => ['Movie', 'Episode'].includes(x.Type) && ud(x.Id).PlaybackPositionTicks > 0 && !ud(x.Id).Played)
      .sort((a, b) => String(ud(b.Id).LastPlayedDate).localeCompare(String(ud(a.Id).LastPlayedDate)));
    return send(res, 200, page(list, q));
  }
  if (p === '/Shows/NextUp') {
    const seriesId = q.get('seriesId');
    const all = [...items.values()].filter((x) => x.Type === 'Series');
    const watching = all.filter((x) => episodesOf(x.Id).some((e) => ud(e.Id).Played));
    // Like Jellyfin 10.9: when no show is being watched, the first episodes of all of them, unless they're refused.
    const series = seriesId ? [seriesId] : (watching.length || q.get('disableFirstEpisode') === 'true' ? watching : all).map((x) => x.Id);
    const resumable = q.get('enableResumable') !== 'false';
    return send(res, 200, page(series.map((id) => nextUpFor(id, resumable)).filter(Boolean), q));
  }
  if (p === '/Items/Latest') {
    const parent = q.get('parentId');
    let list = sortItems([...items.values()].filter((x) => ['Series', 'Movie'].includes(x.Type) && x.ParentId === parent), parent === 'v-shows' ? 'DateLastContentAdded' : 'DateCreated', 'Descending');
    const type = parent === 'v-shows' ? 'Series' : 'Movie';
    // Like Jellyfin, which groups new episodes: the newest show comes back as the season they
    // arrived in, the next as its one new episode, so cards for both can be checked.
    if (type === 'Series')
      list = list.map((s, i) => {
        const seasons = [...items.values()].filter((x) => x.Type === 'Season' && x.SeriesId === s.Id);
        if (i === 0 && seasons.length) return seasons[seasons.length - 1];
        if (i === 1) return episodesOf(s.Id).at(-1) ?? s;
        return s;
      });
    return send(res, 200, list.slice(0, Number(q.get('limit') || 20)).map(listed(q)));
  }
  if (p === '/Items') return send(res, 200, page(queryItems(q), q));
  if (p === '/Genres') {
    const parent = q.get('parentId');
    const names = new Set([...items.values()].filter((x) => x.ParentId === parent).flatMap((x) => x.Genres || []));
    return send(res, 200, { Items: [...names].sort().map((Name) => ({ Name, Id: `g-${Name}` })), TotalRecordCount: names.size });
  }
  if (p === '/Persons') {
    const term = (q.get('searchTerm') || '').toLowerCase();
    let list = people.filter((x) => x.Name.toLowerCase().includes(term));
    if (q.get('isFavorite') === 'true') list = list.filter((x) => ud(x.Id).IsFavorite);
    return send(res, 200, { Items: list.map(withUserData), TotalRecordCount: list.length });
  }
  if (parts[0] === 'Shows' && parts[2] === 'Seasons') {
    const list = [...items.values()].filter((x) => x.Type === 'Season' && x.SeriesId === parts[1]);
    return send(res, 200, page(list, q));
  }
  if (parts[0] === 'Shows' && parts[2] === 'Episodes') {
    // Specials come first, as on a real server.
    let list = [...episodesOf(parts[1])].sort((a, b) => a.ParentIndexNumber - b.ParentIndexNumber || a.IndexNumber - b.IndexNumber);
    if (q.get('seasonId')) list = list.filter((e) => e.SeasonId === q.get('seasonId'));
    if (q.get('startItemId')) list = list.slice(Math.max(0, list.findIndex((e) => e.Id === q.get('startItemId'))));
    return send(res, 200, page(list, q));
  }
  if (parts[0] === 'Items' && parts[2] === 'Similar') {
    const it = items.get(parts[1]);
    const list = [...items.values()].filter((x) => x.Type === it?.Type && x.Id !== it?.Id);
    return send(res, 200, page(list, q));
  }
  if (parts[0] === 'Items' && parts[2] === 'PlaybackInfo') {
    const it = items.get(parts[1]);
    if (!it?.MediaSources) return send(res, 404);
    const ask = await readBody(req);
    // The file actually served (sample.mkv) is H.264 + AAC, which browsers play as is, so say it
    // can play directly, as a real server does when the player's DeviceProfile allows it. "Low Tide"
    // always has to be converted (to HEVC), and so does anything asked for that way (to H.264). Files
    // whose sound is what they say go by the profile, like everything on a real server. A file that takes more than the
    // player wants is made smaller.
    // External subtitles get the address to fetch them from, as Jellyfin gives them (the Android app uses it).
    const asIs = fileOf(it.Id) === VIDEO || playsAsIs(ask.DeviceProfile, it.MediaSources[0], ask.AudioStreamIndex);
    const kind = it.Name === 'Low Tide' ? 'hevc' : ask.EnableDirectPlay === false || !asIs ? `h264${soundOf(it.Id, it.MediaSources[0], ask.AudioStreamIndex)}` : undefined;
    const limit = limitIn(ask, it.MediaSources[0]);
    const may = (ffmpeg || mpv) && slow.converts && ask.EnableTranscoding !== false;
    const converted = !may ? undefined : limit ? makeSmaller(fileOf(it.Id), trackOf(it.Id, it.MediaSources[0], ask.AudioStreamIndex), limit) : HLS[kind] && kind;
    log(`playback item=${it.Id} audio=${ask.AudioStreamIndex} sub=${ask.SubtitleStreamIndex}${converted ? ` converted to ${converted}` : ''}`);
    const MediaSources = it.MediaSources.map((m) => ({
      ...m,
      SupportsDirectPlay: !converted && !limit,
      SupportsDirectStream: !converted && !limit,
      ...(converted && {
        SupportsTranscoding: true,
        TranscodingUrl: `/videos/${it.Id}/hls/${converted}/master.m3u8?MediaSourceId=${m.Id}&ApiKey=${TOKEN}`,
        TranscodingSubProtocol: 'hls',
        TranscodingContainer: 'mp4',
      }),
      MediaStreams: m.MediaStreams.map((st) => {
        if (st.Type !== 'Subtitle') return st;
        // As Jellyfin decides it: in the stream when the player takes them there and it's the file itself, else beside it
        // in a form the player takes, else drawn into the picture.
        const text = TEXT_SUBS.includes(st.Codec);
        const offers = ask.DeviceProfile?.SubtitleProfiles ?? [];
        if (!st.IsExternal && !converted && offers.some((o) => o.Method === 'Embed' && o.Format === st.Codec)) return { ...st, DeliveryMethod: 'Embed', IsTextSubtitleStream: text };
        const beside = offers.filter((o) => o.Method === 'External' && TEXT_SUBS.includes(o.Format));
        const as = st.IsExternal ? (st.Codec === 'ass' ? 'ass' : 'srt') : text && (beside.find((o) => o.Format === st.Codec) ?? beside[0])?.Format;
        if (!as) return { ...st, DeliveryMethod: 'Encode', IsTextSubtitleStream: text };
        return { ...st, DeliveryMethod: 'External', IsTextSubtitleStream: true, DeliveryUrl: `/Videos/${it.Id}/${m.Id}/Subtitles/${st.Index}/0/Stream.${as}` };
      }),
    }));
    return send(res, 200, { MediaSources, PlaySessionId: `ps-${Date.now()}` });
  }
  if (parts[0] === 'Items' && parts.length === 2) {
    const it = items.get(parts[1]);
    return it ? send(res, 200, withUserData(it)) : send(res, 404);
  }
  const made = parts[0]?.toLowerCase() === 'videos' && parts[2] === 'hls' && (HLS[parts[3]] ?? (await smaller.get(parts[3])));
  if (made && /^[\w.-]+$/.test(parts[4] || '')) {
    const file = path.join(made, parts[4]);
    if (!fs.existsSync(file)) return send(res, 404);
    // Every address in the playlists carries the token, as Jellyfin's do.
    if (file.endsWith('.m3u8')) {
      const text = fs.readFileSync(file, 'utf8').replace(/^(?!#)(.+)$/gm, `$1?ApiKey=${TOKEN}`).replace(/URI="([^"]+)"/g, `URI="$1?ApiKey=${TOKEN}"`);
      return send(res, 200, text, 'application/vnd.apple.mpegurl');
    }
    log(`piece    item=${parts[1]} ${parts[3]} ${parts[4]}`);
    res.writeHead(200, { 'Content-Type': 'video/mp4', 'Content-Length': fs.statSync(file).size, ...CORS });
    return play(res, file);
  }
  if ((parts[0] === 'UserPlayedItems' || parts[0] === 'UserFavoriteItems') && parts[1]) {
    const u = ud(parts[1]);
    const on = req.method === 'POST';
    if (parts[0] === 'UserPlayedItems') {
      const of = items.get(parts[1]);
      const targets =
        of?.Type === 'Series' ? episodesOf(of.Id).map((e) => e.Id) : of?.Type === 'Season' ? episodesOf(of.SeriesId).filter((e) => e.SeasonId === of.Id).map((e) => e.Id) : [parts[1]];
      for (const id of targets) Object.assign(ud(id), { Played: on, PlaybackPositionTicks: 0 }, on ? { LastPlayedDate: iso(Date.now()) } : {});
    } else u.IsFavorite = on;
    return send(res, 200, u);
  }
  // What someone thinks of a title, which Marquee keeps its watchlist in.
  if (parts[0] === 'UserItems' && ['Rating', 'UserData'].includes(parts[2])) {
    const { Rating } = parts[2] === 'UserData' ? await readBody(req) : { Rating: { true: 10, false: 1 }[q.get('likes')] };
    if (Rating < 0 || Rating > 10) return send(res, 400, { error: 'A 0 to 10 rating is required.' });
    ud(parts[1]).Rating = req.method === 'DELETE' ? undefined : Rating;
    return send(res, 200, ud(parts[1]));
  }
  // What an app keeps with an account. Like Jellyfin, it wants all of it back, and answers with more than was put in.
  if (parts[0] === 'DisplayPreferences' && parts[1]) {
    const key = [parts[1], q.get('client')].join();
    const kept = preferences.get(key) ?? { Id: parts[1], Client: q.get('client'), SortBy: 'SortName', SortOrder: 'Ascending', RememberIndexing: false, PrimaryImageHeight: 250, PrimaryImageWidth: 250, CustomPrefs: {} };
    if (req.method !== 'POST') return send(res, 200, { ...kept, CustomPrefs: { chromecastVersion: 'stable', skipForwardLength: '30000', ...kept.CustomPrefs } });
    const { SortBy, CustomPrefs } = await readBody(req);
    if (!SortBy || !CustomPrefs) return send(res, 400, { error: 'all of it is wanted back' });
    preferences.set(key, { ...kept, SortBy, CustomPrefs });
    return send(res, 204);
  }
  if (parts[0] === 'MediaSegments') {
    // Harbor Lights has one of each kind; other shows the usual two. Movies have none.
    const it = items.get(parts[1]);
    const marked =
      it?.Type !== 'Episode' || named(it.SeriesId) || nameless(it.SeriesId)
        ? []
        : it.SeriesId === 's-1'
          ? [['Recap', 0, 5], ['Intro', 5, 20], ['Commercial', 60, 75], ['Preview', 135, 145], ['Outro', 150, DURATION]]
          : [['Intro', 5, 20], ['Outro', 150, DURATION]];
    const segs = marked.map(([Type, from, to]) => ({ Id: `seg-${Type}`, ItemId: it.Id, Type, StartTicks: from * TICKS, EndTicks: to * TICKS }));
    return send(res, 200, { Items: segs, TotalRecordCount: segs.length });
  }
  if (parts[0] === 'Sessions' && parts[1] === 'Playing') {
    const b = await readBody(req);
    const kind = parts[2] || 'Start';
    log(`${kind.padEnd(8)} item=${b.ItemId} pos=${((b.PositionTicks || 0) / TICKS).toFixed(1)}s paused=${b.IsPaused} audio=${b.AudioStreamIndex} sub=${b.SubtitleStreamIndex} method=${b.PlayMethod}`);
    const it = items.get(b.ItemId);
    // Starting a title that was watched makes it one that's being watched.
    if (it && kind === 'Start') Object.assign(ud(b.ItemId), { Played: false, LastPlayedDate: iso(Date.now()) });
    if (it && (kind === 'Progress' || kind === 'Stopped')) {
      const u = ud(b.ItemId);
      u.LastPlayedDate = iso(Date.now());
      // Jellyfin's rules: the first 5 % isn't a place to resume from, and past 90 % it's watched.
      const part = (b.PositionTicks || 0) / it.RunTimeTicks;
      if (kind === 'Stopped' && part >= 0.9) Object.assign(u, { Played: true, PlaybackPositionTicks: 0, PlayCount: u.PlayCount + 1 });
      else u.PlaybackPositionTicks = part < 0.05 ? 0 : b.PositionTicks;
    }
    return send(res, 204);
  }

  // ---- media
  // The player frees the server's converter when a converted stream stops.
  if (req.method === 'DELETE' && parts[0] === 'Videos' && parts[1] === 'ActiveEncodings') return (log('converter freed'), send(res, 204));
  if (parts[0] === 'Videos' && parts[2] === 'stream') {
    log(`stream   item=${parts[1]} ${req.headers.range || ''}`);
    if (slow.junk.includes(parts[1])) {
      res.writeHead(200, { 'Content-Type': 'video/x-matroska', 'Content-Length': 65_536, ...CORS });
      return res.end(randomBytes(65_536));
    }
    if (slow.gone.includes(parts[1])) return send(res, 404);
    const file = fileOf(parts[1]);
    const size = fs.statSync(file).size;
    const modified = modifiedOf(parts[1]);
    const m = /bytes=(\d*)-(\d*)/.exec(req.headers.range || '');
    if (m) {
      const start = m[1] ? Number(m[1]) : 0;
      const end = m[2] ? Math.min(Number(m[2]), size - 1) : size - 1;
      res.writeHead(206, { 'Content-Type': typeOf(file), 'Content-Range': `bytes ${start}-${end}/${size}`, 'Content-Length': end - start + 1, 'Accept-Ranges': 'bytes', 'Last-Modified': modified, ...(!slow.closed && CORS) });
      return play(res, file, { start, end });
    }
    res.writeHead(200, { 'Content-Type': typeOf(file), 'Content-Length': size, 'Accept-Ranges': 'bytes', 'Last-Modified': modified, ...(!slow.closed && CORS) });
    return play(res, file);
  }
  // The original file, for downloads (the server checks the account may download). Like the real one,
  // it goes on from the middle only while the file is the one the download began with (If-Range).
  if (parts[0] === 'Items' && parts[2] === 'Download') {
    const file = fileOf(parts[1]);
    const size = fs.statSync(file).size;
    const modified = modifiedOf(parts[1]);
    const range = /bytes=(\d+)-/.exec(req.headers.range || '');
    const same = !req.headers['if-range'] || req.headers['if-range'] === modified;
    const start = range && same ? Number(range[1]) : 0;
    log(`download item=${parts[1]} ${req.headers.range || ''}${NO_DOWNLOADS ? ' -> 403' : range && !same ? ' -> replaced, from the start' : ''}`);
    if (NO_DOWNLOADS) return send(res, 403);
    if (start >= size) {
      res.writeHead(416, { 'Content-Range': `bytes */${size}`, ...CORS });
      return res.end();
    }
    const head = { 'Content-Type': typeOf(file), 'Content-Length': size - start, 'Accept-Ranges': 'bytes', 'Last-Modified': modified, 'Content-Disposition': `attachment; filename="${parts[1]}${path.extname(file)}"`, ...CORS };
    res.writeHead(start ? 206 : 200, start ? { ...head, 'Content-Range': `bytes ${start}-${size - 1}/${size}` } : head);
    const stream = fs.createReadStream(file, { start });
    if (!slow.kbps) return stream.pipe(res);
    // Sends a slice every 100 ms at the set speed.
    stream.pause();
    const slice = Math.max(1, Math.round((slow.kbps * 1024) / 10));
    const timer = setInterval(() => {
      const chunk = stream.read(slice) ?? stream.read();
      if (chunk) res.write(chunk);
      else if (stream.readableEnded || stream.destroyed) { clearInterval(timer); res.end(); }
    }, 100);
    stream.on('end', () => { clearInterval(timer); res.end(); });
    res.on('close', () => { clearInterval(timer); stream.destroy(); });
    return;
  }
  if (parts[0] === 'Videos' && parts[2]?.toLowerCase() === 'trickplay') {
    const n = Number(/^(\d+)\.jpg$/.exec(parts[4] || '')?.[1]);
    const it = items.get(parts[1]);
    // As on a real server, a version's sheets are under its own id: asking for another's finds nothing.
    const has = it?.Trickplay && parts[3] === '320' && Number.isInteger(n) && (!q.get('mediaSourceId') || it.Trickplay[q.get('mediaSourceId')]);
    const sheet = !has ? null : showsSvg(req) ? trickplaySheet(n) : trickplayPng(n, TRICKPLAY);
    log(`trickplay item=${parts[1]} sheet=${parts[4]} source=${q.get('mediaSourceId')}${sheet ? '' : ' -> 404'}`);
    return sheet ? send(res, 200, sheet, showsSvg(req) ? 'image/svg+xml' : 'image/png') : send(res, 404);
  }
  if (parts[0] === 'Videos' && parts[3] === 'Attachments') {
    // Liberation Sans (SIL Open Font License), the fallback font that ships with the subtitle renderer.
    const font = path.resolve('node_modules/jassub/dist/default.woff2');
    log(`attachment item=${parts[1]} index=${parts[4]}`);
    return fs.existsSync(font) && parts[4] === '0' ? send(res, 200, fs.readFileSync(font), 'font/woff2') : send(res, 404);
  }
  if (parts[0] === 'Videos' && parts[3] === 'Subtitles') {
    const track = items.get(parts[1])?.MediaSources?.[0].MediaStreams.find((s) => s.Type === 'Subtitle' && s.Index === Number(parts[4]));
    if (!track) return send(res, 404);
    log(`subtitle item=${parts[1]} index=${parts[4]}`);
    if (!track.IsExternal && slow.subs) {
      // All of them are read out at once, and kept: whoever asks meanwhile, or later, gets what's already on its way.
      if (!readOut.has(parts[1])) readOut.set(parts[1], new Promise((r) => setTimeout(r, slow.subs)));
      await readOut.get(parts[1]);
    }
    const file = subtitlesOf(parts[1], track);
    return send(res, 200, fs.readFileSync(file), file.endsWith('.ass') ? 'text/x-ssa; charset=utf-8' : 'application/x-subrip; charset=utf-8');
  }

  log(`404 ${req.method} ${p}${url.search}`);
  send(res, 404, { error: 'not implemented in mock' });
});

const REDIRECT_PORT = Number(process.env.MOCK_REDIRECT_PORT || 0);
if (REDIRECT_PORT)
  http
    .createServer((req, res) => {
      // To the same machine as it was asked at: an emulator knows this one by another address.
      const host = (req.headers.host || '127.0.0.1').replace(/:\d+$/, '');
      res.writeHead(301, { Location: `http://${host}:${PORT}${req.url}`, ...CORS });
      res.end();
    })
    .listen(REDIRECT_PORT, '127.0.0.1', () => console.log(`Moved: http://127.0.0.1:${REDIRECT_PORT} sends everything on to port ${PORT}`));

server.on('connection', (s) => (sockets.add(s), s.on('close', () => sockets.delete(s))));
server.listen(PORT, '127.0.0.1', () => console.log(`Mock Jellyfin on http://127.0.0.1:${PORT}  (user "${USER.Name}", password "${PASSWORD}")`));

// "Who is JellyfinServer?", asked of everyone on the network. As a real server does, it answers whoever asked, and only that.
const SEARCH_PORT = 7359;
const search = dgram.createSocket('udp4');
search.on('message', (msg, from) => {
  if (slow.away || !msg.toString().toLowerCase().includes('who is jellyfinserver?')) return;
  log(`search from ${from.address}`);
  search.send(JSON.stringify({ Address: process.env.MOCK_ADDRESS || `http://127.0.0.1:${PORT}`, ...SERVER, EndpointAddress: null }), from.port, from.address);
});
// Another one on this computer, a real server too, may have the port.
search.on('error', (e) => {
  console.log(`Apps won't find it by themselves: port ${SEARCH_PORT} can't be used (${e.code}).`);
  search.close();
});
// Listening to the network has Windows and macOS ask about their firewall, so only when it's wanted.
search.bind(SEARCH_PORT, process.env.MOCK_ADDRESS ? undefined : '127.0.0.1');
