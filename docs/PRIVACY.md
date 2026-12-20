# Privacy policy

*Last updated: 19 December 2026*

Marquee is a player for your own [Jellyfin](https://jellyfin.org) server. This policy covers the Marquee apps for Android, Windows, macOS and the web.

## What Marquee collects

Nothing. Marquee has no account of its own, no analytics, no crash reporting and no ads, and its developer receives no data from it.

## What Marquee sends, and where

Marquee talks to the Jellyfin server you sign in to, which you or someone you trust runs. It sends that server:

- your user name and password when you sign in, in exchange for an access token;
- the device's name and a random device ID, so the server can list this device among your sessions;
- what you play and how far you got, so the server can keep your place and mark episodes watched;
- your choices of audio and subtitle tracks, where the server stores them.

What the server does with that is up to whoever runs it. Jellyfin's own policies apply to the server, not this one.

The Windows app, and the Android app when installed from GitHub, also ask GitHub whether a newer version of Marquee is out, and download it from there. Those requests carry nothing about you beyond what any web request carries, such as your IP address.

## What Marquee keeps on the device

The server's address, your user name, the access token and your settings. On Android the token is encrypted with a key kept in the Android Keystore, and on the desktop with the operating system's credential store where there is one. Signing out deletes the token. Uninstalling the app deletes all of it.

On Android, Marquee also keeps:

- **The server's recent answers** (lists of titles, their details and your progress, not the videos), so the app can open and show them without a connection. Signing out deletes them.
- **Titles you download**, with their subtitles and a picture, and where you stopped in each, in Marquee's own folder on the phone. Only the account that downloaded a title sees it; signing out keeps the files so they're there when that account signs in again, and Remove Download deletes them. Where you stopped is sent to your server once it can be reached, like any other progress.

## Permissions on Android

- **Internet:** to reach your server.
- **Foreground service (media playback):** so playback keeps going in picture-in-picture and answers the notification, lock screen and headset buttons.
- **Network state and wake lock:** to notice a dropped connection, keep the phone awake while a video plays, and wait for Wi-Fi before downloading an update or a title.
- **Foreground service (data sync):** so downloads keep going with Marquee in the background, with a notification that shows their progress.
- **Notifications** (asked the first time you download something, Android 13 and later): to show how far downloads are and when one is done. Downloads work without it.
- **Install apps, and update without asking:** so Marquee can install its own updates. Android only installs an update signed with the same key as the Marquee on your phone.

## Children

Marquee isn't meant for children under 13 and has no content of its own. What it shows comes from the server you sign in to.

## Changes and contact

Changes to this policy are made in this file, and its history is on GitHub. Questions go to the project's [issues](https://github.com/GOD-YEH/marquee/issues).
