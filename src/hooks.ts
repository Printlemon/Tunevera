import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { usePlayer } from './store/player';
import { isPlayable, type Item } from './types';

/** Dominant, readable accent color from an artwork URL (images must be CORS-enabled). */
const colorCache = new Map<string, string>();
export function useDominantColor(url?: string, fallback = '#a78bfa'): string {
  const [c, setC] = useState(() => (url && colorCache.get(url)) || fallback);
  useEffect(() => {
    if (!url) return setC(fallback);
    const hit = colorCache.get(url);
    if (hit) return setC(hit);
    let alive = true;
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      try {
        const cv = document.createElement('canvas');
        cv.width = cv.height = 24;
        const ctx = cv.getContext('2d', { willReadFrequently: true })!;
        ctx.drawImage(img, 0, 0, 24, 24);
        const d = ctx.getImageData(0, 0, 24, 24).data;
        // weight pixels by saturation so we don't just get grey/black
        let r = 0, g = 0, b = 0, w = 0;
        for (let i = 0; i < d.length; i += 4) {
          const mx = Math.max(d[i], d[i + 1], d[i + 2]);
          const mn = Math.min(d[i], d[i + 1], d[i + 2]);
          const sat = mx ? (mx - mn) / mx : 0;
          const lum = mx / 255;
          const wt = 0.05 + sat * sat * (lum > 0.15 ? 1 : 0.2);
          r += d[i] * wt; g += d[i + 1] * wt; b += d[i + 2] * wt; w += wt;
        }
        const col = boost(r / w, g / w, b / w);
        colorCache.set(url, col);
        if (alive) setC(col);
      } catch {
        if (alive) setC(fallback);
      }
    };
    img.onerror = () => alive && setC(fallback);
    img.src = url;
    return () => {
      alive = false;
    };
  }, [url]);
  return c;
}

/** Push the color into a pleasant, readable range on a dark background */
function boost(r: number, g: number, b: number): string {
  r /= 255; g /= 255; b /= 255;
  const mx = Math.max(r, g, b), mn = Math.min(r, g, b);
  let h = 0;
  const l0 = (mx + mn) / 2;
  const dlt = mx - mn;
  let s = dlt === 0 ? 0 : dlt / (1 - Math.abs(2 * l0 - 1));
  if (dlt) {
    if (mx === r) h = ((g - b) / dlt) % 6;
    else if (mx === g) h = (b - r) / dlt + 2;
    else h = (r - g) / dlt + 4;
    h *= 60;
    if (h < 0) h += 360;
  }
  s = Math.min(0.85, Math.max(s, dlt < 0.05 ? 0 : 0.45));
  const l = Math.min(0.72, Math.max(0.62, l0));
  return `hsl(${Math.round(h)} ${Math.round(s * 100)}% ${Math.round(l * 100)}%)`;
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
