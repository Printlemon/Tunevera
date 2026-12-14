import { memo, useRef, useState, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { ChevronLeft, ChevronRight, Heart, MoreVertical, Music2, Pause, Play } from 'lucide-react';
import { api } from '../api';
import { linkFor, useOpenItem } from '../hooks';
import { toast } from '../store/toast';
import { useLibrary } from '../store/library';
import { usePlayer } from '../store/player';
import { useUi } from '../store/ui';
import { hiRes, isPlayable, type Item, type Ref, type Section } from '../types';

export function Img({ src, alt = '', round, className = '' }: { src?: string; alt?: string; round?: boolean; className?: string }) {
  const [err, setErr] = useState(false);
  return (
    <div className={`img ${round ? 'round' : ''} ${className}`}>
      {src && !err ? (
        <img src={src} alt={alt} loading="lazy" decoding="async" onError={() => setErr(true)} draggable={false} />
      ) : (
        <Music2 className="img-ph" />
      )}
    </div>
  );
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

const Explicit = () => <span className="explicit" title="Explicit">E</span>;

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
          <Play className="hover-play" size={16} fill="currentColor" />
        </div>
      )}
      {showArt && (
        <div className="tr-art">
          <Img src={item.thumbnail} round={item.type === 'artist'} />
          {playable && (
            <div className="tr-art-overlay">
              {isCurrent && playing ? <Equalizer /> : <Play size={18} fill="currentColor" />}
            </div>
          )}
        </div>
      )}
      <div className="tr-main">
        <div className="tr-title">
          {item.title}
          {item.explicit && <Explicit />}
        </div>
        <div className="tr-sub">
          {item.type === 'video' && <span className="tag">Video</span>}
          {item.type === 'album' && <span className="tag">Album</span>}
          {item.type === 'playlist' && <span className="tag">Playlist</span>}
          {item.type === 'artist' ? item.subtitle : <Artists refs={item.artists} fallback={item.subtitle} />}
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
      {playable && (
        <button
          className={`icon-btn like-btn ${liked ? 'on' : ''}`}
          onClick={(e) => {
            e.stopPropagation();
            toggleLike(item);
          }}
          aria-label={liked ? 'Unlike' : 'Like'}
        >
          <Heart size={18} fill={liked ? 'currentColor' : 'none'} />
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
        <MoreVertical size={18} />
      </button>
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
            {isCurrent && playing ? <Pause size={22} fill="currentColor" /> : <Play size={22} fill="currentColor" />}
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
    toast('Could not load: ' + (e as Error).message);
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
          <Link className="pill small" to={`/browse/${section.moreId}?title=${encodeURIComponent(section.title)}`}>
            More
          </Link>
        )}
        <button className="icon-btn round-btn" onClick={() => onScroll(-1)} aria-label="Scroll left">
          <ChevronLeft size={18} />
        </button>
        <button className="icon-btn round-btn" onClick={() => onScroll(1)} aria-label="Scroll right">
          <ChevronRight size={18} />
        </button>
      </div>
    </div>
  );
}

export function Loading({ label = 'Loading' }: { label?: string }) {
  return (
    <div className="loading">
      <div className="spinner" />
      <span>{label}…</span>
    </div>
  );
}

export function ErrorBox({ error, children }: { error: string; children?: ReactNode }) {
  return (
    <div className="error-box">
      <strong>Something went wrong</strong>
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
