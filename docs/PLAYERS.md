# How the players work

One design, three players. What they share, down to the milliseconds, is in the [design rules](STANDARDS.md).

## Windows

[mpv](https://mpv.io) plays nearly every file as it is: MKV, HEVC, HDR, Dolby Vision, DTS and TrueHD, PGS and styled subtitles. It plays in a window of its own without a title bar, so the picture reaches the edge. The controls are drawn in a see-through window pinned above it (through a few Win32 calls with [koffi](https://koffi.dev)) and follow it as it moves, resizes and goes full screen. What a title bar is for is among them: minimize, maximize, close, and a strip along the top to drag the window by.

- **Frosted glass.** A window can't blur what lies under it, so mpv does it: [`marquee-glass.glsl`](../resources/mpv/shaders/marquee-glass.glsl) blurs the video inside the controls' rounded shapes only. The controls report those shapes with every frame. If the shader can't load, they get a nearly solid tint instead.
- **Picture modes.** [`marquee-colour.glsl`](../resources/mpv/shaders/marquee-colour.glsl) applies Vivid or Cinema to the picture before it's scaled.

## Mac and web

A `<video>` element plays the file as it is when it can. The server converts anything else to a stream, played with [hls.js](https://github.com/video-dev/hls.js). Marquee draws text subtitles itself, so they take your style. Styled ones are drawn by libass, with the fonts inside the video. The server puts picture subtitles (PGS, VobSub) into the video.

- **Dolby and DTS.** No browser has decoders for all of it, so Marquee brings its own: a small part of [FFmpeg](https://ffmpeg.org) as WebAssembly. A worker reads the film, leaves the picture as it is, decodes the sound and packs it again as FLAC, which loses nothing. Both go to the same `<video>` through Media Source Extensions. It takes MKV and MP4 files with H.264, HEVC or AV1; for others the server converts the sound.
- **Liquid Glass.** On macOS 26 and later the controls sit on the system's own glass.
- **Upscaling.** Videos smaller than the screen are enlarged with AMD FidelityFX Super Resolution on the graphics chip.

mpv needs Windows' ways of putting one window above another, which is why the Mac doesn't use it yet. On Linux the desktop app opens, for working on the interface, but doesn't play video.

## Android

Media3 (ExoPlayer) plays what the phone can decode and asks the server to convert the rest. Dolby and DTS sound that nothing on the phone decodes, and that no receiver takes as it is, goes through the same part of FFmpeg as on the Mac. Playback runs in a media session service, so it carries on in picture-in-picture and answers the notification, the lock screen and headset buttons. Styled subtitles are drawn by libass.
