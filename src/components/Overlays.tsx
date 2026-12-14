import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  Disc3,
  Heart,
  ListEnd,
  ListPlus,
  ListStart,
  Plus,
  Radio,
  Share2,
  Trash2,
  User,
  X,
} from 'lucide-react';
import { useUi } from '../store/ui';
import { usePlayer } from '../store/player';
import { useLibrary } from '../store/library';
import { useToasts, toast } from '../store/toast';
import { isPlayable, type Item } from '../types';
import { Img, playCollection } from './common';

export function ContextMenu() {
  const menu = useUi((s) => s.menu);
  const close = useUi((s) => s.closeMenu);
  const setAdd = useUi((s) => s.setAddToPlaylist);
  const nav = useNavigate();
  const ref = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState({ x: 0, y: 0 });
  const lib = useLibrary();
  const p = usePlayer.getState();

  useLayoutEffect(() => {
    if (!menu || !ref.current) return;
    const r = ref.current.getBoundingClientRect();
    setPos({
      x: Math.min(menu.x, innerWidth - r.width - 8),
      y: Math.min(menu.y, innerHeight - r.height - 8),
    });
  }, [menu]);

  useEffect(() => {
    if (!menu) return;
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && close();
    addEventListener('keydown', onKey);
    return () => removeEventListener('keydown', onKey);
  }, [menu]);

  if (!menu) return null;
  const { item, playlistCtx } = menu;
  const playable = isPlayable(item);
  const collection = item.type === 'album' || item.type === 'playlist' || item.type === 'podcast';
  const act = (fn: () => void) => () => {
    fn();
    close();
  };
  const artist = item.artists.find((a) => a.id);

  const share = () => {
    const url = playable
      ? `https://music.youtube.com/watch?v=${item.id}`
      : item.type === 'artist'
        ? `https://music.youtube.com/channel/${item.id}`
        : item.type === 'playlist'
          ? `https://music.youtube.com/playlist?list=${item.id.replace(/^VL/, '')}`
          : `https://music.youtube.com/browse/${item.id}`;
    navigator.clipboard?.writeText(url).then(() => toast('Link copied'));
  };

  return (
    <div className="menu-backdrop" onClick={close} onContextMenu={(e) => (e.preventDefault(), close())}>
      <div
        ref={ref}
        className="menu"
        style={{ left: pos.x, top: pos.y }}
        onClick={(e) => e.stopPropagation()}
        role="menu"
      >
        <div className="menu-head">
          <Img src={item.thumbnail} round={item.type === 'artist'} />
          <div>
            <div className="menu-title">{item.title}</div>
            <div className="menu-sub">{item.subtitle}</div>
          </div>
        </div>
        {playable && (
          <>
            <button onClick={act(() => p.playRadio({ videoId: item.id }))}>
              <Radio size={18} /> Start radio
            </button>
            <button onClick={act(() => p.playNext(item))}>
              <ListStart size={18} /> Play next
            </button>
            <button onClick={act(() => p.addToQueue(item))}>
              <ListEnd size={18} /> Add to queue
            </button>
            <button onClick={act(() => lib.toggleLike(item))}>
              <Heart size={18} fill={lib.isLiked(item.id) ? 'currentColor' : 'none'} />
              {lib.isLiked(item.id) ? 'Remove from liked' : 'Like'}
            </button>
            <button onClick={() => setAdd([item])}>
              <ListPlus size={18} /> Add to playlist
            </button>
          </>
        )}
        {collection && (
          <>
            <button onClick={act(() => playCollection(item, { shuffle: true }))}>
              <Radio size={18} /> Shuffle play
            </button>
            <button onClick={act(() => playCollection(item, { next: true }))}>
              <ListStart size={18} /> Play next
            </button>
            <button onClick={act(() => playCollection(item, { queue: true }))}>
              <ListEnd size={18} /> Add to queue
            </button>
          </>
        )}
        {(collection || item.type === 'artist') && (
          <button onClick={act(() => lib.toggleSaved(item))}>
            <Plus size={18} /> {lib.isSaved(item.id) ? 'Remove from library' : 'Save to library'}
          </button>
        )}
        {artist && (
          <button onClick={act(() => nav(`/artist/${artist.id}`))}>
            <User size={18} /> Go to artist
          </button>
        )}
        {item.album?.id && (
          <button onClick={act(() => nav(`/album/${item.album!.id}`))}>
            <Disc3 size={18} /> Go to album
          </button>
        )}
        {playlistCtx && (
          <button className="danger" onClick={act(() => lib.removeFromPlaylist(playlistCtx.id, playlistCtx.index))}>
            <Trash2 size={18} /> Remove from this playlist
          </button>
        )}
        <button onClick={act(share)}>
          <Share2 size={18} /> Copy link
        </button>
      </div>
    </div>
  );
}

export function AddToPlaylistDialog() {
  const items = useUi((s) => s.addToPlaylist);
  const set = useUi((s) => s.setAddToPlaylist);
  const { playlists, addToPlaylist, createPlaylist } = useLibrary();
  const [name, setName] = useState('');
  if (!items) return null;
  const done = (msg: string) => {
    toast(msg);
    set(null);
    setName('');
  };
  return (
    <div className="modal-backdrop" onClick={() => set(null)}>
      <div className="modal" onClick={(e) => e.stopPropagation()}>
        <div className="modal-head">
          <h3>Add to playlist</h3>
          <button className="icon-btn" onClick={() => set(null)} aria-label="Close">
            <X size={20} />
          </button>
        </div>
        <form
          className="new-pl"
          onSubmit={(e) => {
            e.preventDefault();
            if (!name.trim()) return;
            createPlaylist(name.trim(), items);
            done(`Created “${name.trim()}”`);
          }}
        >
          <input autoFocus placeholder="New playlist name" value={name} onChange={(e) => setName(e.target.value)} />
          <button className="pill accent" type="submit">
            Create
          </button>
        </form>
        <div className="pl-list">
          {playlists.map((pl) => (
            <button
              key={pl.id}
              onClick={() => {
                addToPlaylist(pl.id, items);
                done(`Added to “${pl.name}”`);
              }}
            >
              <Img src={pl.tracks[0]?.thumbnail} />
              <div>
                <div>{pl.name}</div>
                <small>{pl.tracks.length} tracks</small>
              </div>
            </button>
          ))}
          {!playlists.length && <p className="muted">No playlists yet — create one above.</p>}
        </div>
      </div>
    </div>
  );
}

export function Toasts() {
  const items = useToasts((s) => s.items);
  return (
    <div className="toasts" aria-live="polite">
      {items.map((t) => (
        <div key={t.id} className="toast">
          {t.text}
        </div>
      ))}
    </div>
  );
}

export type { Item };
