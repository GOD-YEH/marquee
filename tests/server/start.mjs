// Starts a real Jellyfin server in a container for the checks in this folder, and gives it something to show: a few
// films and shows with their details beside them, so it needs nothing from the internet, and people to sign in.
//
//   node tests/server/start.mjs            the newest there is
//   node tests/server/start.mjs 10.9       another one
//
// It needs Docker. Where the server is and who may sign in goes to check-server/server.json, for a few hours of a test
// machine's life. The container keeps running: `docker rm -f marquee-server` ends it.
import { execFileSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const IMAGE = `jellyfin/jellyfin:${process.argv[2] || 'latest'}`;
const NAME = 'marquee-server';
const PORT = 8096;
const SERVER = `http://127.0.0.1:${PORT}`;
const OUT = fileURLToPath(new URL('../../check-server/', import.meta.url));
const MEDIA = path.join(OUT, 'media');

const docker = (...args) => execFileSync('docker', args, { stdio: ['ignore', 'pipe', 'inherit'], encoding: 'utf8' });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
/** What `f` gives once it gives something. Errors count as nothing yet. */
async function until(what, f, ms) {
  let last;
  for (const end = Date.now() + ms; Date.now() < end; await sleep(500)) {
    const v = await f().catch((e) => void (last = e));
    if (v) return v;
  }
  throw new Error(`Still waiting after ${ms / 1000} s for ${what}.${last ? ` ${last.message}` : ''}`);
}
const since = Date.now();
const say = (text) => console.log(`${String(Math.round((Date.now() - since) / 1000)).padStart(4)} s  ${text}`);

// ---------------------------------------------------------------- what it has to show

const put = (file, text) => {
  const at = path.join(MEDIA, file);
  fs.mkdirSync(path.dirname(at), { recursive: true });
  fs.writeFileSync(at, text);
};
const tag = (name, value) => (value === undefined ? '' : [value].flat().map((v) => `<${name}>${v}</${name}>`).join(''));
const nfo = (kind, { cast = [], ...details }) =>
  `<?xml version="1.0" encoding="utf-8" standalone="yes"?>\n<${kind}>${Object.entries(details).map(([k, v]) => tag(k, v)).join('')}${cast.map(([name, role]) => `<actor><name>${name}</name><role>${role}</role><type>Actor</type></actor>`).join('')}</${kind}>\n`;

const LINES = ['Every light has a story.', 'It has never gone out before.', 'Then somebody put it out.', 'We cross tonight, or not at all.', 'The light went out at nine.'];
const CHINESE = ['每一盏灯都有故事。', '它从未熄灭过。', '后来有人把它熄了。', '今晚就走，不然就别走了。', '灯在九点熄灭了。'];
const clock = (s, dot = ',') => `0${Math.floor(s / 3600)}:${String(Math.floor(s / 60) % 60).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}${dot}000`;
/** A line for every four seconds of `seconds`, without gaps, so there's one wherever a check looks. */
const srt = (lines, seconds) =>
  Array.from({ length: seconds / 4 }, (_, i) => `${i + 1}\n${clock(i * 4)} --> ${clock(i * 4 + 4)}\n${lines[i % lines.length]}\n`).join('\n');
const styled = `[Script Info]
ScriptType: v4.00+
PlayResX: 1280
PlayResY: 720

[V4+ Styles]
Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding
Style: Default,Liberation Sans,48,&H0000D7FF,&H000000FF,&H00202020,&H80000000,-1,0,0,0,100,100,0,0,1,3,1,2,40,40,40,1

[Events]
Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text
Dialogue: 0,0:00:00.00,0:06:00.00,Default,,0,0,0,,{\\an8}The harbor, by night
`;
const CHAPTERS = [
  ['Setting Out', 0],
  ['The Crossing', 90],
  ['Landfall', 240],
];
const FILM_S = 360;
const EPISODE_S = 330;

const FILM = 'movies/Northbound (2023)/Northbound (2023)';
const HEVC = 'movies/Paper Lanterns (2024)/Paper Lanterns (2024)';
const PLAIN = 'movies/The Quiet Orchard (2021)/The Quiet Orchard (2021)';
const SHOW = 'shows/Harbor Lights (2022)';
const OTHER = 'shows/Deep Winter Radio (2020)';
const EPISODES = [
  [SHOW, 0, 1, 'The Making Of'],
  [SHOW, 1, 1, 'Fog Bank'],
  [SHOW, 1, 2, 'Low Water'],
  [SHOW, 1, 3, 'The Keeper'],
  [SHOW, 2, 1, 'Second Light'],
  [SHOW, 2, 2, 'Undertow'],
  [OTHER, 1, 1, 'Static'],
  [OTHER, 1, 2, 'Night Shift'],
];
const two = (n) => String(n).padStart(2, '0');
const episodeFile = ([show, s, e, name]) => `${show}/${s ? `Season ${two(s)}` : 'Specials'}/${path.basename(show).replace(/ \(\d+\)$/, '')} S${two(s)}E${two(e)} ${name}`;

function details() {
  put(
    `${FILM}.nfo`,
    nfo('movie', {
      title: 'Northbound',
      plot: 'A cartographer follows a hand-drawn map north, chasing a coastline that no satellite has ever photographed.',
      tagline: 'Every map leaves something out.',
      year: 2023,
      premiered: '2023-03-17',
      mpaa: 'PG-13',
      rating: 7.8,
      genre: ['Adventure', 'Drama'],
      studio: 'Lantern House',
      director: 'Ida Holm',
      tmdbid: 603,
      imdbid: 'tt0133093',
      cast: [
        ['Ava Chen', 'Mara'],
        ['Tomas Reyes', 'The Pilot'],
      ],
    }),
  );
  put(`${HEVC}.nfo`, nfo('movie', { title: 'Paper Lanterns', plot: 'Two rival florists share one roof and one deadline.', year: 2024, premiered: '2024-05-02', rating: 6.9, genre: ['Romance', 'Drama'], cast: [['Ava Chen', 'June']] }));
  put(`${SHOW}/tvshow.nfo`, nfo('tvshow', { title: 'Harbor Lights', plot: 'A lighthouse town where every keeper has kept one secret too many.', year: 2022, premiered: '2022-09-01', mpaa: 'TV-14', rating: 8.4, genre: ['Drama', 'Mystery'], tmdbid: 1399, cast: [['Tomas Reyes', 'Elias']] }));
  put(`${OTHER}/tvshow.nfo`, nfo('tvshow', { title: 'Deep Winter Radio', plot: 'One host, one frequency, and a caller who knows tomorrow.', year: 2020, premiered: '2020-01-10', rating: 7.5, genre: ['Thriller'] }));
  for (const ep of EPISODES) put(`${episodeFile(ep)}.nfo`, nfo('episodedetails', { title: ep[3], season: ep[1], episode: ep[2], aired: `202${ep[1] + 2}-09-0${ep[2]}`, plot: `What happens in “${ep[3]}”.` }));
  fs.mkdirSync(path.join(MEDIA, path.dirname(PLAIN)), { recursive: true });
  // Beside the film, as people keep them.
  put(`${FILM}.de.srt`, srt(LINES.map((x) => `(DE) ${x}`), FILM_S));
  put('src/en.srt', srt(LINES, FILM_S));
  put('src/zh.srt', srt(CHINESE, FILM_S));
  put('src/styled.ass', styled);
  put('src/chapters.txt', `;FFMETADATA1\n${CHAPTERS.map(([title, at], i) => `[CHAPTER]\nTIMEBASE=1/1\nSTART=${at}\nEND=${CHAPTERS[i + 1]?.[1] ?? FILM_S}\ntitle=${title}\n`).join('')}`);
}

/** What the server's own ffmpeg makes the films, episodes and pictures with. */
function films() {
  // A font to put into the film, as those with styled subtitles have. Every machine with Chrome has this one.
  const font = '/usr/share/fonts/truetype/liberation/LiberationSans-Regular.ttf';
  const attach = fs.existsSync(font) && (fs.copyFileSync(font, path.join(MEDIA, 'src/font.ttf')), true);
  const q = (s) => `'${s.replace(/'/g, `'\\''`)}'`;
  const ff = (...args) => `/usr/lib/jellyfin-ffmpeg/ffmpeg -v error -nostdin -y ${args.join(' ')}`;
  const picture = (size, seconds) => `-f lavfi -i testsrc2=s=${size}:r=10:d=${seconds}`;
  const sound = (hz, seconds) => `-f lavfi -i sine=f=${hz}:d=${seconds}`;
  const still = (file, size, from, to) => ff(`-f lavfi -i gradients=s=${size}:c0=${from}:c1=${to}:x0=0:y0=0:x1=${size.split('x')[0]}:y1=${size.split('x')[1]}:d=1 -frames:v 1`, q(file));
  const language = (kind, ...all) => all.map((l, i) => `-metadata:s:${kind}:${i} language=${l}`).join(' ');
  return [
    'set -e',
    'cd /media',
    // The film with everything: two sound tracks, three kinds of subtitles, chapters, a font.
    ff(
      picture('1280x720', FILM_S), sound(220, FILM_S), sound(330, FILM_S), '-i src/en.srt -i src/zh.srt -i src/styled.ass -i src/chapters.txt',
      attach ? '-attach src/font.ttf -metadata:s:t mimetype=application/x-truetype-font' : '',
      '-map 0:v -map 1:a -map 2:a -map 3 -map 4 -map 5 -map_chapters 6',
      '-c:v libx264 -preset ultrafast -b:v 2M -maxrate 2500k -bufsize 4M -g 50 -pix_fmt yuv420p -c:a:0 aac -ac:a:0 2 -c:a:1 ac3 -ac:a:1 6 -c:s copy',
      language('a', 'eng', 'fre'), language('s', 'eng', 'chi', 'eng'), "-metadata:s:s:2 title='Signs'", '-disposition:s:0 default', q(`${FILM}.mkv`),
    ),
    // One that browsers can't play as it is.
    ff(picture('640x360', EPISODE_S), sound(262, EPISODE_S), '-c:v libx265 -preset ultrafast -x265-params log-level=error -g 50 -pix_fmt yuv420p10le -c:a eac3 -ac 6', language('a', 'eng'), q(`${HEVC}.mkv`)),
    // One the server knows nothing about but its name, and large enough for a download to be smaller.
    ff(picture('1920x1080', EPISODE_S), sound(294, EPISODE_S), '-c:v libx264 -preset ultrafast -b:v 9500k -minrate 9500k -maxrate 9500k -bufsize 9500k -x264-params nal-hrd=cbr -g 50 -pix_fmt yuv420p -c:a aac -ac 2', q(`${PLAIN}.mp4`)),
    ff(picture('320x180', EPISODE_S), sound(349, EPISODE_S), '-c:v libx264 -preset ultrafast -g 50 -pix_fmt yuv420p -c:a aac -ac 2', language('a', 'eng'), 'src/episode.mkv'),
    ...EPISODES.map((ep) => `cp src/episode.mkv ${q(`${episodeFile(ep)}.mkv`)}`),
    still(`${path.dirname(FILM)}/poster.jpg`, '600x900', '0x9fc3e8', '0x1b2a41'),
    still(`${path.dirname(FILM)}/backdrop.jpg`, '1920x1080', '0x9fc3e8', '0x1b2a41'),
    still(`${path.dirname(FILM)}/logo.png`, '800x300', '0xffffff', '0xdddddd'),
    still(`${path.dirname(HEVC)}/poster.jpg`, '600x900', '0x5b2a6e', '0xffd27a'),
    still(`${SHOW}/poster.jpg`, '600x900', '0x1d1d3a', '0xe0e0ff'),
    still(`${SHOW}/backdrop.jpg`, '1920x1080', '0x1d1d3a', '0xe0e0ff'),
    'rm -r src',
    'chmod -R a+rX .',
  ].join('\n');
}

// ---------------------------------------------------------------- the server

let token;
async function call(method, at, body) {
  const res = await fetch(SERVER + at, {
    method,
    headers: { Authorization: `MediaBrowser Client="Marquee checks", Device="Checks", DeviceId="checks", Version="1"${token ? `, Token="${token}"` : ''}`, 'Content-Type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await res.text();
  if (!res.ok) throw new Error(`${method} ${at}: ${res.status} ${text.slice(0, 300)}`);
  return text && /json/.test(res.headers.get('content-type') ?? '') ? JSON.parse(text) : text;
}

const secret = () => randomBytes(9).toString('base64url');
const ADMIN = { name: 'Ann', password: secret() };
/** A person for each of the checks, so none finds what another has watched. Two are on the sign-in page; Ben may not download. */
const PEOPLE = { api: 'Alma', player: 'Piet', downloads: 'Dora', web: 'Wren', android: 'Kit', guest: 'Ben' };
const SHOWN = ['web', 'guest'];

const LIBRARY = {
  EnableRealtimeMonitor: false,
  EnableInternetProviders: false,
  EnableChapterImageExtraction: false,
  EnableTrickplayImageExtraction: true,
  ExtractTrickplayImagesDuringLibraryScan: true,
  MetadataSavers: [],
  // Named, and with none of them on, they ask nobody on the internet.
  TypeOptions: ['Movie', 'BoxSet', 'Series', 'Season', 'Episode'].map((Type) => ({ Type, MetadataFetchers: [], MetadataFetcherOrder: [], ImageFetchers: [], ImageFetcherOrder: [] })),
};

fs.rmSync(OUT, { recursive: true, force: true });
details();
say(`Fetching ${IMAGE}`);
docker('pull', '--quiet', IMAGE);
say('Making the films');
docker('run', '--rm', '-v', `${MEDIA}:/media`, '--entrypoint', 'sh', IMAGE, '-c', films());
say('Starting the server');
docker('run', '-d', '--name', NAME, '-p', `${PORT}:8096`, '-v', `${MEDIA}:/media`, IMAGE);

const info = await until('the server to answer', () => call('GET', '/System/Info/Public').then((x) => x?.Version && x), 120_000);
say(`Jellyfin ${info.Version}`);
// What its first page asks for, in the same order.
await until('its first page', () => call('GET', '/Startup/Configuration'), 60_000);
await call('POST', '/Startup/Configuration', { ServerName: 'Checks', UICulture: 'en-US', MetadataCountryCode: 'US', PreferredMetadataLanguage: 'en' });
await call('GET', '/Startup/User');
await call('POST', '/Startup/User', { Name: ADMIN.name, Password: ADMIN.password });
await call('POST', '/Startup/RemoteAccess', { EnableRemoteAccess: true, EnableAutomaticPortMapping: false });
await call('POST', '/Startup/Complete');
token = (await call('POST', '/Users/AuthenticateByName', { Username: ADMIN.name, Pw: ADMIN.password })).AccessToken;

// 10.9 doesn't take its name on the first page.
await call('POST', '/System/Configuration', { ...(await call('GET', '/System/Configuration')), ServerName: 'Checks' });

const people = {};
for (const [key, name] of Object.entries(PEOPLE)) {
  const password = secret();
  const { Id, Policy } = await call('POST', '/Users/New', { Name: name, Password: password });
  await call('POST', `/Users/${Id}/Policy`, { ...Policy, IsHidden: !SHOWN.includes(key), EnableContentDownloading: key !== 'guest' });
  people[key] = { name, password };
}
for (const [name, type, folder] of [['Movies', 'movies', 'movies'], ['Shows', 'tvshows', 'shows']])
  await call('POST', `/Library/VirtualFolders?name=${name}&collectionType=${type}&paths=${encodeURIComponent(`/media/${folder}`)}&refreshLibrary=false`, { LibraryOptions: LIBRARY });
await call('POST', '/Library/Refresh');
say('Looking through the libraries');

const videos = async () => (await call('GET', '/Items?recursive=true&includeItemTypes=Movie,Episode&fields=Trickplay,MediaSources')).Items;
await until('the libraries', async () => {
  const scan = (await call('GET', '/ScheduledTasks')).find((x) => x.Key === 'RefreshLibrary');
  return scan.State === 'Idle' && scan.LastExecutionResult?.Status === 'Completed' && (await videos()).length === 3 + EPISODES.length;
}, 240_000);
// Its pictures for the timeline come after that, by themselves.
await until('its pictures for the timeline', async () => Object.keys((await videos()).find((x) => x.Name === 'Northbound').Trickplay ?? {}).length > 0, 240_000);

fs.writeFileSync(path.join(OUT, 'server.json'), JSON.stringify({ url: SERVER, version: info.Version, admin: ADMIN, people }, null, 2));
say('Ready');
