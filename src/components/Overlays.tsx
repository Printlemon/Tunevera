import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  BookmarkPlus,
  Disc3,
  Heart,
  Link2,
  ListEnd,
  ListPlus,
  ListStart,
  Radio,
  Shuffle,
  Trash2,
  User,
  X,
} from 'lucide-react';
import { useDialog } from '../store/dialog';
import { useUi } from '../store/ui';
import { usePlayer } from '../store/player';
import { useLibrary } from '../store/library';
import { useToasts, toast } from '../store/toast';
import { isDevice, isPlayable, type Item } from '../types';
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
  // a file on the phone has no YouTube radio or link, and can't sync to the library
  const yt = !isDevice(item);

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
        style={{ left: pos.x, top: pos.y, transformOrigin: `${menu.x - pos.x}px ${menu.y - pos.y}px` }}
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
            {yt && (
              <button onClick={act(() => p.playRadio({ videoId: item.id }))}>
                <Radio size={16} /> Start radio
              </button>
            )}
            <button onClick={act(() => p.playNext(item))}>
              <ListStart size={16} /> Play next
            </button>
            <button onClick={act(() => p.addToQueue(item))}>
              <ListEnd size={16} /> Add to queue
            </button>
            {yt && (
              <>
                <button onClick={act(() => lib.toggleLike(item))}>
                  <Heart size={16} fill={lib.isLiked(item.id) ? 'currentColor' : 'none'} />
                  {lib.isLiked(item.id) ? 'Remove from liked songs' : 'Like'}
                </button>
                <button onClick={() => setAdd([item])}>
                  <ListPlus size={16} /> Add to playlist
                </button>
              </>
            )}
          </>
        )}
        {collection && (
          <>
            <button onClick={act(() => playCollection(item, { shuffle: true }))}>
              <Shuffle size={16} /> Shuffle
            </button>
            <button onClick={act(() => playCollection(item, { next: true }))}>
              <ListStart size={16} /> Play next
            </button>
            <button onClick={act(() => playCollection(item, { queue: true }))}>
              <ListEnd size={16} /> Add to queue
            </button>
          </>
        )}
        {(collection || item.type === 'artist') && (
          <button onClick={act(() => lib.toggleSaved(item))}>
            <BookmarkPlus size={16} /> {lib.isSaved(item.id) ? 'Remove from library' : 'Save to library'}
          </button>
        )}
        {artist && (
          <button onClick={act(() => nav(`/artist/${artist.id}`))}>
            <User size={16} /> Go to artist
          </button>
        )}
        {item.album?.id && (
          <button onClick={act(() => nav(`/album/${item.album!.id}`))}>
            <Disc3 size={16} /> Go to album
          </button>
        )}
        {playlistCtx && (
          <button className="danger" onClick={act(() => lib.removeFromPlaylist(playlistCtx.id, playlistCtx.index))}>
            <Trash2 size={16} /> Remove from playlist
          </button>
        )}
        {yt && (
          <button onClick={act(share)}>
            <Link2 size={16} /> Copy link
          </button>
        )}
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
          <h2>Add to playlist</h2>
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
          <input className="field" autoFocus placeholder="New playlist" value={name} onChange={(e) => setName(e.target.value)} aria-label="New playlist name" />
          <button className="btn primary" type="submit" disabled={!name.trim()}>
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
                <small>{pl.tracks.length} {pl.tracks.length === 1 ? 'song' : 'songs'}</small>
              </div>
            </button>
          ))}
          {!playlists.length && <p className="muted small">No playlists yet</p>}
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

/** Text input and confirmation dialogs (in place of window.prompt / window.confirm) */
export function Dialogs() {
  const d = useDialog((s) => s.open);
  const [value, setValue] = useState('');
  useEffect(() => {
    if (d?.kind === 'text') setValue(d.initial ?? '');
  }, [d]);
  useEffect(() => {
    if (!d) return;
    const k = (e: KeyboardEvent) => e.key === 'Escape' && cancel();
    addEventListener('keydown', k);
    return () => removeEventListener('keydown', k);
  });
  if (!d) return null;
  const finish = (v: string | boolean | null) => {
    useDialog.setState({ open: null });
    (d.resolve as (x: unknown) => void)(v);
  };
  const cancel = () => finish(d.kind === 'text' ? null : false);
  return (
    <div className="modal-backdrop" onClick={cancel}>
      <form
        className="modal small"
        role="dialog"
        aria-modal="true"
        aria-labelledby="dlg-title"
        onClick={(e) => e.stopPropagation()}
        onSubmit={(e) => {
          e.preventDefault();
          if (d.kind === 'text') value.trim() && finish(value.trim());
          else finish(true);
        }}
      >
        <div className="modal-head">
          <h2 id="dlg-title">{d.title}</h2>
        </div>
        {d.kind === 'text' ? (
          <input className="field" autoFocus value={value} onChange={(e) => setValue(e.target.value)} aria-label={d.label} placeholder={d.label} />
        ) : (
          d.body && <p className="muted">{d.body}</p>
        )}
        <div className="modal-foot">
          <button type="button" className="btn" onClick={cancel}>
            Cancel
          </button>
          <button
            type="submit"
            className={`btn ${d.kind === 'confirm' && d.danger ? 'danger' : 'primary'}`}
            autoFocus={d.kind === 'confirm'}
            disabled={d.kind === 'text' && !value.trim()}
          >
            {d.confirm}
          </button>
        </div>
      </form>
    </div>
  );
}

export type { Item };
