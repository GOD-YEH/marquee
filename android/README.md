# Marquee for Android

The Android client for Marquee, a Jellyfin player. It follows `docs/STANDARDS.md`: same tokens,
screens, states and wording as the desktop app, built with Kotlin, Jetpack Compose and Media3.

## Build

Needs JDK 17 or newer (CI uses 21) and the Android SDK. The build compiles against Android 37.1,
which the Android Gradle plugin downloads by itself, and targets Android 16 (API 36).

```
./gradlew lint test assembleDebug
```

The debug APK lands in `app/build/outputs/apk/debug/`. CI runs the same command, plus a release
build to catch R8 problems, on every push that touches `android/` (`.github/workflows/android.yml`)
and keeps the debug APK as a download. Debug builds aren't optimised and scroll noticeably worse;
judge speed on a release build.

## Release signing

Release builds (`./gradlew assembleRelease bundleRelease`) are signed with Marquee's key, which is
never in the repo. The build reads four values from environment variables, or else from
`~/.gradle/gradle.properties`:

| Name | What |
| --- | --- |
| `MARQUEE_KEYSTORE` | Path to the keystore (on the Mac that makes releases: `~/.android/marquee-release.jks`) |
| `MARQUEE_KEYSTORE_PASSWORD` | Its password |
| `MARQUEE_KEY_ALIAS` | `marquee` |
| `MARQUEE_KEY_PASSWORD` | The key's password (the same as the keystore's) |

Without them a release build still works but is unsigned. The release workflow gets the same values
from the repository's secrets, with the keystore itself as `MARQUEE_KEYSTORE_BASE64`, and attaches
the signed APK and the `.aab` for Google Play to the release. If those secrets are missing it falls
back to a debug build and says so in a warning.

Keep a copy of the keystore and its password somewhere safe besides that Mac. Every update must be
signed with the same key, or Android refuses to install it over the copy people have.
[docs/GOOGLE_PLAY.md](../docs/GOOGLE_PLAY.md) covers publishing on Google Play.

## Layout

- `core/` is plain Kotlin with no Android code: the Jellyfin client, models, formatting and the
  playback rules (device profile, track picking, skipping, Up Next, trickplay tiles, downloads).
  Its tests run on any JVM.
- `app/` is the Android app:
  - `ui/theme` holds the tokens from STANDARDS §2 (colours, type, spacing, sizes, radii, motion).
  - `ui/components` holds the shared controls, cards and loading, empty and error states.
  - `ui/screens` holds Home, Library, Detail, Search, Favorites, Person, Downloads, Settings and
    Sign-in.
  - `ui/Motion.kt`, `ScreenMotion.kt` and `Carry.kt` hold everything that moves, `Glass.kt` the
    blurred panels.
  - `player/` holds the player: its model and engine (`PlayerModel.kt`, `Engine.kt`), the dock and
    its sizes (`Dock.kt`, `Frame.kt`), touch, prompts, the sheet, subtitles and the media session.
  - `download/` holds downloads: the list and the downloader (`Downloads.kt`) and what keeps them
    going in the background (`DownloadJob.kt`, and `DownloadService.kt` before Android 14).
  - `update/` holds the app updating itself.
  - `data/` keeps the session (token encrypted with the Android Keystore), preferences, and the
    cache of server answers that lets the app open offline (`Offline.kt`).

## What it does

- **Sign-in** finds the server from a name or an address (https, redirects, the usual ports), asks
  who's watching, and takes a password or Quick Connect. A signed-out session comes back to it with
  the server and user filled in.
- **Pages** for phones and tablets: Home with a rotating spotlight, Continue Watching (which holds
  each show's next episode) and recently added rows; libraries with sort, genre and unwatched
  filters and letters to jump by; title pages with seasons, episodes, cast and similar titles;
  search with recent searches; favorites; people. Holding a card opens its actions.
- **The player** plays what ExoPlayer can handle as it is and asks Jellyfin to convert the rest. It
  reports progress, remembers audio and subtitle choices per show, skips what the server has marked,
  counts down to the next episode, shows thumbnails and chapter names while scrubbing, and has
  picture-in-picture, the media notification and a keyboard's keys (STANDARDS §8). Swipe sideways to
  scrub, up and down on the right for volume and on the left for brightness; double-tap a side to
  skip 10 seconds; two fingers fill the screen. Background audio is off by default.
- **Subtitles:** ASS and SSA are drawn by libass with their own fonts, colours and positions; others
  by Media3, with lines at the same spot stacked instead of overlapping. They stay clear of the
  controls and with the picture.
- **Downloads:** Download on a movie or episode, Download Season on a season. Marquee fetches the
  original file itself, one at a time, goes on from where it stopped for as long as it takes, and
  waits for Wi-Fi unless Settings > Downloads allows mobile data. On Android 14 and later it runs as
  a transfer the person started (`DownloadJob`), before that in a foreground service
  (`DownloadService`). Subtitles, a picture and the skip marks are saved too. Each account sees only
  its own. Android's DownloadManager isn't used: from Android 17 it can't reach a server on the home
  network.
- **Offline:** the server's answers are kept (30 MB), so the app opens without a connection and
  shows what it showed last time, and downloads play from the phone. Where you stop is kept and sent
  to the server when it answers again; the newer place wins, both ways.
- **Updates:** copies installed from the APK update themselves from GitHub releases
  (`update/Updater.kt`): a check 5 s after opening and then every 6 hours (15 minutes after one that
  failed), the download on Wi-Fi (mobile data asks first), a note to install it, and an Updates row
  in Settings. Android checks the signature, so only an APK signed with Marquee's key installs. From
  Android 12, once Marquee has installed itself, updates need no confirmation
  (`UPDATE_PACKAGES_WITHOUT_USER_ACTION`). Debug builds and copies from Google Play don't update
  themselves.

## Not done yet

- Sound decoders of its own (STANDARDS §11): audio the phone can't decode is converted by the server.
  The ready-made package for Media3 is GPL; Media3's own FFmpeg extension with an LGPL FFmpeg isn't.
- Android TV and D-pad focus are a separate pass.
