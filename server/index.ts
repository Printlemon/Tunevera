import express from 'express';
import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import app from './app.js';

// Serve the built frontend in production
const here = path.dirname(fileURLToPath(import.meta.url));
const dist = [path.resolve(here, '../dist'), path.resolve(here, '../../dist')].find((p) => fs.existsSync(p));
if (dist) {
  app.use(express.static(dist, { maxAge: '1h', index: false }));
  app.get(/^(?!\/api\/).*/, (_req, res) => res.sendFile(path.join(dist, 'index.html')));
}

const port = Number(process.env.PORT) || 3001;
app.listen(port, () => console.log(`Tunevera server on http://localhost:${port}`));
