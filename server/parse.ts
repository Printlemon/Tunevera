// Normalizers that turn raw YouTube Music InnerTube JSON into small, stable objects.
// We work on the raw JSON (not youtubei.js' parsed classes) so that layout changes on
// YouTube's side degrade gracefully instead of throwing.

export type ItemType =
  | 'song'
  | 'video'
  | 'album'
  | 'artist'
  | 'playlist'
  | 'podcast'
  | 'episode'
  | 'profile'
  | 'unknown';

export interface Ref {
  name: string;
  id?: string;
}

export interface Item {
  type: ItemType;
  id: string; // videoId for song/video/episode, browseId otherwise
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

type Any = any;

export const text = (t: Any): string => {
  if (!t) return '';
  if (typeof t === 'string') return t;
  if (t.simpleText) return t.simpleText;
  if (Array.isArray(t.runs)) return t.runs.map((r: Any) => r.text).join('');
  if (t.content) return t.content;
  return '';
};

export function bestThumb(node: Any, size = 544): string {
  const list: Any[] =
    node?.musicThumbnailRenderer?.thumbnail?.thumbnails ||
    node?.croppedSquareThumbnailRenderer?.thumbnail?.thumbnails ||
    node?.thumbnail?.thumbnails ||
    node?.thumbnails ||
    findKey(node, 'thumbnails') ||
    [];
  if (!list.length) return '';
  const last = list[list.length - 1].url as string;
  return upscale(last, size);
}

export function upscale(url: string, size = 544): string {
  if (!url) return url;
  if (/googleusercontent\.com|ggpht\.com/.test(url)) {
    return url.replace(/=w\d+-h\d+[^&?#]*/, `=w${size}-h${size}-l90-rj`).replace(/=s\d+[^&?#]*/, `=s${size}`);
  }
  return url;
}

export function findKey(obj: Any, key: string): Any {
  if (!obj || typeof obj !== 'object') return undefined;
  if (key in obj) return obj[key];
  for (const v of Object.values(obj)) {
    const r = findKey(v, key);
    if (r !== undefined) return r;
  }
  return undefined;
}

export function findAll(obj: Any, key: string, out: Any[] = []): Any[] {
  if (!obj || typeof obj !== 'object') return out;
  if (Array.isArray(obj)) {
    for (const v of obj) findAll(v, key, out);
    return out;
  }
  for (const [k, v] of Object.entries(obj)) {
    if (k === key) out.push(v);
    else findAll(v, key, out);
  }
  return out;
}

const pageTypeToType = (pt?: string): ItemType => {
  switch (pt) {
    case 'MUSIC_PAGE_TYPE_ALBUM':
      return 'album';
    case 'MUSIC_PAGE_TYPE_ARTIST':
    case 'MUSIC_PAGE_TYPE_LIBRARY_ARTIST':
      return 'artist';
    case 'MUSIC_PAGE_TYPE_PLAYLIST':
      return 'playlist';
    case 'MUSIC_PAGE_TYPE_PODCAST_SHOW_DETAIL_PAGE':
      return 'podcast';
    case 'MUSIC_PAGE_TYPE_NON_MUSIC_AUDIO_TRACK_PAGE':
      return 'episode';
    case 'MUSIC_PAGE_TYPE_USER_CHANNEL':
      return 'profile';
    default:
      return 'unknown';
  }
};

const videoTypeToType = (vt?: string): ItemType => {
  if (vt === 'MUSIC_VIDEO_TYPE_ATV') return 'song';
  if (vt === 'MUSIC_VIDEO_TYPE_PODCAST_EPISODE') return 'episode';
  return vt ? 'video' : 'song';
};

const DURATION_RE = /^(\d+:)?\d{1,2}:\d{2}$/;
const SEP = ' • ';

function runsOf(t: Any): Any[] {
  return Array.isArray(t?.runs) ? t.runs : [];
}

function refsFromRuns(runs: Any[]): { artists: Ref[]; album?: Ref } {
  const artists: Ref[] = [];
  let album: Ref | undefined;
  for (const r of runs) {
    const be = r.navigationEndpoint?.browseEndpoint;
    if (!be) continue;
    const t = pageTypeToType(be.browseEndpointContextSupportedConfigs?.browseEndpointContextMusicConfig?.pageType);
    if (t === 'artist' || t === 'profile') artists.push({ name: r.text, id: be.browseId });
    else if (t === 'album') album = { name: r.text, id: be.browseId };
  }
  return { artists, album };
}

/** Artists from a subtitle like "Song • Daft Punk & Pharrell • Random Access Memories • 4:08" */
function fallbackArtists(runs: Any[], knownLabels: string[]): Ref[] {
  const parts = runs.map((r) => r.text).join('').split(SEP);
  const cand = parts.find(
    (p) => p && !knownLabels.includes(p) && !DURATION_RE.test(p) && !/views|plays|monthly|subscribers|^\d{4}$/i.test(p),
  );
  return cand ? [{ name: cand }] : [];
}

const LABELS = ['Song', 'Video', 'Album', 'Single', 'EP', 'Artist', 'Playlist', 'Episode', 'Podcast', 'Profile'];

function watchInfo(node: Any): { videoId?: string; playlistId?: string; videoType?: string } {
  const we = findKey(node, 'watchEndpoint');
  const wpe = findKey(node, 'watchPlaylistEndpoint');
  return {
    videoId: we?.videoId,
    playlistId: we?.playlistId || wpe?.playlistId,
    videoType: we?.watchEndpointMusicSupportedConfigs?.watchEndpointMusicConfig?.musicVideoType,
  };
}

export function parseResponsiveItem(r: Any): Item | null {
  const cols: Any[] = (r.flexColumns || []).map((c: Any) => c.musicResponsiveListItemFlexColumnRenderer?.text);
  const fixed: Any[] = (r.fixedColumns || []).map((c: Any) => c.musicResponsiveListItemFixedColumnRenderer?.text);
  const title = text(cols[0]);
  if (!title) return null;
  const subRuns = cols.slice(1).flatMap((c, i) => (i > 0 ? [{ text: SEP }, ...runsOf(c)] : runsOf(c)));
  const subtitle = subRuns.map((x: Any) => x.text).join('').replace(/^(\s•\s)+/, '');
  const { artists: a, album } = refsFromRuns(subRuns);
  const be = r.navigationEndpoint?.browseEndpoint;
  const thumbnail = bestThumb(r.thumbnail, 226);
  const explicit = !!findAll(r.badges, 'icon').find((i: Any) => i?.iconType === 'MUSIC_EXPLICIT_BADGE');

  const videoId = r.playlistItemData?.videoId || runsOf(cols[0])[0]?.navigationEndpoint?.watchEndpoint?.videoId;
  if (videoId && !be) {
    const w = watchInfo(runsOf(cols[0])[0]?.navigationEndpoint || r.overlay || r);
    const firstLabel = subRuns[0]?.text;
    let type = videoTypeToType(w.videoType);
    if (firstLabel === 'Song') type = 'song';
    if (firstLabel === 'Video') type = 'video';
    if (firstLabel === 'Episode') type = 'episode';
    const durText =
      text(fixed[0]) || subRuns.map((x: Any) => x.text).find((t: string) => DURATION_RE.test(t?.trim?.() || ''));
    return {
      type,
      id: videoId,
      playlistId: w.playlistId,
      title,
      subtitle: stripLabel(subtitle),
      artists: a.length ? a : fallbackArtists(subRuns, LABELS),
      album,
      duration: durText?.trim() || undefined,
      thumbnail,
      explicit,
    };
  }
  if (be) {
    const pt = be.browseEndpointContextSupportedConfigs?.browseEndpointContextMusicConfig?.pageType;
    const type = pageTypeToType(pt);
    return {
      type,
      id: be.browseId,
      playlistId: watchInfo(r.overlay || r.menu).playlistId,
      title,
      subtitle: stripLabel(subtitle),
      artists: a,
      album,
      thumbnail,
      explicit,
    };
  }
  return null;
}

function stripLabel(s: string): string {
  for (const l of LABELS) if (s.startsWith(l + SEP)) return s.slice(l.length + SEP.length);
  return s;
}

export function parseTwoRowItem(r: Any): Item | null {
  const title = text(r.title);
  if (!title) return null;
  const subRuns = runsOf(r.subtitle);
  const subtitle = text(r.subtitle);
  const { artists, album } = refsFromRuns(subRuns);
  const thumbnail = bestThumb(r.thumbnailRenderer, 544);
  const explicit = !!findAll(r.subtitleBadges, 'icon').find((i: Any) => i?.iconType === 'MUSIC_EXPLICIT_BADGE');
  const be = r.navigationEndpoint?.browseEndpoint;
  if (be) {
    const pt = be.browseEndpointContextSupportedConfigs?.browseEndpointContextMusicConfig?.pageType;
    return {
      type: pageTypeToType(pt),
      id: be.browseId,
      playlistId: watchInfo(r.thumbnailOverlay || r.menu).playlistId,
      title,
      subtitle: stripLabel(subtitle),
      artists,
      album,
      thumbnail,
      explicit,
    };
  }
  const we = r.navigationEndpoint?.watchEndpoint;
  if (we?.videoId) {
    return {
      type: videoTypeToType(we.watchEndpointMusicSupportedConfigs?.watchEndpointMusicConfig?.musicVideoType),
      id: we.videoId,
      playlistId: we.playlistId,
      title,
      subtitle: stripLabel(subtitle),
      artists: artists.length ? artists : fallbackArtists(subRuns, LABELS),
      album,
      thumbnail,
      explicit,
    };
  }
  return null;
}

export function parseAnyItem(node: Any): Item | null {
  if (node.musicResponsiveListItemRenderer) return parseResponsiveItem(node.musicResponsiveListItemRenderer);
  if (node.musicTwoRowItemRenderer) return parseTwoRowItem(node.musicTwoRowItemRenderer);
  if (node.musicMultiRowListItemRenderer) {
    const r = node.musicMultiRowListItemRenderer;
    const we = findKey(r.onTap || r, 'watchEndpoint');
    return {
      type: 'episode',
      id: we?.videoId,
      title: text(r.title),
      subtitle: text(r.subtitle),
      artists: [],
      thumbnail: bestThumb(r.thumbnail, 226),
    };
  }
  return null;
}

export function parseItems(contents: Any[] = []): Item[] {
  return contents.map(parseAnyItem).filter((x): x is Item => !!x && !!x.id);
}

/** Parse any section list (home, artist page, explore...) into titled shelves. */
export function parseSections(contents: Any[] = []): Section[] {
  const out: Section[] = [];
  for (const c of contents) {
    if (c.musicCarouselShelfRenderer) {
      const s = c.musicCarouselShelfRenderer;
      const h = s.header?.musicCarouselShelfBasicHeaderRenderer;
      const items = parseItems(s.contents);
      if (!items.length) continue;
      const responsive = s.contents?.[0]?.musicResponsiveListItemRenderer;
      out.push({
        title: text(h?.title),
        subtitle: text(h?.strapline),
        items,
        layout: responsive ? 'list' : 'carousel',
        moreId: h?.moreContentButton?.buttonRenderer?.navigationEndpoint?.browseEndpoint?.browseId,
      });
    } else if (c.musicShelfRenderer) {
      const s = c.musicShelfRenderer;
      const items = parseItems(s.contents);
      if (!items.length) continue;
      out.push({
        title: text(s.title),
        items,
        layout: 'list',
        moreId: s.bottomEndpoint?.browseEndpoint?.browseId || findKey(s.moreContentButton, 'browseId'),
      });
    } else if (c.gridRenderer) {
      const items = parseItems(c.gridRenderer.items);
      if (items.length) out.push({ title: text(c.gridRenderer.header?.gridHeaderRenderer?.title), items, layout: 'carousel' });
    }
  }
  return out;
}
