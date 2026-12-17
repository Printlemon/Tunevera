import { memo, useRef, useState, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { ChevronLeft, ChevronRight, Heart, MoreHorizontal, Music2, Pause, Play } from 'lucide-react';
import { api } from '../api';
import { linkFor, useOpenItem } from '../hooks';
import { toast } from '../store/toast';
import { useLibrary } from '../store/library';
import { useClock, usePlayer } from '../store/player';
import { useUi } from '../store/ui';
import { display, hiRes, isDevice, isLetterboxed, isPlayable, type Item, type Ref, type Section } from '../types';

export function Img({ src, alt = '', round, className = '' }: { src?: string; alt?: string; round?: boolean; className?: string }) {
  const [err, setErr] = useState(false);
  return (
    <div className={`img ${round ? 'round' : ''} ${isLetterboxed(src) ? 'yt-thumb' : ''} ${className}`}>
      {src && !err ? (
        <img src={src} alt={alt} loading="lazy" decoding="async" onError={() => setErr(true)} draggable={false} />
      ) : (
        <Music2 className="img-ph" />
      )}
    </div>
  );
}

/** Artist links; for a music video split as "Song" by "Artist", the channel link reads as the artist */
export function ItemArtists({ item }: { item: Item }) {
  const d = display(item);
  if (d.split) {
    const ref = item.artists.find((a) => a.id);
    return ref ? <Artists refs={[{ ...ref, name: d.artist }]} /> : <>{d.artist}</>;
  }
  return <Artists refs={item.artists} fallback={item.subtitle} />;
}

export function Artists({ refs, fallback }: { refs: Ref[]; fallback?: string }) {
  if (!refs.length) return <>{fallback}</>;
  return (
    <>
      {refs.map((a, i) => (
        <span key={i}>
          {i > 0 && ', '}
          {a.id ? (
            <Link to={`/artist/${a.id}`} className="link" onClick={(e) => e.stopPropagation()}>
              {a.name}
            </Link>
          ) : (
            a.name
          )}
        </span>
      ))}
    </>
  );
}

const Explicit = () => (
  <span className="explicit" aria-label="Explicit" title="Explicit">
    E
  </span>
);

/** Live progress of the song that's playing, drawn as a hairline under its row */
function ProgressLine() {
  const p = useClock((s) => (s.duration ? Math.min(1, Math.round((s.time / s.duration) * 500) / 500) : 0));
  return <span className="row-progress" style={{ ['--p' as any]: p }} aria-hidden />;
}

export function Equalizer({ paused }: { paused?: boolean }) {
  return (
    <span className={`eq ${paused ? 'paused' : ''}`} aria-label="Now playing">
      <i />
      <i />
      <i />
    </span>
  );
}

export const TrackRow = memo(function TrackRow({
  item,
  list,
  index,
  showIndex,
  showArt = true,
  playlistCtx,
  onPlay,
}: {
  item: Item;
  list?: Item[];
  index?: number;
  showIndex?: boolean;
  showArt?: boolean;
  playlistCtx?: { id: string; index: number };
  onPlay?: () => void;
}) {
  const open = useOpenItem();
  const openMenu = useUi((s) => s.openMenu);
  const isCurrent = usePlayer((s) => s.queue[s.index]?.id === item.id);
  const playing = usePlayer((s) => s.playing);
  const liked = useLibrary((s) => s.liked.some((x) => x.id === item.id));
  const toggleLike = useLibrary((s) => s.toggleLike);
  const playable = isPlayable(item);

  const click = () => {
    if (isCurrent) return usePlayer.getState().toggle();
    onPlay ? onPlay() : open(item, list);
  };

  return (
    <div
      className={`track-row ${isCurrent ? 'current' : ''}`}
      onClick={click}
      onContextMenu={(e) => {
        e.preventDefault();
        openMenu(item, e, playlistCtx);
      }}
      role="button"
      tabIndex={0}
      onKeyDown={(e) => e.key === 'Enter' && click()}
    >
      {showIndex && (
        <div className="tr-index">
          {isCurrent ? <Equalizer paused={!playing} /> : <span className="num">{(index ?? 0) + 1}</span>}
          <Play className="hover-play" size={14} fill="currentColor" strokeWidth={0} />
        </div>
      )}
      {showArt && (
        <div className="tr-art">
          <Img src={item.thumbnail} round={item.type === 'artist'} />
          {playable && (
            <div className={`art-overlay ${isCurrent ? 'show' : ''}`}>
              {isCurrent ? <Equalizer paused={!playing} /> : <Play size={16} fill="currentColor" strokeWidth={0} />}
            </div>
          )}
        </div>
      )}
      <div className="tr-main">
        <div className="tr-title">
          <span className="tr-title-text">{display(item).title}</span>
          {item.explicit && <Explicit />}
        </div>
        <div className="tr-sub">
          {item.type === 'video' && <span className="tag">Video</span>}
          {item.type === 'album' && <span className="tag">Album</span>}
          {item.type === 'playlist' && <span className="tag">Playlist</span>}
          {item.type === 'artist' ? item.subtitle : <ItemArtists item={item} />}
        </div>
      </div>
      {item.album?.name && (
        <div className="tr-album">
          {item.album.id ? (
            <Link to={`/album/${item.album.id}`} className="link" onClick={(e) => e.stopPropagation()}>
              {item.album.name}
            </Link>
          ) : (
            item.album.name
          )}
        </div>
      )}
      {playable && !isDevice(item) && (
        <button
          className={`icon-btn like-btn ${liked ? 'on' : ''}`}
          onClick={(e) => {
            e.stopPropagation();
            toggleLike(item);
          }}
          aria-label={liked ? 'Unlike' : 'Like'}
        >
          <Heart size={16} fill={liked ? 'currentColor' : 'none'} />
        </button>
      )}
      <div className="tr-dur">{item.duration}</div>
      <button
        className="icon-btn"
        aria-label="More"
        onClick={(e) => {
          e.stopPropagation();
          openMenu(item, e, playlistCtx);
        }}
      >
        <MoreHorizontal size={16} />
      </button>
      {isCurrent && <ProgressLine />}
    </div>
  );
});

export function Card({ item, list }: { item: Item; list?: Item[] }) {
  const open = useOpenItem();
  const openMenu = useUi((s) => s.openMenu);
  const round = item.type === 'artist' || item.type === 'profile';
  const wide = item.type === 'video';
  const isCurrent = usePlayer((s) => s.queue[s.index]?.id === item.id);
  const playing = usePlayer((s) => s.playing);

  const quickPlay = async (e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    if (isPlayable(item)) return isCurrent ? usePlayer.getState().toggle() : open(item, list);
    await playCollection(item);
  };

  const body = (
    <>
      <div className="card-art">
        <Img src={hiRes(item.thumbnail, 544)} round={round} />
        {item.type !== 'artist' && item.type !== 'profile' && (
          <button className="card-play" onClick={quickPlay} aria-label="Play">
            {isCurrent && playing ? (
              <Pause size={18} fill="currentColor" strokeWidth={0} />
            ) : (
              <Play size={18} fill="currentColor" strokeWidth={0} className="nudge" />
            )}
          </button>
        )}
      </div>
      <div className="card-title" title={item.title}>
        {item.title}
        {item.explicit && <Explicit />}
      </div>
      <div className="card-sub">{item.subtitle}</div>
    </>
  );
  const cls = `card ${round ? 'round' : ''} ${wide ? 'wide' : ''}`;
  const ctx = (e: React.MouseEvent) => {
    e.preventDefault();
    openMenu(item, e);
  };
  return isPlayable(item) ? (
    <div className={cls} onClick={() => open(item, list)} onContextMenu={ctx} role="button" tabIndex={0}>
      {body}
    </div>
  ) : (
    <Link className={cls} to={linkFor(item)} onContextMenu={ctx}>
      {body}
    </Link>
  );
}

/** Load an album / playlist and start playing it */
export async function playCollection(item: Item, opts: { shuffle?: boolean; next?: boolean; queue?: boolean } = {}) {
  const p = usePlayer.getState();
  try {
    let tracks: Item[] = [];
    if (item.type === 'album' || item.type === 'podcast') tracks = (await api.album(item.id)).tracks;
    else if (item.type === 'playlist') tracks = (await api.playlist(item.id)).tracks;
    else if (item.type === 'artist' && item.playlistId) return p.playRadio({ playlistId: item.playlistId });
    else if (item.playlistId) return p.playRadio({ playlistId: item.playlistId });
    if (opts.next) return p.playNext(tracks);
    if (opts.queue) return p.addToQueue(tracks);
    p.playList(tracks, 0, { shuffle: opts.shuffle });
  } catch (e) {
    toast(`Couldn't load this: ${(e as Error).message}`);
  }
}

export function Shelf({ section }: { section: Section }) {
  const ref = useRef<HTMLDivElement>(null);
  const scroll = (d: number) => ref.current?.scrollBy({ left: d * ref.current.clientWidth * 0.8, behavior: 'smooth' });
  const allTracks = section.items.every(isPlayable);

  if (section.layout === 'list') {
    // grid of quick-pick rows, scrolls horizontally in columns of 4
    return (
      <section className="shelf">
        <ShelfHeader section={section} onScroll={scroll} />
        <div className="quick-grid" ref={ref}>
          {section.items.map((it) => (
            <TrackRow key={it.id} item={it} list={allTracks ? section.items : undefined} />
          ))}
        </div>
      </section>
    );
  }
  return (
    <section className="shelf">
      <ShelfHeader section={section} onScroll={scroll} />
      <div className="carousel" ref={ref}>
        {section.items.map((it) => (
          <Card key={it.id + it.type} item={it} list={allTracks ? section.items : undefined} />
        ))}
      </div>
    </section>
  );
}

function ShelfHeader({ section, onScroll }: { section: Section; onScroll: (d: number) => void }) {
  return (
    <div className="shelf-head">
      <div>
        {section.subtitle && <div className="shelf-strap">{section.subtitle}</div>}
        <h2>{section.title}</h2>
      </div>
      <div className="shelf-actions">
        {section.moreId && !section.moreId.startsWith('UC') && (
          <Link className="text-btn" to={`/browse/${section.moreId}?title=${encodeURIComponent(section.title)}`}>
            More
          </Link>
        )}
        <button className="icon-btn round-btn" onClick={() => onScroll(-1)} aria-label="Scroll left">
          <ChevronLeft size={16} />
        </button>
        <button className="icon-btn round-btn" onClick={() => onScroll(1)} aria-label="Scroll right">
          <ChevronRight size={16} />
        </button>
      </div>
    </div>
  );
}

export function Loading({ label = 'Loading' }: { label?: string }) {
  return (
    <div className="loading" role="status">
      <span className="spinner" aria-hidden />
      <span>{label}</span>
    </div>
  );
}

export function ErrorBox({ error, children }: { error: string; children?: ReactNode }) {
  return (
    <div className="error-box">
      <strong>This didn't load</strong>
      <p>{error}</p>
      {children}
    </div>
  );
}

export function Skeleton() {
  return (
    <div className="skeleton-page">
      {[0, 1, 2].map((s) => (
        <div key={s} className="shelf">
          <div className="sk sk-title" />
          <div className="carousel">
            {Array.from({ length: 7 }, (_, i) => (
              <div key={i} className="card">
                <div className="sk sk-art" />
                <div className="sk sk-line" />
                <div className="sk sk-line short" />
              </div>
            ))}
          </div>
        </div>
      ))}
    </div>
  );
}
