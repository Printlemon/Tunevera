# Tunevera

A free, web-based music player for **YouTube Music**, with its own interface, in the spirit of SimpMusic and Metrolist. It needs no API keys and no accounts.

![stack](https://img.shields.io/badge/React-19-61dafb) ![stack](https://img.shields.io/badge/Node-22-339933) ![license](https://img.shields.io/badge/license-AGPL--3.0-blue)

## Features

- **Home, Explore, Moods & genres**: the YouTube Music feeds, shown as clean shelves and carousels
- **Search** with live suggestions, recent searches, a top result and filters for songs, videos, albums, artists, playlists and podcasts
- **Album, playlist and artist pages** with Play, Shuffle, Radio and Save buttons
- **Full player**: queue with drag-and-drop reorder, shuffle, repeat one or all, and endless autoplay radio
- **Now Playing screen**: blurred artwork background, a video mode, a sleep timer and tabs for *Up next*, *Lyrics* and *Related*
- **Time-synced lyrics** from [LRCLIB](https://lrclib.net) (free and keyless) that scroll along with the song; tap a line to seek. YouTube Music's own lyrics are the fallback.
- **Library** (stored in your browser): liked songs, your own playlists, saved albums and artists, and history. You can export and import it as a JSON backup.
- **Dynamic accent colour** taken from the current artwork
- Lock-screen and media-key controls (Media Session), keyboard shortcuts, a responsive mobile layout and an installable PWA

### Keyboard shortcuts

| Key | Action | Key | Action |
| --- | --- | --- | --- |
| `Space` / `K` | Play / pause | `N` / `P` | Next / previous |
| `←` / `→` | Seek ±5 s (Shift: ±30 s) | `↑` / `↓` | Volume |
| `S` | Shuffle | `R` | Repeat mode |
| `L` | Like | `M` | Mute |
| `F` | Open / close Now Playing | `/` | Focus search |

## How it works

```
Browser (React UI) ──/api──▶ Node server ──▶ music.youtube.com/youtubei/v1  (catalogue, search, queues)
        │                                 └──▶ lrclib.net                    (synced lyrics)
        └── official YouTube IFrame player (hidden) ── plays the audio
```

- **Data**: a small Node/Express server talks to YouTube Music's internal "InnerTube" API, the same API SimpMusic and Metrolist use. It turns the raw responses into simple JSON (`server/parse.ts`). The server is needed because browsers block direct calls to YouTube (CORS).
- **Playback**: audio comes from the **official YouTube embedded player**, kept out of sight and driven by Tunevera's own controls. The app doesn't extract or download any streams, so it doesn't break when YouTube changes its stream protection. Turn on *video mode* in Now Playing to see the player.

## Getting started

Requires Node.js 20 or newer.

```bash
npm install
npm run dev        # UI on http://localhost:5173 (API on :3001)
```

Production:

```bash
npm run build      # builds the UI into dist/
npm start          # serves the UI + API on http://localhost:3001 (PORT to change)
```

Optional environment variables: `PORT`, `YT_LOCATION` (region, default `US`) and `YT_LANG` (default `en`).

### Deploying

**Vercel:** import the repository at vercel.com/new and click Deploy. No settings or keys are needed; `vercel.json` already sets everything up (the UI is served as a static site and `/api/*` runs as a serverless function from `api/index.ts`).

**Any Node host** (Render, Railway, Fly.io, a VPS and so on): use `npm install && npm run build` to build and `npm start` to run.

> **Note on cloud hosting:** YouTube restricts traffic from many datacenter IP ranges. From those networks YouTube Music may return a reduced catalogue (for example, no "Songs" results), and the embedded player may show *"Video unavailable"*. On a normal home or mobile connection everything works. If your host is affected, run the server on a home machine or a residential network.

## Project structure

```
api/
  index.ts      Vercel serverless entry (wraps server/app.ts)
server/
  app.ts        Express routes (/api/*)
  index.ts      Standalone server: routes + static hosting of dist/
  yt.ts         InnerTube client, endpoints (home, search, album, artist, next, lyrics…) + caching
  parse.ts      Normalisers: raw YouTube Music JSON → Item / Section objects
src/
  components/   YouTubeEngine (playback), Player (bar + Now Playing), cards, rows, menus
  pages/        Home, Search, Explore/Moods, Album/Playlist, Artist, Library
  store/        zustand stores: player (queue logic), library (persisted), ui, toasts
```

## Disclaimer

Tunevera is an independent project and is not affiliated with or endorsed by YouTube or Google. All content is streamed from YouTube through its official embedded player and belongs to its owners.
