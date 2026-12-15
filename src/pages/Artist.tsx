import { useState } from 'react';
import { useParams } from 'react-router-dom';
import { BookmarkCheck, BookmarkPlus, Radio, Shuffle } from 'lucide-react';
import { api, useApi } from '../api';
import { ErrorBox, Loading, Shelf, TrackRow } from '../components/common';
import { useLibrary } from '../store/library';
import { usePlayer } from '../store/player';
import { hiRes, isPlayable } from '../types';

export default function Artist() {
  const { id = '' } = useParams();
  const { data, loading, error } = useApi(() => api.artist(id), [id]);
  const saved = useLibrary((s) => s.saved.some((x) => x.id === id));
  const toggleSaved = useLibrary((s) => s.toggleSaved);
  const { playRadio } = usePlayer();
  const [bio, setBio] = useState(false);

  if (loading && !data) return <Loading />;
  if (error) return <ErrorBox error={error} />;
  if (!data) return null;

  const songs = data.sections.find((s) => s.layout === 'list' && s.items.every(isPlayable));
  const rest = data.sections.filter((s) => s !== songs);

  return (
    <div className="page artist-page">
      <header className="artist-hero">
        {data.thumbnail && <div className="artist-bg" style={{ backgroundImage: `url("${hiRes(data.thumbnail, 1200)}")` }} />}
        <div className="artist-hero-inner">
          <h1>{data.name}</h1>
          {data.subscribers && <div className="artist-sub num">{data.subscribers} subscribers</div>}
          <div className="row-btns">
            {data.shuffleId && (
              <button className="btn primary lg" onClick={() => playRadio({ playlistId: data.shuffleId })}>
                <Shuffle size={16} /> Shuffle
              </button>
            )}
            {data.radioId && (
              <button className="btn lg" onClick={() => playRadio({ playlistId: data.radioId })}>
                <Radio size={16} /> Radio
              </button>
            )}
            <button
              className={`btn lg ${saved ? 'on' : ''}`}
              onClick={() =>
                toggleSaved({
                  type: 'artist',
                  id,
                  title: data.name,
                  subtitle: data.subscribers ? `${data.subscribers} subscribers` : 'Artist',
                  artists: [],
                  thumbnail: data.thumbnail,
                  playlistId: data.radioId,
                })
              }
            >
              {saved ? <BookmarkCheck size={16} /> : <BookmarkPlus size={16} />} {saved ? 'Following' : 'Follow'}
            </button>
          </div>
        </div>
      </header>

      {songs && (
        <section className="shelf">
          <h2>{songs.title || 'Top songs'}</h2>
          <div className="list">
            {songs.items.map((t, i) => (
              <TrackRow key={t.id} item={t} index={i} list={songs.items} />
            ))}
          </div>
        </section>
      )}
      {rest.map((s, i) => (
        <Shelf key={i} section={s} />
      ))}
      {data.description && (
        <section className="shelf">
          <h2>About</h2>
          <p className={`bio ${bio ? 'open' : ''}`} onClick={() => setBio(!bio)}>
            {data.description}
          </p>
        </section>
      )}
    </div>
  );
}
