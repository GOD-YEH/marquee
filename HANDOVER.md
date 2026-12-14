# Handover

Where Marquee stands right now, for whoever picks it up next: you, or a Claude Code session on the other computer. Work moves between a Mac and a Windows PC, and this file is how each side knows what the other did. Read it first; update it before you stop (see [Keeping this file current](#keeping-this-file-current)).

**Last updated:** 2026-12-14, on the Mac, on branch `brand/new-logo-and-handover`.

## Where things stand

| App | Released | Since the last release | Tested |
|---|---|---|---|
| **Desktop** (Electron + mpv) | v0.2.0, 2026-12-10 | A lot: a UI standardisation pass, quick actions, keyboard support, many fixes and the new logo. See [CHANGELOG.md](CHANGELOG.md). | On the Mac, everything but playback. **Playback needs Windows and hasn't been tested since v0.2.0.** |
| **Web** | Not yet (build it yourself) | The first version, on `main` | In Chromium on the Mac against the fake server: browsing, direct play, converted (HLS) streams, phone layout |
| **Android** | Not yet (debug APK from CI) | The first version, on `main` | On an emulator (API 37) against the fake server |

## Open work

- **`brand/new-logo-and-handover`:** the new logo in all three apps, `npm run icons`, these files (HANDOVER.md, CHANGELOG.md, CLAUDE.md), and a Claude Code hook that reminds a session to update them. Not merged yet.
- No other open branches or pull requests. Pull requests #1 to #8 are merged.

## Check on Windows

Things changed on the Mac that only Windows can confirm. Tick them off here (delete the line) once they're checked.

1. **Playback.** Start the fake server and the app (see below), then play, pause, seek, change audio and subtitles, try Skip Intro and Up Next, and close the player. Closing should be instant, and Continue Watching should show the new position a moment later.
2. **The new icon.** Run `npm run dist`, then check the installer, the installed app in the Start menu and the taskbar, and the portable exe.
3. **Dropping a link or a file on the window** should do nothing. It used to replace the app with that page.
4. **A server that stops answering** (see [Testing tricks](#testing-tricks)): the app should appear within about 4 seconds at start-up, and requests should end with "Couldn't reach the server." after 30 seconds instead of hanging.
5. **The window buttons** at the top right should line up with the header's icons, with nothing under them.
6. **The handover reminder.** In a Claude Code session opened on the repo folder, change a file and let Claude finish its turn without touching HANDOVER.md: it should get a reminder to update it. The hook runs `node` directly, so Node must be on PATH. Tested on the Mac only.

## Running it on Windows

You need Node.js 22 and Git. Open Claude Code on the repo folder itself, not a folder above it, so it loads CLAUDE.md and the reminder hook. In PowerShell, from the repo:

```powershell
git pull
npm install
npm run fetch-mpv   # downloads mpv into resources/mpv
npm run mock        # first terminal: a fake Jellyfin on http://127.0.0.1:8097 (test account in the README)
npm run dev         # second terminal: the desktop app with hot reload
```

- Try the player without any server: `$env:MARQUEE_TEST_URL = 'av://lavfi:testsrc2'; npm run dev`
- Use a separate profile: `$env:MARQUEE_USER_DATA = "$env:TEMP\marquee-test"` before `npm run dev`
- Web version: `npm run web:dev`, then open http://localhost:5174
- Android: install Android Studio (it brings a JDK and the SDK), then in `android\` run `.\gradlew.bat lint test assembleDebug`. The emulator reaches the PC at http://10.0.2.2:8097.
- If `npm run dist` fails with "Cannot create symbolic link", turn on Developer Mode. The README's packaging notes have more.

## Testing tricks

- **The fake server** (`npm run mock`) has movies and shows, a generated video, SRT and ASS subtitles, intro and outro markers, trickplay thumbnails, Quick Connect and progress tracking. Its pictures are SVG, which the Android app doesn't draw, so Android shows placeholders for artwork. That's not a bug.
- **Web playback against the fake server** needs a small relay in front of it. The fake server doesn't set `SupportsDirectPlay` on its media sources, and the web player only direct-plays sources that say so. A relay that adds `SupportsDirectPlay: true` to the `/Items/{id}/PlaybackInfo` reply is enough. To test the converted-stream (HLS) path, make an HLS copy of the sample video with `ffmpeg -c copy -f hls`, and have the relay set `TranscodingUrl` to the playlist and serve its files with CORS headers.
- **A server that's on but stuck:** `node -e "require('net').createServer(() => {}).listen(8097)"` accepts connections and never answers. Sign in against the fake server, quit the app, stop the fake server, start this on the same port, then start the app again.
- **Desktop on a Mac:** browsing works, but playback is Windows-only for now. To drive the app from a script, start it with `--remote-debugging-port=9223`.
- **Android emulator:** `adb shell am start` brings back an app that's already running, so for a cold start check that `adb shell pidof io.github.godyeh.marquee` prints nothing first.

## Deliberate choices (not bugs)

- Desktop playback works on Windows only; on macOS the app browses and says so when you press Play.
- A resume point of 30 seconds or less starts from the beginning, in all three apps.
- The web version keeps the sign-in in `sessionStorage`, so it ends when the tab closes. Video and thumbnail addresses carry the access token, because a browser video can't send it any other way.
- Android keeps `res/mipmap-anydpi-v26` even though lint calls the `-v26` obsolete: renaming it breaks the build. The other remaining lint warnings (picture-in-picture, data extraction rules, long vector paths) are known and harmless.
- The Android app allows plain `http://` and user-installed certificates, for home servers.

## Ideas for next

- Release v0.3.0 once the Windows checks pass (see [Releasing](#releasing)).
- Have the fake server set `SupportsDirectPlay`, so the web player can play its sample without a relay.
- Android: bundle the FFmpeg audio extension, and a pass for Android TV and D-pad focus.
- Desktop playback on macOS.

## Releasing

1. Bump `version` in `package.json`, and `versionName` and `versionCode` in `android/app/build.gradle.kts`.
2. In CHANGELOG.md, move everything under Unreleased into a new section for the version, with the date, and update the links at the bottom.
3. Merge to `main`, then tag it and push the tag: `git tag v0.3.0`, `git push origin v0.3.0`.
4. GitHub's release workflow builds the Windows installer and portable exe and attaches them to the release, with `latest.yml`, which installed copies read to update themselves. Edit the release notes on GitHub afterwards.

## Conventions

- Read [docs/STANDARDS.md](docs/STANDARDS.md) before changing the UI, and check the change against its review checklist (§13). The logo rules are in §2.7.
- One branch per piece of work, merged through a pull request with a merge commit. Delete the branch once it's merged.
- Pull requests are checked on GitHub: desktop and web by `ci.yml`, Android by `android.yml` (only when `android/` changes).
- Commit messages say in plain words what changes for the person using the app, like "Close the player at once, refresh once the server has the stop".
- The repo is public: no personal details, tokens or paths from your own computer in files or commit messages.

## Keeping this file current

Every piece of work ends with these, committed with the work (same commit or the next one), so `git pull` on the other computer brings them:

1. **CHANGELOG.md:** add what changed under Unreleased, in words someone using the app would understand.
2. **This file:** update the table, Open work and Check on Windows; set Last updated; add a line to the session log below.

Keep this file about the present. Trim the log to the last 10 entries; git history and the changelog keep the rest.

## Session log

Newest first: date, computer, what was done, what's next.

- **2026-12-14, Mac.** Designed a new logo and put it in all three apps; added `npm run icons`, this handover, CHANGELOG.md, CLAUDE.md and the reminder hook. Next: merge `brand/new-logo-and-handover`, then the Windows checks above.
- **2026-12-14, Mac.** Merged PR #8: fixes from testing all three apps against the fake server (see the changelog's Unreleased section).
- **2026-12-13, Mac.** Merged PR #7: GitHub checks for the desktop and web apps.
- **2026-12-12, Mac.** Merged PRs #1 to #6: the UI standardisation pass, the web version, the Android app, docs/STANDARDS.md and the nested-corner rule.
- **2026-12-10, Mac.** Released v0.1.0, v0.1.1 and v0.2.0.
