<div align="center">

<img src="docs/logo.svg" alt="" width="112">

<h1>Marquee</h1>

<p>A beautiful player for your Jellyfin library,<br>on Windows, Mac, Android and the web.</p>

<p>
  <a href="https://github.com/GOD-YEH/marquee/releases/latest"><img src="docs/images/get-windows.svg" alt="Get Marquee for Windows" height="44"></a>
  <a href="docs/BUILDING.md#mac"><img src="docs/images/get-mac.svg" alt="Get Marquee for Mac" height="44"></a>
  <a href="https://github.com/GOD-YEH/marquee/releases/latest/download/Marquee-Android.apk"><img src="docs/images/get-android.svg" alt="Get Marquee for Android" height="44"></a>
  <a href="docs/WEB.md"><img src="docs/images/get-web.svg" alt="Get Marquee for the web" height="44"></a>
</p>

<img src="docs/images/home.webp" alt="Marquee's Home on a Mac and on a phone: one title in the spotlight, and below it what you were watching">

</div>

## Your library, beautifully kept

Home opens on what you were watching. Your libraries are walls of posters, and every title has a page of its own, with its artwork, its cast and what the file can do: 4K, HDR, Dolby Vision, Atmos.

<p align="center">
  <img src="docs/images/title.webp" width="49%" alt="A film's page: its logo over the artwork, quality badges, Play, and the audio and subtitles it will play with">
  <img src="docs/images/library.webp" width="49%" alt="A library: a wall of posters">
</p>

## A player that stays out of the way

The controls are glass, and gone when you don't need them. Point at the timeline to see a moment before you go there. Choose your subtitles' font, size, colour and place, or leave styled ones the way they were made.

<p align="center">
  <img src="docs/images/player.webp" width="49%" alt="The player: a lighthouse at night, glass controls, and a picture of the moment under the pointer above the timeline">
  <img src="docs/images/subtitles.webp" width="49%" alt="The subtitle settings, on glass above the controls">
</p>

## Take it with you

The same library on your phone, made for your thumb. Download a movie, a season or just the episodes you pick, and watch without a connection. Where you stop is waiting on every other device.

<p align="center">
  <img src="docs/images/phones.webp" alt="Marquee on Android: Home, a film's page, choosing episodes to download, and choosing downloads to remove">
</p>

## On the big screen

On Android TV and Google TV, everything is an arrow away. Marquee finds your server by itself, and a code on your phone signs you in. What you're in the middle of is on the TV's own home screen too. The title you're on is shown large above its row, and on Android 12 or newer the TV can switch to a film's own frame rate.

<p align="center">
  <img src="docs/images/tv-home.webp" width="49%" alt="Home on a TV: a film in the spotlight, and Continue Watching under it">
  <img src="docs/images/tv-row.webp" width="49%" alt="Further down on a TV: a row of posters, and above it the film the highlight is on">
</p>

## What it does

- **Plays the original.** 4K, HDR, Dolby Vision, lossless sound and styled subtitles play as they are wherever the device can. Your server converts only what it can't.
- **Keeps playing.** The quality steps down by itself when your connection can't keep up, or you choose it, and a lost connection picks up where it broke off.
- **Remembers.** Where you stopped, on every device, and the audio and subtitles you like for each show.
- **Finds it.** With a slip in the name, or a Chinese title by its pinyin.
- **Skips.** Intros, recaps, commercials and credits, with a button or by itself, where your server has marked them (from Jellyfin 10.10) or the file's chapters give them away, and on to the next episode.
- **Goes offline.** Downloads on Windows, Mac and Android, and what you watched syncs back later.
- **Looks right.** Vivid and Cinema picture modes everywhere, and sharper upscaling on the Mac and the web.
- **Fits its device.** Liquid Glass on macOS 26 and later, picture-in-picture and gestures on Android, and [keyboard shortcuts](docs/SHORTCUTS.md) you can change.
- **Keeps to itself.** No analytics, no ads, no account besides your server's. See [Privacy](docs/PRIVACY.md).

## Get Marquee

You need a [Jellyfin](https://jellyfin.org) server, version 10.9 or newer.

- **Windows** 10 or 11, 64-bit: the installer or the portable app from [Releases](https://github.com/GOD-YEH/marquee/releases/latest). The installed one keeps itself up to date.
- **Android** 8 or newer, on phones, tablets, TVs and any other screen, with touch, a remote, a controller or a mouse: the [APK](https://github.com/GOD-YEH/marquee/releases/latest/download/Marquee-Android.apk). It keeps itself up to date. [How to get it on a TV](android/README.md#on-a-tv).
- **Web:** the zip from [Releases](https://github.com/GOD-YEH/marquee/releases/latest), on any web host. [How to set it up](docs/WEB.md).
- **Mac:** [three commands](docs/BUILDING.md#mac) build and install it. There's no download yet.

## More

[What's new](CHANGELOG.md) · [Where it's going](docs/DIRECTION.md) · [Shortcuts](docs/SHORTCUTS.md) · [How the players work](docs/PLAYERS.md) · [Building and developing](docs/BUILDING.md) · [Design rules](docs/STANDARDS.md)

Marquee is open source under the [MIT license](LICENSE). The Windows app includes mpv, which is GPL; the [notices](notices/THIRD_PARTY_NOTICES.md) list everything inside and its license. Marquee is independent and not affiliated with the Jellyfin project.

Built by **Chai Chok Yuen**, with help from Claude (Anthropic) as a coding assistant.
