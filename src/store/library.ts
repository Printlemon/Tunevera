import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import type { Item } from '../types';
import { useYtAccount } from './ytaccount';

export interface LocalPlaylist {
  id: string;
  name: string;
  tracks: Item[];
  createdAt: number;
}

/** The part of the library that is backed up and synced */
export interface LibraryData {
  liked: Item[];
  history: Item[];
  playlists: LocalPlaylist[];
  saved: Item[];
  searches: string[];
}

interface LibraryState {
  /** When the synced data last changed (ms) */
  updatedAt: number;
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
  snapshot: () => LibraryData;
  /** Replace everything with data from another device */
  replace: (d: Partial<LibraryData>, updatedAt: number) => void;
  /** Combine with data from another device, keeping both */
  merge: (d: Partial<LibraryData>) => void;
}

const byId = <T extends { id: string }>(a: T[] = [], b: T[] = []) => {
  const seen = new Set(a.map((x) => x.id));
  return [...a, ...b.filter((x) => !seen.has(x.id))];
};

export function mergeLibraries(a: Partial<LibraryData>, b: Partial<LibraryData>): LibraryData {
  const playlists = byId(a.playlists, b.playlists).map((p) => {
    const other = (b.playlists || []).find((x) => x.id === p.id);
    return other && other !== p ? { ...p, tracks: byId(p.tracks, other.tracks) } : p;
  });
  return {
    liked: byId(a.liked, b.liked),
    saved: byId(a.saved, b.saved),
    playlists,
    history: byId(a.history, b.history).slice(0, 300),
    searches: [...new Set([...(a.searches || []), ...(b.searches || [])])].slice(0, 20),
  };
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
      updatedAt: 0,
      liked: [],
      history: [],
      playlists: [],
      saved: [],
      searches: [],
      toggleLike: (t) => {
        const was = get().liked.some((x) => x.id === t.id);
        set((s) => ({ liked: was ? s.liked.filter((x) => x.id !== t.id) : [slim(t), ...s.liked] }));
        // signed in with YouTube Music: the like is saved on the account too
        if (t.type === 'song' || t.type === 'video') useYtAccount.getState().rate(t.id, !was);
      },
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
        if (d?.app !== 'tunevera') throw new Error('This file is not a Tunevera backup');
        get().merge(d);
      },
      snapshot: () => {
        const { liked, history, playlists, saved, searches } = get();
        return { liked, history, playlists, saved, searches };
      },
      replace: (d, updatedAt) =>
        set({
          liked: d.liked || [],
          history: d.history || [],
          playlists: d.playlists || [],
          saved: d.saved || [],
          searches: d.searches || [],
          updatedAt,
        }),
      merge: (d) => set(mergeLibraries(get().snapshot(), d)),
    }),
    { name: 'tunevera-library' },
  ),
);
