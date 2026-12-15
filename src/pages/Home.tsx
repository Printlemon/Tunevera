import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { api, useApi } from '../api';
import { ErrorBox, Shelf, Skeleton, TrackRow } from '../components/common';
import { useLibrary } from '../store/library';
import type { Section } from '../types';

export default function Home() {
  const [chip, setChip] = useState<string | undefined>();
  const { data, loading, error } = useApi(() => api.home(chip), [chip]);
  const [more, setMore] = useState<Section[]>([]);
  const [cont, setCont] = useState<string | undefined>();
  const sentinel = useRef<HTMLDivElement>(null);
  const history = useLibrary((s) => s.history);

  useEffect(() => {
    setMore([]);
    setCont(data?.continuation);
  }, [data]);

  // infinite scroll for further home shelves
  useEffect(() => {
    if (!cont || !sentinel.current) return;
    let busy = false;
    const io = new IntersectionObserver(async ([e]) => {
      if (!e.isIntersecting || busy) return;
      busy = true;
      try {
        const r = await api.homeMore(cont);
        setMore((m) => [...m, ...r.sections]);
        setCont(r.continuation);
      } catch {
        setCont(undefined);
      }
      busy = false;
    });
    io.observe(sentinel.current);
    return () => io.disconnect();
  }, [cont]);

  return (
    <div className="page">
      <h1 className="page-title">Home</h1>
      {!!data?.chips.length && (
        <div className="chips">
          <button className={`chip ${!chip ? 'active' : ''}`} onClick={() => setChip(undefined)} aria-pressed={!chip}>
            All
          </button>
          {data.chips.map((c) => (
            <button
              key={c.params}
              className={`chip ${chip === c.params ? 'active' : ''}`}
              aria-pressed={chip === c.params}
              onClick={() => setChip(chip === c.params ? undefined : c.params)}
            >
              {c.title}
            </button>
          ))}
        </div>
      )}

      {!chip && history.length > 0 && (
        <section className="shelf">
          <div className="shelf-head">
            <h2>Recently played</h2>
            <Link className="text-btn" to="/library/history">
              See all
            </Link>
          </div>
          <div className="quick-grid">
            {history.slice(0, 12).map((t) => (
              <TrackRow key={t.id} item={t} />
            ))}
          </div>
        </section>
      )}

      {loading && !data && <Skeleton />}
      {error && <ErrorBox error={error} />}
      {data?.sections.map((s, i) => <Shelf key={i + s.title} section={s} />)}
      {more.map((s, i) => (
        <Shelf key={'m' + i + s.title} section={s} />
      ))}
      {data && data.sections.length < 3 && !cont && (
        <p className="muted note">YouTube Music shows a shorter home feed in some regions. Search and Explore have everything.</p>
      )}
      <div ref={sentinel} style={{ height: 1 }} />
    </div>
  );
}
