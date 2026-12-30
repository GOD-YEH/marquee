# Marquee

A Jellyfin client with three apps in one repo:

- **Desktop:** Electron and React. On Windows video plays in mpv; on macOS it plays in the web version's in-page player (`src/macPlayer.ts`).
- **Web:** the same React app in a browser.
- **Android:** Kotlin, Jetpack Compose and Media3.

[docs/BUILDING.md](docs/BUILDING.md) says how to build and run each. [README.md](README.md) is the page people see first: keep it short, without emoji or badges, and move anything technical to a page in `docs/`. [docs/STANDARDS.md](docs/STANDARDS.md) holds the design and engineering rules.

The work moves between a Mac and a Windows PC. [HANDOVER.md](HANDOVER.md) and [CHANGELOG.md](CHANGELOG.md) are how a session on one computer learns what happened on the other, so they are part of every change.

## Start of a session

1. `git pull`, and check out the branch HANDOVER.md names if you're carrying on that work.
2. Read HANDOVER.md: where things stand, open branches, what still needs checking, and how to test.

## Every change, every time

- **CHANGELOG.md:** add the change under Unreleased (Added, Changed, Fixed or Removed), in words someone using the app would understand.
- **HANDOVER.md:** update the table, Open work and Check on Windows, set Last updated, and add a dated line to the session log saying which computer, what you did and what's next.
- Do both as part of the work, not at the end of the session, which can stop at any time. Commit them with the work (the same commit or the next one).

A Stop hook (`.claude/settings.json`, which runs `.claude/hooks/handover-reminder.mjs`) reminds you once per stop when there are changes, uncommitted or committed on this branch, newer than the last HANDOVER.md update.

## The installed Mac app

The user runs Marquee from `/Applications/Marquee.app` day to day, built from this repo. After a change that affects the desktop or shared app on the Mac, run `npm run mac` once it passes the checks, so the installed copy is current (it quits the open app, replaces it and reopens it). Say in your reply that it was updated, with the commit it was built from.

## Checks before pushing

- Desktop and web (CI runs these): `npm run typecheck`, `npm test`, `npx vite build`, `node scripts/build-electron.mjs`, `npm run web:build`.
- Android, in `android/`: `./gradlew lint test assembleDebug`, or `.\gradlew.bat lint test assembleDebug` on Windows. Needs JDK 17+ and the Android SDK.

## Rules

- [docs/DIRECTION.md](docs/DIRECTION.md) says what comes next and what stays out. An idea for something new has to pass its three questions first.
- UI changes follow docs/STANDARDS.md; check them against its review checklist (§13).
- One branch per piece of work, merged by pull request. Don't commit straight to `main`.
- Commit messages say in plain words what changes for the person using the app.
- The repo is public: no personal details, tokens or paths from your own computer in files or commit messages.
- The logo is `docs/logo.svg` plus the files listed in STANDARDS §2.7. After changing it, run `npm run icons`.
- After adding or updating a dependency, run `npm run licenses` and look over `notices/THIRD_PARTY_NOTICES.md`. No GPL code inside the apps (mpv is a separate program).
- mpv playback works on Windows only. On a Mac, test the Mac app (which uses the web player), the web app and Android.
