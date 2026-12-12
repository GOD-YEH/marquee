/// <reference types="vite/client" />

/** package.json version, filled in by Vite at build time. */
declare const __APP_VERSION__: string;

/** True in the web build (vite.web.config.ts), false in the desktop app. Lets each build drop the other's code. */
declare const __WEB__: boolean;
