import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  ChevronDown,
  Heart,
  ListMusic,
  Loader2,
  MicVocal,
  Moon,
  MoreVertical,
  Pause,
  Play,
  Repeat,
  Repeat1,
  Shuffle,
  SkipBack,
  SkipForward,
  Sparkles,
  Trash2,
  Tv,
  Volume1,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import { usePlayer } from '../store/player';
import { useLibrary } from '../store/library';
import { useUi } from '../store/ui';
import { api, useApi } from '../api';
import { fmtTime, hiRes, parseDuration, artistNames, type Item } from '../types';
import { Artists, Equalizer, Img, Shelf } from './common';

// ------------------------------------------------------------------ shared bits

export function SeekBar({ compact }: { compact?: boolean }) {
  const time = usePlayer((s) => s.time);
  const duration = usePlayer((s) => s.duration);
  const cur = usePlayer((s) => s.queue[s.index]);
  const seek = usePlayer((s) => s.seek);
  const [drag, setDrag] = useState<number | null>(null);
  const dur = duration || parseDuration(cur?.duration);
  const v = drag ?? time;
  const pct = dur ? (v / dur) * 100 : 0;
  return (
    <div className={`seek ${compact ? 'compact' : ''}`}>
      {!compact && <span className="time">{fmtTime(v)}</span>}
      <input
        type="range"
        min={0}
        max={dur || 1}
        step={0.1}
        value={v}
        style={{ ['--pct' as any]: `${pct}%` }}
        onChange={(e) => setDrag(+e.target.value)}
        onPointerUp={() => {
          if (drag != null) seek(drag);
          setDrag(null);
        }}
        onKeyUp={() => {
          if (drag != null) seek(drag);
          setDrag(null);
        }}
        aria-label="Seek"
      />
      {!compact && <span className="time">{fmtTime(dur)}</span>}
    </div>
  );
}

function PlayButton({ size = 22, big }: { size?: number; big?: boolean }) {
  const playing = usePlayer((s) => s.playing);
  const buffering = usePlayer((s) => s.buffering);
  const toggle = usePlayer((s) => s.toggle);
  return (
    <button className={`play-btn ${big ? 'big' : ''}`} onClick={toggle} aria-label={playing ? 'Pause' : 'Play'}>
      {buffering && playing ? (
        <Loader2 size={size} className="spin" />
      ) : playing ? (
        <Pause size={size} fill="currentColor" />
      ) : (
        <Play size={size} fill="currentColor" />
      )}
    </button>
  );
}

function Controls({ big }: { big?: boolean }) {
  const { next, prev, shuffle, repeat, toggleShuffle, cycleRepeat } = usePlayer();
  const sz = big ? 26 : 20;
  return (
    <div className={`controls ${big ? 'big' : ''}`}>
      <button className={`icon-btn ${shuffle ? 'on' : ''}`} onClick={toggleShuffle} aria-label="Shuffle">
        <Shuffle size={big ? 22 : 18} />
      </button>
      <button className="icon-btn" onClick={prev} aria-label="Previous">
        <SkipBack size={sz} fill="currentColor" />
      </button>
      <PlayButton size={big ? 30 : 22} big={big} />
      <button className="icon-btn" onClick={() => next()} aria-label="Next">
        <SkipForward size={sz} fill="currentColor" />
      </button>
      <button className={`icon-btn ${repeat !== 'off' ? 'on' : ''}`} onClick={cycleRepeat} aria-label={`Repeat ${repeat}`}>
        {repeat === 'one' ? <Repeat1 size={big ? 22 : 18} /> : <Repeat size={big ? 22 : 18} />}
      </button>
    </div>
  );
}

function Volume() {
  const { volume, muted, setVolume, toggleMute } = usePlayer();
  const v = muted ? 0 : volume;
  const Icon = v === 0 ? VolumeX : v < 50 ? Volume1 : Volume2;
  return (
    <div className="volume">
      <button className="icon-btn" onClick={toggleMute} aria-label="Mute">
        <Icon size={20} />
      </button>
      <input
        type="range"
        min={0}
        max={100}
        value={v}
        style={{ ['--pct' as any]: `${v}%` }}
        onChange={(e) => setVolume(+e.target.value)}
        aria-label="Volume"
      />
    </div>
  );
}

function LikeButton({ item, size = 20 }: { item: Item; size?: number }) {
  const liked = useLibrary((s) => s.liked.some((x) => x.id === item.id));
  const toggle = useLibrary((s) => s.toggleLike);
  return (
    <button className={`icon-btn like-btn ${liked ? 'on' : ''}`} onClick={() => toggle(item)} aria-label="Like">
      <Heart size={size} fill={liked ? 'currentColor' : 'none'} />
    </button>
  );
}

// ------------------------------------------------------------------ bottom bar

export function PlayerBar() {
  const cur = usePlayer((s) => s.queue[s.index]);
  const open = usePlayer((s) => s.setNowPlaying);
  const openMenu = useUi((s) => s.openMenu);
  if (!cur) return null;
  return (
    <div className="player-bar">
      <SeekBar compact />
      <div className="pb-inner">
        <div className="pb-left" onClick={() => open(true)}>
          <Img src={cur.thumbnail} className="pb-art" />
          <div className="pb-meta">
            <div className="pb-title">{cur.title}</div>
            <div className="pb-sub" onClick={(e) => e.stopPropagation()}>
              <Artists refs={cur.artists} fallback={cur.subtitle} />
            </div>
          </div>
          <span className="desktop-only" onClick={(e) => e.stopPropagation()}>
            <LikeButton item={cur} />
          </span>
        </div>
        <div className="pb-center desktop-only">
          <Controls />
          <SeekTimes />
        </div>
        <div className="pb-right">
          <span className="desktop-only">
            <Volume />
          </span>
          <button className="icon-btn desktop-only" onClick={(e) => openMenu(cur, e)} aria-label="More">
            <MoreVertical size={20} />
          </button>
          <button className="icon-btn desktop-only" onClick={() => open(true)} aria-label="Queue">
            <ListMusic size={20} />
          </button>
          <span className="mobile-only">
            <LikeButton item={cur} />
          </span>
          <span className="mobile-only">
            <PlayButton />
          </span>
        </div>
      </div>
    </div>
  );
}

function SeekTimes() {
  const time = usePlayer((s) => s.time);
  const duration = usePlayer((s) => s.duration);
  const cur = usePlayer((s) => s.queue[s.index]);
  return (
    <div className="pb-times">
      {fmtTime(time)} / {fmtTime(duration || parseDuration(cur?.duration))}
    </div>
  );
}

// ------------------------------------------------------------------ now playing

type Tab = 'queue' | 'lyrics' | 'related';

export function NowPlaying() {
  const open = usePlayer((s) => s.nowPlayingOpen);
  const setOpen = usePlayer((s) => s.setNowPlaying);
  const cur = usePlayer((s) => s.queue[s.index]);
  const videoMode = usePlayer((s) => s.videoMode);
  const setVideoMode = usePlayer((s) => s.setVideoMode);
  const sleepAt = usePlayer((s) => s.sleepAt);
  const openMenu = useUi((s) => s.openMenu);
  const [tab, setTab] = useState<Tab>('queue');
  const [sleepOpen, setSleepOpen] = useState(false);

  useEffect(() => {
    if (!open) return;
    const k = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false);
    addEventListener('keydown', k);
    return () => removeEventListener('keydown', k);
  }, [open]);

  if (!open || !cur) return null;
  const art = hiRes(cur.thumbnail, 1080);
  return (
    <div className="np" role="dialog" aria-label="Now playing">
      <div className="np-bg" style={{ backgroundImage: `url("${art}")` }} />
      <div className="np-top">
        <button className="icon-btn" onClick={() => setOpen(false)} aria-label="Close">
          <ChevronDown size={28} />
        </button>
        <div className="np-from">Now playing</div>
        <div className="np-top-actions">
          <button
            className={`icon-btn ${videoMode ? 'on' : ''}`}
            onClick={() => setVideoMode(!videoMode)}
            title="Show video"
            aria-label="Toggle video"
          >
            <Tv size={20} />
          </button>
          <div className="rel">
            <button
              className={`icon-btn ${sleepAt ? 'on' : ''}`}
              onClick={() => setSleepOpen(!sleepOpen)}
              title="Sleep timer"
              aria-label="Sleep timer"
            >
              <Moon size={20} />
            </button>
            {sleepOpen && <SleepMenu onClose={() => setSleepOpen(false)} />}
          </div>
          <button className="icon-btn" onClick={(e) => openMenu(cur, e)} aria-label="More">
            <MoreVertical size={20} />
          </button>
        </div>
      </div>
      <div className="np-body">
        <div className="np-left">
          {videoMode ? <VideoSlot /> : <Img src={art} className="np-art" />}
          <div className="np-meta">
            <div className="np-titles">
              <h1>{cur.title}</h1>
              <div className="np-artist" onClick={() => setOpen(false)}>
                <Artists refs={cur.artists} fallback={cur.subtitle} />
                {cur.album?.id && (
                  <>
                    {' · '}
                    <Link className="link" to={`/album/${cur.album.id}`}>
                      {cur.album.name}
                    </Link>
                  </>
                )}
              </div>
            </div>
            <LikeButton item={cur} size={24} />
          </div>
          <SeekBar />
          <Controls big />
          <div className="np-volume desktop-only">
            <Volume />
          </div>
        </div>
        <div className="np-right">
          <div className="tabs">
            {(['queue', 'lyrics', 'related'] as Tab[]).map((t) => (
              <button key={t} className={tab === t ? 'active' : ''} onClick={() => setTab(t)}>
                {t === 'queue' ? (
                  <>
                    <ListMusic size={16} /> Up next
                  </>
                ) : t === 'lyrics' ? (
                  <>
                    <MicVocal size={16} /> Lyrics
                  </>
                ) : (
                  <>
                    <Sparkles size={16} /> Related
                  </>
                )}
              </button>
            ))}
          </div>
          <div className="tab-body">
            {tab === 'queue' && <QueueView />}
            {tab === 'lyrics' && <LyricsView item={cur} />}
            {tab === 'related' && <RelatedView id={cur.id} />}
          </div>
        </div>
      </div>
    </div>
  );
}

function SleepMenu({ onClose }: { onClose: () => void }) {
  const setSleep = usePlayer((s) => s.setSleep);
  const sleepAt = usePlayer((s) => s.sleepAt);
  const pick = (m: number | 'track' | null) => {
    setSleep(m);
    onClose();
  };
  return (
    <div className="mini-menu">
      {sleepAt && sleepAt > 0 && <div className="muted small">Ends in {Math.ceil((sleepAt - Date.now()) / 60000)} min</div>}
      {[15, 30, 45, 60, 90].map((m) => (
        <button key={m} onClick={() => pick(m)}>
          {m} minutes
        </button>
      ))}
      <button onClick={() => pick('track')}>End of track</button>
      {sleepAt && <button onClick={() => pick(null)}>Turn off</button>}
    </div>
  );
}

/** Placeholder the YouTube iframe is positioned over when video mode is on */
function VideoSlot() {
  const ref = useRef<HTMLDivElement>(null);
  const setRect = useUi((s) => s.setVideoRect);
  useLayoutEffect(() => {
    const el = ref.current!;
    const update = () => {
      const r = el.getBoundingClientRect();
      setRect({ top: r.top, left: r.left, width: r.width, height: r.height });
    };
    update();
    const ro = new ResizeObserver(update);
    ro.observe(el);
    addEventListener('resize', update);
    return () => {
      ro.disconnect();
      removeEventListener('resize', update);
      setRect(null);
    };
  }, []);
  return <div ref={ref} className="np-video" />;
}

function QueueView() {
  const queue = usePlayer((s) => s.queue);
  const index = usePlayer((s) => s.index);
  const playing = usePlayer((s) => s.playing);
  const { jump, removeAt, move, clearQueue, autoplay, setAutoplay } = usePlayer();
  const [dragFrom, setDragFrom] = useState<number | null>(null);
  const curRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    curRef.current?.scrollIntoView({ block: 'center' });
  }, []);
  return (
    <div className="queue">
      <div className="queue-tools">
        <label className="switch">
          <input type="checkbox" checked={autoplay} onChange={(e) => setAutoplay(e.target.checked)} />
          <span /> Autoplay similar
        </label>
        <button className="pill small" onClick={clearQueue}>
          <Trash2 size={14} /> Clear
        </button>
      </div>
      {queue.map((t, i) => (
        <div
          key={t.id + ':' + i}
          ref={i === index ? curRef : undefined}
          className={`q-item ${i === index ? 'current' : ''} ${i < index ? 'past' : ''}`}
          draggable
          onDragStart={() => setDragFrom(i)}
          onDragOver={(e) => e.preventDefault()}
          onDrop={() => {
            if (dragFrom != null && dragFrom !== i) move(dragFrom, i);
            setDragFrom(null);
          }}
          onClick={() => jump(i)}
        >
          <div className="q-art">
            <Img src={t.thumbnail} />
            {i === index && (
              <div className="tr-art-overlay show">
                <Equalizer paused={!playing} />
              </div>
            )}
          </div>
          <div className="tr-main">
            <div className="tr-title">{t.title}</div>
            <div className="tr-sub">{artistNames(t)}</div>
          </div>
          <div className="tr-dur">{t.duration}</div>
          {i !== index && (
            <button
              className="icon-btn"
              onClick={(e) => {
                e.stopPropagation();
                removeAt(i);
              }}
              aria-label="Remove"
            >
              <X size={16} />
            </button>
          )}
        </div>
      ))}
    </div>
  );
}

function LyricsView({ item }: { item: Item }) {
  const artist = item.artists[0]?.name || item.subtitle.split(' • ')[0];
  const title = item.title.replace(/\s*[([](official|lyric|audio|video|hd|4k|visualizer|mv)[^)\]]*[)\]]/gi, '').trim();
  const cleanTitle = artist && title.startsWith(artist + ' - ') ? title.slice(artist.length + 3) : title;
  const { data, loading, error } = useApi(
    () => api.lyrics(item.id, cleanTitle, artist, parseDuration(item.duration) || undefined),
    [item.id],
  );
  const time = usePlayer((s) => s.time);
  const seek = usePlayer((s) => s.seek);
  const box = useRef<HTMLDivElement>(null);
  const [follow, setFollow] = useState(true);

  const synced = data?.synced?.length ? data.synced : null;
  let active = -1;
  if (synced) for (let i = 0; i < synced.length; i++) if (synced[i].time <= time + 0.25) active = i;

  useEffect(() => {
    if (!follow || active < 0 || !box.current) return;
    const el = box.current.querySelector<HTMLElement>(`[data-i="${active}"]`);
    el?.scrollIntoView({ block: 'center', behavior: 'smooth' });
  }, [active, follow]);

  if (loading) return <div className="lyrics-empty">Looking for lyrics…</div>;
  if (error || !data || (!synced && !data.plain))
    return <div className="lyrics-empty">No lyrics found for this track.</div>;

  return (
    <div
      className="lyrics"
      ref={box}
      onWheel={() => setFollow(false)}
      onTouchMove={() => setFollow(false)}
    >
      {synced ? (
        synced.map((l, i) => (
          <p
            key={i}
            data-i={i}
            className={i === active ? 'active' : i < active ? 'past' : ''}
            onClick={() => {
              seek(l.time);
              setFollow(true);
            }}
          >
            {l.text || '♪'}
          </p>
        ))
      ) : (
        <div className="plain">{data.plain}</div>
      )}
      <div className="lyrics-src">
        {synced && !follow && (
          <button className="pill small" onClick={() => setFollow(true)}>
            Resume auto-scroll
          </button>
        )}
        <span>Source: {data.source}</span>
      </div>
    </div>
  );
}

function RelatedView({ id }: { id: string }) {
  const { data, loading } = useApi(() => api.related(id), [id]);
  if (loading) return <div className="lyrics-empty">Loading…</div>;
  if (!data?.length) return <div className="lyrics-empty">Nothing related found.</div>;
  return (
    <div className="related">
      {data.map((s, i) => (
        <Shelf key={i} section={s} />
      ))}
    </div>
  );
}
