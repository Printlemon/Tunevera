// Lyrics from free, keyless sources. Synced (time-stamped) sources are tried first.
//   LRCLIB      lrclib.net, an open lyrics database (synced + plain)
//   KuGou       a large Chinese catalogue with synced lyrics for most western music too
//   NetEase     NetEase Cloud Music, synced lyrics with good coverage of Asian music
//   YouTube     YouTube Music's own lyrics tab (plain text)
//   lyrics.ovh  a small open API (plain text)

import { ytMusicLyrics } from './yt.js';

export type ProviderId = 'lrclib' | 'kugou' | 'netease' | 'youtube' | 'lyricsovh';

export const PROVIDERS: { id: ProviderId; name: string; synced: boolean }[] = [
  { id: 'lrclib', name: 'LRCLIB', synced: true },
  { id: 'kugou', name: 'KuGou', synced: true },
  { id: 'netease', name: 'NetEase', synced: true },
  { id: 'youtube', name: 'YouTube Music', synced: false },
  { id: 'lyricsovh', name: 'lyrics.ovh', synced: false },
];

export interface Line {
  time: number;
  text: string;
}

export interface Lyrics {
  provider: ProviderId;
  source: string;
  synced?: Line[];
  plain?: string;
}

export interface Query {
  videoId: string;
  title: string;
  artist: string;
  album?: string;
  duration?: number; // seconds
}

type Any = any;
const UA = 'Tunevera/1.0';
const TIMEOUT = 7000;

// ---------------------------------------------------------------- matching helpers

/** "Daft Punk - Something About Us (Official Video)" -> "Something About Us" */
export function cleanTitle(title: string, artist?: string): string {
  let t = title;
  if (artist && t.toLowerCase().startsWith(artist.toLowerCase() + ' - ')) t = t.slice(artist.length + 3);
  t = t.replace(
    /\s*[([](?:official|lyrics?|audio|video|music video|hd|hq|4k|visuali[sz]er|mv|explicit|clean|remaster(?:ed)?[^)\]]*)[^)\]]*[)\]]/gi,
    '',
  );
  return t.replace(/\s+/g, ' ').trim();
}

function norm(s: string): string {
  return s
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/\s*[([].*?[)\]]/g, ' ')
    .replace(/\s+-\s+.*(remaster|version|edit|mix|live).*$/i, '')
    .replace(/feat\.?.*$|ft\.?.*$/i, '')
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();
}

function similar(a: string, b: string): boolean {
  const x = norm(a);
  const y = norm(b);
  if (!x || !y) return false;
  return x === y || x.includes(y) || y.includes(x);
}

const durationOk = (candidateSec: number | undefined, target?: number, slack = 6) =>
  !target || !candidateSec || Math.abs(candidateSec - target) <= slack;

const CREDIT =
  /^(作词|作曲|编曲|制作人|监制|混音|和声|吉他|贝斯|鼓|词|曲|lyrics?\s*by|composed\s*by|produced\s*by|written\s*by|arranged\s*by|music\s*by|composer|lyricist|producer)\s*[:：]/i;

export function parseLrc(lrc: string, q?: Pick<Query, 'title' | 'artist'>): Line[] {
  let offset = 0;
  const out: Line[] = [];
  for (const raw of lrc.split(/\r?\n/)) {
    const off = raw.match(/^\[offset:\s*([+-]?\d+)\]/i);
    if (off) {
      offset = Number(off[1]) / 1000;
      continue;
    }
    const stamps = [...raw.matchAll(/\[(\d+):(\d+(?:[.:]\d+)?)\]/g)];
    if (!stamps.length) continue;
    const text = raw.replace(/\[[^\]]*\]/g, '').trim();
    for (const m of stamps) {
      const time = +m[1] * 60 + Number(m[2].replace(':', '.')) - offset;
      out.push({ time: Math.max(0, time), text });
    }
  }
  out.sort((a, b) => a.time - b.time);
  // Drop credit lines and a leading "Title - Artist" line that some sources add.
  return out.filter((l, i) => {
    if (CREDIT.test(l.text)) return false;
    if (i < 3 && l.time < 8 && q && l.text.includes(' - ') && similar(l.text.split(' - ')[0], q.title)) return false;
    return true;
  });
}

const hasLines = (lines?: Line[]) => !!lines && lines.filter((l) => l.text).length >= 3;

async function getJson(url: string | URL, init?: RequestInit): Promise<Any> {
  const r = await fetch(url, {
    ...init,
    headers: { 'User-Agent': UA, Accept: 'application/json', ...(init?.headers || {}) },
    signal: AbortSignal.timeout(TIMEOUT),
  });
  if (!r.ok) throw new Error(`${r.status}`);
  return r.json();
}

// ---------------------------------------------------------------- providers

async function lrclib(q: Query): Promise<Lyrics | null> {
  const get = new URL('https://lrclib.net/api/get');
  get.searchParams.set('track_name', q.title);
  get.searchParams.set('artist_name', q.artist);
  if (q.album) get.searchParams.set('album_name', q.album);
  if (q.duration) get.searchParams.set('duration', String(Math.round(q.duration)));
  let hit: Any = await getJson(get).catch(() => null);
  if (!hit?.syncedLyrics && !hit?.plainLyrics) {
    const s = new URL('https://lrclib.net/api/search');
    s.searchParams.set('track_name', q.title);
    s.searchParams.set('artist_name', q.artist);
    const list: Any[] = (await getJson(s).catch(() => [])) || [];
    const ok = list.filter((x) => durationOk(x.duration, q.duration, 8) && similar(x.trackName || '', q.title));
    hit = ok.find((x) => x.syncedLyrics) || ok[0];
  }
  if (!hit || hit.instrumental) return null;
  const synced = hit.syncedLyrics ? parseLrc(hit.syncedLyrics, q) : undefined;
  if (hasLines(synced)) return { provider: 'lrclib', source: 'LRCLIB', synced, plain: hit.plainLyrics || undefined };
  if (hit.plainLyrics) return { provider: 'lrclib', source: 'LRCLIB', plain: hit.plainLyrics };
  return null;
}

async function kugou(q: Query): Promise<Lyrics | null> {
  const s = new URL('https://krcs.kugou.com/search');
  s.searchParams.set('ver', '1');
  s.searchParams.set('man', 'yes');
  s.searchParams.set('client', 'mobi');
  s.searchParams.set('keyword', `${q.artist} - ${q.title}`);
  s.searchParams.set('duration', q.duration ? String(Math.round(q.duration * 1000)) : '');
  s.searchParams.set('hash', '');
  const res = await getJson(s);
  const cands: Any[] = res?.candidates || [];
  const pick =
    cands.find((c) => durationOk(c.duration / 1000, q.duration, 4) && similar(c.song || '', q.title)) ||
    cands.find((c) => durationOk(c.duration / 1000, q.duration, 3) && similar(c.singer || '', q.artist));
  if (!pick) return null;
  const d = new URL('https://lyrics.kugou.com/download');
  d.searchParams.set('ver', '1');
  d.searchParams.set('client', 'pc');
  d.searchParams.set('id', pick.id);
  d.searchParams.set('accesskey', pick.accesskey);
  d.searchParams.set('fmt', 'lrc');
  d.searchParams.set('charset', 'utf8');
  const dl = await getJson(d);
  if (!dl?.content) return null;
  const synced = parseLrc(Buffer.from(dl.content, 'base64').toString('utf8'), q);
  return hasLines(synced) ? { provider: 'kugou', source: 'KuGou', synced } : null;
}

async function netease(q: Query): Promise<Lyrics | null> {
  const s = new URL('https://music.163.com/api/search/get');
  s.searchParams.set('s', `${q.title} ${q.artist}`);
  s.searchParams.set('type', '1');
  s.searchParams.set('limit', '10');
  const res = await getJson(s, { headers: { Referer: 'https://music.163.com/' } });
  const songs: Any[] = res?.result?.songs || [];
  const pick =
    songs.find(
      (x) =>
        similar(x.name || '', q.title) &&
        durationOk(x.duration / 1000, q.duration, 4) &&
        (x.artists || []).some((a: Any) => similar(a.name || '', q.artist)),
    ) || songs.find((x) => similar(x.name || '', q.title) && durationOk(x.duration / 1000, q.duration, 3));
  if (!pick) return null;
  const l = new URL('https://music.163.com/api/song/lyric');
  l.searchParams.set('id', String(pick.id));
  l.searchParams.set('lv', '1');
  l.searchParams.set('tv', '-1');
  const ly = await getJson(l, { headers: { Referer: 'https://music.163.com/' } });
  const raw: string = ly?.lrc?.lyric || '';
  if (!raw || /纯音乐/.test(raw)) return null;
  const synced = parseLrc(raw, q);
  return hasLines(synced) ? { provider: 'netease', source: 'NetEase Cloud Music', synced } : null;
}

async function youtube(q: Query): Promise<Lyrics | null> {
  const r = await ytMusicLyrics(q.videoId);
  return r ? { provider: 'youtube', source: r.source || 'YouTube Music', plain: r.text } : null;
}

async function lyricsovh(q: Query): Promise<Lyrics | null> {
  const u = `https://api.lyrics.ovh/v1/${encodeURIComponent(q.artist)}/${encodeURIComponent(q.title)}`;
  const j = await getJson(u);
  const text = (j?.lyrics || '').replace(/^Paroles de la chanson.*\r?\n/, '').trim();
  return text ? { provider: 'lyricsovh', source: 'lyrics.ovh', plain: text } : null;
}

const FN: Record<ProviderId, (q: Query) => Promise<Lyrics | null>> = { lrclib, kugou, netease, youtube, lyricsovh };

// ---------------------------------------------------------------- cache + entry point

const cache = new Map<string, { until: number; v: Lyrics | null }>();
const FOUND_TTL = 6 * 3600_000;
const MISS_TTL = 30 * 60_000; // a source that has nothing today may have it later
const ERROR_TTL = 2 * 60_000; // timeouts and outages are retried soon

async function runProvider(id: ProviderId, q: Query): Promise<Lyrics | null> {
  const key = `${id}:${q.videoId}:${q.artist}:${q.title}`;
  const hit = cache.get(key);
  if (hit && Date.now() < hit.until) return hit.v;
  let v: Lyrics | null = null;
  let ttl = MISS_TTL;
  try {
    v = await FN[id](q);
    if (v) ttl = FOUND_TTL;
  } catch {
    ttl = ERROR_TTL;
  }
  cache.set(key, { until: Date.now() + ttl, v });
  if (cache.size > 3000) cache.delete(cache.keys().next().value!);
  return v;
}

/** "MariahCareyVEVO" -> "Mariah Carey", "Daft Punk - Topic" -> "Daft Punk" */
export function cleanArtist(artist: string): string {
  let a = artist
    .replace(/\s*-\s*topic$/i, '')
    .replace(/vevo$/i, '')
    .replace(/\s*(official|music|tv)\s*$/i, '')
    .trim();
  if (!/\s/.test(a)) a = a.replace(/([a-z])([A-Z])/g, '$1 $2'); // camel-cased channel names
  return a || artist;
}

const squash = (s: string) => norm(s).replace(/\s+/g, '');

/**
 * The ways to ask for this song. Music videos are often titled "Artist - Song (Official Video)"
 * and uploaded by a channel like "ArtistVEVO", so besides the song as given we also try the
 * artist and title split out of the video title.
 */
export function queriesFor(input: Query): Query[] {
  const artist = cleanArtist(input.artist);
  const raw = input.title.replace(/\s+[–—]\s+/g, ' - ');
  const out: Query[] = [];
  const dash = raw.indexOf(' - ');
  if (dash > 0) {
    const left = raw.slice(0, dash).trim();
    const right = raw.slice(dash + 3).trim();
    if (squash(left) === squash(artist) || squash(left).includes(squash(artist)) || squash(artist).includes(squash(left))) {
      out.push({ ...input, artist, title: cleanTitle(right) });
    } else {
      out.push({ ...input, artist, title: cleanTitle(raw, artist) });
      out.push({ ...input, artist: left.replace(/\s*[([].*$/, '').trim(), title: cleanTitle(right) });
    }
  } else {
    out.push({ ...input, artist, title: cleanTitle(raw, artist) });
  }
  return out.filter((q) => q.title && q.artist);
}

async function lookup(q: Query, provider: ProviderId | 'auto'): Promise<Lyrics | null> {
  if (provider !== 'auto') return runProvider(provider, q);
  // Synced sources in parallel; the first in priority order that has lines wins.
  const synced = await Promise.all((['lrclib', 'kugou', 'netease'] as ProviderId[]).map((p) => runProvider(p, q)));
  return synced.find((r) => r?.synced?.length) || synced.find((r) => r?.plain) || null;
}

export async function getLyrics(input: Query, provider: ProviderId | 'auto' = 'auto'): Promise<Lyrics | null> {
  const qs = queriesFor(input);
  for (const q of qs) {
    const r = await lookup(q, provider);
    if (r) return r;
  }
  if (provider !== 'auto') return null;
  // Plain-text sources last: YouTube's own lyrics tab, then lyrics.ovh.
  const yt = await runProvider('youtube', qs[0] || input);
  if (yt) return yt;
  for (const q of qs) {
    const r = await runProvider('lyricsovh', q);
    if (r) return r;
  }
  return null;
}
