# Changelog

What changed in Marquee, newest first. Changes that are on `main` (or about to be) but not in a release yet are under **Unreleased**. The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/) and versions follow [Semantic Versioning](https://semver.org/).

Releases are on [GitHub Releases](https://github.com/GOD-YEH/marquee/releases): the Windows installer and portable exe, and from 0.3.0 the Android app and the web version too. The Mac app is built from the repo with `npm run mac`.

## [Unreleased]

## [0.18.0] - 2027-01-02

Chinese titles found by how they're said, and subtitles that fit each title.

### Added

- **Find Chinese titles by pinyin.** On a keyboard without Chinese, "liulangdiqiu", "liulang" or just "lldq" finds 流浪地球, with or without the spaces. Traditional characters find simplified titles, and the other way round.
- **Skip Intro and Skip Credits without named chapters.** When most episodes of a season have a chapter about a minute and a half long in the same part, that's the opening or the ending, and Marquee offers to skip it. What your server has marked and what chapters are named for still go first.
- **Statistics say how many frames a second the picture has, and which HDR:** "3840×1608 · HEVC · 23.976 fps · HDR10".
- **Mac, Windows and web: FZZhunYuan** is in the list of subtitle fonts when it's installed on your computer.

### Changed

- **The size and position of subtitles belong to the movie or show you set them in.** They used to go for everything you played afterwards. Every title starts at the usual size again until you change it there. The font, the color and the rest of the style still go for everything.

### Fixed

- **Mac and web: the outline of subtitles is smooth.** It was made of eight copies of the letters, which left steps and spikes at their corners, the more the wider it was.

## [0.17.1] - 2027-01-02

Skip Intro where the file itself says what the intro is.

### Added

- **Skip by a chapter's name.** Many files name their chapters: "Opening", "片头", "Ending", "次回予告". An episode's chapters with such a name can be skipped now as if the server had marked them, so Skip Intro and Skip Credits come without a plugin on your server. What the server has marked still goes first, and Settings > Skipping counts for both. It knows the usual names in English, Chinese and Japanese, and the opening and ending in Korean.

### Changed

- **Up Next comes with the preview of the next episode** when that's the last thing in the file, instead of a button to skip it.

### Fixed

- **Skip Intro was missing for a whole episode** when the server couldn't be asked about it at the moment the episode began, after a short drop of the Wi-Fi for example. Marquee asks again now.

## [0.17.0] - 2027-01-02

Lighter: less to download, less to keep, and less work for your device.

### Changed

- **Android and TV: half the download.** The app is 10 MB instead of 20, and takes less room once it's installed.
- **The Mac and Windows apps are smaller.** What they never used is gone: other systems' files, and Chromium's words in some fifty languages.
- **Scrolling a large library takes half the work** on the Mac, on Windows and in the browser. That's battery saved, and room for a slow computer.
- **The gray shapes while something loads breathe,** all together, instead of a light running over every one of them. That takes hardly any work, so what's loading gets it.
- **The web version opens sooner:** about a seventh on an ordinary connection. It comes in one piece now instead of several that were found one after another.

### Fixed

- **Android:** opened from the notification of a download, Marquee could be there twice, with the older one under it, and a film going on behind it. There's one now, whichever way you open it.
- **Web: no more empty page** when one of its pieces doesn't load. A page that was left open while your copy of Marquee was updated gets the new version when it needs it, and never in the middle of a film.

## [0.16.0] - 2027-01-01

A watchlist.

### Added

- **Save films and shows for later.** The bookmark beside Play puts one on your watchlist, and so does the menu of any card. The list is a row on Home, right under Continue Watching, with what you saved last at the front. It's the same on your computer, phone and TV, because your Jellyfin server keeps it. A title leaves the list once you've watched it, and while you're in the middle of it it's in Continue Watching instead. With nothing saved there's no row.

### Changed

- **With a remote or a keyboard:** when a title has left its row by the time you come back to it, because you watched it or took it off, the focus is on the one beside it, not somewhere else on the page.
- **Home stays where it was** when you come back to it, also when a row has appeared or gone above the one you were at.

## [0.15.0] - 2027-01-01

Downloads that look after themselves, and take less room.

### Added

- **Next episodes download by themselves.** Turn it on with the download button on a show's page, and its next three episodes are always there, without a connection too. Once you've watched one it's removed, and the next comes. Phones only do this on Wi-Fi. What you download yourself stays until you remove it.
- **Smaller downloads.** Settings, Downloads, Download Quality: 1080p takes up to 3 GB an hour and 720p up to 2 GB, instead of a file that can be many times that. Your server makes the copy while it comes down, so it takes longer. All the text subtitles come with it, and one sound track. Files that are small already come as they are.

## [0.14.0] - 2027-01-01

Quicker, above all from Play to the film.

### Added

- **Search forgives mistakes.** "spiderman" finds Spider-Man, "godfahter" finds The Godfather, "two towers lord" finds The Lord of the Rings: The Two Towers, and a title is found by its original name too. What's typed right is found as before.
- **Android and TV: styled subtitles in your own look.** Anime subtitles (ASS) bring their own colors and letters. Appearance has the switch the computers have, "Styled subtitles too": with it on they take your color, outline, background and position.

### Changed

- **Videos open sooner.** A title's page gets its video ready by itself, so it's usually there when you press Play. On the Mac and in the browser a film with Dolby or DTS sound that goes on in the middle took up to five seconds on a fast network; it takes a quarter of a second now.
- **Play leads straight to the film.** The artwork that used to stand there while a video loads is gone: it's black for a moment, and then the film.
- **The desktop app opens with everything in its window,** pictures included, instead of an empty one that fills up.
- **Pages open with their details and picture there already** when the pointer was on the card, and turn a fifth faster in all the apps.

### Fixed

- Android: with the subtitle panel open, lines at the bottom could run into others at the top of the picture.

## [0.13.0] - 2027-01-01

Less in the way of the film.

### Added

- **Skip back, and see what they said.** Going back 10 seconds shows the subtitles for just that part, in the language that's being spoken, and then they go again. Your subtitles stay off, or as you had them. It needs subtitles in that language, in the file or beside it.

### Changed

- **Skipping doesn't cover the film any more.** Back and forward 10 seconds, the volume, mute and going through the tracks with a key, the mouse wheel, a remote or a double tap only show their small note. The title, buttons and timeline stay away unless you ask for them.
- **After a long break, a title goes on 10 seconds before where you stopped,** so you're back in the scene. After a short one (up to three hours) it goes on exactly where it was.
- **Home rests.** The big picture settles for a moment and then stands still, instead of moving for as long as Home is open. That takes a third of the work it did, and on a computer nothing at all once you've been away for two minutes: less battery, less heat.

### Fixed

- Android: a subtitle file didn't show any more after its last line had come, or after a styled one had been on, until the title was opened anew.
- Windows: back or forward 10 seconds right after a jump on the timeline wasn't always counted.
- Windows: pressing S a few times quickly could pick the same subtitles over and over while the player was busy. Each press now goes on to the next. The same goes for A and the sound.

## [0.12.0] - 2027-01-01

### Added

- **Dolby and DTS sound plays without your server's help,** in the Mac app, in the web version and on Android. Marquee now decodes Dolby Digital, Dolby Digital Plus, DTS, DTS-HD and TrueHD itself, in stereo or surround. Until now the server had to convert that sound to AAC, which costs quality and keeps it busy. The file plays as it is now, and starts and jumps like any other. Downloads with such sound play with it, offline too. A receiver or soundbar on a TV still gets the sound untouched when it takes it, and what it can't take is now decoded by Marquee. (Windows has always played these.)

### Changed

- Statistics say when Marquee decodes the sound.

## [0.11.2] - 2026-12-31

### Changed

- **Pages change evenly on a TV.** Opening a title, going back and going to Movies or Shows used to skip ahead while the TV was still building the page. Now what moves waits for the TV instead, everywhere in Marquee. The old page goes, then the new one comes, so that only one has to be drawn at a time, and the picture of the title you open stays where it is on Home while the words around it change. Phones, tablets and computers move as before.

## [0.11.1] - 2026-12-31

Marquee on a TV is smooth: 0.11.0 was slow on real ones.

### Changed

- **Moving around on a TV takes a fraction of the work.** Home painted up to ten full screens on top of each other for every step, more than the graphics chip in most TVs can keep up with. It paints what you see, once, and looks the same. Opening a title and going back are lighter too, and nothing is drawn while you only look.
- **Marquee is prepared for your TV when it's installed.** Android runs an app that came from a file in a slow way until it has had time to prepare it, which on a TV may be never. Updates now come prepared, as apps from Google Play do. The first time, Marquee puts that right by itself once you've left it (Android 12 or newer). Where Android wants to ask you first, there's Prepare in Settings, under About.
- **Pictures and placeholders give way on a TV,** so that you can move on while a page is still loading.

## [0.11.0] - 2026-12-31

Marquee on your TV: the Android app is laid out for the couch and a remote, signs in without typing, and is on the TV's own home screen with what you're watching.

### Added

- **Sign in on a TV without typing.** Marquee finds the Jellyfin server on your network. Choose it with OK, then enter the code on the screen in Jellyfin on your phone. The password is still there for those who'd rather use it, and so is typing the address.
- **Continue Watching on the TV's own home screen.** What you're in the middle of is in the row that Android TV calls Play Next, among what other apps have there. OK on it plays on at once, and Back leads to Marquee. It keeps up with what you watch on your other devices. Take something out there and it's out of Continue Watching everywhere, until you play it again. Home videos stay inside Marquee.
- **Phones and tablets find your server too:** it's listed over the address field when you sign in.
- **One address for the Android app,** easy to type on a TV: `github.com/GOD-YEH/marquee/releases/latest/download/Marquee-Android.apk` is always the newest. [How to get it on a TV](android/README.md#on-a-tv).

### Changed

- **On a TV, the Android app is laid out for the couch.** Buttons, cards and words have the size that suits a 55" or 65" TV across the room, so four and a half cards or seven and a half posters fit in a row. Everything keeps clear of the TV's edges, and what has the focus has a wide ring and grows a little. On Home the title you're on shows its picture, its facts and what it's about above the rows, and the rows stay on one line while you go through them. OK on an episode plays it; hold OK for its page and the rest. What a TV has no use for (links to websites, mobile data, choosing episodes to download) isn't there.
- **Back on a TV leads up first:** from further down a page it goes to the header, and from there out.
- **A long library's alphabet works with a remote:** Right from the last card, up or down to a letter, and Left to go on from there.
- **A player for a remote.** Left and Right go 10 seconds at a time; press several times and they add up on the timeline, with a picture of where you'll land, or hold one down to run through the film. OK pauses, and holding it opens subtitles, sound and picture. Up and Down lead to the controls and the timeline, and Back puts those away before it closes the video. Skip and Up Next have a ring when OK takes them. On a TV the player shows only what a remote needs. The arrows work like this on phones and tablets with a controller, a remote or a keyboard too.
- **Films at their own pace on a TV.** With "Match content frame rate" set to Always in the TV's settings (Android 12 or newer), the TV changes to the film's frame rate, so slow movement doesn't judder, and the film waits until the picture is back.
- **Dolby and DTS reach your receiver or soundbar as they are.** On a TV with one, Dolby Digital, Dolby Digital Plus, Atmos, TrueHD, DTS and DTS-HD go out untouched when it plays them. Until now the server converted what the TV itself couldn't decode. At another speed the sound is converted, and back at 1× it's untouched again. Statistics says which it is.
- **Leaving Marquee on a TV pauses the video,** and it's still there when you come back. Meanwhile the TV's video decoder and memory are free for other apps.
- **Updates on a TV go in by themselves** once you've left Marquee (Android 12 or newer), after you've allowed the first one. A dot on the gear says when one waits for you, and it's at the top of Settings.
- **Made for boxes with little memory:** Marquee keeps less of a video ready on them, so the TV stays quick.
- **The arrows turn the picks on Home,** on any Android device with a remote, a controller or a keyboard: past the last button is the next pick, before the first the one before.

### Fixed

- **Search on the keyboard leads a remote to what was found.** The focus used to jump to the header.
- **Opened after some time in the background, Marquee no longer says for a moment that it can't reach your server.** Android keeps apps in the background from the network, and Marquee took that for the server being away.
- **When the button you're on goes away,** as Try Again does once the server is back, a remote goes on from Play and no longer from the header.
- **A library opens with a remote on its first title** also when your server takes a moment. It used to be on the filters then.
- **A short press on OK opens the page,** also when the TV is busy. It could open the title's menu then, as if you had held the button.
- **After a film ends, a remote goes on from the next card** in Continue Watching. The film's own card was gone by then, and the focus landed in the header.
- **The note about a new version no longer covers what you type into** on a phone held sideways.
- **Only a finger pulls the page down** on Android. A mouse's wheel, turned past the top of a page, left the ring for reloading hanging there, and so could a remote.

## [0.10.0] - 2026-12-31

Less to look through: a short Settings page and a small panel in the player, in all four apps. And the top of Home is something else every time.

### Added

- **Take something out of Continue Watching.** In a title's menu there (right-click, a long press or ⋯): Remove from Continue Watching. It stays away on every device until you play it again, and nothing else about it changes.
- **Where Marquee is going:** [docs/DIRECTION.md](docs/DIRECTION.md) says what it's for, the steps to 1.0, and what stays out.

### Changed

- **The top of Home is a surprise, out of everything you have.** Chance used to choose it from what you hadn’t watched, and only when Marquee started. Now it’s any movie or show, watched or not, with others each time you come back to Home or reload it, and what was up lately waits until the rest has had its turn.
- **A shorter Settings page.** What to skip and the keyboard shortcuts are one row each, and open pages of their own. A row says so when you changed something behind it.
- **A smaller panel in the player.** Its three tabs have two to four settings each: how subtitles look is behind Appearance, and the picture's fine tuning behind one more row, so the panel covers much less of the film. The speed goes up and down like the delay, and Esc goes back a page at a time.

### Fixed

- **Continue Watching has only what you began.** With Jellyfin 10.10 and older, an account that hadn't started any show found the first episodes of shows there.

## [0.9.0] - 2026-12-30

The Android app fits any screen, from a phone to AR glasses and a TV, and takes a controller, a remote or a mouse as well as your fingers.

### Added

- **Android: a game controller, a remote, a keyboard and a mouse reach everything.** Arrows or the left stick move, A or OK opens, B goes back, X or holding OK shows what a title can do, L1 and R1 go to the next place, L2 and R2 turn the page, the right stick scrolls. In the player they skip, change the volume and open the subtitles and the sound. A mouse, a trackpad or an air pointer can click, drag, right-click and use its wheel. All of them are in [Shortcuts](docs/SHORTCUTS.md).
- **Android: Settings › Controls** shows what each button does, while a controller, a remote or a keyboard is connected.
- **Android: made for more than phones and tablets.** Marquee fits small and low screens, unfolded phones, resizable windows, a second screen, very wide ones and TVs. It keeps clear of cameras and navigation buttons at the side, plays on the screen it’s on, and is in a TV’s own list of apps.

### Changed

- **The large picture at the top fits a very wide window,** in all four apps. Only a strip of it showed there; now it stands at the right, and comes out of the page’s colour beside the words.
- **Android: the focus is where you’d look for it.** A page opens with it on Play, going back puts it on what you had opened, and after scrolling by hand the next arrow goes on from what you see.
- **Android: the player’s controls stay longer** while you use a remote on them: five seconds, where they could be gone before you got there.

### Fixed

- **Android: on a low screen the tabs and the page’s own bar no longer take half of it,** and a title’s name stays clear of the header.
- **Android: a button’s name no longer runs past the edge of the screen** or lies over the clock.

## [0.8.2] - 2026-12-30

Mark a whole season as watched, links to TMDB, IMDb and your server’s own website, a way to reload a page, and Recently Added opens with the newest first.

### Added

- **Mark a season as watched,** in all four apps: a round tick beside the seasons on a show’s page, for the one that’s chosen. Its episodes follow, and pressing it again takes it back.
- **A way out to TMDB, IMDb and your server’s website,** in all four apps. A round button with an arrow, beside the heart on a title’s or a person’s page, opens a short menu: their pages on TMDB, IMDb and wherever else your server knows them, and their page on Jellyfin’s own website. They open in your browser. Settings › Account has a way to the website itself.
- **Reload the page you’re on,** without a button for it. ⌘R on the Mac (View › Reload), Ctrl+R or F5 on Windows, and on Android pull the page down. In all four apps, choosing the tab you’re in once more at the top of its page does it too. A small ring shows while it loads; what’s on the page is brought up to date where it stands.

### Fixed

- **A show’s Play button goes on to the right episode** as soon as you mark some of it as watched. It kept offering the old one until the page was opened again.
- **“Recently Added in …” on Home opens that library with the newest first,** in all four apps. It opened in whatever order you’d last had it in. That order stays the library’s own: you get it back when you open it any other way.
- **Recently Added puts a show with a new episode at the top,** as Home does. In a library of shows it went by when the show itself was added, so a new season of an old one was far down the list.
- **The ⋯ button on a card no longer starts the video now and then** (Mac, Windows and web). A click a few pixels beside it went to the card, which plays in Continue Watching; the card also shrank as you pressed, so the button could slip out from under the pointer; and low in the window its menu came up right over it, where a double click landed on Resume. The button now takes clicks out to the picture’s edge, the card stays still, and the menu opens beside the button.

## [0.8.1] - 2026-12-30

Videos and their subtitles start sooner, and going on in the middle of a film takes a moment.

### Changed

- **A video starts sooner, in all four apps.** Marquee gets it ready as soon as the pointer rests on Play, or a finger touches it: what the server knows of it, its subtitles and, on the Mac, its first seconds. The next episode is ready the same way before the one that plays is over. A title you’ve downloaded doesn’t wait for the server at all any more.
- **Going on in the middle of a film, or to another place on the timeline, takes a moment instead of seconds** when that place isn’t loaded yet. A player could only begin at the very second by loading everything since the film’s last complete picture, up to ten seconds of it: 5 seconds of waiting for a 20 Mbps film on a 50 Mbps line, and now one, or less when the pointer rested on Play. Marquee begins at that complete picture, a few seconds before the place you chose. It’s the one the preview over the timeline shows. The ten-second buttons, chapters and skipping go to the exact second as before.
- **Android: the first picture is there in less than half the time.** Before a player can begin it needs a file’s start and its index, which are often far apart. Marquee reads both while the server is still being asked, and with them the first second of the video. Jumps are a tenth of a second quicker too.
- **Android: Home and other pages fill sooner when the server is far away.** What a page asks for, and a video you’ve just pressed, no longer wait in line behind the pictures.
- **Windows and Android: a slow subtitle file doesn’t hold up the picture.** The video starts without it, and the lines come as soon as they’re there.
- **Mac and Android: a video plays on for minutes when the connection is gone.** Marquee now has up to five minutes of it ready, where it was some ten seconds on the Mac and less than one minute on Android. The timeline shows how far. A jump within that is there at once, and a connection that comes back is picked up without a break. A very large file takes more memory, so there’s less of it: at 40 Mbps 100 seconds on a Mac (half as much with 8 GB of memory), and up to 50 on a phone.
- **Mac and web: subtitles inside a video are there with its picture.** Marquee now reads them out of the file itself, a few minutes ahead. Until now it waited for the server to read the whole film first, which took a large one minutes. Changing to another subtitle, and back, is as quick.
- **Mac and Android: a film with fonts attached starts as soon as any other.** Films with styled subtitles often bring their fonts along, tens of megabytes of them, and the player read all that before the first picture: with 23 MB of them over 50 Mbps that took 4 seconds. Now it leaps over them, and they load beside the film, when its subtitles need them. On Android the styled lines wait for them, 8 seconds at most, so they’re in the right letters from the first one on.
- **A new front page on GitHub:** short, with pictures of the apps. Building, hosting the web version, the shortcuts and how the players work have pages of their own in `docs/`.

### Fixed

- **Windows and Android: a video that’s kept on another server isn’t told who you are.** A library can hold links to files elsewhere (`.strm`), and Marquee sent your server’s sign-in along when it opened one. Now that goes to your own server only, as on the Mac and the web. If you have links to servers you don’t trust, sign out and in again: that ends the old sign-in.
- **Mac and web: a video goes on by itself after a lost connection.** Sometimes it was left paused, though it was loaded again.
- **Android: subtitles that can’t be loaded don’t stop the video any more.** It says so and plays on, and choosing them again tries once more.
- **Mac: a file that’s replaced on the server while you watch** carries on with the new one, after what was loaded has played.
- **Mac and web: a styled subtitle chosen while the video is paused shows at once,** not only once it plays on.
- **Web: styled subtitles in a language the browser has no font for** turn into plain ones, as they were meant to. Sometimes they stayed a row of boxes.

## [0.8.0] - 2026-12-24

Choose how much of your connection a video may use, and select several downloads at once.

### Added

- **Quality, in the player and in Settings,** in all four apps: Auto, the original, or a smaller version that your server makes as you watch, from 4K at 40 Mbps down to 360p. Auto plays the original and changes to something smaller by itself when your connection can’t keep up, instead of stopping every few seconds. On Android there’s a choice for Wi-Fi and one for mobile data.
- **Select several downloads at once,** on the Mac, Windows and Android. Select in a season picks the episodes to download, in other seasons too. Select on the Downloads page picks what to pause, resume or remove. All, Unwatched, Watched or everything of one show is one press, and a long press (on a computer Shift and a click) takes all in between. A bar at the bottom says how large they are together and whether they fit, and asks once more before it removes anything.

### Changed

- **Mac, Windows and web: subtitles step aside while you point at the timeline,** as they already did while you drag it. The preview used to cover the middle of the line. After a click the preview goes, and the subtitles are back until you move the pointer again.
- **Windows: the player closes quicker.** Its own console, statistics and YouTube helper, which Marquee never used, aren't started any more. The address of a video that doesn't open no longer goes to `yt-dlp` either, on a PC that has it.

### Fixed

- **Android: the player's sheet can be used with a keyboard or a remote.** It opens on what's chosen now, and not on its Close button, and Tab moves through the player's controls.
- **Android: a keyboard or a remote gets from the header into the page,** and from there to the tabs. It used to stay in the header on a tablet, and to skip the page on a phone. What it reaches is no longer half hidden under either.

## [0.7.3] - 2026-12-24

A picture of every moment above the timeline, a Windows player without a title bar, and quicker movement everywhere.

### Added

- **A picture of the moment above the timeline, for every video,** in all four apps: point at the timeline, or drag along it. Marquee takes the pictures from the video itself when the server hasn't made any, and from the downloaded file for a downloaded title, so they're there without a connection too. (Only the time shows for a file without an index, for a format your device can't decode, and for Dolby Vision without an HDR10 layer.)

### Changed

- **Everything moves about 1.4 times as fast,** in all four apps: pages, menus, the player opening and closing, full screen, and the small movements too.
- **Windows: no title bar over a video.** The picture goes up to the window's edge, and minimize, maximize and close come and go with the player's controls, as on a Mac. Drag the window by its top, and double-click there to make it as large as the screen. Windows’ own keys work on it as well: the Windows key with the arrows, Alt+Space and Alt+F4.
- **A new scroll bar** on the Mac, Windows and the web: a slim pill that floats over the page while you scroll. When the pointer comes near it gets a glass track, like the highlight in the header. Long menus and the people on the sign-in page have the same one.

### Fixed

- **Mac: the player's controls no longer freeze** after a click on Marquee's Dock icon while a video plays. They took clicks, but the bar stood still until you went to another app and back.
- **Windows: videos also play on PCs without Vulkan.** The player needs a file for it that only the driver of a graphics card installs, and with an old driver or a plain one no video opened at all. Marquee brings that file along now.
- **Player controls that crash or freeze come back by themselves** (Windows and Mac), while the video plays on. Before, the player could only be ended from outside.
- **The header no longer moves when a scroll bar appears.** With a mouse connected, a Mac kept a strip of every page that scrolls for its own bar, and everything beside it moved over.
- **A page's movement is never cut short any more** by a message at the bottom that goes away at the same moment.
- **Android: the video waits until the phone has turned.** With a quick connection it used to show through its artwork while the phone was still upright.
- **Mac: pages go into full screen smoothly too,** not only videos. The window's edge moves evenly, the page is already there when it arrives, and no dark strip runs along the right and lower edges any more.
- **Mac: Marquee quits even while macOS is asking about the keychain.** It used to stay on without a window, and couldn't be opened again. (macOS asks once after each update, before Marquee may read its saved sign-in. The signing certificate doesn't stop that, as these notes said for 0.3.0.)

## [0.7.2] - 2026-12-24

One look for all four apps: calmer, with the pictures first.

### Changed

- **Pictures go to every edge** of the window, brighter than before, and are shaded only where words sit on them. A title's page takes on a little of its artwork's colour.
- **Home opens with its first row whole.** The picture at the top leaves it the room it needs, names included, on every phone, tablet and window. The row used to be cut off at the bottom.
- **What stays on screen floats** as one kind of rounded glass: the groups in the header, the bar at the bottom of a phone, menus and notes. The bar across the top is gone, and pages fade out behind it.
- **The Android app has the same look and parts** as the Mac, Windows and web: the glass, the lists, the switches, the season tabs, the cards and the player. On a phone held upright the player's controls fit in one row, and tablets show Home's picture the way a computer does.
- **A title's page** has its facts on one line, and Resume shows how far you are. An episode's page has the rest of its season under it. Watched and Favorite are the same round buttons everywhere, on people too.
- **A row's heading takes you to all of it**, with a small arrow beside it, instead of a "See All" at the far end.
- **Lists to choose from** (sound, subtitles, genre, order) are Marquee's own now, the same on every system.
- **Settings** are in groups, with words on the left and switches on the right.
- **Search** offers what you haven't watched before you type.
- **Cards** show a small Play and a button for the menu when the pointer is on them.
- **The player** has the same rounded glass, sizes and icons as the rest of Marquee. Up Next counts down in a ring around Play, statistics are a tidy table, and Reset shows only where something was changed.
- **The player's settings open right above the control bar**, as wide as the bar and as tall as what's in them, instead of off to the side. Everything on a tab shows at once in most windows, the tabs stay under the pointer, and the subtitles stand on the panel's upper edge, whole, while you style them. On a phone or tablet held upright the panel opens under the picture, which moves up for it, and on a phone on its side it opens beside the picture.
- **Pages open from what you tapped, and go back into it.** A picture grows into its page's, a person's photo too, with one picture all the way instead of two fading through each other. Every step back has its movement, also the second and the third: the picture shrinks into its card again, or the whole page does once you've scrolled down it.
- **From Home's big picture to More Info nothing blinks.** The picture, the title, its facts and Play stay, and slide to their places on the page.
- **Another season, genre or order** blends in where the last one was, instead of replacing it at a stroke.
- **Animations are redone**, after the twelve principles of animation. The highlight behind tabs stretches as it goes and settles where it lands. Icons act out what they do: the arrow of "10 seconds" turns, a tick is written, a heart springs up. A page's words follow its picture a line at a time. When a video opens the picture comes first, then its title, then the controls, and the timeline glides to where a jump lands. With reduced motion on, things still only fade.
- **Full screen on the Mac is one movement:** the film grows out of its window until it fills the screen, playing on, and shrinks back into it. macOS used to fade two pictures of different shapes through each other. By the key, the button, the menu or the window's green button, it's the same.
- **Going full screen, the controls step aside first** and come back in their new place, in every app. The title used to jump about on the way.
- **A video opens out of the picture that's there.** Play on Home's big picture or on a title's page and that picture becomes the player's, gliding to its place while the page fades around it. A second one used to fade in over it, a little off.
- **The preview over the timeline** floats above the controls instead of covering them.
- **Words fall into even lines** on Android: no heading breaks oddly, and no single word is left alone on a line.
- **The note about an update** is one line.
- **One set of icons**, drawn for Marquee and the same size side by side, in every app and in the player.
- **Rows and lists make room.** When a title or a download comes or goes, the others slide to their places on the web, the Mac and Windows too, as on Android.

### Fixed

- The Mac player no longer opens with a yellow ring around its Close button.
- In full screen on the Mac, the shade behind the title goes into the corners of the screen. Its own were rounded.
- As a second video opens on the Mac, the title and control bar of the one before no longer flash up over the page, nor does the loading ring show from the start, or the window's three buttons blink.
- The Mac's window goes back to the size it had before full screen, and its three buttons to their place.
- Before macOS 26, the full screen key and button work after the window's green button too, and the player's top edge moves the window. Neither did.
- With upscaling on, the picture no longer stutters while the window changes size, nor flashes up a moment that has passed, on the web and the Mac.
- The first window fits a small screen, and one that was left on a larger screen fits the one that's there, on the Mac and Windows.
- When a video opens on the Mac, the window takes the picture's shape right away and the control bar comes in after it. The controls used to be there first and move along with the window.
- The glass of the Mac player no longer covers the whole picture for a moment as a video opens, nor stays over it after the window has been in the Dock.
- Marquee on the Mac no longer quits when a video opens while the app is hidden.
- The keyboard works in the Mac player as soon as the window is back from the Dock. Space and the arrows did nothing until you clicked.
- The first subtitle comes with the film's picture, on the web and the Mac. It could be there before it. On Android it no longer comes up through the control bar.
- On a phone in a browser the tab bar fades away as a video opens and comes back with the page, instead of going and coming at a stroke.
- The time on the left of the timeline follows while you drag, like the one on the right.
- A person's page opens at once, however many of their movies and shows you have, and their photo is there from the start.
- Posters are no longer blown up to a blur, half a title showing, while a page opens or closes.
- A picture that's on screen small already no longer turns back into a blur while the large one is on its way.
- A page that couldn't be loaded says so in the middle of the page, instead of in a box at the top of an empty one.
- The scroll bar on Windows, and on a Mac with a mouse, no longer leaves an empty strip beside the pictures.
- **Going back to Home on Android**, the picture at the top no longer goes dark for a moment, and it's still the title you opened. In every app the rows stay in front of that picture on its way.
- A page you come back to far down has its name at the top again, on Android.
- Opening and closing a video no longer shows a bright frame of the page around it, on Android and the web.
- Subtitles at the top of the picture move under the title while the controls show, on the web, the Mac and Android.
- The player shows long titles in full on a phone held sideways in a browser, on a tablet held upright, and in windows less than about 1000 pixels wide.
- Opening a video from Continue Watching on an Android phone no longer flashes the card's lettering by, hugely enlarged.
- Home on Android says when you're offline or your server is away, also when everything on it is from last time.
- Home in a browser says when your server is away too.
- After you've watched something, Continue Watching starts with it. The row used to be moved along a little, with that title cut off, on the web, the Mac and Windows.
- A download that finishes appears among the finished ones, instead of crossing the words of the others on its way.
- A title's page that couldn't load its details says so once, and the grey shapes on it go, instead of one message for each part of the page.
- On Android, pictures travel between a card and its page whole instead of being cut off on the way, and shadows and the glow of the logo no longer pop in late.
- Screen readers find the dots under Home's big picture where they are, on Android.
- A picture that can't be fetched stays a soft version of itself instead of a grey shape, on the web, the Mac and Windows.
- A downloaded title you've watched keeps its Play sign; the tick is in the corner, as on every card.
- A message at the bottom of the window no longer covers the note about an update.

## [0.7.1] - 2026-12-23

### Fixed

- **The header can be clicked again on the Mac and Windows.** Since 0.7.0 a click on the tabs, Back, Downloads, Favorites, Search or Settings did nothing: it took hold of the window, as if to move it. So did a click on anything just under the header.
- **A click right after opening a page counts.** For about half a second it was lost, on the web, the Mac and Windows.

## [0.7.0] - 2026-12-23

A full pass over all four apps: every screen and the player reworked, one set of movements everywhere, and a long list of faults fixed. The Android app is rebuilt to match the others.

### Added

- **Skip more than intros.** Recaps, previews, commercials and credits have their own buttons, and Settings > Skipping sets each kind to a button, automatic or off. Your server has to have marked them (Jellyfin 10.10 or newer). Downloaded episodes keep their marks, so skipping works without a connection.
- **Up Next counts down.** The next episode's picture and name come up with the credits, or for the last 30 seconds, with a countdown and a cross to stay with this one. "Play the next episode when one ends" in Settings turns the countdown off.
- **Sign-in finds your server and asks who's watching.** Type a name or an address, without http:// or a port, and Marquee tries the usual ones and follows redirects. Then pick yourself from the people on that server.
- **Downloads can be paused**, on the Mac, Windows and Android, and each shows how long it still needs. On a computer the Dock icon or taskbar button shows progress too, and the computer stays awake while a file comes down.
- **Letters to jump by** beside long libraries sorted by name, on every app.
- **Recent searches**, to open again with a click or clear.
- **Chapter names** in the preview above the timeline, and when you jump from one chapter to the next.
- **Fingers work on the video in a browser**, as in the Android app: drag sideways to move through it, keep tapping a side to skip further, and spread two fingers to fill the screen. The controls have larger buttons for touch and rearrange themselves for a phone, upright or sideways. On the Mac and Windows, pinching on the trackpad fills or fits the picture; it used to change the volume.
- **A new player on Android**, with the same bar, sheet and names as the other apps, layouts for phones, tablets and split screen, and the same keys for a keyboard. Pages follow your finger during the back gesture.
- **Open-Source Licenses** in Settings > About, for everything that's inside Marquee.

### Changed

- **One way of moving, on every screen of every app.** Artwork travels from the card you clicked to the title's page and back, lists and sheets come and go the same way, and what's under a finger or pointer answers at once. If your device is set to reduce motion, things fade instead.
- **The player opens at once**, with the title's artwork, name and controls, and pausing, seeking or changing the volume already works while the video is being found. Between episodes, or while a track changes, the last picture stays on screen instead of black.
- **What couldn't be loaded comes by itself once your server is back**: rows, pictures, searches and people, without pressing anything.
- **Downloads keep going until they're done.** They wait for the server as long as it's away and carry on by themselves, also after quitting, a restart or a crash. On Android 14 and newer the phone doesn't stop them after a few hours any more, and starts them again when Wi-Fi is back, even if Marquee was closed.
- **Where you stopped follows you both ways** between downloads and the server, and shows on every page, also without a connection.
- **More files play as they are**, without your server converting them: Vorbis and PCM sound and 10-bit H.264 on the web and the Mac; VP8, ALAC and MP2 on Android phones that can.
- **Languages, formats and tracks have names people know**, the same in every app: "English · TrueHD Atmos 7.1", "Japanese · SDH". A track nobody named goes by its number instead of "Unknown".
- **Libraries of any size scroll smoothly**, and a page opens with what's already known about a title. Watched and favourite marks change everywhere at once.
- **Notes over the video** ("Subtitles: English", "Forward 30 s") stay long enough to be read.
- **Styled subtitles (ASS)** move out of the way of the controls on the web and the Mac, and turn into plain ones when no font has their letters, instead of showing boxes.
- **Updates look after themselves.** On Android a new version waits for Wi-Fi and then downloads by itself. A check that fails is tried again after 15 minutes instead of 6 hours, on Windows too.
- **The Mac app stays open when you close its window**, as Mac apps do, and its menus have the usual commands.
- **The Windows player suits the computer it's on.** When the graphics can't keep up (also when a video without sound plays in slow motion), the picture is drawn more lightly by itself until Marquee quits, and at the lightest the controls use a plain dark material instead of glass. The glass and the picture modes cost nothing while they aren't on screen.
- **The Windows player looks like part of Marquee:** a dark title bar, Marquee's icon, one button on the taskbar for the app and its player, dark tooltips and dialogs, and playback statistics in the same box as on the web instead of mpv's own text over the title.
- **Everything reads better with large text** on Android, up to twice the usual size.

### Fixed

*Sound and picture*

- **What you hear is the track that's marked**, on the web and the Mac. A browser plays the first sound track it can, so a film with Japanese first played Japanese under a menu that said English.
- **No more sound over a black picture, or a picture without sound,** with files a device can't fully play. The server converts them. In a downloaded file another track in the same language stands in, and if nothing can, Marquee says why.
- **XviD and DivX films** on Android that lost pictures are now converted.
- **With subtitles off on Android,** the server no longer draws its own choice into a converted video.

*The player*

- **A lost connection doesn't end the video.** "Reconnecting…" shows after about five seconds and it carries on from the same place. A video that can't be played offers Try Again, which goes on from where you were.
- **Quitting or closing the window during a video saves exactly where it stopped.**
- **Subtitles stay clear** of the control bar, the skip button and the Up Next card, and stay with the picture in a tall window.
- **The control bar's buttons** no longer run past its edge at some window widths.
- **Holding a key down** on the web, the Mac and Windows no longer pauses and plays over and over, and a long press of Esc closes the player without also going back a page.
- **Starting, closing or switching videos quickly** no longer mixes two up.
- **The Up Next card** keeps its words while it leaves, instead of showing the next episode's time or the episode after it.
- **Nothing plays after a show's last special.** It used to start the show again from its first episode.
- **On Android,** Back stops the sound at once, the brightness gesture starts from the screen's own brightness, and a swipe in from the edge isn't taken for a tap.
- **The video fills its window** on a Mac that always shows scroll bars, instead of leaving a strip at the side.

*The player on Windows*

- **A video started right after closing another one plays.** The old one ending used to take the new one with it.
- **A connection that drops** no longer starts the next episode or closes the player. What's loaded plays on, and then the video goes on from the same place.
- **The controls are there at once**, and what you press before the picture comes counts: pausing, moving through the video and every key.
- **The keyboard's Play and Stop keys and the window's own close button** do what they say. A press of Play could count twice, and Stop used to leave an empty window behind.
- **A slow double click** goes full screen without leaving the video paused.
- **The volume is remembered**, also after quitting.
- **If mpv ends unexpectedly**, Marquee says so and saves your place, instead of the window just disappearing.
- **Subtitles behind the settings sheet** no longer run through its words.

*Downloads*

- **A download never touches files of your own.** On the Mac and Windows, a folder of the same name that was already in the place you download to could be written over, or deleted with the download. Marquee now only uses folders it made itself.
- **A file that was replaced on the server** while it was coming down starts over, instead of ending up as two halves of different files.
- **A drive that isn't connected** says so and brings its titles back when it returns. A file that was deleted can be downloaded again.
- **On Android,** Try Again goes on from where it stopped instead of starting over, two people sharing a phone each keep their own copy, and a damaged list isn't replaced with an empty one.

*Pages*

- **Android no longer closes by itself** on a title whose cast has the same person twice, or in a library in random order.
- **Episode dates** on Android were a day early or late in some time zones.
- **Pages on a phone's browser** could be dragged sideways by a few pixels.
- **"3m left" beside a button that says Play:** titles left after a few seconds count as not started, everywhere.
- **Small files** no longer read "0.0 GB".
- **Settings and lists survive a crash or a power cut** while they're being saved.

## [0.6.2] - 2026-12-21

A fix for the Mac app. Windows, the web version and Android are the same as 0.6.1 apart from the version number.

### Fixed

- **The Mac player's Liquid Glass controls look right again.** Since 0.6.1, on macOS 26 the glass control bar and the Close button showed faded copies of their own icons and time above and below them, and the controls looked dim. The controls now sit in their own see-through window just above the video, with the real glass between them and the picture, as before 0.6.1. The window's close, minimise and full-screen buttons, dragging the window by its top edge, and Close Window, Minimize and Toggle Full Screen in the menus work as they did.

## [0.6.1] - 2026-12-21

### Fixed

- **Plays on Jellyfin 12 servers.** Jellyfin 12 stopped accepting the older ways an app could prove who's signed in, which Marquee still used to start a video on Windows and in the Mac and web players. On a Jellyfin 12 server, playing a film or episode as it is failed with a sign-in error. Every request now uses the way Jellyfin 12 accepts, which servers back to 10.8 accept too. Android already did.
- **Right colours for Dolby Vision and HDR.** Marquee now tells the server which kinds of HDR each app can show. Dolby Vision profile 5 files, which play green and purple on a player without Dolby Vision, are now converted by the server unless the device decodes Dolby Vision itself (Safari on Apple devices, some phones). Dolby Vision files with an HDR10 base layer still play as they are, as HDR10. In a browser that can't show HDR (Chrome on a phone, Firefox off the Mac), HDR is converted to standard colour by the server instead of looking washed out.
- **Android asks only for what its decoders can take.** The phone now tells the server the largest picture its decoders handle and whether they take 10-bit video, so a 4K or 10-bit file a phone can't decode is converted instead of failing to start.

### Changed

- **Desktop moves to Electron 45** (from 33), with its newer Chromium and security fixes. Your sign-in carries over.
- **The Windows app's mpv is a fixed, checked build.** Each release ships the same mpv, and the build refuses a file whose checksum doesn't match.

## [0.6.0] - 2026-12-21

Mac and Windows. Android is the same as 0.5.1 apart from the version number; the web version has one fix to Home.

### Added

- **Downloads on the Mac and Windows.** Movies and episodes have a Download button on their page, a round one beside Play with a ring that fills as the title comes down, and Download in a card's menu; a season has Download Season. Downloads come down one at a time in the background while you carry on using the app, and pick up where they stopped after a dropped connection, the server going away or quitting Marquee. Subtitles and artwork are saved with the video. If a title won't fit on the drive, Marquee says so before it starts. Downloads has its own page (the download icon at the top) with how much room they take and how much is free, and each title's menu has Resume, Play from Start, Try Again, Open, Show in Finder (Show in Explorer on Windows) and Remove Download. The server has to allow downloads for your account, as Jellyfin does by default. Each account sees only its own downloads.
- **Choose where downloads go.** Settings > Downloads shows the folder, with Change Folder… and Show in Finder (or Explorer). It starts as Marquee in your Movies folder on a Mac, or your Videos folder on Windows. Titles already downloaded stay where they are. Each title gets its own folder named after it ("Show - S1 E2 - Episode", "Movie (Year)"), so the files make sense outside Marquee too.
- **Watch downloads without a connection.** A downloaded title plays from your computer, online or not: in Marquee's player on the Mac and in mpv on Windows, with its subtitles. When the server can't be reached, Home says so and has a button to Downloads, and a downloaded title's page opens from what was saved. The next episode plays on from your downloads too. Where you stop is kept and sent to the server when it's back; if you watched the same title somewhere else in the meantime, the newer place wins. On the Mac, choosing another audio track needs the server, so offline a download plays its main audio.
- **Not on the web:** a browser can't save files into a folder you choose or play them with no connection, so the web version has no Download buttons.

### Fixed

- **Home's rows start below the header when there's nothing to feature at the top**, such as when the server can't be reached, on the Mac, Windows and the web. They used to slide up under it.

## [0.5.1] - 2026-12-21

### Changed

- **Smoother moves between pages and into the player.** On Android the player now grows in over the app as it fades in, and turns sideways only once it's open. Closing turns the phone upright behind a dip to black and then fades back to the app, so the app is never shown sideways. Pages on Android slide in going deeper and slide back going back, as on the Mac, Windows and the web. Changing tab now fades instead of sliding, everywhere. On the web and the Mac, the player fades in as it grows to full size, and fades away when it closes.
- **The tab bar's highlight glides** to the tab you pick, on Android and on the web on a phone.
- **Empty pages explain themselves.** Search before you type, no results, no favorites, no downloads, an empty library or season, a person with nothing in your library: each has an icon, a short title and a sentence on what goes there. Where something helps, there's a button too: Browse Libraries on an empty Downloads page, Clear Filters when filters hide everything. Same on Android and the web.
- **The search field is the size of every other field**, with "Search" as the page's title above it, on Android and the web. Its text was larger than anything else on the page.
- **No emoji or symbol characters stand in for icons.** On Android, ratings use a drawn star and watched seasons a drawn check, like the rest of the app's icons.

### Fixed

- **Android: going Home while a video plays opens picture-in-picture by itself** (Android 12 and later). It often didn't, because the player only checked whether the video was playing as it opened, when it was usually still loading.

## [0.5.0] - 2026-12-21

### Changed

- **On a phone, the places you switch between are at the bottom.** Android, and the web on a phone, have a tab bar at the bottom in reach of your thumb: Home, Libraries, Search, Favorites and (Android) Downloads, in a floating glass pill. The top keeps only Back, the Marquee name and Settings. Tapping the tab you're in takes you back to its first page, or to the top of it. Libraries is a new page with a tile for each of your libraries. Tablets, the Mac, Windows and wide browser windows keep the tabs at the top as before.

### Fixed

- **The play button on cards is centred.** The triangle in the round Play button sat a little to the right on the Mac, Windows and the web, and a hair to the left on Android. It now looks centred everywhere.

## [0.4.0] - 2026-12-21

Android only: Windows and the web are the same as 0.3.1 apart from the version number.

### Added

- **Android: downloads.** Movies and episodes have a Download button on their page (and in a card's long-press menu), and a season has Download Season. Downloads come down one at a time in the background with a notification showing how far along they are, wait for Wi-Fi unless you allow mobile data (Settings > Downloads), and pick up where they stopped after a dropped connection or a restart. Subtitles and artwork are saved with the video. Downloads has its own screen (Libraries menu on a phone, a tab on a tablet) with how much room they take, and each title's menu has Resume, Play from Start, Try Again and Remove Download. The server has to allow downloads for your account, as Jellyfin does by default. Each person signed in on the phone sees only their own downloads.
- **Android: Marquee opens without a connection.** Home and the pages you visited show what they showed last time, with a note that you're offline and a way to Downloads, and downloaded titles play as usual. When the phone is back online the screens reload by themselves.
- **Android: where you stop in a download is kept.** Watching a download carries on where you left it, on or off line. Where you stopped offline goes to the server when the phone is back online, so other devices continue from there too; if you watched the same title somewhere else in the meantime, the newer place wins.

### Fixed

- **Android: the picture no longer freezes when you change the picture mode.** Going from Standard to Vivid or Cinema (or back) could leave the picture stuck while the sound went on. The old player now lets go of the screen before the new one takes it, and if the picture stops moving while the video plays, the player restarts it at the same spot by itself.
- **Android: reopening the player plays.** Opening the same title again after leaving the player (for example Home, then Resume) showed a paused, frozen picture. It now carries on playing.
- **Android: nothing left behind after Close.** The media notification and lock-screen controls go away when you close the player.
- **Android: rows start at their first title.** A row on Home could open slightly scrolled, with its first card cut off, when a new title had moved to its front.

## [0.3.1] - 2026-12-19

Android only: Windows and the web are the same as 0.3.0.

### Added

- **Android: Marquee updates itself.** It checks GitHub for a new version shortly after it opens and every few hours, downloads it in the background on Wi-Fi (on mobile data it asks first), and shows a note at the bottom when it's ready: Update, or Not now. The first time, Android asks you to allow installs from Marquee; from Android 12 on, later updates install without Android's confirmation. Google Play Protect may still ask to scan a new version it hasn't seen yet. Settings > About shows where updating stands, with Check for Updates and Release Notes, as on Windows. Copies installed from Google Play leave updating to Play.
- **Android: ready for Google Play.** Releases are now signed with Marquee's own key and come with an Android App Bundle (`.aab`), the format Google Play takes. [docs/GOOGLE_PLAY.md](docs/GOOGLE_PLAY.md) walks through publishing it, step by step.
- **A privacy policy** ([docs/PRIVACY.md](docs/PRIVACY.md)): Marquee collects nothing and talks only to your Jellyfin server.

### Changed

- **Android: the player's controls sit in a glass dock**, like the desktop players: one floating panel at the bottom with sound on the left, play and skip in the middle, and settings, subtitles, fit and picture-in-picture on the right, over a thin timeline that also shows how much has loaded. The title and Close show at the top whenever the controls do, and Skip Intro sits just above the dock's right end.
- **Android: Home and every list scroll smoothly.** The app on GitHub was a debug build, which runs unoptimised. Releases are now optimised builds that Android compiles ahead of time when they're installed, and the rows reuse their layout as they scroll. On the emulator the app's own work per frame at the slowest 10 % went from 5.1 ms to 0.9 ms.
- **Android: install once more.** 0.3.0 was signed with a temporary key, so Android won't update it with the new signed app. Uninstall 0.3.0 first (your sign-in and settings go with it), then install 0.3.1. From then on, Marquee updates itself.

### Fixed

- **Android: subtitles no longer pile on top of each other.** Subtitles with two lines on screen at once, such as Chinese and Japanese together, drew both in the same spot. ASS and SSA subtitles are now drawn by libass, as on the Mac and the web, with the file's own fonts, colours and positions, including fonts attached to the video. Other subtitles stack lines that share a spot instead of overlapping them.
- **Android: subtitles move out of the way of the controls.** While the controls show, subtitles rise above them, and they drop back when the controls hide.

## [0.3.0] - 2026-12-19

### Added

- **Picture modes: Standard, Vivid and Cinema, in every player.** The player's settings have a Mode for the picture (Video > Picture on Windows, Mac and the web; the gear menu on Android). **Standard** shows the video as it was made. **Vivid** gives richer colour, like Infuse shows on a wide-colour screen; on a Mac or a browser with a wide-colour screen it can use colours beyond standard video's range. **Cinema** deepens midtones and shadows, like a TV's movie mode, without crushing black or dimming white. Greys stay grey in every mode. The choice is remembered, and HDR videos are always shown as they are. On the Mac and the web, Vivid and Cinema need the same server permission as upscaling (CORS), which Jellyfin gives by default.
- **Moving between screens slides.** A new screen slides in from the right as it fades in; going back, the screen you return to comes from the left.
- **Mac: the window takes the video's shape.** While a video plays the window fits the picture, so there are no black bars and the controls float over the video edge to edge, as in Infuse. Resizing keeps the shape, and closing the video puts the window back.
- **Upscaling, like Infuse's.** On the Mac and the web, a video shown larger than its own size is enlarged on the graphics chip with AMD FidelityFX Super Resolution: edges are traced and kept crisp, then detail is sharpened, instead of the soft, blocky look of plain scaling. It's on by default and keeps up at full 4K screen size. The player's Video settings have the switch; Statistics, and a hover over the switch, show what it's doing (for example "AMD FSR · 720p → 1440p"). HDR videos are shown as they are. It needs the server to let the app read the video's frames, which Jellyfin does unless its CORS setting has been narrowed.
- **Mac: real Liquid Glass in the player.** On macOS 26 and later the controls sit on the system's own Liquid Glass. The bar, Close and Skip Intro use Apple's clear glass, which barely blurs the video behind it, dimmed slightly so the icons stay readable over bright scenes. The settings panel uses frosted glass, lightly dimmed, so the picture's colour shows through it but subtitles behind it don't collide with its text. On older macOS, Windows and the web they keep the frosted look.
- **Mac: the player is laid out like a Mac player.** While a video plays, the window's close, minimise and zoom buttons move to their usual corner and hide with the controls, the title sits centred on their line, and Close is a small glass button just below them. The window drags by its top edge. The volume, settings and subtitle icons are solid, as on the Mac.
- **Mac: no more password prompt after updates.** `npm run mac:signing` (once) makes a signing certificate in your login keychain, and `npm run mac` signs every build with it. macOS then sees each update as the same app, so it stops asking for your password to read Marquee's saved sign-in. The first launch after setting it up asks once: choose Always Allow.
- **Subtitles look the way the video's makers styled them.** On the web and the Mac, ASS and SSA subtitles keep their own fonts, colours, positions and signs, using the fonts attached to the video. Text in a language the attached fonts don't cover (Chinese, for example) falls back to a system font instead of showing boxes. Subtitle style set to "Use my style" switches back to plain text in your size and colour.
- **Change the player's keyboard shortcuts.** Settings > Player Keys: click a key, then press the new one, or "+" for a second key. A key another action had moves over, and Reset to Defaults puts them all back. Works in the Windows player (mpv) too. Esc and the media play/pause key stay as they are.
- **Mac app that plays video.** On macOS the desktop app now plays video with the web version's built-in player instead of needing mpv, which is Windows-only. `npm run mac` builds it from this repo and installs it as Marquee in Applications, replacing the copy there; run it again after any change to update. Settings shows which commit it was built from.
- **New logo.** An "M" made like a theatre marquee sign, with lit bulbs, in Marquee's amber, on a dark tile. It replaces the purple and blue screen icon on the Windows app and installer, the web version's tab and home-screen icon, and the README. Android's launcher icon is new too, with a themed-icon layer for Android 13 and later.
- **Web version.** The same app in a browser: `npm run web:build`, then serve `dist-web/` from any static host. Every screen has its own address. The player plays what the browser can decode directly and has the server convert the rest. It also works on phones.
- **Android app** (Android 8.0 and later): Home, libraries, title pages, search, favourites, people, settings and a player, built with Jetpack Compose and Media3.
- Right-click a card (or press Shift+F10 or the Menu key) for Play or Resume, Play from Start, Open, Go to Show, Mark Watched and Favorite.
- Ctrl+F (⌘F) opens Search and Ctrl+, (⌘,) opens Settings. Settings lists the app's keyboard shortcuts.
- The player's seek bar, sliders and toggles work with the keyboard and with screen readers.
- macOS: the usual app, File, Edit, View and Window menus, so copy and paste work in text fields and ⌘W closes the window.
- [docs/STANDARDS.md](docs/STANDARDS.md): the design and engineering rules the three apps share.
- GitHub checks on every pull request: the desktop and web apps are type-checked and built, and the Android app is linted, tested and built.
- `npm run icons` redraws the Windows and iPhone icons from `docs/logo.svg`.
- [HANDOVER.md](HANDOVER.md), this changelog and `CLAUDE.md`, so work can move between computers.

### Changed

- **The player's settings panel is clearer.** The small lines of explanation under Mode and Upscaling (and Deband and Deinterlace on Windows) ran under the switches next to them; they're gone, and hovering a setting shows its explanation instead. Statistics shows what the picture mode and upscaling are doing. On Android the picture modes no longer have a line under each name.
- **Mac: the settings panel looks like glass, not a dark box.** Its frosted glass is far less dimmed, so the picture's colour and the glass's bright edge come through, closer to the clear glass of the control bar.
- **Android: the audio and picture sheet matches the desktop panels.** It has their glass look (a dark tint, a light sheen from the top and a fine edge) and reaches down behind the navigation bar, and the player's controls step aside while it's open instead of showing through it.
- Season and episode cards lead with the show's name, on every screen and in all three apps. When Jellyfin groups new episodes in Recently Added, the card used to say only the season's name ("Season 2"); now it shows the show's name with "Season 2" under it. Episode cards show the show's name over "S1 · E3 · Episode name". Right-click menus and screen readers say both too.
- Skip Intro and Up Next stay in one place, above the controls, instead of dropping to the corner when the controls hide.
- Scrolling is smoother: rows of posters no longer redraw on every scroll step, and the episode-count badge on posters no longer blurs what's behind it (one blur per poster made long lists stutter).
- Clicking a player button no longer leaves a focus ring around it. Moving through the buttons with Tab still shows it.
- Mac: videos open in the window rather than fullscreen. Settings > Fullscreen turns it back on.
- The player shows the title at the top whenever the controls are showing, on a soft shade so it reads over bright scenes.
- The desktop app loads its screens from its own private address instead of from files, which the styled subtitles need.
- One consistent look: one type scale, spacing grid and set of colours, capsule-shaped controls of one height, corners that match when one shape sits inside another, and a visible focus ring for keyboard users.
- Going back returns to the previous screen as you left it, with its list, filters and scroll position. Clicking the tab you're on scrolls to the top.
- Loading shows placeholders shaped like the content instead of spinners. Every screen says plainly when it's empty or couldn't load, with Try Again.
- Settings: every row has the same layout, and "Saved." shows beside the setting you changed.
- The desktop window reopens where it was, at the same size.
- Library remembers its sort and Unwatched filter.
- Closing the player is instant on desktop and web. Continue Watching updates as soon as the server has the new position, and Android now waits for that too.
- Start-up waits at most 4 seconds for the server to confirm your sign-in, so a server that's stuck no longer holds the app on a spinner.
- Requests to the server give up after 30 seconds and say "Couldn't reach the server." instead of a technical error.

### Fixed

- **Mac: the window buttons stay in line with the header.** After the window was minimised to the Dock and brought back, its close, minimise and zoom buttons jumped to the top-left corner, above the header's line. They now stay centred on it, also after leaving fullscreen.
- Mac: the window's close, minimise and zoom buttons sat on top of the player's Close button. They now hide with the player's controls and Close sits beside them.
- The fake server (`npm run mock`) now says its sample video can play directly, so the web version and the Mac app play it without a relay.
- Error messages, warnings, favourite hearts and episode summaries showed in the wrong colour.
- A hovered card lost its top edge in rows.
- Windows: the window buttons sat higher than the icons in the header.
- Libraries stayed empty until a restart if the server was offline when Marquee started. A new sign-in could show the previous account's libraries.
- A crash while drawing a screen left a blank window. It now says "This screen couldn't be shown." and offers Try Again.
- Dropping a link or file on a desktop window replaced the app with that page.
- Scrolling to change the volume jumped to 0 or 130 on trackpads.
- A show that started and ended in the same year read "2022–2022".
- A season that couldn't load could leave the previous season's episodes on screen.
- Library: a page that couldn't load retried endlessly, with its error out of view at the top. Random order could show the same title twice.
- Search: clearing the box while a search was running could bring its results back.
- With under half a minute to go, the time left read "0m left".
- Android: Movies, the home banner and Recently Added could fail with "Something went wrong.", Next on the username field did nothing, the home banner could stay grey for good, and a title whose logo didn't load showed nothing.

### Removed

- Released desktop builds no longer have the reload and developer-tools shortcuts.

## [0.2.0] - 2026-12-10

### Added

- **Favorites.** A page (the heart at the top) lists your favourite movies, shows, episodes, collections and people.
- **Quick Connect.** Sign in without a password: Marquee shows a 6-digit code, and you approve it in another Jellyfin app where you're signed in. The server needs Quick Connect turned on.
- **Scrubbing previews.** A thumbnail of the moment you're scrubbing to shows above the timeline, when the server has made trickplay images for the video (Jellyfin 10.9 and newer).
- **Remembered tracks.** Choose an audio language or subtitles once, and the rest of the show plays the same way.
- **Automatic updates.** The installed version downloads new releases in the background and installs them when you quit, or straight away with Restart to Update. The portable version tells you when a new version is out. Settings has an About section with Check for Updates.

### Fixed

- Marquee told the server it was version 0.1.0 whatever its real version.
- Opening Marquee a second time started a second copy instead of bringing the open window forward.
- When the server ended your session (for example, an admin signed you out), Marquee showed errors. It now goes back to sign-in with your server and username filled in.

## [0.1.1] - 2026-12-10

### Added

- Marquee's own icon on the exe, the installer, the Start menu and the taskbar, in place of Electron's default.

## [0.1.0] - 2026-12-10

The first public release: a Jellyfin player for Windows 10 and 11 that plays video in mpv, so MKV, HEVC, HDR, DTS and TrueHD audio, and PGS and ASS subtitles play directly, without the server converting them. Needs Jellyfin 10.9 or newer (10.10 for Skip Intro).

### Added

- Home with a spotlight, Continue Watching, Next Up and Recently Added.
- Library grid with sorting, a genre filter, an Unwatched toggle and endless scrolling.
- Title pages with backdrop and logo art, quality badges, cast and More Like This.
- Choose the version, audio and subtitles before playing; Resume or Start Over.
- Direct play in mpv, with progress and watched status sent back to Jellyfin.
- Frosted-glass player controls, drawn with Marquee's own mpv blur shader.
- Skip Intro (Enter), Up Next (N) and the next episode playing on its own.
- Subtitle styling: any installed font (including Chinese, Japanese and Korean), colour, outline, position and delay.

[Unreleased]: https://github.com/GOD-YEH/marquee/compare/v0.15.0...HEAD
[0.15.0]: https://github.com/GOD-YEH/marquee/compare/v0.14.0...v0.15.0
[0.14.0]: https://github.com/GOD-YEH/marquee/compare/v0.13.0...v0.14.0
[0.13.0]: https://github.com/GOD-YEH/marquee/compare/v0.12.0...v0.13.0
[0.12.0]: https://github.com/GOD-YEH/marquee/compare/v0.11.2...v0.12.0
[0.11.2]: https://github.com/GOD-YEH/marquee/compare/v0.11.1...v0.11.2
[0.11.1]: https://github.com/GOD-YEH/marquee/compare/v0.11.0...v0.11.1
[0.11.0]: https://github.com/GOD-YEH/marquee/compare/v0.10.0...v0.11.0
[0.10.0]: https://github.com/GOD-YEH/marquee/compare/v0.9.0...v0.10.0
[0.9.0]: https://github.com/GOD-YEH/marquee/compare/v0.8.2...v0.9.0
[0.8.2]: https://github.com/GOD-YEH/marquee/compare/v0.8.1...v0.8.2
[0.8.1]: https://github.com/GOD-YEH/marquee/compare/v0.8.0...v0.8.1
[0.8.0]: https://github.com/GOD-YEH/marquee/compare/v0.7.3...v0.8.0
[0.7.3]: https://github.com/GOD-YEH/marquee/compare/v0.7.2...v0.7.3
[0.7.2]: https://github.com/GOD-YEH/marquee/compare/v0.7.1...v0.7.2
[0.7.1]: https://github.com/GOD-YEH/marquee/compare/v0.7.0...v0.7.1
[0.7.0]: https://github.com/GOD-YEH/marquee/compare/v0.6.2...v0.7.0
[0.6.2]: https://github.com/GOD-YEH/marquee/compare/v0.6.1...v0.6.2
[0.6.1]: https://github.com/GOD-YEH/marquee/compare/v0.6.0...v0.6.1
[0.6.0]: https://github.com/GOD-YEH/marquee/compare/v0.5.1...v0.6.0
[0.5.1]: https://github.com/GOD-YEH/marquee/compare/v0.5.0...v0.5.1
[0.5.0]: https://github.com/GOD-YEH/marquee/compare/v0.4.0...v0.5.0
[0.4.0]: https://github.com/GOD-YEH/marquee/compare/v0.3.1...v0.4.0
[0.3.1]: https://github.com/GOD-YEH/marquee/compare/v0.3.0...v0.3.1
[0.3.0]: https://github.com/GOD-YEH/marquee/compare/v0.2.0...v0.3.0
[0.2.0]: https://github.com/GOD-YEH/marquee/compare/v0.1.1...v0.2.0
[0.1.1]: https://github.com/GOD-YEH/marquee/compare/v0.1.0...v0.1.1
[0.1.0]: https://github.com/GOD-YEH/marquee/releases/tag/v0.1.0
