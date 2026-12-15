// Sign in with a YouTube Music account, the way SimpMusic and ytmusicapi do it: with the
// account's own browser cookie. A website can't show Google's login page and read the
// result, so the user copies the cookie from music.youtube.com once and pastes it in.
//
// The cookie is kept only in the user's browser, in an HttpOnly cookie that page scripts
// can't read. Each /api request carries it here, and it is passed on to YouTube Music for
// that request alone. The server never stores it.

import crypto from 'node:crypto';
import { json, Router, type NextFunction, type Request, type Response } from 'express';
import { call, cookieValue, ytAuth, type YtAuth } from './yt.js';
import { bestThumb, findKey, parseItems, parseSections, parseTwoRowItem, text, findAll, type Item } from './parse.js';
import { readCookie, sameOrigin } from './account.js';


const COOKIE = 'tv_yt';
const CHUNK = 3800; // stay under the browser's 4 KB per cookie
const MAX_CHUNKS = 3;
const DAYS = 180;

// Only the cookies YouTube needs to recognise the account; the rest of the header is dropped.
const KEEP = new Set([
  'SID', 'HSID', 'SSID', 'APISID', 'SAPISID', 'LOGIN_INFO', 'PREF',
  '__Secure-1PSID', '__Secure-3PSID', '__Secure-1PAPISID', '__Secure-3PAPISID',
  '__Secure-1PSIDTS', '__Secure-3PSIDTS', '__Secure-1PSIDCC', '__Secure-3PSIDCC', 'SIDCC',
]);

/** Accepts the cookie header value as copied from the browser ("cookie: a=b; c=d" or "a=b; c=d") */
export function cleanCookie(raw: string): string | null {
  const body = raw.trim().replace(/^cookie:\s*/i, '').replace(/[\r\n]+/g, '');
  const kept: string[] = [];
  for (const part of body.split(';')) {
    const i = part.indexOf('=');
    if (i <= 0) continue;
    const name = part.slice(0, i).trim();
    const value = part.slice(i + 1).trim();
    if (KEEP.has(name) && value && /^[\x21-\x7e]+$/.test(value)) kept.push(`${name}=${value}`);
  }
  const cookie = kept.join('; ');
  return cookieValue(cookie, 'SAPISID') || cookieValue(cookie, '__Secure-3PAPISID') ? cookie : null;
}

const authFor = (cookie: string, authUser = '0'): YtAuth => ({
  cookie,
  authUser,
  key: crypto
    .createHash('sha256')
    .update(cookieValue(cookie, 'SAPISID') || cookieValue(cookie, '__Secure-3PAPISID') || '')
    .digest('hex')
    .slice(0, 16),
});

function isSecure(req: Request) {
  return req.secure || req.headers['x-forwarded-proto'] === 'https';
}

function writeCookie(req: Request, res: Response, value: string | null) {
  const encoded = value ? Buffer.from(value).toString('base64url') : '';
  const out: string[] = [];
  for (let i = 0; i < MAX_CHUNKS; i++) {
    const part = encoded.slice(i * CHUNK, (i + 1) * CHUNK);
    const attrs = ['Path=/', 'HttpOnly', 'SameSite=Lax', `Max-Age=${part ? DAYS * 86400 : 0}`];
    if (isSecure(req)) attrs.push('Secure');
    out.push([`${COOKIE}${i}=${part}`, ...attrs].join('; '));
  }
  res.append('Set-Cookie', out);
}

function readAuth(req: Request): YtAuth | null {
  let encoded = '';
  for (let i = 0; i < MAX_CHUNKS; i++) encoded += readCookie(req, COOKIE + i) || '';
  if (!encoded) return null;
  try {
    const [cookie, authUser] = Buffer.from(encoded, 'base64url').toString().split('\n');
    return cookie ? authFor(cookie, authUser || '0') : null;
  } catch {
    return null;
  }
}

/** Runs every /api request inside the signed-in user's context, when there is one */
export function withYtAuth(req: Request, res: Response, next: NextFunction) {
  const auth = readAuth(req);
  if (auth) {
    // personal responses must never be kept by shared caches
    res.locals.personal = true;
    res.vary('Cookie');
  }
  ytAuth.run(auth, () => next());
}

export interface YtProfile {
  name: string;
  handle: string;
  photo: string;
}

async function profile(): Promise<YtProfile | null> {
  const d = await call('/account/account_menu', {});
  const h = findKey(d, 'activeAccountHeaderRenderer');
  if (!h) return null;
  return {
    name: text(h.accountName),
    handle: text(h.channelHandle),
    photo: bestThumb(h.accountPhoto, 88),
  };
}

const profileCache = new Map<string, { t: number; p: YtProfile | null }>();

export const ytAccount = Router();
ytAccount.use(json({ limit: '64kb' }), sameOrigin);
ytAccount.use((_req, res, next) => {
  res.set('Cache-Control', 'no-store');
  next();
});

ytAccount.get('/', async (req, res) => {
  const auth = ytAuth.getStore();
  if (!auth) return res.json({ signedIn: false });
  try {
    const hit = profileCache.get(auth.key);
    const p = hit && Date.now() - hit.t < 10 * 60_000 ? hit.p : await profile();
    profileCache.set(auth.key, { t: Date.now(), p });
    if (profileCache.size > 200) profileCache.delete(profileCache.keys().next().value!);
    if (!p) {
      // YouTube no longer accepts this cookie (signed out, or the password changed)
      writeCookie(req, res, null);
      return res.json({ signedIn: false, expired: true });
    }
    res.json({ signedIn: true, profile: p });
  } catch (e) {
    console.error('yt account', e);
    res.json({ signedIn: true, profile: null, error: "YouTube Music didn't answer" });
  }
});

ytAccount.post('/login', async (req, res) => {
  const raw = typeof req.body?.cookie === 'string' ? req.body.cookie : '';
  const authUser = /^\d{1,2}$/.test(String(req.body?.authUser ?? '')) ? String(req.body.authUser) : '0';
  const cookie = cleanCookie(raw);
  if (!cookie)
    return res.status(400).json({
      error: "That doesn't look like a signed-in YouTube Music cookie. Copy the whole cookie value from a request to music.youtube.com.",
    });
  const auth = authFor(cookie, authUser);
  try {
    const p = await ytAuth.run(auth, profile);
    if (!p) return res.status(401).json({ error: 'YouTube Music says this cookie is not signed in. Copy a fresh one and try again.' });
    profileCache.set(auth.key, { t: Date.now(), p });
    writeCookie(req, res, `${cookie}\n${authUser}`);
    res.json({ signedIn: true, profile: p });
  } catch (e) {
    console.error('yt login', e);
    res.status(502).json({ error: "Couldn't reach YouTube Music. Try again in a moment." });
  }
});

ytAccount.post('/logout', (req, res) => {
  const auth = ytAuth.getStore();
  if (auth) profileCache.delete(auth.key);
  writeCookie(req, res, null);
  res.json({ signedIn: false });
});

const needAuth = (res: Response) => {
  if (ytAuth.getStore()) return false;
  res.status(401).json({ error: 'Sign in with YouTube Music first' });
  return true;
};

/** The account's playlists, including the ones it saved */
ytAccount.get('/playlists', async (_req, res) => {
  if (needAuth(res)) return;
  try {
    const d = await call('/browse', { browseId: 'FEmusic_liked_playlists' });
    const items: Item[] = findAll(d, 'musicTwoRowItemRenderer')
      .map(parseTwoRowItem)
      .filter((i): i is Item => !!i && i.type === 'playlist');
    res.json({ items });
  } catch (e) {
    console.error('yt playlists', e);
    res.status(502).json({ error: "Couldn't load your playlists" });
  }
});

/** Recently played on YouTube Music, on any device */
ytAccount.get('/history', async (_req, res) => {
  if (needAuth(res)) return;
  try {
    const d = await call('/browse', { browseId: 'FEmusic_history' });
    const sl = findKey(d.contents, 'sectionListRenderer');
    const sections = parseSections(sl?.contents);
    const items = sections.length ? sections.flatMap((s) => s.items) : parseItems(findKey(d, 'musicShelfRenderer')?.contents);
    res.json({ items: items.slice(0, 200) });
  } catch (e) {
    console.error('yt history', e);
    res.status(502).json({ error: "Couldn't load your history" });
  }
});

/** Like, dislike or clear a rating on the account */
ytAccount.post('/rate', async (req, res) => {
  if (needAuth(res)) return;
  const id = String(req.body?.id || '');
  const rating = String(req.body?.rating || '');
  const endpoint = { like: '/like/like', dislike: '/like/dislike', none: '/like/removelike' }[rating];
  if (!/^[\w-]{11}$/.test(id) || !endpoint) return res.status(400).json({ error: 'Bad request' });
  try {
    await call(endpoint, { target: { videoId: id } });
    res.json({ ok: true });
  } catch (e) {
    console.error('yt rate', e);
    res.status(502).json({ error: "YouTube Music didn't save that" });
  }
});

