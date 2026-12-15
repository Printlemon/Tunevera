import {
  bestThumb,
  findAll,
  findKey,
  parseItems,
  parseResponsiveItem,
  parseSections,
  text,
  upscale,
  type Item,
  type Ref,
  type Section,
} from './parse.js';

import { AsyncLocalStorage } from 'node:async_hooks';
import crypto from 'node:crypto';

type Any = any;

// ---------- signed-in requests (the user's own YouTube Music cookie) ----------
export interface YtAuth {
  cookie: string;
  /** short, non-secret id used to keep this user's cached responses apart */
  key: string;
  authUser: string;
}
/** Set per request by server/ytauth.ts when the browser holds a YouTube Music sign-in */
export const ytAuth = new AsyncLocalStorage<YtAuth | null>();

export function cookieValue(cookie: string, name: string): string | undefined {
  for (const part of cookie.split(';')) {
    const i = part.indexOf('=');
    if (i > 0 && part.slice(0, i).trim() === name) return part.slice(i + 1).trim();
  }
  return undefined;
}

/** The Authorization header music.youtube.com expects for cookie sign-ins */
function sapisidHash(cookie: string): string | undefined {
  const ts = Math.floor(Date.now() / 1000);
  const h = (v: string) => `${ts}_${crypto.createHash('sha1').update(`${ts} ${v} ${ORIGIN}`).digest('hex')}`;
  const main = cookieValue(cookie, 'SAPISID') || cookieValue(cookie, '__Secure-3PAPISID');
  if (!main) return undefined;
  const parts = [`SAPISIDHASH ${h(main)}`];
  const p1 = cookieValue(cookie, '__Secure-1PAPISID');
  const p3 = cookieValue(cookie, '__Secure-3PAPISID');
  if (p1) parts.push(`SAPISID1PHASH ${h(p1)}`);
  if (p3) parts.push(`SAPISID3PHASH ${h(p3)}`);
  return parts.join(' ');
}

// ---------- minimal InnerTube client for music.youtube.com (no API key needed) ----------
const ORIGIN = 'https://music.youtube.com';
const UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';
const GL = process.env.YT_LOCATION || 'US';
const HL = process.env.YT_LANG || 'en';

interface Session {
  clientVersion: string;
  visitorData?: string;
  at: number;
}
let session: Promise<Session> | null = null;

function fallbackVersion() {
  const d = new Date(Date.now() - 3 * 86400_000);
  return `1.${d.getUTCFullYear()}${String(d.getUTCMonth() + 1).padStart(2, '0')}${String(d.getUTCDate()).padStart(2, '0')}.01.00`;
}

async function getSession(): Promise<Session> {
  if (session) {
    const s = await session.catch(() => null);
    if (s && Date.now() - s.at < 6 * 3600_000) return s;
  }
  session = (async () => {
    try {
      const html = await (await fetch(ORIGIN + '/', { headers: { 'User-Agent': UA, 'Accept-Language': HL } })).text();
      const clientVersion = html.match(/"INNERTUBE_CLIENT_VERSION":"([^"]+)"/)?.[1] || fallbackVersion();
      const visitorData = html.match(/"VISITOR_DATA":"([^"]+)"/)?.[1];
      return { clientVersion, visitorData, at: Date.now() };
    } catch {
      return { clientVersion: fallbackVersion(), at: Date.now() };
    }
  })();
  return session;
}

export async function call(endpoint: string, args: Record<string, unknown>): Promise<Any> {
  const s = await getSession();
  const auth = ytAuth.getStore();
  const { continuation, ...body } = args as Any;
  const url = new URL(`${ORIGIN}/youtubei/v1${endpoint}`);
  url.searchParams.set('prettyPrint', 'false');
  if (continuation) {
    url.searchParams.set('ctoken', continuation);
    url.searchParams.set('continuation', continuation);
    url.searchParams.set('type', 'next');
  }
  const r = await fetch(url, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'User-Agent': UA,
      Origin: ORIGIN,
      Referer: ORIGIN + '/',
      'X-Youtube-Client-Name': '67',
      'X-Youtube-Client-Version': s.clientVersion,
      ...(auth
        ? {
            Cookie: auth.cookie,
            Authorization: sapisidHash(auth.cookie) || '',
            'X-Goog-AuthUser': auth.authUser,
            'X-Origin': ORIGIN,
          }
        : s.visitorData
          ? { 'X-Goog-Visitor-Id': s.visitorData }
          : {}),
    },
    body: JSON.stringify({
      context: {
        client: { clientName: 'WEB_REMIX', clientVersion: s.clientVersion, hl: HL, gl: GL, ...(auth ? {} : { visitorData: s.visitorData }) },
        user: { lockedSafetyMode: false },
      },
      ...(continuation && endpoint === '/next' ? { continuation } : {}),
      ...body,
    }),
  });
  if (!r.ok && auth && (r.status === 401 || r.status === 403)) {
    // the saved sign-in stopped working: answer as a signed-out visitor instead of failing
    return ytAuth.run(null, () => call(endpoint, args));
  }
  if (!r.ok) {
    const err = new Error(`YouTube Music responded ${r.status} for ${endpoint}`) as Error & { status?: number };
    err.status = r.status;
    throw err;
  }
  return r.json();
}

// ---------- tiny in-memory cache ----------
const cache = new Map<string, { t: number; v: unknown }>();
async function cached<T>(key0: string, ttlMs: number, fn: () => Promise<T>): Promise<T> {
  // signed-in users get their own entries: their home, playlists and likes are personal
  const key = (ytAuth.getStore()?.key ?? '') + '|' + key0;
  const hit = cache.get(key);
  if (hit && Date.now() - hit.t < ttlMs) return hit.v as T;
  const v = await fn();
  cache.set(key, { t: Date.now(), v });
  if (cache.size > 500) cache.delete(cache.keys().next().value!);
  return v;
}

const MIN = 60_000;

// ---------- Home / Explore ----------
export interface Chip {
  title: string;
  params: string;
}

export async function home(params?: string): Promise<{ chips: Chip[]; sections: Section[]; continuation?: string }> {
  return cached(`home:${params || ''}`, 15 * MIN, async () => {
    const d = await call('/browse', { browseId: 'FEmusic_home', ...(params ? { params } : {}) });
    const sl = findKey(d.contents, 'sectionListRenderer');
    const chips: Chip[] = (sl?.header?.chipCloudRenderer?.chips || [])
      .map((c: Any) => ({
        title: text(c.chipCloudChipRenderer?.text),
        params: c.chipCloudChipRenderer?.navigationEndpoint?.browseEndpoint?.params,
      }))
      .filter((c: Chip) => c.title && c.params);
    return {
      chips,
      sections: parseSections(sl?.contents),
      continuation: sl?.continuations?.[0]?.nextContinuationData?.continuation,
    };
  });
}

export async function homeContinuation(token: string): Promise<{ sections: Section[]; continuation?: string }> {
  return cached(`homec:${token}`, 15 * MIN, async () => {
    const d = await call('/browse', { continuation: token });
    const c = d.continuationContents?.sectionListContinuation || findKey(d, 'sectionListContinuation');
    return {
      sections: parseSections(c?.contents),
      continuation: c?.continuations?.[0]?.nextContinuationData?.continuation,
    };
  });
}

export async function explore(): Promise<{ sections: Section[] }> {
  return cached('explore', 30 * MIN, async () => {
    const d = await call('/browse', { browseId: 'FEmusic_explore' });
    const sl = findKey(d.contents, 'sectionListRenderer');
    return { sections: parseSections(sl?.contents) };
  });
}

export interface Mood {
  title: string;
  browseId: string;
  params: string;
  color: string;
}
export async function moods(): Promise<{ groups: { title: string; items: Mood[] }[] }> {
  return cached('moods', 60 * MIN, async () => {
    const d = await call('/browse', { browseId: 'FEmusic_moods_and_genres' });
    const sl = findKey(d.contents, 'sectionListRenderer');
    const groups = (sl?.contents || []).map((s: Any) => {
      const g = s.gridRenderer;
      return {
        title: text(g?.header?.gridHeaderRenderer?.title),
        items: (g?.items || []).map((i: Any) => {
          const b = i.musicNavigationButtonRenderer;
          const argb = b?.solid?.leftStripeColor ?? 0;
          return {
            title: text(b?.buttonText),
            browseId: b?.clickCommand?.browseEndpoint?.browseId,
            params: b?.clickCommand?.browseEndpoint?.params,
            color: '#' + (argb >>> 0).toString(16).padStart(8, '0').slice(2),
          };
        }),
      };
    });
    return { groups: groups.filter((g: Any) => g.items.length) };
  });
}

export async function moodPage(browseId: string, params: string): Promise<{ title: string; sections: Section[] }> {
  return cached(`mood:${browseId}:${params}`, 60 * MIN, async () => {
    const d = await call('/browse', { browseId, params });
    const sl = findKey(d.contents, 'sectionListRenderer');
    return { title: text(findKey(d.header, 'title')), sections: parseSections(sl?.contents) };
  });
}

// ---------- Search ----------
const FILTER_PARAMS: Record<string, string> = {
  songs: 'EgWKAQIIAWoMEA4QChADEAQQCRAF',
  videos: 'EgWKAQIQAWoMEA4QChADEAQQCRAF',
  albums: 'EgWKAQIYAWoMEA4QChADEAQQCRAF',
  artists: 'EgWKAQIgAWoMEA4QChADEAQQCRAF',
  playlists: 'EgeKAQQoAEABagwQDhAKEAMQBBAJEAU%3D',
  podcasts: 'EgWKAQJQAWoIEBAQERADEBU%3D',
};

export interface SearchResult {
  top?: Item & { mixPlaylistId?: string };
  items: Item[];
  continuation?: string;
}

export async function search(q: string, filter?: string): Promise<SearchResult> {
  return cached(`search:${filter}:${q}`, 10 * MIN, async () => {
    const params = filter ? FILTER_PARAMS[filter] : undefined;
    const d = await call('/search', { query: q, ...(params ? { params: decodeURIComponent(params) } : {}) });
    const sl = findKey(d.contents, 'sectionListRenderer');
    const contents: Any[] = sl?.contents || [];
    let top: SearchResult['top'];
    const card = contents.find((c) => c.musicCardShelfRenderer)?.musicCardShelfRenderer;
    if (card) {
      const titleRun = card.title?.runs?.[0];
      const be = titleRun?.navigationEndpoint?.browseEndpoint;
      const we = titleRun?.navigationEndpoint?.watchEndpoint;
      const pt = be?.browseEndpointContextSupportedConfigs?.browseEndpointContextMusicConfig?.pageType;
      const sub = text(card.subtitle);
      top = {
        type: we ? 'song' : pt === 'MUSIC_PAGE_TYPE_ARTIST' ? 'artist' : pt === 'MUSIC_PAGE_TYPE_ALBUM' ? 'album' : 'playlist',
        id: we?.videoId || be?.browseId,
        title: text(card.title),
        subtitle: sub,
        artists: [],
        thumbnail: bestThumb(card.thumbnail, 544),
        mixPlaylistId: findAll(card.buttons, 'watchPlaylistEndpoint').find((w: Any) => w.playlistId?.startsWith('RDEM'))
          ?.playlistId,
      };
      if (!top.id) top = undefined;
    }
    const items = parseItems(
      contents.flatMap((c) => c.musicShelfRenderer?.contents || c.itemSectionRenderer?.contents || []),
    );
    const shelf = contents.find((c) => c.musicShelfRenderer)?.musicShelfRenderer;
    return {
      top,
      items: items.filter((i) => i.type !== 'unknown'),
      continuation: shelf?.continuations?.[0]?.nextContinuationData?.continuation,
    };
  });
}

export async function searchContinuation(token: string): Promise<SearchResult> {
  const d = await call('/search', { continuation: token });
  const c = d.continuationContents?.musicShelfContinuation || findKey(d, 'musicShelfContinuation');
  return {
    items: parseItems(c?.contents),
    continuation: c?.continuations?.[0]?.nextContinuationData?.continuation,
  };
}

export async function suggestions(q: string): Promise<{ queries: string[]; items: Item[] }> {
  return cached(`sugg:${q}`, 10 * MIN, async () => {
    const d = await call('/music/get_search_suggestions', { input: q });
    const queries = findAll(d, 'searchSuggestionRenderer').map((s: Any) => text(s.suggestion));
    const items = findAll(d, 'musicResponsiveListItemRenderer')
      .map(parseResponsiveItem)
      .filter((x): x is Item => !!x);
    return { queries, items };
  });
}

// ---------- Album / Playlist ----------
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

function collectionHeader(d: Any): Any {
  return (
    findKey(d, 'musicResponsiveHeaderRenderer') ||
    findKey(d, 'musicDetailHeaderRenderer') ||
    findKey(d, 'musicEditablePlaylistDetailHeaderRenderer')?.header?.musicDetailHeaderRenderer ||
    {}
  );
}

function parseCollection(d: Any, id: string, kind: Collection['kind']): Collection {
  const h = collectionHeader(d);
  const tabs = d.contents?.twoColumnBrowseResultsRenderer;
  const sec = tabs?.secondaryContents?.sectionListRenderer || findKey(d.contents, 'sectionListRenderer');
  const shelf =
    findKey(sec, 'musicPlaylistShelfRenderer') || findKey(sec, 'musicShelfRenderer') || findKey(d, 'musicPlaylistShelfRenderer');
  const tracks = parseItems(shelf?.contents);
  const thumb = bestThumb(h.thumbnail, 720);
  const artists = (h.straplineTextOne?.runs || h.subtitle?.runs || [])
    .filter((r: Any) => r.navigationEndpoint?.browseEndpoint)
    .map((r: Any) => ({ name: r.text, id: r.navigationEndpoint.browseEndpoint.browseId }));
  const playlistId =
    shelf?.playlistId ||
    findAll(h, 'watchPlaylistEndpoint')[0]?.playlistId ||
    findAll(h, 'watchEndpoint')[0]?.playlistId ||
    (kind === 'playlist' ? id.replace(/^VL/, '') : undefined);
  // album tracks often lack artists/thumbnails -> inherit from header
  for (const t of tracks) {
    if (!t.artists.length) t.artists = artists;
    if (!t.thumbnail || kind === 'album') t.thumbnail = upscale(thumb, 226);
    if (kind === 'album' && !t.album) t.album = { name: text(h.title), id };
  }
  const related = parseSections(
    (sec?.contents || []).filter((c: Any) => c.musicCarouselShelfRenderer),
  );
  return {
    kind,
    id,
    playlistId,
    title: text(h.title),
    subtitle: text(h.subtitle),
    secondSubtitle: text(h.secondSubtitle),
    description: text(h.description?.musicDescriptionShelfRenderer?.description || h.description),
    artists,
    thumbnail: thumb,
    tracks,
    continuation:
      shelf?.continuations?.[0]?.nextContinuationData?.continuation ||
      findAll(shelf?.contents?.at?.(-1), 'continuationCommand')[0]?.token,
    related,
  };
}

export async function album(id: string): Promise<Collection> {
  return cached(`album:${id}`, 60 * MIN, async () => {
    // OLAK5uy_ playlist ids can be resolved to album browse ids
    let browseId = id;
    if (id.startsWith('OLAK')) {
      const d0 = await call('/browse', { browseId: 'VL' + id });
      browseId = findAll(d0, 'browseId').find((b: string) => b.startsWith('MPREb')) || 'VL' + id;
    }
    const d = await call('/browse', { browseId });
    return parseCollection(d, browseId, 'album');
  });
}

export async function playlist(id: string): Promise<Collection> {
  const browseId = id.startsWith('VL') ? id : 'VL' + id;
  return cached(`pl:${browseId}`, 15 * MIN, async () => {
    const d = await call('/browse', { browseId });
    return parseCollection(d, browseId, 'playlist');
  });
}

export async function playlistContinuation(token: string): Promise<{ tracks: Item[]; continuation?: string }> {
  const d = await call('/browse', { continuation: token });
  const c =
    d.continuationContents?.musicPlaylistShelfContinuation ||
    findKey(d, 'musicPlaylistShelfContinuation') ||
    { contents: findKey(d, 'continuationItems') };
  const contents = c?.contents || [];
  return {
    tracks: parseItems(contents),
    continuation:
      c?.continuations?.[0]?.nextContinuationData?.continuation ||
      findAll(contents.at?.(-1), 'continuationCommand')[0]?.token,
  };
}

// ---------- Artist ----------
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

export async function artist(id: string): Promise<Artist> {
  return cached(`artist:${id}`, 30 * MIN, async () => {
    const d = await call('/browse', { browseId: id });
    const h = findKey(d.header, 'musicImmersiveHeaderRenderer') || findKey(d.header, 'musicVisualHeaderRenderer') || {};
    const sl = findKey(d.contents, 'sectionListRenderer');
    const sections = parseSections(sl?.contents);
    const desc = findKey(sl, 'musicDescriptionShelfRenderer');
    const wpe = findAll(h, 'watchPlaylistEndpoint');
    return {
      id,
      name: text(h.title),
      description: text(desc?.description || h.description),
      subscribers: text(findKey(h.subscriptionButton, 'subscriberCountText') || h.monthlyListenerCount),
      thumbnail: bestThumb(h.thumbnail || h.foregroundThumbnail, 1200),
      shuffleId: wpe[0]?.playlistId,
      radioId: wpe[1]?.playlistId || wpe[0]?.playlistId,
      sections,
    };
  });
}

export async function browseMore(browseId: string, params?: string): Promise<{ title: string; items: Item[] }> {
  return cached(`more:${browseId}:${params}`, 30 * MIN, async () => {
    const d = await call('/browse', { browseId, ...(params ? { params } : {}) });
    const sl = findKey(d.contents, 'sectionListRenderer');
    const grid = findKey(sl, 'gridRenderer');
    const shelf = findKey(sl, 'musicShelfRenderer') || findKey(sl, 'musicPlaylistShelfRenderer');
    const items = parseItems(grid?.items || shelf?.contents || []);
    return { title: text(findKey(d.header, 'title')), items };
  });
}

// ---------- Up next / radio ----------
export interface NextResult {
  tracks: Item[];
  playlistId?: string;
  lyricsId?: string;
  relatedId?: string;
  continuation?: string;
}

export async function next(videoId?: string, playlistId?: string, params?: string): Promise<NextResult> {
  const key = `next:${videoId}:${playlistId}:${params}`;
  return cached(key, 10 * MIN, async () => {
    const d = await call('/next', {
      ...(videoId ? { videoId } : {}),
      playlistId: playlistId || (videoId ? `RDAMVM${videoId}` : undefined),
      ...(params ? { params } : playlistId ? {} : { params: 'wAEB' }),
      isAudioOnly: true,
      enablePersistentPlaylistPanel: true,
      tunerSettingValue: 'AUTOMIX_SETTING_NORMAL',
    });
    const panel = findKey(d, 'playlistPanelRenderer');
    const tracks: Item[] = (panel?.contents || [])
      .map((c: Any) => c.playlistPanelVideoRenderer || c.playlistPanelVideoWrapperRenderer?.primaryRenderer?.playlistPanelVideoRenderer)
      .filter(Boolean)
      .map(parsePanelVideo)
      .filter((x: Item | null): x is Item => !!x);
    const tabs = findKey(d, 'watchNextTabbedResultsRenderer')?.tabs || [];
    const tabId = (i: number) => {
      const want = i === 1 ? 'MUSIC_PAGE_TYPE_TRACK_LYRICS' : 'MUSIC_PAGE_TYPE_TRACK_RELATED';
      const be = tabs
        .map((t: Any) => t.tabRenderer?.endpoint?.browseEndpoint)
        .find((b: Any) => b?.browseEndpointContextSupportedConfigs?.browseEndpointContextMusicConfig?.pageType === want);
      return be?.browseId || tabs[i]?.tabRenderer?.endpoint?.browseEndpoint?.browseId;
    };
    return {
      tracks,
      playlistId: panel?.playlistId,
      lyricsId: tabId(1),
      relatedId: tabId(2),
      continuation: panel?.continuations?.[0]?.nextRadioContinuationData?.continuation,
    };
  });
}

export async function nextContinuation(playlistId: string, token: string): Promise<NextResult> {
  const d = await call('/next', { playlistId, continuation: token, isAudioOnly: true, enablePersistentPlaylistPanel: true });
  const panel = findKey(d, 'playlistPanelContinuation') || findKey(d, 'playlistPanelRenderer');
  return {
    tracks: (panel?.contents || [])
      .map((c: Any) => c.playlistPanelVideoRenderer)
      .filter(Boolean)
      .map(parsePanelVideo)
      .filter((x: Item | null): x is Item => !!x),
    playlistId,
    continuation: panel?.continuations?.[0]?.nextRadioContinuationData?.continuation,
  };
}

function parsePanelVideo(v: Any): Item | null {
  if (!v?.videoId) return null;
  const runs: Any[] = v.longBylineText?.runs || [];
  const artists: Ref[] = [];
  let album: Ref | undefined;
  for (const r of runs) {
    const be = r.navigationEndpoint?.browseEndpoint;
    if (!be) continue;
    const pt = be.browseEndpointContextSupportedConfigs?.browseEndpointContextMusicConfig?.pageType;
    if (pt === 'MUSIC_PAGE_TYPE_ALBUM') album = { name: r.text, id: be.browseId };
    else artists.push({ name: r.text, id: be.browseId });
  }
  if (!artists.length && runs[0]) artists.push({ name: runs[0].text });
  const vt = v.navigationEndpoint?.watchEndpoint?.watchEndpointMusicSupportedConfigs?.watchEndpointMusicConfig?.musicVideoType;
  return {
    type: vt === 'MUSIC_VIDEO_TYPE_ATV' || !vt ? 'song' : 'video',
    id: v.videoId,
    title: text(v.title),
    subtitle: text(v.longBylineText),
    artists,
    album,
    duration: text(v.lengthText),
    thumbnail: bestThumb(v.thumbnail, 544),
  };
}

// ---------- Lyrics (YouTube Music's own, unsynced) ----------
export async function ytMusicLyrics(videoId: string): Promise<{ text: string; source: string } | null> {
  const n = await next(videoId);
  if (!n.lyricsId) return null;
  const d = await call('/browse', { browseId: n.lyricsId });
  const shelf = findKey(d, 'musicDescriptionShelfRenderer');
  const body = text(shelf?.description);
  if (!body) return null;
  return { text: body, source: text(shelf.footer).replace(/^Source:\s*/i, '') };
}

export async function related(videoId: string): Promise<Section[]> {
  return cached(`rel:${videoId}`, 30 * MIN, async () => {
    const n = await next(videoId);
    if (!n.relatedId) return [];
    const d = await call('/browse', { browseId: n.relatedId });
    return parseSections(findKey(d, 'sectionListRenderer')?.contents);
  });
}
