import { memo, useEffect, useLayoutEffect, useMemo, useRef, useState, type PointerEvent as RPointerEvent } from 'react';
import { Link } from 'react-router-dom';
import {
  ChevronDown,
  GripVertical,
  Heart,
  ListMusic,
  Loader2,
  MicVocal,
  Moon,
  MoreHorizontal,
  Pause,
  Play,
  Repeat,
  Repeat1,
  Shuffle,
  Tv,
  Volume1,
  Volume2,
  VolumeX,
  Waypoints,
  X,
} from 'lucide-react';
import { NextIcon, PrevIcon } from './icons';
import { useClock, usePlayer } from '../store/player';
import { useLibrary } from '../store/library';
import { LYRICS_PROVIDERS, useSettings, type LyricsProvider } from '../store/settings';
import { useUi } from '../store/ui';
import { api, useApi } from '../api';
import { useMediaQuery } from '../hooks';
import { display, fmtTime, hiRes, isDevice, parseDuration, type Item } from '../types';
import { Equalizer, Img, ItemArtists, Shelf } from './common';

// ------------------------------------------------------------------ shared bits

export function SeekBar({ compact }: { compact?: boolean }) {
  const time = useClock((s) => s.time);
  const duration = useClock((s) => s.duration);
  const cur = usePlayer((s) => s.queue[s.index]);
  const seek = usePlayer((s) => s.seek);
  const [drag, setDrag] = useState<number | null>(null);
  const dur = duration || parseDuration(cur?.duration);
  const v = drag ?? time;
  const pct = dur ? Math.min(100, (v / dur) * 100) : 0;
  const commit = () => {
    if (drag != null) seek(drag);
    setDrag(null);
  };
  if (compact) return <div className="hairline" style={{ ['--p' as any]: pct / 100 }} aria-hidden />;
  return (
    <div className="seek">
      <input
        type="range"
        min={0}
        max={dur || 1}
        step={0.1}
        value={v}
        style={{ ['--pct' as any]: `${pct}%` }}
        onChange={(e) => setDrag(+e.target.value)}
        onPointerUp={commit}
        onKeyUp={commit}
        aria-label="Seek"
        aria-valuetext={`${fmtTime(v)} of ${fmtTime(dur)}`}
      />
      <div className="seek-times">
        <span>{fmtTime(v)}</span>
        <span>{dur ? `-${fmtTime(Math.max(0, dur - v))}` : fmtTime(0)}</span>
      </div>
    </div>
  );
}

export function PlayButton({ size = 20, big }: { size?: number; big?: boolean }) {
  const playing = usePlayer((s) => s.playing);
  const buffering = usePlayer((s) => s.buffering);
  const toggle = usePlayer((s) => s.toggle);
  return (
    <button className={`play-btn ${big ? 'big' : ''}`} onClick={toggle} aria-label={playing ? 'Pause' : 'Play'}>
      {buffering && playing ? (
        <Loader2 size={size} className="spin" />
      ) : playing ? (
        <Pause size={size} fill="currentColor" strokeWidth={0} />
      ) : (
        <Play size={size} fill="currentColor" strokeWidth={0} className="nudge" />
      )}
    </button>
  );
}

function Controls({ big }: { big?: boolean }) {
  const next = usePlayer((s) => s.next);
  const prev = usePlayer((s) => s.prev);
  const shuffle = usePlayer((s) => s.shuffle);
  const repeat = usePlayer((s) => s.repeat);
  const toggleShuffle = usePlayer((s) => s.toggleShuffle);
  const cycleRepeat = usePlayer((s) => s.cycleRepeat);
  const sz = big ? 26 : 18;
  const small = big ? 20 : 16;
  return (
    <div className={`controls ${big ? 'big' : ''}`}>
      <button className={`icon-btn ${shuffle ? 'on' : ''}`} onClick={toggleShuffle} aria-label="Shuffle" aria-pressed={shuffle}>
        <Shuffle size={small} />
      </button>
      <button className="icon-btn" onClick={prev} aria-label="Previous">
        <PrevIcon size={sz} />
      </button>
      <PlayButton size={big ? 30 : 18} big={big} />
      <button className="icon-btn" onClick={() => next()} aria-label="Next">
        <NextIcon size={sz} />
      </button>
      <button
        className={`icon-btn ${repeat !== 'off' ? 'on' : ''}`}
        onClick={cycleRepeat}
        aria-label={repeat === 'off' ? 'Repeat' : repeat === 'all' ? 'Repeat all' : 'Repeat one'}
        aria-pressed={repeat !== 'off'}
      >
        {repeat === 'one' ? <Repeat1 size={small} /> : <Repeat size={small} />}
      </button>
    </div>
  );
}

function Volume() {
  const volume = usePlayer((s) => s.volume);
  const muted = usePlayer((s) => s.muted);
  const setVolume = usePlayer((s) => s.setVolume);
  const toggleMute = usePlayer((s) => s.toggleMute);
  const v = muted ? 0 : volume;
  const Icon = v === 0 ? VolumeX : v < 50 ? Volume1 : Volume2;
  return (
    <div className="volume">
      <button className="icon-btn" onClick={toggleMute} aria-label={muted ? 'Unmute' : 'Mute'}>
        <Icon size={18} />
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

function LikeButton({ item, size = 18 }: { item: Item; size?: number }) {
  const liked = useLibrary((s) => s.liked.some((x) => x.id === item.id));
  const toggle = useLibrary((s) => s.toggleLike);
  if (isDevice(item)) return null;
  return (
    <button
      className={`icon-btn like-btn ${liked ? 'on' : ''}`}
      onClick={(e) => {
        e.stopPropagation();
        toggle(item);
      }}
      aria-label={liked ? 'Remove from liked songs' : 'Like'}
      aria-pressed={liked}
    >
      <Heart size={size} fill={liked ? 'currentColor' : 'none'} />
    </button>
  );
}

// ------------------------------------------------------------------ bottom bar

export function PlayerBar() {
  const cur = usePlayer((s) => s.queue[s.index]);
  const open = usePlayer((s) => s.setNowPlaying);
  const next = usePlayer((s) => s.next);
  const openMenu = useUi((s) => s.openMenu);
  if (!cur) return null;
  return (
    <div className="player-bar">
      <div className="pb-left">
        <button className="pb-open" onClick={() => open(true)} aria-label="Open now playing">
          <Img src={cur.thumbnail} className="pb-art" />
        </button>
        <div className="pb-meta" onClick={() => open(true)}>
          <div className="pb-title">{display(cur).title}</div>
          <div className="pb-sub">
            <ItemArtists item={cur} />
          </div>
        </div>
        <span className="desktop-only">
          <LikeButton item={cur} />
        </span>
      </div>
      <div className="pb-center desktop-only">
        <Controls />
        <SeekBar />
      </div>
      <div className="pb-right">
        <span className="desktop-only">
          <Volume />
        </span>
        <button className="icon-btn desktop-only" onClick={() => open(true)} aria-label="Queue and lyrics">
          <ListMusic size={18} />
        </button>
        <button className="icon-btn desktop-only" onClick={(e) => openMenu(cur, e)} aria-label="More">
          <MoreHorizontal size={18} />
        </button>
        <span className="mobile-only">
          <PlayButton size={18} />
        </span>
        <button className="icon-btn mobile-only" onClick={() => next()} aria-label="Next">
          <NextIcon size={20} />
        </button>
      </div>
      <SeekBar compact />
    </div>
  );
}

// ------------------------------------------------------------------ now playing

type Tab = 'queue' | 'lyrics' | 'related';
const TABS: { id: Tab; label: string; icon: typeof ListMusic }[] = [
  { id: 'queue', label: 'Up next', icon: ListMusic },
  { id: 'lyrics', label: 'Lyrics', icon: MicVocal },
  { id: 'related', label: 'Related', icon: Waypoints },
];

/**
 * Vertical drag to dismiss (the Now Playing view and its sheet), as in iOS sheets:
 * follows the finger, resists upward pulls, and closes on a long enough or fast enough pull.
 */
/** Centre `el` inside its nearest scrolling list only. Unlike scrollIntoView, the
 *  overlay and sheet around it never move. */
function centerInList(el: HTMLElement | null | undefined, smooth = false) {
  const list = el?.closest('.tab-body') as HTMLElement | null;
  if (!el || !list) return;
  const a = el.getBoundingClientRect();
  const b = list.getBoundingClientRect();
  const top = list.scrollTop + (a.top - b.top) - (list.clientHeight - a.height) / 2;
  list.scrollTo({ top: Math.max(0, top), behavior: smooth ? 'smooth' : 'auto' });
}

function useDragDismiss(onDismiss: () => void) {
  const ref = useRef<HTMLDivElement>(null);
  const s = useRef<{ id: number; y0: number; y: number; t: number; v: number; on: boolean } | null>(null);
  const onPointerDown = (e: RPointerEvent) => {
    if (e.button !== 0 || (e.target as HTMLElement).closest('button, a, input, select, [data-no-drag]')) return;
    s.current = { id: e.pointerId, y0: e.clientY, y: e.clientY, t: performance.now(), v: 0, on: false };
  };
  const onPointerMove = (e: RPointerEvent) => {
    const d = s.current;
    const el = ref.current;
    if (!d || d.id !== e.pointerId || !el) return;
    const now = performance.now();
    d.v = (e.clientY - d.y) / Math.max(1, now - d.t);
    d.y = e.clientY;
    d.t = now;
    let dy = e.clientY - d.y0;
    if (!d.on) {
      if (Math.abs(dy) < 6) return;
      d.on = true;
      (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
      el.classList.add('dragging');
    }
    if (dy < 0) dy = -Math.sqrt(-dy) * 2; // rubber band upwards
    el.style.transform = `translate3d(0, ${dy}px, 0)`;
  };
  const end = (e: RPointerEvent) => {
    const d = s.current;
    const el = ref.current;
    s.current = null;
    if (!d || !d.on || !el) return;
    el.classList.remove('dragging');
    const dy = d.y - d.y0;
    if (dy > el.offsetHeight * 0.25 || (d.v > 0.11 && dy > 24)) onDismiss();
    else el.style.transform = '';
    void e;
  };
  return { ref, handlers: { onPointerDown, onPointerMove, onPointerUp: end, onPointerCancel: end } };
}

export function NowPlaying() {
  const open = usePlayer((s) => s.nowPlayingOpen);
  const cur = usePlayer((s) => s.queue[s.index]);
  if (!open || !cur) return null;
  return <NowPlayingView cur={cur} />;
}

function NowPlayingView({ cur }: { cur: Item }) {
  const setOpen = usePlayer((s) => s.setNowPlaying);
  const videoMode = usePlayer((s) => s.videoMode);
  const setVideoMode = usePlayer((s) => s.setVideoMode);
  const sleepAt = usePlayer((s) => s.sleepAt);
  const openMenu = useUi((s) => s.openMenu);
  const wide = useMediaQuery('(min-width: 900px)');
  const [tab, setTab] = useState<Tab>('queue');
  const [sheet, setSheet] = useState<Tab | null>(null);
  const [sleepOpen, setSleepOpen] = useState(false);
  const [leaving, setLeaving] = useState(false);

  const close = () => {
    if (leaving) return;
    setLeaving(true);
    setTimeout(() => setOpen(false), 260);
  };
  const drag = useDragDismiss(close);

  useEffect(() => {
    const k = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      if (sheet) setSheet(null);
      else close();
    };
    addEventListener('keydown', k);
    return () => removeEventListener('keydown', k);
  });

  const art = hiRes(cur.thumbnail, 1080);
  const panelTab = wide ? tab : sheet;

  return (
    <div ref={drag.ref} className={`np ${leaving ? 'leaving' : ''}`} role="dialog" aria-modal="true" aria-label="Now playing">
      <div className="np-bg" style={{ backgroundImage: `url("${hiRes(cur.thumbnail, 120)}")` }} aria-hidden />
      <div className="np-top" {...drag.handlers}>
        <span className="grabber mobile-only" aria-hidden />
        <button className="icon-btn" onClick={close} aria-label="Close">
          <ChevronDown size={22} />
        </button>
        <div className="np-top-actions">
          {!isDevice(cur) && (
            <button
              className={`icon-btn ${videoMode ? 'on' : ''}`}
              onClick={() => setVideoMode(!videoMode)}
              aria-label="Show video"
              aria-pressed={videoMode}
            >
              <Tv size={18} />
            </button>
          )}
          <div className="rel">
            <button
              className={`icon-btn ${sleepAt ? 'on' : ''}`}
              onClick={() => setSleepOpen(!sleepOpen)}
              aria-label="Sleep timer"
              aria-expanded={sleepOpen}
            >
              <Moon size={18} />
            </button>
            {sleepOpen && <SleepMenu onClose={() => setSleepOpen(false)} />}
          </div>
          <button className="icon-btn" onClick={(e) => openMenu(cur, e)} aria-label="More">
            <MoreHorizontal size={18} />
          </button>
        </div>
      </div>

      <div className="np-body">
        <div className="np-main">
          <div className="np-art-box" {...drag.handlers}>
            {videoMode && !isDevice(cur) ? <VideoSlot /> : <Img src={art} className="np-art" />}
          </div>
          <div className="np-meta">
            <div className="np-titles">
              <h1>{display(cur).title}</h1>
              <div className="np-artist" onClick={close}>
                <ItemArtists item={cur} />
                {cur.album?.id && (
                  <>
                    <span className="dot" aria-hidden>
                      ·
                    </span>
                    <Link className="link" to={`/album/${cur.album.id}`}>
                      {cur.album.name}
                    </Link>
                  </>
                )}
              </div>
            </div>
            <LikeButton item={cur} size={22} />
          </div>
          <SeekBar />
          <Controls big />
          <div className="np-volume desktop-only">
            <Volume />
          </div>
          <div className="np-sheet-btns">
            {TABS.map(({ id, label, icon: Icon }) => (
              <button key={id} className="ghost-btn" onClick={() => setSheet(id)}>
                <Icon size={16} /> {label}
              </button>
            ))}
          </div>
        </div>

        {wide && (
          <div className="np-panel">
            <TabSwitch tab={tab} setTab={setTab} />
            <div className="tab-body">{panelTab && <TabContent tab={panelTab} cur={cur} />}</div>
          </div>
        )}
      </div>

      {!wide && sheet && <NpSheet tab={sheet} setTab={setSheet} cur={cur} onClose={() => setSheet(null)} />}
    </div>
  );
}

function TabSwitch({ tab, setTab }: { tab: Tab; setTab: (t: Tab) => void }) {
  return (
    <div className="seg" role="tablist">
      {TABS.map(({ id, label }) => (
        <button key={id} role="tab" aria-selected={tab === id} className={tab === id ? 'active' : ''} onClick={() => setTab(id)}>
          {label}
        </button>
      ))}
    </div>
  );
}

function TabContent({ tab, cur }: { tab: Tab; cur: Item }) {
  if (tab === 'queue') return <QueueView />;
  if (tab === 'lyrics') return <LyricsView item={cur} />;
  if (isDevice(cur)) return <div className="empty-state">Related songs come from YouTube Music, so files on your phone don't have any</div>;
  return <RelatedView id={cur.id} />;
}

function NpSheet({ tab, setTab, cur, onClose }: { tab: Tab; setTab: (t: Tab) => void; cur: Item; onClose: () => void }) {
  const [leaving, setLeaving] = useState(false);
  const close = () => {
    setLeaving(true);
    setTimeout(onClose, 240);
  };
  const drag = useDragDismiss(close);
  return (
    <>
      <div className={`scrim ${leaving ? 'leaving' : ''}`} onClick={close} />
      <div ref={drag.ref} className={`np-sheet ${leaving ? 'leaving' : ''}`} role="dialog" aria-label={tab}>
        <div className="np-sheet-head" {...drag.handlers}>
          <span className="grabber" aria-hidden />
          <TabSwitch tab={tab} setTab={setTab} />
        </div>
        <div className="tab-body">
          <TabContent tab={tab} cur={cur} />
        </div>
      </div>
    </>
  );
}

function SleepMenu({ onClose }: { onClose: () => void }) {
  const setSleep = usePlayer((s) => s.setSleep);
  const sleepAt = usePlayer((s) => s.sleepAt);
  const pick = (m: number | 'track' | null) => {
    setSleep(m);
    onClose();
  };
  useEffect(() => {
    const k = (e: MouseEvent) => !(e.target as HTMLElement).closest('.rel') && onClose();
    setTimeout(() => addEventListener('click', k));
    return () => removeEventListener('click', k);
  }, [onClose]);
  return (
    <div className="popover" role="menu">
      {sleepAt && sleepAt > 0 && <div className="popover-note">Stops in {Math.ceil((sleepAt - Date.now()) / 60000)} min</div>}
      {[15, 30, 45, 60, 90].map((m) => (
        <button key={m} role="menuitem" onClick={() => pick(m)}>
          {m} minutes
        </button>
      ))}
      <button role="menuitem" onClick={() => pick('track')}>
        End of song
      </button>
      {sleepAt && (
        <button role="menuitem" onClick={() => pick(null)}>
          Turn off
        </button>
      )}
    </div>
  );
}

/** Placeholder the YouTube iframe is positioned over when video mode is on */
function VideoSlot() {
  const ref = useRef<HTMLDivElement>(null);
  const setRect = useUi((s) => s.setVideoRect);
  useLayoutEffect(() => {
    const el = ref.current!;
    let frame = 0;
    const update = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        const r = el.getBoundingClientRect();
        setRect({ top: r.top, left: r.left, width: r.width, height: r.height });
      });
    };
    update();
    const ro = new ResizeObserver(update);
    ro.observe(el);
    addEventListener('resize', update);
    // the Now Playing view slides in: follow it until it settles
    const settle = setTimeout(update, 480);
    return () => {
      ro.disconnect();
      removeEventListener('resize', update);
      clearTimeout(settle);
      cancelAnimationFrame(frame);
      setRect(null);
    };
  }, []);
  return <div ref={ref} className="np-video" />;
}

// ------------------------------------------------------------------ queue

function QueueView() {
  const queue = usePlayer((s) => s.queue);
  const index = usePlayer((s) => s.index);
  const playing = usePlayer((s) => s.playing);
  const autoplay = usePlayer((s) => s.autoplay);
  const { jump, removeAt, move, clearQueue, setAutoplay } = usePlayer.getState();
  const [drag, setDrag] = useState<{ from: number; dy: number; h: number } | null>(null);
  const box = useRef<HTMLDivElement>(null);
  const start = useRef<{ y: number; scroll: number } | null>(null);
  const scroller = () => box.current?.closest('.tab-body') as HTMLElement | null;

  useEffect(() => {
    centerInList(box.current?.querySelector<HTMLElement>('.q-item.current'));
  }, []);

  const over = drag ? Math.max(0, Math.min(queue.length - 1, drag.from + Math.round(drag.dy / drag.h))) : -1;

  const onGrip = (i: number) => (e: RPointerEvent) => {
    e.preventDefault();
    e.stopPropagation();
    const row = (e.currentTarget as HTMLElement).closest('.q-item') as HTMLElement;
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    start.current = { y: e.clientY, scroll: scroller()?.scrollTop ?? 0 };
    setDrag({ from: i, dy: 0, h: row.offsetHeight });
  };
  const onGripMove = (e: RPointerEvent) => {
    if (!drag || !start.current) return;
    const sc = scroller();
    // scroll the list when the finger nears its top or bottom edge
    if (sc) {
      const r = sc.getBoundingClientRect();
      if (e.clientY < r.top + 48) sc.scrollTop -= 12;
      else if (e.clientY > r.bottom - 48) sc.scrollTop += 12;
    }
    const dy = e.clientY - start.current.y + ((sc?.scrollTop ?? 0) - start.current.scroll);
    setDrag({ ...drag, dy });
  };
  const onGripUp = () => {
    if (drag && over !== drag.from) move(drag.from, over);
    setDrag(null);
    start.current = null;
  };

  return (
    <div className={`queue ${drag ? 'sorting' : ''}`} ref={box}>
      <div className="queue-tools">
        <label className="switch-row">
          <span>Keep playing similar songs</span>
          <Switch checked={autoplay} onChange={setAutoplay} label="Keep playing similar songs" />
        </label>
        <button className="text-btn" onClick={clearQueue}>
          Clear
        </button>
      </div>
      {queue.map((t, i) => {
        let shift = 0;
        if (drag && i !== drag.from) {
          if (drag.from < over && i > drag.from && i <= over) shift = -drag.h;
          if (drag.from > over && i < drag.from && i >= over) shift = drag.h;
        }
        const lifted = drag?.from === i;
        return (
          <div
            key={t.id + ':' + i}
            className={`q-item ${i === index ? 'current' : ''} ${i < index ? 'past' : ''} ${lifted ? 'lifted' : ''}`}
            style={lifted ? { transform: `translate3d(0, ${drag!.dy}px, 0)` } : shift ? { transform: `translate3d(0, ${shift}px, 0)` } : undefined}
            onClick={() => !drag && jump(i)}
          >
            <div className="q-art">
              <Img src={t.thumbnail} />
              {i === index && (
                <div className="art-overlay show">
                  <Equalizer paused={!playing} />
                </div>
              )}
            </div>
            <div className="tr-main">
              <div className="tr-title">
                <span className="tr-title-text">{display(t).title}</span>
              </div>
              <div className="tr-sub">{display(t).artist}</div>
            </div>
            <div className="tr-dur">{t.duration}</div>
            {i !== index ? (
              <button
                className="icon-btn q-remove"
                onClick={(e) => {
                  e.stopPropagation();
                  removeAt(i);
                }}
                aria-label={`Remove ${t.title}`}
              >
                <X size={16} />
              </button>
            ) : (
              <span className="q-remove" />
            )}
            <span
              className="q-grip"
              onPointerDown={onGrip(i)}
              onPointerMove={onGripMove}
              onPointerUp={onGripUp}
              onPointerCancel={onGripUp}
              onClick={(e) => e.stopPropagation()}
              aria-label={`Reorder ${t.title}`}
              role="button"
            >
              <GripVertical size={16} />
            </span>
          </div>
        );
      })}
    </div>
  );
}

export function Switch({ checked, onChange, label, disabled }: { checked: boolean; onChange: (v: boolean) => void; label: string; disabled?: boolean }) {
  return (
    <span className="switch">
      <input
        type="checkbox"
        role="switch"
        checked={checked}
        disabled={disabled}
        aria-label={label}
        onChange={(e) => onChange(e.target.checked)}
      />
      <i aria-hidden />
    </span>
  );
}

// ------------------------------------------------------------------ lyrics

function lyricsQuery(item: Item) {
  const d = display(item);
  const artist = d.split ? d.artist : item.artists[0]?.name || item.subtitle.split(' • ')[0] || '';
  return {
    id: item.id,
    title: d.split ? d.title : item.title,
    artist,
    album: item.album?.name,
    duration: parseDuration(item.duration) || undefined,
  };
}

const activeLine = (lines: { time: number }[] | null, t: number) => {
  if (!lines) return -1;
  let lo = 0,
    hi = lines.length - 1,
    ans = -1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (lines[mid].time <= t + 0.3) {
      ans = mid;
      lo = mid + 1;
    } else hi = mid - 1;
  }
  return ans;
};

function LyricsView({ item }: { item: Item }) {
  const preferred = useSettings((s) => s.lyricsProvider);
  const [provider, setProvider] = useState<LyricsProvider>(preferred);
  useEffect(() => setProvider(preferred), [item.id, preferred]);
  const { data, loading, error } = useApi(() => api.lyrics({ ...lyricsQuery(item), provider }), [item.id, provider]);
  const seek = usePlayer((s) => s.seek);
  const box = useRef<HTMLDivElement>(null);
  const [follow, setFollow] = useState(true);

  const synced = data?.synced?.length ? data.synced : null;
  const active = useClock((s) => activeLine(synced, s.time));

  useEffect(() => {
    if (!follow || active < 0 || !box.current) return;
    const el = box.current.querySelector<HTMLElement>(`[data-i="${active}"]`);
    centerInList(el, true);
  }, [active, follow]);

  const picker = (
    <label className="lyrics-src">
      <span>Source</span>
      <select value={provider} onChange={(e) => setProvider(e.target.value as LyricsProvider)} aria-label="Lyrics source">
        {LYRICS_PROVIDERS.map((p) => (
          <option key={p.id} value={p.id}>
            {p.id === 'auto' && data?.provider ? `Automatic (${nameOf(data.provider)})` : p.name}
          </option>
        ))}
      </select>
    </label>
  );

  if (loading) return <div className="empty-state">Looking for lyrics</div>;
  if (error || !data || (!synced && !data.plain))
    return (
      <div className="empty-state">
        <p>{error ? "Lyrics couldn't be loaded" : `No lyrics from ${provider === 'auto' ? 'any source' : nameOf(provider)}`}</p>
        {picker}
      </div>
    );

  return (
    <div className="lyrics" ref={box} onWheel={() => setFollow(false)} onTouchMove={() => setFollow(false)}>
      {synced ? (
        <LyricLines lines={synced} active={active} onPick={(t) => (seek(t), setFollow(true))} />
      ) : (
        <div className="plain">{data.plain}</div>
      )}
      <div className="lyrics-foot">
        {synced && !follow && (
          <button className="ghost-btn small" onClick={() => setFollow(true)}>
            Follow along
          </button>
        )}
        {picker}
      </div>
    </div>
  );
}

const nameOf = (id: string) => LYRICS_PROVIDERS.find((p) => p.id === id)?.name ?? id;

const LyricLines = memo(function LyricLines({
  lines,
  active,
  onPick,
}: {
  lines: { time: number; text: string }[];
  active: number;
  onPick: (t: number) => void;
}) {
  return (
    <>
      {lines.map((l, i) => (
        <p key={i} data-i={i} className={i === active ? 'active' : i < active ? 'past' : ''} onClick={() => onPick(l.time)}>
          {l.text || '♪'}
        </p>
      ))}
    </>
  );
});

function RelatedView({ id }: { id: string }) {
  const { data, loading } = useApi(() => api.related(id), [id]);
  const sections = useMemo(() => data ?? [], [data]);
  if (loading) return <div className="empty-state">Loading</div>;
  if (!sections.length) return <div className="empty-state">Nothing related found</div>;
  return (
    <div className="related">
      {sections.map((s, i) => (
        <Shelf key={i} section={s} />
      ))}
    </div>
  );
}
