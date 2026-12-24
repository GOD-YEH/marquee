// macOS: into full screen and out of it in one movement, with the live picture in it. By itself macOS fades a picture of
// the window into one of the full screen and stretches both on the way, so a film doubles and bends.
//
// AppKit asks a window's delegate whether it would rather do this itself, and then says when to start and how long there
// is. Electron's delegate doesn't answer, so the answers are added to its class (objc.ts), before the first window is
// made. The rest stays as on every Mac: a space of its own, the menu bar, the green button, Mission Control.
//
// The window gets the screen's size, macOS still shows it as small as it was, and then lets that grow. On the way back it
// shrinks, and only then the window follows. So its edges move evenly, however busy the Mac is.
//
// A video is the same picture in both sizes: the page is drawn once, and scaled. Any other page is laid out anew on the
// way, for one size after the other (follows). Chromium gives it the window's size, but goes by the page's own view, so
// that gets another. A larger page is there before the edge that uncovers it, a smaller one after the edge that covers
// it, so there's never an empty strip beside it. Where the page takes too long for that, it's laid out once, for the whole
// screen, before anything moves.
//
// A window has its new size at once, and the page in it a moment later: until then it would show in a corner of the
// larger window, as small as before, or cut off by the smaller one. So the screen stays as it is until the page has been
// drawn (unseen), and AppKit waits for that too, which is why toggleFullScreen: is answered here as well.
import { screen, systemPreferences, type BrowserWindow, type Rectangle } from 'electron';
import { along, between, halt, restingBounds } from './glide';
import { SCREEN_RESPONSE, T_SCREEN } from './motion';
import { boolBytes, doubleBytes, longBytes, nsWindow, objc, ptrBytes, rectBytes, same, type NSRect, type Ptr } from './objc';
import { cornerOf, shownAs, type Shown } from './place';

/** NSWindowStyleMaskFullScreen */
const FULL_SCREEN = 1 << 14;
/** How much of AppKit's time a picture may shrink for: the page is drawn in its smaller size after it. */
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
/** The frame a page is on the screen by, counted from the one it's laid out in. On a slow Mac these take long, too. */
const SHOWN = 2;
/** And one to spare. A strip beside a page that's too small shows; what's cut off from one that's too large doesn't. */
const SPARE = 1;
/** The page is as large as the screen so long before the window's edges are there, so a Mac that stalls on the last bit of their way still shows no strip. */
const EARLY_MS = 100;
/** A page that takes longer than this for a new size can't keep up with an edge that moves: milliseconds. */
const SLOW_MS = 100;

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
  /** How long this page may take, from being given a size to being on the screen in it: milliseconds. */
  private takes = 0;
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

  /** Gives the window the screen's size, still shown as it is. */
  private async grown(): Promise<boolean> {
    const r = objc()!;
    if (this.moving || calm() || r.long(this.window, r.sel('styleMask')) & FULL_SCREEN) return true;
    const on = r.id(this.window, r.sel('screen'));
    if (!on) return true;
    this.starts();
    const frame = room(on);
    const to = flipped(frame);
    const from = this.win.getBounds();
    const look = this.small(from, to);
    const page = look.page ?? to;
    const drawn = this.unseen(page.width, ...this.moves(true, look), this.shows(look, look, ASKED_MS), this.larger(true), this.sized(frame), ...this.paged(page, to));
    this.goes(to, drawn);
    this.ready = look;
    // Should AppKit not want to after all, it's as it was.
    this.last = this.undoes(this.before!);
    this.timer = setTimeout(() => this.there(), ASKED_MS);
    // It has had two sizes by then, the window's and its own again: that's as long as one takes when it comes at a bad moment.
    this.takes = await drawn;
    if (look.page && this.takes > SLOW_MS && this.ready === look) {
      look.page = undefined;
      await this.unseen(to.width, ...this.paged(to, to));
    }
    return this.ready === look;
  }

  /**
   * Makes these calls in one go, and has the screen show nothing of it before the page has been drawn `width` wide. They
   * wait for the frame the screen is at: made during it they'd still get into that one, and it's the one that stays.
   */
  private unseen(width: number, ...calls: Call[]): Promise<number> {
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

  /** Comes when the page has been drawn that wide, or after a while, and says how long it took from the window's change to the screen. */
  private async drawn(width: number): Promise<number> {
    await new Promise<void>((done) => {
      const changed = () => {
        clearTimeout(late);
        this.win.off('resize', changed);
        done();
      };
      const late = setTimeout(changed, HELD_MS * 2);
      this.win.on('resize', changed);
    });
    if (this.win.isDestroyed()) return DRAWN_MS;
    const from = Date.now();
    const page = this.win.webContents;
    // It may have another size first, for a moment. A frame more, to be sure, and longer where all of it took longer.
    const seen: Promise<number> = page.executeJavaScript(`new Promise((done) => {
      let shown = 0, frames = 0;
      const look = () => {
        if (Math.abs(innerWidth - ${width / page.getZoomFactor()}) >= 2) frames = 0;
        else if (frames++ === ${SHOWN}) shown = Date.now();
        frames > ${SHOWN + 1} && Date.now() - shown >= (shown - ${from}) / 4 ? done(shown) : requestAnimationFrame(look);
      };
      requestAnimationFrame(look);
    })`);
    return Promise.race([seen.then((shown) => shown - from).catch(() => DRAWN_MS), new Promise<number>((done) => setTimeout(done, DRAWN_MS, DRAWN_MS))]);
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
    this.last = () => r.together([...this.moves(false), ...this.paged(to, to), this.sized(frame), this.larger(false)]);
    // The edges set off once the page is ahead of them, and are there before AppKit is.
    const wait = look?.page ? Math.min(this.takes + (SPARE * 1000) / hz(to), ms / 2) : 0;
    const there = Math.min(wait + T_SCREEN, ms);
    setTimeout(() => this.arrived(), there);
    // AppKit took so long to start that it's as it was: it just gets its size.
    if (!look) return this.finish();
    r.later(...this.shows(look, wholly(to), there, wait));
    if (look.page) this.follows(look.page, to, to, there - wait - EARLY_MS);
  }

  leave(ms: number) {
    const r = objc()!;
    const from = this.win.getBounds();
    const to = this.tell.landing(this.before!);
    const look = this.small(to, from);
    this.goes(to);
    // Its corners and its shadow are back at once, not at the end.
    const windowed: Call = [this.window, 'setStyleMask:', longBytes(r.long(this.window, r.sel('styleMask')) & ~FULL_SCREEN)];
    // The window takes its place under the picture, in one go with the page's drawing for it.
    this.last = () => void this.unseen(to.width, ...this.moves(false), this.sized(flipped(to)), this.larger(false));
    const there = Math.min(T_SCREEN, ms * MOVES);
    r.together([...this.moves(true, look), windowed, this.larger(true), this.shows(wholly(from), look, there)]);
    // The page comes after the edges, which macOS may be late with.
    if (look.page) this.follows(from, look.page, from, there, (-SPARE * 1000) / hz(from));
    this.finishIn(there);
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

  /** The full-screen window shown as one at `frame`: by its video's picture, or as the corner that a page has to itself. */
  private small(frame: Rectangle, full: Rectangle): Look {
    const ratio = this.tell.picture();
    const scaled = ratio ? shownAs(frame, full, ratio) : null;
    const shown = scaled ?? cornerOf(frame, full);
    return { ...shown, corner: this.corner / shown.scale, page: scaled || this.takes > SLOW_MS ? undefined : frame };
  }

  /** The page's own size, in the upper left corner of a window as large as `full`. */
  private paged({ width, height }: Rectangle, full: Rectangle): Call[] {
    const r = objc()!;
    const view = r.inside(r.id(this.window, r.sel('contentView')), 'WebContentsViewCocoa');
    return view ? [[view, 'setFrame:', rectBytes({ x: 0, y: full.height - height, w: width, h: height })]] : [];
  }

  /** The page is laid out for each size that a window has between two places, in one that's as large as `full`: so long before, or after. */
  private follows(from: Rectangle, to: Rectangle, full: Rectangle, ms: number, before = 0) {
    const r = objc()!;
    const curve = settles(ms);
    this.stop();
    this.stop = along(ms, hz(full), (k) => {
      for (const call of this.paged(between(from, to, curve(Math.min(1, Math.max(0, k + before / ms)))), full)) r.later(...call);
    });
  }

  /**
   * While it moves there's nothing of the window but what's shown of it: around that is what's behind the window, not its
   * own black, and its buttons are away if they'd be scaled too. Afterwards it's a window like any other.
   */
  private moves(on: boolean, look?: Look): Call[] {
    const r = objc()!;
    const colour = on ? r.id(r.cls('NSColor'), r.sel('clearColor')) : r.rgba(r.cls('NSColor'), r.sel('colorWithSRGBRed:green:blue:alpha:'), 11 / 255, 12 / 255, 16 / 255, 1);
    const calls: Call[] = [[this.window, 'setBackgroundColor:', ptrBytes(colour)]];
    const close = r.nth(this.window, r.sel('standardWindowButton:'), 0);
    const bar = close && r.id(r.id(close, r.sel('superview')), r.sel('superview'));
    if (bar) calls.push([bar, 'setAlphaValue:', doubleBytes(look && look.scale !== 1 ? 0 : 1)]);
    if (!on) calls.push([this.layer, 'removeAnimationForKey:', ptrBytes(r.string(KEY))]);
    return calls;
  }

  /** Has macOS show the window as `from` and take it to `to`, where it stays. It sets off after `wait`. The window itself doesn't change. */
  private shows(from: Look, to: Look, ms: number, wait = 0): Call {
    const r = objc()!;
    const curve = settles(ms - wait);
    const ks = Array.from({ length: 61 }, (_, i) => curve(Math.max(0, (i / 60) * ms - wait) / (ms - wait)));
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
}

type Call = [obj: Ptr, name: string, ...args: Buffer[]];
/** `page`: it's laid out anew on the way, and there for a window at this place. Otherwise it's as large as the screen all the time. */
type Look = Shown & { corner: number; page?: Rectangle };

/** How many pictures a second the screen shows that `r` is on. */
const hz = (r: Rectangle) => screen.getDisplayMatching(r).displayFrequency || 60;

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

/** --ease-screen of src/motion.css, for `ms`: a spring that never passes its mark. */
function settles(ms: number) {
  const at = (t: number) => 1 - (1 + (t * 2 * Math.PI) / SCREEN_RESPONSE) * Math.exp((-t * 2 * Math.PI) / SCREEN_RESPONSE);
  return (k: number) => at(k * ms) / at(ms);
}
