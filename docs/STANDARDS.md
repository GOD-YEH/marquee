# Marquee standards

One product, three clients: the **desktop** app (Electron + mpv, shipping today), a **web** app (first version in `src/web`) and an **Android** app (first version in `android/`). This document is the contract they share. When a client and this document disagree, fix one of them in the same change, never leave them apart.

- **Same everywhere:** tokens, shapes, wording, screen states, navigation model, player behaviour.
- **Native where it matters:** window chrome, back gesture, touch targets, menus, file pickers, media sessions. Follow the platform there, using Marquee's tokens.

Contents: [Principles](#1-principles) · [Tokens](#2-tokens) · [Shape](#3-shape) · [Components](#4-components) · [Layout](#5-layout) · [Screen states](#6-screen-states) · [Navigation and input](#7-navigation-and-input) · [Player](#8-player) · [Accessibility](#9-accessibility) · [Writing](#10-writing) · [Platforms](#11-platforms) · [Engineering](#12-engineering) · [Review checklist](#13-review-checklist)

---

## 1. Principles

1. **The artwork is the interface.** Chrome stays dark, quiet and out of the way. Colour comes from posters and backdrops; the accent is used sparingly for focus and "on" states.
2. **Never lose the user's place.** Going back returns to the same screen at the same scroll position, with the same filters.
3. **Every wait and every failure has a shape.** Loading shows a skeleton of what's coming, failure says what went wrong and offers Try Again, empty says why it's empty.
4. **Feedback for every action.** Anything that changes state (volume, watched, favourite, a setting) shows its result within 100 ms.
5. **Only what's needed.** A feature earns its place by saving the user time or confusion. No settings for things we can decide well ourselves.

## 2. Tokens

Tokens are the only source of colour, size, spacing, corners and motion. No raw hex or pixel values in components except where a token can't express it (and then with a comment saying why).

Desktop and web read them as CSS custom properties from `src/styles.css` (app) and `src/overlay/overlay.css` (player). Android defines the same names in its Compose theme (`MarqueeTheme`). 1 CSS px = 1 dp; font sizes are sp.

### 2.1 Colour (dark only)

| Token | Value | Use |
|---|---|---|
| `bg` | `#0b0c10` | App background |
| `bg-2` | `#13151b` | Artwork placeholder, sunken areas |
| `panel` | `rgba(255,255,255,.055)` | Panels, list rows |
| `panel-2` | `rgba(255,255,255,.09)` | Raised panels, hover on panels |
| `line` | `rgba(255,255,255,.09)` | Hairlines and borders |
| `surface-solid` | `#1b1d24` | Opaque menus and popovers |
| `text` | `#f3f3f5` | Titles, primary text |
| `text-2` | `#d6d8de` | Body copy: overviews, meta lines |
| `text-3` | `#c0c2c9` | Dense secondary copy: episode summaries |
| `muted` | `#a0a3ad` | Labels, inactive tabs, icons |
| `dim` | `#80848f` | Lowest-emphasis text (counts, hints) |
| `accent` | `#f6b84b` | Focus ring, "on" states, progress |
| `accent-2` | `#ff8a3d` | Gradient partner of accent only |
| `on-accent` | `#0b0c10` | Text on accent or white fills |
| `danger` | `#ff8b8b` | Errors |
| `warn` | `#ffb36b` | Warnings (e.g. mpv not found) |
| `fav` | `#ff5a6e` | Favourite hearts only |
| `focus` | = `accent` | Keyboard focus ring |

Rules: text on `bg` or `panel` must reach 4.5:1 (`dim` is the floor). The primary button is a near-white fill (`#f4f4f6`) with `on-accent` text, not the accent colour.

### 2.2 Type

System fonts only: Segoe UI Variable on Windows, San Francisco on Apple, Roboto on Android, `system-ui` on the web.

| Token | Size | Use |
|---|---|---|
| `fs-2xs` | 12 | Badges, tiny captions |
| `fs-xs` | 13 | Hints, counts, secondary labels |
| `fs-sm` | 14 | Small buttons, dense lists |
| `fs-md` | 15 | **Body (base)** |
| `fs-lg` | 17 | Panel headings, episode titles |
| `fs-xl` | 20 | Section emphasis |
| `fs-2xl` | 24 | Row headings |
| `fs-3xl` | 34 | Page titles |
| `fs-4xl` | 44 | Title-page headline (when no logo art) |

Line height 1.4 for body, 1.1–1.2 for headings. Weights: 400 body, 600 labels, 650 buttons and titles, 700+ headlines.

Player overlay has its own smaller scale because it sits over video: `fs-cap` 11.5, `fs-xs` 12.5, `fs-sm` 13 (base), `fs-md` 14, `fs-lg` 16.

### 2.3 Spacing

4 px grid: `sp-1` 4 · `sp-2` 8 · `sp-3` 12 · `sp-4` 16 · `sp-5` 20 · `sp-6` 24 · `sp-8` 32 · `sp-10` 40 · `sp-12` 48 · `sp-16` 64.
Page side padding `pad` = clamp(24, 4vw, 64). Gaps between related controls 12, between groups 24–32, between sections 48+.

### 2.4 Size

| Token | Value | Use |
|---|---|---|
| `ctl-h` | 44 | Buttons, fields, selects (one height so they line up) |
| `ctl-h-sm` | 36 | Small buttons, nav tabs, icon buttons |
| header | 64 | Top bar on every platform |
| `poster-w` | clamp(140, 11.5vw, 200) | Poster cards (2:3) |
| `land-w` | clamp(240, 19vw, 340) | Landscape cards (16:9) |

Android raises every touch target to at least 48 dp (the visible control may stay 44/36; pad the hit area).

### 2.5 Corners

| Token | Value | Use |
|---|---|---|
| `r-xs` | 6 | Badges, key caps, skeleton lines |
| `r-sm` | 10 | Artwork, notices (`radius`) |
| `r-md` | 16 | Panels, list rows |
| `r-lg` | 20 | Dialogs |
| `r-full` | 999 | Every control |
| overlay `r-panel` | 24 | Player bar, sheets, up-next card |

### 2.6 Motion

Easing `ease` = cubic-bezier(0.2, 0.7, 0.2, 1). Durations: 150 ms press, 200 ms hover and colour, 320 ms fades (overlay), 380 ms between screens (a 28 px slide with a fade: from the right going forward, from the left going back). Changing tab only fades, 320 ms, since tabs sit side by side rather than one deeper than the other (a screen's tab is the one §7 Tabs lights). The tab bar's highlight glides to the chosen tab in 320 ms. Pressed buttons scale to 0.97. Skeleton shimmer 1.6 s. With reduced motion on: no transforms, no auto-advancing hero, no shimmer movement.

Opening and closing the player:

- **Web and Mac:** the player fades in over 320 ms while growing from 96 % (only the fade in the Mac app, whose controls are drawn natively and don't scale with the page). Closing fades it out in 240 ms; the controls go at once, since the video has already stopped.
- **Android:** the player fades in over 320 ms while growing from 94 % (380 ms) over the app, in the orientation the phone is held in, and turns to landscape once it's in, so it's never drawn sideways. Closing first dips the player to black (200 ms) and turns the screen upright behind it, then fades it away in 240 ms. The player runs in the app's own task, so these animations are the app's, not the system's task switch.

### 2.7 Logo

The logo is an "M" built like a theatre marquee letter: an amber face (`accent` to `accent-2`) in a darker rim, lit bulbs along its strokes, and a warm glow, on a near-black tile. The glowing dot in the header is one of those bulbs.

| File | Use |
|---|---|
| `docs/logo.svg` | The source: README, desktop and web icons |
| `web/public/favicon.svg` | The same without bulbs or glow, which are lost at 16–32 px |
| `android/.../drawable/ic_launcher_{background,foreground,monochrome}.xml` | Android's adaptive icon. A vector drawable can't blur, so the glow is a radial gradient. The M fits the 66 dp safe zone. Monochrome is for themed icons. |
| `build/icon.png`, `web/public/icon.png` | Made by `npm run icons` from `docs/logo.svg`; never edit them by hand |

Change the logo in all of these at once, and run `npm run icons` after editing `docs/logo.svg`.

## 3. Shape

- **Anything you press or type in is a capsule** (`r-full`): buttons, fields, selects, chips, tabs, search box, icon buttons (which become circles).
- **Anything that holds content is a rounded rectangle**, rounder as it gets bigger: artwork `r-sm`, panels `r-md`, dialogs `r-lg`.
- **Nested corners follow the gap between them.** This applies where a shape sits in a corner of its container with the same gap on both sides. Change only the inner radius r; keep layout, colours, strokes and sizes.
  - R is the container's outer radius and B is the inner shape's radius on its own.
  - d is the distance between the two outer edges along a straight side. With an inside stroke, d = stroke width + padding; if you measured the total, count the stroke once.
  - d ≤ 0.5R: r = R − d, so the two arcs share a centre.
  - 0.5R < d ≤ 1.25R: r = 0.5R.
  - 1.25R < d < 2R: r moves linearly from 0.5R to B.
  - d ≥ 2R: r = B.
  - r is never more than half the inner shape's short side. Capsules keep their capsule shape, and corners with uneven gaps keep their own shape.
  - A focus ring drawn just outside a control is the outer shape: its radius is the control's radius plus the gap.
  - Example: a thumbnail inside a 10 px panel with 8 px padding has d = 8, so r = 0.5R = 5. Android has this as `nestedRadius()` in `android/core`.

## 4. Components

Each exists once per client and is reused, never restyled locally.

| Component | Standard |
|---|---|
| Button | `primary` (white fill, the one main action per view), `glass` (secondary), `round` (icon-only, circle), `link` (text only). Sizes 44 and `sm` 36. Disabled = 50% opacity, not clickable. |
| Field / select | 44 high, capsule, 20 px side padding (select 40 px right for its arrow), text `fs-md`. Hover lightens, focus shows the accent ring, disabled dims. A field with a leading icon (the search field: 18, `muted`) has 16 px before the icon and 12 between icon and text. The search field is an ordinary field, up to 640 wide, under the page title "Search". |
| Chip / toggle chip | Capsule, `aria-pressed` for on/off. |
| Switch | For settings that apply immediately. Label beside it, clickable. |
| Icon button | 36 circle, `muted` icon, white on hover/active. Always has a label (tooltip + accessible name). |
| Tab bar | Phones only (compact layout): a glass pill (the player dock's glass) floating 8 above the bottom edge and its inset, 16 from the sides, up to 520 wide, 64 high. Each place is an icon (22) over its name (11, medium); the current one is white and semibold on a lighter pill (`tabActive`) 4 inside the bar, so the two pills are concentric. That pill is one shape that glides to the chosen tab (§2.6) rather than one per tab. The rest are `muted`. It steps aside while the keyboard is open (Android) and under the player. Lists, toasts and notes leave room for it. |
| Play in a circle | The triangle's centre of mass sits on the circle's centre, which puts its outline slightly right of centre and makes it look centred. That offset is drawn into the icon itself (`PlayIcon` in `src/components/Icons.tsx`, `ic_play.xml` on Android), so never nudge it again with padding or margins. |
| Card | Poster 2:3 or landscape 16:9, `r-sm` artwork, title + one meta line. Play button shows on hover and focus. Watched tick and progress bar on the art. Opens with click/Enter/Space; actions menu on right-click / Shift+F10 / long-press. |
| Row | Heading + horizontal scroller with arrow buttons on hover/focus (desktop/web) or swipe (Android). |
| Panel | `panel` fill, `line` border, `r-md`. Settings rows are a two-column grid: 180 px label, value. |
| Menu | `surface-solid`, `r-md`, items 36 high with icon. Keyboard: arrows, Home/End, Esc closes and returns focus. Clamped inside the window. An item that removes something (Remove Download, Cancel Download) comes last, after a separator, in the `danger` colour. One shell (`components/Menu.tsx` on desktop and web) is shared by every menu. |
| Toast | Bottom centre, capsule. Info 3.5 s, error 7 s. `role=status` (info) / `alert` (error). |
| Error box | Title ("Couldn't load …"), detail line, Try Again button. `role=alert`. |
| Skeleton | Grey shapes matching the real layout (cards, rows, title header, episode rows). Hidden from screen readers. |
| Empty state | Centred: a round badge (72, 6 % white, hairline edge) holding the screen's icon (28, `muted`), a short title (`fs-lg`, semibold), then one or two sentences in `muted` (`fs-md`, at most 320 wide) saying why it's empty and what goes there, and the action that fixes it if there is one (a small glass button: Clear Filters, Browse Libraries). Inside a section (a season with no episodes, a person with nothing in your library) it has no badge and less space around it. |

## 5. Layout

- **Header:** 64 high, fixed, translucent over content. Back button keeps its slot even when hidden, so tabs never shift. Leaves room for system window buttons (macOS left, Windows/Linux right, 64 px tall caption buttons).
- **Pages:** `pad` side padding, content starts below the header. Title pages use a full-bleed backdrop with the header text bottom-left, max 760 px wide.
- **Grids:** library grid fills columns at `poster-w`; rows scroll horizontally.
- **Breakpoints:** desktop min window 960×600. Web adds a compact layout under 720 px wide (the places move to the tab bar, cards size from the viewport). Android phone = compact layout; tablet = desktop layout.
- **Header on a phone:** Back, the brand (dot and name) and Settings only; the tab bar has the rest.

## 6. Screen states

Every screen and every async section implements all four:

| State | Must show |
|---|---|
| Loading (first time) | Skeleton of the final layout. A spinner only for actions under a second or inside a button. |
| Loaded | The content. |
| Empty | Icon, title, why it's empty + the fixing action (§4 Empty state). |
| Error | Error box with Try Again. A failure is never shown as "No results". |

Plus:
- **Background refresh** (after playback ends, after watched/favourite changes) updates in place. If it fails, keep what's on screen; don't swap content for an error.
- **Offline server:** keep the session, show errors per section, and retry loading libraries on a backoff (5 s doubling to 60 s) so the app recovers without a restart. Where there are downloads (Android, Mac, Windows), Home shows a note in place of its error: "You're offline" or "Can't reach your server", a sentence saying downloads play as usual, Go to Downloads (with the count) and Try Again. A downloaded title's page opens from its saved details.
- **Session expired (401):** go to sign-in with the server and user already filled in.

## 7. Navigation and input

- **Stack navigation.** Opening a screen pushes; back pops. Re-opening the current screen scrolls to top instead of pushing a duplicate. The last 5 screens stay alive with scroll position. Library sort/filter is remembered per library.
- **Back:** Esc / Backspace (desktop, web; not while typing), browser back (web), system back gesture (Android). Esc in a filled field clears focus first, doesn't navigate.
- **Tabs (phones).** The tab bar holds the places: Home, Libraries, Search, Favorites and, on Android, Downloads. Choosing one opens it over Home (so Back from it returns Home, or on the web to the page before, as browser back does). Choosing the tab you're in goes back to its first page, or scrolls that to the top. A screen belongs to the nearest tab page at or under it, and that tab is lit. Libraries is a page of library tiles (the same tiles as Home's Libraries row, as many 240-wide columns as fit). Wide layouts have no tab bar and keep the header tabs.
- **Shortcuts (desktop/web):** Ctrl/⌘ F search, Ctrl/⌘ , settings, Enter open, Shift+F10 or right-click actions. Show them in Settings › App Keys and in tooltips.
- **Window title** follows the page: "Title · Marquee" (desktop and web document title).
- **Focus:** every interactive element is reachable by keyboard and shows a 2 px `focus` outline with 2 px offset on `:focus-visible` only. On Android TV (later), focus is the primary input and the same ring applies.
- **Actions menu items, in order:** Play/Resume · Play from Start · Open · Go to Show (episodes) · — · Mark Watched/Unwatched · Add to/Remove from Favorites · — · Download / Cancel Download / Remove Download (where the app downloads). Failures report through a toast.

## 8. Player

Same controls and behaviour on every client; only the engine differs (mpv on desktop, HTML5 video + hls.js on web, Media3 ExoPlayer on Android).

- **Controls hide** after 2.8 s without input while playing; always visible while paused.
- **Bar:** mute + volume · previous chapter, −10 s, play/pause, +10 s, next · settings, subtitles, fill/fit, fullscreen · timeline with elapsed and remaining time and scrub thumbnails.
- **Dock:** the bar is a glass panel floating at the bottom centre, buttons in three groups (sound · transport · tools) over a thin timeline: a 4 px track (6 px while dragging) at 26 % white, the loaded part at 18 %, played in white, chapter ticks, and a 12 px knob that grows 1.2× while dragging; times at 72 % white. Desktop and web: `clamp(480px, 38vw, 600px)` wide. Android: up to 720 dp; on a phone held upright it spans the screen less the margins and the groups sit in one row. The title and Close sit at the top whenever the controls show, over a shade.
- **Subtitles clear the dock:** while the controls show, subtitles move up above the dock and drop back when the controls hide. Skip Intro and Up Next sit at the bottom right, raised above the dock while the controls show (on Android, lined up with the dock's right end).
- **Subtitles at the same time and place never overlap:** lines that would land in the same spot (two languages from one file, for example) are stacked into one block, the larger text on top.
- **On-screen feedback** for every change: seek amount, volume %, mute, subtitle delay, track changes.
- **Keys:** Space play/pause · ←/→ 10 s (Shift 1 min) · ↑/↓ volume 5 · M mute · A audio · S subtitles · Z/X subtitle delay ∓0.1 s · Enter skip intro / play next · N next episode · F or double-click fullscreen · I stats · Esc exit fullscreen then stop · Q stop. Mouse wheel changes volume one step per notch (2%), trackpad deltas accumulated.
- **Touch (Android, web on touch):** tap toggles controls, double-tap left/right seeks 10 s (middle: fullscreen), horizontal drag scrubs, vertical drag on the right edge changes volume, on the left brightness (Android only). Web has tap and double-tap so far; drag to scrub is still to do (the timeline itself can be dragged).
- **Skip Intro** and **Up Next** prompts when segment data exists. Per-show audio and subtitle choices are remembered and reused for the show's other episodes.
- **Progress** reports to Jellyfin on start, every 10 s, pause, seek and stop, so resume points match across clients.
- **Media session:** system media keys, lock-screen / notification controls (Android), Media Session API (web).
- **Settings panel:** one label and one control per row, with no explanation line under a narrow label: it has no room beside its control and runs under it. A row's explanation shows on hover (the row's `title`), and what upscaling and the picture mode are doing is in Statistics. Only wide rows (label across the panel) keep a line under the label. On Android the audio and picture sheet uses the panels' glass as it looks with nothing blurred behind (tint, a sheen from the top, a hairline edge), runs down behind the navigation bar, and the player's controls step aside while it's open.
- **Picture modes** (Standard, Vivid, Cinema): one setting with the same maths in every player, applied to the gamma-encoded picture. Standard leaves it alone. Vivid takes the colour to linear light (gamma 2.2), keeps its luminance (BT.709 weights) and moves it 1.4 times further from grey, but never past the edge of the output's colour range, so the strongest colours keep their hue instead of clipping. Cinema re-encodes for gamma 2.4 instead of 2.2 (`e^(2.4/2.2)`), so mid grey 128 becomes 120 while black and white stay put. HDR and Dolby Vision are always shown as they are. Where each lives: the web and Mac player draws through the upscaler's canvas (`src/web/upscaler.ts`; a plain scaling pass when there's nothing to upscale), in a Display P3 canvas for Vivid so wide-colour screens get colours past sRGB, as Infuse does; Windows runs `resources/mpv/shaders/marquee-colour.glsl` on mpv's MAIN hook, its `mq_mode` sent with the glass shader's options; Android builds a 33³ lookup table from `core/PictureMode.kt` (unit-tested) and applies it with Media3's `SingleColorLut`. ExoPlayer can only take video effects if it had them before it first played, so the Android player is rebuilt (same position, tracks and volume) when a mode is turned on mid-video, and rebuilt without them for Standard or HDR at the next video.

## 9. Accessibility

- Contrast: text 4.5:1 minimum, large text and icons 3:1.
- Every icon-only control has an accessible name; toggles expose pressed state; menus use menu roles.
- Focus order follows reading order; no keyboard traps; menus return focus on close.
- Respect reduced motion (§2.6) and system font scaling on Android (layouts must survive 1.3× text).
- Captions/subtitles always reachable within two actions from playback.

## 10. Writing

- **Buttons and tabs: Title Case**, verb first, three words or fewer: Play, Resume, Try Again, Sign Out, Clear Filters, Add to Favorites.
- **Everything else: sentence case**, plain words, no jargon, no exclamation marks.
- **Errors:** what failed in one short sentence ("Couldn't load the episodes."), then the detail, then Try Again. Never blame the user. Never show a stack trace.
- **Empty states:** a short title saying what's missing ("No downloads yet"), then a sentence on what goes there or how to fix it ("Download movies and episodes from their pages to watch them without a connection.").
- **No emoji, and no symbol characters standing in for icons** (★, ✓, ♥): draw them from the icon set. Keyboard symbols in key hints (⌘, ←) are fine.
- **Counts:** "1 item", "24 items". Seasons: "1 Season", "3 Seasons".
- **No developer instructions in release builds** (e.g. no "run npm …").

## 11. Platforms

### Desktop (shipping)
Electron 45, React 18, TypeScript, Vite. On Windows mpv plays everything directly and the player UI is a transparent overlay window (tied to mpv's through Windows APIs); on the Mac the web version's in-page player plays (below). Custom title bar (macOS traffic lights at 20,25; Windows/Linux caption overlay 64 high). Window remembers position, size and maximised state. Release builds have no reload or devtools shortcuts; macOS has App, File, Edit, View and Window menus.

- **Mac player controls on macOS 26 and later** (`electron/macControls.ts`, `electron/macGlass.ts`): the real Liquid Glass (NSGlassEffectView) sits in the main window over the video, and the controls are drawn in a transparent child window above it, the same size as the main window's content and moved with it. They can't share one window: since Electron 35 a window draws all its web pages into one layer at the bottom, so a native view anywhere in the window lands above every page. The controls window takes the keyboard but hands "main window" back to the video window (`makeMainWindow`), so the traffic lights keep their colour; its top 40 px let clicks through (`setIgnoreMouseEvents` with `forward`) to the traffic lights and the drag strip below. Menu commands that act on "the window" (Close Window, Minimize, Zoom, Toggle Full Screen) go to the main window when the controls are in front. Anything that touches the controls window checks it still exists: quitting closes it before the page stops sending.

- **Downloads** follow Android's rules where they can. The main process downloads (`electron/downloads.ts`), so it carries on while the page changes: titles the server lets the account download (`CanDownload`, never `IsRemote` sources), the original file from `/Items/{id}/Download`, one at a time, into `<name>.part` and picked up from it with an HTTP range. A download that can't reach the server tries six times (5 s, doubling; 60 s without a byte counts as a try) before it shows Try Again, and waits without trying while the computer is offline. Before starting, the title plus what's still to come plus 500 MB must fit on the folder's drive. Each title has its own folder, named as a media library would name it ("Show - S1 E2 - Episode", "Movie (Year)", made safe for Windows), holding the video, its text subtitles (`subtitle-<index>.srt|ass`; the Mac also saves embedded text subtitles, which its player can't read from the file) and a landscape image. Removing a download deletes only the files Marquee made. The list is `downloads.json` in the app's data folder; each account sees only its own. Pure rules (names, which subtitles, lines, sorting, next episode, newer place wins) are in `electron/downloadRules.ts`, shared with the page.
- **Download folder:** Settings > Downloads, default `Marquee` in the system's Movies (Mac) or Videos (Windows) folder. Change Folder… checks the new folder can be written to. Titles already downloaded stay where they are.
- **Playing a download:** files reach the page through the `marquee-media://` scheme (with ranges, so seeking works). Windows gives mpv the file's path and adds the saved subtitle files; the Mac's in-page player plays the file and falls back to the server's stream if the browser engine can't open it, and offline it plays the main audio track (another one needs the server). Where you stop is kept with the download and sent as on Android (newer place wins). The next episode comes from the downloads when the server can't be reached.
- **UI:** the same as Android's: the round Download button with its ring beside Play, Download Season, Download in a card's menu, the Downloads page (from the header's download icon; a tab on a narrow layout) with art, a watched bar, one status line and an actions menu (Resume / Play, Play from Start, Try Again, Open, Show in Finder or Explorer, then Remove Download or Cancel Download). `HAS_DOWNLOADS` (`src/downloads.ts`) hides all of it where there's no downloader.

### Web (first version)
- Reuses the desktop renderer (`src/`) with a web shell in `src/web` and `web/index.html`; `IS_WEB` (`src/platform.ts`) is the only switch inside shared code. `src/web/bridge.ts` replaces `window.marquee`: preferences, per-show track choices and volume in localStorage, the Jellyfin session in **sessionStorage** (gone when the tab closes; never localStorage). A browser `<video>` can't send headers, so on the web direct-play, thumbnail and font addresses carry the token as `ApiKey` (never `api_key`, which Jellyfin 12 refuses). In the Mac app the main process adds the Authorization header to the page's requests to the server instead, so its addresses carry no token.
- **Playback** (`src/web/player.ts`): asks Jellyfin's PlaybackInfo with a device profile built from what the browser says it can decode. Direct play when it can, otherwise the server's HLS transcode played with hls.js (Safari: native HLS); if direct play fails it retries once as a transcode. Switching audio, or turning on a picture subtitle (PGS, VobSub), restarts the stream at the same moment; text subtitles are fetched as WebVTT and drawn by the page with the player's subtitle style. The overlay UI is reused; the glass blur uses CSS `backdrop-filter`. On macOS 26 and later the Mac app puts the player's controls in their own view over the page (`electron/macControls.ts`) with the system's Liquid Glass (`NSGlassEffectView`, `electron/macGlass.ts`) behind each `[data-glass]` rect, so the glass is real and refracts the playing video; never imitate Liquid Glass in CSS. Controls get clear glass, slightly dimmed; panels of text are marked `data-glass="panel"` and get frosted glass, lightly dimmed (clear glass lets subtitles collide with their text; a heavy tint makes them a dark box). macOS drops the window buttons' position the first time the window comes back from the Dock, so the app sets it again whenever the window is shown, restored or leaves fullscreen. The in-page player upscales with AMD FSR 1 in WebGL 2 (`src/web/upscaler.ts`) when the picture is shown larger than the video, except for HDR. Without it (older macOS) the player keeps the frosted look. The Mac player lays out like a Mac player: the window shaped to the picture, the window buttons in their usual corner while a video plays, the title centred on their line, and Close below them. Volume tops out at 100 %, and settings a browser can't do (audio delay, gamma, aspect override, deband, deinterlace, styled-subtitle override) are hidden through `OverlayState.unsupported`.
- **Routing:** each screen has a URL (`/library/:id`, `/item/:id`, `/search?q=`, `/settings`), browser back = app back, deep links work.
- No window chrome: header has no traffic-light/caption padding.
- Must work in current Chrome, Edge, Firefox and Safari; compact layout under 720 px.
- **No downloads:** a browser can't save files into a folder the person chooses or play them with no connection, so the web version has no Download buttons or Downloads page.

### Android (first version)
- **Kotlin + Jetpack Compose, Media3 ExoPlayer.** Audio the phone can't decode (TrueHD, DTS on most phones) is converted by the server; the FFmpeg audio extension isn't bundled yet. Material 3 components themed entirely with Marquee tokens — dark, capsule controls, no Material colour roles left at defaults.
- Same screens and states; bottom-sheet actions menu on long-press; system back; edge-to-edge with insets; 48 dp targets.
- Player follows §8 including touch gestures, picture-in-picture, background audio off by default, media notification.
- **Subtitles:** ASS and SSA are drawn by libass (`io.github.peerless2012:ass-media`, the binding Jellyfin's Android TV app uses) in an overlay over the video, with the file's own fonts, colours and positions, using the fonts attached to an MKV and the phone's fonts for other scripts. Media3's own SSA parser ignores vertical margins, so two lines meant to sit apart land on top of each other; never fall back to it for styled subtitles. Other text subtitles are drawn by Media3, through `StackingRenderersFactory` (`player/Subtitles.kt`), which joins cues at the same spot into one block.
- **Updates:** copies installed from the APK update themselves from GitHub releases, the same steps and words as the Windows app: check, download in the background (on Wi-Fi only; on mobile data, ask), a note at the bottom once it's ready (Update · Not now), and an Updates row with Check for Updates and Release Notes in Settings > About. A release's APK must be named `Marquee-Android-<version>.apk`, signed with Marquee's key, under the tag `v<version>` that matches the app's `versionName`; the release workflow refuses anything else. Debug builds and copies from Google Play never update themselves.
- **Release builds** are signed with Marquee's key, which never goes in the repo (`android/README.md`), and shrunk with R8. A baseline profile (`app/src/main/baseline-prof.txt`) and `androidx.profileinstaller` have the app compiled ahead of time on install, so scrolling is smooth from the first launch. Debug builds are much slower and aren't what people get.
- **Downloads:** movies and episodes the server lets the account download (`CanDownload`) have a round Download button beside Play (a progress ring while it comes down, a tick once it's on the phone; both open Downloads), Download Season on a season, and Download in a card's actions sheet. Marquee fetches the original file itself (`/Items/{id}/Download`), one at a time, in a `dataSync` foreground service with its own notification (progress, then "Downloaded"), and picks up from the partial file with an HTTP range. Never Android's DownloadManager: from Android 17 it can't reach a server on the home network. Downloads wait for an unmetered network unless Settings > Downloads allows mobile data, and a download that can't reach the server tries six times (5 s, doubling) before it shows Try Again. External subtitles (text ones; picture ones are skipped) and a landscape image are saved beside the video. Before starting, the title plus what's still to come plus 200 MB must fit. Each account sees only its own downloads. Downloads (a tab on wide layouts, on the tab bar on a phone) lists them with art, a watched bar and one status line, and each has an actions sheet: Resume / Play, Play from Start, Try Again, Open, Remove Download (danger colour).
- **Offline:** API GETs go through their own OkHttp cache (30 MB); when the server can't be reached, the last saved reply is used and `Connection.offline` is set, so screens show what they showed last time and Home says so with a way to Downloads. When the network comes back, screens reload. Sign-out clears the cache. A downloaded title always plays from the phone; where it was left is kept on the phone and sent to the server once it answers. If the server has a newer place for it (`LastPlayedDate` after the phone's), the phone takes the server's.
- Jellyfin direct play where ExoPlayer supports it, transcoding otherwise.
- Phone first; tablet uses the wide layout; Android TV is a later, separate pass (D-pad focus).

## 12. Engineering

- TypeScript strict on desktop and web; Kotlin with explicit nullability on Android.
- **Before every push:** `npm run typecheck`, `npx vite build`, `node scripts/build-electron.mjs` and `npm run web:build` pass (Android: `./gradlew lint test assembleDebug`).
- **CI:** GitHub Actions runs these checks on pull requests and on pushes to main: `.github/workflows/ci.yml` for desktop and web, `.github/workflows/android.yml` for changes under `android/`.
- The desktop page's content security policy (`vite.config.ts`) names Marquee's own schemes (`marquee-thumbs:`, `marquee-media:`) wherever they're used: `*` doesn't cover a custom scheme, and a missing one fails quietly ("Failed to fetch", or a video that won't load).
- No raw colours or sizes outside token files. New async UI ships with its loading, empty and error states.
- One shared API layer per client for Jellyfin; error objects carry `status` so 401 can route to sign-in.
- **Signing requests:** only the ways Jellyfin 12 accepts. The `Authorization: MediaBrowser Client=…, Device=…, DeviceId=…, Version=…, Token=…` header everywhere a header can be sent (API calls, downloads, hls.js, mpv's `http-header-fields`, OkHttp on Android); `ApiKey=` in an address only where nothing can send a header (a web `<video>` or `<img>`). Never `X-Emby-Token`, `X-Emby-Authorization`, `X-MediaBrowser-Token`, `api_key`, the `Emby` scheme or the `/emby/` path prefix: Jellyfin 12 refuses them. The fake server (`scripts/mock-jellyfin.mjs`) refuses them too, and logs `refused old sign-in method` when something tries; `MOCK_LEGACY_AUTH=1` lets them through, as an older server does.
- **Device profiles** say which kinds of HDR each codec may be sent as they are (`VideoRangeType`), after Jellyfin's own web app: SDR everywhere; HDR10, HDR10+ and HLG where the screen or player shows them; Dolby Vision with an HDR10, HLG or SDR base layer, which plays as that layer; Dolby Vision profile 5 (`DOVI`, no base layer, green and purple without a Dolby Vision decoder) and profile 7 only where a decoder takes them. Android adds each codec's largest picture and whether it decodes 10-bit, from `MediaCodecInfo`, so the server converts what the phone's decoders can't take instead of sending it and failing.
- **Third-party binaries are pinned:** the Windows mpv build in `scripts/fetch-mpv.mjs` has a fixed release and SHA-256, and the script refuses a file that doesn't match. Moving to a newer build is a change of its own (`node scripts/fetch-mpv.mjs --latest` prints the next values), tested on Windows.
- Secrets: the access token is encrypted at rest (Electron `safeStorage`'s async calls, Android `EncryptedSharedPreferences`/Keystore). Never log tokens.
- Branches: work on a feature branch, open a pull request into main, no force-pushes to shared branches. Pull request descriptions start with Before / After.

## 13. Review checklist

Copy into a pull request when it touches UI:

- [ ] Uses tokens only (colour, type, spacing, corners, motion)
- [ ] Controls are capsules; containers are rounded rectangles; nested corners follow the gap rule in §3
- [ ] Loading, empty and error states present; refresh failures keep content
- [ ] Back returns to the same place
- [ ] Keyboard reachable, visible focus, accessible names (touch targets ≥ 48 dp on Android)
- [ ] Reduced motion respected
- [ ] Wording follows §10
- [ ] Checked on each platform it affects (macOS and Windows title bars for desktop)
