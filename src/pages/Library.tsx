import { useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { Heart, History, Pencil, Plus, Trash2 } from 'lucide-react';
import { Card, ErrorBox, Img, Loading, TrackRow } from '../components/common';
import { useApi, ytApi } from '../api';
import { useYtAccount } from '../store/ytaccount';
import { CollectionHeader, TrackActions } from './Collection';
import { useLibrary } from '../store/library';
import { askConfirm, askText } from '../store/dialog';
import { fmtTime, parseDuration } from '../types';

type Tab = 'youtube' | 'playlists' | 'albums' | 'artists';

export default function Library() {
  const { liked, history, playlists, saved, createPlaylist } = useLibrary();
  const ytSignedIn = useYtAccount((s) => s.signedIn);
  const [tab, setTab] = useState<Tab>(ytSignedIn ? 'youtube' : 'playlists');
  const nav = useNavigate();
  useEffect(() => {
    if (ytSignedIn) setTab('youtube');
    else setTab((t) => (t === 'youtube' ? 'playlists' : t));
  }, [ytSignedIn]);
  const tabs: Tab[] = ytSignedIn ? ['youtube', 'playlists', 'albums', 'artists'] : ['playlists', 'albums', 'artists'];
  const tabName: Record<Tab, string> = { youtube: 'YouTube Music', playlists: 'Playlists', albums: 'Albums', artists: 'Artists' };

  const albums = saved.filter((s) => s.type === 'album' || s.type === 'podcast' || s.type === 'playlist');
  const artists = saved.filter((s) => s.type === 'artist');

  return (
    <div className="page">
      <h1 className="page-title">Library</h1>
      <div className="lib-tiles">
        <Link to="/library/liked" className="lib-tile">
          <span className="lib-icon">
            <Heart size={18} />
          </span>
          <span>
            <strong>Liked songs</strong>
            <small className="num">{liked.length}</small>
          </span>
        </Link>
        <Link to="/library/history" className="lib-tile">
          <span className="lib-icon">
            <History size={18} />
          </span>
          <span>
            <strong>History</strong>
            <small className="num">{history.length}</small>
          </span>
        </Link>
      </div>

      <div className="chips">
        {tabs.map((t) => (
          <button key={t} className={`chip ${tab === t ? 'active' : ''}`} onClick={() => setTab(t)} aria-pressed={tab === t}>
            {tabName[t]}
          </button>
        ))}
      </div>

      {tab === 'youtube' && <YouTubeLibrary />}

      {tab === 'playlists' && (
        <div className="grid">
          <button
            className="card new-card"
            onClick={async () => {
              const name = await askText({ title: 'New playlist', label: 'Name', confirm: 'Create' });
              if (name) nav(`/library/playlist/${createPlaylist(name)}`);
            }}
          >
            <div className="card-art">
              <Plus size={24} />
            </div>
            <div className="card-title">New playlist</div>
          </button>
          {playlists.map((p) => (
            <Link key={p.id} to={`/library/playlist/${p.id}`} className="card">
              <div className="card-art">
                <Mosaic thumbs={p.tracks.map((t) => t.thumbnail)} />
              </div>
              <div className="card-title">{p.name}</div>
              <div className="card-sub">{p.tracks.length} {p.tracks.length === 1 ? 'song' : 'songs'}</div>
            </Link>
          ))}
        </div>
      )}
      {tab === 'albums' && (
        <div className="grid">
          {albums.map((a) => (
            <Card key={a.id} item={a} />
          ))}
          {!albums.length && <p className="muted empty-line">Albums and playlists you save show up here</p>}
        </div>
      )}
      {tab === 'artists' && (
        <div className="grid">
          {artists.map((a) => (
            <Card key={a.id} item={a} />
          ))}
          {!artists.length && <p className="muted empty-line">Artists you follow show up here</p>}
        </div>
      )}

    </div>
  );
}

/** The signed-in YouTube Music account's own library */
function YouTubeLibrary() {
  const { data, loading, error } = useApi(() => ytApi.playlists(), []);
  return (
    <>
      <div className="lib-tiles yt-tiles">
        <Link to="/playlist/LM" className="lib-tile">
          <span className="lib-icon">
            <Heart size={18} />
          </span>
          <span>
            <strong>Liked music</strong>
            <small>On YouTube Music</small>
          </span>
        </Link>
        <Link to="/library/youtube-history" className="lib-tile">
          <span className="lib-icon">
            <History size={18} />
          </span>
          <span>
            <strong>History</strong>
            <small>All your devices</small>
          </span>
        </Link>
      </div>
      {loading && !data ? (
        <Loading />
      ) : error ? (
        <ErrorBox error={error} />
      ) : (
        <div className="grid">
          {data?.items.filter((p) => p.id !== 'LM' && p.id !== 'VLLM').map((p) => <Card key={p.id} item={p} />)}
          {!data?.items.length && <p className="muted empty-line">Playlists on your YouTube Music account show up here</p>}
        </div>
      )}
    </>
  );
}

export function YouTubeHistoryPage() {
  const { data, loading, error } = useApi(() => ytApi.history(), []);
  return (
    <div className="page">
      <h1 className="page-title">History</h1>
      <p className="muted page-note">Played on YouTube Music, on any of your devices</p>
      {loading && !data ? (
        <Loading />
      ) : error ? (
        <ErrorBox error={error} />
      ) : (
        <div className="list">
          {data?.items.map((t, i) => <TrackRow key={`${t.id}:${i}`} item={t} />)}
          {!data?.items.length && <p className="muted note">Nothing played yet</p>}
        </div>
      )}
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
        meta={<span className="num">{liked.length} songs{total ? ` · ${fmtTime(total)}` : ''}</span>}
        actions={<TrackActions tracks={liked} />}
      />
      <div className="list">
        {liked.map((t) => (
          <TrackRow key={t.id} item={t} list={liked} />
        ))}
        {!liked.length && <p className="muted note">Songs you like show up here</p>}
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
          <button
            className="btn"
            onClick={async () => (await askConfirm({ title: 'Clear listening history?', confirm: 'Clear', danger: true })) && clearHistory()}
          >
            <Trash2 size={16} /> Clear
          </button>
        )}
      </div>
      <div className="list">
        {history.map((t) => (
          <TrackRow key={t.id} item={t} />
        ))}
        {!history.length && <p className="muted note">Songs you play show up here</p>}
      </div>
    </div>
  );
}

export function LocalPlaylistPage() {
  const { id = '' } = useParams();
  const pl = useLibrary((s) => s.playlists.find((p) => p.id === id));
  const { renamePlaylist, deletePlaylist } = useLibrary();
  const nav = useNavigate();
  if (!pl) return <div className="page muted">This playlist doesn't exist</div>;
  const total = pl.tracks.reduce((a, t) => a + parseDuration(t.duration), 0);
  return (
    <div className="page">
      <CollectionHeader
        thumbnail={pl.tracks[0]?.thumbnail ?? ''}
        kind="Your playlist"
        title={pl.name}
        meta={<span className="num">{pl.tracks.length} {pl.tracks.length === 1 ? 'song' : 'songs'}{total ? ` · ${fmtTime(total)}` : ''}</span>}
        actions={
          <>
            <TrackActions tracks={pl.tracks} />
            <button
              className="icon-btn round-btn"
              aria-label="Rename"
              onClick={async () => {
                const n = await askText({ title: 'Rename playlist', label: 'Name', initial: pl.name });
                if (n) renamePlaylist(pl.id, n);
              }}
            >
              <Pencil size={16} />
            </button>
            <button
              className="icon-btn round-btn"
              aria-label="Delete playlist"
              onClick={async () => {
                if (await askConfirm({ title: `Delete “${pl.name}”?`, body: "This can't be undone.", confirm: 'Delete', danger: true })) {
                  deletePlaylist(pl.id);
                  nav('/library');
                }
              }}
            >
              <Trash2 size={16} />
            </button>
          </>
        }
      />
      <div className="list">
        {pl.tracks.map((t, i) => (
          <TrackRow key={t.id + i} item={t} list={pl.tracks} playlistCtx={{ id: pl.id, index: i }} />
        ))}
        {!pl.tracks.length && <p className="muted note">Add songs from any song’s menu</p>}
      </div>
    </div>
  );
}
