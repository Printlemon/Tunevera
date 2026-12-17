import { create } from 'zustand';
import { createJSONStorage, persist, type StateStorage } from 'zustand/middleware';
import { api } from '../api';
import { isDevice, isPlayable, type Item } from '../types';
import { toast } from './toast';

export type Repeat = 'off' | 'all' | 'one';

/**
 * Playback position. Kept apart from the main player store because it changes four times a
 * second, and the main store is saved to localStorage on every change.
 */
export const useClock = create<{ time: number; duration: number }>()(() => ({ time: 0, duration: 0 }));

/** Last position of the current track, saved every few seconds so a reload resumes there */
const RESUME_KEY = 'tunevera-resume';
export function saveResume(id: string, time: number) {
  try {
    localStorage.setItem(RESUME_KEY, JSON.stringify({ id, time: Math.floor(time) }));
  } catch {
    /* storage full or blocked */
  }
}
export function readResume(id: string): number {
  try {
    const r = JSON.parse(localStorage.getItem(RESUME_KEY) || 'null');
    return r?.id === id ? Number(r.time) || 0 : 0;
  } catch {
    return 0;
  }
}

/** localStorage, but writes are coalesced so bursts of changes cost one write */
const pending = new Map<string, string>();
let flushTimer: ReturnType<typeof setTimeout> | null = null;
const flush = () => {
  flushTimer = null;
  for (const [k, v] of pending) {
    try {
      localStorage.setItem(k, v);
    } catch {
      /* ignore */
    }
  }
  pending.clear();
};
const lazyStorage: StateStorage = {
  getItem: (k) => localStorage.getItem(k),
  setItem: (k, v) => {
    pending.set(k, v);
    flushTimer ??= setTimeout(flush, 400);
  },
  removeItem: (k) => localStorage.removeItem(k),
};
if (typeof window !== 'undefined') addEventListener('pagehide', flush);

/** Implemented by the playback engines: the YouTube iframe, and the phone's own files */
export interface Engine {
  seek(t: number): void;
}
const engines: { yt: Engine | null; device: Engine | null } = { yt: null, device: null };
export const registerEngine = (e: Engine | null, kind: 'yt' | 'device' = 'yt') => (engines[kind] = e);

interface PlayerState {
  queue: Item[];
  index: number;
  playing: boolean;
  buffering: boolean;
  volume: number;
  muted: boolean;
  shuffle: boolean;
  repeat: Repeat;
  autoplay: boolean;
  radio: { playlistId: string; continuation?: string } | null;
  nowPlayingOpen: boolean;
  videoMode: boolean;
  sleepAt: number | null; // epoch ms, or -1 = end of track
  /** bumps each time the same track must restart (e.g. repeat one) */
  nonce: number;

  current: () => Item | undefined;
  playTrack: (t: Item, opts?: { radio?: boolean }) => void;
  playList: (tracks: Item[], start?: number, opts?: { shuffle?: boolean; radioId?: string }) => void;
  playRadio: (o: { videoId?: string; playlistId?: string; params?: string }) => Promise<void>;
  playNext: (t: Item | Item[]) => void;
  addToQueue: (t: Item | Item[]) => void;
  removeAt: (i: number) => void;
  move: (from: number, to: number) => void;
  jump: (i: number) => void;
  next: (auto?: boolean) => void;
  prev: () => void;
  toggle: () => void;
  setPlaying: (p: boolean) => void;
  seek: (t: number) => void;
  setVolume: (v: number) => void;
  toggleMute: () => void;
  toggleShuffle: () => void;
  cycleRepeat: () => void;
  setAutoplay: (v: boolean) => void;
  clearQueue: () => void;
  setNowPlaying: (v: boolean) => void;
  setVideoMode: (v: boolean) => void;
  setSleep: (minutes: number | 'track' | null) => void;
  /** Queue position that follows the current one, or -1 */
  nextIndex: () => number;
  _progress: (time: number, duration: number) => void;
  /** The engine has already started this queue position (crossfade): move there without reloading */
  _advance: (index: number) => void;
  _ensureMore: () => void;
}

const shuffled = <T,>(a: T[]) => {
  const r = a.slice();
  for (let i = r.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [r[i], r[j]] = [r[j], r[i]];
  }
  return r;
};
const arr = (t: Item | Item[]) => (Array.isArray(t) ? t : [t]).filter(isPlayable);

let loadingMore = false;

export const usePlayer = create<PlayerState>()(
  persist(
    (set, get) => ({
      queue: [],
      index: 0,
      playing: false,
      buffering: false,
      volume: 80,
      muted: false,
      shuffle: false,
      repeat: 'off',
      autoplay: true,
      radio: null,
      nowPlayingOpen: false,
      videoMode: false,
      sleepAt: null,
      nonce: 0,

      current: () => get().queue[get().index],

      playTrack: (t, opts = {}) => {
        set({ queue: [t], index: 0, playing: true, radio: null, nonce: get().nonce + 1 });
        if (opts.radio !== false && !isDevice(t)) {
          api
            .next({ videoId: t.id })
            .then((r) => {
              if (get().current()?.id !== t.id) return;
              const rest = r.tracks.filter((x) => x.id !== t.id);
              set((s) => ({
                queue: [...s.queue, ...rest.filter((x) => !s.queue.some((q) => q.id === x.id))],
                radio: r.playlistId ? { playlistId: r.playlistId, continuation: r.continuation } : null,
              }));
            })
            .catch(() => {});
        }
      },

      playList: (tracks, start = 0, opts = {}) => {
        let list = tracks.filter(isPlayable);
        if (!list.length) return toast('Nothing playable here');
        let index = Math.max(0, Math.min(start, list.length - 1));
        if (opts.shuffle) {
          list = shuffled(list);
          index = 0;
        }
        set({
          queue: list,
          index,
          playing: true,
         
          shuffle: !!opts.shuffle,
          radio: opts.radioId ? { playlistId: opts.radioId } : null,
          nonce: get().nonce + 1,
        });
      },

      playRadio: async (o) => {
        try {
          const r = await api.next(o);
          if (!r.tracks.length) return toast('Could not start radio');
          set({
            queue: r.tracks,
            index: 0,
            playing: true,
           
            shuffle: false,
            radio: r.playlistId ? { playlistId: r.playlistId, continuation: r.continuation } : null,
            nonce: get().nonce + 1,
          });
        } catch (e) {
          toast('Radio failed: ' + (e as Error).message);
        }
      },

      playNext: (t) => {
        const items = arr(t);
        if (!items.length) return;
        const { queue, index } = get();
        if (!queue.length) return get().playList(items);
        set({ queue: [...queue.slice(0, index + 1), ...items, ...queue.slice(index + 1)] });
        toast(items.length > 1 ? `${items.length} tracks will play next` : `“${items[0].title}” will play next`);
      },

      addToQueue: (t) => {
        const items = arr(t);
        if (!items.length) return;
        if (!get().queue.length) return get().playList(items);
        set((s) => ({ queue: [...s.queue, ...items] }));
        toast(items.length > 1 ? `Added ${items.length} tracks to queue` : `Added “${items[0].title}” to queue`);
      },

      removeAt: (i) => {
        const { queue, index } = get();
        if (i === index) return;
        set({ queue: queue.filter((_, j) => j !== i), index: i < index ? index - 1 : index });
      },

      move: (from, to) => {
        const { queue, index } = get();
        const q = queue.slice();
        const [x] = q.splice(from, 1);
        q.splice(to, 0, x);
        let ni = index;
        if (from === index) ni = to;
        else if (from < index && to >= index) ni--;
        else if (from > index && to <= index) ni++;
        set({ queue: q, index: ni });
      },

      jump: (i) => {
        if (i < 0 || i >= get().queue.length) return;
        set({ index: i, playing: true, nonce: get().nonce + 1 });
        get()._ensureMore();
      },

      next: (auto = false) => {
        const { index, queue, repeat, sleepAt } = get();
        if (auto && sleepAt === -1) {
          set({ playing: false, sleepAt: null });
          return toast('Sleep timer: paused');
        }
        if (auto && repeat === 'one') return set({ nonce: get().nonce + 1, playing: true });
        if (index + 1 < queue.length) {
          set({ index: index + 1, playing: true, nonce: get().nonce + 1 });
        } else if (repeat === 'all' && queue.length) {
          set({ index: 0, playing: true, nonce: get().nonce + 1 });
        } else if (auto) {
          set({ playing: false });
        }
        get()._ensureMore();
      },

      prev: () => {
        const { index } = get();
        if (useClock.getState().time > 4 || index === 0) {
          get().seek(0);
          return;
        }
        set({ index: index - 1, playing: true, nonce: get().nonce + 1 });
      },

      toggle: () => {
        if (!get().queue.length) return;
        set({ playing: !get().playing });
      },
      setPlaying: (p) => set({ playing: p }),
      seek: (t) => {
        useClock.setState({ time: t });
        engines[isDevice(get().current()) ? 'device' : 'yt']?.seek(t);
      },
      setVolume: (v) => set({ volume: Math.max(0, Math.min(100, v)), muted: false }),
      toggleMute: () => set({ muted: !get().muted }),
      toggleShuffle: () => {
        const { shuffle, queue, index } = get();
        if (!shuffle) {
          set({ shuffle: true, queue: [...queue.slice(0, index + 1), ...shuffled(queue.slice(index + 1))] });
        } else set({ shuffle: false });
      },
      cycleRepeat: () => set({ repeat: get().repeat === 'off' ? 'all' : get().repeat === 'all' ? 'one' : 'off' }),
      setAutoplay: (v) => set({ autoplay: v }),
      clearQueue: () => {
        const c = get().current();
        set({ queue: c ? [c] : [], index: 0, radio: null });
      },
      setNowPlaying: (v) => set({ nowPlayingOpen: v }),
      setVideoMode: (v) => set({ videoMode: v }),
      setSleep: (m) => {
        if (m === null) set({ sleepAt: null });
        else if (m === 'track') set({ sleepAt: -1 });
        else set({ sleepAt: Date.now() + m * 60_000 });
        toast(m === null ? 'Sleep timer off' : m === 'track' ? 'Will pause after this track' : `Sleep timer: ${m} min`);
      },

      _progress: (time, duration) => {
        const { sleepAt } = get();
        if (sleepAt && sleepAt > 0 && Date.now() >= sleepAt) {
          set({ playing: false, sleepAt: null });
          toast('Sleep timer: paused');
        }
        useClock.setState({ time, duration: duration || useClock.getState().duration });
      },

      nextIndex: () => {
        const { index, queue, repeat } = get();
        if (index + 1 < queue.length) return index + 1;
        if (repeat === 'all' && queue.length > 1) return 0;
        return -1;
      },

      _advance: (i) => {
        if (i < 0 || i >= get().queue.length) return;
        set({ index: i, playing: true });
        useClock.setState({ time: 0 });
        get()._ensureMore();
      },

      _ensureMore: async () => {
        const { queue, index, radio, autoplay } = get();
        if (loadingMore || queue.length - index > 3 || !autoplay) return;
        if (!radio && isDevice(queue[queue.length - 1])) return;
        loadingMore = true;
        try {
          let r;
          if (radio?.continuation) r = await api.nextMore(radio.playlistId, radio.continuation);
          else if (radio && !radio.continuation && queue.length - index <= 1) {
            r = await api.next({ playlistId: radio.playlistId });
          } else {
            const last = queue[queue.length - 1];
            // phone files have no YouTube radio to continue from
            if (!last || isDevice(last)) return;
            r = await api.next({ videoId: last.id });
          }
          set((s) => ({
            queue: [...s.queue, ...r.tracks.filter((x) => !s.queue.some((q) => q.id === x.id))],
            radio: r.playlistId ? { playlistId: r.playlistId, continuation: r.continuation } : s.radio,
          }));
        } catch {
          /* ignore */
        } finally {
          loadingMore = false;
        }
      },
    }),
    {
      name: 'tunevera-player',
      storage: createJSONStorage(() => lazyStorage),
      partialize: (s) => ({
        queue: s.queue.slice(0, 500),
        index: s.index,
        volume: s.volume,
        muted: s.muted,
        shuffle: s.shuffle,
        repeat: s.repeat,
        autoplay: s.autoplay,
        radio: s.radio,
      }),
    },
  ),
);
