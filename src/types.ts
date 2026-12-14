// Mirror of server/parse.ts + server/yt.ts output shapes
export type ItemType = 'song' | 'video' | 'album' | 'artist' | 'playlist' | 'podcast' | 'episode' | 'profile' | 'unknown';

export interface Ref {
  name: string;
  id?: string;
}

export interface Item {
  type: ItemType;
  id: string;
  playlistId?: string;
  title: string;
  subtitle: string;
  artists: Ref[];
  album?: Ref;
  duration?: string;
  thumbnail: string;
  explicit?: boolean;
}

export interface Section {
  title: string;
  subtitle?: string;
  items: Item[];
  layout: 'carousel' | 'list';
  moreId?: string;
}

export interface Collection {
  kind: 'album' | 'playlist';
  id: string;
  playlistId?: string;
  title: string;
  subtitle: string;
  secondSubtitle: string;
  description: string;
  artists: Ref[];
  thumbnail: string;
  tracks: Item[];
  continuation?: string;
  related: Section[];
}

export interface Artist {
  id: string;
  name: string;
  description: string;
  subscribers: string;
  thumbnail: string;
  shuffleId?: string;
  radioId?: string;
  sections: Section[];
}

export interface NextResult {
  tracks: Item[];
  playlistId?: string;
  lyricsId?: string;
  relatedId?: string;
  continuation?: string;
}

export interface Lyrics {
  source: string;
  plain?: string;
  synced?: { time: number; text: string }[];
}

export interface Chip {
  title: string;
  params: string;
}

export interface Mood {
  title: string;
  browseId: string;
  params: string;
  color: string;
}

export const isPlayable = (i: Item) => i.type === 'song' || i.type === 'video' || i.type === 'episode';

export const artistNames = (i: Pick<Item, 'artists' | 'subtitle'>) =>
  i.artists.length ? i.artists.map((a) => a.name).join(', ') : i.subtitle;

export function parseDuration(d?: string): number {
  if (!d) return 0;
  return d
    .split(':')
    .map(Number)
    .reduce((acc, n) => acc * 60 + n, 0);
}

export function fmtTime(sec: number): string {
  if (!isFinite(sec) || sec < 0) sec = 0;
  const h = Math.floor(sec / 3600);
  const m = Math.floor((sec % 3600) / 60);
  const s = Math.floor(sec % 60);
  return h ? `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}` : `${m}:${String(s).padStart(2, '0')}`;
}

/** Bigger artwork from a YouTube/Google image URL */
export function hiRes(url: string, size = 544): string {
  if (!url) return url;
  if (/googleusercontent\.com|ggpht\.com/.test(url)) return url.replace(/=w\d+-h\d+[^&?#]*/, `=w${size}-h${size}-l90-rj`);
  const m = url.match(/i\.ytimg\.com\/vi\/([^/]+)\//);
  if (m && size > 400) return `https://i.ytimg.com/vi/${m[1]}/hqdefault.jpg`;
  return url;
}
