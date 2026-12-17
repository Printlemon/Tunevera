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
  /** A file on this phone (Android app only): where its audio is served */
  src?: string;
}

/** Songs stored on the phone, played by the Android app rather than YouTube */
export const isDevice = (i?: Pick<Item, 'src'>) => !!i?.src;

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
  /** null when no source had lyrics */
  provider: string | null;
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

/**
 * Title and artist for display. Music videos lose "(Official Video)" and similar tags, and
 * "Artist - Song" uploads by a channel like "ArtistVEVO" read as "Song" by "Artist".
 */
export function display(i: Pick<Item, 'type' | 'title' | 'artists' | 'subtitle'>): { title: string; artist: string; split: boolean } {
  const artist = artistNames(i);
  if (i.type !== 'video') return { title: i.title, artist, split: false };
  const t = i.title
    .replace(/\s*[([](?:official|lyrics?|audio|video|music video|hd|hq|4k|visuali[sz]er|mv)[^)\]]*[)\]]/gi, '')
    .trim();
  const m = t.match(/^(.+?)\s+[-–—]\s+(.+)$/);
  if (m) {
    const squash = (x: string) => x.toLowerCase().replace(/vevo$|\s*-\s*topic$/g, '').replace(/[^\p{L}\p{N}]/gu, '');
    const a = squash(artist);
    const l = squash(m[1]);
    if (a && l && (l.includes(a) || a.includes(l))) return { title: m[2], artist: m[1], split: true };
  }
  return { title: t || i.title, artist, split: false };
}

/** YouTube's 4:3 thumbnails carry black bars above and below a 16:9 picture */
export const isLetterboxed = (url?: string) => !!url && /i\.ytimg\.com\/vi\/[^/]+\/(hq|sd)?default\.jpg$/.test(url);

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
