// Compares what the page makes of real Dolby and DTS sound with what FFmpeg itself does, sample by sample. The sounds are
// FFmpeg's own test samples; GitHub fetches them (.github/workflows/decoders.yml). It needs ffmpeg and ffprobe.
//
//   decoders/build.sh reference
//   npx esbuild decoders/check.ts --bundle --platform=node --outfile=<file>.cjs
//   FFMPEG=decoders/.build/reference/ffmpeg node <file>.cjs <folder with sounds>
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { indexOf } from '../src/film';
import { Decoder, decoders } from '../src/web/sound/decoder';
import { framesOf } from '../src/web/sound/frames';
import { Splice } from '../src/web/sound/splice';

const run = (what: string, ...args: string[]) => execFileSync(what, ['-v', 'error', ...args], { maxBuffer: 2 ** 31 - 1, stdio: ['ignore', 'pipe', 'pipe'] });
/** The FFmpeg to compare with, the same version: Dolby Digital has a little noise in it, and another may make it otherwise. */
const FFMPEG = process.env.FFMPEG || 'ffmpeg';
const work = fs.mkdtempSync(path.join(os.tmpdir(), 'marquee-sounds-'));
const wasm = new WebAssembly.Module(fs.readFileSync('src/web/sound/sound.wasm'));

/** Where each of a film's channels comes out, of 6 and of 8. Those that are shared among others aren't looked at. */
const PLACES: Record<number, Record<string, number>> = {
  1: { FC: 0 },
  2: { FL: 0, FR: 1 },
  6: { FL: 0, FR: 1, FC: 2, LFE: 3, SL: 4, SR: 5, BL: 4, BR: 5 },
  8: { FL: 0, FR: 1, FC: 2, LFE: 3, BL: 4, BR: 5, SL: 6, SR: 7 },
};
const LAYOUTS: Record<string, string> = {
  mono: 'FC', stereo: 'FL FR', '3.0': 'FL FR FC', '5.0': 'FL FR FC BL BR', '5.0(side)': 'FL FR FC SL SR', '5.1': 'FL FR FC LFE BL BR', '5.1(side)': 'FL FR FC LFE SL SR',
  '7.1': 'FL FR FC LFE BL BR SL SR', '7.1(wide)': 'FL FR FC LFE BL BR SL SR', '4.0': 'FL FR FC -', '6.1': 'FL FR FC LFE - SL SR', '7.0': 'FL FR FC BL BR SL SR', '2.1': 'FL FR LFE', quad: 'FL FR BL BR', '6.1(back)': 'FL FR FC LFE BL BR -',
};
const floats = (b: Buffer) => new Float32Array(b.buffer.slice(b.byteOffset, b.byteOffset + (b.length & ~3)));

async function check(file: string, again = false): Promise<string> {
  const film = path.join(work, 'film.mkv');
  run('ffmpeg', '-y', '-f', 'lavfi', '-i', 'color=gray:s=64x64:r=25:d=30', '-i', file, '-map', '0:v', '-map', '1:a:0', '-c:v', 'libx264', '-preset', 'ultrafast', '-g', '25', '-pix_fmt', 'yuv420p', '-c:a', 'copy', '-t', '30', '-shortest', film);
  const about = JSON.parse(run('ffprobe', '-select_streams', 'a', '-show_streams', '-of', 'json', film).toString()).streams[0];
  const data = fs.readFileSync(film);
  const read = async (from: number, to: number) => new Uint8Array(data.subarray(from, to));
  const its = floats(run(FFMPEG, '-i', film, '-map', '0:a', '-f', 'f32le', '-c:a', 'pcm_f32le', '-'));
  const frames = framesOf(await indexOf(read), 0, about.codec_name);
  // A few hundredths of a second make no film.
  if (!frames && !again) {
    const longer = path.join(work, `longer${path.extname(file)}`);
    fs.writeFileSync(longer, Buffer.concat(Array(50).fill(fs.readFileSync(file))));
    return check(longer, true);
  }
  if (!frames) return `${about.codec_name} ${about.channel_layout}, ${its.length / about.channels} samples: can’t be read`;
  const decoder = new Decoder(await decoders(wasm), frames.codec, frames.channels);
  const splice = new Splice(frames, decoder, read);
  splice.from(0);
  const out: Uint8Array[] = [];
  for (let over = false; !over; ) {
    const p = await splice.next(2);
    if (p.sound && !out.length) out.push(splice.soundStart);
    if (p.sound) out.push(p.sound);
    over = p.over;
  }
  const { rate, channels: n, bits } = decoder;
  decoder.close();
  const packed = path.join(work, 'sound.mp4');
  fs.writeFileSync(packed, Buffer.concat(out));
  const mine = floats(run('ffmpeg', '-i', packed, '-f', 'f32le', '-c:a', 'pcm_f32le', '-'));
  const m = about.channels as number;
  const names = (LAYOUTS[about.channel_layout ?? (m === 2 ? 'stereo' : '')] ?? '').split(' ');
  const what = `${about.codec_name}${about.profile ? ` (${about.profile})` : ''} ${about.channel_layout} ${rate} Hz → ${n} channels, ${bits} bits`;
  const whole = about.codec_name === 'truehd' || /DTS-HD MA/.test(about.profile);
  /** What's wrong when so many samples more are left out at the start of one of them. */
  const compared = (skip: number) => {
    const [a, b] = [Math.max(0, skip), Math.max(0, -skip)];
    const length = Math.min(mine.length / n - a, its.length / m - b) | 0;
    let wrong = 0;
    const steps = names.map((name, c) => {
      const p = PLACES[n]![name];
      if (p == null) return '';
      // In steps of 16 bits. Sound that lost nothing when it was made is the same to the last bit, other sound is rounded.
      let most = 0, many = 0, first = -1;
      for (let i = 0; i < length; i++) {
        const off = Math.abs(mine[(i + a) * n + p]! - Math.max(-1, Math.min(1, its[(i + b) * m + c]!))) * 2 ** 15;
        most = Math.max(most, off);
        if (off > (whole ? 0 : 1)) many++, first < 0 && (first = i);
      }
      // At the first sharp sound in Dolby Digital FFmpeg's command is wrong for a moment (sound.c, sound_open).
      if (many > (/ac3/.test(about.codec_name) ? 256 : 0)) wrong += many;
      return `${name} ${most.toFixed(3)}${many ? ` (${many} from ${(first / rate).toFixed(3)} s)` : ''}`;
    });
    return { wrong: names.length !== m || length < 256 ? Infinity : wrong, said: steps.filter(Boolean).join(', ') };
  };
  // A broken piece at the start is silence here and nothing there, and sound that starts before the picture is cut here.
  const more = Math.round(mine.length / n - its.length / m);
  const [best] = [0, more].map(compared).sort((a, b) => a.wrong - b.wrong);
  return `${what}, ${mine.length / n} of ${its.length / m} samples, furthest off: ${best!.said}${best!.wrong || Math.abs(more) > rate / 20 ? '  WRONG' : ''}`;
}

async function main() {
  let wrong = 0;
  for (const file of fs.readdirSync(process.argv[2]!).sort()) {
    const said = await check(path.join(process.argv[2]!, file)).catch((e: any) => `${e?.stderr?.toString().trim() || e}  WRONG`);
    if (/WRONG|can’t|too short/.test(said)) wrong++;
    console.log(`${file}: ${said}`);
  }
  fs.rmSync(work, { recursive: true, force: true });
  if (wrong) (console.log(`${wrong} wrong`), (process.exitCode = 1));
}
void main();
