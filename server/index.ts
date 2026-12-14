import express, { type Request, type Response } from 'express';
import cors from 'cors';
import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import * as yt from './yt.js';

const app = express();
app.use(cors());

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
app.get('/api/lyrics/:id', route((r) =>
  yt.lyrics(String(r.params.id), q(r, 'title'), q(r, 'artist'), Number(q(r, 'duration')) || undefined),
));
app.get('/api/related/:id', route((r) => yt.related(String(r.params.id))));

// Serve the built frontend in production
const here = path.dirname(fileURLToPath(import.meta.url));
const dist = [path.resolve(here, '../dist'), path.resolve(here, '../../dist')].find((p) => fs.existsSync(p));
if (dist) {
  app.use(express.static(dist, { maxAge: '1h', index: false }));
  app.get(/^(?!\/api\/).*/, (_req, res) => res.sendFile(path.join(dist, 'index.html')));
}

const port = Number(process.env.PORT) || 3001;
app.listen(port, () => console.log(`Tunevera server on http://localhost:${port}`));
