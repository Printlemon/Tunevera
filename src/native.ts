import { create } from 'zustand';
import { useClock, usePlayer } from './store/player';
import { toast } from './store/toast';
import { useUi } from './store/ui';
import { display, fmtTime, hiRes, parseDuration, type Item } from './types';

/*
 * Bridge to the Android app. Inside the app, the page gets a `TuneveraApp` object (only on
 * Tunevera's own origin, never inside the YouTube player). Through it the page tells the
 * phone what is playing, for the notification and lock screen, and asks for the music files
 * stored on the phone. The app answers by calling `window.__tvNative`.
 */

interface AppBridge {
  postMessage(message: string): void;
}

/** A song file on the phone, as the app lists it */
export interface DeviceFile {
  id: string;
  title: string;
  artist: string;
  album: string;
  albumId?: string;
  /** milliseconds */
  duration: number;
  /** set for a file opened from another app */
  src?: string;
  art?: string;
}

type NativeMsg =
  | { t: 'cmd'; a: 'play' | 'pause' | 'toggle' | 'next' | 'prev' | 'seek' | 'stop'; pos?: number }
  | { t: 'device:list'; ok: boolean; denied?: boolean; tracks?: DeviceFile[] }
  | { t: 'open'; file: DeviceFile };

declare global {
  interface Window {
    TuneveraApp?: AppBridge;
    __tvNative?: (m: NativeMsg) => void;
    __tvBack?: () => boolean;
  }
}

const bridge = typeof window !== 'undefined' ? window.TuneveraApp : undefined;
/** True inside the Android app */
export const inApp = !!bridge;
const send = (m: object) => {
  try {
    bridge?.postMessage(JSON.stringify(m));
  } catch {
    /* the app went away */
  }
};

const unknown = (s: string | undefined, fallback: string) => (!s || s === '<unknown>' ? fallback : s);

export function deviceItem(f: DeviceFile): Item {
  const artist = unknown(f.artist, 'Unknown artist');
  const album = unknown(f.album, '');
  return {
    type: 'song',
    id: `dev:${f.id}`,
    title: f.title || 'Untitled',
    subtitle: artist,
    artists: [{ name: artist }],
    album: album ? { name: album } : undefined,
    duration: f.duration ? fmtTime(f.duration / 1000) : undefined,
    thumbnail: f.art ?? (f.albumId ? `/__device/art/${f.albumId}` : ''),
    src: f.src ?? `/__device/audio/${f.id}`,
  };
}

// ------------------------------------------------------------------ phone library
type Status = 'idle' | 'loading' | 'ready' | 'denied';
export const useDevice = create<{ status: Status; tracks: Item[]; load: () => void }>()((set, get) => ({
  status: 'idle',
  tracks: [],
  load: () => {
    if (!inApp || get().status === 'loading') return;
    set({ status: 'loading' });
    send({ t: 'device:list' });
  },
}));

// ------------------------------------------------------------------ now playing → phone
let last = { id: '', playing: false, pos: 0, at: 0, dur: 0 };

function pushState() {
  const st = usePlayer.getState();
  const c = st.queue[st.index];
  if (!c) {
    last = { id: '', playing: false, pos: 0, at: 0, dur: 0 };
    return send({ t: 'state', active: false });
  }
  const d = display(c);
  const { time, duration } = useClock.getState();
  const dur = duration || parseDuration(c.duration);
  last = { id: c.id, playing: st.playing, pos: time, at: Date.now(), dur };
  send({
    t: 'state',
    active: true,
    id: c.id,
    title: d.title,
    artist: d.artist,
    album: c.album?.name ?? '',
    art: c.thumbnail ? new URL(hiRes(c.thumbnail, 544), location.href).href : '',
    playing: st.playing,
    pos: time,
    dur,
    hasNext: st.nextIndex() >= 0,
  });
}

function onNative(m: NativeMsg) {
  const p = usePlayer.getState();
  switch (m.t) {
    case 'cmd':
      if (m.a === 'play') p.setPlaying(true);
      else if (m.a === 'pause' || m.a === 'stop') p.setPlaying(false);
      else if (m.a === 'toggle') p.toggle();
      else if (m.a === 'next') p.next();
      else if (m.a === 'prev') p.prev();
      else if (m.a === 'seek' && m.pos != null) p.seek(m.pos);
      break;
    case 'device:list':
      if (!m.ok) useDevice.setState({ status: m.denied ? 'denied' : 'ready', tracks: [] });
      else useDevice.setState({ status: 'ready', tracks: (m.tracks ?? []).map(deviceItem) });
      break;
    case 'open':
      p.playTrack(deviceItem(m.file), { radio: false });
      p.setNowPlaying(true);
      break;
  }
}

export function initNative() {
  if (!inApp) return;
  window.__tvNative = (m) => {
    try {
      onNative(m);
    } catch (e) {
      toast('Something went wrong: ' + (e as Error).message);
    }
  };

  // the phone's back button closes what's open on top before leaving the page
  window.__tvBack = () => {
    const ui = useUi.getState();
    if (ui.menu || ui.addToPlaylist) {
      ui.closeMenu();
      ui.setAddToPlaylist(null);
      return true;
    }
    if (usePlayer.getState().nowPlayingOpen) {
      usePlayer.getState().setNowPlaying(false);
      return true;
    }
    return false;
  };

  usePlayer.subscribe((s, prev) => {
    if (s.queue[s.index]?.id !== prev.queue[prev.index]?.id || s.playing !== prev.playing || s.nonce !== prev.nonce) pushState();
  });
  // a seek, or the length becoming known, moves the lock-screen progress bar
  useClock.subscribe((c) => {
    const expected = last.pos + (last.playing ? (Date.now() - last.at) / 1000 : 0);
    if (Math.abs(c.time - expected) > 2 || (c.duration && Math.abs(c.duration - last.dur) > 1)) pushState();
  });

  // system bar colours follow the page's theme
  const meta = document.querySelector('meta[name="theme-color"]');
  const theme = () => send({ t: 'theme', color: meta?.getAttribute('content') ?? '#0f0f10', dark: document.documentElement.dataset.theme !== 'light' });
  if (meta) new MutationObserver(theme).observe(meta, { attributes: true, attributeFilter: ['content'] });
  theme();

  send({ t: 'ready' });
  pushState();
}
