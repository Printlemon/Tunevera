import { create } from 'zustand';
import { persist } from 'zustand/middleware';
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
  accent: string;
  dynamicColor: boolean;
  openMenu: (item: Item, e: { clientX: number; clientY: number }, playlistCtx?: { id: string; index: number }) => void;
  closeMenu: () => void;
  setAddToPlaylist: (i: Item[] | null) => void;
  setVideoRect: (r: Rect | null) => void;
  setAccent: (c: string) => void;
  setDynamicColor: (v: boolean) => void;
}

export const useUi = create<UiState>()(
  persist(
    (set) => ({
      menu: null,
      addToPlaylist: null,
      videoRect: null,
      accent: '#a78bfa',
      dynamicColor: true,
      openMenu: (item, e, playlistCtx) => set({ menu: { item, x: e.clientX, y: e.clientY, playlistCtx } }),
      closeMenu: () => set({ menu: null }),
      setAddToPlaylist: (i) => set({ addToPlaylist: i, menu: null }),
      setVideoRect: (r) => set({ videoRect: r }),
      setAccent: (c) => set({ accent: c }),
      setDynamicColor: (v) => set({ dynamicColor: v }),
    }),
    { name: 'tunevera-ui', partialize: (s) => ({ dynamicColor: s.dynamicColor }) },
  ),
);
