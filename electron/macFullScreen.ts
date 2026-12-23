// macOS: into full screen and out of it in one movement, with the live picture in it. By itself macOS fades a picture of
// the window into one of the full screen and stretches both on the way, so a film doubles and bends.
//
// AppKit asks a window's delegate whether it would rather do this itself, and then says when to start and how long there
// is. Electron's delegate doesn't answer, so the answers are added to its class (objc.ts), before the first window is
// made. The rest stays as on every Mac: a space of its own, the menu bar, the green button, Mission Control.
//
// A video is the same picture in both sizes, so it's scaled: the window gets the screen's size, macOS still shows it as
// small as it was, and then lets that grow. On the way back it shrinks, and only then the window follows. The page is
// drawn once, however busy the Mac is. Everything else is laid out anew as the window gets its size step by step.
//
// A window has its new size at once, and the page in it a moment later: until then it would show in a corner of the
// larger window, as small as before, or cut off by the smaller one. So the screen stays as it is until the page has been
// drawn (unseen), and AppKit waits for that too, which is why toggleFullScreen: is answered here as well.
import { screen, systemPreferences, type BrowserWindow, type Rectangle } from 'electron';
import { along, between, halt, restingBounds } from './glide';
import { boolBytes, doubleBytes, longBytes, nsWindow, objc, ptrBytes, rectBytes, same, type NSRect, type Ptr } from './objc';
import { shownAs, type Shown } from './place';

/** NSWindowStyleMaskFullScreen */
const FULL_SCREEN = 1 << 14;
/** How much of AppKit's time a picture shrinks for: the page is drawn in its smaller size after it. */
const MOVES = 0.85;
/** What the movement is called among a layer's animations. */
const KEY = 'marquee';
/** What NSWindow does for toggleFullScreen:, by the name it has here. */
const TOGGLE = 'marqueeToggleFullScreen:';
/** The longest AppKit may take to start once it has been asked. */
const ASKED_MS = 3000;
/** The longest AppKit waits for the page, which may be busy, or gone. */
const DRAWN_MS = 400;
/** A frame, and a little: the screen may be in the middle of one as it's told to hold still. */
const HELD_MS = 25;

const all = new Set<MacFullScreen>();
const of = (window: Ptr) => [...all].find((m) => same(m.window, window));
const calm = () => systemPreferences.getAnimationSettings().prefersReducedMotion;

let answering = false;
/** The windows made from here on answer AppKit: it may look at what one answers only as it's made. */
export function moveIntoFullScreen() {
  const r = objc();
  if (answering || !r) return;
  answering = true;
  const say = (className: string, name: string, types: string, fn: (self: Ptr, ...args: any[]) => unknown) =>
    r.answer(className, name, types, (self: Ptr, _name: Ptr, ...args: any[]) => {
      try {
        return fn(self, ...args) ?? null;
      } catch (e) {
        console.error('Full screen:', e);
        return null;
      }
    });
  const delegate = 'ElectronNSWindowDelegate';
  say(delegate, 'customWindowsToEnterFullScreenForWindow:onScreen:', '@@:@@', (_d, w) => of(w)?.enters());
  say(delegate, 'window:startCustomAnimationToEnterFullScreenOnScreen:withDuration:', 'v@:@@d', (_d, w, on, s) => of(w)?.enter(on, s * 1000));
  say(delegate, 'customWindowsToExitFullScreenForWindow:', '@@:@', (_d, w) => of(w)?.leaves());
  say(delegate, 'window:startCustomAnimationToExitFullScreenWithDuration:', 'v@:@d', (_d, w, s) => of(w)?.leave(s * 1000));
  // The button in the player, the green one, the menu and the keys all come this way.
  const window = 'ElectronNSWindow';
  if (!r.keep(window, TOGGLE, 'NSWindow', 'toggleFullScreen:', 'v@:@')) return;
  say(window, 'toggleFullScreen:', 'v@:@', (w) => {
    const go = () => r.later(w, TOGGLE, ptrBytes(null));
    const asked = async () => {
      const m = of(w);
      if (!m || (await m.asked())) go();
    };
    setImmediate(() =>
      asked().catch((e) => {
        console.error('Full screen:', e);
        go();
      }),
    );
  });
}

export class MacFullScreen {
  readonly window: Ptr;
  /** Where the window was before, and how round its corners were. */
  private before: Rectangle | null = null;
  private corner = 0;
  /** Asked for, and AppKit not told yet. */
  private waiting = false;
  /** AppKit is told, and it's not there yet. */
  private moving = false;
  /** It has the screen's size already, and is still shown as it was. */
  private ready: Look | null = null;
  /** The page was told where it goes, and not yet that it's there. */
  private told = false;
  private stop: () => void = () => undefined;
  /** What's left to do once it's there, and what does it by then. */
  private last: (() => void) | null = null;
  private timer?: NodeJS.Timeout;

  constructor(
    private win: BrowserWindow,
    private tell: {
      /** The shape of the video's picture that the window has now, or 0. */
      picture: () => number;
      /** Where the window belongs once it's back, from where it was. */
      landing: (before: Rectangle) => Rectangle;
      /** It's asked for: what lies over the picture goes first, and this comes true once it has. */
      aside: () => Promise<unknown> | undefined;
      /** It's on its way, and will be there; null once the movement is over. `drawn` comes true when the page has been drawn for it already. */
      going: (to: Rectangle | null, drawn?: Promise<unknown>) => void;
    },
  ) {
    this.window = nsWindow(win);
    all.add(this);
    win.on('closed', () => {
      this.finish();
      all.delete(this);
    });
    // AppKit may be there a little before the picture is.
    win.on('enter-full-screen', () => this.there(300));
    win.on('leave-full-screen', () => this.there());
    systemPreferences.subscribeLocalNotification('NSWindowDidFailToEnterFullScreenNotification', () => {
      if (this.last && this.before) this.last = this.undoes(this.before);
      this.there();
    });
    systemPreferences.subscribeLocalNotification('NSWindowDidFailToExitFullScreenNotification', () => this.there());
  }

  /** The view that has all of the window in it, its frame too. */
  private get frame() {
    const r = objc()!;
    return r.id(r.id(this.window, r.sel('contentView')), r.sel('superview'));
  }
  private get layer() {
    const r = objc()!;
    return r.id(this.frame, r.sel('layer'));
  }

  /** Someone wants the window in full screen, or out of it. AppKit hears of it when this comes true. */
  async asked(): Promise<boolean> {
    // Again, before AppKit has begun.
    if (this.waiting || this.ready) return false;
    this.waiting = true;
    try {
      await this.tell.aside();
      return this.win.isDestroyed() ? false : await this.grown();
    } finally {
      this.waiting = false;
    }
  }

  /** Gives the window the screen's size, still shown as it is, if that's how it goes there. */
  private async grown(): Promise<boolean> {
    const r = objc()!;
    if (this.moving || calm() || r.long(this.window, r.sel('styleMask')) & FULL_SCREEN) return true;
    const on = r.id(this.window, r.sel('screen'));
    if (!on) return true;
    this.starts();
    const frame = room(on);
    const to = flipped(frame);
    const look = this.small(this.win.getBounds(), to);
    if (!look) return true;
    const drawn = this.unseen(to.width, ...this.moves(true), this.shows(look, look, ASKED_MS), this.larger(true), this.sized(frame));
    this.goes(to, drawn);
    this.ready = look;
    // Should AppKit not want to after all, it's as it was.
    this.last = this.undoes(this.before!);
    this.timer = setTimeout(() => this.there(), ASKED_MS);
    await drawn;
    return this.ready === look;
  }

  /**
   * Makes these calls in one go, and has the screen show nothing of it before the page has been drawn `width` wide. They
   * wait for the frame the screen is at: made during it they'd still get into that one, and it's the one that stays.
   */
  private unseen(width: number, ...calls: Call[]): Promise<unknown> {
    const r = objc()!;
    const drawn = this.drawn(width);
    r.hold();
    r.together(calls, HELD_MS);
    return drawn.finally(() => r.release());
  }

  /**
   * Whether the window may be larger than what the menu bar and the Dock leave free. It has to be on its way both into
   * full screen and out of it: AppKit looks at its size again, after a click on the green button for example.
   */
  private larger(yes: boolean): Call {
    return [this.window, 'setEnableLargerThanScreen:', boolBytes(yes)];
  }

  /** Comes when the page has been drawn that wide, or after a while. */
  private drawn(width: number) {
    const page = this.win.webContents;
    const seen = page.executeJavaScript(`new Promise((done) => {
      const after = (frames) => (frames ? requestAnimationFrame(() => after(frames - 1)) : done());
      const look = () => (Math.abs(innerWidth - ${width / page.getZoomFactor()}) < 2 ? after(3) : requestAnimationFrame(look));
      look();
    })`);
    return Promise.race([seen.catch(() => undefined), new Promise((done) => setTimeout(done, DRAWN_MS))]);
  }

  /** The windows that move by themselves: this one, or none when less movement was asked for. */
  private mine() {
    const r = objc()!;
    return calm() ? null : r.list([this.window]);
  }

  private starts() {
    const r = objc()!;
    this.finish();
    this.moving = true;
    this.before = restingBounds(this.win);
    this.corner = r.has(this.frame, '_cornerRadius') ? r.double(this.frame, r.sel('_cornerRadius')) : 10;
    halt(this.win);
  }

  enters() {
    if (!this.ready) this.starts();
    return this.mine();
  }

  leaves() {
    this.finish();
    this.moving = true;
    return this.before && this.mine();
  }

  enter(on: Ptr, ms: number) {
    const r = objc()!;
    const frame = room(on);
    const to = flipped(frame);
    const look = this.ready;
    this.ready = null;
    clearTimeout(this.timer);
    this.goes(to);
    if (!look) return this.step(to, ms);
    this.last = () => r.together([...this.moves(false), this.sized(frame), this.larger(false)]);
    r.later(...this.shows(look, wholly(to), ms));
    setTimeout(() => this.arrived(), ms);
  }

  leave(ms: number) {
    const r = objc()!;
    const from = this.win.getBounds();
    const to = this.tell.landing(this.before!);
    const look = this.small(to, from);
    this.goes(to);
    // Its corners and its shadow are back at once, not at the end.
    const windowed: Call = [this.window, 'setStyleMask:', longBytes(r.long(this.window, r.sel('styleMask')) & ~FULL_SCREEN)];
    if (!look) {
      r.later(...windowed);
      return this.step(to, ms);
    }
    // The window takes its place under the picture, in one go with the page's drawing for it.
    this.last = () => void this.unseen(to.width, ...this.moves(false), this.sized(flipped(to)), this.larger(false));
    r.together([...this.moves(true), windowed, this.larger(true), this.shows(wholly(from), look, ms * MOVES)]);
    this.finishIn(ms * MOVES);
  }

  private goes(to: Rectangle, drawn?: Promise<unknown>) {
    this.told = true;
    this.tell.going(to, drawn);
  }
  private arrived() {
    if (this.told && !this.win.isDestroyed()) this.tell.going(null);
    this.told = false;
  }

  /** AppKit is there, or gave up. */
  private there(ms = 0) {
    this.moving = false;
    if (ms) this.finishIn(ms);
    else this.finish();
    this.arrived();
  }
  private finishIn(ms: number) {
    clearTimeout(this.timer);
    this.timer = setTimeout(() => this.finish(), ms);
  }
  private finish() {
    this.stop();
    clearTimeout(this.timer);
    const { last } = this;
    this.last = null;
    this.ready = null;
    if (!this.win.isDestroyed()) last?.();
  }

  private undoes(before: Rectangle) {
    return () => void this.unseen(before.width, ...this.moves(false), this.sized(flipped(before)), this.larger(false));
  }

  private sized(frame: NSRect): Call {
    return [this.window, 'setFrame:display:', rectBytes(frame), boolBytes(true)];
  }

  /** The full-screen page shown as in a window at `frame`, if it has a video's picture to go by. */
  private small(frame: Rectangle, full: Rectangle): Look | null {
    const ratio = this.tell.picture();
    const shown = ratio ? shownAs(frame, full, ratio) : null;
    return shown && { ...shown, corner: this.corner / shown.scale };
  }

  /**
   * While the picture moves there's nothing of the window but that: around it is what's behind the window, not its own
   * black, and its buttons, which would be scaled too, are away. Afterwards it's a window like any other.
   */
  private moves(on: boolean): Call[] {
    const r = objc()!;
    const colour = on ? r.id(r.cls('NSColor'), r.sel('clearColor')) : r.rgba(r.cls('NSColor'), r.sel('colorWithSRGBRed:green:blue:alpha:'), 11 / 255, 12 / 255, 16 / 255, 1);
    const calls: Call[] = [[this.window, 'setBackgroundColor:', ptrBytes(colour)]];
    const close = r.nth(this.window, r.sel('standardWindowButton:'), 0);
    const bar = close && r.id(r.id(close, r.sel('superview')), r.sel('superview'));
    if (bar) calls.push([bar, 'setAlphaValue:', doubleBytes(on ? 0 : 1)]);
    if (!on) calls.push([this.layer, 'removeAnimationForKey:', ptrBytes(r.string(KEY))]);
    return calls;
  }

  /** Has macOS show the window as `from` and take it to `to`, where it stays. The window itself doesn't change. */
  private shows(from: Look, to: Look, ms: number): Call {
    const r = objc()!;
    const curve = settles(ms);
    const ks = Array.from({ length: 61 }, (_, i) => curve(i / 60));
    const mix = (a: number, b: number, k: number) => a + (b - a) * k;
    const timed = (a: Ptr) => {
      r.setDouble(a, r.sel('setDuration:'), ms / 1000);
      r.setObj(a, r.sel('setFillMode:'), r.string('both'));
      return a;
    };
    const values = (path: string, at: (k: number) => Ptr) => {
      const a = r.with1(r.cls('CAKeyframeAnimation'), r.sel('animationWithKeyPath:'), r.string(path));
      r.setObj(a, r.sel('setValues:'), r.list(ks.map(at)));
      return timed(a);
    };
    const group = timed(r.id(r.cls('CAAnimationGroup'), r.sel('animation')));
    const [a, b] = [from.clip, to.clip];
    r.setObj(
      group,
      r.sel('setAnimations:'),
      r.list([
        values('bounds', (k) => r.rectangle({ x: mix(a.x, b.x, k), y: mix(a.y, b.y, k), w: mix(a.width, b.width, k), h: mix(a.height, b.height, k) })),
        values('position', (k) => r.point(mix(from.at.x, to.at.x, k), mix(from.at.y, to.at.y, k))),
        values('transform.scale', (k) => r.number(mix(from.scale, to.scale, k))),
        values('cornerRadius', (k) => r.number(mix(from.corner, to.corner, k))),
      ]),
    );
    r.setBool(group, r.sel('setRemovedOnCompletion:'), false);
    return [this.layer, 'addAnimation:forKey:', ptrBytes(group), ptrBytes(r.string(KEY))];
  }

  /** Gives the window its size in full screen, or out of it, step by step. */
  private step(to: Rectangle, ms: number) {
    const r = objc()!;
    this.stop();
    const from = this.win.getBounds();
    const curve = settles(ms);
    // A busy Mac may not have made all of its steps by then.
    this.last = () => put(to);
    const put = (at: Rectangle) => r.later(this.window, 'setFrame:display:', rectBytes(flipped(at)), boolBytes(true));
    this.stop = along(ms, screen.getDisplayMatching(to).displayFrequency, (k) => (this.win.isDestroyed() ? this.stop() : put(between(from, to, curve(k)))));
  }
}

type Call = [obj: Ptr, name: string, ...args: Buffer[]];
type Look = Shown & { corner: number };

/** A window's place in full screen on an NSScreen: beside a MacBook's camera there's no room for one. */
function room(on: Ptr): NSRect {
  const r = objc()!;
  const frame = r.rect(on, r.sel('frame'));
  return { ...frame, h: frame.h - r.insets(on, r.sel('safeAreaInsets')).top };
}

/** All of a page as big as `full`, as it is. */
const wholly = (full: Rectangle): Look => ({ clip: { x: 0, y: 0, width: full.width, height: full.height }, scale: 1, at: { x: 0, y: 0 }, corner: 0 });

/** Electron counts y down from the top of the main screen, AppKit up from its bottom. */
function flipped(r: NSRect): Rectangle;
function flipped(r: Rectangle): NSRect;
function flipped(r: any): any {
  const { height } = screen.getPrimaryDisplay().bounds;
  return 'w' in r ? { x: r.x, y: height - r.y - r.h, width: r.w, height: r.h } : { x: r.x, y: height - r.y - r.height, w: r.width, h: r.height };
}

/** --ease-screen of src/motion.css, for `ms`: a spring with a response of 0.48 s that never passes its mark. */
function settles(ms: number) {
  const at = (t: number) => 1 - (1 + (t * 2 * Math.PI) / 480) * Math.exp((-t * 2 * Math.PI) / 480);
  return (k: number) => at(k * ms) / at(ms);
}
