# Marquee standards

One product on four platforms: the **Windows** app (Electron with mpv), the **Mac** app (Electron with the web version's player), the **web** version (`src/web`) and the **Android** app (`android/`). This document is the contract they share. When a client and this document disagree, fix one of them in the same change, never leave them apart.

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
| `fill` · `fill-2` · `fill-3` | white at 7 · 12 · 20 % | Things you press: fields and chips · glass buttons and the chosen tab · glass buttons under the pointer or a finger |
| `float` | `rgba(30,32,40,.94)` | What floats over the page: menus, sheets, toasts, notes (with `shadow-float`) |
| `surface-solid` | `#1b1d24` | A select's own list of options |
| `text` | `#f3f3f5` | Titles, primary text |
| `text-2` | `#d6d8de` | Body copy: overviews, meta lines |
| `text-3` | `#c0c2c9` | Dense secondary copy: episode summaries |
| `muted` | `#a0a3ad` | Labels, inactive tabs, icons |
| `dim` | `#80848f` | Lowest-emphasis text (counts, hints) |
| `accent` | `#f6b84b` | Focus ring, "on" states, progress |
| `accent-2` | `#ff8a3d` | Gradient partner of accent only |
| `accent-soft` · `accent-line` | accent at 14 · 55 % | Around and on the edge of the field you're typing in; behind a notice, and a key waiting for its new press |
| `on-accent` | `#0b0c10` | Text on accent or white fills |
| `danger` | `#ff8b8b` | Errors |
| `warn` | `#ffb36b` | Warnings (e.g. mpv not found) |
| `fav` | `#ff5a6e` | Favourite hearts only |
| `focus` | = `accent` | Keyboard focus ring |

`bg-rgb` (`11, 12, 16`) is `bg` for shades over artwork: `rgba(var(--bg-rgb), .6)`.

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

Phones: page titles are 28, a title page's headline 30.

Player overlay has its own smaller scale because it sits over video: `fs-cap` 11.5, `fs-xs` 12.5, `fs-sm` 13 (base), `fs-md` 14, `fs-lg` 16.

**The phone's own text size** (Android, up to 200 %) applies everywhere. What holds words grows with them: `textScale()` says by how much (the room under a card, a mark in a line of text). The tab bar's five names shrink together rather than being cut, and the player's words stop at 150 %, past which they'd cover the picture.

### 2.3 Spacing

4 px grid: `sp-1` 4 · `sp-2` 8 · `sp-3` 12 · `sp-4` 16 · `sp-5` 20 · `sp-6` 24 · `sp-8` 32 · `sp-10` 40 · `sp-12` 48 · `sp-16` 64.
Page side padding `pad` = clamp(24, 4vw, 64). Gaps between related controls 12, between groups 24–32, between sections 48+.

### 2.4 Size

| Token | Value | Use |
|---|---|---|
| `ctl-h` | 44 | Buttons, fields, selects (one height so they line up) |
| `ctl-h-sm` | 36 | Small buttons, nav tabs, icon buttons |
| `nav-h` | 64, phones 56 | Top bar on every platform |
| `tabbar-h` | 64 | The phone's tab bar; `page-end` is the room it takes at the end of a page |
| `hero-h` | the greater of min(460, 100vh) and min(82vh, 56vw); phones max(420, min(72vh, 150vw)) | Home's picks |
| `card-meta-h` | 48 | The name and the line under a card's picture. The long lists count on it. |
| `poster-w` | clamp(140, 11.5vw, 200), phones clamp(100, 27vw, 150) | Poster cards (2:3) |
| `land-w` | clamp(240, 19vw, 340), phones clamp(220, 72vw, 300) | Landscape cards (16:9) |

Android raises every touch target to at least 48 dp (the visible control may stay 44/36; pad the hit area). On the web a phone's header buttons, menu items and player buttons are 44 or more.

### 2.5 Corners

| Token | Value | Use |
|---|---|---|
| `r-xs` | 6 | Badges, key caps, skeleton lines |
| `r-sm` | 10 | Artwork, notices (`radius`) |
| `r-md` | 16 | Panels, menus, error boxes, list rows |
| `r-lg` | 20 | Dialogs, a phone's action sheet |
| `r-full` | 999 | Every control |
| overlay `r-panel` | 24 | Player bar, sheets, up-next card |

### 2.6 Motion

Everything that moves uses these lengths and curves, and nothing else: `src/motion.css` on desktop and web (the player's controls too), `MqMotion` in `ui/theme/Tokens.kt` on Android.

| Token | Value | Use |
|---|---|---|
| `t-press` | 100 ms | A press giving way; the old screen going |
| `t-fast` | 160 ms | Hover and colour; small things leaving (menus, toasts, notes) |
| `t-base` | 240 ms | Menus, sheets and notes arriving; the new screen fading in; the player's controls |
| `t-slow` | 380 ms | Screens, artwork, one thing turning into another |
| `t-gap` | 60 ms | How long the next screen lets the last one go first |
| `ease-out` | (0.16, 1, 0.3, 1) | Arriving: quick off the mark, then settling |
| `ease-in` | (0.5, 0, 0.9, 0.4) | Leaving |
| `ease-move` | (0.3, 0, 0.1, 1) | Going from place to place on screen |
| `spring` | response 0.34 s, 3 % past the mark and back (500 ms) | What you press, flick or choose: highlights, switches, icons |

- **Leaving is shorter than arriving:** what's going shouldn't hold anything up.
- **Words never cross words.** One screen's or tab's words are gone (100 ms) before the next one's can be read (60 ms later). Two texts fading through each other are a blur.
- **A press gives way:** buttons go to 97 % in 100 ms and spring back.
- **A highlight that marks a choice is one shape that glides to it** (header and tab bar, seasons, segmented controls, the player's tabs), never one per choice: `Glide` in `src/motion.tsx`, `Modifier.glides` in `ui/Motion.kt`.
- **What turns up after its screen** (a row, a cast list) rises 12 px while it fades in over 380 ms (`useArrive`, `Modifier.arriving`). What came with the screen comes with it.
- **What's waiting for its replacement** (another filter, another season) dims to 40 % and stays where it is, rather than turning into grey shapes.
- **A spinner** shows only once the wait has lasted 300 ms.
- **Slow movements** (Home's picture, the artwork while a video opens) are drawn about 20 times a second on Android and count only the time they're on screen (`drift()`), so an idle page costs next to nothing.

**Between screens** (`src/transition.ts` with the browser's view transitions, `ui/ScreenMotion.kt`):

- *Opening something:* the old screen fades out in 100 ms while it slides 28 px left; the new one comes from 28 px right, 60 ms later: fading in over 240 ms, sliding for 380 ms. Going back is the mirror image. The header, the tab bar, toasts and the update note stay where they are.
- *Another tab:* the same fades without the slide, since tabs sit side by side rather than one deeper than the other.
- *Opening a title from its artwork* carries the artwork along: the card's picture grows into the title page's (380 ms, `ease-move`, corners included), the wide picture fades in over it, and the page's words rise into place 100 ms later. Going back, it returns to its card. This needs at least 30 % of the picture in view, so nothing flies in from nowhere; otherwise it's an ordinary step.
- *Android's back gesture:* while it's held, the page follows the finger (56 px over the whole gesture, away from the edge it started at) and fades, and the one before shows from halfway. Artwork that was carried goes back towards its card under the finger. Navigation Compose has its own look for a held gesture, so ours is passed as `predictivePopEnterTransition` and `predictivePopExitTransition`.

**Home's picks** stay 9 s each. The next picture fades in over 900 ms and settles from 106 % the whole time it's up; its words follow a line at a time. The time waits while the pointer, a finger or the keyboard is on the picks, when they're out of sight, and under the player.

**Opening and closing the player:**

- *Web and Mac:* it fades in over 380 ms while growing from 96 %, with the title's artwork already in it; the video's first picture fades into that. The Mac app only fades, because its glass is drawn by the system and can't follow the page. Closing fades it out in 240 ms; the controls go at once, since the video has already stopped.
- *Android:* it fades in over 240 ms while growing from 96 % (380 ms), in the orientation the phone is held in, and turns once it's in. Closing fades it away in 240 ms while it shrinks to 98 %; a phone that has to turn back goes to black first (200 ms) and turns behind that. The player runs in the app's own task, so these are the app's animations, not the system's task switch.

**Where the glass is drawn by the system (Mac) or by mpv (Windows)** it can't follow a movement frame for frame, so the player's controls only fade there. On the web and Android they rise into place too.

**Reduced motion:** nothing slides, grows, springs, glides or shimmers, and the picks don't change by themselves. Things fade where they are, screens included, and artwork isn't carried.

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

Each exists once per client and is reused, never restyled locally. On desktop and web they're in `src/components` and `src/styles.css`, on Android in `ui/components`.

| Component | Standard |
|---|---|
| Button | `primary` (white fill, the one main action per view), `glass` (secondary), `round` (icon-only, circle), `link` (text only). Sizes 44 and `sm` 36. Disabled = 50% opacity, not clickable. Busy = a spinner where the label was, at the same width. |
| Field / select | 44 high, capsule, 20 px side padding (select 40 px right for its arrow), text `fs-md`. Hover lightens, focus shows an `accent-line` edge with an `accent-soft` ring around it, disabled dims. A field with a leading icon (the search field: 18, `muted`) has 16 px before the icon and 12 between icon and text. The search field is an ordinary field, up to 640 wide, under the page title "Search". A password field has Show Password at its end. |
| Title-page pickers | Version, Audio and Subtitles are selects as wide as what's chosen, never cut ("English · TrueHD Atmos 7.1"). On a phone there's one to a line with its name inside, at the start. |
| Chip / toggle chip | Capsule, `aria-pressed` for on/off. |
| Segmented control | One lit pill that glides to the choice (§2.6). |
| Switch | For settings that apply immediately. 42 × 24, the knob leans the way it's about to go. Label beside it, clickable. |
| Icon button | 36 circle (44 on a phone), `muted` icon, white on hover/active. Always has a label (tooltip + accessible name). |
| Tab bar | Phones only (compact layout): a glass pill floating 8 above the bottom edge and its inset, 16 from the sides, up to 520 wide, 64 high. Each place is an icon (22) over its name (`fs-2xs`, medium); the current one is white and semibold on a lighter pill 4 inside the bar, so the two pills are concentric. That pill is one shape that glides to the chosen tab (§2.6). The rest are `muted`. It steps aside while the keyboard is open (Android) and under the player. Lists, toasts and notes leave room for it. On Android it blurs what's behind it from Android 12 on (`Modifier.glassSheen`, `barTint`), and is nearly solid before that. |
| Season tabs | Text tabs 36 high in a row that scrolls, the chosen one on `fill-2`, a tick on a season that's been watched. |
| Play in a circle | The triangle's centre of mass sits on the circle's centre, which puts its outline slightly right of centre and makes it look centred. That offset is drawn into the icon itself (`PlayIcon` in `src/components/Icons.tsx`, `ic_play.xml` on Android), so never nudge it again with padding or margins. |
| Card | Poster 2:3 or landscape 16:9, `r-sm` artwork, title + one meta line in `card-meta-h`. Until the picture is here, a soft version of it (its BlurHash) fills the frame; the picture fades in over that. Opens with click/Enter/Space; actions menu on right-click / Shift+F10 / a long press (450 ms). With a mouse, Play shows on hover and focus; on a touch screen there's no Play on a card, it's on the title's page and in the menu. In Continue Watching, which holds the next episodes too (one card for each show), a card plays when it's clicked or tapped. |
| Marks on a card | A tick when watched, or the number of episodes left on a show; a progress line. The line, "12m left" and Resume follow one rule: a title is in progress when it was left after its first 30 s and before its last 10 s (`carryOn`). |
| Row | Heading (`fs-xl`) + horizontal scroller. With a mouse, a 44 round arrow shows at a side that has more, in the page's margin, level with the middle of the pictures. |
| Alphabet | Down the side of a list sorted by title, from 80 titles on. Click a letter or drag along them; the list goes where you rest or let go, and a large round letter shows beside your finger. The letter of the top row is lit. Typing a letter goes there too. |
| Panel | `panel` fill, `line` border, `r-md`. Settings rows are a two-column grid: 180 px label, value. On a phone the label goes above its value. |
| Menu | `float`, `r-md`, items 36 high with icon, growing from where it was asked for. Keyboard: arrows, Home/End, Esc closes and returns focus. Clamped inside the window. On a phone it's a sheet at the bottom with the title it's for, over a dimmed page (`r-lg`, items 50 high). An item that removes something (Remove Download, Cancel Download) comes last, after a separator, in the `danger` colour. One shell (`components/Menu.tsx` on desktop and web, `Sheet.kt` on Android) is shared by every menu. |
| Toast | Bottom centre, `float`, radius 22: a capsule on one line, still round on several. Info 3.5 s, error 7 s, gone at a click. One with something to do about it (Try Again) has a button and a cross, and waits for an answer. `role=status` (info) / `alert` (error). |
| Update note | Bottom right (above the tab bar on a phone): a sentence, Not Now, and Restart to Update (Windows) or Update (Android), busy while Android takes the update. It isn't shown in Settings, where About says the same, nor over the player. |
| Error box | `r-md`. Title ("Couldn’t load …"), detail line, Try Again button. `role=alert`. |
| Skeleton | Grey shapes matching the real layout (cards, rows, title header, episode rows). Hidden from screen readers. |
| Empty state | Centred: a round badge (72, 6 % white, hairline edge) holding the screen's icon (28, `muted`), a short title (`fs-lg`, semibold), then one or two sentences in `muted` (`fs-md`, at most 320 wide) saying why it's empty and what goes there, and the action that fixes it if there is one (a small glass button: Clear Filters, Browse Libraries). Inside a section (a season with no episodes, a person with nothing in your library) it has no badge and less space around it. |
| Scroll bars | Where they float over the page (a Mac with a trackpad, phones) they're the system's own. Where they take room (Windows, Linux, a Mac with a mouse) they're 10 px wide with a handle of at least 48 px, `fill-3`, and `muted` under the pointer (`src/scrollbars.ts`). Their place is kept on every page (`scrollbar-gutter: stable`), so nothing shifts when a page gets longer; the in-page player takes it over while it covers the page. |

## 5. Layout

- **Header:** `nav-h` high, fixed. Clear over artwork (with a shade), glass once the page has scrolled under it. Home and each library on the left; icons for Downloads (desktop), Favorites, Search and Settings on the right. On an Android tablet Downloads is a tab, there once something has been downloaded. The Back button sits in the page's margin, so the logo lines up with what's under it, and keeps its place when there's nowhere to go back to (greyed in the Mac app, as in the Finder). It leaves room for the system's window buttons: 92 px on the left on macOS, 150 px on the right on Windows and Linux.
- **Pages:** `pad` side padding, content starts below the header. Title pages use a full-bleed backdrop with the header text bottom-left, max 760 px wide; the picture dims as the page scrolls over it. In a low window (480 px or less, a phone held sideways) the words move up under the header, so Play is in sight without scrolling.
- **Grids:** library grid fills columns at `poster-w`; rows scroll horizontally. A library is one list as long as it really is: only the rows near the window are in the page, and what comes into view is asked for in pages of 60.
- **Settings** is one column up to 760 wide, two from a 1200 px window on.
- **Breakpoints:** desktop min window 960×600. Under 720 px wide (web and Android phones) the compact layout applies: the places move to the tab bar, cards size from the viewport. A tablet has the desktop layout.
- **Header on a phone:** on a tab's own page the brand (dot and name) and Settings; further in, Back and the page's name, which shows once its own heading has gone under the header.
- **Nothing is ever wider than the window.** Long names wrap or end in "…"; a page that scrolls sideways is a bug.

## 6. Screen states

Every screen and every async section implements all four:

| State | Must show |
|---|---|
| Loading (first time) | Skeleton of the final layout. A spinner only for actions under a second or inside a button. |
| Loaded | The content. |
| Empty | Icon, title, why it's empty + the fixing action (§4 Empty state). |
| Error | Error box with Try Again. A failure is never shown as "No results". |

Plus:

- **What's known already shows at once.** Home and the libraries open with what they showed last time and are brought up to date in place (`src/kept.ts`; Android's saved replies). A title page opens with what the card it came from already knew. The rest arrives (§2.6).
- **Watched, favorite and progress** are kept in one place per app (`src/titles.ts`, core `Titles`): a change shows everywhere at once, before the server has answered, and goes back with an error toast if the server refuses.
- **Background refresh** (after playback ends, after 10 minutes away from Marquee, when the server is back) updates in place. If it fails, keep what's on screen; don't swap content for an error.
- **The server can't be reached:** keep the session, show errors per section, and recover without anyone pressing anything. A request or a picture that can't get through is the sign. Marquee then asks the server again by itself after a quarter of the time it has been away, at least 5 s and at most 30 s, only while it's on screen; at once when there's a network again, when it's looked at again, or when any other request gets through. A server that drops out again within 5 minutes of coming back is given longer each time (5 s, doubling, up to 5 minutes). Once it answers, everything on screen is brought up to date and what had failed is tried again. (`src/reach.ts` and `useViews` in `src/App.tsx`; `Connection` in `data/Offline.kt` and `ui/AppState.kt`.)
- **Where there are downloads** (Android, Mac, Windows), Home shows a note in place of its error: "You’re offline" or "Can’t reach your server", a sentence saying downloads play as usual, Go to Downloads (with the count) and Try Again. A downloaded title's page opens from its saved details.
- **What the server said, in words:** "The server ran into a problem (error 500)." rather than a bare number (`httpMessage`), and never a stack trace or an address.
- **Session expired (401):** go to sign-in with the server and user already filled in.

## 7. Navigation and input

- **Stack navigation.** Opening a screen pushes; back pops. Re-opening the current screen scrolls to top instead of pushing a duplicate. The last 5 screens stay alive with scroll position. Library sort/filter is remembered per library.
- **Places** are Home, a library, Libraries, Search, Favorites, Downloads and Settings; a title, a person and a folder are inside one. The place that's lit in the header or the tab bar is the nearest one at or under the screen you're on. Choosing the place you're in goes back to its own page, or scrolls that to the top.
- **Tabs (phones).** The tab bar holds Home, Libraries, Search, Favorites and, where the app downloads, Downloads. Choosing one opens it over Home (so Back from it returns Home, or on the web to the page before, as browser back does). Libraries is a page of library tiles (the same tiles as Home's Libraries row, as many 240-wide columns as fit). Wide layouts have no tab bar and keep the header.
- **Back:** Esc / Backspace (desktop, web; not while typing), browser back (web), system back gesture (Android). Esc in a filled field clears focus first, doesn't navigate. On the web the player, a menu and a sheet are steps of the browser's history too, so Back closes them.
- **Keyboard (desktop/web):** Ctrl/⌘ F search, Ctrl/⌘ , settings, Enter open, Shift+F10 or right-click actions. Once a title has the focus, the arrow keys move between titles as on a TV (`src/arrows.ts`); before that they scroll. Going back puts the focus on what was opened. Shortcuts are listed in Settings › App Keys and in tooltips; the player's own keys can be changed in Settings › Player Keys. The Mac's menu bar has the same commands.
- **Search** runs 250 ms after the last key. The empty page lists the last 8 searches something was opened from (kept on the device, gone after Sign Out).
- **Window title** follows the page: "Title · Marquee" (desktop and web document title).
- **Focus:** every interactive element is reachable by keyboard and shows a 2 px `focus` outline with 2 px offset on `:focus-visible` only. On Android TV (later), focus is the primary input and the same ring applies.
- **Actions menu items, in order:** Play/Resume · Play from Start · Open · Go to Show (episodes) · — · Mark as Watched/Unwatched · Add to/Remove from Favorites · — · Download / Cancel Download / Remove Download (where the app downloads). Failures report through a toast.
- **Resume** starts where the title was left, by the rule in §4 (Marks on a card); otherwise the button says Play.
- **What comes next** is the next episode by season and number. Nothing follows a show's last Special. A Special placed inside a season plays in its place, and the season's next episode follows it.
- **Signing out** forgets the saved sign-in, the recent searches and what was kept from last time, and lands on "Who’s Watching?" for the same server.

## 8. Player

Same controls and behaviour on every client; only the engine differs (mpv on Windows, HTML5 video + hls.js on the web and the Mac, Media3 ExoPlayer on Android). `src/overlay` draws the controls on desktop and web, `player/` on Android.

**Opening.** The player opens at once, with the title's artwork (drifting slowly from 100 to 105 %), Close, the title and the controls. The video's first picture fades into the artwork. Commands count from the first moment: a pause or a seek before the video is there happens when it is. Between episodes, and while a stream is replaced, the last picture stays rather than black.

**The bar**

- A glass panel floating at the bottom centre: sound on the left, the play keys in the middle (previous chapter, −10 s, play/pause, +10 s, next), tools on the right (audio & video, subtitles, fill/fit, fullscreen; picture in picture on Android), over a thin timeline.
- The timeline: a 4 px track (6 px while dragging) at 26 % white, the loaded part at 18 %, played in white, chapter ticks, and a 12 px knob that grows 1.2× while dragging; times at 72 % white. Pointing at it or dragging it shows the moment above it: a picture where the server has made them, the chapter's name, the time.
- Sizes follow the pointer and the window:

| | Bar | Buttons |
|---|---|---|
| Mouse | clamp(560, 38vw, 640) × 94 | 36 |
| Finger | clamp(650, 60vw, 720) × 102, no volume slider | 44 |
| Phone held sideways | clamp(584, 72vw, 680) × 98 | 40 |
| Too narrow for one row (a phone held upright) | The window less 16 on each side; the play keys get a row of their own, with the others under them | the same |

- It hides after 2.8 s without input while playing, never while paused, loading, scrubbing, with the sheet open or with a **mouse** resting on it (a finger leaves things "hovered" where it last was). The title and Close sit at the top whenever it shows, over a shade.

**Subtitles**

- They stay clear of the controls: while the bar shows they're above it, and above Skip and Up Next where those reach into the middle of the picture, only as far up as needed. They come down 240 ms after the bar starts to fade, so they never fall through it. While the timeline is dragged they step aside, since its preview is right where they are.
- They stay with the picture: in a tall window they're drawn over it, not in the black below.
- Behind the sheet they never run through its words. mpv draws them after the glass, so on Windows the sheet is denser at its lower end while subtitles are on.
- Lines at the same time and place never overlap: they're stacked into one block (two languages from one file, for example), the larger text on top.
- Styled ones (ASS, SSA) are drawn by libass everywhere, with their own colours, positions and fonts: those in the file first, then this device's (the web may not ask for them), then Marquee's stand-in. Letters no font has turn the track into plain subtitles rather than boxes. Size and delay apply to them; the other style settings don't, and the sheet says so.
- The style (size, bold, italic, colour, background, outline, shadow, position) is one set of choices for every video.

**Sound and picture that can't be played.** What's marked in the sheet is what's heard, always. Each engine picks tracks by the server's index, never by "the default one". A sound track the device can't decode is converted by the server; without the server, another track in the same language stands in, and if there's none the picture plays without sound and a note says why. A picture the device can't show counts as not opened: the server converts it, and a downloaded file says "It plays from the server when you’re connected."

**When something goes wrong**

- The stream stops coming: a spinner after 300 ms, "Reconnecting…" under it after about 5 s, and the video goes on by itself from the same place.
- The video can't be played at all: the player closes and a toast says why, with Try Again, which goes on from there.
- A track that can't be had: a note says so and the player goes back to the one before. A and S go on to the next one.

**On-screen notes** for every change: seeks added up while they keep coming ("Forward 30 s"), volume %, mute, subtitle delay, tracks by name, a chapter's name, "Skipped Intro". At the top, 1.1 s plus 60 ms for each character past 20, so a longer one can be read; they wrap. A double tap's note is where the finger is.

**Keys** (`electron/keys.ts`; changed in Settings › Player Keys): Space or K play/pause · ←/→ 10 s (Shift 1 min) · ↑/↓ volume 5 · M mute · A audio · S subtitles · Z/X subtitles 0.1 s earlier/later · Enter skip / play next · N next episode · F fullscreen (fill/fit on Android) · I statistics · Q or Backspace close · Esc closes the sheet, then leaves full screen, then closes the player. Held down, the ones that move or adjust something keep going; the others count once for each press. Media keys work too. The mouse wheel changes the volume one step per notch (2 %), trackpad deltas accumulated. A click plays or pauses, a double click is full screen.

**Touch** (`src/overlay/touch.ts`, `player/Touch.kt`):

- A tap shows the controls or hides them. A double tap on the left or right third goes 10 s back or ahead, and each further tap 10 s more; in the middle it's full screen on the web, play/pause on Android.
- Dragging sideways moves through the video: across the whole picture is ten minutes, or all of something shorter. The bar shows where it leads, and the video goes there when the finger is up.
- Two fingers make the picture fill the screen or fit it back in (on a trackpad in the desktop apps too).
- Android: dragging up or down on the right half is the volume, on the left half the brightness. Browsers can't do either.
- A drag that starts within 16 of the edge belongs to the system. A drag never counts as a tap, and one the system takes over leaves the video where it was.

**The sheet:** Subtitles, Audio and Video as tabs, 344 wide, over the bar's right end; on a phone held sideways it takes the height of the screen beside the picture, and the subtitles and notes move into what's left. One label and one control per row, with no explanation line under a narrow label: it has no room beside its control and runs under it. A row's explanation shows on hover (the row's `title`), and what upscaling and the picture mode are doing is in Statistics. Tracks are named by language, title, format and channels ("English · TrueHD Atmos 7.1", "SDH"); a language nobody set goes by the track's name or number.

**Skipping** (`electron/segments.ts`, core `segmentAt`): intros, recaps, previews, commercials and credits, where the server has marked them. Each is a button, automatic or off (Settings › Skipping). Skipped automatically, a part is skipped once; going back into it shows its button.

**Up Next** comes up with credits that run to the end, else for the last 30 s: the next episode's picture and name, and a cross to stay with this one. With "Play the next episode when one ends" on it counts down to it. Skip and Up Next have one fixed place, 16 above where the bar sits at the right, whether or not the bar shows.

**Statistics** (I): one box under the title, a fact per line, the same lines and words in every player: how it plays, picture, size on screen, what decodes it, sound, what's loaded ahead, dropped frames, picture mode and upscaling. It stays for the next episode.

**Slow graphics (Windows):** when more than a fifth of the frames come too late for three seconds (left out, or without sound shown in slow motion), mpv draws more lightly (`marquee-lighter`, then `marquee-lightest` in `mpv.conf`) until Marquee quits. At the lightest our shaders are taken out, picture modes that are on excepted, and the controls use their plain material instead of glass.

**Progress** reports to Jellyfin on start, every 10 s, pause, seek and stop, so resume points match across clients. A report the server doesn't answer is given up after 10 s, so the ones behind it get through. Quitting or closing the window during a video saves the place first (2 s at most).

**Remembered:** volume, always; per-show audio and subtitle choices, for the show's other episodes; speed until the player closes.

**Media session:** system media keys, lock-screen / notification controls (Android), Media Session API (web, Mac), mpv's own session (Windows). Windows gives a media key to mpv's session and to the window in front: mpv's answer stands, and the controls act only when none comes within 250 ms.

**Picture modes** (Standard, Vivid, Cinema): one setting with the same maths in every player, applied to the gamma-encoded picture. Standard leaves it alone. Vivid takes the colour to linear light (gamma 2.2), keeps its luminance (BT.709 weights) and moves it 1.4 times further from grey, but never past the edge of the output's colour range, so the strongest colours keep their hue instead of clipping. Cinema re-encodes for gamma 2.4 instead of 2.2 (`e^(2.4/2.2)`), so mid grey 128 becomes 120 while black and white stay put. HDR and Dolby Vision are always shown as they are. Where each lives: the web and Mac player draws through the upscaler's canvas (`src/web/upscaler.ts`; a plain scaling pass when there's nothing to upscale), in a Display P3 canvas for Vivid so wide-colour screens get colours past sRGB, as Infuse does; Windows runs `resources/mpv/shaders/marquee-colour.glsl` on mpv's MAIN hook, its `mq_mode` sent with the glass shader's options; Android builds a 33³ lookup table from `core/PictureMode.kt` (unit-tested) and applies it with Media3's `SingleColorLut`. ExoPlayer can only take video effects if it had them before it first played, so the Android player is rebuilt (same position, tracks and volume) when a mode is turned on mid-video, and rebuilt without them for Standard or HDR at the next video.

## 9. Accessibility

- Contrast: text 4.5:1 minimum, large text and icons 3:1.
- Every icon-only control has an accessible name; toggles expose pressed state; menus use menu roles.
- Focus order follows reading order; no keyboard traps; menus return focus on close.
- Respect reduced motion (§2.6) and system font scaling on Android (§2.2: layouts must survive 2× text).
- Captions/subtitles always reachable within two actions from playback.

## 10. Writing

- **Buttons and tabs: Title Case**, verb first, three words or fewer: Play, Resume, Try Again, Sign Out, Clear Filters, Add to Favorites.
- **Everything else: sentence case**, plain words, no jargon, no exclamation marks. American spelling (Favorites, Color).
- **Apostrophes and quotes are curly** in everything people read (’ “ ”), and straight in code.
- **Errors:** what failed in one short sentence ("Couldn’t load the episodes."), then the detail, then Try Again. Never blame the user. Never show a stack trace, an exception's name or a bare status number.
- **Empty states:** a short title saying what's missing ("No downloads yet"), then a sentence on what goes there or how to fix it ("Download movies and episodes from their pages to watch them without a connection.").
- **No emoji, and no symbol characters standing in for icons** (★, ✓, ♥): draw them from the icon set. Keyboard symbols in key hints (⌘, ←) are fine.
- **Lines of facts** are joined with " · ": "2h 14m · 2023 · PG-13".
- **Numbers** are written the English way on every device, since the words around them are English: "1,500 items", "2.8 GB", "7.4". (`number`, `countLabel`, `formatBytes`; core `english`.)
- **Counts:** "1 item", "24 items". Seasons: "1 Season", "3 Seasons".
- **Episodes** always carry their show's name where the show isn't on the page already: "Harbor Lights · S1 E2 · Slack Water".
- **Formats** by the names people know: DD+, TrueHD Atmos, DTS-HD MA, H.264, HEVC (`electron/names.ts`, core `Names.kt`).
- **No developer instructions in release builds** (e.g. no "run npm …").

## 11. Platforms

### Downloads (Android, Mac, Windows)

One design in two languages: `electron/{downloads,downloadRules,fileFetch,saveFile}.ts` and `download/` + core `Downloads.kt`, `Fetch.kt`. A browser can't save files into a folder the person chooses or play them with no connection, so the web version has none of this.

- **What:** movies and episodes the server lets the account download (`CanDownload`, never `IsRemote` sources): the original file from `/Items/{id}/Download`, one at a time, with its text subtitles, a landscape picture, its chapters and what can be skipped (looked for again for a week, since servers find intros overnight). Before starting, the title plus what's still to come plus some room to spare (500 MB on a computer, 200 MB on a phone) must fit.
- **Going on from where it stopped:** the file comes down as `<name>.part`, and an HTTP range asks for the rest. The server is asked to compare the file with what's here already (`If-Range`, and the size), so a file that was replaced meanwhile starts over instead of two files ending up in one. What came down goes onto the disk for good every 32 MB, and that much is fetched again after a crash or a power cut.
- **Trying again:** while the server is away a download waits for it, however long that takes, and carries on by itself: waits grow from 5 s to 5 minutes, and end at once when there's a network again. 60 s without a byte counts as a lost connection. Only a server that keeps answering with errors (6 times in a row) or refuses the file, or a full disk, stops it, with the reason and Try Again.
- **States, in the words of the list:** "Waiting to start" · "1.2 GB of 4.8 GB · 6 min left" · "Waiting for a connection" · "Waiting for Wi-Fi" (phones) · "Waiting for the server" · "Paused · 1.2 GB of 4.8 GB" · "2h 14m · 4.8 GB" once it's here · the reason when it stopped · "Its drive isn’t connected".
- **In the app:** a round Download button beside Play with a ring that fills (a tick once it's here; both open Downloads), Download Season on a season, Download in a card's menu. The Downloads page lists them with art, a watched bar, one status line and a menu: Resume / Play, Play from Start, Pause / Resume / Try Now / Try Again, Open, Show in Finder or Explorer (desktop), then Remove Download or Cancel Download.
- **Playing one** follows the same rules as a stream (§8). It always plays from the device; what the device can't play comes from the server when there's one. The next episode comes from the downloads when the server can't be reached.
- **Where you stopped** is kept with the download and sent to the server once it answers. The newer place wins, both ways.
- **They belong to a person** (server and user id): each account sees only its own, and signing out keeps them.
- **Only its own files:** each title has a folder of its own that Marquee made, never one with anything else in it, and removing a download deletes only what Marquee put there.

### Desktop

Electron 45, React 18, TypeScript, Vite. On Windows mpv plays everything directly and the player UI is a transparent overlay window (tied to mpv's through Windows APIs); on the Mac the web version's in-page player plays (below). Custom title bar (macOS traffic lights at 20,25; Windows/Linux caption overlay 64 high). Window remembers position, size and maximised state. Release builds have no reload or devtools shortcuts.

- **Windows player** (`electron/playback.ts`, `playerWindow.ts`, `win32.ts`): each player has an mpv of its own, let go when the video is closed. The controls' page loads while mpv starts, and goes over the picture once mpv's window is there. mpv's window has a dark title bar and Marquee's icon, and shares the app's taskbar button. The app is dark whatever the computer's own look, its menus, tooltips and dialogs too.
- **Mac player controls on macOS 26 and later** (`electron/macControls.ts`, `electron/macGlass.ts`): the real Liquid Glass (NSGlassEffectView) sits in the main window over the video, and the controls are drawn in a transparent child window above it, the same size as the main window's content and moved with it. They can't share one window: since Electron 35 a window draws all its web pages into one layer at the bottom, so a native view anywhere in the window lands above every page. The controls window takes the keyboard but hands "main window" back to the video window (`makeMainWindow`), so the traffic lights keep their colour; its top 40 px let clicks through (`setIgnoreMouseEvents` with `forward`) to the traffic lights and the drag strip below. Menu commands that act on "the window" (Close Window, Minimize, Zoom, Toggle Full Screen) go to the main window when the controls are in front. Anything that touches the controls window checks it still exists: quitting closes it before the page stops sending.
- **Dragging the window:** the header's empty space moves the window, and so do the sign-in page around its card and the player's top edge. Everything that can be pressed there is `-webkit-app-region: no-drag`. The setting is inherited, by `::before` and `::after` too, and where two boxes overlap the later one in the page wins, whatever its `z-index`: so what's laid over or under the header has to say it takes no part (`initial`; `none` counts as `no-drag`).
- **Permissions:** the page may use full screen and this computer's fonts (`local-fonts`, for styled subtitles) and nothing else (`limitPermissions` in `electron/main.ts`).
- **Downloads:** the main process fetches, so it carries on while the page changes. The folder is Settings › Downloads, by default `Marquee` in the system's Movies (Mac) or Videos (Windows) folder; Change Folder… checks that it can be written to, and what's already downloaded stays where it is. Titles are named as a media library would name them ("Show - S1 E2 - Episode", "Movie (Year)", made safe for Windows). A folder on a drive that's been unplugged counts as away, not as gone, and is found again by itself. The Dock or taskbar icon shows progress, and the computer stays awake while a file comes down. The list is `downloads.json` in the app's data folder; one that can't be read is kept beside it as `.unreadable`.
- **Files reach the page** through the `marquee-media://` scheme (with ranges, so seeking works). Windows gives mpv the file's path and adds the saved subtitle files; the Mac also saves embedded text subtitles, which its player can't read from the file.
- **Updates (Windows):** checked 15 s after the start and every 6 hours, 15 minutes after a check that failed. An update downloads by itself and is installed on Restart to Update or when Marquee closes.
- **Quitting** closes the window at once and saves a video's place first, for up to 2 s. Opening Marquee again in that time starts it afresh.
- **The Mac app** stays open without a window, as Mac apps do, and has the App, File, Edit, View and Window menus.

### Web
- Reuses the desktop renderer (`src/`) with a web shell in `src/web` and `web/index.html`; `IS_WEB` (`src/platform.ts`) is the only switch inside shared code. `src/web/bridge.ts` replaces `window.marquee`: preferences, per-show track choices and volume in localStorage, the Jellyfin session in **sessionStorage** (gone when the tab closes; never localStorage). A browser `<video>` can't send headers, so on the web direct-play, thumbnail and font addresses carry the token as `ApiKey` (never `api_key`, which Jellyfin 12 refuses). In the Mac app the main process adds the Authorization header to the page's requests to the server instead, so its addresses carry no token.
- **Playback** (`src/web/player.ts`): asks Jellyfin's PlaybackInfo with a device profile built from what the browser says it can decode. Direct play when it can, otherwise the server's HLS transcode played with hls.js (Safari: native HLS); if direct play fails it retries once as a transcode. Switching audio, or turning on a picture subtitle (PGS, VobSub), restarts the stream at the same moment; text subtitles are fetched as WebVTT and drawn by the page with the player's subtitle style. The overlay UI is reused; the glass blur uses CSS `backdrop-filter`. On macOS 26 and later the Mac app puts the player's controls in their own view over the page (`electron/macControls.ts`) with the system's Liquid Glass (`NSGlassEffectView`, `electron/macGlass.ts`) behind each `[data-glass]` rect, so the glass is real and refracts the playing video; never imitate Liquid Glass in CSS. Controls get clear glass, slightly dimmed; panels of text are marked `data-glass="panel"` and get frosted glass, lightly dimmed (clear glass lets subtitles collide with their text; a heavy tint makes them a dark box). macOS drops the window buttons' position the first time the window comes back from the Dock, so the app sets it again whenever the window is shown, restored or leaves fullscreen. The in-page player upscales with AMD FSR 1 in WebGL 2 (`src/web/upscaler.ts`) when the picture is shown larger than the video, except for HDR. Without it (older macOS) the player keeps the frosted look. The Mac player lays out like a Mac player: the window shaped to the picture, the window buttons in their usual corner while a video plays, the title centred on their line, and Close below them. Volume tops out at 100 %, and settings a browser can't do (audio delay, gamma, aspect override, deband, deinterlace, styled-subtitle override) are hidden through `OverlayState.unsupported`.
- **Routing:** each screen has a URL (`/library/:id`, `/item/:id`, `/search?q=`, `/settings`), browser back = app back, deep links work.
- No window chrome: header has no traffic-light/caption padding.
- Must work in current Chrome, Edge, Firefox and Safari; compact layout under 720 px.

### Android
- **Kotlin + Jetpack Compose, Media3 ExoPlayer.** Audio the phone can't decode (TrueHD, DTS on most phones) is converted by the server; decoders of our own aren't bundled yet (the ready-made package is GPL). Material 3 components themed entirely with Marquee tokens — dark, capsule controls, no Material colour roles left at defaults.
- Same screens and states; bottom-sheet actions menu on long-press; system back; edge-to-edge with insets; 48 dp targets.
- Player follows §8 including touch gestures, picture-in-picture, background audio off by default, media notification. A phone turns sideways for a video and back again afterwards; a tablet stays as it's held.
- **Glass** blurs the page behind the header and the tab bar from Android 12 on (`ui/Glass.kt`, drawn at a quarter of the size), and is nearly solid before that and over video, which the app doesn't draw itself.
- **Subtitles:** ASS and SSA are drawn by libass (`io.github.peerless2012:ass-media`, the binding Jellyfin's Android TV app uses) in an overlay over the video, with the file's own fonts, colours and positions, using the fonts attached to an MKV and the phone's fonts for other scripts. Media3's own SSA parser ignores vertical margins, so two lines meant to sit apart land on top of each other; never fall back to it for styled subtitles. Other text subtitles are drawn by Media3, through `StackingRenderersFactory` (`player/Subtitles.kt`), which joins cues at the same spot into one block.
- **Updates:** copies installed from the APK update themselves from GitHub releases, the same steps and words as the Windows app: check, download in the background (on Wi-Fi only; on mobile data, ask), a note at the bottom once it's ready (Update · Not Now), and an Updates row with Check for Updates and Release Notes in Settings › About. A failed check is tried again after 15 minutes, a download waits for Wi-Fi by itself, and Update is offered again when Android's own question got no answer within a minute. A release's APK must be named `Marquee-Android-<version>.apk`, signed with Marquee's key, under the tag `v<version>` that matches the app's `versionName`; the release workflow refuses anything else. Debug builds and copies from Google Play never update themselves.
- **Release builds** are signed with Marquee's key, which never goes in the repo (`android/README.md`), and shrunk with R8. A baseline profile (`app/src/main/baseline-prof.txt`) and `androidx.profileinstaller` have the app compiled ahead of time on install, so scrolling is smooth from the first launch. Debug builds are much slower and aren't what people get.
- **Downloads in the background:** on Android 14 and later a transfer the person started (`DownloadJob`, a user-initiated data transfer job: no daily limit, and Android starts it again when the network is back), before that a `dataSync` foreground service. One notification shows progress; what's finished is gathered under it. Never Android's DownloadManager: from Android 17 it can't reach a server on the home network. Downloads wait for an unmetered network unless Settings › Downloads allows mobile data.
- **Nothing is backed up** to another phone or the cloud: sign-ins and downloads stay on this one.
- **Offline:** API GETs go through their own OkHttp cache (30 MB); when the server can't be reached, the last saved reply is used and `Connection.offline` is set, so screens show what they showed last time and Home says so with a way to Downloads. Sign-out clears the cache.
- Jellyfin direct play where ExoPlayer supports it, transcoding otherwise.
- Phone first; tablet uses the wide layout; Android TV is a later, separate pass (D-pad focus).

## 12. Engineering

- TypeScript strict on desktop and web; Kotlin with explicit nullability on Android.
- **Before every push:** `npm run typecheck`, `npm test`, `npx vite build`, `node scripts/build-electron.mjs` and `npm run web:build` pass (Android: `./gradlew lint test assembleDebug`).
- **Tests:** rules that don't need a window (names, times, tracks, skipping, downloads, requests) have unit tests: `tests/*.test.ts` for what the desktop and web share, `android/core/src/test` for Android's counterparts. A rule that exists in both gets the same cases in both. What needs a screen is checked against the fake server (HANDOVER, Testing tricks); the Windows player and installer by `tests/windows`, on a real Windows machine.
- **CI:** GitHub Actions runs these checks on pull requests and on pushes to main: `.github/workflows/ci.yml` for desktop and web, `.github/workflows/windows.yml` for the app on Windows, `.github/workflows/android.yml` for changes under `android/`.
- The desktop page's content security policy (`vite.config.ts`) names Marquee's own schemes (`marquee-thumbs:`, `marquee-media:`) wherever they're used: `*` doesn't cover a custom scheme, and a missing one fails quietly ("Failed to fetch", or a video that won't load).
- No raw colours or sizes outside token files. New async UI ships with its loading, empty and error states.
- One shared API layer per client for Jellyfin; error objects carry `status` so 401 can route to sign-in.
- **Signing requests:** only the ways Jellyfin 12 accepts. The `Authorization: MediaBrowser Client=…, Device=…, DeviceId=…, Version=…, Token=…` header everywhere a header can be sent (API calls, downloads, hls.js, mpv's `http-header-fields`, OkHttp on Android); `ApiKey=` in an address only where nothing can send a header (a web `<video>` or `<img>`). Never `X-Emby-Token`, `X-Emby-Authorization`, `X-MediaBrowser-Token`, `api_key`, the `Emby` scheme or the `/emby/` path prefix: Jellyfin 12 refuses them. The fake server (`scripts/mock-jellyfin.mjs`) refuses them too, and logs `refused old sign-in method` when something tries; `MOCK_LEGACY_AUTH=1` lets them through, as an older server does.
- **Device profiles** say which kinds of HDR each codec may be sent as they are (`VideoRangeType`), after Jellyfin's own web app: SDR everywhere; HDR10, HDR10+ and HLG where the screen or player shows them; Dolby Vision with an HDR10, HLG or SDR base layer, which plays as that layer; Dolby Vision profile 5 (`DOVI`, no base layer, green and purple without a Dolby Vision decoder) and profile 7 only where a decoder takes them. They also say which profiles and bit depths each codec may have, for every codec, so the server converts what a device can't show instead of sending it. Android takes these, and each codec's largest picture, from `MediaCodecInfo`.
- **Third-party binaries are pinned:** the Windows mpv build in `scripts/fetch-mpv.mjs` has a fixed release and SHA-256, and the script refuses a file that doesn't match. Moving to a newer build is a change of its own (`node scripts/fetch-mpv.mjs --latest` prints the next values), tested on Windows.
- **Licenses:** `notices/` says what's inside Marquee and under which licenses; it ships with every app and is linked in Settings › About. After adding or updating a dependency run `npm run licenses`, and complete `THIRD_PARTY_NOTICES.md` by hand. Nothing under the GPL goes into the apps' own code (mpv is a separate program).
- Secrets: the access token is encrypted at rest (Electron `safeStorage`'s async calls, a key in Android's Keystore). Never log tokens.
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
- [ ] Checked on each platform it affects (macOS and Windows title bars for desktop), what's in or over the header with a real mouse
