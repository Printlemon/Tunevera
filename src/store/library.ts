import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import type { Item } from '../types';

export interface LocalPlaylist {
  id: string;
  name: string;
  tracks: Item[];
  createdAt: number;
}

interface LibraryState {
  liked: Item[];
  history: Item[];
  playlists: LocalPlaylist[];
  saved: Item[]; // saved albums / playlists / artists (by reference)
  searches: string[];
  toggleLike: (t: Item) => void;
  isLiked: (id: string) => boolean;
  addHistory: (t: Item) => void;
  clearHistory: () => void;
  createPlaylist: (name: string, tracks?: Item[]) => string;
  renamePlaylist: (id: string, name: string) => void;
  deletePlaylist: (id: string) => void;
  addToPlaylist: (id: string, tracks: Item[]) => void;
  removeFromPlaylist: (id: string, index: number) => void;
  toggleSaved: (i: Item) => void;
  isSaved: (id: string) => boolean;
  addSearch: (q: string) => void;
  removeSearch: (q: string) => void;
  importData: (json: string) => void;
  exportData: () => string;
}

const slim = (t: Item): Item => ({
  type: t.type,
  id: t.id,
  title: t.title,
  subtitle: t.subtitle,
  artists: t.artists,
  album: t.album,
  duration: t.duration,
  thumbnail: t.thumbnail,
  explicit: t.explicit,
  playlistId: t.playlistId,
});

export const useLibrary = create<LibraryState>()(
  persist(
    (set, get) => ({
      liked: [],
      history: [],
      playlists: [],
      saved: [],
      searches: [],
      toggleLike: (t) =>
        set((s) => ({
          liked: s.liked.some((x) => x.id === t.id) ? s.liked.filter((x) => x.id !== t.id) : [slim(t), ...s.liked],
        })),
      isLiked: (id) => get().liked.some((x) => x.id === id),
      addHistory: (t) => set((s) => ({ history: [slim(t), ...s.history.filter((x) => x.id !== t.id)].slice(0, 300) })),
      clearHistory: () => set({ history: [] }),
      createPlaylist: (name, tracks = []) => {
        const id = 'lp_' + Math.random().toString(36).slice(2, 10);
        set((s) => ({ playlists: [{ id, name, tracks: tracks.map(slim), createdAt: Date.now() }, ...s.playlists] }));
        return id;
      },
      renamePlaylist: (id, name) => set((s) => ({ playlists: s.playlists.map((p) => (p.id === id ? { ...p, name } : p)) })),
      deletePlaylist: (id) => set((s) => ({ playlists: s.playlists.filter((p) => p.id !== id) })),
      addToPlaylist: (id, tracks) =>
        set((s) => ({
          playlists: s.playlists.map((p) =>
            p.id === id
              ? { ...p, tracks: [...p.tracks, ...tracks.filter((t) => !p.tracks.some((x) => x.id === t.id)).map(slim)] }
              : p,
          ),
        })),
      removeFromPlaylist: (id, index) =>
        set((s) => ({
          playlists: s.playlists.map((p) => (p.id === id ? { ...p, tracks: p.tracks.filter((_, i) => i !== index) } : p)),
        })),
      toggleSaved: (i) =>
        set((s) => ({ saved: s.saved.some((x) => x.id === i.id) ? s.saved.filter((x) => x.id !== i.id) : [slim(i), ...s.saved] })),
      isSaved: (id) => get().saved.some((x) => x.id === id),
      addSearch: (q) => set((s) => ({ searches: [q, ...s.searches.filter((x) => x !== q)].slice(0, 20) })),
      removeSearch: (q) => set((s) => ({ searches: s.searches.filter((x) => x !== q) })),
      exportData: () => {
        const { liked, playlists, saved, history } = get();
        return JSON.stringify({ app: 'tunevera', version: 1, liked, playlists, saved, history }, null, 2);
      },
      importData: (json) => {
        const d = JSON.parse(json);
        if (d?.app !== 'tunevera') throw new Error('Not a Tunevera backup');
        set((s) => ({
          liked: [...(d.liked || []), ...s.liked.filter((x) => !(d.liked || []).some((y: Item) => y.id === x.id))],
          playlists: [...(d.playlists || []), ...s.playlists.filter((x) => !(d.playlists || []).some((y: LocalPlaylist) => y.id === x.id))],
          saved: [...(d.saved || []), ...s.saved.filter((x) => !(d.saved || []).some((y: Item) => y.id === x.id))],
          history: d.history || s.history,
        }));
      },
    }),
    { name: 'tunevera-library' },
  ),
);
