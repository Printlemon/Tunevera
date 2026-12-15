import { useEffect, useRef, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { Clock, Play, Radio, Search as SearchIcon, X } from 'lucide-react';
import { api, useApi } from '../api';
import { Card, ErrorBox, Img, Loading, TrackRow } from '../components/common';
import { linkFor } from '../hooks';
import { useLibrary } from '../store/library';
import { usePlayer } from '../store/player';
import type { Item } from '../types';

const FILTERS = [
  ['', 'All'],
  ['songs', 'Songs'],
  ['videos', 'Videos'],
  ['albums', 'Albums'],
  ['artists', 'Artists'],
  ['playlists', 'Playlists'],
  ['podcasts', 'Podcasts'],
] as const;

export function SearchBox({ autoFocus }: { autoFocus?: boolean }) {
  const [params] = useSearchParams();
  const nav = useNavigate();
  const [q, setQ] = useState(params.get('q') || '');
  const [focus, setFocus] = useState(false);
  const [sugg, setSugg] = useState<{ queries: string[]; items: Item[] }>({ queries: [], items: [] });
  const [sel, setSel] = useState(-1);
  const { searches, addSearch, removeSearch } = useLibrary();
  const input = useRef<HTMLInputElement>(null);

  useEffect(() => setQ(params.get('q') || ''), [params.get('q')]);

  useEffect(() => {
    if (!q.trim()) return setSugg({ queries: [], items: [] });
    const t = setTimeout(() => api.suggest(q).then(setSugg).catch(() => {}), 180);
    return () => clearTimeout(t);
  }, [q]);

  const go = (text: string) => {
    if (!text.trim()) return;
    addSearch(text.trim());
    setFocus(false);
    input.current?.blur();
    const f = params.get('filter');
    nav(`/search?q=${encodeURIComponent(text.trim())}${f ? `&filter=${f}` : ''}`);
  };

  const list = q.trim() ? sugg.queries : searches.slice(0, 8);

  return (
    <div className={`search-box ${focus ? 'focus' : ''}`}>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          go(sel >= 0 && list[sel] ? list[sel] : q);
        }}
      >
        <SearchIcon size={16} className="search-icon" />
        <input
          ref={input}
          value={q}
          autoFocus={autoFocus}
          placeholder="Search"
          onChange={(e) => {
            setQ(e.target.value);
            setSel(-1);
          }}
          onFocus={() => setFocus(true)}
          onBlur={() => setTimeout(() => setFocus(false), 150)}
          onKeyDown={(e) => {
            if (e.key === 'ArrowDown') setSel((s) => Math.min(s + 1, list.length - 1));
            if (e.key === 'ArrowUp') setSel((s) => Math.max(s - 1, -1));
            if (e.key === 'Escape') input.current?.blur();
          }}
          aria-label="Search"
        />
        {q && (
          <button type="button" className="icon-btn" onClick={() => (setQ(''), input.current?.focus())} aria-label="Clear">
            <X size={16} />
          </button>
        )}
        <kbd className="search-kbd desktop-only" aria-hidden>
          /
        </kbd>
      </form>
      {focus && (list.length > 0 || sugg.items.length > 0) && (
        <div className="suggest">
          {list.map((s, i) => (
            <div key={s} className={`sg-row ${i === sel ? 'sel' : ''}`} onMouseDown={() => go(s)}>
              {q.trim() ? <SearchIcon size={16} /> : <Clock size={16} />}
              <span>{s}</span>
              {!q.trim() && (
                <button
                  className="icon-btn"
                  onMouseDown={(e) => {
                    e.stopPropagation();
                    removeSearch(s);
                  }}
                  aria-label="Remove"
                >
                  <X size={14} />
                </button>
              )}
            </div>
          ))}
          {sugg.items.slice(0, 4).map((it) => (
            <div
              key={it.id}
              className="sg-row item"
              onMouseDown={() => {
                setFocus(false);
                if (it.type === 'song' || it.type === 'video') usePlayer.getState().playTrack(it);
                else nav(linkFor(it));
              }}
            >
              <Img src={it.thumbnail} round={it.type === 'artist'} />
              <div>
                <div>{it.title}</div>
                <small className="muted">{it.subtitle}</small>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

export default function Search() {
  const [params, setParams] = useSearchParams();
  const q = params.get('q') || '';
  const filter = params.get('filter') || '';
  const { data, loading, error } = useApi(() => (q ? api.search(q, filter || undefined) : Promise.resolve(null)), [q, filter]);
  const [extra, setExtra] = useState<Item[]>([]);
  const [cont, setCont] = useState<string>();
  const nav = useNavigate();
  const { playRadio, playTrack } = usePlayer();

  useEffect(() => {
    setExtra([]);
    setCont(data?.continuation);
  }, [data]);

  const items = [...(data?.items || []), ...extra];
  const tracks = items.filter((i) => i.type === 'song' || i.type === 'video' || i.type === 'episode');
  const others = items.filter((i) => !tracks.includes(i));
  const gridFilter = filter && !['songs', 'videos', 'podcasts'].includes(filter);

  return (
    <div className="page">
      <div className="mobile-only" style={{ marginBottom: 16 }}>
        <SearchBox autoFocus={!q} />
      </div>
      {q && (
        <div className="chips">
          {FILTERS.map(([f, label]) => (
            <button
              key={f}
              className={`chip ${filter === f ? 'active' : ''}`}
              aria-pressed={filter === f}
              onClick={() => setParams(f ? { q, filter: f } : { q })}
            >
              {label}
            </button>
          ))}
        </div>
      )}
      {!q && <SearchHome />}
      {loading && q && <Loading label="Searching" />}
      {error && <ErrorBox error={error} />}
      {data && !loading && (
        <>
          {data.top && !filter && (
            <section className="top-result">
              <h2>Top result</h2>
              <div className="top-card" onClick={() => (data.top!.type === 'song' ? playTrack(data.top!) : nav(linkFor(data.top!)))}>
                <Img src={data.top.thumbnail} round={data.top.type === 'artist'} />
                <div className="top-info">
                  <div className="top-title">{data.top.title}</div>
                  <div className="muted">{data.top.subtitle}</div>
                  <div className="row-btns">
                    {data.top.mixPlaylistId && (
                      <button
                        className="btn"
                        onClick={(e) => {
                          e.stopPropagation();
                          playRadio({ playlistId: data.top!.mixPlaylistId });
                        }}
                      >
                        <Radio size={16} /> Radio
                      </button>
                    )}
                    {data.top.type === 'song' && (
                      <button className="btn primary">
                        <Play size={16} fill="currentColor" strokeWidth={0} /> Play
                      </button>
                    )}
                  </div>
                </div>
              </div>
            </section>
          )}
          {!items.length && <p className="muted note">Nothing found for “{q}”</p>}
          {gridFilter ? (
            <div className="grid">
              {items.map((it) => (
                <Card key={it.id} item={it} />
              ))}
            </div>
          ) : (
            <>
              {tracks.length > 0 && (
                <section className="shelf">
                  {!filter && <h2>Songs and videos</h2>}
                  <div className="list">
                    {tracks.map((t) => (
                      <TrackRow key={t.id} item={t} />
                    ))}
                  </div>
                </section>
              )}
              {others.length > 0 && (
                <section className="shelf">
                  <h2>Artists, albums and playlists</h2>
                  <div className="grid">
                    {others.map((it) => (
                      <Card key={it.id} item={it} />
                    ))}
                  </div>
                </section>
              )}
            </>
          )}
          {cont && (
            <div className="center">
              <button
                className="btn"
                onClick={async () => {
                  const r = await api.searchMore(cont);
                  setExtra((e) => [...e, ...r.items]);
                  setCont(r.continuation);
                }}
              >
                Load more
              </button>
            </div>
          )}
        </>
      )}
    </div>
  );
}

function SearchHome() {
  const { data } = useApi(() => api.moods(), []);
  const nav = useNavigate();
  const first = data?.groups.slice(0, 2) ?? [];
  return (
    <>
      {first.map((g) => (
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
    </>
  );
}
