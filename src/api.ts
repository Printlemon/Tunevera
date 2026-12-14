import { useEffect, useState } from 'react';
import type { Artist, Chip, Collection, Item, Lyrics, Mood, NextResult, Section } from './types';

const BASE = import.meta.env.VITE_API_BASE || '';

async function get<T>(path: string, params?: Record<string, string | number | undefined>): Promise<T> {
  const u = new URL(BASE + path, location.origin);
  for (const [k, v] of Object.entries(params || {})) if (v !== undefined && v !== '') u.searchParams.set(k, String(v));
  const r = await fetch(u);
  const j = await r.json();
  if (!r.ok) throw new Error(j?.error || r.statusText);
  return j as T;
}

export const api = {
  home: (params?: string) => get<{ chips: Chip[]; sections: Section[]; continuation?: string }>('/api/home', { params }),
  homeMore: (continuation: string) => get<{ sections: Section[]; continuation?: string }>('/api/home', { continuation }),
  explore: () => get<{ sections: Section[] }>('/api/explore'),
  moods: () => get<{ groups: { title: string; items: Mood[] }[] }>('/api/moods'),
  mood: (browseId: string, params: string) => get<{ title: string; sections: Section[] }>('/api/mood', { browseId, params }),
  search: (q: string, filter?: string) =>
    get<{ top?: Item & { mixPlaylistId?: string }; items: Item[]; continuation?: string }>('/api/search', { q, filter }),
  searchMore: (continuation: string) => get<{ items: Item[]; continuation?: string }>('/api/search', { continuation }),
  suggest: (q: string) => get<{ queries: string[]; items: Item[] }>('/api/suggest', { q }),
  album: (id: string) => get<Collection>(`/api/album/${encodeURIComponent(id)}`),
  playlist: (id: string) => get<Collection>(`/api/playlist/${encodeURIComponent(id)}`),
  playlistMore: (id: string, continuation: string) =>
    get<{ tracks: Item[]; continuation?: string }>(`/api/playlist/${encodeURIComponent(id)}`, { continuation }),
  artist: (id: string) => get<Artist>(`/api/artist/${encodeURIComponent(id)}`),
  browse: (id: string, params?: string) => get<{ title: string; items: Item[] }>(`/api/browse/${encodeURIComponent(id)}`, { params }),
  next: (o: { videoId?: string; playlistId?: string; params?: string }) => get<NextResult>('/api/next', o),
  nextMore: (playlistId: string, continuation: string) => get<NextResult>('/api/next', { playlistId, continuation }),
  lyrics: (id: string, title: string, artist: string, duration?: number) =>
    get<Lyrics | null>(`/api/lyrics/${id}`, { title, artist, duration }),
  related: (id: string) => get<Section[]>(`/api/related/${id}`),
};

/** Minimal data-fetching hook with cancellation */
export function useApi<T>(fn: () => Promise<T>, deps: unknown[]) {
  const [state, setState] = useState<{ data?: T; error?: string; loading: boolean }>({ loading: true });
  useEffect(() => {
    let alive = true;
    setState((s) => ({ data: s.data, loading: true }));
    fn()
      .then((data) => alive && setState({ data, loading: false }))
      .catch((e) => alive && setState({ error: String(e.message || e), loading: false }));
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps);
  return state;
}
