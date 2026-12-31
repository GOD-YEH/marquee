# Privacy policy

*Last updated: 30 December 2026*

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

While its sign-in page is open, the Android app asks the devices on your network whether one of them is a Jellyfin server. The question says nothing about you, and nothing else is sent to a server before you choose it.

The Windows app, and the Android app when installed from GitHub, also ask GitHub whether a newer version of Marquee is out, and download it from there. Those requests carry nothing about you beyond what any web request carries, such as your IP address.

A title's page has links to its pages elsewhere, such as TMDB and IMDb. They come from your server, and nothing is asked of those sites until you choose one: then it opens in your browser.

## What Marquee keeps on the device

- **The server's address, your user name, the access token and your settings**, with the audio and subtitles you chose for each show. On Android the token is encrypted with a key kept in the Android Keystore, and on the desktop with the operating system's credential store where there is one. In a browser it's kept only until you close the tab. Signing out deletes the token.
- **Your last eight searches**, to repeat with a tap. Clear removes them, and so does signing out.
- **What Home showed last time** (titles, and how far you got), so the app doesn't open empty. Signing out deletes it, and in a browser so does closing the tab.

- **The server's recent answers**, on Android (lists of titles, their details and your progress, not the videos), so the app can open and show them without a connection. Signing out deletes them.
- **Titles you download**, on Android, Windows and macOS, with their subtitles and a picture, and where you stopped in each: in Marquee's own folder on a phone, and on a computer in the folder chosen in Settings. Only the account that downloaded a title sees it in Marquee; signing out keeps the files so they're there when that account signs in again, and Remove Download deletes them. Where you stopped is sent to your server once it can be reached, like any other progress.

On Android none of this goes into the phone's backups, and uninstalling Marquee deletes all of it. On a computer, uninstalling leaves the settings in Marquee's data folder (`%APPDATA%\Marquee` on Windows, `~/Library/Application Support/Marquee` on a Mac) and your downloads in theirs; delete those folders to remove them.

## Permissions on Android

- **Internet:** to reach your server.
- **Foreground service (media playback):** so playback keeps going in picture-in-picture and answers the notification, lock screen and headset buttons.
- **Network state and wake lock:** to notice a dropped connection, keep the phone awake while a video plays, and wait for Wi-Fi before downloading an update or a title.
- **Transfers you start, and foreground service (data sync):** so downloads keep going with Marquee in the background, with a notification that shows their progress. Android 14 and later use the first, older versions the second.
- **Notifications** (asked the first time you download something, Android 13 and later): to show how far downloads are and when one is done. Downloads work without it.
- **Install apps, and update without asking:** so Marquee can install its own updates. Android only installs an update signed with the same key as the Marquee on your phone.

## Children

Marquee isn't meant for children under 13 and has no content of its own. What it shows comes from the server you sign in to.

## Changes and contact

Changes to this policy are made in this file, and its history is on GitHub. Questions go to the project's [issues](https://github.com/GOD-YEH/marquee/issues).
