<div align="center">

<img src="docs/logo.svg" alt="Marquee logo" width="160">

<h1>Marquee</h1>

<hr>

<h3>A beautiful Jellyfin player for Windows, Mac, the browser and Android</h3>

<p>
  <a href="https://github.com/GOD-YEH/marquee/releases"><img src="https://img.shields.io/badge/Download-Windows-0078D4?style=for-the-badge&logo=windows&logoColor=white" alt="Download for Windows"></a>
  <a href="#-android"><img src="https://img.shields.io/badge/Android-8.0%2B-3DDC84?style=for-the-badge&logo=android&logoColor=white" alt="Android 8.0+"></a>
  <a href="#-web-version"><img src="https://img.shields.io/badge/Web-Self--hosted-0EA5E9?style=for-the-badge&logo=googlechrome&logoColor=white" alt="Web version"></a>
  <a href="https://jellyfin.org"><img src="https://img.shields.io/badge/Jellyfin-10.9%2B-AA5CC3?style=for-the-badge&logo=jellyfin&logoColor=white" alt="Jellyfin 10.9+"></a>
  <a href="LICENSE"><img src="https://img.shields.io/badge/License-MIT-22C55E?style=for-the-badge" alt="MIT License"></a>
  <a href="https://github.com/GOD-YEH/marquee/stargazers"><img src="https://img.shields.io/github/stars/GOD-YEH/marquee?style=for-the-badge&logo=github&label=Stars&color=333" alt="GitHub stars"></a>
</p>

<p>
  <a href="https://github.com/GOD-YEH/marquee/actions/workflows/ci.yml"><img src="https://img.shields.io/github/actions/workflow/status/GOD-YEH/marquee/ci.yml?branch=main&label=Desktop%20%26%20web&logo=githubactions&logoColor=white" alt="Desktop and web build"></a>
  <a href="https://github.com/GOD-YEH/marquee/actions/workflows/android.yml"><img src="https://img.shields.io/github/actions/workflow/status/GOD-YEH/marquee/android.yml?branch=main&label=Android&logo=githubactions&logoColor=white" alt="Android build"></a>
  <img src="https://img.shields.io/badge/Electron-45-47848F?logo=electron&logoColor=white" alt="Electron">
  <img src="https://img.shields.io/badge/React-18-61DAFB?logo=react&logoColor=black" alt="React">
  <img src="https://img.shields.io/badge/TypeScript-5-3178C6?logo=typescript&logoColor=white" alt="TypeScript">
  <img src="https://img.shields.io/badge/Powered%20by-mpv-691F69?logo=mpv&logoColor=white" alt="Powered by mpv">
  <img src="https://img.shields.io/badge/Kotlin-Compose-7F52FF?logo=kotlin&logoColor=white" alt="Kotlin and Jetpack Compose">
</p>

</div>

---

**Marquee** is an Infuse-style Jellyfin client: big artwork, quality badges at a glance, and a player that remembers how you like to watch. It comes as four apps that share one design and one set of rules ([docs/STANDARDS.md](docs/STANDARDS.md)):

| | App | Video plays in | Get it |
|---|---|---|---|
| 🪟 | **Windows** | **mpv**, so MKV, HEVC, HDR, DTS / TrueHD and PGS / ASS subtitles play directly, without your server transcoding anything | Installer or portable exe from [Releases](https://github.com/GOD-YEH/marquee/releases) |
| 🍎 | **Mac** | The built-in player, the same one as the web version | Build and install it from this repo with `npm run mac` |
| 🌐 | **Web** | The browser; anything it can't decode, the server converts | `Marquee-Web-<version>.zip` from [Releases](https://github.com/GOD-YEH/marquee/releases), or [build it](#-web-version); serve it from any static host |
| 🤖 | **Android** | Media3 (ExoPlayer), with picture-in-picture and lock-screen controls | `Marquee-Android-<version>.apk` from [Releases](https://github.com/GOD-YEH/marquee/releases), or [build it](#-android) |

> [!NOTE]
> The mpv player is built on Windows window APIs, so the Mac app uses the browser-style player instead: files your Mac can't decode as they are (HEVC in MKV, TrueHD, picture subtitles) are converted by your server. On Linux the desktop app opens for working on the interface but doesn't play video yet.

<table>
<tr>
<td width="33%" valign="top">

### 🎬 Direct play everything
On Windows: 4K, HDR, Dolby Vision, lossless audio and styled anime subtitles, straight from your server at full quality.

</td>
<td width="33%" valign="top">

### 🧊 Frosted-glass controls
On Windows, a custom mpv shader blurs the video behind the player controls, for a native, polished feel.

</td>
<td width="33%" valign="top">

### ⏭️ Skip & Up Next
In every app: a button or automatic for intros, recaps, previews, commercials and credits (Jellyfin 10.10+), then the next episode with a countdown.

</td>
</tr>
</table>

## ✨ Features

| | |
|---|---|
| 🏠 **Home** | Rotating spotlight, Continue Watching with each show's next episode, Recently Added per library, and library tiles |
| 📚 **Libraries** | Poster grid with sort, genre filter and Unwatched toggle, smooth at any size, with letters to jump by |
| 🎞️ **Detail pages** | Backdrop and logo art, quality badges (4K / HDR / Dolby Vision / Atmos …), cast, and *More Like This* |
| 📺 **Series** | Season tabs and an episode list with progress and watched marks |
| 🎛️ **Before playing** | Pick the version, audio track and subtitles; Resume or Start Over |
| 🔍 **Search** | Movies, shows, episodes, collections and people, and your recent searches |
| ❤️ **Favorites** | Your favourite movies, shows, episodes, collections and people on one page |
| ▶️ **Playback** | Opens at once with the title's artwork, carries on by itself after a lost connection, and syncs resume points and watched status back to Jellyfin, so you can stop on one device and carry on with another |
| 🖼️ **Scrubbing previews** | A picture of each moment above the timeline while you point at it or drag, with the chapter's name: the server's trickplay images, or made from the video itself when there are none |
| 📶 **Quality** | Auto plays the original and changes to something smaller by itself when your connection can't keep up; or choose for yourself, from 4K at 40 Mbps down to 360p, in the player and in Settings |
| 🎧 **Remembered tracks** | Choose Japanese audio or other subtitles once, and the rest of the show plays the same way |
| 💬 **Subtitles** | Windows and web: pick from your installed fonts (Chinese, Japanese and Korean included, each previewed in its own typeface), size, colour, outline, shadow, position and delay; *Use my style* even overrides ASS |
| 🎨 **Styled subtitles** | ASS and SSA subtitles keep their own fonts, colours and signs, using the fonts attached to the video: mpv on Windows, libass in the browser on the web and Mac |
| 🌈 **Picture modes** | Standard, Vivid (richer colour, as Infuse shows it on a wide-colour screen) or Cinema (deeper midtones, like a TV's movie mode), in every player; HDR is left as it is |
| 🔬 **Upscaling** | Web and Mac: videos smaller than the screen are enlarged with AMD FidelityFX Super Resolution on the graphics chip, so edges stay crisp instead of going soft (switch in the player's Video settings) |
| 🫧 **Liquid Glass** | Mac (macOS 26+): the player's controls sit on the system's own clear glass over the video |
| ⌨️ **Your own keys** | Change any player shortcut in Settings: click it and press the new key |
| ⬇️ **Downloads** | Mac, Windows and Android: download movies, a whole season or the episodes you select to watch without a connection, into a folder you choose on a computer. Select also pauses, resumes and removes several at once. Downloads go on after a lost connection or a restart, and Skip works in them. Marquee opens offline, and where you stop syncs back once the server is there |
| 👆 **Touch** | Swipe to scrub, double-tap to skip 10 s, two fingers to fill the screen, in the Android app and in a browser; volume and brightness too on Android |
| 📱 **On Android** | Phones and tablets, picture-in-picture, notification and lock-screen controls, a keyboard's keys, updates itself from GitHub releases |
| 🔑 **Sign in** | Type your server's name or address and Marquee finds it, then pick yourself; password or Quick Connect (approve a 6-digit code in another Jellyfin app) |
| 🔄 **Updates** | Windows: the installed version updates itself from GitHub releases; the portable one tells you when a new version is out |

## 🚀 Getting started

### 🪟 Windows

> **Requirements:** Windows 10/11 x64 · Jellyfin **10.9** or newer

Download `Marquee-Setup-<version>.exe` (installs and keeps itself up to date) or `Marquee-Portable-<version>.exe` (runs from anywhere) from [Releases](https://github.com/GOD-YEH/marquee/releases).

To build from source you need Node.js 22:

```powershell
git clone https://github.com/GOD-YEH/marquee.git
cd marquee
npm install
npm run fetch-mpv     # downloads mpv into resources/mpv (or install mpv yourself and set its path in Settings)
npm run dev           # run with hot reload
```

On a Mac, build Marquee and install it in Applications (run it again after pulling or changing anything, to update the installed app):

```bash
npm install
npm run mac:signing   # once: a signing certificate in your login keychain
npm run mac           # → /Applications/Marquee.app, then opens it
```

With the certificate, macOS treats each new build as the same app. After an update it still asks for your password once, before Marquee may read its saved sign-in: choose Always Allow. On macOS 26 and later the player's controls sit on the system's Liquid Glass.

Build an installer and a portable exe:

```powershell
npm run dist          # → release/Marquee-Setup-<ver>.exe and release/Marquee-Portable-<ver>.exe
```

<details>
<summary><b>Packaging troubleshooting</b></summary>

- If `npm run dist` fails while extracting `winCodeSign` with *"Cannot create symbolic link"*, either turn on Developer Mode or extract that archive yourself into `%LOCALAPPDATA%\electron-builder\Cache\winCodeSign\winCodeSign-2.6.0`. The two macOS symlink errors are harmless.
- NSIS can't handle paths longer than 260 characters, so build from a folder with a short path.

</details>

### 🌐 Web version

The same app runs in a browser. Download `Marquee-Web-<version>.zip` from [Releases](https://github.com/GOD-YEH/marquee/releases) and unzip it, or build it yourself; then serve the files from any static host:

```bash
npm install
npm run web:build     # → dist-web/
```

Pages have real addresses (`/item/…`, `/library/…`, `/search?q=…`), so the host must answer unknown paths with `index.html` (the SPA fallback most hosts offer).

- **Same address scheme as your server.** A page served over https can't talk to an `http://` Jellyfin server, so serve both over https, or both over http on your own network.
- **CORS.** The browser calls your Jellyfin server directly. Jellyfin allows this by default; a reverse proxy in front of it must pass the CORS headers through, video included (upscaling reads the video's frames, which a browser allows only with CORS).
- **Playback.** Files the browser can decode play as they are; anything else (sound in AC-3, DTS or TrueHD, HEVC in most browsers, picture subtitles) is converted by the server, so its transcoding has to work.
- **Sign-in** lasts until the tab is closed. Video and thumbnail addresses carry your access token, because a browser video can't send it any other way.

### 🤖 Android

> **Requirements:** Android 8.0 or newer · JDK 17+ and the Android SDK to build

```bash
cd android
./gradlew assembleDebug   # → app/build/outputs/apk/debug/app-debug.apk
```

Each release has the app as `Marquee-Android-<version>.apk` on [Releases](https://github.com/GOD-YEH/marquee/releases), signed with Marquee's own key. Once installed, Marquee updates itself from those releases: it downloads a new version on Wi-Fi and asks before installing it. 0.3.0 was signed with a debug key, so Android won't install a later version over it: uninstall 0.3.0 once first. Releases also carry `Marquee-Android-<version>.aab`, the bundle Google Play takes; [docs/GOOGLE_PLAY.md](docs/GOOGLE_PLAY.md) says how to publish it, and [android/README.md](android/README.md#release-signing) how release builds are signed. Every change to `android/` is also built on GitHub: open the latest [Android build](https://github.com/GOD-YEH/marquee/actions/workflows/android.yml) and download `marquee-debug-apk` from its artifacts. Installing it needs *Install unknown apps* allowed for your browser or file manager. See [android/README.md](android/README.md) for how the app is put together and what isn't done yet.

## ⌨️ Player shortcuts

The same in every app (Android with a keyboard). Change any of them in Settings › Player Keys on a computer.

| Key | Action | Key | Action |
|:---:|---|:---:|---|
| <kbd>Space</kbd> | Play / pause | <kbd>A</kbd> | Cycle audio track |
| <kbd>←</kbd> <kbd>→</kbd> | Seek 10 s (<kbd>Shift</kbd>: 1 min) | <kbd>S</kbd> | Cycle subtitles |
| <kbd>↑</kbd> <kbd>↓</kbd> | Volume | <kbd>Z</kbd> <kbd>X</kbd> | Subtitle delay |
| <kbd>M</kbd> | Mute | <kbd>Enter</kbd> | Skip, or play the next episode |
| <kbd>F</kbd> | Fullscreen (Android: fill the screen) | <kbd>N</kbd> | Next episode |
| <kbd>I</kbd> | Stats overlay | <kbd>Esc</kbd> | Exit fullscreen / close |
| | | <kbd>Q</kbd> | Close |

## 🔧 How the players work

**Windows.** mpv plays in its own window, which has no title bar, so the picture goes up to its edge. The controls are drawn in a transparent window pinned above it (an *owned* window, set up with a couple of Win32 calls through [`koffi`](https://koffi.dev)), and they follow mpv as it moves, resizes and goes fullscreen. What a title bar is for is among them: minimize, maximize and close, and a strip along the top to drag the window by.

- **Frosted glass** — a window can't blur what's underneath it, so mpv does it. [`marquee-glass.glsl`](resources/mpv/shaders/marquee-glass.glsl) is a two-pass Gaussian blur that runs only inside the controls' rounded rectangles. The overlay reports those rectangles, with their current opacity, every frame through `glsl-shader-opts`. If the shader can't load, the controls fall back to a near-solid tint.
- **Picture modes** — [`marquee-colour.glsl`](resources/mpv/shaders/marquee-colour.glsl) applies Vivid or Cinema to the decoded picture before it's scaled; the app switches it through the same `glsl-shader-opts` as the glass.
- **Subtitles move up** while the controls are showing, so the bar never covers them. Style choices are remembered.
- **Icons** — Marquee's own, one set for every app ([Icons.tsx](src/components/Icons.tsx)).

**Web and Mac.** A `<video>` element plays the file as it is when the browser can decode it. Anything else the server converts to HLS, played through [hls.js](https://github.com/video-dev/hls.js) (its light build, loaded only when such a video starts). The controls are the same as on Windows; Marquee draws text subtitles itself so they take your style, and the server burns picture subtitles (PGS, VobSub) into the video.

**Android.** Media3 plays what the phone can decode and asks Jellyfin to transcode the rest. Playback runs in a media session service, so it carries on in picture-in-picture and answers the notification, lock screen and headset buttons.

## 🧪 Development

Design, UX and engineering rules shared by the desktop, web and Android clients are in [docs/STANDARDS.md](docs/STANDARDS.md). Read it before changing the UI. Where the work stands (open branches, what still needs testing) is in [HANDOVER.md](HANDOVER.md), and [CHANGELOG.md](CHANGELOG.md) lists every change.

| Command | What it does |
|---|---|
| `npm run dev` | Run the desktop app with hot reload |
| `npm run typecheck` | Type-check the project |
| `npm test` | Run the unit tests for the code the desktop app and the web version share (`npm test -- names` for some of them) |
| `npm run licenses` | Collect the licenses of everything inside Marquee again, after a dependency changed |
| `npm run mock` | Start a fake Jellyfin on `http://127.0.0.1:8097` (user `tester`, password `test`) with sample movies and shows, a generated video, SRT/ASS subtitles, chapters, marks for every kind of skip, trickplay thumbnails, Quick Connect, downloads and progress tracking. The top of the script lists switches to slow it down or make it fail |
| `npm run dist` | Build the Windows installer and portable exe |
| `npm run mac` | Build the Mac app and install it in Applications, replacing the copy there (`-- --no-open` to leave it closed) |
| `npm run mac:signing` | Make the "Marquee Local Signing" certificate in your login keychain, once, so `npm run mac` signs builds with it |
| `npm run icons` | Redraw the Windows and iPhone icons from `docs/logo.svg` |
| `npm run web:dev` | Run the web version with hot reload on `http://localhost:5174` |
| `npm run web:build` | Build the web version into `dist-web/` |
| `npm run web:preview` | Serve the built web version on `http://localhost:4174` |
| `./gradlew lint test assembleDebug` | In `android/`: lint, test and build the Android app |

- Set `MARQUEE_USER_DATA` to a folder to test with a separate profile.
- Set `MARQUEE_TEST_URL` to anything mpv can open (e.g. `av://lavfi:testsrc2`) before `npm run dev` / `npm start` to preview the player without Jellyfin.
- From the Android emulator, the fake Jellyfin is at `http://10.0.2.2:8097`.

<details>
<summary><b>Project layout</b></summary>

```
electron/                desktop app's main process
├── main.ts              windows, settings, encrypted session storage (safeStorage)
├── mpv.ts               mpv process + JSON IPC over a named pipe
├── playback.ts          stream resolution, track mapping, progress, skipping, next episode, glass rects, thumbnails
├── playerWindow.ts      pins the controls window above mpv's window
├── macControls.ts       the Mac player's controls and Liquid Glass (macGlass.ts)
├── downloads.ts         downloads (fileFetch.ts fetches one file, downloadRules.ts has the rules)
├── updater.ts           updates from GitHub releases
├── win32.ts             Win32 calls via koffi
├── http.ts              requests to Jellyfin          ┐
├── playerInfo.ts        player titles and thumbnails  │
├── segments.ts          what can be skipped           ├ shared with the web player
├── names.ts             languages, codecs, tracks     │
└── tracks.ts            remembered audio/subtitles    ┘
src/
├── api/jellyfin.ts      REST client and artwork helpers
├── screens/             app screens
├── components/          shared UI
├── motion.css           lengths and curves of everything that moves (motion.tsx, transition.ts)
├── overlay/             player controls (bar, timeline, settings sheet), used by Windows, the Mac and the web
└── web/                 web version: browser player, window.marquee stand-in, routing
web/index.html           web version's page (vite.web.config.ts builds it)
android/
├── core/                Jellyfin client, models and playback rules (plain Kotlin, tested on any JVM)
└── app/                 the Compose app, its player and the media session service
resources/mpv/           Marquee's own mpv profile, key bindings and frosted-glass shader
scripts/                 dev runner, mpv download, Electron build, Mac installer, icon renderer, licenses and the fake Jellyfin
tests/                   unit tests for the shared TypeScript (Android's are in android/core/src/test)
notices/                 what's inside Marquee and under which licenses; ships with every app
docs/STANDARDS.md        design and engineering rules for all the apps
docs/logo.svg            the logo (STANDARDS §2.7 lists the files made from it)
```

</details>

## 🔒 Privacy

Marquee collects nothing: no analytics, no crash reports, no ads. It talks only to the Jellyfin server you sign in to (and the Windows and Android apps ask GitHub for updates). The details are in the [privacy policy](docs/PRIVACY.md).

## 📄 License

Marquee's source code is **MIT** — see [`LICENSE`](LICENSE). Installer builds bundle mpv, which is GPL-licensed; see [`THIRD_PARTY_NOTICES.md`](notices/THIRD_PARTY_NOTICES.md) for mpv and the other components, their licenses and where their source lives.

Marquee is an independent Jellyfin client and is not affiliated with the Jellyfin project.

## 💜 Credits

Built by **Chai Chok Yuen**, with help from Claude (Anthropic) as a coding assistant.

<div align="center">
<sub>If Marquee makes your movie nights better, consider leaving a ⭐</sub>
</div>
