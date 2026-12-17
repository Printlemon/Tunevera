import { useEffect, useRef, useState } from 'react';
import { readResume, registerEngine, saveResume, useClock, usePlayer } from '../store/player';
import { useLibrary } from '../store/library';
import { crossfadeSupported, useSettings } from '../store/settings';
import { useUi } from '../store/ui';
import { toast } from '../store/toast';
import { display, hiRes, isDevice } from '../types';

/*
 * Playback engine: the official YouTube IFrame Player, kept out of sight and driven by our
 * own UI. Using the embed means no API key and no stream extraction is needed.
 *
 * There are two players ("decks") so one song can fade into the next:
 *   1. ~12 s before the end, the next song is loaded on the idle deck at volume 0, then
 *      paused at its start ("primed").
 *   2. When the fade should begin, the idle deck plays; once it is really playing the
 *      decks swap and the volumes are ramped (every 50 ms) along the chosen curve.
 * Without crossfade only one deck is used, as before.
 */

declare global {
  interface Window {
    YT?: any;
    onYouTubeIframeAPIReady?: () => void;
  }
}

let apiPromise: Promise<any> | null = null;
function loadYT(): Promise<any> {
  if (window.YT?.Player) return Promise.resolve(window.YT);
  if (!apiPromise) {
    apiPromise = new Promise((resolve) => {
      const prev = window.onYouTubeIframeAPIReady;
      window.onYouTubeIframeAPIReady = () => {
        prev?.();
        resolve(window.YT);
      };
      const s = document.createElement('script');
      s.src = 'https://www.youtube.com/iframe_api';
      s.async = true;
      document.head.appendChild(s);
    });
  }
  return apiPromise;
}

const S = { UNSTARTED: -1, ENDED: 0, PLAYING: 1, PAUSED: 2, BUFFERING: 3, CUED: 5 };

interface Deck {
  player: any;
  ready: boolean;
}

interface Mix {
  phase: 'loading' | 'primed' | 'starting' | 'fading';
  deck: number; // the incoming deck
  index: number; // queue position of the incoming song
  id: string;
  since: number; // when the current phase began (ms)
  mode: 'classic' | 'dj';
  out?: number; // the outgoing deck, while fading
  dur?: number; // fade length (ms)
  timer?: ReturnType<typeof setInterval>;
}

const smooth = (a: number, b: number, x: number) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

/** [incoming, outgoing] gain at progress p (0..1) */
function curve(mode: Mix['mode'], p: number): [number, number] {
  if (mode === 'dj') {
    // The new song comes up underneath, both play together, then the old one is let go.
    return [smooth(0, 0.4, p), 1 - smooth(0.55, 1, p)];
  }
  // Equal power: the overall loudness stays even through the fade.
  return [Math.sin((p * Math.PI) / 2), Math.cos((p * Math.PI) / 2)];
}

export function YouTubeEngine() {
  const mounts = [useRef<HTMLDivElement>(null), useRef<HTMLDivElement>(null)];
  const decks = useRef<Deck[]>([
    { player: null, ready: false },
    { player: null, ready: false },
  ]);
  const active = useRef(0);
  const [shown, setShown] = useState(0);
  const loaded = useRef<{ id?: string; nonce?: number }>({});
  const errorStreak = useRef(0);
  const mix = useRef<Mix | null>(null);
  const failed = useRef<string | null>(null);
  /** times the player was restarted after the browser paused it in the background */
  const bgResumes = useRef(0);

  const current = usePlayer((s) => s.queue[s.index]);
  const nonce = usePlayer((s) => s.nonce);
  const playing = usePlayer((s) => s.playing);
  const volume = usePlayer((s) => s.volume);
  const muted = usePlayer((s) => s.muted);
  const videoMode = usePlayer((s) => s.videoMode);
  const npOpen = usePlayer((s) => s.nowPlayingOpen);
  const rect = useUi((s) => s.videoRect);

  const A = () => decks.current[active.current];
  const level = () => {
    const st = usePlayer.getState();
    return st.muted ? 0 : st.volume;
  };
  const setGain = (deck: number, g: number) => {
    const d = decks.current[deck];
    if (!d.ready) return;
    d.player.unMute();
    d.player.setVolume(Math.round(level() * Math.max(0, Math.min(1, g))));
  };

  // ------------------------------------------------------------- crossfade
  const finishFade = () => {
    const m = mix.current;
    if (!m) return;
    if (m.timer) clearInterval(m.timer);
    mix.current = null;
    if (m.phase === 'fading' && m.out != null) {
      try {
        decks.current[m.out].player.stopVideo();
      } catch {
        /* noop */
      }
      setGain(active.current, 1);
    } else {
      // not started yet: drop the song waiting on the idle deck
      try {
        decks.current[m.deck].player.stopVideo();
      } catch {
        /* noop */
      }
      setGain(m.deck, 0);
    }
  };

  /** Make the primed deck the active one right away (no fade): used for skips and early ends */
  const takePrimed = (m: Mix) => {
    if (m.timer) clearInterval(m.timer);
    mix.current = null;
    const old = active.current;
    try {
      decks.current[old].player.stopVideo();
    } catch {
      /* noop */
    }
    active.current = m.deck;
    setShown(m.deck);
    setGain(m.deck, 1);
    decks.current[m.deck].player.playVideo();
    const st = usePlayer.getState();
    loaded.current = { id: m.id, nonce: st.nonce };
    if (st.index !== m.index) st._advance(m.index);
    useClock.setState({ time: 0, duration: decks.current[m.deck].player.getDuration?.() || 0 });
  };

  const beginFade = (m: Mix) => {
    const outDeck = active.current;
    const out = decks.current[outDeck].player;
    const left = (out.getDuration?.() || 0) - (out.getCurrentTime?.() || 0);
    const want = useSettings.getState().crossfadeSec;
    m.dur = Math.max(800, Math.min(want, left - 0.25) * 1000);
    m.out = outDeck;
    m.phase = 'fading';
    m.since = performance.now();
    active.current = m.deck;
    setShown(m.deck);
    const st = usePlayer.getState();
    loaded.current = { id: m.id, nonce: st.nonce };
    st._advance(m.index);
    useClock.setState({ time: 0, duration: decks.current[m.deck].player.getDuration?.() || 0 });
    m.timer = setInterval(() => {
      const p = Math.min(1, (performance.now() - m.since) / m.dur!);
      const [gIn, gOut] = curve(m.mode, p);
      setGain(m.deck, gIn);
      setGain(outDeck, gOut);
      if (p >= 1) finishFade();
    }, 50);
  };

  /** Called with each progress tick of the active deck */
  const plan = (time: number, duration: number) => {
    const set = useSettings.getState();
    const st = usePlayer.getState();
    const m = mix.current;
    if (m?.phase === 'fading') return;
    const off =
      set.crossfade === 'off' ||
      !crossfadeSupported ||
      st.repeat === 'one' ||
      st.sleepAt === -1 ||
      !duration ||
      duration < set.crossfadeSec * 2 + 20;
    if (off) {
      if (m) finishFade();
      return;
    }
    const ni = st.nextIndex();
    const next = st.queue[ni];
    // phone files play on their own engine, so there's nothing to fade into here
    if (!next || isDevice(next) || isDevice(st.queue[st.index])) {
      if (m) finishFade();
      return;
    }
    if (m && m.id !== next.id) finishFade(); // the queue changed under us
    const left = duration - time;
    const now = performance.now();
    const X = set.crossfadeSec;

    if (!mix.current && left <= X + 12 && left > X * 0.6 && failed.current !== next.id) {
      const deck = 1 - active.current;
      const d = decks.current[deck];
      if (!d.ready) return;
      d.player.unMute();
      d.player.setVolume(0);
      d.player.loadVideoById({ videoId: next.id, startSeconds: 0 });
      mix.current = { phase: 'loading', deck, index: ni, id: next.id, since: now, mode: set.crossfade as Mix['mode'] };
      return;
    }
    const cur = mix.current;
    if (!cur) return;
    if (cur.phase === 'primed' && left <= X + 0.2) {
      cur.phase = 'starting';
      cur.since = now;
      setGain(cur.deck, 0);
      decks.current[cur.deck].player.playVideo();
    } else if ((cur.phase === 'loading' && now - cur.since > 15000) || (cur.phase === 'starting' && now - cur.since > 5000)) {
      // the next song is taking too long: give up and let the song end normally
      failed.current = cur.id;
      finishFade();
    }
  };

  // ------------------------------------------------------------- players
  useEffect(() => {
    let disposed = false;
    loadYT().then((YT) => {
      if (disposed) return;
      [0, 1].forEach((n) => {
        const host = mounts[n].current;
        if (!host) return;
        const el = document.createElement('div');
        host.appendChild(el);
        decks.current[n].player = new YT.Player(el, {
          width: '100%',
          height: '100%',
          playerVars: {
            autoplay: 0,
            controls: 0,
            disablekb: 1,
            fs: 0,
            iv_load_policy: 3,
            playsinline: 1,
            rel: 0,
            origin: location.origin,
          },
          events: {
            onReady: () => onReady(n),
            onStateChange: (e: { data: number }) => onState(n, e.data),
            onError: (e: { data: number }) => onError(n, e.data),
          },
        });
      });
    });

    const onReady = (n: number) => {
      const d = decks.current[n];
      d.ready = true;
      if (n !== active.current) {
        d.player.setVolume(0);
        return;
      }
      const st = usePlayer.getState();
      setGain(n, 1);
      const cur = st.queue[st.index];
      if (cur && !isDevice(cur)) {
        // restore the last session without starting it (browsers block autoplay anyway)
        d.player.cueVideoById({ videoId: cur.id, startSeconds: readResume(cur.id) });
        loaded.current = { id: cur.id, nonce: st.nonce };
        usePlayer.setState({ playing: false });
      }
    };

    const onState = (n: number, state: number) => {
      const m = mix.current;
      if (n !== active.current) {
        // the idle deck: only the song being lined up matters
        if (!m || m.deck !== n) return;
        if (state === S.PLAYING && m.phase === 'loading') {
          const p = decks.current[n].player;
          p.pauseVideo();
          p.seekTo(0, true);
          m.phase = 'primed';
          m.since = performance.now();
        } else if (state === S.PLAYING && m.phase === 'starting') {
          beginFade(m);
        }
        return;
      }
      const st = usePlayer.getState();
      if (isDevice(st.queue[st.index])) return; // a phone file is playing; this deck is idle
      switch (state) {
        case S.PLAYING:
          errorStreak.current = 0;
          usePlayer.setState({ buffering: false, ...(st.playing ? {} : { playing: true }) });
          break;
        case S.PAUSED:
          // Paused while the page is hidden, though nobody pressed pause (lock-screen and
          // headphone pauses go through the store first): the browser did it, so carry on.
          if (st.playing && document.hidden && useSettings.getState().background && bgResumes.current < 5) {
            bgResumes.current++;
            setTimeout(() => {
              if (usePlayer.getState().playing) decks.current[n].player.playVideo();
            }, 400);
            break;
          }
          usePlayer.setState({ buffering: false, ...(st.playing ? { playing: false } : {}) });
          break;
        case S.BUFFERING:
          usePlayer.setState({ buffering: true });
          break;
        case S.ENDED:
          if (m && (m.phase === 'primed' || m.phase === 'starting') && m.index === st.nextIndex()) takePrimed(m);
          else {
            if (m) finishFade();
            st.next(true);
          }
          break;
      }
    };

    const onError = (n: number, code: number) => {
      if (n !== active.current) {
        if (mix.current?.deck === n) {
          failed.current = mix.current.id;
          finishFade();
        }
        return;
      }
      const st = usePlayer.getState();
      const t = st.queue[st.index];
      if (isDevice(t)) return;
      errorStreak.current++;
      if (errorStreak.current > 5) {
        usePlayer.setState({ playing: false });
        return toast('Several songs in a row could not play, so playback stopped');
      }
      const why = code === 101 || code === 150 ? "can't be played outside YouTube" : "couldn't be played";
      toast(`“${t?.title ?? 'This song'}” ${why}. Skipping`);
      if (st.index + 1 < st.queue.length) st.next(false);
      else usePlayer.setState({ playing: false });
    };

    registerEngine({
      seek: (t) => {
        if (mix.current) finishFade();
        const d = A();
        if (d.ready) d.player.seekTo(t, true);
      },
    });
    const saveNow = () => {
      const st = usePlayer.getState();
      const c = st.queue[st.index];
      if (c) saveResume(c.id, useClock.getState().time);
    };
    addEventListener('pagehide', saveNow);
    const onVisibility = () => {
      if (document.hidden) {
        bgResumes.current = 0;
        return;
      }
      // back in view: if the browser stopped the music while away, pick it up again
      const d = A();
      const st = usePlayer.getState();
      if (d.ready && st.playing && !isDevice(st.queue[st.index]) && useSettings.getState().background && d.player.getPlayerState?.() === S.PAUSED) d.player.playVideo();
    };
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      disposed = true;
      removeEventListener('pagehide', saveNow);
      document.removeEventListener('visibilitychange', onVisibility);
      registerEngine(null);
      if (mix.current?.timer) clearInterval(mix.current.timer);
      for (const d of decks.current) {
        try {
          d.player?.destroy();
        } catch {
          /* noop */
        }
        d.ready = false;
      }
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // ---- track changes ----
  useEffect(() => {
    const d = A();
    if (current) useLibrary.getState().addHistory(current);
    if (!current || isDevice(current)) {
      if (mix.current) finishFade();
      if (d.ready) d.player.stopVideo();
      loaded.current = {};
      return;
    }
    if (!d.ready) return;
    if (loaded.current.id === current.id && loaded.current.nonce === nonce) return;
    const m = mix.current;
    if (m && m.id === current.id && (m.phase === 'primed' || m.phase === 'starting')) {
      // skipped to the song that was already lined up: switch instantly
      takePrimed(m);
      return;
    }
    if (m) finishFade();
    loaded.current = { id: current.id, nonce };
    failed.current = null;
    useClock.setState({ time: 0, duration: 0 });
    usePlayer.setState({ buffering: true });
    if (usePlayer.getState().playing) d.player.loadVideoById(current.id);
    else d.player.cueVideoById(current.id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [current?.id, nonce]);

  // ---- play / pause ----
  useEffect(() => {
    const d = A();
    if (!d.ready || !current || isDevice(current)) return;
    if (!playing && mix.current) finishFade();
    const st = d.player.getPlayerState?.();
    if (playing && st !== S.PLAYING && st !== S.BUFFERING) d.player.playVideo();
    if (!playing && (st === S.PLAYING || st === S.BUFFERING)) d.player.pauseVideo();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [playing]);

  // ---- volume ----
  useEffect(() => {
    if (mix.current?.phase === 'fading') return; // the fade applies the new level on its next step
    setGain(active.current, 1);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [volume, muted]);

  // ---- progress ----
  useEffect(() => {
    let lastSave = 0;
    const id = setInterval(() => {
      const d = A();
      if (!d.ready || !d.player?.getCurrentTime) return;
      if (d.player.getPlayerState() !== S.PLAYING) return;
      const t = d.player.getCurrentTime();
      const dur = d.player.getDuration();
      usePlayer.getState()._progress(t, dur);
      plan(t, dur);
      const now = Date.now();
      if (now - lastSave > 5000) {
        lastSave = now;
        const st = usePlayer.getState();
        const c = st.queue[st.index];
        if (c) saveResume(c.id, t);
      }
    }, 250);
    return () => clearInterval(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // ---- media session (lock screen / media keys) ----
  useEffect(() => {
    if (!('mediaSession' in navigator) || !current) return;
    const d = display(current);
    navigator.mediaSession.metadata = new MediaMetadata({
      title: d.title,
      artist: d.artist,
      album: current.album?.name ?? '',
      artwork: [{ src: hiRes(current.thumbnail, 544), sizes: '544x544' }],
    });
    document.title = `${d.title} · ${d.artist}`;
  }, [current?.id]);

  useEffect(() => {
    if (!('mediaSession' in navigator)) return;
    const st = usePlayer.getState;
    const h: [MediaSessionAction, MediaSessionActionHandler][] = [
      ['play', () => st().setPlaying(true)],
      ['pause', () => st().setPlaying(false)],
      ['nexttrack', () => st().next()],
      ['previoustrack', () => st().prev()],
      ['seekto', (d) => d.seekTime != null && st().seek(d.seekTime)],
      ['seekforward', () => st().seek(useClock.getState().time + 10)],
      ['seekbackward', () => st().seek(Math.max(0, useClock.getState().time - 10))],
    ];
    for (const [a, fn] of h) {
      try {
        navigator.mediaSession.setActionHandler(a, fn);
      } catch {
        /* unsupported */
      }
    }
  }, []);

  useEffect(() => {
    if ('mediaSession' in navigator) navigator.mediaSession.playbackState = playing ? 'playing' : 'paused';
  }, [playing]);

  const showVideo = videoMode && npOpen && rect;
  return (
    <div
      className={`yt-engine ${showVideo ? 'visible' : ''}`}
      aria-hidden={!showVideo}
      style={showVideo ? { top: rect.top, left: rect.left, width: rect.width, height: rect.height } : undefined}
    >
      <div ref={mounts[0]} className={`yt-deck ${shown === 0 ? 'on' : ''}`} />
      <div ref={mounts[1]} className={`yt-deck ${shown === 1 ? 'on' : ''}`} />
    </div>
  );
}
