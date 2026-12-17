# Tunevera

A free, web-based music player for **YouTube Music**, with its own interface, in the spirit of SimpMusic and Metrolist. It needs no API keys, and accounts are optional.

![stack](https://img.shields.io/badge/React-19-61dafb) ![stack](https://img.shields.io/badge/Node-22-339933) ![license](https://img.shields.io/badge/license-AGPL--3.0-blue)

## Features

- **Home, Explore, Moods & genres**: the YouTube Music feeds, shown as clean shelves and carousels
- **Search** with live suggestions, recent searches, a top result and filters for songs, videos, albums, artists, playlists and podcasts
- **Album, playlist and artist pages** with Play, Shuffle, Radio and Save buttons
- **Full player**: queue with drag-and-drop reorder, shuffle, repeat one or all, and endless autoplay radio
- **Now Playing screen**: big artwork, a video mode, a sleep timer and *Up next*, *Lyrics* and *Related* (a side panel on wide screens, a swipe-down sheet on phones)
- **Crossfade**: off, a smooth crossfade, or a *DJ mix* where the next song comes in underneath before the current one drops out. Length 2–14 s. (Not on iPhone and iPad, where Safari can't run two players at once.)
- **Time-synced lyrics from five free sources**, no keys needed: [LRCLIB](https://lrclib.net), KuGou and NetEase (synced), plus YouTube Music and [lyrics.ovh](https://lyrics.ovh) (plain text). *Automatic* asks the synced sources at the same time and uses the first good match; you can also pick a source in Settings or from the lyrics view. Tap a line to seek.
- **Library**: liked songs, your own playlists, saved albums and artists, and history. Stored in your browser, with JSON export and import.
- **Optional accounts** that keep the library the same on every device (see below)
- **Background playback**: if the browser pauses the music when you lock the screen or switch apps, Tunevera starts it again (Android and desktop; iPhone stops YouTube's player when locked)
- **Settings**: dark, light or automatic theme; *Liquid glass* (see-through, refracting controls that take their colour from the artwork); colour from artwork; crossfade; lyrics source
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
Browser (React UI) ──/api──▶ Node server ──▶ music.youtube.com/youtubei/v1   (catalogue, search, queues)
        │                          │      ├──▶ LRCLIB · KuGou · NetEase · lyrics.ovh   (lyrics)
        │                          │      └──▶ Upstash Redis or ./data             (accounts, optional)
        └── official YouTube IFrame players (hidden, two for crossfade) ── play the audio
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

Optional environment variables: `PORT`, `YT_LOCATION` (region, default `US`), `YT_LANG` (default `en`) and `DATA_DIR` (where accounts are kept when there is no Redis, default `./data`).

### Deploying

**Vercel:** import the repository at vercel.com/new and click Deploy. No settings or keys are needed; `vercel.json` already sets everything up (the UI is served as a static site and `/api/*` runs as a serverless function from `api/index.ts`).

**Any Node host** (Render, Railway, Fly.io, a VPS and so on): use `npm install && npm run build` to build and `npm start` to run.

### Accounts (optional)

Without accounts everything still works; the library just stays in one browser.

- **On Vercel**, accounts need a small database, because serverless functions have no lasting disk. In your project on vercel.com, open **Storage → Create Database → Upstash (Redis)**, pick the free plan and connect it to the project. Vercel adds the `KV_REST_API_URL` and `KV_REST_API_TOKEN` variables for you (`UPSTASH_REDIS_REST_URL` / `_TOKEN` work too). **Redeploy**, and *Settings → Account* lets people sign up.
- **On your own computer or server**, accounts work out of the box: they are saved in `data/tunevera-db.json` (or under `DATA_DIR`).

Passwords are hashed with scrypt. Sessions use an HttpOnly cookie, sign-up and sign-in are rate limited, and the API only accepts JSON from the app's own origin. Signing in on a new device merges both libraries; after that, the most recent change wins.

> **Note on cloud hosting:** YouTube restricts traffic from many datacenter IP ranges. From those networks YouTube Music may return a reduced catalogue (for example, no "Songs" results), and the embedded player may show *"Video unavailable"*. On a normal home or mobile connection everything works. If your host is affected, run the server on a home machine or a residential network.

## Android app

`android/` holds a small Android app (Java, no extra frameworks) that opens the Tunevera website and adds what a website can't do:

- **Background play.** Music keeps going with the screen off or in another app. A media notification and the lock screen show the song with previous, play/pause, next and a seek bar; headphone buttons work, unplugging headphones pauses, and calls pause and resume it.
- **Music on the phone.** *Library → On this device* lists the songs stored on the phone and plays them in the same queue and player. Tunevera also shows up under "Open with" for audio files.

The app loads the deployed site (`SITE_URL` in `android/app/build.gradle`), so website updates reach it without a new APK. It isn't meant for Google Play: YouTube's rules for its embedded player don't allow background play, and this can stop working if YouTube changes the player.

To build it you need JDK 17+ and the Android SDK (platform 36):

```bash
cd android
echo "sdk.dir=/path/to/Android/sdk" > local.properties
./gradlew assembleRelease     # app/build/outputs/apk/release/
```

Release builds are signed with the key named in `android/keystore.properties` (`storeFile`, `storePassword`, `keyAlias`, `keyPassword`), which is kept out of git. Android only installs an update over an existing install when it's signed with the same key, so keep that file and the keystore safe.

## Project structure

```
api/
  index.ts      Vercel serverless entry (wraps server/app.ts)
server/
  app.ts        Express routes (/api/*)
  index.ts      Standalone server: routes + static hosting of dist/
  yt.ts         InnerTube client, endpoints (home, search, album, artist, next…) + caching
  parse.ts      Normalisers: raw YouTube Music JSON → Item / Section objects
  lyrics.ts     Lyrics providers, title clean-up and matching
  account.ts    Sign-up, sign-in, sessions and library sync (/api/account/*)
  store.ts      Storage for accounts: Upstash Redis or a local JSON file
src/
  components/   YouTubeEngine (two-deck playback + crossfade), DeviceEngine (phone files), Player (bar + Now Playing), cards, rows, menus
  pages/        Home, Search, Explore/Moods, Album/Playlist, Artist, Library, Settings, Device
  store/        zustand stores: player (queue logic), library, settings, account (sync), ui, dialogs, toasts
  glass.ts      Liquid glass: the sliding selection pill, press lens and refraction
  native.ts     Bridge to the Android app (notification state, phone files)
android/        The Android app: WebView, playback service, phone files
```

## Credits

- Design rules adapted from [unslop](https://github.com/heydamir/unslop) by Damir Sokolovsky ([@heydamir](https://github.com/heydamir)), CC BY 4.0, and from Emil Kowalski's [interface skills](https://github.com/emilkowalski/skill).
- Lyrics: [LRCLIB](https://lrclib.net), KuGou, NetEase, [lyrics.ovh](https://lyrics.ovh) and YouTube Music.

## Disclaimer

Tunevera is an independent project and is not affiliated with or endorsed by YouTube or Google. All content is streamed from YouTube through its official embedded player and belongs to its owners.
