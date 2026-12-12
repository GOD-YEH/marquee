<div align="center">

<img src="docs/logo.svg" alt="Marquee logo" width="160">

<h1>Marquee</h1>

<hr>

<h3>A beautiful Jellyfin player for Windows — every format, no transcoding</h3>

<p>
  <a href="https://github.com/GOD-YEH/marquee/releases"><img src="https://img.shields.io/badge/Download-Windows-0078D4?style=for-the-badge&logo=windows&logoColor=white" alt="Download"></a>
  <a href="https://jellyfin.org"><img src="https://img.shields.io/badge/Jellyfin-10.9%2B-AA5CC3?style=for-the-badge&logo=jellyfin&logoColor=white" alt="Jellyfin 10.9+"></a>
  <a href="https://mpv.io"><img src="https://img.shields.io/badge/Powered%20by-mpv-691F69?style=for-the-badge&logo=mpv&logoColor=white" alt="Powered by mpv"></a>
  <a href="LICENSE"><img src="https://img.shields.io/badge/License-MIT-22C55E?style=for-the-badge" alt="MIT License"></a>
  <a href="https://github.com/GOD-YEH/marquee/stargazers"><img src="https://img.shields.io/github/stars/GOD-YEH/marquee?style=for-the-badge&logo=github&label=Stars&color=333" alt="GitHub stars"></a>
</p>

<p>
  <img src="https://img.shields.io/badge/Electron-33-47848F?logo=electron&logoColor=white" alt="Electron">
  <img src="https://img.shields.io/badge/React-18-61DAFB?logo=react&logoColor=black" alt="React">
  <img src="https://img.shields.io/badge/TypeScript-5-3178C6?logo=typescript&logoColor=white" alt="TypeScript">
  <img src="https://img.shields.io/badge/Vite-6-646CFF?logo=vite&logoColor=white" alt="Vite">
</p>

</div>

---

**Marquee** is an Infuse-style Jellyfin client for Windows. The interface is built with Electron and React, and video plays in **mpv** — so MKV, HEVC, HDR, DTS / TrueHD and PGS / ASS subtitles all play directly, without your server ever having to transcode them.

<table>
<tr>
<td width="33%" valign="top">

### 🎬 Direct play everything
4K, HDR, Dolby Vision, lossless audio and styled anime subtitles, straight from your server at full quality.

</td>
<td width="33%" valign="top">

### 🧊 Frosted-glass controls
A custom mpv shader blurs the video behind the player controls, for a native, polished feel.

</td>
<td width="33%" valign="top">

### ⏭️ Skip Intro & Up Next
Uses Jellyfin 10.10+ media segments, and the next episode plays automatically.

</td>
</tr>
</table>

## ✨ Features

| | |
|---|---|
| 🏠 **Home** | Rotating spotlight, Continue Watching, Next Up, Recently Added per library, and library tiles |
| 📚 **Libraries** | Poster grid with sort, genre filter, Unwatched toggle and infinite scroll |
| 🎞️ **Detail pages** | Backdrop and logo art, quality badges (4K / HDR / Dolby Vision / Atmos …), cast, and *More Like This* |
| 📺 **Series** | Season tabs and an episode list with progress and watched marks |
| 🎛️ **Before playing** | Pick the version, audio track and subtitles; Resume or Start Over |
| 🔍 **Search** | Movies, shows, episodes, collections and people |
| ❤️ **Favorites** | Your favourite movies, shows, episodes, collections and people on one page |
| ▶️ **Playback** | Direct play (token sent in a header), resume points and watched status synced back to Jellyfin |
| 🖼️ **Scrubbing previews** | A thumbnail of each moment above the timeline while you scrub (when the server has made trickplay images) |
| 🎧 **Remembered tracks** | Choose Japanese audio or other subtitles once, and the rest of the show plays the same way |
| 💬 **Subtitles** | Any installed font (CJK included, each previewed in its own typeface), size, colour, outline, shadow, position, delay; *Use my style* even overrides ASS |
| 🔑 **Sign in** | Password or Quick Connect (approve a 6-digit code in another Jellyfin app) |
| 🔄 **Updates** | The installed version updates itself from GitHub releases; the portable one tells you when a new version is out |

## 🚀 Getting started

> **Requirements:** Windows 10/11 x64 · Jellyfin **10.9** or newer · Node.js 20+ (to build from source)

```powershell
git clone https://github.com/GOD-YEH/marquee.git
cd marquee
npm install
npm run fetch-mpv     # downloads mpv into resources/mpv (or install mpv yourself and set its path in Settings)
npm run dev           # run with hot reload
```

Build an installer and a portable exe:

```powershell
npm run dist          # → release/Marquee-Setup-<ver>.exe and release/Marquee-Portable-<ver>.exe
```

<details>
<summary><b>Packaging troubleshooting</b></summary>

- If `npm run dist` fails while extracting `winCodeSign` with *"Cannot create symbolic link"*, either turn on Developer Mode or extract that archive yourself into `%LOCALAPPDATA%\electron-builder\Cache\winCodeSign\winCodeSign-2.6.0`. The two macOS symlink errors are harmless.
- NSIS can't handle paths longer than 260 characters, so build from a folder with a short path.

</details>

## ⌨️ Player shortcuts

| Key | Action | Key | Action |
|:---:|---|:---:|---|
| <kbd>Space</kbd> | Play / pause | <kbd>A</kbd> | Cycle audio track |
| <kbd>←</kbd> <kbd>→</kbd> | Seek 10 s (<kbd>Shift</kbd>: 1 min) | <kbd>S</kbd> | Cycle subtitles |
| <kbd>↑</kbd> <kbd>↓</kbd> | Volume | <kbd>Z</kbd> <kbd>X</kbd> | Subtitle delay |
| <kbd>M</kbd> | Mute | <kbd>Enter</kbd> | Skip intro |
| <kbd>F</kbd> | Fullscreen | <kbd>N</kbd> | Next episode |
| <kbd>I</kbd> | Stats overlay | <kbd>Esc</kbd> | Exit fullscreen / stop |

## 🔧 How the player works

mpv plays in its own window. The controls are drawn in a transparent window pinned above it (an *owned* window, set up with a couple of Win32 calls through [`koffi`](https://koffi.dev)), and they follow mpv as it moves, resizes and goes fullscreen.

- **Frosted glass** — a window can't blur what's underneath it, so mpv does it. [`marquee-glass.glsl`](resources/mpv/shaders/marquee-glass.glsl) is a two-pass Gaussian blur that runs only inside the controls' rounded rectangles. The overlay reports those rectangles, with their current opacity, every frame through `glsl-shader-opts`. If the shader can't load, the controls fall back to a near-solid tint.
- **Icons** — [Fluent System Icons](https://github.com/microsoft/fluentui-system-icons) (MIT), Windows 11's standard set. Only the icons used are inlined.
- **Subtitles move up** while the controls are showing, so the bar never covers them. Style choices are remembered.

## 🧪 Development

Design, UX and engineering rules shared by the desktop, web and Android clients are in [docs/STANDARDS.md](docs/STANDARDS.md). Read it before changing the UI.

| Command | What it does |
|---|---|
| `npm run dev` | Run with hot reload |
| `npm run typecheck` | Type-check the project |
| `npm run mock` | Start a fake Jellyfin on `http://127.0.0.1:8097` (user `tester`, password `test`) with sample movies and shows, a generated video, SRT/ASS subtitles, intro/outro markers, trickplay thumbnails, Quick Connect and progress tracking |
| `npm run dist` | Build the installer and portable exe |
| `npm run web:dev` | Run the web version with hot reload on `http://localhost:5174` |
| `npm run web:build` | Build the web version into `dist-web/` |
| `npm run web:preview` | Serve the built web version on `http://localhost:4174` |

- Set `MARQUEE_USER_DATA` to a folder to test with a separate profile.
- Set `MARQUEE_TEST_URL` to anything mpv can open (e.g. `av://lavfi:testsrc2`) before `npm run dev` / `npm start` to preview the player without Jellyfin.

### 🌐 Web version

The same app runs in a browser: `npm run web:build`, then serve `dist-web/` from any static host. Pages have real addresses (`/item/…`, `/library/…`, `/search?q=…`), so the host must answer unknown paths with `index.html` (the SPA fallback most hosts offer).

- **Same address scheme as your server.** A page served over https can't talk to an `http://` Jellyfin server, so serve both over https, or both over http on your own network.
- **CORS.** The browser calls your Jellyfin server directly. Jellyfin allows this by default; a reverse proxy in front of it must pass the CORS headers through.
- **Playback.** Files the browser can decode play as they are; anything else (most MKV with DTS or TrueHD audio, 10-bit H.264, picture subtitles) is converted by the server, so its transcoding has to work.
- **Sign-in** lasts until the tab is closed. Video and thumbnail addresses carry your access token, because a browser video can't send it any other way.

<details>
<summary><b>Project layout</b></summary>

```
electron/
├── main.ts           window, settings, encrypted session storage (safeStorage)
├── mpv.ts            mpv process + JSON IPC over a named pipe
├── playback.ts       stream resolution, track mapping, progress, skip intro, next episode, glass rects, thumbnails
├── playerWindow.ts   pins the controls window above mpv's window
├── tracks.ts         remembers audio/subtitle choices per show
├── updater.ts        updates from GitHub releases
└── win32.ts          Win32 calls via koffi
src/
├── api/jellyfin.ts   REST client and artwork helpers
├── overlay/          player controls (bar, timeline, settings sheet)
├── web/              web version: browser player, window.marquee stand-in, routing
├── screens/          app screens
└── components/       shared UI
web/
└── index.html        web version's page (vite.web.config.ts builds it)
resources/mpv/
├── mpv.conf          Marquee's own mpv profile (your global mpv config is left alone)
├── input.conf        key bindings
└── shaders/          frosted-glass shader
```

</details>

## 📄 License

Marquee's source code is **MIT** — see [`LICENSE`](LICENSE). Installer builds bundle mpv, which is GPL-licensed; see [`THIRD_PARTY_NOTICES.md`](THIRD_PARTY_NOTICES.md) for mpv and the other components, their licenses and where their source lives.

Marquee is an independent Jellyfin client and is not affiliated with the Jellyfin project.

## 💜 Credits

Built by **Chai Chok Yuen**, with help from Claude (Anthropic) as a coding assistant.

<div align="center">
<sub>If Marquee makes your movie nights better, consider leaving a ⭐</sub>
</div>
