import { useEffect, useState } from 'react';
import type { Artist, Chip, Collection, Item, Lyrics, Mood, NextResult, Section } from './types';

const BASE = import.meta.env.VITE_API_BASE || '';

/** Changes whenever the YouTube Music sign-in changes, so the browser doesn't reuse
 *  responses cached for the previous account (or for no account). */
let authEpoch = Number(localStorage.getItem('tunevera-auth-epoch')) || 0;
export function bumpAuthEpoch() {
  authEpoch = Date.now();
  localStorage.setItem('tunevera-auth-epoch', String(authEpoch));
}

async function get<T>(path: string, params?: Record<string, string | number | undefined>): Promise<T> {
  const u = new URL(BASE + path, location.origin);
  if (authEpoch) u.searchParams.set('a', String(authEpoch));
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
  lyrics: (q: { id: string; title: string; artist: string; album?: string; duration?: number; provider?: string }) =>
    get<Lyrics>(`/api/lyrics/${encodeURIComponent(q.id)}`, {
      title: q.title,
      artist: q.artist,
      album: q.album,
      duration: q.duration,
      provider: q.provider === 'auto' ? undefined : q.provider,
    }),
  related: (id: string) => get<Section[]>(`/api/related/${id}`),
};

// ------------------------------------------------------------------ accounts

export interface AccountStatus {
  enabled: boolean;
  storage?: 'redis' | 'file';
  user: { username: string } | null;
  error?: string;
}

async function send<T>(method: 'POST' | 'PUT', path: string, body: unknown = {}): Promise<T> {
  const r = await fetch(BASE + path, {
    method,
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
    credentials: 'same-origin',
  });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j?.error || r.statusText);
  return j as T;
}

export const accountApi = {
  status: () => get<AccountStatus>('/api/account', { t: Date.now() }),
  signup: (username: string, password: string) =>
    send<{ user: { username: string } }>('POST', '/api/account/signup', { username, password }),
  login: (username: string, password: string) =>
    send<{ user: { username: string } }>('POST', '/api/account/login', { username, password }),
  logout: () => send('POST', '/api/account/logout'),
  remove: (password: string) => send('POST', '/api/account/delete', { password }),
  pull: () => get<{ data: unknown; updatedAt: number }>('/api/account/library', { t: Date.now() }),
  push: (data: unknown, updatedAt: number) => send<{ updatedAt: number }>('PUT', '/api/account/library', { data, updatedAt }),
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

// ------------------------------------------------------------------ YouTube Music sign-in

export interface YtProfile {
  name: string;
  handle: string;
  photo: string;
}

export interface YtStatus {
  signedIn: boolean;
  profile?: YtProfile | null;
  expired?: boolean;
  error?: string;
}

export const ytApi = {
  status: () => get<YtStatus>('/api/yt', { t: Date.now() }),
  login: (cookie: string, authUser: string) => send<YtStatus>('POST', '/api/yt/login', { cookie, authUser }),
  logout: () => send<YtStatus>('POST', '/api/yt/logout'),
  playlists: () => get<{ items: Item[] }>('/api/yt/playlists'),
  history: () => get<{ items: Item[] }>('/api/yt/history', { t: Math.floor(Date.now() / 60000) }),
  rate: (id: string, rating: 'like' | 'dislike' | 'none') => send<{ ok: true }>('POST', '/api/yt/rate', { id, rating }),
};
