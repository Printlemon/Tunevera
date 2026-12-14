import { useEffect, useRef } from 'react';
import { registerEngine, usePlayer } from '../store/player';
import { useLibrary } from '../store/library';
import { useUi } from '../store/ui';
import { toast } from '../store/toast';
import { artistNames, hiRes } from '../types';

/*
 * Playback engine: the official YouTube IFrame Player, kept out of sight and driven by our
 * own UI. Using the embed means no API key and no stream extraction is needed.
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

export function YouTubeEngine() {
  const mount = useRef<HTMLDivElement>(null);
  const player = useRef<any>(null);
  const ready = useRef(false);
  const loaded = useRef<{ id?: string; nonce?: number }>({});
  const errorStreak = useRef(0);

  const current = usePlayer((s) => s.queue[s.index]);
  const nonce = usePlayer((s) => s.nonce);
  const playing = usePlayer((s) => s.playing);
  const volume = usePlayer((s) => s.volume);
  const muted = usePlayer((s) => s.muted);
  const videoMode = usePlayer((s) => s.videoMode);
  const npOpen = usePlayer((s) => s.nowPlayingOpen);
  const rect = useUi((s) => s.videoRect);

  // ---- create player once ----
  useEffect(() => {
    let disposed = false;
    loadYT().then((YT) => {
      if (disposed || !mount.current) return;
      const el = document.createElement('div');
      mount.current.appendChild(el);
      player.current = new YT.Player(el, {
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
          onReady: () => {
            ready.current = true;
            const st = usePlayer.getState();
            const p = player.current;
            p.setVolume(st.volume);
            st.muted ? p.mute() : p.unMute();
            const cur = st.queue[st.index];
            if (cur) {
              // restore last session without auto-starting (browsers block autoplay anyway)
              p.cueVideoById({ videoId: cur.id, startSeconds: Math.floor(st.time || 0) });
              loaded.current = { id: cur.id, nonce: st.nonce };
              usePlayer.setState({ playing: false });
            }
          },
          onStateChange: (e: { data: number }) => {
            const st = usePlayer.getState();
            switch (e.data) {
              case S.PLAYING:
                errorStreak.current = 0;
                usePlayer.setState({ buffering: false, ...(st.playing ? {} : { playing: true }) });
                break;
              case S.PAUSED:
                usePlayer.setState({ buffering: false, ...(st.playing ? { playing: false } : {}) });
                break;
              case S.BUFFERING:
                usePlayer.setState({ buffering: true });
                break;
              case S.ENDED:
                st.next(true);
                break;
            }
          },
          onError: (e: { data: number }) => {
            const st = usePlayer.getState();
            const t = st.queue[st.index];
            errorStreak.current++;
            if (errorStreak.current > 5) {
              usePlayer.setState({ playing: false });
              return toast('Several tracks in a row could not play. Stopped.');
            }
            const why = e.data === 101 || e.data === 150 ? "isn't allowed to play outside YouTube" : "couldn't be played";
            toast(`“${t?.title ?? 'Track'}” ${why} — skipping`);
            if (st.index + 1 < st.queue.length) st.next(false);
            else usePlayer.setState({ playing: false });
          },
        },
      });
    });
    registerEngine({
      seek: (t) => ready.current && player.current?.seekTo(t, true),
    });
    return () => {
      disposed = true;
      registerEngine(null);
      try {
        player.current?.destroy();
      } catch {
        /* noop */
      }
    };
  }, []);

  // ---- track changes ----
  useEffect(() => {
    if (!current) {
      if (ready.current) player.current?.stopVideo();
      return;
    }
    useLibrary.getState().addHistory(current);
    if (!ready.current) return;
    if (loaded.current.id === current.id && loaded.current.nonce === nonce) return;
    loaded.current = { id: current.id, nonce };
    usePlayer.setState({ time: 0, duration: 0, buffering: true });
    if (usePlayer.getState().playing) player.current.loadVideoById(current.id);
    else player.current.cueVideoById(current.id);
  }, [current?.id, nonce]);

  // ---- play / pause ----
  useEffect(() => {
    if (!ready.current || !current) return;
    const p = player.current;
    const st = p.getPlayerState?.();
    if (playing && st !== S.PLAYING && st !== S.BUFFERING) p.playVideo();
    if (!playing && (st === S.PLAYING || st === S.BUFFERING)) p.pauseVideo();
  }, [playing]);

  // ---- volume ----
  useEffect(() => {
    if (!ready.current) return;
    player.current.setVolume(volume);
    muted ? player.current.mute() : player.current.unMute();
  }, [volume, muted]);

  // ---- progress polling ----
  useEffect(() => {
    const id = setInterval(() => {
      const p = player.current;
      if (!ready.current || !p?.getCurrentTime) return;
      if (p.getPlayerState() === S.PLAYING) usePlayer.getState()._progress(p.getCurrentTime(), p.getDuration());
    }, 250);
    return () => clearInterval(id);
  }, []);

  // ---- media session (lock screen / media keys) ----
  useEffect(() => {
    if (!('mediaSession' in navigator) || !current) return;
    navigator.mediaSession.metadata = new MediaMetadata({
      title: current.title,
      artist: artistNames(current),
      album: current.album?.name ?? '',
      artwork: [{ src: hiRes(current.thumbnail, 544), sizes: '544x544' }],
    });
    document.title = `${current.title} · ${artistNames(current)}`;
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
      ['seekforward', () => st().seek(st().time + 10)],
      ['seekbackward', () => st().seek(Math.max(0, st().time - 10))],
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
      ref={mount}
      className="yt-engine"
      aria-hidden={!showVideo}
      style={
        showVideo
          ? { top: rect.top, left: rect.left, width: rect.width, height: rect.height, opacity: 1, zIndex: 61 }
          : undefined
      }
    />
  );
}
