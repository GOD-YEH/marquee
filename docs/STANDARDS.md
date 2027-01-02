# Marquee standards

One product on four platforms: the **Windows** app (Electron with mpv), the **Mac** app (Electron with the web version's player), the **web** version (`src/web`) and the **Android** app (`android/`). This document is the contract they share. When a client and this document disagree, fix one of them in the same change, never leave them apart.

- **Same everywhere:** tokens, shapes, wording, screen states, navigation model, player behaviour.
- **Native where it matters:** window chrome, back gesture, touch targets, menus, file pickers, media sessions. Follow the platform there, using Marquee's tokens.

Contents: [Principles](#1-principles) · [Tokens](#2-tokens) · [Shape](#3-shape) · [Components](#4-components) · [Layout](#5-layout) · [Screen states](#6-screen-states) · [Navigation and input](#7-navigation-and-input) · [Player](#8-player) · [Accessibility](#9-accessibility) · [Writing](#10-writing) · [Platforms](#11-platforms) · [Engineering](#12-engineering) · [Review checklist](#13-review-checklist)

---

## 1. Principles

1. **The artwork is the interface.** Pictures go edge to edge at their own brightness, shaded only where words sit on them. Everything else stays dark, quiet and out of the way.
2. **What stays on screen floats.** The header's groups, the tab bar, the player's controls, menus and messages are glass capsules, circles and sheets over the page, all from one recipe (§2.4). No bars across the window, no borders, no lines around things.
3. **One job, one control.** Choosing one of several, switching something on, adding a favorite: each looks and works the same wherever it turns up (§4), on every platform.
4. **Never lose the user's place.** Going back returns to the same screen at the same scroll position, with the same filters.
5. **Every wait and every failure has a shape.** Loading shows a skeleton of what's coming, failure says what went wrong and offers Try Again, empty says why it's empty.
6. **Feedback for every action.** Anything that changes state (volume, watched, favorite, a setting) shows its result within 100 ms.
7. **Only what's needed.** A feature earns its place by saving the user time or confusion. No settings for things we can decide well ourselves. The questions every idea has to pass, and what stays out, are in [DIRECTION.md](DIRECTION.md).

## 2. Tokens

Tokens are the only source of colour, size, spacing, corners and motion. No raw hex or pixel values in components except where a token can't express it (and then with a comment saying why).

Desktop and web read them as CSS custom properties:

| File | Holds |
|---|---|
| `src/shared.css` | What the pages and the player's controls have in common: colours, type, spacing, corners, control sizes, and the switch, the spinner and the gliding pill. The desktop apps draw the controls in a window of their own, which loads this file but not the pages' styles. |
| `src/styles.css` | What only the pages need (`nav-h`, `pad`, `poster-w` …) |
| `src/motion.css` | How things move (§2.6) |
| `src/overlay/overlay.css` | What changes over video (§8) |

Android has the same names and numbers in `ui/theme/Tokens.kt`. 1 CSS px = 1 dp; font sizes are sp.

### 2.1 Colour (dark only)

| Token | Value | Use |
|---|---|---|
| `bg` | `#0b0c10` (`bg-rgb` 11, 12, 16) | The page. A title's page takes on a little of its picture's colour (below) |
| `panel` · `panel-2` | white at 5.5 · 9 % | Groups of rows, error lines, what's behind a picture on its way · a row under a finger |
| `line` | white at 8 % | Between two rows of a group; never around one |
| `fill` · `fill-2` · `fill-3` | white at 8 · 13 · 20 % | Things you press: fields · the chosen one of several, glass buttons, pickers, chips · those under the pointer or a finger |
| `text` | `#f3f3f5` | Names, headings, what's chosen |
| `text-2` | `#d2d4da` | Running text: overviews, facts; tabs not chosen |
| `muted` | `#a0a3ad` | What goes with something: a second line, a label, an icon |
| `dim` | `#80848f` | The least of all: placeholders, the alphabet, the chevron after a heading |
| `accent` | `#f6b84b` | What's on, chosen in a list, how far along, the keyboard's focus |
| `accent-2` | `#ff8a3d` | `accent`'s partner in the logo's light and behind the letter of someone without a photo, nowhere else |
| `accent-soft` | `accent` at 15 % | Behind a chip that's on, a notice, a key waiting for its new press |
| `on-accent` | `#0b0c10` | Text and icons on amber or white |
| `danger` | `#ff8b8b` | Errors, and an action that removes something |
| `warn` | `#ffb36b` | Warnings (e.g. mpv not found) |
| `fav` | `#ff5a6e` | Favorite hearts only |
| `focus` | = `accent` | The keyboard's focus ring |

`bg-rgb` is `bg` for shades over artwork: `rgba(var(--bg-rgb), .6)`. Text on `bg` or `panel` must reach 4.5:1 (`dim` is the floor).

- **White is the one thing to do, amber says "on".** The main button is near-white (`#f4f4f6`, white under the pointer) with `on-accent` text. Amber marks what's on, chosen in a list, or how far along something is; it's never a button to press. Of several choices side by side, the chosen one is on a lighter pill instead (§4, Tabs).
- **A title's page has its picture's colour:** the page's near-black turned a little towards the average colour of its backdrop, which the BlurHash tells before the picture is here. The same hue in OKLab at lightness .165 with a chroma of .022 at most: enough to belong to the picture, not enough to be seen as a colour. Everything that fades into the page goes by `bg-rgb`, so the whole window follows. (`src/tone.ts`, core `Tone.kt`, with the same tests.)
- **Over video** nobody knows what's behind, so the player's text is see-through white (100 · 82 · 66 · 50 %) and its tracks are white at 26 %, rather than the pages' greys.

### 2.2 Type

System fonts only: Segoe UI Variable on Windows, San Francisco on Apple, Roboto on Android, `system-ui` on the web. One scale for everything, the player included.

| Token | Size | Use |
|---|---|---|
| `fs-2xs` | 12 | Quality marks, badges, the tab bar, the player's times |
| `fs-xs` | 13 | The line under a name, hints, notes in the player |
| `fs-sm` | 14 | Card names, tabs, menus, small buttons, facts, the player's sheet |
| `fs-md` | 15 | **Body (base)**, buttons, fields |
| `fs-lg` | 17 | Headings of groups in Settings, episodes' names, the player's title |
| `fs-xl` | 20 | Headings of rows and sections, an empty page's title |
| `fs-2xl` | 24 | The sign-in card's title |
| `fs-3xl` | 34, phones 28 | Page titles |
| `fs-4xl` | 44 | A Quick Connect code (on a TV 72, to read from the couch) |

On a TV everything is at 85 % (§5), and `fs-2xs` and `fs-xs` are 13.5 there: 23 px of a picture 1080 high, below which Apple lets no words go on a TV either.

A title without a logo of its own has its name in letters at clamp(36, 4.4vw, 60), 32 on phones; a long one, and an episode's, at clamp(30, 3.2vw, 44).

Weights: 400 running text · 500 menus and small print · 600 names, tabs and buttons · 700 headings · 800 a title's name in letters. Line height 1.4, overviews 1.5, headings 1.2–1.3.

- **Labels are words like any other:** sentence or title case (§10), never capitals with spaces between them. Figures that change have even widths (`tabular-nums`), not a typewriter's font.
- **Lines break evenly.** Headings and centred words fall into lines of about the same length, and running text never leaves one word alone on its last line (`text-wrap: balance` and `pretty`; `even()` and `running()` in `Theme.kt`).
- **The phone's own text size** (Android, up to 200 %) applies everywhere. What holds words grows with them: `textScale()` says by how much (the room under a card, a mark in a line of text). The tab bar's five names shrink together rather than being cut, and the player's words stop at 150 %, past which they'd cover the picture.

### 2.3 Spacing

4 px grid: `sp-1` 4 · `sp-2` 8 · `sp-3` 12 · `sp-4` 16 · `sp-5` 20 · `sp-6` 24 · `sp-8` 32 · `sp-10` 40 · `sp-12` 48 · `sp-16` 64.

Page side padding `pad` = clamp(24, 4vw, 64), 20 on phones. Everything on a page starts on that line: headings, pictures, the words under a card, round photos, the picture in a row. Between controls that go together 8–12, between cards 16 (phones 12), between rows 40 (phones 32), between sections 48.

### 2.4 Size and glass

| Token | Value | Use |
|---|---|---|
| `ctl-h` | 44 | Buttons, fields, capsules that hold others |
| `ctl-h-sm` | 36 | What's inside something (a tab in its capsule, a menu's row) or beside smaller text (pickers, chips, small buttons, icon buttons) |
| `inset` | 4 | From a pill to its capsule's edge: 36 + 2 × 4 = 44 |
| `nav-h` | 64, phones 56 and the status bar | The header's line |
| `tabbar-h` | 64 | The phone's tab bar. `tabbar-space` is what it takes at the end of a page, with 8 above and below it |
| `hero-h` | What's left of the window once the first row under it is there whole, down to the captions (phones: over the tab bar). At most 84vh and 56vw, phones 150vw; at least min(460, 100vh), phones 420 | Home's picks |
| `detail-h` | the greater of min(600, 100vh) and min(88vh, 60vw); phones clamp(300, 104vw, 56vh) | The picture on a title's page |
| `card-meta-h` | 48 | The name and the line under a card's picture. The long lists count on it. |
| `poster-w` | clamp(140, 11.5vw, 200), phones clamp(100, 27vw, 150) | Poster cards (2:3) |
| `land-w` | clamp(240, 19vw, 340), phones clamp(220, 72vw, 300) | Landscape cards (16:9) |

Android raises every touch target to at least 48 dp (the control you see may stay 44 or 36; Compose widens the touch area by itself). Over the player's picture, which takes every touch that isn't on a control, the 48 have to be laid out. On the web a phone's header buttons, menu items and player buttons are 44 or more.

**Glass** is what stays on screen while the page moves under it. One recipe: `.glassy` in `src/styles.css`, `Modifier.glassy` in `ui/Glass.kt`.

| | Glass | Thick glass |
|---|---|---|
| For | The header's groups, the tab bar, round buttons over a page | Menus, sheets, messages: words over a page of words |
| Its own colour | rgba(36, 37, 44, .6) | rgba(33, 34, 41, .84) |
| Light from above | white at 8 % → 2 % at 60 % of its height → 0 | white at 5 % → 0 over 60 px |
| Behind it | The page, blurred by 24 px, saturation 1.5 | the same |
| Edge | Half a pixel of white at 15 % all round, one of 7 % along the top | the same |
| Shadow | 0 8 28 black at 28 % | 0 16 48 black at 46 % |

- **Where nothing can be blurred** (Android before 12, an old browser) both are solid `rgb(38, 39, 46)`. Over video see §8 and §11.
- **Not on itself:** glass lies over a page, never on other glass, and a control inside a page isn't glass. A round button on a picture is `fill-2` with a light blur of the picture (16 px).
- **On Android a pane that is part of the page is plain** (`Modifier.solidGlass`). The glass shows a recording of the page, which would then contain the glass itself, and Android's drawing crashes on that. `BehindGlass` sees to it: inside a page `glassy` is plain by itself.
- **The page fades out at the edge where glass floats,** so no words show between the glass and the window's edge: under the header once the page has scrolled there (`bg` at 98 % at the top, 95 % at 52 from the fade's end, 72 % at 34, 26 % at 15, then nothing), and behind the tab bar.

### 2.5 Corners

| Token | Value | Use |
|---|---|---|
| `r-xs` | 6 | Quality marks, key caps, skeleton lines |
| `r-art` | 12 | Artwork, notices |
| `r-box` | 22 | Rows, groups of rows, menus, messages, error lines |
| `r-sheet` | 28 | Sheets, dialogs, the sign-in card, the player's bar |
| `r-full` | 999 | Everything you press; lines that show how far along something is |

§3 says why these four go together.

### 2.6 Motion

Everything that moves uses these lengths and curves, and nothing else: `src/motion.css` on desktop and web (the player's controls too), `electron/motion.ts` for what the desktop app's windows do, `MqMotion` in `ui/theme/Tokens.kt` on Android. `tests/motion.test.ts` keeps them alike, and this table with them. Code that waits for something to leave asks for the length by its name (`motionToken`, `useExit`), so changing the pace means changing these three files.

| Token | Value | Use |
|---|---|---|
| `t-press` | 70 ms | A press giving way; the old screen going |
| `t-fast` | 120 ms | Hover and colour; small things leaving (menus, messages, notes) |
| `t-base` | 170 ms | Menus, sheets and notes arriving; the new screen fading in; the player's controls |
| `t-slow` | 270 ms | One thing turning into another; what turns up after its screen |
| `t-screen` | 320 ms | One screen turning into another, and the artwork that goes along |
| `t-gap` | 40 ms | How long the next screen lets the last one go first |
| `ease-out` | (0.16, 1, 0.3, 1) | Arriving: quick off the mark, then settling |
| `ease-in` | (0.5, 0, 0.9, 0.4) | Leaving |
| `ease-move` | (0.3, 0, 0.1, 1) | Going from place to place on screen |
| `ease-screen` | a spring that never passes its mark, response 0.27 s | What fills the screen: most of the way in the first third, then it settles |
| `spring` | response 0.24 s, 3 % past the mark and back (360 ms) | What you press or flick |
| `lead`, `trail` | response 0.19 s, never past its mark; 0.29 s, 3 % past it | The front and the back edge of a highlight that glides, and of a switch's knob |
| `lively` | response 0.21 s, 16 % past the mark and back (440 ms) | Small icons, and nothing bigger |

The twelve principles of animation (Disney's, from *The Illusion of Life*) are where this comes from. A cartoon turns them up and an app turns them down: a movement here says where something came from, where it went or what was understood, and is over before anyone waits for it.

| Principle | In Marquee |
|---|---|
| Squash and stretch | A gliding highlight and a switch's knob get longer on the way and a touch short as they arrive |
| Anticipation | A press gives way before it does anything; a knob leans the way it will go; the controls step aside before the window turns to full screen |
| Staging | One thing leads: the picture, then its title, then the buttons. On a card the shade, then Play, then More |
| Straight ahead, pose to pose | Screens go from one drawn pose to the next (keyframes). What a finger or a pointer holds is moved step by step, and can be caught half-way (springs) |
| Follow through, overlapping action | A page's words come a line at a time after its picture, the bar after the title; the back of a highlight arrives after its front |
| Slow in, slow out | Every curve above; the timeline glides to where a jump lands |
| Arcs | A carried picture rises first and then goes across, the same way back; the ±10 s arrow turns round its number |
| Secondary action | An icon acts out what it does while the thing itself happens |
| Timing | The lengths above: small things are quick, big ones take longer, and leaving is quicker than arriving |
| Exaggeration | `lively`, on small icons only |
| Solid drawing | Things change their size, not their scale: corners, letters and lines keep their shape. One light, from above |
| Appeal | One idea at a time, and nothing moves for its own sake |

- **Leaving is shorter than arriving:** what's going shouldn't hold anything up.
- **Words never cross words.** One screen's or tab's words are gone (`t-press`) before the next one's can be read (`t-gap` later). Two texts fading through each other are a blur.
- **A press gives way:** buttons go to 97 % in `t-press` and spring back.
- **A highlight that marks a choice is one shape that glides to it** (§4, Tabs), never one per choice. Its front edge leaves at once (`lead`) and its back edge follows (`trail`), so it stretches over the way and closes up where it lands. A switch's knob does the same. `Glide` in `src/motion.tsx`, `Modifier.glides` in `ui/Motion.kt`.
- **An icon acts out what it does,** once, when it's used, and at the same time as the thing happens, never before it: the ±10 s arrow turns the way it goes and Next leans that way, the settings gear turns while its sheet is open, a tick is written from left to right, a heart fills and springs, a bookmark unrolls from its top, the speaker's waves go and a cross comes, a download's arrow drops onto its line. Play turning into Pause: the old sign shrinks away in `t-press` and the new one springs up. A key or a double tap does the same as the button. `act` in `src/motion.tsx`, `Modifier.acts` in `ui/Motion.kt`.
- **The timeline glides to where a jump lands** (10 s, a chapter; `t-base`), so one sees which way and how far it went. The numbers change at once. Under a finger or a pointer it doesn't lag.
- **What turns up after its screen** (a row, a cast list) rises 12 px while it fades in over `t-slow` (`useArrive`, `Modifier.arriving`). What came with the screen comes with it.
- **A list makes room.** When something in a row or a list comes, goes or changes places, what goes fades first (`t-press`), then what stays slides to where it belongs (`t-gap` later, `t-slow`, `ease-move`), and what's new fades in once there's room (after `t-base`, over `t-base`). Nothing jumps, and nothing travels across other rows' words: a download that finishes goes and comes. A row that's at its start stays there. `useRoom` in `src/motion.tsx`, `Modifier.makesRoom` in `ui/Motion.kt`.
- **What's waiting for its replacement** (another filter, another season) dims to 40 % and stays where it is, rather than turning into grey shapes. Once that's here the last one fades where it was (`t-press`) as the next comes in (`t-gap` later, `t-slow`, rising 8 px); nothing is cut. `useSwap` in `src/motion.tsx`, `rememberSwap` in `ui/Motion.kt`.
- **What floats comes and goes whole, its shadow included.** Compose cuts a shadow off at its box while it fades and pops it in afterwards, so on Android menus, messages and notes come and go through `Floats` (`ui/Motion.kt`), never through `AnimatedVisibility` alone.
- **A spinner** shows only once the wait has lasted 300 ms.
- **Slow movements** (Home's picture) are drawn about 20 times a second on Android and count only the time they're on screen (`drift()`), so an idle page costs next to nothing.

**Between screens** (`src/transition.ts` with the browser's view transitions; on Android `ui/ScreenMotion.kt`, and `Carry.kt`, `CarryWords.kt` and `CarryPage.kt` beside it):

- *Deeper is closer.* Opening something goes towards it: the old screen comes nearer (to 106 %) while it fades in `t-fast`, and the new one comes up from behind it (from 96 %), fading in over `t-base` once the old one has nearly gone (`t-press`). Going back moves away again: the page shrinks (to 94 %) and the one before it settles from 106 %. All of it goes on about the middle of what was opened, or of the window, for `t-screen` on `ease-screen`. The header, the tab bar, messages and the update note stay where they are.
- *Another tab* only fades, the old one in `t-press` and the new one `t-gap` later: tabs sit side by side rather than one deeper than the other.
- *Every step has its movement,* there and back, however far one has gone in. What was opened from a picture goes back into that picture.
- *Opening a title, an episode or a person from their picture* carries the picture along: the card's grows into the page's, corners included, whole all the way and not cut off by what it passes. It goes on a slight arc: up first and then across, 9 % of its way and 44 px at most. This needs at least 30 % of the picture in view, so nothing flies in from nowhere; otherwise it's an ordinary step. The page's words follow a line at a time: the title once a poster's own has nearly gone (`t-fast`), then each line 25 ms after the last, rising 12 px.
- *There's only ever one of it.* When both screens show the same picture (a person's photo, one of Home's picks) the two are kept exactly on top of each other all the way, so there's one face and one moon, also where one of them shows less of it. When they show different ones (a poster and the wide picture) the small one stands in the middle of the frame, as high as that, and gives way while everything is still small: within `t-fast` on the way in, from 40 % of the way back. It's never blown up to fill the frame.
- *Going back,* the picture returns to its card on the same arc while at least 70 % of it is in view. Once the page has been scrolled, the page goes back whole: it turns into a sheet (28 px corners) and shrinks into the card, whose picture comes in as it lands.
- *Home's picks and their pages say the same:* the picture, the name, the facts, what it's about, Play. What's on both doesn't fade; each goes from its place on one to its place on the other. Play gets as wide as it has to be on the way, with its sign and its word in place. What's only on one comes or goes: the rows, the dots and More Info leave in `t-fast`, the rest comes once there's room for it. A fact that's on another line there goes and comes too, for on its way it would run through the others. What it's about is as wide on both (`--words-w`), so its lines break at the same words. The pick doesn't change while its page is leaving, and its picture goes on settling on the page from where it was.
- *Nothing waits for its picture.* A small copy that's here already stands in for the large one until that has come (`src/pictures.ts`, `Pictures.kt` in Android's `core`): a picture gets sharper, but never turns back into a blur, and one that was here before is there at once.
- *What takes part stays until the end.* The browser drops a whole change, and the new page is suddenly there, when something with a name of its own on it (the header, the scroll bar, a message) goes meanwhile. So that hides instead of going, and what comes or goes by itself waits for the end (`whenStill` in `src/motion.tsx`).
- *A press during a change* ends the change and goes to what's there now. The browser would drop it: while its transition runs, no part of the page can be hit. The second half of a double-click presses nothing on the new page. (`src/transition.ts`.)
- *Android's back gesture:* while it's held, the page follows the finger (56 px over the whole gesture, away from the edge it started at) and fades, and the one before shows from halfway. What was carried goes back towards its card under the finger and at its pace (`following` in `MqMotion`), not on `ease-screen`, which would be nearly there after a third of the way. Navigation Compose has its own look for a held gesture, so ours is passed as `predictivePopEnterTransition` and `predictivePopExitTransition`.

**Home's picks** are chosen by chance from every movie and show with a picture and a description, watched or not. What was up lately waits: of the 24 random titles the server sends, the six go up that never were, then those from the longest ago (`src/picks.ts`, core `Picks.kt`). There are others whenever Home is come back to, from another page, the player or a while away. The one that's showing keeps its place until its time is up, so nothing changes in sight and its picture can still travel back from its page; after a reload it makes way at once, and the focus goes with it.

They stay 9 s each. The next picture fades in over 640 ms and settles from 106 % for 1.8 s, then stands still (on a TV from the start); its words follow a line at a time. The dot of the pick that's up fills in 32 steps by a clock, not as an animation: while one runs, the whole page is drawn 60 times a second, glass and all. The time waits while the pointer, a finger or the keyboard is on the picks, when they're out of sight, under the player, and, on a computer, once nobody has touched anything for 2 minutes.

**Opening and closing the player:**

- *Black, and then the film.* A press on Play leads to black at once, and the film's first picture comes out of it in `t-base` (`src/overlay/Curtain.tsx`, `Curtain` in Android's `Prompts.kt`). No artwork stands in between, neither the page's nor one of the player's own: a still that has to be looked at makes the same wait feel longer, and covers a film that's there already.
- *Web and Mac:* the player fades in over `t-base`. The title comes half of `t-base` after it and the bar `t-gap` after that (`enter` in `src/motion.tsx`); in the Mac app the title waits all of `t-base`, since the page's header is at the same place and still fading until then.
- *Android:* it fades in over `t-base`, in the orientation the phone is held in, and turns once it's in; a video that's there sooner waits behind the black for the turn. Then the title comes, and the bar `t-gap` after it. The player runs in the app's own task, so these are the app's animations, not the system's task switch.
- *What the page has where the player's title and bar will be,* its header and a phone's tab bar, fades with the page, and those come once it has gone. The page behind the player isn't drawn, so a window that changes size has one picture to draw.
- *Closing*, everywhere, fades it away in `t-base` at its full size: one that shrinks bares the page behind as a bright frame around it. The controls go at once, since the video has already stopped. An Android phone that has to turn back goes to black first (140 ms) and turns behind that.

**Where mpv draws the glass (Windows)** it can't follow a movement frame for frame, so the player's controls only fade there and the sheet has its height at once. Everywhere else they rise into place too. The system's glass on a Mac is one frame ahead, which nobody sees on a way of a few pixels, but the whole player growing would show it, so there that only fades.

**Reduced motion:** nothing slides, grows, springs, glides or breathes, and the picks don't change by themselves. Things fade where they are, screens included, and artwork isn't carried.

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

- **Anything you press or type in is a capsule** (`r-full`): buttons, fields, pickers, chips, tabs, the search box. With only an icon in it, it's a circle.
- **Anything that holds content is a rounded rectangle**, rounder as it gets bigger: artwork 12, rows and groups 22, sheets 28.
- **A corner is the inner corner plus the gap between them,** so the two arcs share a centre. That's where the numbers come from:

| Inside | Gap | Outside |
|---|---|---|
| A 36 px pill (18) | 4 | 22: a 44 px capsule, a menu |
| Artwork (12) | 10 | 22: an episode, a download, the Up Next card |
| A 44 px circle (22) | 6 | 28: the player's sheet |
| A 56 px pill (28) | 4 | 32: the 64 px tab bar |

  To fit something into a corner, choose the gap; there's no other corner to choose. A focus ring is an outer shape too: the control's corner plus the 2 px between them.
- **No borders.** A group is a soft panel, not a frame; a hairline goes only between two of its rows. Glass has its edge of light (§2.4), and a picture a hair of light around it (half a pixel of white at 14 %), so a dark one still ends somewhere.
- **One set of icons** for every app: `src/components/Icons.tsx`, with the same paths in Android's `res/drawable`. Drawn on 24 units with a line of 2, round ends, and about 18 wide each, so they look the same size side by side. Outlines for what you can choose; filled for what plays (play, pause, skip) and for a heart or a bookmark that's on. The player uses the same ones on every platform, the Mac included.

## 4. Components

Each exists once per client and is reused, never restyled locally. On desktop and web they're in `src/components` and `src/styles.css`, on Android in `ui/components`.

### Things you press

| Component | Standard |
|---|---|
| Button | `primary` (near-white, the one main action of a view), `glass` (`fill-2`: everything beside it), `round` (icon only), `link` (words only). 44 high, or `sm` 36. Disabled = half see-through, can't be pressed. Busy = a spinner where the label was, at the same width; it does nothing then, but keeps the focus. Resume says how far along it is inside the button: a short line, then "52m left". One that removes something has its words in `danger`; the one that says yes to that is filled with it, its words in `on-accent`. |
| Round buttons | Watchlist (a bookmark, amber when on; films and whole shows only, first after Play), Watched (a tick, amber when on) and Favorite (a heart, `fav` when on) are round buttons wherever they turn up, on titles and on people, and answer at once; the icon pops when it's switched on. So are Download, Play from Start and More beside Play. |
| Open in Browser | One round button, the last of those on a title's or a person's page, with the arrow that stands for leaving the app (`OutIcon`). Its menu has their pages on TMDB and IMDb, then the server's others by name and, after a line, on Jellyfin's own website: only what the server gives, never a name without a page. It isn't there without the server. The page itself gets no row of logos or links. Which ones: `src/links.ts`, core `Links.kt`, with the same tests. |
| Icon button | 36 circle (44 on a phone, and over pictures). Always has a label (tooltip and accessible name). |
| Field | 44 high, capsule on `fill`, 20 px at the sides, text `fs-md`. Lighter under the pointer; the amber focus ring while you type in it, no other edge. The search field has its magnifier (18, `muted`) 16 px in and 12 before the text, and is an ordinary field in every other way, up to 640 wide. A password field has Show Password at its end. |
| Tabs | Several choices side by side: the header's places, seasons, the player's sheet, a setting with two or three short values. 36 px pills in a 44 px capsule, a lighter pill under the chosen one, which glides (§2.6). When they don't all fit, the row scrolls inside the capsule and fades out at that side, with the chosen one in sight. A season that's been watched has an amber tick, in room that's kept for it beside the name, so nothing moves when it comes; right after the capsule the Watched button marks the season that's chosen. |
| Picker | One of several, where they don't fit side by side: a 36 px capsule with the choice and two small arrows, and before them, where nothing else says it, what it's about in `muted` ("Audio English · TrueHD Atmos 7.1"). It opens a menu with an amber tick at the choice; on a phone, a sheet. Never the system's own drop-down. |
| Chip | A picker's shape for something that's on or off (Unwatched): `accent-soft` with amber words when on, `aria-pressed`. |
| Switch | On or off, at once. 44 × 26, knob 20, 3 px in; amber when on, white at 20 % when off; the knob leans the way it's about to go (23 wide) while it's pressed. At the right end of its row, and the whole row switches it. |
| Play in a circle | The triangle's centre of mass sits on the circle's centre, which puts its outline slightly right of centre and makes it look centred. That offset is drawn into the icon itself (`PlayIcon` in `src/components/Icons.tsx`, `ic_play.xml` on Android), so never nudge it again with padding or margins. |
| Tab bar | Phones only: a glass capsule floating 8 above the bottom edge and its inset, 16 from the sides, up to 520 wide, 64 high. Each place is an icon (22) over its name (`fs-2xs`); the current one is white and semibold on a lighter pill 4 px inside the bar, the rest are `muted`. The page fades out behind it. It steps aside while the keyboard is open (Android) and under the player; lists and messages leave room for it. |

### Pictures

| Component | Standard |
|---|---|
| Card | Poster 2:3 or landscape 16:9, `r-art`, with the name and one line under it, flush with the picture's edge, in `card-meta-h`. An episode's card says its show first. Until the picture is here a soft version of it (its BlurHash) fills the frame, and the picture fades in over that. Opens with a click, Enter or Space; its menu with a right-click, Shift+F10 or a long press (450 ms). In Continue Watching, which holds the next episodes too (one card for each show), a card plays instead. |
| … under the pointer | The picture grows to 104 % over a deeper shadow, and a shade at its foot holds a small Play on the left and the menu on the right (36 each), in the place of the line that shows how far along it is. The keyboard's focus brings them out too. On a touch screen there's neither: Play is on the title's page, and all of it in the menu. |
| Marks on a card | In the upper right corner a dark badge (24 high) with a white tick when watched, or the number of episodes left on a show. At the foot, 10 px in, a 4 px line with how far along it is, amber on white at 32 %. The line, "12m left" and Resume follow one rule: a title is in progress when it was left after its first 30 s and before its last 10 s (`carryOn`). |
| Row of cards | A heading (`fs-xl`) over a row that scrolls sideways. A heading that leads somewhere is the way there itself, with a chevron after it, and opens what the row shows more of: a library from “Recently Added” in that order, for that visit; there's no "See All" at the far end (on a TV there is, §5). With a mouse, a 44 px round arrow shows at a side that has more, in the page's margin, level with the middle of the pictures. |
| Alphabet | Down the side of a list sorted by title, from 80 titles on. Click a letter or drag along them; the list goes where you rest or let go, and a large round letter shows beside your finger. The letter of the top row is lit. Typing a letter goes there too. |
| Person | A round photo with the name and the part under it; their page has the whole photo, a heart, Open in Browser, and their titles in your library. |

### Lists and what's said

| Component | Standard |
|---|---|
| Group | Rows that belong together (Settings, what a title plays with on a phone): a heading (`fs-lg`), then a soft `panel` with `r-box` and no edge. A row is at least 56 high, with its words on the left (`fs-md`, weight 400; a second line in `muted`), and what you change it with on the right. On a phone a choice is the row itself: what's chosen in `muted`, with the arrows. A row you press lights up (`panel-2`). A hairline goes between two rows, 20 px in at both ends. What needs saying about all of them is under the group, in `muted`. A row that opens a page of its own has a chevron at its end, and before that, in `muted`, what's chosen behind it when that fits in a word or two. Once something behind it differs from how it came, it says "Custom", so nobody loses what they set. |
| Row with a picture | Episodes, downloads: the picture 10 px inside a row with `r-box`, and the row 10 px out past the page's line, so that the picture is on that line. `panel` under the pointer, `panel-2` while pressed. A download has a small Play in the middle of its picture, and the marks a card has. |
| Facts | What's known about a title, in a line with dots between: its rating with an amber star, year, length, genres and, last, its age rating, unless that's among the marks. After it the picture and sound it comes in, as quiet outlined marks (20 high, `r-xs`): 4K, Dolby Vision, TrueHD Atmos. |
| Menu | Thick glass, `r-box`, items 36 high and 4 px in, with an icon (18), growing from where it was asked for. Keyboard: arrows, Home/End, Esc closes and returns focus. Clamped inside the window. On a phone it's a sheet at the bottom, 8 px from the edges, `r-sheet`, items 48 high, with the title it's for, over a page dimmed by half. An item that removes something (Remove Download, Cancel Download) comes last, after a separator, in the `danger` colour. One shell (`components/Menu.tsx` on desktop and web, `Sheet.kt` on Android) is shared by every menu and picker. |
| Message (toast) | Bottom centre, thick glass, at least 44 high: a capsule on one line, still round on several. Info 3.5 s, error 7 s, gone at a click. One with something to do about it (Try Again) has a button and a cross 4 px in, and waits for an answer. `role=status` (info) / `alert` (error). Where the window has no room for it beside the update note, it goes over that. |
| Update note | One line of the same make: "Marquee 1.2 is ready", Not Now, and Restart to Update (Windows) or Update (Android), busy while Android takes the update. Bottom right; on a phone over the tab bar and as wide. It isn't shown in Settings, where About says the same, nor over the player, nor on Android while something is typed. On a TV there's none (§5). |
| Error line | A part of a page that couldn't be loaded, where it would have been: `panel`, `r-box`, a sign in `danger`, what failed ("Couldn’t load …") with the reason under it, and Try Again. `role=alert`. |
| Skeleton | Grey shapes matching the real layout (cards, rows, title header, episode rows). What holds them breathes as one, by its opacity only; on Android they're still. Nothing that moves is drawn again for every frame. Hidden from screen readers. |
| Empty page | In the middle: the page's icon (28) in a soft circle (72, `fill`), a short title (`fs-xl`, bold), then one or two sentences in `muted` (at most 380 wide) saying why it's empty and what goes there, and the action that fixes it if there is one (Clear Filters, Browse Libraries). A whole page that couldn't be loaded looks the same, with a warning sign in `danger`, the reason and Try Again. Inside a section (a season with no episodes, a person with nothing in your library) there's no circle and less space around it. |
| Spinner | 34 px, a ring of 3 (18 and 2 inside something) in white at 14 % with a quarter in amber, once round in 0.8 s. |
| Scroll bars | With a mouse or a trackpad, what scrolls (a page, a long menu, the people on the sign-in page) has one of ours, the same on every computer: a pill that floats over it, 6 px wide and 6 from the edge, white at 36 %, at least 48 long. Nothing ever moves aside for it: a page has the window's full width, whether it scrolls or not. It's there while that scrolls and for 0.9 s after, and while the pointer is near the edge. There it gets the capsule it runs in, as the header's highlight has (12 px wide), and is 8 px wide and lighter, more so while it's held. Drag it; a press beside it glides there. The system's own can't be relied on: on a Mac it changes from one that floats to one that takes 15 px as soon as a mouse is connected, while the app runs. Phones and tablets keep theirs (`src/scrollbars.ts`). |

### Choosing several

Episodes to download, downloads to pause or remove: wherever there's something to do with many of a kind at once. One design in two languages: `src/select.ts` and `components/SelectBar.tsx`, `ui/Selecting.kt` on Android. Which groups there are and what a press chooses is in `electron/downloadRules.ts` and core `Downloads.kt`, with the same tests.

- **Select**, a `glass sm` button with a tick in a circle at the end of the list's head, starts it. It's there when there's more than one to choose from. Select in a row's own menu starts it with that one chosen, and so does a click with ⌘ (Mac) or Ctrl (Windows).
- **Nothing moves,** neither when it starts nor while what's chosen changes: rows, heads and tabs keep their places, and a button whose words get a number is as wide as with one from the start.
- **A row** gets a mark on its picture, upper left and 8 px in, across from the watched badge: a white ring (24, 2 px thick, `bg` at 40 % behind it), and once it's chosen an amber circle with a tick in `on-accent`, which pops. The chosen ones keep a `panel`. Play and More step aside meanwhile and leave their room, no menu opens, and a press anywhere on the row chooses it or takes it out again. With Shift, or a long press on a touch screen, all from the last one up to there. One that can't be chosen is at 40 %, without a ring. For a screen reader the rows are checkboxes.
- **Groups** stand where Select was: that word in `muted`, then chips that choose many at once and are lit while all of theirs are. In a season All, Unwatched and Downloaded; among downloads All, Watched and each show with more than one here, by name. A group is there when it's for some of them and not for all.
- **The bar** says how many over a second line (how large they are together and what's free, in `warn` when they won't fit), after a cross and before what can be done with them. What there is to do goes by the list and not by what's chosen. An action that's for none of those chosen is disabled, and one that isn't for all of them says for how many: "Download 2". On computers and tablets it's thick glass, 56 high, in the middle and 24 above the window's lower edge, as wide as what's in it. On a phone the tab bar turns into it: the same glass in the same place, with actions that look as the tabs do. A tablet with large text gets the phone's. Messages go over it.
- **Removing asks once more,** in the bar itself and not in a window of its own: "Remove 3 downloads?" over "Frees 4.2 GB", Cancel and a filled Remove. A press in the first 400 ms was meant for the button that was there before, and does nothing.
- **It ends** with the cross, with Esc or Back (they leave the question first), when the screen is left, when there's nothing left to choose from, and as soon as what was asked for has begun, with a message that says so: "Downloading 5 episodes", "Removed 3 downloads". A show's other seasons can be gone to meanwhile, and what's chosen in this one stays chosen.

## 5. Layout

- **Header:** a line `nav-h` high, fixed, with nothing across it but three groups. Back and the logo on the left; Home and each library as tabs in the middle of the window; Downloads (where the app downloads), Favorites, Search and Settings in a glass capsule on the right. With more libraries than fit, the middle one scrolls. Over a picture at the top of a page there's a light shade behind it; once the page has scrolled under it, the page fades out there (§2.4). Back sits in the page's margin, so the logo lines up with what's under it, and keeps its place when there's nowhere to go back to (greyed in the Mac app, as in the Finder). The header leaves room for the system's window buttons: 92 px on the left on macOS, 150 px on the right on Windows and Linux.
- **Header on a phone:** no more than two round glass buttons, Settings on the right (except in Settings) and, further in than a tab's own page, Back on the left. A tab's page has its title on that line (Home has the logo), so there's one line at the top and not two. Once a page's heading has gone under the header, the header says its name.
- **Pictures at the top** (Home's picks, a title's page): edge to edge, shaded in the lower left where the words are and at the foot, where they turn into the page. Both have the same shade. On a phone the words are at the foot, so the shade only comes up from below. They scroll away slower than what's on them.
- **A title's page:** its logo, the facts, the marks, the overview, then Play with the round buttons beside it, then its pickers, at most 640 wide in the lower left. On a phone Play goes across the page with the round buttons in equal parts under it, and the pickers are a group of rows. In a low window (480 px or less, a phone held sideways) the words move up under the header, so Play is in sight without scrolling. An episode's page goes on with the other episodes of its season, the one you're on ringed in amber.
- **Pages:** `pad` side padding, content starts below the header.
- **Grids:** the library's fills columns at `poster-w`; rows scroll horizontally. A library is one list as long as it really is: only the rows near the window are in the page, and what comes into view is asked for in pages of 60. The filters above it keep to one line on a phone, which goes on past the edge.
- **Search** with nothing typed shows what you opened from it last, and under that suggestions from your library.
- **Settings** is one column of groups, at most 720 wide, in the middle of the window. It has what someone comes back for, about a dozen rows; a list that's set once (what to skip, the keyboard shortcuts) is a page of its own, one row away. Its gear stays lit there, and leads back.
- **Breakpoints:** desktop min window 960×600. Under 720 px wide (web and Android phones) the compact layout applies: the places move to the tab bar, cards size from the viewport. A tablet has the desktop layout, and on Android so has a screen from 560 wide that's under 440 high (a small phone on its side, small glasses): a bar at the top and one at the bottom would leave half of it.
- **Every screen (Android).** The layout comes from the window (`MqLayout`), never from the kind of device, and follows it while it's resized, turned or unfolded, without starting the page again. `pad` grows to keep words clear of a camera, of navigation buttons at the side and, on a TV, of the 5 % at its edges that it may cut off; the top and the bottom leave room for a window's title bar too (`WindowInsets.top`, `.bottom`). Home's picks are never higher than what's left above the tab bar.
- **On a TV (Android).** The same screens, laid out for three metres away and four arrows.
  - *How large:* a TV says it's 960 wide whatever its size, and at those sizes a couch has more than it needs. So there it's 1130 (`MqSize.tvWidth`, `forTv` in `ui/theme/Theme.kt`), which is 85 % of every size here. Seen from 2.6 m, about what most people have, words on a 55" TV are then 9 % smaller than on a phone in the hand, and on a 65" one 7 % larger; at 100 % it was 7 and 26 % larger. A button of 44 is 47 and 56 mm wide. A box that says it's wider keeps its own sizes from there on, and another resolution looks the same.
  - Everything keeps 5 % of the screen from each edge (`MqSize.tvEdge`), which a TV may cut off. Pictures go to the edge.
  - The header is there at the top of a page, steps aside once the page goes down (`MqMotion.base`), and is back with the focus.
  - *Home* (`ui/components/Stage.kt`) is the picks at its top and the first row whole under them; the picture goes on behind the row's heading. Going down, every row comes up to the same line and stops there, and over it is what the card with the focus is about: its picture, its logo or name, its facts and two lines of its overview. The words follow the focus after 110 ms and the picture 130 ms later, so going along a row doesn't flicker. A card under a pointer counts as well. A server with nothing to pick from begins with its first row, with the header over it. The note that the server can't be reached is the first thing on the page, with the header over it.
  - A row is one press up and down. It's entered at the card it had last, at first its first one. Its heading leads nowhere; See All is the last card.
  - A library's letters are at its side: Right from the last card of a line, Left goes on from the letter's first title.
  - What has the focus grows: a card to 108 %, any other control to 105 %, but by 4 at either side at most.
  - What's in Continue Watching is on the TV's own home screen too (`tv/TvHome.kt`): films and episodes only, ten at most, the last watched first. A card there has the picture it has in Marquee; one without lettering gets the title's logo at the bottom left, or its name, since the TV says what something is only once it has the focus. OK plays it straight away: the splash screen fades to the page's color and the film comes out of that, with nothing of Home in between.
  - Signing in takes no typing: the first server that's found has the focus, and a Quick Connect code comes right after it, with Use a Password under it. The card is 560 wide. The keyboard covers half of a TV, so it opens only with OK on the address.
  - Nothing floats over the rows and waits for an answer: the arrows can't get there. A new version is an amber dot of 8 on the gear, and the first row of Settings, which has the focus.
  - What takes a finger, a browser or a phone isn't there: links to websites, mobile data, choosing several. Downloads is in the header once there are some.
- **A window much wider than a picture:** past 2.9 times its height, the picture at the top of Home and of a title's page is that wide at the right, and comes out of the page's colour at its left (`--beside` in `src/styles.css`, `bannerPlace` on Android). Only a strip of it would show otherwise.
- **Nothing is ever wider than the window.** Long names wrap or end in "…"; a page that scrolls sideways is a bug.

## 6. Screen states

Every screen and every async section implements all four:

| State | Must show |
|---|---|
| Loading (first time) | Skeleton of the final layout. A spinner only for actions under a second or inside a button. |
| Loaded | The content. |
| Empty | Icon, title, why it's empty + the fixing action (§4 Empty page). |
| Error | An error line with Try Again; an empty page with a warning sign when it's the whole page. A failure is never shown as "No results". |

Plus:

- **What's known already shows at once.** Home and the libraries open with what they showed last time and are brought up to date in place (`src/kept.ts`; Android's saved replies). A title page opens with what the card it came from already knew. The rest arrives (§2.6).
- **One thing went wrong, one message.** When several parts of a title's page fail for the same reason, the page says so once, and what was still a grey shape goes. A picture that can't be fetched stays its soft version.
- **Watched, favorite, saved for later and progress** are kept in one place per app (`src/titles.ts`, core `Titles`): a change shows everywhere at once, before the server has answered, and goes back with an error toast if the server refuses.
- **Background refresh** (after playback ends, after 10 minutes away from Marquee, when the server is back) updates in place. If it fails, keep what's on screen; don't swap content for an error.
- **The server can't be reached:** keep the session, show errors per section, and recover without anyone pressing anything. A request or a picture that can't get through is the sign. Marquee then asks the server again by itself after a quarter of the time it has been away, at least 5 s and at most 30 s, only while it's on screen; at once when there's a network again, when it's looked at again, or when any other request gets through. A server that drops out again within 5 minutes of coming back is given longer each time (5 s, doubling, up to 5 minutes). Once it answers, everything on screen is brought up to date and what had failed is tried again. (`src/reach.ts` and `useViews` in `src/App.tsx`; `Connection` in `data/Offline.kt` and `ui/AppState.kt`.)
- **Home says when the server is away,** also when all of it could be shown from last time, once that has lasted 1.5 s: "Couldn’t reach your server" over "What you see is from last time. Marquee keeps trying." It comes in under the picks, which stay as they are. What an app finds out about the network while none of its windows is open doesn't count (`Connection.open` on Android).
- **Where there are downloads** (Android, Mac, Windows), Home shows a note in place of that: "You’re offline" or "Can’t reach your server", a sentence saying downloads play as usual, Go to Downloads (with the count) and Try Again. A downloaded title's page opens from its saved details.
- **What the server said, in words:** "The server ran into a problem (error 500)." rather than a bare number (`httpMessage`), and never a stack trace or an address.
- **Session expired (401):** go to sign-in with the server and user already filled in.

## 7. Navigation and input

- **Stack navigation.** Opening a screen pushes; back pops. Re-opening the current screen scrolls to top instead of pushing a duplicate. The last 5 screens stay alive with scroll position; the row something was opened from is where it was, also when another has come or gone above it meanwhile (`rows` in `src/navigation.ts`, Android's `Place.kt`). Library sort/filter is remembered per library.
- **Places** are Home, a library, Libraries, Search, Favorites, Downloads and Settings; a title, a person and a folder are inside one. The place that's lit in the header or the tab bar is the nearest one at or under the screen you're on. Choosing the place you're in goes back to its own page, or scrolls that to the top.
- **Tabs (phones).** The tab bar holds Home, Libraries, Search, Favorites and, where the app downloads, Downloads. Choosing one opens it over Home (so Back from it returns Home, or on the web to the page before, as browser back does). Libraries is a page of library tiles (the same tiles as Home's Libraries row, as many 240-wide columns as fit). Wide layouts have no tab bar and keep the header.
- **Back:** Esc / Backspace (desktop, web; not while typing), browser back (web), system back gesture (Android). On a TV, Back from further down one of the places leads up to the header first, and from there out. Esc in a filled field clears focus first, doesn't navigate. On the web the player, a menu and a sheet are steps of the browser's history too, so Back closes them.
- **Reload** has no button: ⌘R on the Mac (also in View), Ctrl+R or F5 on Windows, the browser's own on the web, pulling the page down on Android (by hand: a mouse's wheel and the arrows don't), and everywhere choosing the place you're in once you're at its top (not Settings or Downloads, which have nothing to ask the server for). All of the page is asked for again and updated in place, at the same scroll position; only the pick at the top of Home makes way for another. A 32 px round piece of glass with a ring in it, 8 px under the header, shows for at least 500 ms and until everything has come; on Android it follows the finger and fills up first. If the server can't be reached, a toast says so (Home has its own note).
- **Keyboard (desktop/web):** Ctrl/⌘ F search, Ctrl/⌘ , settings, Enter open, Shift+F10 or right-click actions. Once a title has the focus, the arrow keys move between titles as on a TV (`src/arrows.ts`); before that they scroll. Going back puts the focus on what was opened. Shortcuts are in Settings › Keyboard Shortcuts, where the player's own can be changed, and in tooltips. The Mac's menu bar has the same commands.
- **Keys while choosing several** (§4): Enter or Space chooses the one in focus, with Shift all up to there, Ctrl/⌘ A all of them, Delete (⌘⌫ too on a Mac) asks to remove them. Right goes from a row to the bar, Left and Up back to it. Select pressed with the keyboard goes to the first row, and at the end the focus is on Select again.
- **Whatever steers it, on Android** (`ui/Keys.kt`, `ui/Focus.kt`, `ui/Pointer.kt`): fingers, a keyboard, a remote, a game controller, a mouse, a trackpad or an air pointer, on a phone, a TV or glasses, reach everything. Nothing needs a finger.
  - *Where the focus is.* A page that opens has it on the main thing there is to do (Play, or a library's first title), and waits up to five seconds for that while it's loading (`MainFocusComes`), one that's come back to on what was opened from it. After scrolling by hand the next arrow goes on from what's in sight. Down goes from row to row past the headings; Up stops at them. Under a sheet the page stays as it is. A page chosen in the header or the tab bar leaves it there. Home's pick waits while it's on it. What has the focus and goes away (a card taken out of Continue Watching, or a film that has been watched) gives it to the next one first, and on a page that can't, to its main thing at the top of the page and to what's nearest further down; and a button at its end (the fastest speed) keeps it. After touching the screen the player's sheet has none until an arrow is pressed, which then starts at the chosen row.
  - *Buttons.* A or OK presses, B goes back, X, Menu, holding OK or a right click opens a title's menu, Start or Play plays it, Y searches, L1 and R1 go to the place beside this one, L2 and R2 (Page Up and Down, a remote's channels) turn the page, the second stick scrolls. A press that began before a menu came doesn't count in it. All of them are in docs/SHORTCUTS.md and, while something with buttons is connected, in Settings › Controls.
  - *A pointer.* What can be pressed lights up under it, and a card grows to 104 %, as with the focus (108 % on a TV). Dragging scrolls as a finger does. A name tip is centred over its button, or under it where there's no room, and never past the window's edge.
- **A keyboard or a remote control on Android** gets from the header down into the page and from the tab bar up into it (`leadsTo` in `ui/AppRoot.kt`): the page lies under both, so Compose finds nothing beyond them by itself. What it reaches in a list as high as the window comes clear of both (`rememberInView`).
- **Search** runs 250 ms after the last key. When the server knows no movie, show or collection with those letters, the ones that were probably meant are shown: written with other spaces or signs, in another order, or with a slip (one in a word of four letters, or of three when there are three words; two from eight letters on). Nothing says so, they're simply there (`src/near.ts`, core `Near.kt`, examples in `tests/examples/near.json`). Titles in Chinese are found by pinyin (whole, as far as it's typed, from a later character on, or the first letters) and in the other kind of characters, also when something else has the letters typed; they come after that, twenty at most (`src/pinyin.ts`, core `Pinyin.kt`, `tests/examples/pinyin.json`). What was found never waits more than a second for them. The empty page lists the last 8 searches something was opened from (kept on the device, gone after Sign Out).
- **Window title** follows the page: "Title · Marquee" (desktop and web document title).
- **A button on something that can be clicked itself** (Play and ⋯ on a card, ⋯ in a row) takes clicks at least 10 px past its own edge. What it's on doesn't move while the button is pressed, letting go beside it does nothing, and a menu it opens never comes up over it.
- **Pages on a TV** make way for each other: the old one goes into the page's colour (80 ms), then the new one comes out of it (170 ms), and nothing grows or is carried (`givesWay` in `ui/ScreenMotion.kt`). A picture that Home and the title's page both have stays, and only what's beside and under it changes. Everything there moves by a clock that waits for a late frame (`ui/EvenClock.kt`), so nothing jumps.
- **Light on a TV.** Its graphics chip fills the screen only a few times per frame, and its processor is several times slower than a phone's. So nothing covered is drawn, shades over a large picture are painted once and laid over it as one (`ui/components/Shade.kt`), what fades does so without a layer of its own (`fades`), nothing is blurred, and nothing moves while one only looks.
- **Focus:** every interactive element is reachable by keyboard and shows a 2 px `focus` outline with 2 px offset on `:focus-visible` only. On a TV it's 3 wide.
- **Actions menu items, in order:** Play/Resume · Play from Start · Open · Go to Show (episodes) · — · Mark as Watched/Unwatched · Add to/Remove from Watchlist (films and shows) · Add to/Remove from Favorites · Remove from Continue Watching (in that row) · — · Select (in a list where several can be chosen) · Download / Cancel Download / Remove Download (where the app downloads). Failures report through a toast.
- **Resume** starts where the title was left, by the rule in §4 (Marks on a card); otherwise the button says Play. After a long break it starts 10 s before that, to be back in the scene (`goesOnFrom` in `electron/playerInfo.ts`, core `Format.kt`): when the title was last started more than 3 hours ago, which is all the server knows. What a card or a button says stays exact.
- **Continue Watching** lets go of what's taken out of it, at once and on every device: a film until it's played again, a show until something of it is played or another of its episodes comes next. Nothing else about the title changes, so playing it from its page still resumes, and there's no Undo: the message says how it comes back. Jellyfin has no call for this, so the list is kept with the account's preferences there (`src/watching.ts`, core `Watching.kt`).
- **The watchlist** is a row on Home under Continue Watching: posters, the last one saved first, all of them in the row, and its heading leads nowhere. It comes once Continue Watching is there, so nothing moves down under a finger; with nothing saved, or when the server doesn't say, there's no row and no word about it. A title leaves it by being watched (marked unwatched again, it's back), and isn't in it while it's in Continue Watching. One that had been watched already can be saved to watch again, and leaves with the next time. It's kept with the title on the server, for each person, in the rating Jellyfin has for everyone and shows nowhere: what other apps use for "like" too, so what was liked there is in the row, at its end (`src/watchlist.ts`, core `Watchlist.kt`).
- **What comes next** is the next episode by season and number. Nothing follows a show's last Special. A Special placed inside a season plays in its place, and the season's next episode follows it.
- **Finding the server (Android).** While the sign-in page asks for one, it looks for Jellyfin servers on the network (UDP port 7359, core `Nearby.kt`): for 3 s, then again every 4 s as long as the page shows. Those that answer are listed over the address, each making room for itself as it comes. Nothing says that it's looking or that there's none, and nothing is asked of a server until it's chosen. Whoever is typing or has gone on to another button isn't interrupted.
- **Signing out** forgets the saved sign-in, the recent searches and what was kept from last time, and lands on "Who’s Watching?" for the same server.

## 8. Player

Same controls and behaviour on every client; only the engine differs (mpv on Windows, HTML5 video + hls.js on the web and the Mac, Media3 ExoPlayer on Android). `src/overlay` draws the controls on desktop and web, `player/` on Android.

**Opening.** The player opens at once: black, with Close, the title and the controls. The video's first picture comes out of the black (§2.6). Commands count from the first moment: a pause or a seek before the video is there happens when it is. Between episodes, and while a stream is replaced, the last picture stays rather than black.

**Ready before it's asked for.** A title's page is mostly opened to play what's on it, so what its Play button plays is made ready by itself once the page has come in (`useReady` in `src/play.ts`, `Detail.kt`; not on a metered connection on Android). Everywhere else, what a video needs is asked for when Play is about to be pressed: the pointer has rested on it for 100 ms, the keyboard or a remote control is on it, or it's being pressed (a finger that has been down for 40 ms and hasn't moved isn't there to scroll). In the same way a page's details, seasons and large picture are on their way while the pointer is on its card (`ahead` in `src/api/jellyfin.ts`; good for 10 s, and only until something changes). That's what the title page doesn't know already, how the server would have it played, and its subtitles; on the Mac and Android also the file's start and its index, and its first seconds (five on the Mac, one on Android). It's kept for two minutes and used once. The next episode is made ready the same way with a minute left, or as Up Next shows, once the one that plays has loaded to its end or ten seconds ahead. And the picture waits for nothing that can come after it: not for a downloaded title's news from the server, and for a subtitle file 400 ms at most (on Android not at all). Lines that take longer than 1.5 s are told of: "Loading subtitles…", or "Couldn’t load those subtitles", and the video plays on.

**Made of the app's own parts.** The player has the pages' type, corners, tabs, switches, icons and amber ticks; what differs is what a picture nobody knows asks for: see-through white (§2.1) and denser glass. Its own glass is rgb(30, 31, 37): at 34 % where mpv blurs the video behind it, 50 % where a browser does, 88 % where nothing can (Android); on a Mac it's the system's own (§11). Notes and statistics, which come and go, are nearly solid (90 %), and the timeline's preview, which lies over the bar, is solid.

**The top line**, where the pages have their header: Close in a 44 px glass circle where Back is, then what's playing (`fs-lg`, semibold) with the show and episode or the year under it (`fs-xs`), over a soft shade with no end to see. It says the show first, then "S1 · E2 · Slack Water".

**The desktop's window has no title bar:** the picture goes up to its edge. The system's own three buttons are on the top line, which is as high as the app's header then (64), and come and go with the controls. In full screen there are none. A Mac has them first on the left, with Close after them. On Windows they're the last 138 px on the right, as in the app's own window: 46 wide, a 10 px sign, white at 10 % under the pointer (20 % pressed), and Close in Windows' red. Where that line is empty it moves the window; a double click there makes it as large as the screen or gives it its size back, and a right click shows the window's menu on Windows.

**The bar**

- One glass panel floating at the bottom centre, `r-sheet`, about 96 high: one row of round buttons over a thin timeline. The play keys are in the middle (previous chapter, −10 s, play/pause, +10 s, next), and what else there is goes left and right of them. A button at the end of the row follows the bar's corner.
- The timeline: a 4 px track (6 px while dragged or pointed at) in white at 26 %, the loaded part at 18 % more, played in white, a mark cut into it at each chapter, and a 12 px knob that grows to 1.25 while dragged; the times beside it in `fs-2xs`. They follow a drag, both of them. On Android the timeline can have the focus, with a ring round its knob: Down from the buttons, and Up goes back. Pointing at it or dragging it shows the moment 8 px above the bar, so that no button is covered: a picture, the chapter's name, the time.
- **Pictures over the timeline** come from a file on this device first, then from the server's own (trickplay), then from the server's file. Out of a file the app makes them itself: it reads the index and, for each picture, only the last frame up to that moment that stands alone, so the picture is of the shot one lands in. One is made at a time, and where the pointer is now goes before where it was; the 60 newest are kept. The box is black and has its final size (what fits in 200 × 150) as soon as it's known that there will be pictures, and a picture stays until the next one is there. Nothing holds a place for a picture that won't come: a file without an index, a format the device can't decode, a server that doesn't send parts of a file, Dolby Vision's own colours and a video the server gets from elsewhere show the time alone. A server that's away is asked again after 5 s, when the pointer moves next.
- **A place that isn’t loaded begins at the key frame before it**, both where a video is resumed and where the timeline is let go or clicked: that’s there at once, and it’s the picture that showed over the timeline. The exact second takes loading and decoding everything from that key frame on, up to ten seconds of film. It stays the exact second when the place is loaded already, when the file is on this device, when the key frame is more than 12 s back, and when it would take a jump forward back behind where the video is. The ±10 s buttons, chapters, skipping and coming back after a lost connection are always exact.
- Sizes follow the pointer and the window:

| | Bar | Beside the play keys | Buttons |
|---|---|---|---|
| A mouse, from a 600 px window on | 640 wide | Sound on the left; audio & video, subtitles, fill and full screen on the right | 36, Play 48 |
| A TV | 640 wide | Audio & video on the left, subtitles on the right. No ±10 s (the arrows do that), no Close (Back does), nothing about the screen: Fill the Screen is a switch on the sheet's Video tab. | 40, Play 48, 10 from the bar's ends so that a ring fits; the title `fs-xl`, the times `fs-xs` |
| A finger, or a narrower window | As wide as there's room for, up to 640 | Audio & video on the left, subtitles on the right. What's about the screen (fill, full screen, picture in picture) is at the end of the top line, and sound on the device's own keys. | 44, Play 56 for a finger; smaller together where they don't fit |

- From the window's edge it stays clamp(20, 3.2vmin, 40); on a phone 8 held upright, where the pages have the tab bar, and 12 held sideways. On a TV it's the 5 % of its pages.
- **Full screen, one thing at a time** (`src/overlay/turn.ts`): the controls step aside (`t-fast`), the picture goes alone, and they come back once they're where they belong. Every way there goes through this: the key, the button, a double click, Esc, and on a Mac the window's own green button. Moved while they show they'd jump, since a window has its new size at once and the system then moves a picture of it.
- **Into full screen the picture is scaled to fit,** in one movement with the video playing in it, and it shrinks back into its window the same way (`electron/macFullScreen.ts`, `t-screen`, `ease-screen`, inside the half second macOS takes). A page without a video isn't scaled: its edges move the same way, and it's laid out for them on the way, never a step behind them. macOS on its own fades a picture of the window into one of the screen and stretches both, so a film doubles and bends. On Windows mpv's window goes there at once, as players do on Windows, and in a browser it's the browser's own way.
- Skips, volume, mute, delay and going through the tracks by key, wheel or double tap don't bring it: their note says it all, and the film is what someone looks at (`NOTED` in `electron/keys.ts`). If it's there already it stays for them. Arrows that move along the timeline bring it.
- It hides after 2.8 s without input while playing, never while paused, loading, scrubbing, with the sheet open or with a **mouse** resting on it (a finger leaves things "hovered" where it last was). The top line shows whenever it does. On Android it stays 5 s once a remote's focus is on it, and the picture has the focus again when it goes.

**Subtitles**

- They stay clear of the controls: while the bar shows they're above it, and above Skip and Up Next where those reach into the middle of the picture, only as far up as needed. They come down `t-base` after the bar starts to fade, so they never fall through it. While the timeline shows a preview they step aside, since it's right where they are. The preview goes once the timeline is let go of, until the pointer moves on: someone who clicks there and leaves the mouse wants to go on watching. Lines at the top of the picture go 8 px under the title in the same way, except in mpv, which can't move them.
- They stay with the picture: in a tall window they're drawn over it, not in the black below.
- The sheet that styles them doesn't cover them: they stand on its upper edge, 12 px above it. When that edge goes up they go first and it follows `gap` later, at the same speed; when it goes down they go with it; and when the sheet closes they come back down half of `t-base` into its fade. So it never runs over them, nor they through it. On a phone held upright it takes the bar's place and the picture moves up to the top line, held sideways the lines stay beside it. They wrap differently there, so they don't slide: they fade out (`press`) and come back where they belong. Words that wrap anew never move while they do.
- Lines at the same time and place never overlap: they're stacked into one block (two languages from one file, for example), the larger text on top.
- Styled ones (ASS, SSA) are drawn by libass everywhere, with their own colours, positions and fonts: those in the file first, then this device's (the web may not ask for them), then Marquee's stand-in. Letters no font has turn the track into plain subtitles rather than boxes. Size and delay apply to them; the other style settings don't, unless "Styled subtitles too" is on. Then they're words like the others, without the shapes some draw, and the same line once. The page says so, in words that hold either way, so the switch doesn't move when it's pressed.
- When the sheet pushes the lines at the bottom up into some at the top or in the middle, those give way (Android).
- The style (font, bold, italic, colour, background, outline, shadow) is a matter of taste: one set of choices for every video. How large they are and where they stand depends on the film, so those two stay with the movie or the show they were set in, and everything else starts at 100 % at the bottom.
- The outline goes around the letters with round corners, everywhere. In a browser that takes a drawing (`SubtitleLine` in `PlayerHost.tsx`): its own outline for text has spikes, and one made of shadows has steps.

**"What did they say?"** (`electron/said.ts`, core `Said.kt`): skipping back 10 s shows the subtitles for what's played again, up to where one came from and 2 s more; then they go.

- Only on a skip back by key, button, remote or double tap, when subtitles are off or only the forced ones are on. More presses add up, to half a minute; a minute back is for seeing it again. A skip ahead leaves them, a jump past the part or anywhere else ends them.
- They're in the language of the sound that's playing: the plain ones before the ones for the hard of hearing, never signs, songs or commentary. If the file doesn't say what language is spoken, there are none.
- Nobody has chosen them. The sheet still says Off, the server and the show's own choice don't hear of it, and nothing is said when they can't be had. Ones the server would have to read a whole film for, or convert the video for, aren't asked for. Choosing any subtitles meanwhile counts as always.
- It has no setting and isn't pointed out.

**Sound and picture that can't be played.** What's marked in the sheet is what's heard, always. Each engine picks tracks by the server's index, never by "the default one". A sound track the device can't decode is converted by the server; without the server, another track in the same language stands in, and if there's none the picture plays without sound and a note says why. A picture the device can't show counts as not opened: the server converts it, and a downloaded file says "It plays from the server when you’re connected."

**Quality** (`electron/quality.ts`, core `Quality.kt`): Auto, Original or a smaller version, which the server makes while it's watched.

- Auto plays the file as it is. When the connection brings less than the video takes, it goes down at the first real stop to the best size that fits (85 % of what the connection carried, sound included), and says so: "Switching to 720p for your connection". The next video on that server starts there for half an hour. It goes up again when a jump has to load anyway and the connection would carry more, never in the middle of a scene. Only a wait counts that the player itself puts down to the connection (mpv's `paused-for-cache`, a browser's `waiting`, Media3's `STATE_BUFFERING`), with less than three seconds loaded: a busy device stands still too. One after a jump doesn't count, and neither does a connection that's gone.
- The sizes, each with the most it takes: 4K 40, 1080p 20 and 10, 720p 4, 480p 1.5, 360p 0.7 Mbps. Only those below the file's own rate show, and none larger than its picture.
- It's the first row on the sheet's Video tab and opens a page of its own: Auto and Original on the left, with what the file is beside it ("4K HEVC · 58 Mbps"), the sizes on the right. A change goes on from the same place, and a pause stays a pause. It lasts until the player closes, for the episodes that follow too; what every video starts with is in Settings. Android has two of those, for Wi-Fi and for mobile data: a smaller one counts as soon as the phone is on that network, a larger one only where the video has to load anyway.
- When the server can't convert, the video plays as it is and a note says so. A downloaded file has no Quality row.
- While a smaller one plays, no pictures for the timeline are read out of the server's file: the connection has nothing left for them. The server's own still show. Subtitles that are pictures (PGS, VobSub) come burned into it, and without the file's own fonts styled ones get Marquee's stand-in.

**When something goes wrong**

- The stream stops coming: a spinner after 300 ms, "Reconnecting…" under it after about 5 s, and the video goes on by itself from the same place.
- The video can't be played at all: the player closes and a toast says why, with Try Again, which goes on from there.
- A track that can't be had: a note says so and the player goes back to the one before. A and S go on to the next one.

**On-screen notes** for every change: seeks added up while they keep coming ("Forward 30 s"), volume %, mute, subtitle delay, tracks by name, a chapter's name, "Skipped Intro". A capsule in the middle of the top line, at least 36 high, `fs-xs` semibold, up to 360 wide; under the title in a window narrower than 1024, where there's no room beside it. For 1.1 s plus 60 ms for each character past 20, so a longer one can be read; they wrap. A double tap's note is where the finger is.

**Keys** (`electron/keys.ts`; changed in Settings › Keyboard Shortcuts): Space or K play/pause · ←/→ 10 s (Shift 1 min) · ↑/↓ volume 5 · M mute · A audio · S subtitles · Z/X subtitles 0.1 s earlier/later · Enter skip / play next · N next episode · F fullscreen (fill/fit on Android) · I statistics · Q or Backspace close · Esc goes back a page in the sheet, then closes it, then leaves full screen, then closes the player. Held down, the ones that move or adjust something keep going; the others count once for each press. Media keys work too. The mouse wheel changes the volume one step per notch (2 %), trackpad deltas accumulated. A click plays or pauses, a double click is full screen.

**A remote, a controller and a mouse on Android** (`PlayerActivity.key`, `player/Touch.kt`): OK or A play/pause when it's let go (or takes what's offered) · holding it opens the sheet, at the tab that was on last · ←/→, L1/R1 10 s · L2/R2 1 min · ↑/↓ go to the controls · X or CC subtitles · Y or Menu sound and picture · Select fill · second stick volume · Previous/Next chapters, then the next episode · B or Back closes. A click plays or pauses, a double click fills the screen, the wheel is the volume, 5 % a notch; the pointer hides with the controls, and resting on the timeline shows the preview there while the subtitles step aside.

- *Arrows* (`player/Steer.kt`): one press goes 10 s at once, with its note. Presses within 700 ms of each other add up on the timeline, with its preview, and the video goes there once they've rested for 500 ms. Held down, an arrow runs along the timeline: a minute of film a second at first and twice that with every second, but never all of the film in less than 12 s, and it stops 10 s before the end. OK goes there at once, Back stays where the video is.
- *Back, one thing at a time:* where the arrows are leading, a page of the sheet, the sheet, Skip or Up Next with the focus, the controls while it plays, the video.
- *What's offered* (Skip, Up Next) has the focus ring while OK on the picture would take it. Up leads to it, and from there to the cross of Up Next; when it goes by itself, the picture has the focus.
- *A name tip* is over the button with the focus, so subtitles stand 28 higher meanwhile. Less and more in the sheet have none on a TV, since their name is beside them.
- *Leaving a TV's app* pauses, whatever Settings says about sound in the background, and the TV's home doesn't go on about the video. Coming back finds it as it was.

**The TV's own pace** (`player/ScreenRate.kt`, Android 12 and later): a film has 24 pictures a second, and a TV at 60 shows one longer than the next. Where the TV's setting for matching the frame rate says always, a video of five minutes or more asks for its own rate, as the server knows it. If the screen goes dark for that, the video waits with its artwork up until it's back (at most 5 s). Marquee has no setting for it. In every other case ExoPlayer asks for changes nobody sees.

**Touch** (`src/overlay/touch.ts`, `player/Touch.kt`):

- A tap shows the controls or hides them. A double tap on the left or right third goes 10 s back or ahead, and each further tap 10 s more, without the controls: so a single tap there waits 300 ms for a second one before it shows them. In the middle a double tap is full screen on the web, play/pause on Android.
- Dragging sideways moves through the video: across the whole picture is ten minutes, or all of something shorter. The bar shows where it leads, and the video goes there when the finger is up.
- Two fingers make the picture fill the screen or fit it back in (on a trackpad in the desktop apps too).
- Android: dragging up or down on the right half is the volume, on the left half the brightness. Browsers can't do either.
- A drag that starts within 16 of the edge belongs to the system. A drag never counts as a tap, and one the system takes over leaves the video where it was.

**The sheet:** Subtitles, Audio and Video. It belongs to the bar, whose buttons open it, so it stands on the bar: 8 above it, just as wide, with the same corners. It's as tall as what's in it, and its tabs (§4), with a cross at the end of their line, are at its foot: so they stay under the pointer while the upper edge goes where the next tab needs it (§2.6). It leaves the title and two lines of subtitles their room (560 at most) and scrolls beyond that. What's longer than its place opens with the chosen one in sight. Two columns: what to choose from on the left, how it should be on the right; one under the other where it's narrower than 580. On a phone held upright it has the bar's place and its width, on one held sideways it's 360 wide beside the picture and at most as high as the screen, comes in from its side (28 px), and the subtitles and notes move into what's left. What waits (the spinner) does so in what's left over it, and statistics beside it, from a 1280 px window on. What's in it has one label and one control per row: a tick in amber at the chosen track, tabs for two or three short choices, a switch, a slider, or less and more with how much between them. A tab holds what's used while watching, two to four rows beside its tracks, and no headings: *Subtitles* the delay and Appearance, *Audio* the speed (with the delay and the volume where the bar can't do that), *Video* Quality, Picture, Statistics and Fine Tuning. What's set once is a page further in, opened from its row (a chevron, "Custom" once it's changed): Appearance (how subtitles look, with Font one further; size and position come first, under This Movie or This Show), Quality, Fine Tuning (levels, frame, processing). There the rows come in groups with a quiet heading and no lines between them, and the foot has Back, the page's name and the cross. Esc and the system's Back go a page back too; with keys the focus goes along, to the chosen one or the first row, and back to the row that led there. Android has neither Font nor Fine Tuning: Media3 has nothing for them to set. Reset shows beside a label, or on a heading's line, once there's something to put back. No explanation line under a narrow label: it has no room beside its control and runs under it. A row's explanation shows on hover (the row's `title`), and what upscaling and the picture mode are doing is in Statistics. Tracks are named by language, title, format and channels ("English · TrueHD Atmos 7.1", "SDH"); a language nobody set goes by the track's name or number.

**Skipping** (`electron/segments.ts`, core `Segments.kt`): intros, recaps, previews, commercials and credits, where the server has marked them. Of a kind it hasn't marked, an episode's chapters named for it count ("Opening", "片头", "ED"; the examples both sides read: `tests/examples/chapters.json`) when they take 10 seconds to 4 minutes. The whole name has to say it: "Opening Night" is a part of the story, and so is a movie's "Opening". Where chapters have no names (none at all, a time, or "Chapter 3" among others like it), one of 80 to 100 s is the opening in the first half of an episode and the ending in the second, if at least two other episodes, and half of those around it, have one just as long there, and only one could be it. A server that can't say what's marked is asked again after 3, 10, 30 and 60 s. Each is a button, automatic or off (Settings › Skipping). Skipped automatically, a part is skipped once; going back into it shows its button.

**Up Next** comes up with credits or a preview that run to the end, else for the last 30 s: a card up to 380 wide with the next episode's picture, its name and number, and a cross to stay with this one. The card itself plays it. With "Play the next episode when one ends" on, a ring around the Play sign on the picture fills until it does, and the card counts the seconds. Skip (a 44 px glass capsule, `fs-md` semibold) and Up Next have one fixed place, 16 above where the bar sits at the right, whether or not the bar shows.

**Statistics** (I): one box under the title, two columns with what it is in `muted` and the fact beside it, in the app's own type, the same lines and words in every player: how it plays, picture (its size, codec, frames a second and HDR; or what the server made it from), size on screen, what decodes it, sound, what's loaded ahead, dropped frames, picture mode and upscaling. It stays for the next episode.

**Slow graphics (Windows):** when more than a fifth of the frames come too late for three seconds (left out, or without sound shown in slow motion), mpv draws more lightly (`marquee-lighter`, then `marquee-lightest` in `mpv.conf`) until Marquee quits. At the lightest our shaders are taken out, picture modes that are on excepted, and the controls use their plain material instead of glass.

**Progress** reports to Jellyfin on start, every 10 s, pause, seek and stop, so resume points match across clients. A report the server doesn't answer is given up after 10 s, so the ones behind it get through. Quitting or closing the window during a video saves the place first (2 s at most).

**Remembered:** volume, always; audio and subtitle choices, and the subtitles' size and position, for the movie or the show's other episodes; speed until the player closes.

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
- **Episodes** always carry their show's name where the show isn't on the page already: "Harbor Lights · S1 · E2 · Slack Water".
- **Formats** by the names people know: DD+, TrueHD Atmos, DTS-HD MA, H.264, HEVC (`electron/names.ts`, core `Names.kt`).
- **No developer instructions in release builds** (e.g. no "run npm …").

## 11. Platforms

### Downloads (Android, Mac, Windows)

One design in two languages: `electron/{downloads,downloadRules,following,smaller,fileFetch,pieceFetch,pieces,saveFile}.ts` and `download/` (`FollowJob.kt` is the job that looks for next episodes) + core `Downloads.kt`, `Following.kt`, `Smaller.kt`, `Fetch.kt`, `PieceFetch.kt`, `Pieces.kt`. Both are held to `tests/examples/{following,smaller,pieces}.json`. A browser can't save files into a folder the person chooses or play them with no connection, so the web version has none of this.

- **What:** movies and episodes the server lets the account download (`CanDownload`, never `IsRemote` sources): the original file from `/Items/{id}/Download` or a smaller copy (below), one at a time, with its text subtitles, a landscape picture, its chapters and what can be skipped (looked for again for a week, since servers find intros overnight). Before starting, the title plus what's still to come plus some room to spare (500 MB on a computer, 200 MB on a phone) must fit.
- **Going on from where it stopped:** the file comes down as `<name>.part`, and an HTTP range asks for the rest. The server is asked to compare the file with what's here already (`If-Range`, and the size), so a file that was replaced meanwhile starts over instead of two files ending up in one. What came down goes onto the disk for good every 32 MB, and that much is fetched again after a crash or a power cut.
- **Trying again:** while the server is away a download waits for it, however long that takes, and carries on by itself: waits grow from 5 s to 5 minutes, and end at once when there's a network again. 60 s without a byte counts as a lost connection. Only a server that keeps answering with errors (6 times in a row) or refuses the file, or a full disk, stops it, with the reason and Try Again.
- **States, in the words of the list:** "Waiting to start" · "1.2 GB of 4.8 GB · 6 min left" · "Waiting for a connection" · "Waiting for Wi-Fi" (phones) · "Waiting for the server" · "Paused · 1.2 GB of 4.8 GB" · "2h 14m · 4.8 GB" once it's here · the reason when it stopped · "Its drive isn’t connected".
- **In the app:** a round Download button beside Play with a ring that fills (a tick once it's here; both open Downloads), Download Season on a season, Download in a card's menu. The Downloads page lists them with art, a watched bar, one status line and a menu: Resume / Play, Play from Start, Pause / Resume / Try Now / Try Again, Open, Show in Finder or Explorer (desktop), then Select, and Remove Download or Cancel Download.
- **A show's next episodes** (`following`): the round Download button on a show's own page turns it on and off, and a line under the buttons says so for as long as it's on: "Keeps the next 3 episodes here until they’re watched", or what keeps them from coming. Three are kept: from the one the show is at, without watched ones, those removed by hand, and specials (unless it's those that are being watched). It looks when the app opens, when something has been watched, marked as watched or removed, and every few hours. Watched ones go once the player is closed and the server has heard of it. Only those that came by themselves ever go by themselves ("3 GB · Until watched" in the list), and Android's notifications don't mention them. One that's there already counts as it is, and one that was begun stays. On a phone they come over Wi-Fi only, whatever Settings says for other downloads, and a job of Android's looks for them every few hours without the app.
- **Smaller copies** (`smaller`): Settings › Downloads › Download Quality: Original, 1080p (6.7 Mbps) or 720p (4.4 Mbps); Jellyfin makes the picture smaller below 6 and 3 Mbps of video, so neither can be less. A file that wouldn't shrink by a quarter comes as it is. The server makes it with H.264 and AAC (six channels at most), with the sound that would play, and with subtitles that are pictures drawn into it if those would show; text subtitles come beside it, all of them. Tracks picked by hand that the copy doesn't have play from the server, when it's there.
- **A copy comes in pieces** (`pieces`, `pieceFetch`; HLS with fMP4), which are put into one MP4 behind an index with a line for each, so it jumps like any other file. The index is also the record of what's here: after a break it goes on with the next piece, if the server still makes the same ones, or starts over. Jellyfin begins anew at the key frame before that piece, and 10.10 and older then count the time from nothing again (their first piece says how far that is from the film): every piece gets its right time, and what comes twice is cut from the ones before. No time is below zero, which Android's player refuses. Its size is only known once it's here, so until then it's "about 1.2 GB".
- **Several at once** (§4, Choosing several): they start one after the other in the show's order, as with Download Season, and one that can't be started doesn't keep the others from it. Pausing, resuming or removing many is one change to the list, not one each.
- **Playing one** follows the same rules as a stream (§8). It always plays from the device; what the device can't play comes from the server when there's one. The next episode comes from the downloads when the server can't be reached.
- **Where you stopped** is kept with the download and sent to the server once it answers. The newer place wins, both ways.
- **They belong to a person** (server and user id): each account sees only its own, and signing out keeps them.
- **Only its own files:** each title has a folder of its own that Marquee made, never one with anything else in it, and removing a download deletes only what Marquee put there.

### Desktop

Electron 45, React 18, TypeScript, Vite. On Windows mpv plays everything directly and the player UI is a transparent overlay window (tied to mpv's through Windows APIs); on the Mac the web version's in-page player plays (below). Custom title bar (macOS traffic lights at 20,25; Windows/Linux caption overlay 64 high). Window remembers position, size and maximised state, and is never bigger than the screen it opens on. Release builds have no reload or devtools shortcuts.

- **Windows player** (`electron/playback.ts`, `playerWindow.ts`, `win32.ts`): each player has an mpv of its own, let go when the video is closed. The controls' page loads while mpv starts, and goes over the picture once mpv's window is there. mpv's window has a dark frame and Marquee's icon, and shares the app's taskbar button. The app is dark whatever the computer's own look, its menus, tooltips and dialogs too.
- **The Windows player's window** (`src/overlay/WindowFrame.tsx`, `playerWindow.ts`): mpv's has no title bar (`title-bar=no` in `mpv.conf`), so the controls' window lies over all of it, and what a title bar is for is asked for there and done to mpv's window: a press on the strip along the top, once the mouse has moved 4 px, is handed to mpv's window as one on its title bar, and Windows does the rest (snapping, restoring). The controls follow in the same frame, since Windows tells us of every move (`SetWinEventHook`). Windows 11 keeps an edge to size the window by outside the picture, on every side but the top; before that there's none. Where there's none the controls have a line 5 px thin, with the last 14 px of each side for the corner. Its corners are as round as Windows makes the window's (8), unless it's maximized or snapped. Where Windows doesn't draw transparency with the graphics card (before 11, in a virtual machine), the mouse goes through wherever nothing at all is drawn, so there the page has the least black there is over all of it (`veil`).
- **Controls that stop come back** (`electron/revive.ts`, on the Mac too): ones that crash at once, ones that hang after about 16 s, which is when Chromium gives a page up. Without them the player couldn't be paused, moved or closed. mpv starts once the program for the controls' page is there and not before: Windows hands a new program every line that's just being laid to another, and with the page's in mpv's hands too nobody hears that the page has gone.
- **Mac player controls on macOS 26 and later** (`electron/macControls.ts`, `electron/macGlass.ts`): the real Liquid Glass (NSGlassEffectView) sits in the main window over the video, and the controls are drawn in a transparent child window above it, the same size as the main window's content and moved with it. They can't share one window: since Electron 35 a window draws all its web pages into one layer at the bottom, so a native view anywhere in the window lands above every page. The controls window takes the keyboard but can't be the main window (`keepMainWindow`), so the video window stays that and its traffic lights keep their colour; its top 64 px let clicks through (`setIgnoreMouseEvents` with `forward`) to the traffic lights and the drag strip below. macOS rounds that window's corners even in full screen, where the main one's are square, so whatever reaches the edge (the shade behind the title) is drawn in the main page. Its page is given the keyboard before the window shows: macOS gives it to the first button of a window in which nobody has it, as if by Tab. macOS says before it takes the window into full screen or out of it (`NSWindowWillEnterFullScreenNotification`, `…WillExit…`), so the controls window is out of sight before it's given its new size and comes back when Electron says it's there. Menu commands that act on "the window" (Close Window, Minimize, Zoom, Toggle Full Screen) go to the main window when the controls are in front. Anything that touches the controls window checks it still exists: quitting closes it before the page stops sending. The glass views are in the window's content view, never inside the page's own view, and keep to the edge their control belongs to when the window changes size. As a video opens, the window takes the picture's shape first, then the title comes, then the bar. The controls window is kept for the next video, but between two there's nothing on it: macOS shows a window with whatever was on it last. So as a video closes the window is out of sight at once, and gone only when its page has drawn nothing.
- **Full screen on the Mac** (`electron/macFullScreen.ts`, with `objc.ts` and `place.ts`): AppKit asks a window's delegate whether it would rather animate this itself. Electron's doesn't answer, so the answers are added to its class before the first window is made. The window has the screen's size from the start and is shown as small as it was, then grows; on the way back it shrinks and only then gets its own size. A page with a video is drawn once for each. Any other is laid out anew on the way, in its own view inside the window, just ahead of the edges as they grow and just behind them as they shrink; on a Mac too slow for that (over 100 ms for a size) once, for the whole screen, before anything moves. The space, the menu bar and the green button are macOS's own. With reduced motion, or where one of the system's functions isn't there, macOS does it all as usual.
- **Dragging the window:** the header's empty space moves the window, and so do the sign-in page around its card and the player's top edge. Everything that can be pressed there is `-webkit-app-region: no-drag`. The setting is inherited, by `::before` and `::after` too, and where two boxes overlap the later one in the page wins, whatever its `z-index`: so what's laid over or under the header has to say it takes no part (`initial`; `none` counts as `no-drag`).
- **Permissions:** the page may use full screen and this computer's fonts (`local-fonts`, for styled subtitles) and nothing else (`limitPermissions` in `electron/main.ts`).
- **Downloads:** the main process fetches, so it carries on while the page changes. The folder is Settings › Downloads, by default `Marquee` in the system's Movies (Mac) or Videos (Windows) folder; Change Folder… checks that it can be written to, and what's already downloaded stays where it is. Titles are named as a media library would name them ("Show - S1 E2 - Episode", "Movie (Year)", made safe for Windows). A folder on a drive that's been unplugged counts as away, not as gone, and is found again by itself. The Dock or taskbar icon shows progress, and the computer stays awake while a file comes down. The list is `downloads.json` in the app's data folder; one that can't be read is kept beside it as `.unreadable`.
- **Files reach the page** through the `marquee-media://` scheme (with ranges, so seeking works). Windows gives mpv the file's path and adds the saved subtitle files; the Mac also saves embedded text subtitles, because its player can't read them out of every file.
- **Updates (Windows):** checked 15 s after the start and every 6 hours, 15 minutes after a check that failed. An update downloads by itself and is installed on Restart to Update or when Marquee closes.
- **Quitting** closes the window at once and saves a video's place first, for up to 2 s. Opening Marquee again in that time starts it afresh.
- **The Mac app** stays open without a window, as Mac apps do, and has the App, File, Edit, View and Window menus.

### Web
- Reuses the desktop renderer (`src/`) with a web shell in `src/web` and `web/index.html`; `IS_WEB` (`src/platform.ts`) is the only switch inside shared code. `src/web/bridge.ts` replaces `window.marquee`: preferences, per-show track choices and volume in localStorage, the Jellyfin session in **sessionStorage** (gone when the tab closes; never localStorage). A browser `<video>` can't send headers, so on the web direct-play, thumbnail and font addresses carry the token as `ApiKey` (never `api_key`, which Jellyfin 12 refuses). In the Mac app the main process adds the Authorization header to the page's requests to the server instead, so its addresses carry no token.
- **Playback** (`src/web/player.ts`): asks Jellyfin's PlaybackInfo with a device profile built from what the browser says it can decode. Direct play when it can, otherwise the server's HLS transcode played with hls.js (Safari: native HLS). On the Mac the app reads the original file ahead of the player, five minutes of it or 512 MB (a 32nd of the Mac's memory if that's less), and hands it on (`electron/readAhead.ts`). The fonts attached to a film are left out of that: the player is told that their part of the file is empty, and the page loads them by itself. If direct play fails it retries once as a transcode. **Dolby Digital, Dolby Digital Plus, DTS and TrueHD are decoded here** (`src/web/sound/`, on the Mac as in a browser): a worker reads the file through its index, hands the picture on as it is and the sound as FLAC (16 bits for Dolby Digital, 24 for the others), and `own.ts` feeds both to the `<video>` (Media Source Extensions), 30 s ahead or as much as the browser has room for. It counts as direct play. What it can't read (no index, another container, sound that changes in the middle) the server converts as before, only the sound. Switching audio, or turning on a picture subtitle (PGS, VobSub), restarts the stream at the same moment; text subtitles are drawn by the page with the player's subtitle style. The ones inside a file are read out of it, a few minutes ahead (`src/filmsubs.ts`): its index says where each line is. Only what the index leaves out comes from the server, which has to read the whole film for that, so it's asked once the video plays. The overlay UI is reused; the glass blur uses CSS `backdrop-filter`. On macOS 26 and later the Mac app puts the player's controls in their own view over the page (`electron/macControls.ts`) with the system's Liquid Glass (`NSGlassEffectView`, `electron/macGlass.ts`) behind each `[data-glass]` rect, so the glass is real and refracts the playing video; never imitate Liquid Glass in CSS. Controls get clear glass, slightly dimmed; panels of text are marked `data-glass="panel"` and get frosted glass, lightly dimmed (clear glass lets subtitles collide with their text; a heavy tint makes them a dark box). macOS drops the window buttons' position the first time the window comes back from the Dock, so the app sets it again whenever the window is shown, restored or leaves fullscreen. The in-page player upscales with AMD FSR 1 in WebGL 2 (`src/web/upscaler.ts`) when the picture is shown larger than the video, except for HDR. Without it (older macOS) the player keeps the frosted look. The Mac player lays out like a Mac player: the window shaped to the picture, and the window's own buttons first on the player's top line, with Close and the title after them; they stay where they are when a video opens. Volume tops out at 100 %, and settings a browser can't do (audio delay, gamma, aspect override, deband, deinterlace, styled-subtitle override) are hidden through `OverlayState.unsupported`.
- **Pictures over the timeline** (§8; `src/overlay/stills.ts`, `src/keyframes.ts`) are decoded with `VideoDecoder`, which browsers have only on secure pages (https, localhost, the desktop app's own scheme). On plain http a second, hidden `<video>` goes to each moment instead.
- **Routing:** each screen has a URL (`/library/:id`, `/item/:id`, `/search?q=`, `/settings`), browser back = app back, deep links work.
- No window chrome: header has no traffic-light/caption padding.
- Must work in current Chrome, Edge, Firefox and Safari; compact layout under 720 px.

### Android
- **Kotlin + Jetpack Compose, Media3 ExoPlayer.** Dolby and DTS sound goes, in this order, to a receiver or soundbar that takes it as it is, to a decoder of the device's own, and to Marquee's (`player/OwnSound.kt`, the same decoders as on the Mac), so the server never converts it, but for DTS and TrueHD in a transport stream, which Media3 doesn't find there. Untouched sound has one speed and a volume of its own, so at another speed it's decoded (`SoundOut` in `player/Engine.kt`), and M on a TV is the TV's own mute. DTS-HD with more than six channels isn't cut down to plain DTS for an output that takes no more: it's decoded (`SoundOutput.cutsShort`). An output that refuses twice what it said it takes gets it decoded until the player closes. If the TV changes to the film's frame rate, its receiver goes away with the picture, and the film is loaded once it's back (at most 3 s after the picture). Material 3 components themed entirely with Marquee tokens — dark, capsule controls, no Material colour roles left at defaults.
- Same screens and states; bottom-sheet actions menu on long-press; system back; edge-to-edge with insets; 48 dp targets.
- Player follows §8 including touch gestures, picture-in-picture, background audio off by default (never on a TV), media notification. A phone turns sideways for a video and back again afterwards; a tablet, a TV, a second screen and a window stay as they are.
- **Glass** (§2.4) blurs the page behind it from Android 12 on (`ui/Glass.kt`, drawn at a quarter of the size), and is solid before that and on a TV. Over video, which the app doesn't draw itself, it's nearly solid.
- **What clips what's in it:** `glassy` and `solidGlass`, `animateContentSize`, and `AnimatedVisibility` while it runs. Whatever may reach past a pane (a focus ring, a shadow, a preview over a slider) needs the pane as a layer of its own behind it (`Spacer(Modifier.matchParentSize().solidGlass(…))`). A picture on its way between screens is clipped at its own edges (`flies(…).clipToBounds()`), not at its place on the page.
- **Material's components** bring their own type, corners and colours: `MarqueeTheme` replaces them all. A `Text(style = TextStyle(…))` drops the app's font and line height; start from `LocalTextStyle.current`.
- **Subtitles:** ASS and SSA are drawn by libass (`io.github.peerless2012:ass-media`, the binding Jellyfin's Android TV app uses) in an overlay over the video, with the file's own fonts, colours and positions, using the fonts attached to an MKV and the phone's fonts for other scripts. Media3's own SSA parser ignores vertical margins, so two lines meant to sit apart land on top of each other; never fall back to it for styled subtitles, except for their words when "Styled subtitles too" is on (`AlsoAsWords` in `player/Engine.kt` gives the player both). Other text subtitles are drawn by Media3, through `StackingRenderersFactory` (`player/Subtitles.kt`), which joins cues at the same spot into one block.
- **A file's start and index, read ahead** (`player/Head.kt`): the player finds what it asks for first here already, and asks the server itself from where that ends. Fonts attached to a film lie between its start and its video, so the player is told that their part of the file is empty.
- **The fonts attached to a film** (`player/Fonts.kt`) come beside the video once it plays, when a styled track is on, and until then the video loads no more than four seconds ahead. libass keeps to the font it first drew a style in, so styled lines wait for them, 8 s at most.
- **Beginning at a key frame** (§8; `Kept` in `player/Reserve.kt`): the first time tracks are chosen for a video, its start moves back to the key frame; a jump on the timeline asks for it with `SeekParameters`. Media3 would take any place within the tolerance when there's no key frame in it, so `Kept` decides that itself.
- **Three lines of requests** (`MarqueeApp.kt`): pictures and downloads, what the pages ask, and videos with their subtitles. None waits for another's.
- **Minutes of a video ready** (`player/Reserve.kt`): five minutes ahead, or as much as fits in half of the memory the app may have and a sixteenth of the device's (400 MB at most). For a TV's box with 1 GB that's 60 MB, with 2 GB 120, as Google asks. A fifth of that, 30 s at most, is for what has just played, so going back is at once too. What the server converts is kept one minute ahead, since it makes it as it goes.
- **A subtitle file beside the video** (`player/SubtitleFile.kt`) is a source of our own that's never behind and never fails. With Media3's the picture waits for the file, and there's none without it.
- **A request for a video ends at once** when it's broken off (core `BreakOff.kt`). OkHttp by itself reads on for a tenth of a second to save the connection, and a player breaks off two or three before the first picture.
- **Pictures over the timeline** (§8): Media3's extractors read the file through an input of our own that leaps over what they skip (`player/Film.kt`), so the fonts attached to an MKV are never loaded, and Media3's `FrameExtractor` gets each frame as a film of one frame (`player/Stills.kt`), which takes no more than that frame.
- **Updates:** copies installed from the APK update themselves from GitHub releases, the same steps and words as the Windows app: check, download in the background (on Wi-Fi only; on mobile data, ask), a note at the bottom once it's ready (Update · Not Now), and an Updates row with Check for Updates and Release Notes in Settings › About. A failed check is tried again after 15 minutes, a download waits for Wi-Fi by itself, and Update is offered again when Android's own question got no answer within a minute. On a TV with Android 12 or later a version that's ready goes in by itself, 3 s after Marquee was left, as on Windows when it's closed: not while a video is still open in the player or a title downloads, not if Android would ask, and it's tried once per version. A release's APK must be named `Marquee-Android-<version>.apk`, signed with Marquee's key, under the tag `v<version>` that matches the app's `versionName`; the release workflow refuses anything else. It's attached as `Marquee-Android.apk` too, for one address that stays (`…/releases/latest/download/Marquee-Android.apk`). Debug builds and copies from Google Play never update themselves.
- **Release builds** are signed with Marquee's key, which never goes in the repo (`android/README.md`), and shrunk with R8. A baseline profile (`app/src/main/baseline-prof.txt`) and `androidx.profileinstaller` have the app compiled ahead of time on install, so scrolling is smooth from the first launch. Debug builds are much slower and aren't what people get.
- **Downloads in the background:** on Android 14 and later a transfer the person started (`DownloadJob`, a user-initiated data transfer job: no daily limit, and Android starts it again when the network is back), before that a `dataSync` foreground service. One notification shows progress; what's finished is gathered under it. Never Android's DownloadManager: from Android 17 it can't reach a server on the home network. Downloads wait for an unmetered network unless Settings › Downloads allows mobile data.
- **Nothing is backed up** to another phone or the cloud: sign-ins and downloads stay on this one.
- **Offline:** API GETs go through their own OkHttp cache (30 MB); when the server can't be reached, the last saved reply is used and `Connection.offline` is set, so screens show what they showed last time and Home says so with a way to Downloads. Sign-out clears the cache.
- Jellyfin direct play where ExoPlayer supports it, transcoding otherwise.
- Phone first; a tablet uses the wide layout, and so do a TV and glasses (§5, §7). The app is in a TV's launcher with a banner of its own (`drawable-xxxhdpi/banner.png`, from `npm run icons`), and needs neither a touchscreen nor one way up.
- On another screen (glasses, a monitor) the player opens where the app is and turns nothing.

## 12. Engineering

- TypeScript strict on desktop and web; Kotlin with explicit nullability on Android.
- **Before every push:** `npm run typecheck`, `npm test`, `npx vite build`, `node scripts/build-electron.mjs` and `npm run web:build` pass (Android: `./gradlew lint test assembleDebug`).
- **Tests:** rules that don't need a window (names, times, tracks, skipping, downloads, requests) have unit tests: `tests/*.test.ts` for what the desktop and web share, `android/core/src/test` for Android's counterparts. A rule that exists in both gets the same cases in both. What the apps ask of Jellyfin, and what they play from it, is checked with real servers, the newest version and the oldest we work with (`tests/server`). What needs a screen is checked against the fake one (HANDOVER, Testing tricks); the Windows player and installer by `tests/windows`, on a real Windows machine.
- **CI:** GitHub Actions runs these checks on pull requests and on pushes to main: `.github/workflows/ci.yml` for desktop and web, `.github/workflows/windows.yml` for the app on Windows, `.github/workflows/android.yml` for changes under `android/`.
- The desktop page's content security policy (`vite.config.ts`) names Marquee's own schemes (`marquee-thumbs:`, `marquee-media:`) wherever they're used: `*` doesn't cover a custom scheme, and a missing one fails quietly ("Failed to fetch", or a video that won't load).
- No raw colours or sizes outside token files. New async UI ships with its loading, empty and error states.
- One shared API layer per client for Jellyfin; error objects carry `status` so 401 can route to sign-in.
- **Signing requests:** only the ways Jellyfin 12 accepts. The `Authorization: MediaBrowser Client=…, Device=…, DeviceId=…, Version=…, Token=…` header everywhere a header can be sent (API calls, downloads, hls.js, mpv's `http-header-fields`, OkHttp on Android); `ApiKey=` in an address only where nothing can send a header (a web `<video>` or `<img>`). Never `X-Emby-Token`, `X-Emby-Authorization`, `X-MediaBrowser-Token`, `api_key`, the `Emby` scheme or the `/emby/` path prefix: Jellyfin 12 refuses them. The fake server (`scripts/mock-jellyfin.mjs`) refuses them too, and logs `refused old sign-in method` when something tries; `MOCK_LEGACY_AUTH=1` lets them through, as an older server does.
- **Device profiles** say which kinds of HDR each codec may be sent as they are (`VideoRangeType`), after Jellyfin's own web app: SDR everywhere; HDR10, HDR10+ and HLG where the screen or player shows them; Dolby Vision with an HDR10, HLG or SDR base layer, which plays as that layer; Dolby Vision profile 5 (`DOVI`, no base layer, green and purple without a Dolby Vision decoder) and profile 7 only where a decoder takes them. They also say which profiles and bit depths each codec may have, for every codec, so the server converts what a device can't show instead of sending it. Android takes these, and each codec's largest picture, from `MediaCodecInfo`.
- **Third-party binaries are pinned:** the Windows mpv build in `scripts/fetch-mpv.mjs` has a fixed release and SHA-256, and the script refuses a file that doesn't match. Moving to a newer build is a change of its own (`node scripts/fetch-mpv.mjs --latest` prints the next values), tested on Windows. mpv doesn't start without Vulkan's loader, which Windows itself doesn't have, so the script puts Electron's beside it.
- **Licenses:** `notices/` says what's inside Marquee and under which licenses; it ships with every app and is linked in Settings › About. After adding or updating a dependency run `npm run licenses`, and complete `THIRD_PARTY_NOTICES.md` by hand. Nothing under the GPL goes into the apps' own code (mpv is a separate program).
- Secrets: the access token is encrypted at rest (Electron `safeStorage`'s async calls, a key in Android's Keystore). Never log tokens.
- Branches: work on a feature branch, open a pull request into main, no force-pushes to shared branches. Pull request descriptions start with Before / After.

## 13. Review checklist

Copy into a pull request when it touches UI:

- [ ] Uses tokens only (colour, type, spacing, corners, motion)
- [ ] The same on all four apps, with the control §4 names for the job
- [ ] What's pressed is a capsule or a circle, what holds something a rounded rectangle; a corner is the inner one plus the gap (§3)
- [ ] No borders or lines around things; what floats is glass (§2.4), and never on other glass
- [ ] Starts on the page's line; nothing covers what it's about (a preview over buttons, a sheet over the subtitles it styles)
- [ ] Seen on a phone, a tablet and a desktop window, over a light picture and a dark one, and with large text on Android
- [ ] Loading, empty and error states present; refresh failures keep content
- [ ] Back returns to the same place
- [ ] Keyboard reachable, visible focus, accessible names (touch targets ≥ 48 dp on Android)
- [ ] Reduced motion respected
- [ ] Wording follows §10
- [ ] Checked on each platform it affects (macOS and Windows title bars for desktop), what's in or over the header with a real mouse
