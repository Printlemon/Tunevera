import { create } from 'zustand';
import { persist } from 'zustand/middleware';

export type Theme = 'system' | 'dark' | 'light';
export type Crossfade = 'off' | 'classic' | 'dj';
export type LyricsProvider = 'auto' | 'lrclib' | 'kugou' | 'netease' | 'youtube' | 'lyricsovh';

/** Apple devices (iPhone, iPad, Mac) get liquid glass by default, everything else doesn't */
export const isApple = typeof navigator !== 'undefined' && /iPhone|iPad|iPod|Macintosh|Mac OS X/.test(navigator.userAgent);

export interface Settings {
  theme: Theme;
  glass: boolean;
  /** true once the glass switch was used; until then glass follows the device */
  glassChosen: boolean;
  artworkColor: boolean;
  crossfade: Crossfade;
  crossfadeSec: number;
  lyricsProvider: LyricsProvider;
  /** Start the player again when the browser pauses it because the screen locked */
  background: boolean;
}

interface SettingsState extends Settings {
  set: (patch: Partial<Settings>) => void;
}

export const useSettings = create<SettingsState>()(
  persist(
    (set) => ({
      theme: 'system',
      glass: isApple,
      glassChosen: false,
      artworkColor: true,
      crossfade: 'off',
      crossfadeSec: 6,
      lyricsProvider: 'auto',
      background: true,
      set: (patch) => set(patch),
    }),
    {
      name: 'tunevera-settings',
      version: 2,
      // v1 had glass on for everyone; start again from the device default
      migrate: (old) => ({ ...(old as Settings), glass: isApple, glassChosen: false }),
    },
  ),
);

export const isIOS =
  typeof navigator !== 'undefined' &&
  (/iP(hone|ad|od)/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1));

/**
 * iPhone and iPad ignore volume changes from web pages (volume is hardware-only there),
 * so two songs can't be faded into each other.
 */
export const crossfadeSupported =
  typeof navigator !== 'undefined' &&
  !(/iP(hone|ad|od)/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1));

export const LYRICS_PROVIDERS: { id: LyricsProvider; name: string; note: string }[] = [
  { id: 'auto', name: 'Automatic', note: 'Tries every source and picks timed lyrics first' },
  { id: 'lrclib', name: 'LRCLIB', note: 'Open lyrics database, timed' },
  { id: 'kugou', name: 'KuGou', note: 'Large catalogue, timed' },
  { id: 'netease', name: 'NetEase', note: 'Strong on Asian music, timed' },
  { id: 'youtube', name: 'YouTube Music', note: 'The lyrics tab, plain text' },
  { id: 'lyricsovh', name: 'lyrics.ovh', note: 'Open API, plain text' },
];
