# Where Marquee is going

Open it, find it, press play, and it looks and sounds right on the screen you have. That's the whole job.

Marquee can already do nearly all of it. From here it gets better, not bigger.

## Before anything is added

Three questions for every idea:

1. **Does it help on most evenings?** If it's once a month, it waits.
2. **Could Marquee just do it?** Then it does, without a button or a setting.
3. **Is it for all four apps?** If only one would have it, there has to be a good reason.

When something new goes on a screen, something there goes, or moves one step further in.

## Five steps to 1.0

One at a time. What's taken away first doesn't have to be carried along, tested and translated later.

### 1. Simpler

- **Settings** has 40 rows on the Mac, 26 of them keys. Eleven will do: the keys become one row and the five kinds of skipping another, and each opens its list.
- **The player's Video tab** has 11 controls on Windows, 8 on the Mac and 3 on Android. Those three are enough everywhere, with the fine tuning behind one more row. How subtitles look goes behind a row as well, so the panel covers less of the film.
- **Continue Watching** lets go of what you gave up on. Today the only way is to mark it as watched.
- **The top of Home** is a surprise: chance chooses it from everything you have, watched or not, and there's something else each time.

### 2. On your TV

The Android app opens on a TV already, and a remote reaches everything. It should feel made for one: easy to read from the couch, a few presses to anything, next to no typing, the best picture and sound that the TV and its speakers can play, and what you're in the middle of on the TV's own home screen. It stays one app with the phone's.

### 3. Knows you

- **It finds your server.** Nobody should have to type an address, least of all with a remote or on glasses.
- **Your choices come with you.** How subtitles look, what's skipped, and each show's sound and subtitles stay on the device you chose them on. Kept with your account on your own server, you choose them once.

### 4. Plays everything itself

Windows plays nearly every file as it is. The Mac plays the picture, but not Dolby, DTS or TrueHD sound, nor the picture subtitles of a Blu-ray, and many phones can't play that sound either. Your server has to convert those, which costs quality and time and keeps it busy. Marquee learns to play them itself.

### 5. Speaks your language

Everything it says is in English. It should follow the language of the device, without a setting: Chinese first, then others.

**That's 1.0:** someone new installs Marquee, signs in and watches a film without typing an address, opening Settings or meeting a word they can't read, and the film plays as it is.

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

Each is an app of its own. Most of it is on Jellyfin's own page, one press away: Settings, Open Jellyfin in Your Browser.

## How we work

- **One step at a time**, finished in all four apps before the next begins.
- **Tried for real.** Every change is checked against a real Jellyfin server, not only our pretend one, and a step ends with an evening on real devices.
- **Fewer releases.** 0.1 to 0.9 were 19 in three weeks. From now on one comes out when it's worth updating for. What's broken is still fixed at once.
- **One list of examples** for the rules that are written twice, in TypeScript and in Kotlin, so the apps can't drift apart.
- **Short notes.** What the next session doesn't need goes.

## Waiting for a reason

Good ideas that nobody has missed often enough yet: switching between people, several servers, a second address for when you're away, letting a new device in from one that's signed in, casting, a sleep timer, double speed while you hold, sort direction, staying signed in on the web.
