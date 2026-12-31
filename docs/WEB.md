# Marquee on your own web host

The web version is a folder of plain files. Anything that serves files can host it: a NAS, a small server at home, or a static hosting service.

1. Download `Marquee-Web-<version>.zip` from [Releases](https://github.com/GOD-YEH/marquee/releases/latest) and unzip it, or build it with `npm run web:build` ([Building](BUILDING.md#web)).
2. Put the files at the root of a site or subdomain.
3. Have the host answer addresses it doesn't know with `index.html`. Marquee's pages have real addresses (`/item/…`, `/library/…`, `/search?q=…`), and most hosts call this a "single-page app" or "fallback" option.
4. Open the site and type in your Jellyfin server's address.

## If something doesn't work

- **It can't reach the server.** A page served over `https` can't talk to an `http` server. Serve both over `https`, or both over `http` on your own network.
- **It signs in, but pictures or videos stay empty.** The browser talks to your Jellyfin server directly, which Jellyfin allows by default. A reverse proxy in front of it has to pass its CORS headers through, for video as well.
- **Some videos don't play.** Browsers can't decode everything. Marquee has your server convert the rest (HEVC in some browsers, picture subtitles, Dolby and DTS sound on an iPhone), so transcoding has to work there.

## Good to know

- You stay signed in until you close the tab.
- The addresses of videos and thumbnails carry your access token, because a browser can't send it for a video in any other way. Keep that in mind when you share your proxy's logs.
