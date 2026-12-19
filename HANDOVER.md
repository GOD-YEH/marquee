# Handover

Where Marquee stands right now, for whoever picks it up next: you, or a Claude Code session on the other computer. Work moves between a Mac and a Windows PC, and this file is how each side knows what the other did. Read it first; update it before you stop (see [Keeping this file current](#keeping-this-file-current)).

**Last updated:** 2026-12-19, on the Mac, on `fix/header-buttons-glass` (stacked on `feature/colour-modes`: window buttons, panel glass, settings hints).

## Where things stand

| App | Released | Since the last release | Tested |
|---|---|---|---|
| **Desktop, Windows** (Electron + mpv) | v0.2.0, 2026-12-10 | A lot: a UI standardisation pass, quick actions, keyboard support, many fixes and the new logo. See [CHANGELOG.md](CHANGELOG.md). | **mpv playback hasn't been tested since v0.2.0** (see Check on Windows). |
| **Desktop, Mac** (Electron + the web player) | Not released: built and installed from the repo with `npm run mac` | New on `main`: plays video with the web version's player, with Liquid Glass controls and upscaling | On the Mac against the fake server, installed copy: sign-in, Home, direct play with subtitles, seek, pause, fullscreen in and out, progress and Continue Watching, a show's subtitle choice saved. Not yet tried: a real server, or a file the server has to convert |
| **Web** | Not yet (build it yourself) | The first version, on `main` | In Chromium on the Mac against the fake server: browsing, direct play, converted (HLS) streams, phone layout |
| **Android** | Not yet (debug APK from CI) | The first version, on `main` | On an emulator (API 37) against the fake server |

## Open work

- **`feature/colour-modes`** (pull request open): picture modes Standard, Vivid and Cinema in every player, the same maths everywhere (STANDARDS §8, "Picture modes"). Mac and web: through the upscaler's canvas, Display P3 for Vivid. Windows: a new mpv shader, `marquee-colour.glsl`, untested so far (Check on Windows 11). Android: Media3 effects (`media3-effect`) with a lookup table from `core/PictureMode.kt`. Tested on the Mac (test copy, colour-patch clip: every mode within a few units of the maths, HDR left alone, switching mid-video) and on the Android emulator (Vivid, Cinema and back, switching mid-video, an HDR title). Merge it once its checks pass.
- **`fix/header-buttons-glass`** (pull request open, based on `feature/colour-modes`, so merge that one first): the Mac window buttons kept on the header's line (macOS drops `trafficLightPosition` the first time the window comes back from the Dock; `placeMacButtons` in `electron/main.ts` sets it again on show, restore and leaving fullscreen); lighter frosted glass for the Mac settings panel (`electron/macGlass.ts`, dim 0.2 instead of 0.45); the settings panel's narrow rows lose their explanation line, which ran under the control, and show it on hover instead (`Row` in `src/overlay/SettingsPanel.tsx`); Android's audio and picture sheet gets the panels' glass look and the controls hide under it. Tested in a Mac test copy (minimise and restore, the panel over a detailed clip) and on the Android emulator. Windows: check 12.
- **Merged 2026-12-18:** #10 (`feature/mac-app`: the Mac desktop app plays video with the web player, and `npm run mac` builds it and installs it in /Applications) and #11 (`feature/player-polish`): styled ASS subtitles with the video's fonts (JASSUB, libass in WebAssembly) on web and Mac; editable player keys (`electron/keys.ts`, Settings > Player Keys, a generated mpv input.conf on Windows); the Mac window buttons no longer cover Close; the player's title and top shade; screen transitions; Skip Intro fixed in place; smoother scrolling; and on the Mac, the window shaped to the video, real Liquid Glass behind the player's controls (macOS 26+: the controls run in their own `WebContentsView` over the page, with `NSGlassEffectView`s placed under their glass rects through koffi; clear glass for controls, frosted for `data-glass="panel"`); upscaling in the in-page player (AMD FSR 1 ported to WebGL 2 in `src/web/upscaler.ts`, drawn into a canvas over the `<video>`, needing CORS on the video, so direct-play files are requested with `crossOrigin="anonymous"` after a 1-byte check); a Mac-style player layout, no fullscreen by default, and builds signed with a local certificate (`npm run mac:signing`) so updates stop asking for the keychain password. The desktop app now loads from `marquee-app://app/` instead of `file://`; season and episode cards lead with the show's name. Merged before Windows check 9 below was done, so check it on the next Windows session.
- Pull requests #1 to #11 are merged (#9: the new logo, this handover, the changelog and CLAUDE.md).

## Check on Windows

Things changed on the Mac that only Windows can confirm. Tick them off here (delete the line) once they're checked.

1. **Playback.** Start the fake server and the app (see below), then play, pause, seek, change audio and subtitles, try Skip Intro and Up Next, and close the player. Closing should be instant, and Continue Watching should show the new position a moment later.
2. **The new icon.** Run `npm run dist`, then check the installer, the installed app in the Start menu and the taskbar, and the portable exe.
3. **Dropping a link or a file on the window** should do nothing. It used to replace the app with that page.
4. **A server that stops answering** (see [Testing tricks](#testing-tricks)): the app should appear within about 4 seconds at start-up, and requests should end with "Couldn't reach the server." after 30 seconds instead of hanging.
5. **The window buttons** at the top right should line up with the header's icons, with nothing under them.
6. **Windows still uses mpv.** The Mac change touches the shared start-up code (`src/main.tsx`) and the preload, which picks `window.marquee` on Windows. Play something and check it opens in mpv as before, not in the page.
7. **The app loads from `marquee-app://`** (`feature/player-polish`). Start it: Home should appear as before, signed in, and the player overlay window should open over mpv as before. If the window is blank, check `serveApp` in `electron/main.ts`.
8. **Custom player keys in mpv.** Keys now come from `userData/input.conf`, written at each play from Settings > Player Keys, with mpv's own default keys turned off. Check the default keys all still work in the player (Space, arrows, Shift+arrows, M, F, A, S, Z, X, Enter, N, I, Backspace, Q, Esc), then change one in Settings and check the new key works and the old one doesn't. Also check mouse wheel and double-click still behave.
9. **Clicking a player button** (`feature/player-polish`) now drops its focus, so no focus ring stays around it. In mpv, click Play, Settings and a few panel buttons: each should still work, with no ring left behind; Tab through the bar should still show the ring.
10. **The handover reminder.** In a Claude Code session opened on the repo folder, change a file and let Claude finish its turn without touching HANDOVER.md: it should get a reminder to update it. The hook runs `node` directly, so Node must be on PATH. Tested on the Mac only.
11. **Picture modes in mpv** (`feature/colour-modes`). In the player's Video settings, Picture > Mode should show Standard, Vivid and Cinema. Vivid should look richer straight away, Cinema darker in the midtones, and Standard as before; the frosted glass behind the controls should still work in every mode. Play a video the server calls HDR (the fake server's odd-numbered movies, `m-1`, `m-3`): hovering the Mode row says "HDR video is shown as it is" and the picture doesn't change. If the Mode row is missing, mpv didn't load `marquee-colour.glsl` (it needs `vo=gpu-next`): start the app with `MARQUEE_MPV_LOG` set to a file and look for shader errors.

12. **The settings panel's rows** (`fix/header-buttons-glass`). In the player's Video settings, Deband, Deinterlace, Mode and Upscaling show only their label and control, with nothing running under the switches; hovering each shows its explanation. In Subtitles, "Use my style" still has its line under the label.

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

- **The fake server** (`npm run mock`) has movies and shows (its Recently Added in Shows returns a season and an episode first, as Jellyfin does), a generated video, SRT and ASS subtitles, intro and outro markers, trickplay thumbnails, Quick Connect and progress tracking. Its pictures are SVG, which the Android app doesn't draw, so Android shows placeholders for artwork. That's not a bug.
- **Web and Mac playback against the fake server** works directly: its PlaybackInfo reply says the sample can direct-play. To test the converted-stream (HLS) path, make an HLS copy of the sample video with `ffmpeg -c copy -f hls`, and put a small relay in front of the fake server that sets `TranscodingUrl` to the playlist and serves its files with CORS headers.
- **A server that's on but stuck:** `node -e "require('net').createServer(() => {}).listen(8097)"` accepts connections and never answers. Sign in against the fake server, quit the app, stop the fake server, start this on the same port, then start the app again.
- **The Mac app:** `npm run mac` installs it; `npm run dev` runs it with hot reload and the same player. To drive the installed app from a script, start it with `open -a Marquee --args --remote-debugging-port=9223`.
- **The Mac app without keychain prompts:** with the signing certificate (`npm run mac:signing`) the installed app keeps its keychain access across updates. A test build with a different name or unsigned is a different program to the keychain, so start it with `--use-mock-keychain` and a separate profile (`MARQUEE_USER_DATA`), and sign in again.
- **Upscaling:** the fake server's video is soft, so to see what FSR does, make a detailed low-resolution clip (`ffmpeg -f lavfi -i testsrc2=size=640x360:rate=24:duration=20 -c:v libx264 -pix_fmt yuv420p detail.mp4`), load it into the playing `<video>` as a blob URL from the remote-debugging console, and compare screenshots with the switch on and off. Stats (I) shows the sizes it works at. The fake server's even-numbered movies (`m-2`, `m-4`, ...) are SDR; the odd ones say they're HDR, so upscaling and picture modes stay off for them.
- **Seeing the Mac glass:** screenshots through the remote-debugging port show only the web page, not the system glass under it. Take a real screenshot of the window. To test without touching the installed app, build a copy under another name: `npx electron-builder --mac --dir -c.appId=app.marquee.player.test -c.productName="Marquee Test" -c.directories.output=<somewhere>`.
- **Styled subtitles:** the fake server's "Harbor Lights" episodes have an ASS track (index 4) with an attached font (Liberation Sans, served from `/Videos/{id}/{id}/Attachments/0`) and a Chinese line in a font that isn't attached, to check the fallback.
- **Picture modes:** make a clip of flat colour patches (ffmpeg `color` sources stacked with `xstack`, H.264 with BT.709 tags set through `-bsf:v h264_metadata`), load it into the playing `<video>` as a blob URL, and sample the patches in each mode. Greys must not move (Cinema: 128 → 120). Screenshots through the remote-debugging port come back in the screen's colour space, so compare against the maths run through the display's profile, or compare modes with each other. For Android, run a second fake server from another folder (it serves `.mock-media/sample.mkv` from the folder it's started in) with the clip as that file, and `MOCK_PORT=8098`; the emulator's own decoding shifts colours a little, so compare modes with its Standard.
- **Android emulator:** `adb shell am start` brings back an app that's already running, so for a cold start check that `adb shell pidof io.github.godyeh.marquee` prints nothing first.

## Deliberate choices (not bugs)

- mpv playback is Windows-only. The Mac app uses the web player instead, so files the Mac can't decode as they are (HEVC in MKV, TrueHD, picture subtitles) are converted by the server, as on the web. The Mac app has no auto-update: `npm run mac` is the update.
- A resume point of 30 seconds or less starts from the beginning, in all three apps.
- The web version keeps the sign-in in `sessionStorage`, so it ends when the tab closes. Video and thumbnail addresses carry the access token, because a browser video can't send it any other way.
- Android keeps `res/mipmap-anydpi-v26` even though lint calls the `-v26` obsolete: renaming it breaks the build. The other remaining lint warnings (picture-in-picture, data extraction rules, long vector paths) are known and harmless.
- The Android app allows plain `http://` and user-installed certificates, for home servers.

## Ideas for next

- Release v0.3.0 once the Windows checks pass (see [Releasing](#releasing)).
- Android: bundle the FFmpeg audio extension, and a pass for Android TV and D-pad focus.
- Mac: mpv playback (needs a macOS window setup in place of `electron/win32.ts`), or a signed build to hand out.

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

- **2026-12-19, Mac.** On `fix/header-buttons-glass` (stacked on `feature/colour-modes`): the user saw the Home header's window buttons off-centre. Cause: macOS forgets the buttons' position the first time the window comes back from the Dock; the app now sets it again on show, restore and leaving fullscreen. Also lighter Mac panel glass (it read as a dark box beside the clear bar), the explanation lines under Mode and Upscaling removed at the user's request (hover shows them; same on Android), and Android's sheet given the panels' glass look with the controls hidden under it. Tested in a Mac test copy and the Android emulator. Next: Windows check 12, then merge #12 and this.
- **2026-12-18, Mac.** On `feature/colour-modes`: picture modes (Standard, Vivid, Cinema) in all three apps, after the user asked why Infuse's colours look richer (Infuse doesn't colour-manage, so on their wide-colour monitor it stretches colours; Marquee shows them accurately). Tested on the Mac and the Android emulator. Next: Windows check 11, then merge.
- **2026-12-18, Mac.** Merged #10 and #11 into `main` at the user's request, so the Mac app, styled subtitles, editable keys, Liquid Glass, upscaling and the card titles are all on `main` now. The Windows checks below haven't been done yet: start the next Windows session with them, on `main`.
- **2026-12-18, Mac.** Still on `feature/player-polish`: season and episode cards lead with the show's name everywhere (one rule per platform: `cardLines`/`itemLabel` in `src/api/jellyfin.ts`, `cardTitle`/`cardMeta`/`itemLabel` in Android's `Format.kt`, with a unit test). The fake server's Recently Added in Shows now returns a season and a single episode, as Jellyfin does when it groups new episodes. Tested in the web version against the fake server; Android lint, tests and build pass. Windows uses the same React cards, so nothing extra to check there beyond a look at Recently Added.
- **2026-12-14, Mac.** Still on `feature/player-polish`: upscaling like Infuse's on the Mac and web (AMD FSR 1 in WebGL 2, on by default, a switch in the player's Video settings, off for HDR), and clearer Mac glass (clear style, slightly dimmed, for the bar and buttons; darker frosted glass for the settings panel). The fake server now sends CORS headers on video, as Jellyfin does. Tested in a separately named Mac build and the web version against the fake server: FSR on a 640×360 test clip (crisper text and edges), no dropped frames at 2880×1620 or 4096×2304, HDR left alone, the switch, and the glass over bright video. Not tried on a real server yet. Nothing here changes Windows: mpv's state has no upscaling, so the switch stays hidden there.
- **2026-12-14, Mac.** Still on `feature/player-polish`: real Liquid Glass behind the Mac player's controls (replacing the CSS imitation), a Mac-style player layout (window buttons in the corner, title on their line, Close below, solid icons, no focus ring after a click), smoother scrolling (rows no longer re-render on every scroll step, no blur on poster badges), and builds signed with a local certificate so updates stop asking for the password. Tested in a separately named build against the fake server: glass over the playing video, settings panel, fullscreen in and out, Esc, the window coming back on close, and idle hiding. Next: Windows check 9, then merge #10 and #11.
- **2026-12-14, Mac.** Still on `feature/player-polish`: screens slide in, Skip Intro stays in one place, and on the Mac the window fits the video, the player and buttons use Liquid Glass, and videos open in the window. Tested in the installed app against the fake server. Windows should look the same as before apart from the transitions and Skip Intro (check 8 covers the player).
- **2026-12-14, Mac.** On `feature/player-polish`: styled ASS subtitles with attached fonts (web and Mac), editable player keys in Settings (Mac, web and Windows), the Mac window buttons moved off Close, and the player's title with a top shade. Tested in the installed Mac app and the web version against the fake server. Next: merge #10 and this branch, then Windows checks 7 and 8.
- **2026-12-14, Mac.** Merged PR #9 (logo and handover). On `feature/mac-app`: the Mac app plays video with the web player, `npm run mac` installs it in /Applications, and the fake server now allows direct play. Installed it on the Mac. Next: merge it, then the Windows checks above (number 6 is new).
- **2026-12-14, Mac.** Designed a new logo and put it in all three apps; added `npm run icons`, this handover, CHANGELOG.md, CLAUDE.md and the reminder hook. Next: merge `brand/new-logo-and-handover`, then the Windows checks above.
- **2026-12-14, Mac.** Merged PR #8: fixes from testing all three apps against the fake server (see the changelog's Unreleased section).
- **2026-12-13, Mac.** Merged PR #7: GitHub checks for the desktop and web apps.
- **2026-12-12, Mac.** Merged PRs #1 to #6: the UI standardisation pass, the web version, the Android app, docs/STANDARDS.md and the nested-corner rule.
- **2026-12-10, Mac.** Released v0.1.0, v0.1.1 and v0.2.0.
