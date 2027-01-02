# Third-party software

Marquee's own source code is MIT-licensed (see [`LICENSE`](../LICENSE)). The apps also include the
software below, under its own licenses. Their full texts are in [`LICENSES.txt`](LICENSES.txt), and
both files come with every copy of Marquee: the Windows installer and portable version, the Mac app,
the Android app and the web version.

## mpv (Windows only; not in this repository)

- The video player on Windows, shipped as `mpv/mpv.exe` and its DLLs.
- License: GPL-2.0-or-later. The builds used here include GPL-3.0 components (FFmpeg and libraries
  built with GPL options), so the bundled binaries as a whole are distributed under **GPL-3.0**:
  https://www.gnu.org/licenses/gpl-3.0.html. The text ships next to them.
- mpv's source code: https://github.com/mpv-player/mpv
- Source and build scripts for the exact Windows build: https://github.com/shinchiro/mpv-winbuild-cmake
  (its release is named in `mpv/SOURCE.txt`).
- Marquee runs mpv as a separate program and talks to it over its JSON IPC interface; it does not
  link to mpv.

## In the desktop apps and the web version

| Component | License | Source |
|---|---|---|
| Electron (desktop) | MIT; Chromium and its parts under their own | https://github.com/electron/electron |
| electron-updater and the packages it uses (Windows) | MIT, ISC, Blue Oak 1.0.0, Python-2.0 | https://github.com/electron-userland/electron-builder |
| koffi (desktop) | MIT | https://github.com/Koromix/koffi |
| React, React DOM | MIT | https://github.com/facebook/react |
| hls.js (web version and Mac app) | Apache-2.0 | https://github.com/video-dev/hls.js |
| JASSUB, which draws styled subtitles (web version and Mac app) | MIT | https://github.com/ThaUnknown/jassub |
| Inside JASSUB, compiled to WebAssembly: libass, FreeType, HarfBuzz, FriBidi, libunibreak, Brotli | ISC (libass); FreeType License; MIT-style (HarfBuzz, Brotli); LGPL-2.1-or-later (FriBidi); zlib (libunibreak) | https://github.com/libass/libass; build scripts and the exact sources: https://github.com/ThaUnknown/jassub |
| Liberation Sans, JASSUB's fallback font | SIL Open Font License 1.1 | https://github.com/liberationfonts/liberation-fonts |
| FFmpeg 9.1's decoders for Dolby Digital, Dolby Digital Plus, DTS and TrueHD, and its FLAC encoder, in `sound.wasm` (web version and Mac app) | LGPL-2.1-or-later; built without its GPL parts | https://github.com/FFmpeg/FFmpeg/tree/n9.1, unchanged; what's built around it, and how to build it again: [decoders/](https://github.com/GOD-YEH/marquee/tree/main/decoders) |
| AMD FidelityFX Super Resolution 1 (EASU and RCAS), ported to WebGL in `src/web/upscaler.ts` (web version and Mac app) | MIT, © 2021 Advanced Micro Devices, Inc. | https://github.com/GPUOpen-Effects/FidelityFX-FSR |
| Unicode's data on how Chinese characters are read and simplified, as ICU has it, in `shared/pinyin.txt` | Unicode License v3 | https://github.com/unicode-org/icu |

## In the Android app

| Component | License | Source |
|---|---|---|
| AndroidX, Jetpack Compose and Media3 (ExoPlayer) | Apache-2.0 | https://github.com/androidx/androidx, https://github.com/androidx/media |
| Kotlin, kotlinx.coroutines and kotlinx.serialization | Apache-2.0 | https://github.com/Kotlin |
| OkHttp and Okio | Apache-2.0; OkHttp's list of public suffixes is under MPL-2.0 | https://github.com/square/okhttp, https://github.com/square/okio |
| Coil and Accompanist | Apache-2.0 | https://github.com/coil-kt/coil, https://github.com/google/accompanist |
| Guava, and the JSpecify, Error Prone, J2ObjC, JSR 305 and Checker Framework annotations | Apache-2.0; MIT (Checker Framework) | https://github.com/google/guava |
| FFmpeg 9.1's decoders for Dolby Digital, Dolby Digital Plus, DTS and TrueHD, and its FLAC encoder, in `libmarqueesound.so` | LGPL-2.1-or-later; built without its GPL parts | https://github.com/FFmpeg/FFmpeg/tree/n9.1, unchanged; what's built around it, and how to build it again: [decoders/](https://github.com/GOD-YEH/marquee/tree/main/decoders) |
| libass-android, which draws styled subtitles | MIT | https://github.com/peerless2012/libass-android |
| Inside libass-android: libass, FreeType, HarfBuzz, FriBidi, Fontconfig, Expat, libunibreak | ISC (libass); FreeType License; MIT-style (HarfBuzz, Fontconfig, Expat); LGPL-2.1-or-later (FriBidi); zlib (libunibreak) | build scripts and the exact sources, as submodules: https://github.com/peerless2012/libass-cmake |
| Unicode's data on how Chinese characters are read and simplified, as ICU has it, in `shared/pinyin.txt` | Unicode License v3 | https://github.com/unicode-org/icu |

## Trademarks

Jellyfin is a trademark of its respective owners. Dolby, Dolby Digital, Dolby Digital Plus, Dolby Atmos
and TrueHD are trademarks of Dolby Laboratories, DTS and DTS-HD of DTS, Inc. AMD and FidelityFX are trademarks of Advanced Micro
Devices, Inc. Marquee is an independent client and is not affiliated with or endorsed by the Jellyfin
project, or by the makers of any other media player.
