import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import { api } from '../api';
import { isPlayable, type Item } from '../types';
import { toast } from './toast';

export type Repeat = 'off' | 'all' | 'one';

/** Implemented by the playback engine (YouTube iframe) */
export interface Engine {
  seek(t: number): void;
}
let engine: Engine | null = null;
export const registerEngine = (e: Engine | null) => (engine = e);

interface PlayerState {
  queue: Item[];
  index: number;
  playing: boolean;
  buffering: boolean;
  time: number;
  duration: number;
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
  _progress: (time: number, duration: number) => void;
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
      time: 0,
      duration: 0,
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
        set({ queue: [t], index: 0, playing: true, time: 0, radio: null, nonce: get().nonce + 1 });
        if (opts.radio !== false) {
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
          time: 0,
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
            time: 0,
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
        set({ index: i, playing: true, time: 0, nonce: get().nonce + 1 });
        get()._ensureMore();
      },

      next: (auto = false) => {
        const { index, queue, repeat, sleepAt } = get();
        if (auto && sleepAt === -1) {
          set({ playing: false, sleepAt: null });
          return toast('Sleep timer: paused');
        }
        if (auto && repeat === 'one') return set({ time: 0, nonce: get().nonce + 1, playing: true });
        if (index + 1 < queue.length) {
          set({ index: index + 1, time: 0, playing: true, nonce: get().nonce + 1 });
        } else if (repeat === 'all' && queue.length) {
          set({ index: 0, time: 0, playing: true, nonce: get().nonce + 1 });
        } else if (auto) {
          set({ playing: false });
        }
        get()._ensureMore();
      },

      prev: () => {
        const { time, index } = get();
        if (time > 4 || index === 0) {
          get().seek(0);
          return;
        }
        set({ index: index - 1, time: 0, playing: true, nonce: get().nonce + 1 });
      },

      toggle: () => {
        if (!get().queue.length) return;
        set({ playing: !get().playing });
      },
      setPlaying: (p) => set({ playing: p }),
      seek: (t) => {
        set({ time: t });
        engine?.seek(t);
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
        set({ time, duration: duration || get().duration });
      },

      _ensureMore: async () => {
        const { queue, index, radio, autoplay } = get();
        if (loadingMore || queue.length - index > 3 || !autoplay) return;
        loadingMore = true;
        try {
          let r;
          if (radio?.continuation) r = await api.nextMore(radio.playlistId, radio.continuation);
          else if (radio && !radio.continuation && queue.length - index <= 1) {
            r = await api.next({ playlistId: radio.playlistId });
          } else {
            const last = queue[queue.length - 1];
            if (!last) return;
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
      partialize: (s) => ({
        queue: s.queue.slice(0, 500),
        index: s.index,
        time: s.time,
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
