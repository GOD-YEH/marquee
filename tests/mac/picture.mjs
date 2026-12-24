// Reads a film of the screen (1920 × 1080 points) that shows the test pattern, and says where its picture is in every
// frame: its six bars are looked for on lines that cross it wherever it is between its window and the whole screen. A
// white mark goes over them, as far as the video has got.
import { execFileSync, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const BARS = ['100', '010', '110', '001', '101', '011']; // red, green, yellow, blue, magenta, cyan
const COLOURS = ['red', 'lime', 'yellow', 'blue', 'magenta', 'cyan'];
const WIDE = 1920;
const HIGH = 1080;
const ROWS = 9;
/** The mark: how far down it is, and how many seconds it takes across. */
export const MARK = 0.6;
export const LAP = 12;
/** Seconds: by less than this a picture may be behind the one before it, where two of them pass into each other on a slow machine. */
const LATE = 0.3;
const tool = (name) => ['', '/opt/homebrew/bin/', '/usr/local/bin/'].map((at) => at + name).find((x) => spawnSync(x, ['-version'], { stdio: 'ignore' }).status === 0) ?? name;
const run = (name, args) => execFileSync(tool(name), args, { maxBuffer: 1 << 30, stdio: ['ignore', 'pipe', 'ignore'] });

/** The test pattern as a video, three minutes long. */
export function pattern(file) {
  if (fs.existsSync(file)) return;
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const bars = COLOURS.map((c, i) => `drawbox=x=${Math.round((i * 1280) / 6)}:y=0:w=${Math.ceil(1280 / 6)}:h=720:c=${c}:t=fill`).join(',');
  const mark = `overlay=x='mod(t\\,${LAP})/${LAP}*1280-8':y=${720 * MARK - 20}`;
  const video = `color=c=black:s=1280x720:r=24:d=180,${bars}[bars];color=c=white:s=16x40:r=24:d=180[mark];[bars][mark]${mark}[video]`;
  run('ffmpeg', ['-y', '-f', 'lavfi', '-i', 'sine=f=220:d=180', '-filter_complex', video, '-map', '[video]', '-map', '0:a', '-c:v', 'libx264', '-preset', 'veryfast', '-pix_fmt', 'yuv420p', '-c:a', 'aac', file]);
}

/** A part of each frame, as a code for each pixel: '100' has red in it, and no green or blue. */
function look(film, crop, w, h) {
  const out = run('ffmpeg', ['-i', film, '-vf', `crop=${crop},scale=${w}:${h}:flags=neighbor`, '-fps_mode', 'passthrough', '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-']);
  const size = w * h * 3;
  return Array.from({ length: Math.floor(out.length / size) }, (_, n) => (x, y) => {
    const at = n * size + (y * w + x) * 3;
    return `${out[at] > 140 ? 1 : 0}${out[at + 1] > 130 ? 1 : 0}${out[at + 2] > 140 ? 1 : 0}`;
  });
}

/** What most of them are. */
const most = (codes) => [...codes.reduce((m, c) => m.set(c, (m.get(c) ?? 0) + 1), new Map())].sort((a, b) => b[1] - a[1])[0][0];
const upTo = (n, f) => Array.from({ length: n }, (_, i) => f(i));

/** The frames' own times: there may be fewer of them than the file has parts. */
const timesOf = (film) => String(run('ffprobe', ['-v', 'error', '-select_streams', 'v', '-show_entries', 'frame=best_effort_timestamp_time', '-of', 'csv=p=0', film])).split('\n').filter(Boolean).map(parseFloat);

/**
 * For every frame: its time in seconds, the picture's left edge, its width and its bottom, how much of it is as it should
 * be, and how far the video has got.
 */
export function places(film) {
  const times = timesOf(film);
  // Between the shade behind the title and the mark, both in its window and on the whole screen.
  const across = look(film, 'iw:117:0:385', WIDE, ROWS);
  const down = look(film, '9:ih:301:0', 3, HIGH);
  const all = look(film, 'iw:ih:0:0', WIDE / 2, HIGH / 2);
  return across.map((at, n) => {
    const line = upTo(WIDE, (x) => most(upTo(ROWS, (y) => at(x, y))));
    const x = line.indexOf(BARS[0]);
    let end = x;
    // Its own black, or the desk behind it, is where it ends.
    for (let i = x, dark = 0; x >= 0 && i < WIDE && dark < 40; i++) {
      if (line[i] === '000') dark++;
      else [dark, end] = [0, i + 1];
    }
    const w = end - x;
    const right = upTo(w, (i) => line[x + i] === BARS[Math.floor((i / w) * 6)]).filter(Boolean).length / (w || 1);
    const red = upTo(HIGH, (y) => !!down[n] && most(upTo(3, (i) => down[n](i, y))) === BARS[0]);
    const bottom = red.lastIndexOf(true) + 1;
    const y = Math.round((bottom - (1 - MARK) * w * (9 / 16)) / 2);
    // Where two bars meet it may be nearly white too, but not for as long as the mark is wide.
    let mark = [0, 0];
    for (let i = 0, from = 0; i < WIDE / 2; i++) {
      if (all[n]?.(i, y) !== '111') from = i + 1;
      else if (i + 1 - from > mark[1] - mark[0]) mark = [from, i + 1];
    }
    const video = mark[1] - mark[0] > w / 400 ? ((mark[0] + mark[1] - x) / w) * LAP : NaN;
    return { t: times[n], x, w, bottom, right, video };
  });
}

/**
 * Follows the picture from `a` to `b` and back (as x, y, width and height): how many steps it was seen to make each way,
 * the longest it stood still meanwhile, and what's wrong with the frames that don't show all of it on the straight way
 * there, or show it as it was before.
 */
export function movement(film, a, b) {
  const faults = [];
  const steps = [0, 0];
  let still = 0;
  let way = 0;
  let last = 0;
  let moved = 0;
  let seen = NaN;
  for (const p of places(film)) {
    const k = (p.w - a.width) / (b.width - a.width);
    const on = (from, to) => from + (to - from) * k;
    const off = Math.max(Math.abs(p.x - on(a.x, b.x)), Math.abs(p.bottom - on(a.y + a.height, b.y + b.height)));
    // It has been there, and gets smaller: that's the way back, however small its first step.
    if (!way && last > 0.98 && k < last - 0.002) way = 1;
    const back = way ? k - last : last - k;
    const late = ((seen - p.video + LAP * 1.5) % LAP) - LAP / 2;
    const wrong = p.right < 0.9 ? 'not all of the picture' : k < -0.01 ? 'smaller than its window' : back > 0.01 ? 'the wrong way' : off > 6 ? `${Math.round(off)} beside its way` : late > LATE ? `as it was ${late.toFixed(1)} s ago` : '';
    if (wrong) faults.push(`${p.t.toFixed(3)} s: ${wrong} (${p.x} to ${p.x + p.w}, down to ${p.bottom})`);
    else {
      if (Math.abs(k - last) > 0.0005) {
        steps[way]++;
        if (last > 0.01 && last < 0.99) still = Math.max(still, p.t - moved);
        moved = p.t;
      }
      last = k;
      if (!Number.isNaN(p.video)) seen = p.video;
    }
  }
  return { steps, still: Math.round(still * 1000), faults };
}

/**
 * The same for a page that is green all over: it has to fill its window on the whole way, however large the page itself
 * is by then. Where the window is follows from its left edge; its right and lower ones are where a page that's too small
 * would leave a strip.
 */
export function fills(film, a, b) {
  const times = timesOf(film);
  const across = look(film, 'iw:9:0:536', WIDE, 1);
  const down = look(film, '9:ih:746:0', 1, HIGH);
  const faults = [];
  const steps = [0, 0];
  let way = 0;
  let last = 0;
  times.forEach((t, n) => {
    if (!across[n] || !down[n]) return;
    const line = upTo(WIDE, (x) => across[n](x, 0) === BARS[1]);
    const [left, right] = [line.indexOf(true), line.lastIndexOf(true) + 1];
    if (left < 0) return void faults.push(`${t.toFixed(3)} s: no page`);
    const bottom = upTo(HIGH, (y) => down[n](0, y) === BARS[1]).lastIndexOf(true) + 1;
    const k = (left - a.x) / (b.x - a.x);
    const short = Math.round(Math.max(a.x + a.width + (b.x + b.width - a.x - a.width) * k - right, a.y + a.height + (b.y + b.height - a.y - a.height) * k - bottom));
    // Of its left edge a single point more or less is three of the right one.
    if (short > 6) faults.push(`${t.toFixed(3)} s: ${short} short of its window (${left} to ${right}, down to ${bottom})`);
    if (!way && last >= 0.98 && k < 0.98) way = 1;
    if (Math.abs(k - last) > 0.004) steps[way]++;
    last = k;
  });
  return { steps, faults };
}

export const inWords = ({ steps, still, faults }) => `${steps[0]} steps in, ${steps[1]} back${still === undefined ? '' : `, at most ${still} ms apart`}${faults.length ? `, ${faults.length} frames wrong:\n  ${faults.join('\n  ')}` : ', every frame right'}`;

if (process.argv[1] && path.resolve(process.argv[1]) === import.meta.filename)
  for (const film of process.argv.slice(2))
    console.log(`${path.basename(film)}: ${inWords(movement(film, { x: 200, y: 161, width: 1100, height: 619 }, { x: 0, y: 0, width: WIDE, height: HIGH }))}`);
