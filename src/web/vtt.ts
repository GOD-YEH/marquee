// A small WebVTT reader for the web player's subtitles. Jellyfin converts every
// text subtitle format (SRT, ASS, ...) to WebVTT for us; this turns that into
// cues of plain text with bold, italic and underline kept. Nothing from the
// file is ever put into the page as HTML: the renderer builds text nodes.

export interface Span {
  text: string;
  b?: boolean;
  i?: boolean;
  u?: boolean;
}

export interface Cue {
  start: number;
  end: number;
  /** Shown at the top or in the middle of the picture rather than at the bottom (signs, or a speaker over burned-in text). */
  at?: 'top' | 'middle';
  /** Lines of styled spans. */
  lines: Span[][];
}

function time(t: string): number {
  const m = t.trim().match(/^(?:(\d+):)?(\d{1,2}):(\d{2})[.,](\d{1,3})$/);
  if (!m) return NaN;
  return (Number(m[1] || 0) * 3600) + Number(m[2]) * 60 + Number(m[3]) + Number(m[4].padEnd(3, '0')) / 1000;
}

const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', nbsp: ' ', quot: '"', apos: "'", lrm: '‎', rlm: '‏' };
const decode = (s: string) => s.replace(/&(#x?[0-9a-f]+|\w+);/gi, (all, e: string) => {
  if (e[0] === '#') {
    const n = e[1].toLowerCase() === 'x' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
    return Number.isFinite(n) && n > 0 && n < 0x110000 ? String.fromCodePoint(n) : all;
  }
  return ENTITIES[e.toLowerCase()] ?? all;
});

/** One cue line with its tags read: b, i and u kept, every other tag (c, v, lang, ruby, timestamps) dropped. `style`: what's still on from the lines before it. */
function spans(line: string, style: { b: number; i: number; u: number }): Span[] {
  const out: Span[] = [];
  const re = /<(\/?)([a-z]+|\d[^>]*)[^>]*>|([^<]+)/gi;
  let m: RegExpExecArray | null;
  while ((m = re.exec(line))) {
    if (m[3] != null) {
      const text = decode(m[3]);
      if (text) out.push({ text, b: style.b > 0 || undefined, i: style.i > 0 || undefined, u: style.u > 0 || undefined });
      continue;
    }
    const tag = m[2].toLowerCase() as 'b' | 'i' | 'u';
    if (tag === 'b' || tag === 'i' || tag === 'u') style[tag] = Math.max(0, style[tag] + (m[1] ? -1 : 1));
  }
  return out;
}

/**
 * Where a cue goes: SRT files say it with ASS's alignment tag at the start of the text ({\an8} is
 * the top), WebVTT with `line:`. Jellyfin puts `line:90%` on everything it converts, so only a line
 * in the upper part of the picture counts.
 */
function placeOf(text: string, settings: string): Cue['at'] {
  const an = /\{[^}]*\\an([1-9])/.exec(text);
  if (an) return an[1] >= '7' ? 'top' : an[1] >= '4' ? 'middle' : undefined;
  const line = /(?:^|\s)line:(-?\d+(?:\.\d+)?)(%?)/.exec(settings);
  if (!line) return undefined;
  const n = Number(line[1]);
  // Without a percent sign it counts lines of text, from the top when positive.
  return n >= 0 && n < (line[2] ? 40 : 5) ? 'top' : undefined;
}

/** The text without the ASS tags some SRT files carry ({\an8}, {\i1}, \h). */
const plain = (line: string) => line.replace(/\{\\[^}]*\}/g, '').replace(/\\h/g, ' ');

/** What one subtitle says (its lines, as SRT or WebVTT have them) as a cue, or nothing. */
export function cueOf(start: number, end: number, said: string, settings = ''): Cue | undefined {
  const style = { b: 0, i: 0, u: 0 };
  const lines = said
    .split(/\r\n?|\n/)
    .map((l) => spans(plain(l), style))
    .filter((l) => l.some((x) => x.text.trim()));
  return end > start && lines.length ? { start, end, at: placeOf(said, settings), lines } : undefined;
}

export function parseVtt(text: string): Cue[] {
  const cues: Cue[] = [];
  const blocks = text.replace(/^﻿/, '').replace(/\r\n?/g, '\n').split(/\n{2,}/);
  for (const block of blocks) {
    const lines = block.split('\n');
    const at = lines.findIndex((l) => l.includes('-->'));
    if (at < 0) continue; // header, NOTE, STYLE, REGION
    const [a, rest] = lines[at].split('-->');
    const start = time(a);
    const [until, ...settings] = (rest || '').trim().split(/\s+/);
    const end = time(until || '');
    const cue = cueOf(start, end, lines.slice(at + 1).join('\n'), settings.join(' '));
    if (cue) cues.push(cue);
  }
  return cues.sort((x, y) => x.start - y.start);
}

/** The cues showing at `t` seconds. */
export function cuesAt(cues: Cue[], t: number): Cue[] {
  const out: Cue[] = [];
  for (const c of cues) {
    if (c.start > t) break;
    if (c.end > t) out.push(c);
  }
  return out;
}

/** Where a style's or a tag's alignment number puts a line. SSA's older numbers go bottom, top, middle. */
const aligned = (n: number, old = false): Cue['at'] => {
  const row = Math.floor((n - 1) / (old ? 4 : 3));
  return row === (old ? 1 : 2) ? 'top' : row === (old ? 2 : 1) ? 'middle' : undefined;
};

/**
 * The words of an ASS/SSA file as plain cues, for when its styling can't be kept ("Styled subtitles too" on a
 * downloaded subtitle, or no font here that can draw it): each line once, without its effects, at the
 * top, in the middle or at the bottom as the file has it.
 */
export function parseAssText(text: string): Cue[] {
  const cues: Cue[] = [];
  const styles = new Map<string, Cue['at']>();
  const seen = new Set<string>();
  let section = '';
  let format: string[] = [];
  let height = 288;
  for (const raw of text.replace(/^\uFEFF/, '').split(/\r\n?|\n/)) {
    const line = raw.trim();
    if (line.startsWith('[')) {
      section = line.toLowerCase();
      format = [];
      continue;
    }
    const m = /^(\w+):\s*(.*)$/.exec(line);
    if (!m) continue;
    const kind = m[1].toLowerCase();
    if (kind === 'playresy') height = Number(m[2]) || height;
    else if (kind === 'format') format = m[2].split(',').map((f) => f.trim().toLowerCase());
    if (!format.length || (kind !== 'style' && kind !== 'dialogue')) continue;
    // The last field is the text, which may hold commas.
    const parts = m[2].split(',');
    const get = (name: string) => {
      const at = format.indexOf(name);
      return at < 0 ? '' : (at === format.length - 1 ? parts.slice(at).join(',') : (parts[at] ?? '')).trim();
    };
    if (kind === 'style') {
      styles.set(get('name'), aligned(Number(get('alignment')), section === '[v4 styles]'));
      continue;
    }
    const start = assTime(get('start'));
    const end = assTime(get('end'));
    const said = get('text');
    // Lines a karaoke script made, one for every letter.
    if (!(end > start) || get('effect').toLowerCase() === 'fx') continue;
    const body = said
      .replace(/\{[^}]*\\p[1-9][^}]*\}.*?(?=\{[^}]*\\p0|$)/g, '') // drawings
      .replace(/\{[^}]*\}/g, '')
      .replace(/\\h/g, ' ')
      .split(/\\[Nn]/)
      .map((l) => l.trim())
      .filter(Boolean)
      .map((l) => [{ text: l }]);
    if (!body.length) continue;
    // A line drawn several times over (its glow, its shadow) is still one line.
    const same = `${start} ${end} ${body.map((l) => l[0].text).join('\n')}`;
    if (seen.has(same)) continue;
    seen.add(same);
    const y = Number(/\{[^}]*\\pos\([^,)]*,\s*(-?[\d.]+)/.exec(said)?.[1] ?? NaN) / height;
    const an = /\{[^}]*\\a(n?)(\d{1,2})/.exec(said);
    const at = y >= 0 ? (y < 1 / 3 ? 'top' : y < 2 / 3 ? 'middle' : undefined) : an ? aligned(Number(an[2]), !an[1]) : styles.get(get('style').replace(/^\*/, ''));
    cues.push({ start, end, at, lines: body });
  }
  return cues.sort((x, y) => x.start - y.start);
}

/** "0:01:02.50" in seconds. */
function assTime(t: string): number {
  const m = t.match(/^(\d+):(\d{2}):(\d{2})[.,](\d{1,3})$/);
  if (!m) return NaN;
  return Number(m[1]) * 3600 + Number(m[2]) * 60 + Number(m[3]) + Number(m[4].padEnd(3, '0')) / 1000;
}
