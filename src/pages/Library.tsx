import { useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { Download, Heart, History, Pencil, Plus, Trash2, Upload } from 'lucide-react';
import { Card, Img, TrackRow } from '../components/common';
import { CollectionHeader, TrackActions } from './Collection';
import { useLibrary } from '../store/library';
import { useUi } from '../store/ui';
import { toast } from '../store/toast';
import { fmtTime, parseDuration } from '../types';

type Tab = 'playlists' | 'albums' | 'artists';

export default function Library() {
  const { liked, history, playlists, saved, createPlaylist, exportData, importData } = useLibrary();
  const [tab, setTab] = useState<Tab>('playlists');
  const nav = useNavigate();
  const file = useRef<HTMLInputElement>(null);
  const dynamic = useUi((s) => s.dynamicColor);
  const setDynamic = useUi((s) => s.setDynamicColor);

  const albums = saved.filter((s) => s.type === 'album' || s.type === 'podcast' || s.type === 'playlist');
  const artists = saved.filter((s) => s.type === 'artist');

  const download = () => {
    const blob = new Blob([exportData()], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `tunevera-backup-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(a.href);
  };

  return (
    <div className="page">
      <h1 className="page-title">Your library</h1>
      <div className="lib-tiles">
        <Link to="/library/liked" className="lib-tile liked">
          <Heart size={28} fill="currentColor" />
          <div>
            <strong>Liked songs</strong>
            <span>{liked.length} songs</span>
          </div>
        </Link>
        <Link to="/library/history" className="lib-tile history">
          <History size={28} />
          <div>
            <strong>History</strong>
            <span>{history.length} plays</span>
          </div>
        </Link>
      </div>

      <div className="chips">
        {(['playlists', 'albums', 'artists'] as Tab[]).map((t) => (
          <button key={t} className={`chip ${tab === t ? 'active' : ''}`} onClick={() => setTab(t)}>
            {t === 'playlists' ? 'Your playlists' : t === 'albums' ? 'Saved albums & playlists' : 'Artists'}
          </button>
        ))}
      </div>

      {tab === 'playlists' && (
        <div className="grid">
          <button
            className="card new-card"
            onClick={() => {
              const name = prompt('Playlist name');
              if (name?.trim()) nav(`/library/playlist/${createPlaylist(name.trim())}`);
            }}
          >
            <div className="card-art">
              <Plus size={40} />
            </div>
            <div className="card-title">New playlist</div>
          </button>
          {playlists.map((p) => (
            <Link key={p.id} to={`/library/playlist/${p.id}`} className="card">
              <div className="card-art">
                <Mosaic thumbs={p.tracks.map((t) => t.thumbnail)} />
              </div>
              <div className="card-title">{p.name}</div>
              <div className="card-sub">{p.tracks.length} tracks</div>
            </Link>
          ))}
        </div>
      )}
      {tab === 'albums' && (
        <div className="grid">
          {albums.map((a) => (
            <Card key={a.id} item={a} />
          ))}
          {!albums.length && <p className="muted">Save albums and playlists with the bookmark button.</p>}
        </div>
      )}
      {tab === 'artists' && (
        <div className="grid">
          {artists.map((a) => (
            <Card key={a.id} item={a} />
          ))}
          {!artists.length && <p className="muted">Follow artists to see them here.</p>}
        </div>
      )}

      <section className="shelf settings">
        <h2>Settings & backup</h2>
        <label className="switch">
          <input type="checkbox" checked={dynamic} onChange={(e) => setDynamic(e.target.checked)} />
          <span /> Dynamic colours from artwork
        </label>
        <p className="muted small">
          Everything is stored in this browser only. Export a backup to move your library to another device.
        </p>
        <div className="row-btns">
          <button className="pill" onClick={download}>
            <Download size={16} /> Export backup
          </button>
          <button className="pill" onClick={() => file.current?.click()}>
            <Upload size={16} /> Import backup
          </button>
          <input
            ref={file}
            type="file"
            accept="application/json"
            hidden
            onChange={async (e) => {
              const f = e.target.files?.[0];
              if (!f) return;
              try {
                importData(await f.text());
                toast('Library imported');
              } catch (err) {
                toast('Import failed: ' + (err as Error).message);
              }
              e.target.value = '';
            }}
          />
        </div>
      </section>
    </div>
  );
}

function Mosaic({ thumbs }: { thumbs: string[] }) {
  const t = [...new Set(thumbs)].slice(0, 4);
  if (t.length < 4) return <Img src={t[0]} />;
  return (
    <div className="mosaic">
      {t.map((s) => (
        <img key={s} src={s} alt="" loading="lazy" />
      ))}
    </div>
  );
}

export function Liked() {
  const liked = useLibrary((s) => s.liked);
  const total = liked.reduce((a, t) => a + parseDuration(t.duration), 0);
  return (
    <div className="page">
      <CollectionHeader
        thumbnail={liked[0]?.thumbnail ?? ''}
        kind="Playlist"
        title="Liked songs"
        meta={<span>{liked.length} songs{total ? ` • ${fmtTime(total)}` : ''}</span>}
        actions={<TrackActions tracks={liked} />}
      />
      <div className="list">
        {liked.map((t) => (
          <TrackRow key={t.id} item={t} list={liked} />
        ))}
        {!liked.length && <p className="muted note">Tap the heart on any song to add it here.</p>}
      </div>
    </div>
  );
}

export function HistoryPage() {
  const { history, clearHistory } = useLibrary();
  return (
    <div className="page">
      <div className="page-head">
        <h1 className="page-title">History</h1>
        {history.length > 0 && (
          <button className="pill" onClick={() => confirm('Clear listening history?') && clearHistory()}>
            <Trash2 size={16} /> Clear
          </button>
        )}
      </div>
      <div className="list">
        {history.map((t) => (
          <TrackRow key={t.id} item={t} />
        ))}
        {!history.length && <p className="muted note">Songs you play will show up here.</p>}
      </div>
    </div>
  );
}

export function LocalPlaylistPage() {
  const { id = '' } = useParams();
  const pl = useLibrary((s) => s.playlists.find((p) => p.id === id));
  const { renamePlaylist, deletePlaylist } = useLibrary();
  const nav = useNavigate();
  if (!pl) return <div className="page muted">Playlist not found.</div>;
  const total = pl.tracks.reduce((a, t) => a + parseDuration(t.duration), 0);
  return (
    <div className="page">
      <CollectionHeader
        thumbnail={pl.tracks[0]?.thumbnail ?? ''}
        kind="Your playlist"
        title={pl.name}
        meta={<span>{pl.tracks.length} tracks{total ? ` • ${fmtTime(total)}` : ''}</span>}
        actions={
          <>
            <TrackActions tracks={pl.tracks} />
            <button
              className="icon-btn round-btn"
              title="Rename"
              onClick={() => {
                const n = prompt('Rename playlist', pl.name);
                if (n?.trim()) renamePlaylist(pl.id, n.trim());
              }}
            >
              <Pencil size={18} />
            </button>
            <button
              className="icon-btn round-btn"
              title="Delete"
              onClick={() => {
                if (confirm(`Delete “${pl.name}”?`)) {
                  deletePlaylist(pl.id);
                  nav('/library');
                }
              }}
            >
              <Trash2 size={18} />
            </button>
          </>
        }
      />
      <div className="list">
        {pl.tracks.map((t, i) => (
          <TrackRow key={t.id + i} item={t} list={pl.tracks} playlistCtx={{ id: pl.id, index: i }} />
        ))}
        {!pl.tracks.length && <p className="muted note">Use “Add to playlist” from any song’s menu.</p>}
      </div>
    </div>
  );
}
