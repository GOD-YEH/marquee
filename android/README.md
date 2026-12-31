# Marquee for Android

<p align="center">
  <img src="../docs/images/phones.webp" alt="Marquee on Android: Home, a film's page, choosing episodes to download, and choosing downloads to remove">
</p>

The same library, player and design as on the computer, for phones, tablets and TVs with Android 8 or newer. It's built with Kotlin, Jetpack Compose and Media3, and follows the [design rules](../docs/STANDARDS.md) that all the apps share.

## Install it

Download [`Marquee-Android.apk`](https://github.com/GOD-YEH/marquee/releases/latest/download/Marquee-Android.apk) and open it. Android asks once to allow *Install unknown apps* for your browser or file manager. From then on Marquee looks for new versions itself, downloads them on Wi-Fi and asks before it installs one.

Coming from 0.3.0? Uninstall that one first. It was signed with another key, so Android won't replace it.

## On a TV

For Android TV and Google TV, whether it's built in or a box or stick.

1. On the TV, get [Downloader](https://www.aftvnews.com/downloader/) from Google Play and open it.
2. Enter this address. The Google TV app on your phone has a keyboard for it, so you can paste.

   ```
   github.com/GOD-YEH/marquee/releases/latest/download/Marquee-Android.apk
   ```

3. Android asks once to allow Downloader to install apps. Allow it, go back and choose Install.

A USB stick with the APK on it and a file manager on the TV do it as well, and so does `adb install Marquee-Android.apk` from a computer on the same network.

If Marquee feels slow just after that, leave it once and wait a minute: it puts itself in again, prepared for your TV. Google may ask first whether it can scan the app. On Android 11 and older, or when it can't, press Prepare in Settings, under About.

Open Marquee and it finds your Jellyfin server. Choose it, and enter the code on the screen in Jellyfin on your phone, under Settings, then Quick Connect. That's all the signing in there is.

What you're in the middle of is also on the TV's own home screen, in the row called Play Next or Continue Watching.

New versions download by themselves. The first has to be allowed: a dot on the gear says it's there, and it's at the top of Settings. From Android 12 on, those after it go in by themselves once you've left Marquee.

## Build it

You need JDK 17 or newer (GitHub builds it with 21) and the Android SDK.

```bash
./gradlew lint test assembleDebug   # → app/build/outputs/apk/debug/app-debug.apk
```

Debug builds aren't optimised and scroll noticeably worse, so judge speed on a release build. Every change to this folder is also built [on GitHub](https://github.com/GOD-YEH/marquee/actions/workflows/android.yml), with the debug APK to download.

## Release signing

Release builds (`./gradlew assembleRelease bundleRelease`) are signed with Marquee's key, which is never in the repo. The build reads four values from environment variables, or else from `~/.gradle/gradle.properties`:

| Name | What |
|---|---|
| `MARQUEE_KEYSTORE` | Path to the keystore (on the Mac that makes releases: `~/.android/marquee-release.jks`) |
| `MARQUEE_KEYSTORE_PASSWORD` | Its password |
| `MARQUEE_KEY_ALIAS` | `marquee` |
| `MARQUEE_KEY_PASSWORD` | The key's password (the same as the keystore's) |

Without them a release build works but is unsigned. The release workflow takes the same values from the repository's secrets, with the keystore itself as `MARQUEE_KEYSTORE_BASE64`, and attaches the signed APK and the `.aab` for Google Play to the release. If they're missing it says so and attaches no app.

Keep a copy of the keystore and its password somewhere safe besides that Mac. Every update must be signed with the same key, or Android refuses to install it over the copy people have. [On Google Play](../docs/GOOGLE_PLAY.md) covers publishing there.

## Where things are

```
core/             plain Kotlin, tested on any JVM: the Jellyfin client, and the rules for
                  playback, tracks, skipping, thumbnails, quality and downloads
app/
  ui/theme        colours, type, spacing, sizes, radii and motion from the design rules
  ui/components   shared buttons, cards, and loading, empty and error states
  ui/screens      the pages
  ui/             what moves (Motion, ScreenMotion, Carry) and the blurred panels (Glass)
  player/         the player: its model and engine, controls, touch, subtitles, media session
  download/       the list of downloads, the downloader, and what keeps it going in the background
  update/         the app updating itself
  data/           the signed-in session, settings, and the saved answers that let it open offline
```

## Worth knowing

- **Downloads** are fetched by Marquee itself, one at a time, and go on from where they stopped. On Android 14 and later that runs as a transfer the person started (`DownloadJob`), before that in a foreground service. Android's own DownloadManager can't reach a server on the home network from Android 17 on.
- **Offline**, the server's last answers (30 MB) let the app open and show what it showed before. Where you stop is kept and sent when the server is back; the newer place wins, both ways.
- **Updates** are only installed when they're signed with Marquee's key. Debug builds and copies from Google Play don't update themselves.
- **Styled subtitles** are drawn by libass with their own fonts and places, the others by Media3.

## Not done yet

- Sound decoders of its own: what the phone can't decode, the server converts ([why](../docs/STANDARDS.md#11-platforms)).
