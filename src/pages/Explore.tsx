import { useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { api, useApi } from '../api';
import { Card, ErrorBox, Shelf, Skeleton } from '../components/common';

export default function Explore() {
  const ex = useApi(() => api.explore(), []);
  const moods = useApi(() => api.moods(), []);
  const nav = useNavigate();
  return (
    <div className="page">
      <h1 className="page-title">Explore</h1>
      {ex.loading && !ex.data && <Skeleton />}
      {ex.data?.sections.map((s, i) => <Shelf key={i} section={s} />)}
      {ex.error && <ErrorBox error={ex.error} />}
      {moods.data?.groups.map((g) => (
        <section className="shelf" key={g.title}>
          <h2>{g.title}</h2>
          <div className="mood-grid">
            {g.items.map((m) => (
              <button
                key={m.params}
                className="mood"
                style={{ ['--mood' as any]: m.color }}
                onClick={() => nav(`/mood/${m.browseId}?params=${encodeURIComponent(m.params)}`)}
              >
                {m.title}
              </button>
            ))}
          </div>
        </section>
      ))}
    </div>
  );
}

export function Mood() {
  const { id = '' } = useParams();
  const [sp] = useSearchParams();
  const params = sp.get('params') || '';
  const { data, loading, error } = useApi(() => api.mood(id, params), [id, params]);
  return (
    <div className="page">
      <h1 className="page-title">{data?.title || ' '}</h1>
      {loading && <Skeleton />}
      {error && <ErrorBox error={error} />}
      {data?.sections.map((s, i) => <Shelf key={i} section={s} />)}
    </div>
  );
}

export function BrowseMore() {
  const { id = '' } = useParams();
  const [sp] = useSearchParams();
  const { data, loading, error } = useApi(() => api.browse(id, sp.get('params') || undefined), [id]);
  return (
    <div className="page">
      <h1 className="page-title">{sp.get('title') || data?.title || ' '}</h1>
      {loading && <Skeleton />}
      {error && <ErrorBox error={error} />}
      <div className="grid">
        {data?.items.map((it) => (
          <Card key={it.id} item={it} list={data.items} />
        ))}
      </div>
    </div>
  );
}
