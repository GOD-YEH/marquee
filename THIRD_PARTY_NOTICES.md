# Third-party software

Marquee's own source code is MIT-licensed (see `LICENSE`). The installer and
portable builds also include the following software, under their own licenses.

## mpv (bundled in the installer, not in this repository)

- Video player engine, shipped as `resources/mpv/mpv.exe` and its DLLs.
- License: GPL-2.0-or-later. The Windows builds used here include GPL-3.0
  components (FFmpeg and libraries built with GPL options), so the bundled
  binaries as a whole are distributed under **GPL-3.0**:
  https://www.gnu.org/licenses/gpl-3.0.html
- mpv source code: https://github.com/mpv-player/mpv
- Source and build scripts for the exact Windows build: https://github.com/shinchiro/mpv-winbuild-cmake
  (the release tag is printed by `npm run fetch-mpv`).
- Marquee runs mpv as a separate program and talks to it over its JSON IPC
  interface; it does not link to mpv.

## Libraries in the app

| Component | License | Source |
|---|---|---|
| Electron | MIT | https://github.com/electron/electron |
| React, React DOM | MIT | https://github.com/facebook/react |
| koffi | MIT | https://github.com/Koromix/koffi |
| Fluent System Icons (`@fluentui/svg-icons`) | MIT, © Microsoft Corporation | https://github.com/microsoft/fluentui-system-icons |
| hls.js (web version and Mac app) | Apache-2.0 | https://github.com/video-dev/hls.js |
| JASSUB, the styled-subtitle renderer (web version and Mac app) | MIT | https://github.com/ThaUnknown/jassub |
| libass, FreeType, HarfBuzz, FriBidi and their dependencies, compiled to WebAssembly inside JASSUB | ISC (libass); FTL or GPL-2.0-or-later (FreeType); MIT (HarfBuzz); LGPL-2.1-or-later (FriBidi); others listed in the package | https://github.com/libass/libass, https://github.com/ThaUnknown/jassub (build scripts and sources of the exact build) |
| Liberation Sans, JASSUB's fallback font | SIL Open Font License 1.1 | https://github.com/liberationfonts/liberation-fonts |
| AMD FidelityFX Super Resolution 1 (EASU and RCAS), ported to WebGL for upscaling in `src/web/upscaler.ts` (web version and Mac app); the licence is repeated at the top of that file | MIT, © 2021 Advanced Micro Devices, Inc. | https://github.com/GPUOpen-Effects/FidelityFX-FSR |
| Android app: AndroidX and Jetpack Compose, Media3 (ExoPlayer), Kotlin standard library and kotlinx (coroutines, serialization) | Apache-2.0 | https://developer.android.com/jetpack/androidx, https://github.com/androidx/media, https://github.com/Kotlin |
| Android app: Coil (images) and OkHttp | Apache-2.0 | https://github.com/coil-kt/coil, https://github.com/square/okhttp |
| Android app: libass-android (`io.github.peerless2012:ass-media`), the styled-subtitle renderer | MIT | https://github.com/peerless2012/libass-android |
| Android app: libass, FreeType, HarfBuzz, FriBidi, Fontconfig, Expat and libunibreak, compiled into libass-android's native library | ISC (libass); FTL or GPL-2.0-or-later (FreeType); MIT (HarfBuzz, Expat); LGPL-2.1-or-later (FriBidi); MIT-style (Fontconfig); zlib (libunibreak) | https://github.com/peerless2012/libass-cmake (build scripts and the exact sources, as submodules) |

## Trademarks

Jellyfin is a trademark of its respective owners. AMD and FidelityFX are
trademarks of Advanced Micro Devices, Inc. Marquee is an independent
client and is not affiliated with or endorsed by the Jellyfin project, or by the
makers of any other media player.
