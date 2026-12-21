// A small fake Jellyfin server for developing and testing Marquee without a
// real server. It implements only the endpoints the app uses, with made-up
// movies and shows, generated artwork, a generated sample video (made with the
// bundled mpv), subtitles in SRT and ASS, intro/outro segments and playback
// progress tracking.
//
//   npm run mock          -> http://127.0.0.1:8097   (sign in as tester / test)
//
// Quick Connect: the console prints each code with the command that approves
// it, standing in for another signed-in Jellyfin app.
//
// Requests to /Sessions/* are logged to .mock-media/requests.log.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { randomBytes } from 'node:crypto';
import { execFileSync } from 'node:child_process';

const PORT = Number(process.env.MOCK_PORT || 8097);
const ROOT = path.resolve('.mock-media');
const TICKS = 10_000_000;
const DURATION = 180; // seconds of the sample video
const USER = { Id: 'u-tester', Name: 'tester' };
const PASSWORD = 'test';
const TOKEN = process.env.MOCK_TOKEN || 'mock-token-0123456789'; // start with another MOCK_TOKEN to test an expired sign-in
// Downloads: MOCK_NO_DOWNLOADS=1 refuses them (as for an account without the download permission);
// MOCK_DOWNLOAD_KBPS slows them, to watch progress.
const NO_DOWNLOADS = process.env.MOCK_NO_DOWNLOADS === '1';
const DOWNLOAD_KBPS = Number(process.env.MOCK_DOWNLOAD_KBPS || 0);
// MOCK_REAL_SIZES=1 reports the sample file's real size, so a phone with little room can download it.
const REAL_SIZES = process.env.MOCK_REAL_SIZES === '1';

// ---------------------------------------------------------------- media
fs.mkdirSync(ROOT, { recursive: true });
const VIDEO = path.join(ROOT, 'sample.mkv');
if (!fs.existsSync(VIDEO)) {
  console.log('Generating sample video with mpv…');
  execFileSync(path.resolve('resources/mpv/mpv.com'), [
    '--no-config',
    '--msg-level=all=warn',
    `av://lavfi:gradients=s=1280x720:r=24:d=${DURATION}:speed=0.008:c0=0x203a8f:c1=0xd9822b:c2=0x2f8f6b:c3=0x7a3fa0:n=4`,
    `--audio-file=av://lavfi:sine=f=220:d=${DURATION}`,
    `--o=${VIDEO}`,
    '--ovc=libx264',
    '--ovcopts=preset=veryfast,crf=28',
    '--oac=aac',
  ]);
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
  'Nobody remembers who built the bridge.',
];
const ZH_LINES = ['字幕测试：这是一行中文字幕。', '港口的灯在黄昏时亮起。', '你见过灯塔的守护人吗？', '我们应该在涨潮之前离开。', '这一句稍微长一点，用来看看换行的效果。', '没有人记得是谁建造了那座桥。'];
const srt = (lines) =>
  Array.from({ length: Math.floor(DURATION / 5) }, (_, i) => `${i + 1}\n${srtTime(i * 5 + 0.5)} --> ${srtTime(i * 5 + 4.5)}\n${lines[i % lines.length]}\n`).join('\n');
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
const cast = (i) => [
  { ...people[i % 5], Role: 'Captain Ward', Type: 'Actor', PrimaryImageTag: 'p' },
  { ...people[(i + 1) % 5], Role: 'Iris', Type: 'Actor', PrimaryImageTag: 'p' },
  { ...people[(i + 2) % 5], Role: 'The Keeper', Type: 'Actor', PrimaryImageTag: 'p' },
  { ...people[5], Role: '', Type: 'Director', PrimaryImageTag: 'p' },
];

const streams = (hdr = true) => [
  { Index: 0, Type: 'Video', Codec: hdr ? 'hevc' : 'h264', Width: hdr ? 3840 : 1920, Height: hdr ? 2160 : 1080, VideoRange: hdr ? 'HDR' : 'SDR', VideoRangeType: hdr ? 'HDR10' : 'SDR', IsDefault: true },
  { Index: 1, Type: 'Audio', Codec: hdr ? 'truehd' : 'eac3', Language: 'eng', DisplayTitle: hdr ? 'English - Dolby TrueHD Atmos 7.1' : 'English - Dolby Digital+ 5.1', Profile: hdr ? 'Dolby TrueHD + Dolby Atmos' : '', Channels: hdr ? 8 : 6, IsDefault: true },
  { Index: 2, Type: 'Subtitle', Codec: 'subrip', Language: 'eng', DisplayTitle: 'English - SRT - External', IsExternal: true },
  { Index: 3, Type: 'Subtitle', Codec: 'subrip', Language: 'chi', DisplayTitle: 'Chinese - SRT - External', IsExternal: true },
  { Index: 4, Type: 'Subtitle', Codec: 'ass', Language: 'eng', DisplayTitle: 'English Styled - ASS - External', IsExternal: true },
];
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
    MediaSources: twoVersions ? [source(Id, '4K HDR', true), source(`${Id}-1080`, '1080p', false)] : [source(Id, 'Default', i % 2 === 0)],
    _palette: PALETTE[i % PALETTE.length],
  });
});

const SHOWS = [
  ['Harbor Lights', 2022, 'TV-14', 8.4, 'A lighthouse town where every keeper has kept one secret too many.', ['Drama', 'Mystery'], [4, 4]],
  ['Starfall Academy', 2024, 'TV-PG', 8.0, 'Students of a floating academy study the stars, and the stars study them back.', ['Animation', 'Fantasy'], [6]],
];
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
    DateCreated: iso(now - si * day),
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
  seasons.forEach((count, k) => {
    const seasonId = `${sid}-s${k + 1}`;
    add({ Id: seasonId, Name: `Season ${k + 1}`, Type: 'Season', SeriesId: sid, SeriesName: Name, IndexNumber: k + 1, ImageTags: { Primary: 'p' }, _palette: pal });
    for (let e = 1; e <= count; e++) {
      add({
        Id: `${seasonId}-e${e}`,
        Name: ['The Keeper', 'Low Water', 'Signal Fire', 'Fog Bank', 'Night Shift', 'First Light'][(e + k) % 6],
        Type: 'Episode',
        SeriesId: sid,
        SeriesName: Name,
        SeasonId: seasonId,
        SeasonName: `Season ${k + 1}`,
        IndexNumber: e,
        ParentIndexNumber: k + 1,
        ProductionYear,
        PremiereDate: iso(Date.UTC(ProductionYear, k * 3, e * 7)),
        DateCreated: iso(now - (seq++ % 9) * day),
        OverviewSource: 1,
        Overview: `Episode ${e} of season ${k + 1}. Something changes in town, and nobody wants to say it out loud.`,
        RunTimeTicks: DURATION * TICKS,
        ImageTags: { Primary: 'p' },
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

// Trickplay (scrubbing thumbnails): a thumbnail every 10 s in sheets of 4 × 4. The last
// sheet is shorter, like older servers make it. "Northbound" has none, to test without.
const TRICKPLAY = { Width: 320, Height: 180, TileWidth: 4, TileHeight: 4, ThumbnailCount: DURATION / 10, Interval: 10_000, Bandwidth: 0 };
for (const it of items.values())
  if (it.MediaSources && it.Name !== 'Northbound') it.Trickplay = Object.fromEntries(it.MediaSources.map((s) => [s.Id, { 320: TRICKPLAY }]));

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
];
for (const v of views) items.set(v.Id, v);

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

const episodesOf = (seriesId) => [...items.values()].filter((x) => x.Type === 'Episode' && x.SeriesId === seriesId);

function withUserData(it) {
  const out = { ...it };
  delete out._palette;
  if (['Movie', 'Episode'].includes(it.Type)) {
    const u = ud(it.Id);
    out.CanDownload = !NO_DOWNLOADS;
    out.UserData = { ...u, PlayedPercentage: u.PlaybackPositionTicks && it.RunTimeTicks ? (u.PlaybackPositionTicks / it.RunTimeTicks) * 100 : undefined };
  } else if (it.Type === 'Series' || it.Type === 'Season') {
    const eps = it.Type === 'Series' ? episodesOf(it.Id) : episodesOf(it.SeriesId).filter((e) => e.SeasonId === it.Id);
    const unplayed = eps.filter((e) => !ud(e.Id).Played).length;
    out.UserData = { Played: unplayed === 0, UnplayedItemCount: unplayed, IsFavorite: ud(it.Id).IsFavorite };
  }
  return out;
}

// ---------------------------------------------------------------- artwork (SVG)
const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;');
function art(it, type) {
  const [a, b] = it._palette || PALETTE[0];
  const title = esc(it.Type === 'Episode' ? `${it.SeriesName}` : it.Name);
  const blobs = `<circle cx="78%" cy="28%" r="38%" fill="${b}" opacity=".55" filter="url(#bl)"/><circle cx="18%" cy="82%" r="30%" fill="#ffffff" opacity=".12" filter="url(#bl)"/>`;
  const defs = (w) => `<defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${a}"/><stop offset="1" stop-color="${b}"/></linearGradient><filter id="bl"><feGaussianBlur stdDeviation="${w / 18}"/></filter></defs>`;
  const svg = (w, h, body) => `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">${body}</svg>`;
  const font = `font-family="Segoe UI, sans-serif"`;
  if (type === 'Logo') {
    // Size the wordmark to the title so long names still fit the 900px canvas.
    const size = Math.min(150, Math.floor(1500 / Math.max(1, it.Name.length)));
    return svg(900, 260, `<text x="0" y="${130 + size * 0.4}" ${font} font-size="${size}" font-weight="800" fill="#fff" letter-spacing="-2" style="paint-order:stroke" stroke="rgba(0,0,0,.25)" stroke-width="4">${title}</text>`);
  }
  if (it.Type === 'Person') {
    const initials = it.Name.split(' ').map((x) => x[0]).join('');
    return svg(400, 400, `${defs(400)}<rect width="400" height="400" fill="url(#g)"/>${blobs}<text x="200" y="245" text-anchor="middle" ${font} font-size="140" font-weight="700" fill="#fff" opacity=".9">${initials}</text>`);
  }
  if (type === 'Backdrop' || type === 'Thumb' || it.Type === 'Episode' || it.Type === 'CollectionFolder') {
    const label = type === 'Thumb' ? `<text x="60" y="610" ${font} font-size="110" font-weight="800" fill="#fff">${title}</text>` : '';
    const ep = it.Type === 'Episode' && type === 'Primary' ? `<text x="60" y="640" ${font} font-size="90" font-weight="700" fill="#fff" opacity=".85">S${it.ParentIndexNumber} · E${it.IndexNumber}</text>` : '';
    return svg(1280, 720, `${defs(1280)}<rect width="1280" height="720" fill="url(#g)"/>${blobs}${label}${ep}`);
  }
  // Poster
  return svg(
    600,
    900,
    `${defs(600)}<rect width="600" height="900" fill="url(#g)"/>${blobs}<text x="50" y="770" ${font} font-size="68" font-weight="800" fill="#fff">${title.length > 14 ? title.slice(0, 14) + '…' : title}</text><text x="52" y="830" ${font} font-size="30" fill="#fff" opacity=".75">${it.ProductionYear || ''}</text>`,
  );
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
    key === 'DateCreated' ? x.DateCreated : key === 'PremiereDate' ? x.PremiereDate || '' : key === 'CommunityRating' ? x.CommunityRating || 0 : key === 'Random' ? Math.random() : (x.SortName || x.Name).toLowerCase();
  const out = [...list].sort((a, b) => (val(a) < val(b) ? -1 : val(a) > val(b) ? 1 : 0));
  return order === 'Descending' ? out.reverse() : out;
}
const page = (list, q) => {
  const start = Number(q.get('startIndex') || 0);
  const limit = Number(q.get('limit') || 1000);
  return { Items: list.slice(start, start + limit).map(withUserData), TotalRecordCount: list.length, StartIndex: start };
};

function queryItems(q) {
  let list = [...items.values()].filter((x) => ['Movie', 'Series', 'Episode', 'Season'].includes(x.Type));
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
  if (q.get('isPlayed') === 'false') list = list.filter((x) => !withUserData(x).UserData?.Played);
  if (q.get('isFavorite') === 'true' || (q.get('filters') || '').split(',').includes('IsFavorite')) list = list.filter((x) => ud(x.Id).IsFavorite);
  if (q.get('imageTypes') === 'Backdrop') list = list.filter((x) => x.BackdropImageTags?.length);
  return sortItems(list, q.get('sortBy') || 'SortName', q.get('sortOrder') || 'Ascending');
}

function nextUpFor(seriesId) {
  const eps = sortItems(episodesOf(seriesId), 'PremiereDate');
  const lastPlayed = eps.map((e) => ud(e.Id).Played).lastIndexOf(true);
  return eps.slice(lastPlayed + 1).find((e) => !ud(e.Id).Played);
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, `http://${req.headers.host}`);
  const q = url.searchParams;
  const p = url.pathname.replace(/\/+$/, '') || '/';
  const parts = p.split('/').filter(Boolean);
  if (req.method === 'OPTIONS') return send(res, 204);

  // ---- public
  if (p === '/System/Info/Public') return send(res, 200, { ServerName: 'Mock Jellyfin', Version: '10.10.3', Id: 'mock-server', ProductName: 'Jellyfin Server' });
  if (p === '/Users/AuthenticateByName' && req.method === 'POST') {
    const b = await readBody(req);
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
    return send(res, 200, art(it, parts[3]), 'image/svg+xml');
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
    const series = seriesId ? [seriesId] : [...items.values()].filter((x) => x.Type === 'Series' && episodesOf(x.Id).some((e) => ud(e.Id).Played)).map((x) => x.Id);
    return send(res, 200, page(series.map(nextUpFor).filter(Boolean), q));
  }
  if (p === '/Items/Latest') {
    const parent = q.get('parentId');
    const type = parent === 'v-shows' ? 'Series' : 'Movie';
    let list = sortItems([...items.values()].filter((x) => x.Type === type), 'DateCreated', 'Descending');
    // Like Jellyfin, which groups new episodes: the newest show comes back as the season they
    // arrived in, the next as its one new episode, so cards for both can be checked.
    if (type === 'Series')
      list = list.map((s, i) => {
        const seasons = [...items.values()].filter((x) => x.Type === 'Season' && x.SeriesId === s.Id);
        if (i === 0 && seasons.length) return seasons[seasons.length - 1];
        if (i === 1) return episodesOf(s.Id).at(-1) ?? s;
        return s;
      });
    return send(res, 200, list.slice(0, Number(q.get('limit') || 20)).map(withUserData));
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
    let list = sortItems(episodesOf(parts[1]), 'PremiereDate');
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
    // The file actually served (sample.mkv) is H.264 + AAC, which browsers play as is, so say it
    // can play directly, as a real server does when the player's DeviceProfile allows it.
    // External subtitles get the address to fetch them from, as Jellyfin gives them (the Android app uses it).
    const MediaSources = it.MediaSources.map((m) => ({
      ...m,
      SupportsDirectPlay: true,
      SupportsDirectStream: true,
      MediaStreams: m.MediaStreams.map((st) =>
        st.Type === 'Subtitle' && st.IsExternal
          ? { ...st, DeliveryMethod: 'External', IsTextSubtitleStream: true, DeliveryUrl: `/Videos/${it.Id}/${m.Id}/Subtitles/${st.Index}/0/Stream.${st.Codec === 'ass' ? 'ass' : 'srt'}` }
          : st,
      ),
    }));
    return send(res, 200, { MediaSources, PlaySessionId: `ps-${Date.now()}` });
  }
  if (parts[0] === 'Items' && parts.length === 2) {
    const it = items.get(parts[1]);
    return it ? send(res, 200, withUserData(it)) : send(res, 404);
  }
  if ((parts[0] === 'UserPlayedItems' || parts[0] === 'UserFavoriteItems') && parts[1]) {
    const u = ud(parts[1]);
    const on = req.method === 'POST';
    if (parts[0] === 'UserPlayedItems') {
      const targets = items.get(parts[1])?.Type === 'Series' ? episodesOf(parts[1]).map((e) => e.Id) : [parts[1]];
      for (const id of targets) Object.assign(ud(id), { Played: on, PlaybackPositionTicks: 0 });
    } else u.IsFavorite = on;
    return send(res, 200, u);
  }
  if (parts[0] === 'MediaSegments') {
    const it = items.get(parts[1]);
    const segs =
      it?.Type === 'Episode'
        ? [
            { Id: 'seg-intro', ItemId: it.Id, Type: 'Intro', StartTicks: 5 * TICKS, EndTicks: 20 * TICKS },
            { Id: 'seg-outro', ItemId: it.Id, Type: 'Outro', StartTicks: 150 * TICKS, EndTicks: DURATION * TICKS },
          ]
        : [];
    return send(res, 200, { Items: segs, TotalRecordCount: segs.length });
  }
  if (parts[0] === 'Sessions' && parts[1] === 'Playing') {
    const b = await readBody(req);
    const kind = parts[2] || 'Start';
    log(`${kind.padEnd(8)} item=${b.ItemId} pos=${((b.PositionTicks || 0) / TICKS).toFixed(1)}s paused=${b.IsPaused} audio=${b.AudioStreamIndex} sub=${b.SubtitleStreamIndex} method=${b.PlayMethod}`);
    const it = items.get(b.ItemId);
    if (it && (kind === 'Progress' || kind === 'Stopped')) {
      const u = ud(b.ItemId);
      u.LastPlayedDate = iso(Date.now());
      if (kind === 'Stopped' && b.PositionTicks >= 0.9 * it.RunTimeTicks) Object.assign(u, { Played: true, PlaybackPositionTicks: 0, PlayCount: u.PlayCount + 1 });
      else u.PlaybackPositionTicks = b.PositionTicks || 0;
    }
    return send(res, 204);
  }

  // ---- media
  // The player frees the server's converter when a converted stream stops.
  if (req.method === 'DELETE' && parts[0] === 'Videos' && parts[1] === 'ActiveEncodings') return send(res, 204);
  if (parts[0] === 'Videos' && parts[2] === 'stream') {
    log(`stream   item=${parts[1]} ${req.headers.range || ''}`);
    const size = fs.statSync(VIDEO).size;
    const m = /bytes=(\d*)-(\d*)/.exec(req.headers.range || '');
    if (m) {
      const start = m[1] ? Number(m[1]) : 0;
      const end = m[2] ? Math.min(Number(m[2]), size - 1) : size - 1;
      res.writeHead(206, { 'Content-Type': 'video/x-matroska', 'Content-Range': `bytes ${start}-${end}/${size}`, 'Content-Length': end - start + 1, 'Accept-Ranges': 'bytes', ...CORS });
      return fs.createReadStream(VIDEO, { start, end }).pipe(res);
    }
    res.writeHead(200, { 'Content-Type': 'video/x-matroska', 'Content-Length': size, 'Accept-Ranges': 'bytes', ...CORS });
    return fs.createReadStream(VIDEO).pipe(res);
  }
  // The original file, for downloads (the server checks the account may download).
  if (parts[0] === 'Items' && parts[2] === 'Download') {
    log(`download item=${parts[1]} ${req.headers.range || ''}${NO_DOWNLOADS ? ' -> 403' : ''}`);
    if (NO_DOWNLOADS) return send(res, 403);
    const size = fs.statSync(VIDEO).size;
    const m = /bytes=(\d*)-/.exec(req.headers.range || '');
    const start = m?.[1] ? Number(m[1]) : 0;
    const head = { 'Content-Type': 'video/x-matroska', 'Content-Length': size - start, 'Accept-Ranges': 'bytes', 'Content-Disposition': `attachment; filename="${parts[1]}.mkv"`, ...CORS };
    res.writeHead(start ? 206 : 200, start ? { ...head, 'Content-Range': `bytes ${start}-${size - 1}/${size}` } : head);
    const stream = fs.createReadStream(VIDEO, { start });
    if (!DOWNLOAD_KBPS) return stream.pipe(res);
    // Sends a slice every 100 ms at the set speed.
    stream.pause();
    const slice = Math.max(1, Math.round((DOWNLOAD_KBPS * 1024) / 10));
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
    const svg = items.get(parts[1])?.Trickplay && parts[3] === '320' && Number.isInteger(n) ? trickplaySheet(n) : null;
    log(`trickplay item=${parts[1]} sheet=${parts[4]} source=${q.get('mediaSourceId')}${svg ? '' : ' -> 404'}`);
    return svg ? send(res, 200, svg, 'image/svg+xml') : send(res, 404);
  }
  if (parts[0] === 'Videos' && parts[3] === 'Attachments') {
    // Liberation Sans (SIL Open Font License), the fallback font that ships with the subtitle renderer.
    const font = path.resolve('node_modules/jassub/dist/default.woff2');
    log(`attachment item=${parts[1]} index=${parts[4]}`);
    return fs.existsSync(font) && parts[4] === '0' ? send(res, 200, fs.readFileSync(font), 'font/woff2') : send(res, 404);
  }
  if (parts[0] === 'Videos' && parts[3] === 'Subtitles') {
    const file = { 2: 'en.srt', 3: 'zh.srt', 4: 'styled.ass' }[parts[4]];
    if (!file) return send(res, 404);
    log(`subtitle item=${parts[1]} index=${parts[4]}`);
    return send(res, 200, fs.readFileSync(path.join(ROOT, file)), file.endsWith('.ass') ? 'text/x-ssa; charset=utf-8' : 'application/x-subrip; charset=utf-8');
  }

  log(`404 ${req.method} ${p}${url.search}`);
  send(res, 404, { error: 'not implemented in mock' });
});

server.listen(PORT, '127.0.0.1', () => console.log(`Mock Jellyfin on http://127.0.0.1:${PORT}  (user "${USER.Name}", password "${PASSWORD}")`));
