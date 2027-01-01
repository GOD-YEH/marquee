// What the desktop app's windows do goes by the lengths of src/motion.css too, in milliseconds (tests/motion.test.ts
// keeps them the same).

/** --t-fast: small things leaving, the player's controls before the window goes into full screen. */
export const T_FAST = 120;
/** --t-slow: the window takes the video's shape, and its own again. */
export const T_SLOW = 270;
/** --t-screen: into full screen, and out of it. */
export const T_SCREEN = 320;
/** The response of --ease-screen, a spring that never passes its mark. */
export const SCREEN_RESPONSE = 274.4;
