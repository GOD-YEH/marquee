# Putting Marquee on Google Play

What's ready in the repo, and what you do in Play Console. Google's help pages are linked where the details live; they change more often than this file.

**Already done:**

- Release builds are signed with Marquee's key and shrunk with R8 (see [android/README.md](../android/README.md#release-signing)).
- `./gradlew bundleRelease` makes the Android App Bundle (`.aab`) that Play takes. The release workflow attaches it to each GitHub release as `Marquee-Android-<version>.aab` once the signing secrets are set.
- The app targets Android 16 (API 36), which [Play requires](https://developer.android.com/google/play/requirements/target-sdk) for new apps and updates since 31 August 2026.
- There's a [privacy policy](PRIVACY.md), which Play requires.

**Not on Play yet:** the APK on GitHub updates itself. Play doesn't allow that, so a Play build has to leave the updater out (see [The updater and Play](#the-updater-and-play)).

**What you do:** the developer account, the listing, the forms and the testing. Plan on about three weeks the first time, most of it the testing period.

## 1. Look after the key first

The key is `~/.android/marquee-release.jks`, and its password is in `~/.gradle/gradle.properties`. Keep a copy of both somewhere other than this Mac, such as a password manager plus an offline copy. Without the key, no one can install an update over the Marquee they have. Play can replace a lost *upload* key, but not the key apps are signed with.

The package name, `io.github.godyeh.marquee`, can't change once the app is on Play.

## 2. Make a developer account

Sign up in [Play Console](https://play.google.com/console) ([Google's steps](https://support.google.com/googleplay/android-developer/answer/6112435)). It costs US$25 once, and Google checks your identity with an ID document.

- **Personal or organization?** A personal account is quicker to set up. If it's new, though, you must [run a closed test](https://support.google.com/googleplay/android-developer/answer/14151465) with at least 12 testers, all opted in for 14 days in a row, before the app can go public (step 7). An organization account needs a D-U-N-S number for the business.
- Your developer name is shown on the store. Your email address is shown only if you enter it as the contact address in step 4, so you may want a separate one for that.

## 3. Create the app

In Play Console: **Create app** ([details](https://support.google.com/googleplay/android-developer/answer/9859152)).

- Name: `Marquee`, App, Free. A free app can't become paid later.
- Accept the declarations.

## 4. The store listing

**Grow → Store presence → Main store listing:**

| Field | What to put |
| --- | --- |
| App name | Marquee |
| Short description (80 characters) | e.g. "A beautiful, fast player for your Jellyfin server." |
| Full description | What it does, from the README. Say that Marquee is not made by or affiliated with the Jellyfin project, and that it needs a Jellyfin server. |
| App icon | 512 × 512 PNG, rendered from `docs/logo.svg` |
| Feature graphic | 1024 × 500 PNG or JPEG, no transparency |
| Phone screenshots | 2 to 8. 1080 × 1920 or 1920 × 1080 works. Home, a title's page, the player with the dock up, and the track sheet show it best. |
| Tablet screenshots | Optional, but needed to show up as a tablet app |
| Category | Video Players & Editors |
| Contact email | Required, and public |

Sizes and rules: [preview assets](https://support.google.com/googleplay/android-developer/answer/9866151). Don't use Jellyfin's logo, and don't use "Jellyfin" as if Marquee were theirs, or Play may reject the app for impersonation.

## 5. App content forms

**Policy → App content.** Every item needs an answer before the first review.

| Form | Answer |
| --- | --- |
| Privacy policy | `https://github.com/GOD-YEH/marquee/blob/main/docs/PRIVACY.md` |
| Ads | No ads |
| App access | "All or some functionality is restricted". Give reviewers a server address, user name and password they can sign in with. A test account on your own server is steadiest. Jellyfin's public demo server, `https://demo.jellyfin.org/stable`, works too (its sign-in is on Jellyfin's demo page), but it resets and sometimes changes. |
| Content rating | Fill in the questionnaire for what the app itself contains: nothing of its own, no chat, no sharing between users, no purchases. |
| Target audience | 18 and over. It can play anything on the server you sign in to, and choosing a younger audience brings in the Families rules. |
| Data safety | No data collected, no data shared ([Google's definitions](https://support.google.com/googleplay/android-developer/answer/10787469)). Marquee sends data only to the Jellyfin server the person signs in to, never to you or anyone else. |
| Advertising ID | No. The app doesn't use it. |
| Foreground service | The manifest asks for **media playback** and **data sync** (the second for Android 13 and older; newer versions run downloads as user-initiated transfers, which need no declaration). Tick both. For media playback, give a link to a short video (an unlisted YouTube link is fine) that shows someone starting a video and the playback notification with its controls. For data sync, say it's for downloads the user starts, and show someone tapping Download and the download's progress notification ([requirements](https://support.google.com/googleplay/android-developer/answer/13392821)). |
| News, health, financial features, government | No, for each |

## 6. Upload the first bundle, and choose how Play signs it

Get the bundle: `cd android && ./gradlew bundleRelease` makes `app/build/outputs/bundle/release/app-release.aab`. Or download `Marquee-Android-<version>.aab` from the GitHub release.

On the first upload, Play asks how to sign the app ([Play App Signing](https://support.google.com/googleplay/android-developer/answer/9842756)). This is hard to change later:

- **Use Marquee's own key (recommended here).** Choose to use a different key, then the option to export and upload a key from a Java keystore. Play Console gives you its PEPK tool and the exact command. Run it in a terminal, point it at `~/.android/marquee-release.jks` with the alias `marquee`, and type the password when it asks. Play then signs the app with the same key as the APK on GitHub, so people can switch between the two without uninstalling. Google suggests registering a separate upload key for extra safety. You can do that later, but then you have to sign bundles with that key yourself, since GitHub signs with Marquee's key.
- **Let Google make a key.** This is the simplest path. Marquee's key then becomes only the upload key, and the Play app and the GitHub APK no longer match: going from one to the other means uninstalling first, which loses the sign-in and settings.

Every upload needs a higher `versionCode` than the last. It's in `android/app/build.gradle.kts`, and each release bumps it.

## 7. Testing, then going public

1. **Internal testing:** up to 100 people you list by email. Builds usually reach them within minutes, so it's the place to check the bundle installs and plays.
2. **Closed testing**, required for a new personal account ([rules](https://support.google.com/googleplay/android-developer/answer/14151465)): add at least 12 testers, by email list or a Google Group. They opt in from the link Play gives you and install the app, and they must stay opted in 14 days in a row. Someone who leaves and rejoins starts their 14 days again. It's worth having a few more than 12.
3. **Apply for production** from the Dashboard once the 14 days are up. You answer questions about the test: how many testers, what feedback you got, what you changed.
4. **Production:** create a release, add release notes, and send it for review ([what reviewers check](https://support.google.com/googleplay/android-developer/answer/9859455)). The first review can take several days.

## 8. Each update after that

1. Release as usual. The version bump raises `versionCode`, and the release workflow builds the signed `.aab`.
2. Upload the `.aab` in **Production → Create new release** (or test it in a testing track first), and add release notes.

Uploads could be automated later with a Play service account and a GitHub Action. The first upload has to be done by hand, though, and an update every few weeks doesn't need it.

## The updater and Play

Copies installed from the APK update themselves from GitHub releases. That needs the `REQUEST_INSTALL_PACKAGES` and `UPDATE_PACKAGES_WITHOUT_USER_ACTION` permissions, and Play doesn't allow an app to update itself or ask for the first one for that purpose. The updater already switches off when the app was installed from Play. Before the first upload, though, the Play build also has to drop those two permissions, for example with a `play` build flavour whose manifest removes them (`tools:node="remove"`). That isn't set up yet. It's a small change, worth making only if you decide to go on Play.

## The APK on GitHub, and developer verification

Google is bringing in a rule for certified Android phones and tablets: they install an app, and updates to it, only when its [developer is verified](https://developer.android.com/developer-verification) and the app is registered with its signing key.

- Since 30 September 2026 it holds for seven app stores in Brazil, Indonesia, Singapore and Thailand.
- From January 2027 [it spreads](https://developer.android.com/blog/posts/android-developer-verification-2027), over several months, to every country and every way of installing. That includes the APK from GitHub and the copies that update themselves from there.
- After that, an app that isn't registered [installs and updates](https://developer.android.com/developer-verification/guides/faq) only on phones whose owner has turned on Google's "advanced flow", which has a waiting time of a day.

Google [says](https://developer.android.com/developer-verification/guides/faq) that outside Google Play it's about phones and tablets, so TVs seem to be left out for now. What's installed with `adb` isn't checked anywhere.

So Marquee has to be registered before then. Its owner does it, because it takes their Google account and their legal name. There are three ways:

| Account | Cost | What it covers |
|---|---|---|
| [Play Console](https://developer.android.com/developer-verification/guides/google-play-console) | US$25 once, with an ID | Google Play and the APK on GitHub, for everybody. The one to take if Marquee may go on Play |
| [Android Developer Console, full](https://developer.android.com/developer-verification/guides/full-distribution) | US$25 once, with an ID | The APK on GitHub, for everybody |
| [Android Developer Console, limited](https://developer.android.com/developer-verification/guides/limited-distribution) | Free, without an ID | Up to 50 devices, each let in by hand. Enough for one person and their family |

Then [register](https://developer.android.com/developer-verification/guides/android-developer-console) the package, `io.github.godyeh.marquee`, with the fingerprint of Marquee's key. Google asks for a small APK signed with that key as proof, so the key and its password have to be at hand.

Looked up on 30 and 31 December 2026.
