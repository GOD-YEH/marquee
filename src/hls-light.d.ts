// hls.js ships its light build (no subtitles, alternate audio or DRM) without types of its own;
// its API is the full build's, so it borrows those.
declare module 'hls.js/light' {
  export * from 'hls.js';
  export { default } from 'hls.js';
}
