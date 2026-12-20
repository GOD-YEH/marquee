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
  playback rules (device profile, track picking, Skip Intro / Up Next timing, trickplay tiles).
  Its tests run on any JVM.
- `app/` is the Android app:
  - `ui/theme` holds the tokens from STANDARDS §2 (colours, type, spacing, sizes, radii, motion).
  - `ui/components` holds the shared controls, cards and loading, empty and error states.
  - `ui/screens` holds Home, Library, Detail, Search, Favorites, Person, Downloads, Settings and
    Sign-in.
  - `player/` holds the player screen, its view model and the media session service.
  - `download/` holds downloads: the list and the downloader (`Downloads.kt`) and the foreground
    service that keeps them going with a notification (`DownloadService.kt`).
  - `data/` keeps the session (token encrypted with the Android Keystore), preferences, and the
    cache of server answers that lets the app open offline (`Offline.kt`).

## What it does

- Sign in with a password or Quick Connect; a signed-out session returns to sign-in with the
  server and user name filled in.
- Home with a rotating hero, Continue Watching, Next Up and recently added rows; libraries with
  sort, genre and unwatched filters; detail pages with seasons, episodes, cast and similar titles;
  search; favorites; people.
- Long-press any card for the actions sheet (Play, Play from Start, Open, Go to Show, watched,
  favorites).
- The player direct-plays what ExoPlayer can handle and asks Jellyfin to transcode the rest.
  It reports progress, remembers audio and subtitle choices per show, offers Skip Intro and
  Up Next, shows trickplay thumbnails while scrubbing, and supports picture-in-picture and the
  media notification. The controls sit in a glass dock at the bottom, as on the desktop.
- ASS and SSA subtitles are drawn by libass with their own fonts, colours and positions; other
  subtitles by Media3, with lines at the same spot stacked instead of overlapping. Subtitles move
  up above the dock while it shows.
- Copies installed from the APK update themselves from GitHub releases (`update/Updater.kt`):
  a check 5 s after opening and then at most every 6 hours, the download on Wi-Fi (mobile data
  asks first), a note to install it, and an Updates row in Settings. Android checks the signature,
  so only an APK signed with Marquee's key installs. From Android 12, once Marquee has installed
  itself, updates need no confirmation (`UPDATE_PACKAGES_WITHOUT_USER_ACTION`). Debug builds and
  copies from Google Play don't update themselves. Swipe sideways to scrub, up and down on the right for volume and on the
  left for brightness; double-tap a side to skip 10 seconds.
- Background audio is off by default (Settings > Player).
- Downloads: Download on a movie or episode, Download Season on a season. Marquee fetches the
  original file itself, one at a time, in a foreground service with a progress notification, and
  picks up from where it stopped; it waits for Wi-Fi unless Settings > Downloads allows mobile
  data. Subtitles and a picture are saved too. Downloads has its own screen, and each account
  sees only its own. Android's DownloadManager isn't used: from Android 17 it can't reach a
  server on the home network.
- Offline: the server's answers are cached (30 MB), so the app opens without a connection and
  shows what it showed last time, and downloads play from the phone. Where you stop in a
  download is kept and sent to the server when it answers again; a newer place from another
  device wins.

## Not done yet

- The FFmpeg audio extension (STANDARDS §11) is not bundled, so audio codecs the phone can't
  decode are transcoded by the server instead.
- Android TV and D-pad focus are a separate pass.
