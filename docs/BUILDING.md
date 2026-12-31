# Building Marquee

For the desktop and web apps you need [Git](https://git-scm.com) and [Node.js](https://nodejs.org) 22. Start with:

```bash
git clone https://github.com/GOD-YEH/marquee.git
cd marquee
npm install
```

## Mac

```bash
npm run mac:signing   # once: makes a signing certificate in your login keychain
npm run mac           # builds Marquee, puts it in Applications and opens it
```

Run `npm run mac` again after a `git pull` to update it. The certificate lets macOS treat each new build as the same app. After an update it still asks for your password once, before Marquee may read its saved sign-in: choose Always Allow.

## Windows

```powershell
npm run fetch-mpv     # downloads mpv, once
npm run dev           # runs the app; it reloads as you change it
npm run dist          # makes the installer and the portable app in release/
```

<details>
<summary>When <code>npm run dist</code> fails</summary>

- *Cannot create symbolic link* while it extracts `winCodeSign`: turn on Windows' Developer Mode, or extract that archive yourself into `%LOCALAPPDATA%\electron-builder\Cache\winCodeSign\winCodeSign-2.6.0`. The two macOS links it complains about don't matter.
- The installer can't handle paths longer than 260 characters: build from a folder with a short path.

</details>

## Web

```bash
npm run web:build     # puts the site in dist-web/
npm run web:preview   # serves it on http://localhost:4174
```

[On your own web host](WEB.md) says how to put it online.

## Android

You need JDK 17 or newer and the Android SDK, or Android Studio, which brings both.

```bash
cd android
./gradlew assembleDebug   # → app/build/outputs/apk/debug/app-debug.apk
```

More in [Marquee for Android](../android/README.md).

## The sound decoders

`src/web/sound/sound.wasm` and `libmarqueesound.so` are built from [decoders/](../decoders) by GitHub, and are in the repo so that nobody needs the tools for it. After a change there, push a branch named `decoders/…`: `.github/workflows/decoders.yml` builds them, compares what they make of real Dolby and DTS sound with FFmpeg's own decoding, and puts them on that branch. With Emscripten and Android's NDK, `decoders/build.sh` does the same on your computer.

## Working on it

Read the [design and engineering rules](STANDARDS.md) before changing how something looks or behaves: all the apps share them. [HANDOVER.md](../HANDOVER.md) says where the work stands and what still needs testing, and [CHANGELOG.md](../CHANGELOG.md) lists every change.

You don't need a Jellyfin server. `npm run mock` starts a fake one on `http://127.0.0.1:8097` (user `tester`, password `test`) with made-up movies and shows, subtitles, chapters, thumbnails, things to skip, Quick Connect and downloads. From the Android emulator it's at `http://10.0.2.2:8097`. The top of [the script](../scripts/mock-jellyfin.mjs) lists switches that slow it down or make it fail.

| Command | What it does |
|---|---|
| `npm run dev` | Runs the desktop app, reloading as you change it |
| `npm run web:dev` | The same for the web version, on `http://localhost:5174` |
| `npm run mock` | Starts the fake Jellyfin |
| `npm run typecheck` | Checks the types |
| `npm test` | Runs the unit tests (`npm test -- names` runs some of them) |
| `npm run icons` | Draws the app icons again from `docs/logo.svg` |
| `npm run licenses` | Collects the licenses of everything inside again, after a dependency changed |
| `./gradlew lint test assembleDebug` | In `android/`: checks, tests and builds the Android app |

- `MARQUEE_USER_DATA=<folder>` runs the desktop app with a profile of its own.
- `MARQUEE_TEST_URL=<address>` opens the player with anything mpv can play, for example `av://lavfi:testsrc2`, without a server.

## Where things are

```
electron/       the desktop app's main process: windows, mpv, downloads, updates
                (http, playerInfo, segments, names and tracks are shared with the web player)
src/            the interface
  screens/      pages
  components/   what they're made of
  overlay/      the player's controls, on Windows, the Mac and the web
  web/          the web version's player and routing; sound/ plays Dolby and DTS
  api/          the Jellyfin client
web/            the web version's page
android/        the Android app: core/ (rules, plain Kotlin) and app/ (Compose, Media3)
decoders/       Dolby and DTS sound for the page and Android: a little C around parts of FFmpeg
resources/mpv/  Marquee's own settings and shaders for mpv
scripts/        building, icons, the fake Jellyfin, the README's pictures
tests/          unit tests, and checks of the real app on Windows and the Mac and with real Jellyfin servers
notices/        what's inside Marquee, and under which licenses
docs/           design rules, privacy and these pages
```
