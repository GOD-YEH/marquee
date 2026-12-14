import type { MarqueeApi } from '../electron/preload';

declare global {
  interface Window {
    marquee: MarqueeApi;
    /** The preload's API on macOS, before src/macPlayer.ts puts the in-page player into it. */
    marqueeNative?: MarqueeApi;
  }
}

export {};
