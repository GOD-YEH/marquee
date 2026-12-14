/// <reference types="vite/client" />

/** package.json version, filled in by Vite at build time. */
declare const __APP_VERSION__: string;

/** True in the web build (vite.web.config.ts), false in the desktop app. Lets each build drop the other's code. */
declare const __WEB__: boolean;
/** Short hash of the commit the desktop app was built from ('' on the web or outside git). */
declare const __BUILD_COMMIT__: string;
