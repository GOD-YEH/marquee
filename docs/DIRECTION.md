# Where Marquee is going

Open it, find it, press play, and it looks and sounds right on the screen you have. That's the whole job.

Marquee can already do nearly all of it. From here it gets better, not bigger.

## Before anything is added

Three questions for every idea:

1. **Does it help on most evenings?** If it's once a month, it waits.
2. **Could Marquee just do it?** Then it does, without a button or a setting.
3. **Is it for all four apps?** If only one would have it, there has to be a good reason.

When something new goes on a screen, something there goes, or moves one step further in.

## Four steps to 1.0

One at a time. What's taken away first doesn't have to be carried along, tested and translated later.

### 1. Simpler: done, in 0.10.0

- **Settings** had 40 rows on the Mac, 26 of them keys. It has eleven: the keys are one row and the five kinds of skipping another, and each opens its list.
- **The player's panel** had up to 11 controls on a tab. It has four at most, and the fine tuning and how subtitles look are behind one row each, so it covers less of the film.
- **Continue Watching** lets go of what you gave up on.
- **The top of Home** is a surprise: chance chooses it from everything you have, watched or not, and there's something else each time.

### 2. On your TV: done, in 0.11.0

- **Made for the couch:** easy to read across the room, a few presses to anything, and a player for a remote. It's still one app with the phone's.
- **Next to no typing:** it finds your server, and a code on your phone signs you in.
- **The best picture and sound the TV has:** films at their own pace, and Dolby and DTS untouched for a receiver.
- **What you're in the middle of** is on the TV's own home screen.

### 3. Plays everything itself

Windows plays nearly every file as it is. Elsewhere your server has to convert some, which costs quality and time and keeps it busy. Marquee learns to play them itself.

- **Dolby and DTS sound: done,** on the Mac, in browsers and on Android.
- **The picture subtitles of a Blu-ray** are what's left.

### 4. Speaks your language

Everything it says is in English. It should follow the language of the device, without a setting: Chinese first, then others.

**That's 1.0:** someone new installs Marquee, signs in and watches a film without opening Settings or meeting a word they can't read, and the film plays as it is.

**In between,** because the person it's made for asked: a show's next episodes that download by themselves, and smaller downloads (0.15.0); a watchlist (0.16.0); smaller apps that ask less of the device (0.17.0); Skip Intro from the names of a file's chapters (0.17.1); Chinese titles by pinyin, Skip Intro without named chapters, and subtitles as large as each title needs (0.18.0).

## One thing has a date

During 2027 Android phones stop installing and updating apps whose maker isn't registered with Google, wherever they come from, unless the phone's owner unlocks that first. Marquee has to be registered before then: [how](GOOGLE_PLAY.md#the-apk-on-github-and-developer-verification).

## After 1.0

If other people are to use it, it has to be easy to get: a download for the Mac, signed apps, Google Play. That takes accounts and money, so its owner decides.

## What stays out

- Music, audiobooks and books
- Live TV and recording
- Asking for new titles, and managing the server
- Watching together
- Trailers and extras
- Themes, and statistics about what you watch
- Choices that follow your account from one device to the next, and computers that look for the server by themselves

Most are apps of their own, and much of it is on Jellyfin's own page, one press away: Settings, Open Jellyfin in Your Browser.

## How we work

- **One step at a time**, finished in all four apps before the next begins.
- **Tried for real.** Every change is checked against a real Jellyfin server, not only our pretend one, and a step ends with an evening on real devices.
- **Fewer releases.** 0.1 to 0.9 were 19 in three weeks. From now on one comes out when it's worth updating for. What's broken is still fixed at once.
- **One list of examples** for the rules that are written twice, in TypeScript and in Kotlin, so the apps can't drift apart.
- **Short notes.** What the next session doesn't need goes.

## Waiting for a reason

Good ideas that nobody has missed often enough yet: switching between people, several servers, a second address for when you're away, letting a new device in from one that's signed in, casting, a sleep timer, double speed while you hold, sort direction, two subtitles at once, finding subtitles that are missing, staying signed in on the web.
