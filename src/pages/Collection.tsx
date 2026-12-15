import { useEffect, useState, type ReactNode } from 'react';
import { useParams } from 'react-router-dom';
import { BookmarkCheck, BookmarkPlus, ListEnd, ListPlus, Play, Radio, Shuffle } from 'lucide-react';
import { api, useApi } from '../api';
import { Artists, ErrorBox, Img, Loading, Shelf, TrackRow } from '../components/common';
import { useLibrary } from '../store/library';
import { usePlayer } from '../store/player';
import { useUi } from '../store/ui';
import { fmtTime, parseDuration, type Collection as C, type Item } from '../types';

export function CollectionHeader({
  thumbnail,
  kind,
  title,
  meta,
  description,
  actions,
}: {
  thumbnail: string;
  kind: string;
  title: string;
  meta: ReactNode;
  description?: string;
  actions: ReactNode;
}) {
  const [more, setMore] = useState(false);
  return (
    <header className="col-head">
      <Img src={thumbnail} className="col-art" />
      <div className="col-info">
        <div className="col-kind">{kind}</div>
        <h1>{title}</h1>
        <div className="col-meta">{meta}</div>
        {description && (
          <p className={`col-desc ${more ? 'open' : ''}`} onClick={() => setMore(!more)}>
            {description}
          </p>
        )}
        <div className="row-btns">{actions}</div>
      </div>
    </header>
  );
}

export function TrackActions({ tracks, saveItem, radioId }: { tracks: Item[]; saveItem?: Item; radioId?: string }) {
  const { playList, addToQueue, playRadio } = usePlayer();
  const saved = useLibrary((s) => (saveItem ? s.saved.some((x) => x.id === saveItem.id) : false));
  const toggleSaved = useLibrary((s) => s.toggleSaved);
  const setAdd = useUi((s) => s.setAddToPlaylist);
  return (
    <>
      <button className="btn primary lg" onClick={() => playList(tracks, 0, { radioId })} disabled={!tracks.length}>
        <Play size={16} fill="currentColor" strokeWidth={0} /> Play
      </button>
      <button className="btn lg" onClick={() => playList(tracks, 0, { shuffle: true })} disabled={!tracks.length}>
        <Shuffle size={16} /> Shuffle
      </button>
      {radioId && (
        <button className="icon-btn round-btn" aria-label="Radio" onClick={() => playRadio({ playlistId: radioId })}>
          <Radio size={16} />
        </button>
      )}
      <button className="icon-btn round-btn" aria-label="Add to queue" onClick={() => addToQueue(tracks)} disabled={!tracks.length}>
        <ListEnd size={16} />
      </button>
      <button className="icon-btn round-btn" aria-label="Add to playlist" onClick={() => setAdd(tracks)} disabled={!tracks.length}>
        <ListPlus size={16} />
      </button>
      {saveItem && (
        <button className={`icon-btn round-btn ${saved ? 'on' : ''}`} aria-label={saved ? 'Remove from library' : 'Save to library'} aria-pressed={saved} onClick={() => toggleSaved(saveItem)}>
          {saved ? <BookmarkCheck size={16} /> : <BookmarkPlus size={16} />}
        </button>
      )}
    </>
  );
}

export default function Collection({ kind }: { kind: 'album' | 'playlist' }) {
  const { id = '' } = useParams();
  const { data, loading, error } = useApi(() => (kind === 'album' ? api.album(id) : api.playlist(id)), [id, kind]);
  const [tracks, setTracks] = useState<Item[]>([]);
  const [cont, setCont] = useState<string>();
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    setTracks(data?.tracks || []);
    setCont(data?.continuation);
  }, [data]);

  if (loading && !data) return <Loading />;
  if (error) return <ErrorBox error={error} />;
  if (!data) return null;

  const total = tracks.reduce((a, t) => a + parseDuration(t.duration), 0);
  const saveItem: Item = {
    type: data.kind === 'album' ? 'album' : 'playlist',
    id: data.kind === 'album' ? data.id : data.id,
    title: data.title,
    subtitle: [data.subtitle, data.artists.map((a) => a.name).join(', ')].filter(Boolean).join(' • '),
    artists: data.artists,
    thumbnail: data.thumbnail,
    playlistId: data.playlistId,
  };
  const loadMore = async () => {
    if (!cont) return;
    setBusy(true);
    try {
      const r = await api.playlistMore(id, cont);
      setTracks((t) => [...t, ...r.tracks]);
      setCont(r.continuation);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="page">
      <CollectionHeader
        thumbnail={data.thumbnail}
        kind={(data.subtitle.split(' • ')[0] || kind).toString()}
        title={data.title}
        description={data.description}
        meta={<Meta data={data} count={tracks.length} total={total} />}
        actions={<TrackActions tracks={tracks} saveItem={saveItem} />}
      />
      <div className="list numbered">
        {tracks.map((t, i) => (
          <TrackRow key={t.id + i} item={t} index={i} showIndex={kind === 'album'} showArt={kind !== 'album'} list={tracks} />
        ))}
      </div>
      {cont && (
        <div className="center">
          <button className="btn" onClick={loadMore} disabled={busy}>
            {busy ? 'Loading' : 'Load more'}
          </button>
        </div>
      )}
      {data.related.map((s, i) => (
        <Shelf key={i} section={s} />
      ))}
    </div>
  );
}

function Meta({ data, count, total }: { data: C; count: number; total: number }) {
  const rest = data.subtitle.split(' • ').slice(1).join(' • ');
  return (
    <>
      {data.artists.length > 0 && (
        <strong>
          <Artists refs={data.artists} />
        </strong>
      )}
      {rest && <span>{rest}</span>}
      <span className="num">
        {data.secondSubtitle || `${count} songs${total ? ' · ' + fmtTime(total) : ''}`}
      </span>
    </>
  );
}
