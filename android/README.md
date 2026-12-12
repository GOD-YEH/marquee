# Marquee for Android

The Android client for Marquee, a Jellyfin player. It follows `docs/STANDARDS.md`: same tokens,
screens, states and wording as the desktop app, built with Kotlin, Jetpack Compose and Media3.

## Build

Needs JDK 17 and the Android SDK (compile SDK 35).

```
./gradlew lint test assembleDebug
```

The debug APK lands in `app/build/outputs/apk/debug/`. CI runs the same command on every push
that touches `android/` (`.github/workflows/android.yml`) and keeps the APK as a download.

## Layout

- `core/` is plain Kotlin with no Android code: the Jellyfin client, models, formatting and the
  playback rules (device profile, track picking, Skip Intro / Up Next timing, trickplay tiles).
  Its tests run on any JVM.
- `app/` is the Android app:
  - `ui/theme` holds the tokens from STANDARDS §2 (colours, type, spacing, sizes, radii, motion).
  - `ui/components` holds the shared controls, cards and loading, empty and error states.
  - `ui/screens` holds Home, Library, Detail, Search, Favorites, Person, Settings and Sign-in.
  - `player/` holds the player screen, its view model and the media session service.
  - `data/` keeps the session (token encrypted with the Android Keystore) and preferences.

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
  media notification. Swipe sideways to scrub, up and down on the right for volume and on the
  left for brightness; double-tap a side to skip 10 seconds.
- Background audio is off by default (Settings > Player).

## Not done yet

- The FFmpeg audio extension (STANDARDS §11) is not bundled, so audio codecs the phone can't
  decode are transcoded by the server instead.
- Android TV and D-pad focus are a separate pass.
