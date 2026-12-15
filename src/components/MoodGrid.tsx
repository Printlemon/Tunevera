import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { api } from '../api';
import type { Mood } from '../types';

// One request for every mood picture, shared by Search and Explore
let artPromise: Promise<Record<string, string>> | null = null;
const loadArt = () => (artPromise ??= api.moodArt().catch(() => ((artPromise = null), {})));

function useMoodArt() {
  const [art, setArt] = useState<Record<string, string>>({});
  useEffect(() => {
    let alive = true;
    loadArt().then((a) => alive && setArt(a));
    return () => {
      alive = false;
    };
  }, []);
  return art;
}

/** Large mood and genre cards with the artwork of a matching playlist behind them */
export function MoodGrid({ items }: { items: Mood[] }) {
  const nav = useNavigate();
  const art = useMoodArt();
  return (
    <div className="mood-grid">
      {items.map((m) => (
        <MoodCard
          key={m.params}
          mood={m}
          image={art[m.params]}
          onOpen={() => nav(`/mood/${m.browseId}?params=${encodeURIComponent(m.params)}`)}
        />
      ))}
    </div>
  );
}

function MoodCard({ mood, image, onOpen }: { mood: Mood; image?: string; onOpen: () => void }) {
  const [loaded, setLoaded] = useState(false);
  return (
    <button className="mood" style={{ ['--mood' as any]: mood.color }} onClick={onOpen}>
      {image && (
        <img
          className={`mood-art ${loaded ? 'on' : ''}`}
          src={image}
          alt=""
          loading="lazy"
          decoding="async"
          onLoad={() => setLoaded(true)}
        />
      )}
      <span className="mood-title">{mood.title}</span>
    </button>
  );
}
