// The subtitle renderer's worker (JASSUB: libass in WebAssembly), with three things added: its lines can
// come a few at a time, its lowest ones can be lifted clear of the controls, as mpv lifts them on Windows,
// and it says when no font it can get has the letters to draw. Importing JASSUB's worker starts it.
import { ASSRenderer } from 'jassub/dist/worker/worker.js';
import type { Line } from '../filmsubs';
import { liftLowest, NO_FONT } from './assLift';

/** What this file adds to the renderer the page talks to. */
export interface Added {
  /** Takes more of the track's lines, as Matroska keeps them. */
  addLines(lines: Line[]): void;
  /** Lifts the lowest lines by `to`, a part of the picture's height, over `ms`. */
  liftLines(to: number, ms: number): void;
}

const proto = ASSRenderer.prototype as ASSRenderer & Added;

proto.addLines = function (this: ASSRenderer, lines) {
  for (const { start, end, said } of lines) this._wasm.processChunk(said, Math.round(start * 1000), Math.round((end - start) * 1000));
  // One of them may be on now.
  drawAgain(this);
};

// ---------- Clear of the controls ----------

/** How far each renderer's lines are up now, and which move is the latest. */
const lifts = new WeakMap<ASSRenderer, { at: number; move: number }>();

proto.liftLines = function (this: ASSRenderer, to, ms) {
  let lift = lifts.get(this)!;
  if (!lift) {
    lifts.set(this, (lift = { at: 0, move: 0 }));
    const wasm = this._wasm;
    const render = wasm.rawRender.bind(wasm);
    wasm.rawRender = (time, again) => {
      const pieces = render(time, again);
      return pieces && lift.at ? liftLowest(pieces, this._gpurender.canvas?.height ?? 0, lift.at) : pieces;
    };
  }
  const from = lift.at;
  const move = ++lift.move;
  const began = performance.now();
  const step = () => {
    if (move !== lift.move || !this._wasm) return;
    const done = ms > 0 ? Math.min(1, (performance.now() - began) / ms) : 1;
    lift.at = from + (to - from) * (1 - (1 - done) ** 4);
    drawAgain(this);
    if (done < 1) setTimeout(step, 16);
  };
  if (from !== to) step();
};

function drawAgain(r: ASSRenderer) {
  if (r._lastDrawTime !== undefined) r._draw(r._lastDrawTime, true);
}

// ---------- No font for it ----------

/** What libass says about a character none of its fonts has. */
const NO_GLYPH = /glyph 0x([0-9a-f]+) (?:for font|not found in font)/i;
/** This many different letters missing is a language without a font, not one odd character. */
const FEW = 3;
/** The letter it names when there's no font at all, not even the stand-in. */
const ANY = '0';
/** The font that comes with Marquee (jassubUrls.ts). */
const OWN = 'liberation sans';
/** Long enough for a frame's messages to all be in. */
const SETTLE_MS = 100;

interface Fonts {
  /** Letters asked for in vain, and how many fonts there were then. */
  missing: Set<string>;
  count: number;
  /** Fonts being looked for (this computer's, in the Mac app). */
  looking: number;
  timer?: ReturnType<typeof setTimeout>;
}
const fonts = new WeakMap<ASSRenderer, Fonts>();

const log = proto._log;
proto._log = async function (this: ASSRenderer, text) {
  let f = fonts.get(this)!;
  if (!f) fonts.set(this, (f = { missing: new Set(), count: 0, looking: 0 }));
  const code = NO_GLYPH.exec(text)?.[1];
  if (code && (code === ANY || /\p{L}/u.test(String.fromCodePoint(parseInt(code, 16))))) {
    // What was missing before another font came may be in that one.
    if (f.count !== this._fontId) f.missing.clear();
    f.count = this._fontId;
    f.missing.add(code);
    f.timer ??= setTimeout(() => settle(this, f), SETTLE_MS);
  }
  f.looking++;
  try {
    // Looks for the font it names, then for the one that stands in for it.
    await log.call(this, text);
  } finally {
    f.looking--;
  }
};

function settle(r: ASSRenderer, f: Fonts) {
  f.timer = undefined;
  if (!r._wasm) return;
  if (f.looking) f.timer = setTimeout(() => settle(r, f), SETTLE_MS);
  else if (r._fontId !== f.count) {
    // More fonts are in since: if they don't have the letters either, drawing says so again.
    f.missing.clear();
    drawAgain(r);
  } else if (f.missing.has(ANY) && r._defaultFont !== OWN) {
    // The stand-in asked for isn't on this computer either. Marquee's own is always there.
    f.missing.clear();
    r.setDefaultFont(OWN);
    void r._findAvailableFont(OWN).then(() => r._wasm && drawAgain(r));
  } else if (f.missing.has(ANY) || f.missing.size >= FEW) self.postMessage(NO_FONT);
}
