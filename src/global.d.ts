import type { MarqueeApi } from '../electron/preload';

declare global {
  interface Window {
    marquee: MarqueeApi;
  }
}

export {};
