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

/** One cue line with its tags read: b, i and u kept, every other tag (c, v, lang, ruby, timestamps) dropped. */
function spans(line: string): Span[] {
  const out: Span[] = [];
  const style = { b: 0, i: 0, u: 0 };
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
    if (!(end > start)) continue;
    const said = lines.slice(at + 1);
    const body = said.map(plain).filter((l) => l.trim() !== '').map(spans).filter((l) => l.length);
    if (body.length) cues.push({ start, end, at: placeOf(said.join('\n'), settings.join(' ')), lines: body });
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

/**
 * The text of an ASS/SSA file as plain cues, for "Use my style" on a downloaded subtitle when the
 * server can't convert it: each Dialogue line's start, end and text, with override tags dropped.
 */
export function parseAssText(text: string): Cue[] {
  const cues: Cue[] = [];
  let format: string[] = [];
  let inEvents = false;
  for (const raw of text.replace(/^\uFEFF/, '').split(/\r\n?|\n/)) {
    const line = raw.trim();
    if (line.startsWith('[')) {
      inEvents = line.toLowerCase() === '[events]';
      continue;
    }
    if (!inEvents) continue;
    if (/^format:/i.test(line)) {
      format = line.slice(7).split(',').map((f) => f.trim().toLowerCase());
      continue;
    }
    if (!/^dialogue:/i.test(line) || !format.length) continue;
    const parts = line.slice(9).split(',');
    // Text is last and may hold commas.
    const fields = [...parts.slice(0, format.length - 1), parts.slice(format.length - 1).join(',')];
    const get = (name: string) => fields[format.indexOf(name)]?.trim() ?? '';
    const start = assTime(get('start'));
    const end = assTime(get('end'));
    if (!(end > start)) continue;
    const said = get('text');
    const body = said
      .replace(/\{[^}]*\}/g, '')
      .replace(/\\h/g, ' ')
      .split(/\\[Nn]/)
      .map((l) => l.trim())
      .filter(Boolean)
      .map((l) => [{ text: l }]);
    if (body.length) cues.push({ start, end, at: placeOf(said, ''), lines: body });
  }
  return cues.sort((x, y) => x.start - y.start);
}

/** "0:01:02.50" in seconds. */
function assTime(t: string): number {
  const m = t.match(/^(\d+):(\d{2}):(\d{2})[.,](\d{1,3})$/);
  if (!m) return NaN;
  return Number(m[1]) * 3600 + Number(m[2]) * 60 + Number(m[3]) + Number(m[4].padEnd(3, '0')) / 1000;
}
