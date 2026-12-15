import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { usePlayer } from './store/player';
import { isPlayable, type Item } from './types';

/** Hue and saturation of an artwork's most colourful area (images must be CORS-enabled) */
export interface Hue {
  h: number;
  s: number;
}
const hueCache = new Map<string, Hue | null>();
export function useArtworkHue(url?: string): Hue | null {
  const [c, setC] = useState<Hue | null>(() => (url && hueCache.get(url)) || null);
  useEffect(() => {
    if (!url) return setC(null);
    if (hueCache.has(url)) return setC(hueCache.get(url)!);
    let alive = true;
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      let out: Hue | null = null;
      try {
        const cv = document.createElement('canvas');
        cv.width = cv.height = 24;
        const ctx = cv.getContext('2d', { willReadFrequently: true })!;
        ctx.drawImage(img, 0, 0, 24, 24);
        const d = ctx.getImageData(0, 0, 24, 24).data;
        // weight pixels by saturation so greys and blacks don't win
        let r = 0, g = 0, b = 0, w = 0;
        for (let i = 0; i < d.length; i += 4) {
          const mx = Math.max(d[i], d[i + 1], d[i + 2]);
          const mn = Math.min(d[i], d[i + 1], d[i + 2]);
          const sat = mx ? (mx - mn) / mx : 0;
          const wt = 0.05 + sat * sat * (mx > 40 ? 1 : 0.2);
          r += d[i] * wt; g += d[i + 1] * wt; b += d[i + 2] * wt; w += wt;
        }
        out = toHue(r / w / 255, g / w / 255, b / w / 255);
      } catch {
        out = null;
      }
      hueCache.set(url, out);
      if (alive) setC(out);
    };
    img.onerror = () => alive && setC(null);
    img.src = url;
    return () => {
      alive = false;
    };
  }, [url]);
  return c;
}

function toHue(r: number, g: number, b: number): Hue | null {
  const mx = Math.max(r, g, b), mn = Math.min(r, g, b);
  const dlt = mx - mn;
  if (dlt < 0.06) return null; // essentially grey: keep the default accent
  const l = (mx + mn) / 2;
  const s = dlt / (1 - Math.abs(2 * l - 1));
  let h = mx === r ? ((g - b) / dlt) % 6 : mx === g ? (b - r) / dlt + 2 : (r - g) / dlt + 4;
  h *= 60;
  if (h < 0) h += 360;
  return { h: Math.round(h), s };
}

/** An accent that reads well on the current theme */
export function accentFor(hue: Hue | null, theme: 'dark' | 'light'): string {
  if (!hue) return theme === 'dark' ? 'hsl(36 58% 66%)' : 'hsl(30 72% 36%)';
  const s = Math.round(Math.min(0.72, Math.max(0.38, hue.s)) * 100);
  // yellows and greens look brighter than blues at the same lightness
  const yellowish = hue.h > 40 && hue.h < 170;
  return theme === 'dark' ? `hsl(${hue.h} ${s}% ${yellowish ? 60 : 68}%)` : `hsl(${hue.h} ${s}% ${yellowish ? 30 : 40}%)`;
}

/** What to do when an item (card / row) is clicked */
export function useOpenItem() {
  const nav = useNavigate();
  const playTrack = usePlayer((s) => s.playTrack);
  return (item: Item, list?: Item[]) => {
    if (isPlayable(item)) {
      if (list && list.length > 1) {
        const tracks = list.filter(isPlayable);
        usePlayer.getState().playList(tracks, tracks.findIndex((t) => t.id === item.id));
      } else playTrack(item);
      return;
    }
    nav(linkFor(item));
  };
}

export function linkFor(item: Item): string {
  switch (item.type) {
    case 'album':
    case 'podcast':
      return `/album/${item.id}`;
    case 'artist':
    case 'profile':
      return `/artist/${item.id}`;
    case 'playlist':
      return `/playlist/${item.id.replace(/^VL/, '')}`;
    default:
      return `/browse/${item.id}`;
  }
}

export function useMediaQuery(q: string) {
  const [m, setM] = useState(() => matchMedia(q).matches);
  useEffect(() => {
    const mq = matchMedia(q);
    const fn = () => setM(mq.matches);
    mq.addEventListener('change', fn);
    return () => mq.removeEventListener('change', fn);
  }, [q]);
  return m;
}
