# Marquee

A Jellyfin client for Windows in the style of Infuse. The UI is built with Electron and React, and video plays in mpv, so MKV, HEVC, HDR, DTS/TrueHD, and PGS/ASS subtitles play directly without the server transcoding them.

## Setup

```powershell
npm install
npm run fetch-mpv     # downloads mpv into resources/mpv (or install mpv yourself / set its path in Settings)
npm run dev           # run with hot reload
npm run dist          # build release/Marquee-Setup-<ver>.exe and a portable exe
```

Packaging notes (Windows):
- If `npm run dist` fails while extracting `winCodeSign` with "Cannot create symbolic link", either turn on Developer Mode or extract that archive yourself into `%LOCALAPPDATA%\electron-builder\Cache\winCodeSign\winCodeSign-2.6.0`. The two macOS symlink errors are harmless.
- NSIS can't handle paths longer than 260 characters, so build from a folder with a short path.

## Features

- **Home:** rotating spotlight, Continue Watching + Next Up, Recently Added per library, and library tiles.
- **Libraries:** poster grid with sort, genre filter, Unwatched toggle, and infinite scroll.
- **Detail pages:** backdrop and logo art, quality badges (4K / HDR / Dolby Vision / Atmos …), cast, and "More Like This".
- **Series pages:** season tabs and an episode list with progress and watched marks.
- **Before playing:** pick the version, audio track, and subtitles. Resume or Start Over.
- **Search:** movies, shows, episodes, collections, and people.
- **Playback (mpv):**
  - Direct play with the token sent in a header.
  - Resume points and watched status are reported back to Jellyfin.
  - **Skip Intro** (Enter) and **Up Next** (N) use Jellyfin 10.10+ media segments.
  - The next episode plays automatically at the end.

Player keys: Space pause · ←/→ 10 s (Shift: 1 min) · ↑/↓ volume · M mute · A audio · S subs · Z/X subtitle delay · Enter skip intro · N next episode · F fullscreen · I stats · Esc exit fullscreen / stop.

Requires Jellyfin 10.9 or newer.

## Player

mpv plays in its own window. The controls are drawn in a transparent window pinned above it (it's an owned window via a couple of Win32 calls through `koffi`), and they follow it as it moves, resizes and goes fullscreen.

- **Frosted glass:** a window can't blur what's underneath it, so mpv does it. `resources/mpv/shaders/marquee-glass.glsl` is a two-pass Gaussian blur that runs only inside the controls' rounded rectangles. The overlay reports those rectangles, with their current opacity, every frame through `glsl-shader-opts`. If the shader can't load, the controls switch to a near-solid tint.
- **Icons:** [Fluent System Icons](https://github.com/microsoft/fluentui-system-icons) (MIT, `@fluentui/svg-icons`), Windows 11's standard set. Only the icons used are inlined.
- **Subtitles:** pick the track, font (installed Windows fonts, including Chinese, Japanese and Korean ones, each previewed in its own typeface), size, bold/italic, colour, background, outline, shadow, position and delay. "Use my style" applies these to anime/ASS subtitles too. Subtitles move up while the controls are showing, so the bar never covers them. Style choices are remembered.
- **Test server:** `npm run mock` starts a fake Jellyfin on http://127.0.0.1:8097 (user `tester`, password `test`), with sample movies and shows, a generated video, SRT/ASS subtitles, intro/outro markers and progress tracking. Set `MARQUEE_USER_DATA` to a folder to test with a separate profile.
- **Dev preview without Jellyfin:** set `MARQUEE_TEST_URL` to anything mpv can open (for example `av://lavfi:testsrc2`) before `npm run dev` / `npm start`.

## Layout

- `electron/main.ts`: window, settings, encrypted session storage (`safeStorage`)
- `electron/mpv.ts`: mpv process + JSON IPC over a named pipe
- `electron/playback.ts`: stream resolution, track mapping, progress reporting, skip intro, next episode, glass rectangles
- `electron/playerWindow.ts`, `electron/win32.ts`: pins the controls window above mpv's window
- `src/overlay/*`: player controls (bar, timeline, settings sheet)
- `src/api/jellyfin.ts`: REST client and artwork helpers
- `src/screens/*`, `src/components/*`: the UI
- `resources/mpv/mpv.conf`, `input.conf`: Marquee's own mpv profile and key bindings (your global mpv config is left alone)

## License

Marquee's source code is MIT (see `LICENSE`). Installer builds bundle mpv, which is GPL-licensed; see `THIRD_PARTY_NOTICES.md` for mpv and the other components, their licenses and where their source lives. Marquee is an independent Jellyfin client, not affiliated with the Jellyfin project.

## Credits

Built by Chai Chok Yuen, with help from Claude (Anthropic) as a coding assistant.
