import { useEffect, useRef } from 'react';
import { readResume, registerEngine, saveResume, usePlayer } from '../store/player';
import { toast } from '../store/toast';
import { isDevice } from '../types';

/**
 * Playback engine for songs stored on the phone (Android app only). The app serves each file
 * to the page, and a plain <audio> element plays it. YouTube songs keep using YouTubeEngine;
 * whichever engine doesn't own the current song stays silent.
 */
export function DeviceEngine() {
  const audio = useRef<HTMLAudioElement>(null);
  const current = usePlayer((s) => s.queue[s.index]);
  const nonce = usePlayer((s) => s.nonce);
  const playing = usePlayer((s) => s.playing);
  const volume = usePlayer((s) => s.volume);
  const muted = usePlayer((s) => s.muted);
  const loaded = useRef<{ src?: string; nonce?: number }>({});
  const errors = useRef(0);
  /** the song restored from the last visit, which resumes where it was left */
  const restored = useRef<{ id?: string; nonce: number }>({ id: current?.id, nonce });
  const mine = isDevice(current);

  useEffect(() => {
    const a = audio.current!;
    registerEngine(
      {
        seek: (t) => {
          if (isFinite(t)) a.currentTime = t;
        },
      },
      'device',
    );
    return () => {
      registerEngine(null, 'device');
    };
  }, []);

  // ---- song changes ----
  useEffect(() => {
    const a = audio.current!;
    if (!mine || !current?.src) {
      if (loaded.current.src) {
        a.pause();
        a.removeAttribute('src');
        a.load();
        loaded.current = {};
      }
      return;
    }
    if (loaded.current.src === current.src && loaded.current.nonce === nonce) return;
    loaded.current = { src: current.src, nonce };
    a.src = current.src;
    const resume = restored.current.id === current.id && restored.current.nonce === nonce ? readResume(current.id) : 0;
    restored.current = { id: undefined, nonce: -1 };
    if (resume) a.currentTime = resume;
    usePlayer.getState()._progress(resume, 0);
    if (usePlayer.getState().playing) a.play().catch(() => {});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [current?.id, current?.src, nonce, mine]);

  // ---- play / pause ----
  useEffect(() => {
    const a = audio.current!;
    if (!mine) return;
    if (playing && a.paused) a.play().catch(() => usePlayer.setState({ playing: false }));
    if (!playing && !a.paused) a.pause();
  }, [playing, mine]);

  // ---- volume ----
  useEffect(() => {
    audio.current!.volume = muted ? 0 : volume / 100;
  }, [volume, muted]);

  // ---- events ----
  useEffect(() => {
    const a = audio.current!;
    let lastSave = 0;
    const st = usePlayer.getState;
    const ours = () => isDevice(st().current());
    const onTime = () => {
      if (!ours()) return;
      st()._progress(a.currentTime, isFinite(a.duration) ? a.duration : 0);
      const now = Date.now();
      if (now - lastSave > 5000) {
        lastSave = now;
        const c = st().current();
        if (c) saveResume(c.id, a.currentTime);
      }
    };
    const onPlaying = () => {
      errors.current = 0;
      if (ours()) usePlayer.setState({ buffering: false, ...(st().playing ? {} : { playing: true }) });
    };
    const onWaiting = () => ours() && usePlayer.setState({ buffering: true });
    // paused by something other than our own controls
    const onPause = () => {
      if (ours() && a.paused && !a.ended && st().playing) usePlayer.setState({ playing: false });
    };
    const onEnded = () => ours() && st().next(true);
    const onError = () => {
      if (!ours() || !a.getAttribute('src')) return;
      const c = st().current();
      if (++errors.current > 5) {
        usePlayer.setState({ playing: false });
        return toast('Several files in a row could not play, so playback stopped');
      }
      toast(`“${c?.title ?? 'This file'}” couldn't be played. Skipping`);
      if (st().index + 1 < st().queue.length) st().next(false);
      else usePlayer.setState({ playing: false });
    };
    a.addEventListener('timeupdate', onTime);
    a.addEventListener('durationchange', onTime);
    a.addEventListener('playing', onPlaying);
    a.addEventListener('waiting', onWaiting);
    a.addEventListener('pause', onPause);
    a.addEventListener('ended', onEnded);
    a.addEventListener('error', onError);
    return () => {
      a.removeEventListener('timeupdate', onTime);
      a.removeEventListener('durationchange', onTime);
      a.removeEventListener('playing', onPlaying);
      a.removeEventListener('waiting', onWaiting);
      a.removeEventListener('pause', onPause);
      a.removeEventListener('ended', onEnded);
      a.removeEventListener('error', onError);
    };
  }, []);

  return <audio ref={audio} preload="auto" hidden />;
}
