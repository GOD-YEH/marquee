# Handover

Where Marquee stands right now, for whoever picks it up next: you, or a Claude Code session on the other computer. Work moves between a Mac and a Windows PC, and this file is how each side knows what the other did. Read it first; update it before you stop (see [Keeping this file current](#keeping-this-file-current)).

**Last updated:** 2027-01-02, on the Mac. 0.18.0 is out: Chinese titles by pinyin, Skip Intro without named chapters, and subtitles as large as each title needs (Open work). Next: the picture subtitles of a Blu-ray on the Mac and the web, then Chinese (What's next).

## Where things stand

| App | Released | Tested |
|---|---|---|
| **Windows** (Electron + mpv) | v0.18.0: installer and portable exe | On GitHub's Windows machine with the real mpv, real keys and a real mouse: about 250 scripted checks of the header, the player and its window, the quality menu, downloads, choosing several, lost connections and quitting, the installer, and the released 0.6.2 updating itself (`tests/windows`). The window's part runs on Windows Server 2022 as well, which stands in for Windows 10. Those machines have no graphics card and no sound, so **hardware decoding, HDR, real sound and how smooth the glass is still need a PC**. See [Check on Windows](#check-on-windows) |
| **Mac** (Electron + the web player) | Not a download: built and installed from the repo with `npm run mac` | In a test copy on macOS 27 against the fake server: every button on every page and in the player with presses as macOS sees them, every screen, the player and its Liquid Glass, switching sound inside a file, styled subtitles in the Mac's own fonts, downloads through every kind of interruption (server gone, file replaced, quit, crash, drive pulled out), offline playing, quitting during a video, updating from 0.6.2 with its sign-in, settings and downloads. On GitHub's Macs, with macOS 26 and 15, by real keys and a real mouse: signing in, every button in the header, opening a video, the keyboard after the strip, ⌘H and the Dock, and full screen by the key, the button and the green button, filmed and read frame by frame (`tests/mac`). Those are virtual and several times slower, so how smooth it is there says nothing about a real one |
| **Web** | v0.18.0: `Marquee-Web-0.18.0.zip` | In Chromium against the fake server, at desktop size and as a phone upright and sideways: about 170 scripted checks of the pages and the player, thirteen kinds of file with picture and sound, lost connections. **Firefox and Safari have only been thought through, not run** |
| **Android** | v0.18.0 (versionCode 29): APK and AAB, signed with Marquee's key | On the emulator (Android 17, phone and tablet sizes), debug and release builds against the fake server: every screen, gesture and key, formats the phone can't play, downloads through every kind of interruption, picture in picture, updating itself from 0.6.2 and on again; screens from 480×640 to 3840×1080, unfolded, in a window and on a second one, with a pretend controller, remote and mouse (`uinput`). On GitHub's Android TV and Google TV (Android 16) with a pretend remote: 86 checks and 74 of signing in, the pages, a video and the TV's own home (`tests/tv`). **Not on a real phone, tablet, TV or glasses, nor with a real controller, and not on Android 13 or older** (no such system image on the Mac), where downloads run in a service of their own (`DownloadService.kt`) |

**With real Jellyfin servers** everything the four apps ask for is checked on GitHub (`tests/server`, see [Testing tricks](#testing-tricks)): with the newest version and 10.9 for every pull request and every Monday, on a `check-server/…` branch with 10.10 and 10.11 too. The pages of the Mac, Windows and Android apps are tried against the fake server, which follows the rules in Jellyfin's own source. Nobody has said yet how it is with a large library that grew over the years.

## Open work

**Chinese titles, unnamed chapters and subtitles for each title,** in 0.18.0, in all the apps. The user, on 2027-01-02: "build both and also i found out that when i tune the subtitle in a movie, then it then applies to another show played, it is the size change, i dun want this", then "the fzzhunyuan to my choices of font also" and, with a picture, "the outline seems too much vertices? or just spiky".

- **Size and position** are in what's kept for a title's tracks (`TrackMemory` in `electron/tracks.ts`, core `Playback.kt`), under the show for an episode. What was set for everything before 0.18.0 isn't used any more. mpv stays for the next title, so `fitSubtitles` in `electron/playback.ts` tells it anew each time.
- **Pinyin:** `shared/pinyin.txt` says how 9,000 characters are read and which simplified one a traditional one stands for. It's made on a Mac (`swift scripts/pinyin.swift > shared/pinyin.txt`); `also` in there has the second readings that titles need. The web loads it only for a library with Chinese titles. Jellyfin's newest versions find "long zhu" by themselves, with the space; not "longzhu", "lz" or the other characters.
- **The names of everything in the library** are asked for when Search opens (they were when a search found nothing). `MORE_MS`: what was found waits a second for them at most.
- **Unnamed chapters:** `repeatedIn` and `findRepeated` in `electron/segments.ts`, core `Segments.kt`, with the examples in `tests/examples/chapters.json` under `seasons`. The episodes around one are asked for only if it has a chapter that could be a song. Downloads save what was found. Nobody has tried it on real files yet: if it offers to skip a part of a story, `SONG_S` and `enough` are what to look at.
- **FZZhunYuan** is a font the user installed on their Mac. It's Founder's, so it can't come with Marquee: the list shows it where it's installed (`src/overlay/fonts.ts`). Android has no choice of font at all; it would take a way to open a font file.
- **The outline** in the browser and on the Mac is a drawing over the words (`SubtitleLine` in `src/web/PlayerHost.tsx`): where the page put each run of words is read from it, then they're drawn there as SVG, the only thing in Chromium with round corners around text.
- **In the fake server** 潮汐小镇 is a show in Chinese whose files have chapters without names.

**Skip Intro from a chapter's name,** in 0.17.1, in all the apps. The user, on 2027-01-02, tried an episode on their Android phone whose chapters are "片头 Opening" and so on, and there was no button: "It doesn't show, or it couldn't recognise this as intro?" Their server hadn't marked it. Jellyfin only has such marks with a plugin (Intro Skipper, or its own Chapter Segments Provider, which reads chapter names too, but on the server).

- **The rules** are `kindOfChapter`, `withChapters` and `findSegments` in `electron/segments.ts` and core `Segments.kt`; both read `tests/examples/chapters.json`. Add a name there first when one is missing.
- **Only episodes,** the whole name, and 10 s to 4 min: a button over a part of the story is worse than none.
- **Asked again:** the marks were asked for once, as the video began, and one answer that didn't come meant no Skip for the whole episode, in all the apps.
- **In the fake server** Starfall Academy is an episode like the user's: nothing marked, the chapters named. `fail=/MediaSegments` is the server that can't say.

**Smaller, and less work for the device,** in 0.17.0, in all the apps. The user, on 2027-01-02: "time for clean up and code efficiency, i want this to be 100x more efficient for this app in all kinds of platform, get rid of unneccessary codes and bugs". Every app was measured first, then what stood out was changed. A hundred times isn't there to be had: most of the waiting is for the server, and playing a film is close to what it has to cost.

| | 0.16.0 | 0.17.0 |
|---|---|---|
| Android's APK | 19.7 MB | 10.2 MB |
| The Windows installer, and the portable exe | 163.9 and 149.0 MB | 153.5 and 140.2 MB |
| The Mac app on the disk (the rest is Chromium) | 283.5 MB | 264 MB |
| Work for 4.3 s of scrolling a library of 600, on a computer slowed down four times (three times each, in turns) | 1.9 to 2.0 s | 1.0 s |
| Late frames in it: no real difference | 7 to 12 of 244 | 7 to 8 |
| Work for 3 s of waiting on Home for a slow server, slowed down the same | 137 ms | 8 ms |
| The web version's first page, 80 ms away at 10 Mbit/s, nothing kept | 0.77 s, 9 files | 0.66 s, 3 files |

- **The grey shapes** had a light running over them by `background-position`, which the page has to draw again sixty times a second for each of them. What holds them breathes now (`.breathes`, only its opacity), and the graphics chip does that alone.
- **What's packed:** `dependencies` in package.json is only what goes into the app as it is (koffi, which is native). Everything else is bundled. `electronLanguages` and koffi's `${platform}_${arch}` leave out what the build isn't for, and the desktop takes one of JASSUB's two engines. Android's libraries are compressed in the APK (`useLegacyPackaging`): they're most of it.
- **The web version's start** is one file: `src/web/start.ts` puts the bridge in place before the app's modules run, so these needn't be loaded after it. A part that only some videos need and that's gone, since the site was updated, has the page load again once (`vite:preloadError`).
- **Looked at and left:** resting on Home the Mac app takes 4 % of a core while the picks change and 0.3 % further down; Android 0.2 %. After a dozen pages, or 400 random presses in a browser, memory is where it was. Android starts in 0.15 s, the Mac app shows everything in 0.5 s. Playing takes 7 % of a core on Android and 16 % on the Mac.
- **Unused code:** nothing in the styles, resources or functions; a few fields and some `export`s nobody needed are gone. Code that looks alike in `electron/playback.ts` and `src/web/player.ts` talks to two different players.
- **Found by pressing at random** (5,300 times on the emulator as a phone and a TV, 1,800 in a browser, with the server slow and failing too): no crash. But Marquee could be open twice on Android, since a notification opened it unlike the launcher does (`opens` in `MainActivity.kt`, and `singleTop`).

**A watchlist,** in 0.16.0, in all the apps. The user, on 2027-01-01, after seeing it as pictures: "okay build the watchlist also". The rules are in STANDARDS §7.

- **Where it's kept:** Jellyfin has no watchlist (wanted for years, nothing in 12.4). It does have a rating from 0 to 10 for each person and title (`UserData.Rating`) that its own pages don't show; 6.5 and more counts as "liked", and the filter `Likes` asks for those. Other apps (AFinity, Jellyfin Enhanced) keep their watchlist as likes as well. So no list has to be read and written as a whole, two devices can't overwrite each other, and it survives a film's file being replaced. Marquee's number is 7 (8 when the title had been watched already) plus the seconds since 1970 divided by 10¹⁰, which says when it was saved. Likes of other apps (10) are at the end of the row; anyone's own 7.5 or 9 isn't a like of ours and is left alone.
- **It leaves by being watched,** by the rule only: the number stays until a day later, when the next Home that opens takes it off the server (`isDone`). Shows don't say when they were watched, so theirs stays, and new episodes of a finished show bring it back.
- **Checked** with real servers of all four versions, from the desktop's side and Android's (`tests/server/api.test.ts`, `RealServerTest.kt`); the rules by examples both sides read (`tests/examples/watchlist.json`); in a browser, on the emulator as a phone, a small phone, a tablet and a TV, and by the TV check (`watchlist` in `tests/tv/check.mjs`).
- **The focus** goes to the card beside one that has left its row, in every row, also while another page or a menu was open (`src/beside.ts`; `shows` in Android's `Focus.kt`).
- **The first title saved brings a row** above the one it was opened from, and the TV check showed that coming back was a row off then. That row is where it was now (STANDARDS §7, "Stack navigation"): a list on Android only remembers how many rows down it was.

**Downloads that look after themselves, and smaller ones,** in 0.15.0, on the Mac, Windows and Android. The user, on 2027-01-01: "now i want more of a feauture sides", and to a list of six: "maybe 3 and 4, 2 i am notsure how it looks" (3 and 4 are these; 2 was the watchlist). The others on the list were two subtitles at once, Marquee on the TV with the phone as its remote, and finding subtitles that are missing. The rules are in STANDARDS §11, Downloads.

- **Next episodes:** `electron/following.ts` and core `Following.kt` say which; `lookAhead` in both `downloads.ts` and Android's `download/Downloads.kt` fetches and removes them. `FollowJob.kt` (job 7002) looks every six hours without the app. Tried in a copy of the Mac app and on the emulator: one that's watched, or marked as watched, goes and the next comes; one that's removed by hand stays away; switching it off keeps what's here; on mobile data they wait for Wi-Fi while others come; the job runs with the app closed.
- **Smaller copies:** `smaller.ts`, `pieces.ts`, `pieceFetch.ts` and their twins. A copy that was broken off and gone on with is checked with real servers of all four versions (`tests/server/downloads.test.ts`): every picture once, in order, and a jump leads to the same one as in the film. The same files were played on Android and in mpv on Windows, across the break.
- **How a server goes on after a break** isn't how one would think (Traps, "Jellyfin"). `tests/examples/pieces.json` has the three ways.
- **Nobody has done it with a large film at home:** how long a server takes for one, and whether it minds.

**Quicker,** in 0.14.0. The user, on 2027-01-01: "i need quicker loading for everything, especially video, i found it a bit slow on mac, or maybe the backdroup apperaring while loading make me feel slow", "do the tv cant modify even styled subtitles?", and to the list of what could come next: "1，2not needed other can continue" (1 was clearer voices, 2 a question whether anyone's still watching: don't bring them back).

- **Where the time went on the Mac.** The app's own sound (0.12.0) held three readers on the file, and a browser's engine opens six connections to one server at most: what was read early kept the real ones waiting. `electron/readAhead.ts` gives the real ones their turn now. It also began at a key frame up to ten seconds back and had to decode all of that sound first: it begins right before the place now (`near`), and gives out what's here instead of waiting for a whole part (`flowing`). How many frames may come out of order is read from the film (`lateOf` in `src/keyframes.ts`), not taken for 16.
- **No artwork in the player** (STANDARDS §2.6, §8): `Curtain` took the place of `Artwork.tsx`, `fromPage.ts` and `OnPage.kt`.
- **A page's video is ready by itself** 450 ms after it came in (370 on Android). That's a few megabytes for every page that's opened. If a server turns out to mind, `useReady` in `src/play.ts` and its twin in `Detail.kt` are the place.
- **The start:** the window shows once the first page says it's drawn, pictures included, or after half a second (`window:drawn`). The compiled code is kept between starts (`codeCache`).
- **Search** (`src/near.ts`, core `Near.kt`): when the server finds no title, the names of all of them are asked for once and compared on the device; they're kept for ten minutes. Tried with 600 titles; comparing 20,000 takes a tenth of a second on the Mac. A phone does it beside its screen, the page doesn't.
- **Styled subtitles in one's own look on Android** (`AlsoAsWords` in `Engine.kt`, `asWords` in `Subtitles.kt`): tried on the emulator as a phone and as a TV with a remote, with a track inside the file and one beside it, switched on and off while it plays. Italics the maker set stay.
- **One screen turns into another in 320 ms,** not 400, in all the apps and into full screen on the Mac.

**Less in the way of the film,** in 0.13.0. The user, on 2027-01-01, chose the first four of what had been found (What's next): "Build the 4".

- **Skips without the controls** (STANDARDS §8, "Player"): `NOTED` in `electron/keys.ts`, `noted` and `Taps` in Android's `PlayerActivity.kt` and `Touch.kt`. A single tap on the left or right third waits 300 ms there now, to know that it isn't the first of two.
- **Home rests** (§2.6): on the Mac 10 % of a core on average instead of 31 %, 2 to 4 % between two picks, and nothing after 2 minutes without input. Android on a phone: 2 to 4 % between two, before that 14 % all the time. An animation of 32 steps was no help: while any runs, Chromium draws 60 times a second.
- **"What did they say?"** (`electron/said.ts`, core `Said.kt`, examples in `tests/examples/said.json`). The web player shows a `Wanted` that's `unasked`, mpv gets another `sid` once it's where it skipped to (`showSaid` in `playback.ts`), Android selects another track (`said` in `PlayerModel.kt`). Tried in Chrome, in a copy of the Mac app and on the emulator as a phone and a TV: files beside the video and inside it, styled ones, and forced ones that come back afterwards, without a stutter. mpv only on GitHub's Windows machine. **It needs to know what's spoken:** a file whose sound has no language shows none. If people miss it there, the server's own language for the title could stand in.
- **Goes on 10 s earlier** after more than 3 hours (`goesOnFrom`, examples in `tests/examples/resuming.json`). Jellyfin only keeps when a title was last *started*, so the 3 hours count from there: longer than a film, so that a pause for dinner goes on exactly where it was.
- **Found on the way:** on Android no subtitle file showed any more once one had come to its end (`Lines.readData` in `SubtitleFile.kt`).

**Dolby and DTS sound,** the first half of step 3 ([What's next](#whats-next)), is in 0.12.0: the server has nothing to convert any more when a film's sound is Dolby Digital, Dolby Digital Plus, DTS or TrueHD.

- **The decoders** (`decoders/`, [how they're built](docs/BUILDING.md#the-sound-decoders)): FFmpeg 9.1's, under the LGPL, with 300 lines of our own around them, once as WebAssembly and once for Android. GitHub builds them and compares what they make of FFmpeg's own test sounds with FFmpeg itself, sample by sample: Atmos in TrueHD and Dolby Digital Plus, DTS-HD, DTS-ES, DTS 96/24, up to 7.1.
- **The page** (`src/web/sound/`, Mac and web): `own.ts` is what the player talks to, `worker.ts` reads and decodes, `frames.ts` finds the frames in an MKV or MP4, `splice.ts` lines the two up, `boxes.ts` writes the MP4 the browser gets. What can't be done this way goes the old way, with the server converting only the sound (`withoutOwn` in `player.ts`). Tried in Chrome and in a copy of the Mac app: a click against a flash (within 30 ms, the same as sound the browser plays by itself), jumps, other tracks, other speeds, gaps, a cut line, HDR, AV1, a film of 96 Mbps, downloads without a server.
- **Android** (`player/OwnSound.kt`): after a receiver that takes the sound as it is, and after the device's own decoders. Tried on the emulator, debug and release, with a tone in each speaker.
- **Nobody has heard it on real speakers:** surround on a Mac with an amplifier, a phone's own speakers, a TV without a receiver. Objects (Atmos, DTS:X) are played as the 7.1 or 5.1 they're built on, as everywhere but on a receiver. **Safari and Firefox have only been thought through:** where Media Source Extensions or FLAC in them are missing (an iPhone), the server converts as before.

**Marquee on the TV,** step 2 of the direction ([What's next](#whats-next)), is out in 0.11.0. The user, on 2026-12-31: "After this release, start working on android tv os one also". What's below is what it needs to know next, above all **an evening on a real TV**.

- **How smooth it is on a TV.** The user, on 2026-12-31, with 0.11.0 on a real one (which one isn't known): "it is very laggy, i dun think it is a tv problem? since youtube and all doesnt feel like that". Two causes. *Nothing was compiled:* an APK from a file is `status=verify` (`dumpsys package dexopt`), so Android interprets all of it; the updater now hands Android the list of what to compile (`update/Precompiled.kt`, a `.dm` beside the APK in the same session), and a TV's copy without it is installed once more, by itself when Marquee is left (twice at most) or from Settings. Google may ask on the TV about a file it has never seen, "App scan recommended" (Play Protect, verdict 9 in the log): it goes in once that's answered, or at the next leave. *Too much was painted:* the picks under the rows, two or three pictures and up to six shades, each over the whole screen. Measured on the emulator with slow cores, the app's work: along a row 371 ms before and 122 to 164 now, down and up Home 504 and 139 to 182, opening a title 283 and 106 to 148. With drawing in software a step on Home took 136 ms a frame and takes 51 to 66. The user on 0.11.1, on their TV: "it definitely feels smoother now, but i think some animations or transition still feels laggy, but overall i think are fine", and then "Smooth them out". What was left: a page is built in one or two long frames while its animation's clock runs on, so that jumped. 0.11.2 has a clock that waits (`ui/EvenClock.kt`, both activities), and a change of pages that paints one of them at a time (`givesWay` in `ui/ScreenMotion.kt`). The long frames now come before anything moves; after them the app needs 1 to 4 ms a frame on slow cores, and with weak graphics a change takes 400 ms instead of 520. **To be heard from the real TV:** 0.11.2. How to measure: Testing tricks.
- **Done,** tried on the emulator as a TV with a pretend remote (Testing tricks): every page (`ui/components/Stage.kt` is Home's, `RowEntry` in `Cards.kt` how a row is entered), and the player: `player/Steer.kt` gathers the arrows, `PlayerActivity.kt` has the keys, `PlayerFocus` in `PlayerScreen.kt` says where the focus goes, `Frame.kt` the sizes, `ScreenRate.kt` asks for the film's frame rate. Phones and tablets were looked at again after it, with touch and with a controller. A TV's Home was also tried with a mouse, without animations, without the server and with one that has nothing to pick from. What it should do is in STANDARDS §5, §7 and §8.
- **A press or a hold** (`Held` in `ui/Keys.kt`): Compose tells them apart by when it hears of the key, so on a busy TV a short press on OK opened a title's menu. The key itself decides now: it comes again while it's held, and says when it was let go.
- **Never seen for real:** a TV changing its frame rate (the emulator has 60 Hz only; that the surface asks for the right one shows in `dumpsys SurfaceFlinger`), and any real TV. TVs with Android 11 and older, the Shield among them, don't change it at all: that takes choosing a display mode by hand (`preferredDisplayModeId`).
- **Signing in without typing** (Duet's, merged on 2026-12-31): core `Nearby.kt` finds servers, `ui/screens/Login.kt` lists them, and on a TV goes on to a Quick Connect code. Tried on the emulator with the fake server: one server, three, none, one that comes later or can't be reached, a code approved, expired or not to be had. Real servers of all four versions answer the search on GitHub's machine (`RealServerTest.kt`). Not tried on a real home network, nor with a TV. A server in a container hears the question only if UDP port 7359 gets to it, and may give an address nobody else can reach. An app that targets Android 17 may need the permission for the local network. The desktop apps don't look for servers, and the user doesn't need it (2027-01-01).
- **How large it is on a TV** (the user, 2026-12-31: "tv is large compare to a tablet, so, the ui could be scale down a little bit to suit it, use 55" and 65" 4k tv to demonstrate"): 85 % of the system's sizes, one number (`MqSize.tvWidth`), made into the density an activity stands on (`forTv`). 90, 85, 80 and 75 % were compared on a 4K emulator, with how large words and buttons look from 2.6 m; the reasons are in STANDARDS §5. Not seen on a real TV. If it should be another size, `adb shell settings put global marquee_width 1200` (80 %) shows it in a debug build after a restart.
- **Sound for a receiver or soundbar** (Duet's, merged on 2026-12-31): `data/SoundOutput.kt` asks Media3 what the output takes; what it doesn't is decoded in the app since 0.12.0, so the server isn't told about it any more. The player's side is mine: `SoundOut` in `Engine.kt`, and "Sound that goes out as it is" in `PlayerModel.kt`. Tried on the emulator with a pretend receiver (a sink that takes Dolby and DTS and drops them; it isn't in the repo): another speed and back, another track, the server gone meanwhile, a receiver switched off in the middle, one that refuses, and one that's away while the TV changes its rate. Real servers of all four versions send it as it is (`dolbySound` in `RealServerTest.kt`). **Nobody has heard it: it needs a real TV with a receiver,** whose display says what arrives (AC3, E-AC3, TrueHD, DTS, DTS-HD, Atmos). TVs that call their output something else than HDMI, ARC, eARC or optical stay as before. DTS and TrueHD in transport streams are still converted: Media3 doesn't find them there. A film started within two seconds of closing another may find the receiver still away, and is decoded.
- **Continue Watching on the TV's own home** ("Play Next" on Android TV): core `TvRow.kt` says what belongs there, `tv/TvHome.kt` gives it to Android's own store (`TvContract.WatchNextPrograms`, no library), `tv/TvPictures.kt` makes the pictures and hands them out. It's brought up to date after a video, after a change in the app, when Marquee is left, and every hour by a job. One that's taken out there comes back with `browsable` 0, and is taken out of Continue Watching for the account. `MainActivity.toPlay` is what a card opens. Seen on GitHub's Android TV, with all of that. **Not seen: Google TV's own row.** Its home shows nothing without a Google account, and nothing Google writes says whether it shows apps that aren't from the Play Store. **Google ends this store's support in the second half of 2027.** What replaces it, the Engage SDK (`com.google.android.engage:engage-tv`), sends what's being watched to Google's servers and needs an application to Google and a question to the person: the user's decision, and only `TvHome.kt` would change.
- **Duet's part is done and merged:** signing in, the sound, and the check on real TV systems (`tests/tv`, `.github/workflows/tv.yml`). The user, on 2026-12-31: "he done with the tv check, merge it, and u just do the reamining part is fine".
- **Small things the check showed, left as they are:** at the top of a TV's Home a screen reader isn't told of the picks, because the rows' list lies over them (`Stage.kt`). When Home's picks take longer than five seconds to load, the focus goes to the first card without them (`PageFocus.comes`).
- **Installing and updating on a TV:** android/README.md says how. The README's Android button and that page lead to `Marquee-Android.apk`, which the release workflow attaches since 0.11.0. An update goes in by itself once Marquee is left (`Updater.left`). Seen to work on the emulator (Android 17), and Google Play Protect refusing it once: then it stays ready for Settings. Not seen: Android's own questions on a real TV, where they look different.
- **Little memory:** what's kept of a video goes by the device (`reserveBytes` in `player/Reserve.kt`), pictures get half as much room where Android says it's a low-RAM device, and a TV that's left has no decoder and no video in memory (`PlayerModel.rest`). Measured on the emulator with a debug build: 125 MB on Home, 199 MB while playing 1080p. Google asks for less than 280 MB on a TV with 1 GB. Not tried on one.

**How fast it is,** to compare with after a change. Measured on 2026-12-25 with a server 60 ms away that needs 3 s or more to read subtitles out of a film, from pressing Play to the first picture and the first words; the second pair is when the pointer had rested on Play. Below it a film like real ones (1080p, 20 Mbps, a key frame every ten seconds) over a line of 50 Mbps. Windows hasn't been measured.

| | Web | Mac | Android (emulator) |
|---|---|---|---|
| Play | 0.17 s, 0.21 s; 0.12 s, 0.13 s | 0.19 s, 0.28 s; 0.05 s, 0.05 s | 0.25 s, 1.1 s (the first line is half a second into the film) |
| Resumed in the middle | | 0.9 s; 0.15 to 0.8 s | 0.3 to 0.45 s |
| A jump to what isn't loaded | 0.11 s | 0.13 to 0.34 s | |
| A film with 23 MB of fonts | 4.5 s: a page can't get between its player and the file | 0.8 s | 0.8 s |

On 2027-01-01, with films like real ones (HEVC, 20 Mbps, a server 20 ms away over a line of 100 to 200 Mbps), in a copy of the Mac app, from pressing Play on a title's page to its first picture, before and after 0.14.0:

| | 0.13.0 | 0.14.0 |
|---|---|---|
| A film with Dolby sound, from the start | 1.9 s | 0.3 s |
| The same, going on in the middle | 5.5 s | 0.2 to 0.3 s |
| A film with AAC, from the start | 1.0 s | 0.25 s |
| The same, going on in the middle | 4.3 s | 0.4 s |
| The app's start, until everything is there | 0.73 s, empty before | 0.45 s, in one go |

All four apps share one look and one set of parts: read [STANDARDS](docs/STANDARDS.md) §1 to §4 before touching the UI.

Known and left as they are:

- With statistics on, the box covers the first letters of a very wide subtitle on a phone.
- On Windows a smaller version that starts in the middle takes 3 to 4 seconds longer on a slow line: mpv loads its first pieces twice.
- While the controls show, plain subtitle lines at the top of the picture move under the title, but not on Windows (mpv can't move them) nor styled ones on the web and the Mac.
- In a browser, after typing another `#…` address by hand, Back does nothing the first time.
- Continue Watching doesn't list a title that was first watched offline until the server is back.
- A server on the same computer, with no network at all, counts as "Waiting for a connection" for downloads.
- The user needs to back up Android's signing key (`~/.android/marquee-release.jks` on the Mac) and its password: without them no update can be installed over the copies people have.

## Where to look

STANDARDS says how things should behave; the files themselves say at the top what they're for. The parts that took the most work:

| What | Web, Mac, Windows | Android |
|---|---|---|
| The look: values, shared parts, glass | `src/shared.css`, `src/styles.css`, `src/components/` (`Tabs`, `Picker`, `Group`, `Facts`, `MarkButtons`, `Icons` …), `src/tone.ts` | `ui/theme/Tokens.kt`, `ui/theme/Theme.kt`, `ui/Glass.kt`, `ui/components/`, `ui/Tone.kt` |
| Movement | `src/motion.css`, `motion.tsx`, `transition.ts` (artwork travelling between pages), `pictures.ts` (which pictures are here already) | `ui/Motion.kt`, `ui/ScreenMotion.kt`, `ui/Carry.kt` (artwork between pages), `CarryWords.kt` (what a pick and its page both say), `CarryPage.kt` (a whole page back into its card), `Pictures.kt` in core, `MqMotion` in `ui/theme/Tokens.kt` |
| The desktop's windows | `electron/main.ts`; `place.ts` (where a window goes), `glide.ts` (how it gets there), `revive.ts` (controls that stopped); for the Mac `macFullScreen.ts`, `macControls.ts` and `macGlass.ts`, which talk to AppKit through `objc.ts`; for Windows `playerWindow.ts` with `win32.ts`, and `src/overlay/WindowFrame.tsx`, which stands in for the title bar | |
| Which screens are open | `src/navigation.ts` (five stay alive), `src/web/routes.ts`, `src/back.ts` | `ui/Nav.kt`, `ui/AppRoot.kt` |
| What's known about titles, watched, favourites, places | `src/titles.ts`, `src/marks.ts` | core `Titles.kt`, `ui/AppState.kt` |
| The server is gone, and back | `src/reach.ts`, `useAsync` in `src/ctx.ts` | `data/Offline.kt` (`Connection`), `ui/AppState.kt` |
| Player controls | `src/overlay/` | `player/PlayerScreen.kt`, `Dock.kt`, `Frame.kt` (every size), `Touch.kt`, `Prompts.kt`, `PlayerSheet.kt` |
| Pictures over the timeline | `src/overlay/Preview.tsx` (which ones), `stills.ts` (making them), `src/keyframes.ts` (which key frames there are) | `player/Stills.kt`, `Film.kt` (reading), `Dock.kt` |
| Having a video ready before Play | `onWay` in `src/play.ts` (when), `electron/early.ts` (what was asked ahead), `prepare` in `electron/playback.ts` and `src/web/player.ts` | `ui/components/OnWay.kt` (when), core `Early.kt`, `player/Ready.kt`, and `player/Head.kt` for the file itself |
| Keeping minutes of a video ready | `electron/readAhead.ts` on the Mac; mpv does it on Windows; a browser keeps what it likes | `player/Reserve.kt` |
| Beginning at a key frame | `quickly` and `readStart` in `src/keyframes.ts`; `pick` in `src/web/player.ts`; `quick` and `landed` in `electron/playback.ts` | `Kept` in `player/Reserve.kt` |
| Fonts attached to a film | `electron/readAhead.ts` (Mac) | `player/Head.kt` (left out), `Fonts.kt` (fetched) |
| Reading a video's file in parts | `src/film.ts` (the index of an MKV, WebM or MP4), `parts.ts` (fetching) | `player/Film.kt` |
| Searching: slips, pinyin | `src/near.ts`, `src/pinyin.ts` with `shared/pinyin.txt`; `others` in `src/api/jellyfin.ts` | core `Near.kt`, `Pinyin.kt`; `others` in `Jellyfin.kt` |
| Subtitles | `src/web/subtitles.ts` (where they come from), `src/filmsubs.ts` (out of the file), `PlayerHost.tsx` and `assWorker.ts` (drawing); on Windows mpv does all of it | `player/Subtitles.kt` (drawing), `SubtitleFile.kt` (files beside the video) |
| Dolby and DTS sound | `src/web/sound/`; on Windows mpv does it | `player/OwnSound.kt`; both from `decoders/` |
| Engines | `electron/playback.ts` (mpv), `src/web/player.ts` with `PlayerHost.tsx` (web and Mac) | `player/PlayerModel.kt`, `Engine.kt`, `SessionPlayer.kt` |
| What's in Continue Watching, and what was taken out | `src/watching.ts`, `useWatching` in `src/screens/Home.tsx` | core `Watching.kt`, `ui/screens/Home.kt` |
| The watchlist: how it's kept, and what's in the row | `src/watchlist.ts`, `useWatchlist` in `src/screens/Home.tsx` | core `Watchlist.kt`, `rememberWatchlist` in `ui/screens/Home.kt` |
| Rules both sides share, with the same tests (examples both read: `tests/examples`) | `electron/{tracks,segments,playerInfo,names,downloadRules,fileFetch,http}.ts` | core `Playback.kt`, `Player.kt`, `Segments.kt`, `Names.kt`, `Downloads.kt`, `Fetch.kt` |
| Downloads | `electron/downloads.ts`, `src/downloads.ts`, `src/screens/Downloads.tsx` | `download/` |
| Choosing several of them | `src/select.ts` (what's chosen, what a row does), `src/components/SelectBar.tsx`, `Either.tsx` (two things that take turns in one place) | `ui/Selecting.kt`, `ui/TabBar.kt` (turns into the bar on a phone) |
| Updates | `electron/updater.ts` | `update/`, core `Updates.kt` |

## Traps

Things that cost time to find out.

**Electron and the Mac**

- **The Mac's glass is in the window's own content view, above the page's view** (`macGlass.ts`, `hostView`). Chromium stretches everything inside its own view over all of it whenever it lays it out: a new window size, or back from the Dock.
- **koffi calls native code on a stack of its own**, and V8 stops the app if JavaScript runs there. A call that makes Electron emit an event at once (a window getting the focus) has to be left to AppKit's own loop: `later` in `objc.ts`. Calling AppKit's `makeMainWindow` directly ended the app when a video opened while it was hidden. What AppKit itself calls (`answer`) runs on the usual stack and may do anything, except call such a method through koffi.
- **macOS shows a window with what was on it last** until its page has drawn again. The page saying that it has drawn comes a frame before that's on the screen. The controls window is kept from one video to the next, so between two of them its page draws nothing, and the window goes only once that's on it (`emptied` in `macControls.ts`).
- **AppKit makes the window with the keyboard the main one too,** and only the main window's three buttons have their colour. Giving that back afterwards shows them grey for a frame. So a window without a minimise button can't be the main one here (`keepMainWindow`), and Electron's `isFocused()` and `focus` event, which mean "main window", never come for the controls window: ask `isKeyWindow`.
- **A window on the Mac has its new size at once and its page a frame or more later:** until then the page shows small in a corner, or cut off. `unseen` in `macFullScreen.ts` holds the screen still for that moment (`SLSDisableUpdate`, private; macOS lets go by itself after a second). The screen may be in the middle of a frame as it's told to, and what changes during that one still gets into it, so the change comes a frame after the hold (`HELD_MS`). A page's own frames run ahead of what's on the screen, the more so the slower the Mac: the hold lasts longer where the page took longer. AppKit's own `NSDisableScreenUpdates` lets the window's frame through one frame too early.
- **A window that grows step by step always has an empty strip on it,** because Chromium draws it in its new size without waiting for the page. The page goes by the size of its own AppKit view, though (`WebContentsViewCocoa`), and that may be another than the window's: `follows` in `macFullScreen.ts` has it laid out about 75 ms ahead of the edge as it grows, and in its last size another 100 ms before the edge is there; as it shrinks a frame behind it, because macOS may be late with the edge, and then a page that isn't leaves a strip. Chromium gives it the window's size again whenever the window changes, so that has to be put right in the same go (`paged`). GitHub's Macs, which have no graphics card, can't keep that up over Home. Measured there on 2027-01-01, with Home at rest and moving: of 41 times that the page followed, 19 showed a strip for some frames; of 23 where it was laid out once instead (`SLOW_MS`), two did. So `tests/mac` makes Home slow on purpose, and the page without anything in it is the one that follows.
- **A page whose window is covered by another draws only three times a second,** and still says it's visible. Bring the window to the front before measuring anything on it (`win.moveTop()`), and count its frames first.
- **Native calls sent one after the other may show one by one,** even inside a transaction, and a window's `setFrame` puts on the screen whatever was changed before it. `together` in `objc.ts` makes them in one go; take an animation away first and set the frame after it.
- **AppKit keeps a normal window between the menu bar and the Dock.** `setEnableLargerThanScreen:` lets it be as large as the screen, and has to stay on from the start of leaving full screen until the landing. macOS's own way out gives a window that was moved with `setBounds` the size it was made with: `landing` in `main.ts` says where it belongs.
- **Electron counts a change to full screen from the moment it asks AppKit** and keeps later requests until AppKit says it's done. So `toggleFullScreen:`, answered here, has to reach AppKit in every case, whatever went wrong. While a menu is open, also the one macOS opens at the green button, a request waits until it has closed.
- After the window's buttons were hidden while it changed (`setWindowButtonVisibility`), macOS puts them at its own place: `placeMacButtons` after it, every time.
- **Chromium works out by itself which of the app's windows are covered,** and has their pages stop drawing after a second. When the main window is brought to the front (`show()`, which a click on the Dock icon does), it takes the controls' window for covered by it, being just as large, and never looks at a child window again. So the controls' page isn't throttled at all (`backgroundThrottling` in `macControls.ts`). `document.visibilityState` says it, and `isOccluded` on the NSWindow does at once.
- A `<video>` that's completely covered stops being drawn, and shows the picture it had then for one frame when it's bared again. So the upscaler's canvas fades away over it (`src/web/upscaler.ts`).
- **`setBounds(…, true)` on the Mac holds up the whole main process** until AppKit's animation is over (170 to 200 ms). `electron/glide.ts` moves the window in steps instead.
- **After the Dock, macOS gives the keyboard to the main window**, not to the controls over it. `typed` in `macControls.ts` passes the key on and gives the controls the keyboard again.
- Since Electron 35 a window draws all its web pages into one layer at the bottom, so a native view lands above every page. The player's glass is in the main window and its controls are in a transparent child window above it (STANDARDS §11). Don't swap the class of that window to change how it behaves: the windows are already observed, and it crashes.
- The page with the Mac player's controls is made for the first video and kept. `setActive` in `electron/macControls.ts` tells it when a video opens and closes (`overlay:active`), and its controls are made anew for each (`ControlsWindow` in `src/main.tsx`).
- A window that's shown while nobody in it has the keyboard gives it to its first button, as if by Tab: a ring around it, controls that stay up, and Space presses it. Focus its page before `show()` as well as after.
- macOS rounds a frameless child window's corners even in full screen. Into full screen and out of it, the window has its new size at once while the screen still shows the old one, and the child is hidden and shown again on the way: anything of ours that's seen meanwhile jumps (`turn` in `electron/macControls.ts`, `src/overlay/turn.ts`).
- Optional chaining skips the arguments too: in `a?.b(f())` nothing calls `f` when `a` isn't there. That kept the window from taking the picture's shape before macOS 26.
- `limitPermissions` in `electron/main.ts` refuses everything the pages don't need. Styled subtitles need `local-fonts`: without it they silently lose the Mac's fonts. libass saying "glyph 0x0" once for each font means it has no font at all.
- `net.isOnline()` can be trusted when it says no, not when it says yes.
- `-webkit-app-region: drag` is inherited and the last box wins, so a shade behind the header can cover its buttons: a click then takes hold of the window (STANDARDS §11). Clicks sent through the debugging port never show it, because they skip the window: see [Testing tricks](#testing-tricks).
- An app started with `--inspect` hangs at quit once a debugger was attached. Use `--remote-debugging-port`.
- A promise kept with `x ??= start()` is cleared with `.finally` on the outside, never inside `start`: it may finish before it's been kept.

**mpv and Windows**

- mpv fetches http with libcurl unless told not to: it tries five times without a pause and ignores `network-timeout`. With `curl-enabled=no` FFmpeg does it, and `reconnect…` and `network-timeout` work.
- With `keep-open` a video that ends stays open. `eof-reached` turns true only once both picture and sound are at their end, and a lost connection looks just like the end: `onEnd` in `electron/playback.ts` compares the place with the length.
- A property is only reported when it differs from what was last reported, looked at once per round of mpv's loop. A quick pause and play in between is never heard of, so `askPaused` asks.
- When mpv ends by itself its pipe closes first, without a `shutdown` event, and the process is gone up to half a second later. mpv waits for its built-in scripts then, so `mpv.conf` leaves them out; `ytdl_hook` alone took up to 370 ms, and it runs `yt-dlp` with the address of whatever doesn't open.
- Every shader in `glsl-shaders` costs a copy of every frame, even when its `//!WHEN` leaves it out. On a slow computer only taking it off the list helps.
- mpv draws subtitles after our shaders, so the glass can't blur them: nothing of ours may lie over them. They stand on the sheet (`sub-lift`).
- Lines added at the end of `mpv.conf` land in its last profile. Put them at the top.
- Windows hands the media keys to mpv's own media session as well as to the window in front.
- **mpv's `cache-speed` counts the time between the pieces of a converted stream too,** so one reading of it can be a tenth of what the line carries. The best second of the last few is what counts (`least` in `electron/quality.ts`).
- A PC that's too slow for a video plays it at half speed with nothing loaded ahead, exactly like a slow line. Only `paused-for-cache` tells the two apart.
- mpv leaves late frames out to keep up with the sound. Without sound, or once it's over, it counts none and plays in slow motion.
- Windows puts mpv's window in front a few milliseconds before mpv takes keys: a key in between goes nowhere, and only a script is that quick. Its keys reach us through its pipe, so be connected before its window is there: nothing that holds up the main process after `mpv.start()`.
- Keys pressed before the controls are up wait in `electron/playerWindow.ts` until the controls' page says it listens (`overlay:listening`, from `onKey` in the preload). They used to be handed over when the state was first asked for; the Windows check asks for it too, and when it asked first the key went to nobody.
- mpv makes its window tiny and out of sight, then gives it its size, then shows it: nothing may follow its size before it's visible. A page's `ready-to-show` comes before the page takes keys.
- PowerShell splits `-c.name=value` at the dot unless it's in quotes.
- **mpv.exe doesn't start without `vulkan-1.dll`** (0xC0000135, before it can say anything), and Windows itself doesn't have it: the driver of a graphics card brings it. It has to lie beside `mpv.exe`; on the PATH doesn't count. Electron's own package for Windows has one.
- **A program started on Windows gets every handle that can be inherited just then,** and while Electron starts a page's program, that page's line to the app is one. mpv, started at the same moment, kept it open: the page crashed or was ended, and neither `render-process-gone` nor anything else said so. So `prepare` in `playerWindow.ts` waits for the page's process first.
- A page is called unresponsive only once it hasn't answered the mouse or a key for about 16 s, and never while a debugger is connected to it. `Page.crash` is never answered on Windows, so don't wait for it.
- **Without a graphics card, or before Windows 11, see-through spots of our window let the mouse through** to mpv's (`WS_EX_LAYERED`, asked in `letsThrough`). One 255th of black is enough to stop that.
- The Windows key's second press comes to a page as a repeated one (`e.repeat`), because mpv's window has the keyboard when it's let go. `GetSystemMenu` gives nothing for another program's window, so its menu is one of ours.
- A press is handed to another program's window with `ReleaseCapture` and a posted `WM_NCLBUTTONDOWN`. If the button is up again by then, the window hangs on the mouse until the next click: `grab` in `win32.ts` looks first.
- Windows Server draws only an outline of a window that's being dragged, so there everything seems to follow perfectly. `dragWhole` in `tests/windows/app.mjs` turns that off.

**Browsers**

- A browser plays the first sound track in a file it can decode, and leaves out the ones it can't without an error (AC-3, DTS, TrueHD: silence). `audioTracks`, to pick another, exists in the Mac app (the Blink feature `AudioVideoTracks`) and in Safari only.
- **More fed to a `<video>` than it has room for** (Media Source Extensions, about 150 MB of picture and 12 MB of sound in Chrome) is refused, not dropped. It makes room by itself, behind what's playing. `remove()` always takes everything up to the next key frame, so one that ends just behind what's playing takes that away too, and it stops for good.
- **Sound in an MKV may say it starts early** (`CodecDelay`), a few thousandths of a second. FFmpeg's own command leaves that in when it writes plain samples; players don't.
- A picture it can't show is no error either: `videoWidth` stays 0 and the sound plays.
- After a finger, browsers send mouse events as well, and things stay "hovered". `mouse.current` in `PlayerOverlay.tsx` tells them apart. A trackpad pinch arrives as a wheel with `ctrlKey`.
- When a server disappears, a media element can stay silent about it for 30 seconds, so the player asks the server itself after 5.
- The subtitle worker must keep its name, `jassub-worker`.
- **A view transition is dropped without a word** when something on the new screen that has a `view-transition-name` stops being drawn while it runs (`display: none`, or taken out): `finished` comes true after a frame, and the page is just there. So what has a name hides by `visibility`, and what leaves by itself waits for the end (`whenStill` in `src/motion.tsx`).
- **A Mac changes its kind of scroll bar while the app runs,** from one that floats to one that takes 15 px of the page, as soon as a mouse is connected. Chromium doesn't lay out hidden elements again for that, so a hidden probe keeps the old width. Ours doesn't ask the system any more.
- On the web, and before macOS 26, the player's controls are in the pages' own document, so a class in `styles.css` gets at them too: one called `.bar` squeezed the player's.
- While a view transition runs, presses land on `<html>` and nothing on the page hears of them (`src/transition.ts` ends the change and passes the press on).
- In a view transition the browser moves `width` and `height` of `::view-transition-group` on the page's own thread and transforms on the compositor's: mixed, the frame and the picture in it drift apart whenever the page is busy, as it always is right after opening. `transition.ts` moves everything with transforms alone, which it works out itself at `ready`.
- Whatever a change starts from has to be measured before the page changes: a screen that has been put away is 0 wide. At `ready` the group of something that was the whole document stands at the identity, so the window's corner is read from the header's group.
- Vite's CSS minifier writes `.029` for `0.029`: read numbers out of a custom property with `/[\d.]+/g`.
- Chrome draws a moving layer that holds nothing but a small stretched picture at the picture's own size, which smears its last pixel into a dark edge. A background colour under it helps.
- A `radial-gradient` whose size mixes `%` and `px` in `max()` isn't drawn at all, without a warning.

**Android**

- ExoPlayer plays on without a picture when no decoder takes it, without an error (`noPicture` in `PlayerModel.kt` looks).
- Media3's `FrameExtractor`, given a film's address, loads about a second of it for each picture, and everything before the first one: in an MKV that's the attached fonts, tens of MB in some anime. So it gets one frame at a time from us (`Stills.kt`), each as a `MediaItem` of its own, since it doesn't load again for a moment it takes to be loaded already.
- The emulator's decoders know nothing of HDR: 10-bit HEVC doesn't play there, and HDR in AV1 is green.
- **Android keeps an app in the background from the network,** and says there is none (`activeNetwork` is null; `activeNetworkInfo` is there all the same). A TV's home starts Marquee's process for the pictures of its row, minutes before anyone opens it. Marquee then opened on "Couldn’t reach your server" for a moment, and the focus went to a button that was gone again. To see it: `adb shell am force-stop io.github.godyeh.marquee`, `adb shell content read --uri content://io.github.godyeh.marquee.tv/00000000000000000000000000000000.jpg`, wait three seconds, open the app.
- Compose counts scrolling to what has the focus as if a finger did it. Past the top of a page that pulls it down, and nothing lets go: `pulledByHand` in `ui/Pointer.kt`.
- A `LazyColumn` stays with its first row when something comes in above it, so the new thing is out of sight and the list isn't at its top any more. `requestScrollToItem` in the same composition keeps it there (`Stage.kt`).
- What has the focus loses it a moment before it's taken off the page, so a node that goes can't tell by itself that it had it (`PageFocus.went`).
- `NavHost` has its own animation for the back gesture; ours must be given as `predictivePopEnterTransition` and `predictivePopExitTransition` too.
- **Glass inside the page takes the app down.** The glass shows a recording of the page; if it's part of that page the recording holds itself, and the drawing thread dies of a stack overflow (a native crash: `adb logcat -b crash`, not in the usual log). Inside `BehindGlass` everything falls back to `solidGlass`.
- `glassy`, `solidGlass`, `animateContentSize` and a running `AnimatedVisibility` cut off what reaches past them: focus rings, shadows, a preview above a slider (STANDARDS §11).
- The block of a `graphicsLayer` also runs as the element is attached, for its semantics, before it has a place: nothing in it may count on `onPlaced` having run.
- `NavHost` takes a screen down as soon as its own exit is over, well before the page that took its place has settled. On the way in use places remembered at the tap; only on the way back are the live ones there.
- Compose widens a small control's touch area to 48 dp only where nothing behind it takes the touch itself. Over the player's picture (`Touch.kt`) the 48 dp have to be real. Side by side the widened ones cut each other off, and screen readers and tests find them in the wrong place (`RealTargets` in `Hero.kt`).
- What's half transparent is drawn into a box of its own size first, which cuts off its shadow or glow and lets it pop in at the end: `Modifier.fades` in `ui/Motion.kt`.
- `Modifier.weight` in a row that's measured without a limit to its width leaves a text no room at all.
- Whatever shrinks while it leaves bares what's behind it: the player only fades (`res/anim/player_close.xml`).
- Compose looks for the next focus by places. From something that lies over the page (the header, the tab bar) it finds nothing in the page, which reaches all the way under it, and skips it: `leadsTo` in `ui/AppRoot.kt` asks the page itself. For the same reason a list scrolls what's reached only just into the window, under the bar: `rememberInView` in `ui/screens/Common.kt`.
- A text made smaller to fit doesn't get narrower in proportion. Measure it at each size (`BarWords` in `ui/Selecting.kt`), or the last letter goes.
- Lint crashes when a Kotlin file changes while it runs.
- State read only inside `SideEffect` isn't watched: read it while composing, or collect a flow.
- Transfers the person started (Android 14) can only be scheduled while the app is on screen, and their network request refuses a VPN unless told otherwise. A foreground service stopped from outside before `startForeground` crashes the app.
- OkHttp turns a redirected POST into a GET, so sign-in goes to the address the server ends up at. It unzips by itself only when neither `Accept-Encoding` nor `Range` is set.
- The ready-made FFmpeg decoders for Media3 (`org.jellyfin.media3:media3-ffmpeg-decoder`) are GPL-3.0, which would make the app GPL. Media3's own extension, built with an LGPL FFmpeg, would not.
- After renaming a resource folder, the build cache can keep a wrong result ("resource mipmap/ic_launcher not found"): `./gradlew :app:mergeDebugResources --rerun`.
- Force-stopping the app during a video leaves the emulator sideways: `adb shell settings put system user_rotation 0`.

**Jellyfin**

- **Pieces of a converted video (HLS with fMP4) after a break:** asked for the piece at 36 s, Jellyfin has ffmpeg begin at the key frame before it, and calls that piece 12 all the same, so everything after it's seconds earlier than the list says and the film's end is in pieces beyond the list. Up to 10.10 the times in those pieces start at 0 again; how far that is from the film is only in their first piece's edit list, which has to be asked for again (`-1.mp4`) after the piece. From 10.11 they go on counting, and the film's first sounds have a time below zero, which Media3 refuses ("Top bit not zero").
- **A smaller copy is one MP4 out of those pieces:** it needs an index for each track and only `moof` and `mdat` of every piece, or FFmpeg jumps to the wrong place. `src/film.ts` reads such an index for the pictures over the timeline.
- Jellyfin 12 accepts only the `Authorization: MediaBrowser …` header, or `ApiKey` in an address (STANDARDS §12).
- A request line longer than 8 KB is refused, so ids are asked for a hundred at a time.
- `DefaultAudioStreamIndex` is the server's choice for the person, not the file's first track. Without `SubtitleStreamIndex` the server picks subtitles itself; −1 means none.
- `/Shows/{id}/Episodes` lists Specials first. Next Up leaves out a show whose next episode was started. Folders carry how much was watched only when `RecursiveItemCount` is asked for. Starting a title marks it unwatched. Premiere dates are midnight in the server's own time, written as UTC.
- **Signing in again as the same person with the same device id ends the sign-in before it.** With Quick Connect the device is the one that asked for the code, not the one that's told it's approved.
- Languages come as `ger`, `fre`, `chi` up to 10.10 and as `deu`, `fra`, `zho` from 10.11 on: compare them with `langKey`. A film the server knows nothing about has its folder's name, "The Quiet Orchard (2021)". Subtitles beside a file come first in the list, and are the default for somebody who hasn't chosen a language. Lengths aren't whole seconds.
- Up to 10.10 `/Shows/NextUp` has the first episodes of shows nobody began, as long as no show is being watched. `disableFirstEpisode=true` stops that, and newer ones ignore it.
- `/Items/Latest` gives a show when several of its episodes are new, and the episode when it's one. 10.11 leaves out those that are older than the newest of every other show, so a whole new show may come as its last episode.
- What was played for a second or two isn't something to resume.
- A download answers a range past the end of the file with 416 and the file's size, and honours `If-Range` with its date.

## Check on Windows

`tests/windows` plays through the real app on GitHub's Windows machine for every pull request (see [Testing tricks](#testing-tricks)). What it can't tell, because that machine has no graphics card, no sound, no trackpad and no touch screen, needs a PC. Delete a line once it's checked.

1. **Smoothness.** A 4K film with the controls and the sheet open, in full screen too. Started from a terminal, the app says "drawn more lightly" there when mpv can't keep up; on a normal graphics card it shouldn't.
2. **Hardware decoding** (Statistics: "Decoded by") for H.264, HEVC and AV1, and **HDR titles** on an HDR screen and an ordinary one.
3. **Sound:** Atmos, DTS and TrueHD through the speakers that are there, and a change of device while playing.
4. **Pictures over the timeline** of an HDR film: the same colours as the film has on that screen, and none that lag behind the pointer.
5. **Picture modes:** Vivid richer at once, Cinema darker in the midtones, Standard as before, and HDR titles unchanged.
6. **A screen at 125 % or 150 %**, two screens with different scaling, and the player moved from one to the other: the controls stay over the picture. The window's corners are round there (they're square on GitHub's machines): the controls' have to be just as round. Dragging it by the top, snapping it to a side and Win with the arrows should feel like any other window.
7. **Fingers and trackpad:** taps, drags and pinches over the picture; a pinch on the trackpad fills and fits.
8. **Downloads:** a drive that's unplugged and comes back, a folder on a network share, names with `:` or `?`, progress on the taskbar button, Show in Explorer.
9. **Real media keys** on a keyboard or headset, also with Marquee in the background, and Windows' own media panel.
10. The handover reminder: in a Claude Code session on the repo folder, change a file and stop without touching this one. It should be asked for. Node must be on PATH.
11. **A key pressed before the player's controls are up** didn't count once on GitHub's Windows machine (2026-12-31, "starting" in `tests/windows/check.mjs`), and did when that was run again. Nothing for Windows had changed. If it comes again, `mpv-lost-key.log` in that run's files says more.

## Running it on Windows

You need Node.js 22 and Git. Open Claude Code on the repo folder itself, not a folder above it, so it loads CLAUDE.md and the reminder hook. In PowerShell, from the repo:

```powershell
git pull
npm install
npm run fetch-mpv   # downloads mpv into resources/mpv
npm run mock        # first terminal: a fake Jellyfin on http://127.0.0.1:8097 (its test account is in docs/BUILDING.md)
npm run dev         # second terminal: the desktop app with hot reload
```

- Try the player without any server: `$env:MARQUEE_TEST_URL = 'av://lavfi:testsrc2'; npm run dev`
- Use a separate profile: `$env:MARQUEE_USER_DATA = "$env:TEMP\marquee-test"` before `npm run dev`
- Web version: `npm run web:dev`, then open http://localhost:5174
- Android: install Android Studio (it brings a JDK and the SDK), then in `android\` run `.\gradlew.bat lint test assembleDebug`. The emulator reaches the PC at http://10.0.2.2:8097.
- If `npm run dist` fails with "Cannot create symbolic link", turn on Developer Mode. [docs/BUILDING.md](docs/BUILDING.md#windows) has more.

## Testing tricks

**The fake server** (`npm run mock`; the top of `scripts/mock-jellyfin.mjs` lists every switch) has films, shows with specials, all five kinds of skip marks, chapters (Starfall Academy's are named for skipping, 潮汐小镇's have no names), thumbnails (Northbound has none, so its previews are made from the film), styled subtitles with an attached font and a line in a font nobody has, two films whose sound tracks are different tones (to hear which one plays), Quick Connect and downloads. Its posters, backdrops, logos and faces are made up from the titles' names (`scripts/mock-art.mjs`). Browsers draw them themselves; for the Android and desktop players, which can't draw SVG, start a Chrome with `--headless=new --remote-debugging-port=9222` and the server with `MOCK_CHROME=9222`, or they get plainer pictures.

- **A phone or an emulator as a TV:** `adb shell settings put global marquee_tv 1` and start a debug build again; for the emulator also `adb shell wm size 1920x1080` and `adb shell wm density 320`. Back with `settings delete global marquee_tv`, `wm size reset` and `wm density reset`. The fake server makes a library long enough for the alphabet with `MOCK_BIG=600`. The emulator finds it when it's started with `MOCK_ADDRESS=http://10.0.2.2:8097`. A TV isn't in touch mode, and the emulator is until a key is pressed: press an arrow before starting the app, or its first page has the focus in another place. The TV's setting for matching the frame rate is `adb shell cmd display set-match-content-frame-rate-pref` with 0 (never), 1 (only if nobody sees it) or 2 (always), and `adb shell dumpsys SurfaceFlinger | grep requestedFrameRate` says what the video asked for.
- **On real TV systems:** `tests/tv/check.mjs` runs the debug build on GitHub's Android TV and Google TV with nothing but a remote's keys: for every pull request that touches `android/`, on a `check-tv/…` branch, and by hand. `node tests/tv/check.mjs launcher search` runs some of it on any emulator that's a TV. Its pictures are in the run's files. Android TV's own home sometimes comes up with an empty Play Next and keeps it so, with the titles in Android's store all the while: the check starts it afresh then, twice at most. **A picture taken as soon as the focus is right can be too early:** it once showed the keyboard over the password, which moves up a moment later. **The emulator draws with `-gpu swangle`.** With `swiftshader_indirect` its own program crashed (a wrong read in the drawing code it makes, always at the same pixel) in all 14 runs that went up Home again and again while the check read the screen (not once in 80 times without reading it), and it looks as if the TV had frozen: nothing answers while it writes out its 5 GB. If a TV stops answering, look at the emulator first: `kernel.core_pattern` to a file, `ulimit -c unlimited`, and gdb on what's left. Android keeps the TV's row to itself and the app it's from, so the check reads what Marquee wrote (`run-as … cat files/tv/row.json`) and looks at the home screen.
- **While it runs**, `curl "http://127.0.0.1:8097/mock?…"` slows it (`latency=800`), makes addresses fail (`fail=/Shows/NextUp,/Videos/`), makes a file unreadable (`junk=m-4`) or another one (`replaced=m-4`), slows downloads (`kbps=200`) or what's played (`line=5000`, in kbit/s), refuses to convert (`convert=no`), says one may not be downloaded (`kept=s-2-s1-e4`), or puts any real file behind a title: copy it to `.mock-media/` and use `file=m-4:name.mkv`. `/mock` alone puts everything back.
- **Started with** `MOCK_SHOWCASE=1` it has the library in the README's pictures: more titles, run times as long as real ones, several begun. `scripts/readme-pictures.mjs` says which screenshots it needs and puts them together. With `MOCK_BIG=1500` it has a library that size, `MOCK_REAL_SIZES=1` titles that fit on an emulator (they claim 9.8 GB otherwise, handy for the not-enough-space message), `MOCK_REDIRECT_PORT=8098` a port that redirects to it, `MOCK_LEGACY_AUTH=1` an older server's sign-in rules, `MOCK_NO_DOWNLOADS=1` an account that may not download, another `MOCK_TOKEN` an expired sign-in, `MOCK_PORT` another port. Checks that run side by side need a server each: they share what's been watched.
- Its log, `.mock-media/requests.log`, says what the apps told it: `Stopped item=… pos=…`, `download item=… bytes=N-`, `refused old sign-in method`. With `log=all` it has every request, when it came and how long it took, which shows what waits for what.
- **A server that goes away:** put a small TCP relay in front of it (Node's `net`), and close it and its connections to cut the server off, or leave them open without passing anything on to make it hang.

**A real server:** `.github/workflows/server.yml` starts Jellyfin's own container on GitHub's machine (`tests/server/start.mjs`: it makes the films, sets the server up and adds a person for each check). Then come the client of the desktop and the web, the Windows player's engine with a real mpv, downloads (`npm run test:server`), the web version in Chrome (`tests/server/web.mjs`) and Android's client (`RealServerTest.kt` in core). About 8 minutes for each version; it leaves its report, the server's log and pictures of the pages for 7 days. With Docker on a computer the same commands work there.

**Unit tests:** `npm test` bundles each `tests/*.test.ts` with esbuild and runs Node's test runner; `npm test -- names fetch` runs some. `tests/support/electron.ts` stands in for Electron, `tests/support/server.ts` is a small server that can break off halfway. Android's are in `android/core/src/test`.

**Windows without a PC:** `tests/windows/check.mjs` starts the app with the real mpv against the fake server and works it with real keys and a real mouse; `tests/windows/update.mjs` installs the last release, lets it update itself to this version, has this version update itself in turn (its updater is bundled, so it's another one than the last release's) and uninstalls it. They run on GitHub (`.github/workflows/windows.yml`) for every pull request and every push to a `check/…` branch, about 5 and 8 minutes.

- Each job leaves its report, the app's and mpv's logs and pictures of the screen for 7 days: `gh run download <run> --dir <folder>`.
- One group on a PC: `node tests/windows/check.mjs player keys`, after `npm run fetch-mpv` and `npm run build`. It takes over the mouse and keyboard.
- `MARQUEE_MPV_LOG=<file>` makes mpv write its own log.
- The smaller videos for the quality check are made there by mpv, as there's no ffmpeg. Some of those machines are five times slower than others, and on one of them the fake server's `line=` carries a fifth less than it says: leave room for that. The `keys` group needs `player` before it, which gives the window its size.
- `npm test -- playback` tests the engine anywhere, with a stand-in that answers as mpv does (`tests/support/mpv.mjs`).

**A Mac nobody is using:** `tests/mac/check.mjs` signs in, presses every button in the header, goes from page to page and back and times each change, plays a test pattern, goes into full screen and back by the key, the button and the green button, and opens a video from Home, with real keys and a real mouse. Last it quits, once more while macOS is asking about a locked keychain that it made itself. It films the screen (`screencapture -v`) and `picture.mjs` reads the films: where the pattern's six bars are in every frame, so one that's cut off, doubled, too early or a moment old is found by itself. It runs on GitHub (`.github/workflows/mac.yml`, macOS 26 with the system's glass and macOS 15 without it, about 4 minutes) for every pull request and every push to a `check-mac/…` branch, and leaves films, report and the app's log for 7 days. It takes the screen over, so it refuses to run without `CI=1`.

- `node tests/mac/picture.mjs <film>` reads a film again. A recording's packets are more than its frames on macOS 15, so go by the frames' own times.
- Those Macs ask for less movement, have a small screen, a colourful desktop and a Dock, which slides away above a window on its way into full screen: the workflow and `wideScreen` in `app.mjs` change that, for as long as they run. They're slow virtual machines that stall now and then, so a film of a page without a video may be taken up to three times.
- Behind the lock screen a Mac refuses full screen (`WillEnter`, then `DidFailToEnter`), native presses do nothing and nothing can be filmed, but pages go on drawing.

**The desktop app**

- A test copy beside the installed one: `npm run build`, then `MARQUEE_USER_DATA=<folder> npx electron . --remote-debugging-port=9224`. Put `{"downloadFolder": "<folder>"}` in `settings.json` in that folder first, or its downloads go to the real Movies or Videos folder. The player's controls on macOS 26 are a page of their own (`#overlay`).
- **Clicks as the Mac sees them:** `Input.dispatchMouseEvent` goes straight to the page. To learn where a real press lands, start the copy with `--inspect=9229`, and in its main process ask the window's frame view (`contentView.superview`, through `koffi`) for `hitTest:` at that point: a `RenderWidgetHostViewCocoa` is the page, the window's frame moves the window. A window behind others doesn't draw, so call `webContents.setBackgroundThrottling(false)` first.
- Screenshots through the debugging port show only the page, not the Mac's glass.
- **What the eye sees on the way into full screen:** log every frame of both pages (`requestAnimationFrame`: size, places, opacity) beside AppKit's `Will…` and `Did…` notifications (`systemPreferences.subscribeLocalNotification`) and the places the window server gives the windows (`CGWindowListCopyWindowInfo`), all by `Date.now()`. `Animation.setPlaybackRate` at 0.1 slows a page's own movements for stills.
- **Updating from an older version:** `git worktree add <folder> v0.6.2`, link `node_modules` into it, build it, and run it and then the new one on the same data folder.
- Another drive to pull out: `hdiutil create`, `hdiutil attach` and `hdiutil detach -force`.
- `--use-mock-keychain` keeps a differently named or unsigned test build from asking for the keychain. The installed app asks for its password after every update, with the certificate from `npm run mac:signing` or without: macOS keeps the fingerprint of each build with the key (`partition_id` in `security dump-keychain -a`), and only a certificate from Apple puts its owner there instead. Behind the lock screen nobody can answer, and until then a thread of Marquee's stands still (`sample <pid>` shows it in `SecItemCopyMatching`).

**The web version**

- Drive headless Chrome through its debugging port. It hides scroll bars but still keeps their 15 px, has no `audioTracks`, and a script that crashes leaves its tab open and playing.
- Fingers: `Input.dispatchTouchEvent`. A trackpad pinch: `Input.dispatchMouseEvent` with `mouseWheel` and `modifiers: 2`.

**Android**

- Start the emulator with `-gpu host`; add `-no-window` to keep it out of the way (`screenrecord` hangs then: take stills).
- A virtual phone with the Play Store forgets this computer after a week and asks "Allow USB debugging?" (`adb` says "unauthorized"). A new one lets it in by itself: a folder of its own with a copy of the other's `config.ini`, started with `ANDROID_AVD_HOME=<folder>`.
- The controls hide after 2.8 s, so tap to show them and tap the button in one command: `adb shell "input tap 1200 400; sleep 0.6; input tap X Y"`.
- `adb shell svc wifi disable` and `svc data disable` take it offline; with only `svc data enable` it's on mobile data. `adb shell dumpsys jobscheduler io.github.godyeh.marquee` shows the download transfer, `adb shell am kill io.github.godyeh.marquee` ends the app as Android would.
- **A remote control:** `adb shell uinput -` makes a real one out of a line of JSON (`register` with the arrow keys, 353 for OK and 158 for Back, bus `bluetooth`) and presses its keys (`inject`) for as long as it's fed. Read what has the focus after every key (`focused="true"` in a `uiautomator dump`), or the keys run off into the player.
- **A controller and a mouse** are made the same way: a controller has the buttons 304 to 318, two sticks (axes 0, 1 and 2, 5 or 3, 4), a D-pad (16, 17) and triggers that are axes as well; a mouse has the relative axes 0, 1 and 8 and the buttons 272 and 273. The first arrow after a touch only wakes the focus.
- **Any screen:** `adb shell wm size 1280x720` with `wm density 320` (and `reset`), `settings put global overlay_display_devices 1920x1080/240` for a second one, `am start --windowingMode 5` for a window. After many of those the emulator itself may stop answering: start it again.
- **Updates:** build with `-PmarqueeUpdateFeed=http://10.0.2.2:8099/latest.json` (a debug build updates itself too then, which is the way to try it as a TV) and rising versions, and serve a folder with `python3 -m http.server 8099` holding the newest APK and a `latest.json` shaped like GitHub's answer (`tag_name`, and an asset `Marquee-Android-<version>.apk` with `size`, `digest` as `sha256:<hex>` and `browser_download_url`). The first update shows Android's dialogs; after Marquee has installed itself once there's no question. `adb shell pm trim-caches 999999999999` clears a downloaded update, as Android does when it needs room.
- **How smooth a TV is:** build a release with `-PmarqueePretends`, which takes any screen for a TV's (`settings put global marquee_tv 1`) and can be profiled with `simpleperf`. Start the emulator with `-gpu swangle_indirect` for a weak graphics chip, or slow its processor to a fifth with `taskpolicy -b -p <its pid>` on a Mac (`-B` undoes it). Then `dumpsys gfxinfo io.github.godyeh.marquee reset`, some keys, and `… framestats`. `adb install` leaves the app uncompiled as on a TV; `adb install-multiple base.apk base.dm`, with the `.dm` from `build/outputs/apk/release/baselineProfiles/0`, is how an update goes in.
- Judge speed and downloads on a release build. It can't be read with `run-as`.
- **Times on the emulator:** its own network holds an answer back for up to half a second now and then, after a connection has been broken off. `adb reverse tcp:8097 tcp:8097` and a server at `127.0.0.1:8097` go another way.
- The emulator's own decoders are unlike a phone's: no MPEG-2, no 10-bit H.264, MPEG-4 in the Simple profile only. Good for testing what happens then.

**Picture modes and upscaling:** play flat colour patches (ffmpeg `color` sources with `xstack`, tagged BT.709) or `testsrc2` at 640×360 with `file=`, and compare the modes with each other: screenshots come back in the screen's own colours. Greys must not move (Cinema: 128 becomes 120). The even-numbered films are SDR; the odd ones say they're HDR, so modes and upscaling stay off for them.

## Deliberate choices (not bugs)

- mpv plays on Windows only. The Mac app uses the web player, with decoders of our own for Dolby and DTS sound. Picture subtitles are still put into the video by the server, as on the web. HEVC plays as it is, in MKV too. The Mac app has no auto-update: `npm run mac` is the update.
- A resume point in the first 30 seconds or the last 10 starts from the beginning, in every app.
- On a phone, Back from a tab returns Home on Android, but on the web it goes to the page before, because there Back is the browser's history.
- Android's player runs in the app's own task, so its opening and closing are Marquee's own and not the system's task switch. It's kept out of Recents.
- Android downloads don't use Android's DownloadManager, which can't reach a home server from Android 17.
- The web version has no downloads: a browser can't save files into a folder you choose or play them with no connection. It keeps the sign-in in `sessionStorage`, so it ends when the tab closes, and its video addresses carry the access token, because a browser video can't send it any other way.
- Downloads stay after signing out, hidden until that person signs in again.
- Android keeps `res/mipmap-anydpi-v26` even though lint calls the `-v26` obsolete: renaming it breaks the build.
- Android allows plain `http://` and certificates the user installed, for home servers.
- No GPL code inside the apps. mpv is a separate program.

## What's next

[docs/DIRECTION.md](docs/DIRECTION.md) says what Marquee is for, the four steps to 1.0, what stays out, and how we work. It replaces the roadmap from the audit against Infuse, which the user stopped after 0.8 (2026-12-24, "no need trailers and stuff"). The user agreed to it on 2026-12-31. What's known about each step:

1. **Simpler.** `src/overlay/SettingsPanel.tsx`, `src/screens/Settings.tsx`, Android's `PlayerSheet.kt` and `Settings.kt`. A row that opens others says when something behind it has been changed, so nobody loses what they set. Continue Watching: the server has no call to take something out (12.4's API), so Marquee keeps the list, in the account's `/DisplayPreferences/marquee?client=Marquee` under `CustomPrefs.removedFromContinueWatching`. What an entry says and when a title is back is in `src/watching.ts`; its examples, `tests/examples/watching.json`, are read by both sides' tests.
   Every change is checked with a real server since then. Jellyfin had five releases between 8 September and 26 October 2026 (12.0 to 12.4), and its leader and two of its core team left in July, so changes there shouldn't take us by surprise.
   The picks at the top of Home (`src/picks.ts`, core `Picks.kt`): the user wants chance to choose them, out of everything, watched or not, and more often (2026-12-31). That took the place of "The top of Home is for you" in the direction, so don't bring suggestions back.
2. **On your TV.** Done, in 0.11.0 (Open work says what nobody has seen yet).
3. **Plays everything itself.** The sound is done (Open work). What's left are the picture subtitles of a Blu-ray (PGS) on the Mac and the web: `src/filmsubs.ts` reads subtitles out of the file already, and PGS are pictures with a palette, packed by runs. Android's Media3 draws them. On Windows what's left is HDR output (`target-colorspace-hint`) and untouched sound (`audio-spdif`, exclusive mode, a choice of output device), which need a real PC.
4. **Speaks your language.** Phrases are written straight into the code, several hundred on each side. One list for both, and numbers and dates follow the language as well (STANDARDS §10 has them the English way).

**Looked into on 2027-01-01** (the user: "tell me what other improvements could be done, search and learn about interactions and all, and also better optimisations"). Four of the six are in 0.13.0. The other two were offered and not chosen: a way back after a jump by mistake, and double speed while holding. *Not worth work* are the pages: with the processor slowed to a quarter every press shows within 40 ms in the web version, and what's in memory doesn't grow. On the emulator a phone opens in 0.15 s and no frame is late. After films the Mac app keeps about 200 MB more, which stops growing after the second.

Small things from the old list that aren't in the direction: the scripts that check the web app's pages and player (so far only on the Mac in `.mock-media/tools`, which git ignores) in the repo and on GitHub; a word before quitting on Windows while something downloads, and a notification when it's done; React 19 and Vite 8; Play uploads with a service account once the app is there.

## Releasing

1. Bump `version` in `package.json` and `package-lock.json`, and `versionName` and `versionCode` in `android/app/build.gradle.kts`. `versionName` must be the tag without its `v`: installed Android copies compare it with the latest release's tag to decide whether to update, and the release workflow checks it.
2. In CHANGELOG.md, move everything under Unreleased into a new section for the version, with the date, and update the links at the bottom. If a dependency changed, `npm run licenses` and look over `notices/THIRD_PARTY_NOTICES.md`.
3. Merge to `main`, then tag it and push the tag: `git tag v0.11.0`, `git push origin v0.11.0`.
4. GitHub's release workflow builds the Windows installer and portable exe and attaches them to the release, with `latest.yml`, which installed copies read to update themselves. It also attaches `Marquee-Android-<version>.apk` and `.aab` (and the APK as `Marquee-Android.apk`, the address in the README), signed with Marquee's key from the repository's secrets, and `Marquee-Web-<version>.zip`. Without those secrets, or with a `versionName` that isn't the tag's, the Android job fails instead of attaching something installed copies would be offered. Upload the `.aab` to Google Play by hand (docs/GOOGLE_PLAY.md, step 8). Write the release notes with `gh release create <tag> --verify-tag --notes-file …` right after pushing the tag; the workflow then only uploads.
5. On the Mac, `npm run mac` updates the installed app.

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

- **2027-01-02, Mac.** The user chose two of four suggestions ("build both"): Chinese titles by pinyin, and Skip Intro where chapters have no names, with HDR and frames a second in the statistics. They also found that a size set for subtitles in a movie went for everything after it, asked for their font FZZhunYuan, and sent a picture of an outline with steps in it. All of it on `fits-each-title`, tried in Chrome, in a copy of the Mac app and on the emulator. Released as 0.18.0. Next: the picture subtitles of a Blu-ray on the Mac and the web.

- **2027-01-02, Mac.** The user, with a picture of their phone: "It doesn't show, or it couldn't recognise this as intro?" On `skip-by-chapters`: an episode's chapters with names like "片头 Opening" can be skipped where the server hasn't marked anything, and a server that couldn't say is asked again. Tried in Chrome, in a copy of the Mac app and on the emulator with the release build. Released as 0.17.1. Next: the picture subtitles of a Blu-ray on the Mac and the web.

- **2027-01-02, Mac.** The user: "time for clean up and code efficiency, i want this to be 100x more efficient … get rid of unneccessary codes and bugs". On `lean`: every app measured, then smaller packages, grey shapes that cost nothing, a web version that starts from one file, and one Marquee on Android however it's opened. Measured against 0.16.0 in a copy of the Mac app and in Chrome, random presses in the browser and on the emulator as a phone and a TV. Released as 0.17.0. Next: the picture subtitles of a Blu-ray on the Mac and the web.

- **2027-01-01, Mac.** The user: "okay build the watchlist also". On `feature/watchlist`: a bookmark beside Play and in every card's menu, and a row on Home, in all the apps, kept with each title on the server. Tried against the fake server in a browser and on the emulator as phone, tablet and TV, and with four versions of Jellyfin on GitHub. Released as 0.16.0. Next: the picture subtitles of a Blu-ray on the Mac and the web.

- **2027-01-01, Mac.** The user: "now i want more of a feauture sides", then "maybe 3 and 4": a show's next episodes that download by themselves, and smaller downloads. On `feature/downloads`: both on the Mac, Windows and Android, with the rules and examples shared. Trying copies that were broken off with real servers showed that older ones count the time from nothing again and newer ones begin below zero, which Android's player refuses: both are put right while the pieces are joined. Released as 0.15.0. Next: the user's word on a watchlist (pictures sent), then the picture subtitles of a Blu-ray.
- **2027-01-01, Mac.** The user: "i need quicker loading for everything, especially video", and the artwork while loading makes it feel slow. On `feature/faster`: videos, pages and the start of the desktop app measured and made quicker, the artwork taken out of the player, a search that forgives mistakes, and "Styled subtitles too" on Android and TVs. Timed in a copy of the Mac app, tried on the emulator as a phone and a TV, and checked on GitHub's Windows, Macs, TVs and real servers. Released as 0.14.0. Next: the picture subtitles of a Blu-ray on the Mac and the web.
- **2027-01-01, Mac.** The user, to what had been found: "Build the 4". On `feature/calm`: skips that only show their note, a Home that rests, subtitles for what's skipped back over, and 10 seconds more after a long break, in all four apps. Filmed on the emulator, tried in Chrome and a copy of the Mac app; mpv on GitHub. Old faults that came up and are gone: Android's subtitle files after their end, and on Windows a skip right after a jump and S pressed while mpv still changes. The checks that failed now and then without a reason in the app are steadier, and no job on GitHub runs for hours any more. Released as 0.13.0. Next: what the user says to it.
- **2027-01-01, Mac.** The user: "the knows u feature i dun need it, tell me what other improvements could be done". 0.12.0 released (Windows' drawing check missed its limit by one frame on a slow machine, 47 % late against 46 %, and passed again unchanged), "Knows you" taken out of the direction, interactions read up on and the apps measured (What's next). Next: what the user picks from it.
- **2027-01-01, Mac.** The user, asked what can still be improved in all the apps, chose from the list: "Do the sound first". On `feature/own-sound`: the decoders, built by GitHub; the page's way of playing them (Mac and web); the same on Android; compared with FFmpeg and tried with real servers. Released as 0.12.0. Next: step 3, Knows you.
- **2026-12-31, Mac.** The user, after 0.11.1 on their TV: "definitely feels smoother", some transitions still lag; "Smooth them out". On `feature/tv-transitions`: a clock that waits for late frames and pages that make way for each other, on a TV only; filmed and measured before and after on the weakened emulator. Released as 0.11.2. GitHub's check "Back leaves the controls first" failed once on a slow machine (the controls had gone by themselves) and passed again unchanged. Next: hear from the real TV, then step 3, Knows you.
- **2026-12-31, Mac.** The user, after trying 0.11.0 on their TV: "it is very laggy … optimise it". On `feature/tv-smooth`: measured on an emulator made as weak as a TV, then the two causes put right (Open work, "How smooth it is on a TV"): Home paints what's seen, once, and an install comes with the list of what Android should compile. Pictures were compared before and after: no difference to see. Released as 0.11.1. Next: hear from the real TV, then step 3, Knows you.
- **2026-12-31, Mac.** The user: "After this release, start working on android tv os one also", and later "U can continue to work on urs", with Duet writing other parts. On `feature/tv`: every page of the Android app made for a TV and a remote, then the player: arrows that add up or run along the timeline, a timeline with the focus, OK held for the sheet, Back one thing at a time, the TV's frame rate. Two faults on a TV's Home without the server are fixed (no header, and an empty top once it was back). Duet's sign-in is merged, with changes: it goes on looking, found servers slide in, and nobody is interrupted. So is its sound for a receiver, with the player's side of it. Then what a TV needs besides: one address to install from, updates that go in once it's left, less memory, and pictures and a guide for the README. Tried on the emulator as a TV, a phone and a tablet. Last, Duet's check on GitHub's TV systems is merged, and Continue Watching is on the TV's own home screen. That check found that Marquee, started in the background for the row's pictures, believed there was no network. Released as 0.11.0. Next: an evening on a real TV, then step 3 of the direction.
