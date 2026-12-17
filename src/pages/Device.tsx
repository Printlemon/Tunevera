import { useEffect, useMemo, useState } from 'react';
import { FolderOpen, Play, RefreshCw, Search, Shuffle } from 'lucide-react';
import { Loading, TrackRow } from '../components/common';
import { inApp, useDevice } from '../native';
import { usePlayer } from '../store/player';

const PAGE = 300;

/** Songs stored on the phone (Android app only) */
export default function Device() {
  const { status, tracks, load } = useDevice();
  const [q, setQ] = useState('');
  const [shown, setShown] = useState(PAGE);
  const playList = usePlayer((s) => s.playList);

  useEffect(() => {
    if (status === 'idle') load();
  }, [status, load]);

  const list = useMemo(() => {
    const t = q.trim().toLowerCase();
    if (!t) return tracks;
    return tracks.filter((x) => `${x.title} ${x.subtitle} ${x.album?.name ?? ''}`.toLowerCase().includes(t));
  }, [tracks, q]);

  if (!inApp) {
    return (
      <div className="page">
        <h1 className="page-title">On this device</h1>
        <p className="muted note">Music files on your phone can be played in the Tunevera app for Android.</p>
      </div>
    );
  }

  return (
    <div className="page">
      <div className="page-head">
        <div>
          <h1 className="page-title">On this device</h1>
          {status === 'ready' && (
            <p className="page-sub num">
              {tracks.length} {tracks.length === 1 ? 'song' : 'songs'}
            </p>
          )}
        </div>
        {status === 'ready' && (
          <button className="icon-btn round-btn" aria-label="Look for new files" onClick={() => useDevice.setState({ status: 'idle' })}>
            <RefreshCw size={16} />
          </button>
        )}
      </div>

      {(status === 'idle' || status === 'loading') && <Loading label="Looking for music on your phone" />}

      {status === 'denied' && (
        <div className="device-empty">
          <FolderOpen size={28} />
          <p>Tunevera needs permission to see the music on your phone.</p>
          <button className="btn primary" onClick={() => useDevice.setState({ status: 'idle' })}>
            Allow access
          </button>
        </div>
      )}

      {status === 'ready' && !tracks.length && (
        <div className="device-empty">
          <FolderOpen size={28} />
          <p>No music files were found on this phone.</p>
        </div>
      )}

      {status === 'ready' && tracks.length > 0 && (
        <>
          <div className="device-actions">
            <button className="btn primary lg" onClick={() => playList(list, 0)} disabled={!list.length}>
              <Play size={16} fill="currentColor" strokeWidth={0} /> Play
            </button>
            <button className="btn lg" onClick={() => playList(list, 0, { shuffle: true })} disabled={!list.length}>
              <Shuffle size={16} /> Shuffle
            </button>
            <label className="device-filter">
              <Search size={16} aria-hidden />
              <input
                value={q}
                onChange={(e) => {
                  setQ(e.target.value);
                  setShown(PAGE);
                }}
                placeholder="Filter songs"
                aria-label="Filter songs"
                type="search"
              />
            </label>
          </div>
          <div className="list">
            {list.slice(0, shown).map((t) => (
              <TrackRow key={t.id} item={t} list={list} />
            ))}
            {!list.length && <p className="muted note">Nothing matches “{q}”</p>}
          </div>
          {list.length > shown && (
            <button className="btn more-btn" onClick={() => setShown(shown + PAGE)}>
              Show more
            </button>
          )}
        </>
      )}
    </div>
  );
}
