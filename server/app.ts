import express, { type Request, type Response } from 'express';
import cors from 'cors';
import * as yt from './yt.js';
import { getLyrics, PROVIDERS, type ProviderId } from './lyrics.js';
import { account } from './account.js';

export const app = express();
app.use(cors());
app.set('trust proxy', true);
app.use('/api/account', account);

const q = (req: Request, k: string) => {
  const v = req.query[k];
  return typeof v === 'string' && v ? v : undefined;
};

const route =
  (fn: (req: Request) => Promise<unknown>) =>
  async (req: Request, res: Response) => {
    try {
      const data = await fn(req);
      res.set('Cache-Control', 'public, max-age=120');
      res.json(data);
    } catch (e) {
      console.error(req.path, e);
      res.status(502).json({ error: (e as Error).message || 'Upstream error' });
    }
  };

app.get('/api/home', route((r) => {
  const c = q(r, 'continuation');
  return c ? yt.homeContinuation(c) : yt.home(q(r, 'params'));
}));
app.get('/api/explore', route(() => yt.explore()));
app.get('/api/moods', route(() => yt.moods()));
app.get('/api/mood-art', async (_req, res) => {
  try {
    const art = await yt.moodArt();
    // the same for everyone: let Vercel's CDN keep it for a day
    res.set('Cache-Control', 'public, max-age=3600, s-maxage=86400, stale-while-revalidate=604800');
    res.json(art);
  } catch (e) {
    res.status(502).json({ error: (e as Error).message });
  }
});
app.get('/api/mood', route((r) => yt.moodPage(q(r, 'browseId')!, q(r, 'params')!)));
app.get('/api/search', route((r) => {
  const c = q(r, 'continuation');
  return c ? yt.searchContinuation(c) : yt.search(q(r, 'q') || '', q(r, 'filter'));
}));
app.get('/api/suggest', route((r) => yt.suggestions(q(r, 'q') || '')));
app.get('/api/album/:id', route((r) => yt.album(String(r.params.id))));
app.get('/api/playlist/:id', route((r) => {
  const c = q(r, 'continuation');
  return c ? yt.playlistContinuation(c) : yt.playlist(String(r.params.id));
}));
app.get('/api/artist/:id', route((r) => yt.artist(String(r.params.id))));
app.get('/api/browse/:id', route((r) => yt.browseMore(String(r.params.id), q(r, 'params'))));
app.get('/api/next', route((r) => {
  const c = q(r, 'continuation');
  return c ? yt.nextContinuation(q(r, 'playlistId')!, c) : yt.next(q(r, 'videoId'), q(r, 'playlistId'), q(r, 'params'));
}));
app.get('/api/lyrics-providers', route(async () => PROVIDERS));
app.get('/api/lyrics/:id', route(async (r) => {
  const p = q(r, 'provider');
  const provider = (PROVIDERS.some((x) => x.id === p) ? p : 'auto') as ProviderId | 'auto';
  return (
    (await getLyrics(
      {
        videoId: String(r.params.id),
        title: q(r, 'title') || '',
        artist: q(r, 'artist') || '',
        album: q(r, 'album'),
        duration: Number(q(r, 'duration')) || undefined,
      },
      provider,
    )) ?? { provider: null, source: '', providers: PROVIDERS }
  );
}));
app.get('/api/related/:id', route((r) => yt.related(String(r.params.id))));

export default app;
