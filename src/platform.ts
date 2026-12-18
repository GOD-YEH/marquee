// Which client this bundle is. The desktop app and the web app share every screen;
// the few places that differ (window chrome, mpv settings, updates, URLs) check this.
export const IS_WEB = __WEB__;

// The desktop app on macOS: mpv is only wired up on Windows, so there the page plays video with
// the web version's player (src/macPlayer.ts). The preload says so by exposing its API as
// window.marqueeNative instead of window.marquee.
export const IS_MAC_APP = !IS_WEB && typeof window !== 'undefined' && !!window.marqueeNative;

/** Video plays inside the page (web, and the Mac app) rather than in mpv's own window. */
export const IN_PAGE_PLAYER = IS_WEB || IS_MAC_APP;

/** The commit this build was made from, shown in the Mac app's Settings. */
export const BUILD_COMMIT = __BUILD_COMMIT__;
