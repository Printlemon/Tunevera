import { create } from 'zustand';
import type { Item } from '../types';

interface Rect {
  top: number;
  left: number;
  width: number;
  height: number;
}

interface UiState {
  /** Context menu for an item */
  menu: { item: Item; x: number; y: number; playlistCtx?: { id: string; index: number } } | null;
  addToPlaylist: Item[] | null;
  videoRect: Rect | null;
  openMenu: (item: Item, e: { clientX: number; clientY: number }, playlistCtx?: { id: string; index: number }) => void;
  closeMenu: () => void;
  setAddToPlaylist: (i: Item[] | null) => void;
  setVideoRect: (r: Rect | null) => void;
}

export const useUi = create<UiState>()((set) => ({
  menu: null,
  addToPlaylist: null,
  videoRect: null,
  openMenu: (item, e, playlistCtx) => set({ menu: { item, x: e.clientX, y: e.clientY, playlistCtx } }),
  closeMenu: () => set({ menu: null }),
  setAddToPlaylist: (i) => set({ addToPlaylist: i, menu: null }),
  setVideoRect: (r) => set({ videoRect: r }),
}));
