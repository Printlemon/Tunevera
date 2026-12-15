// Accounts: username + password, a session cookie, and one saved library per account.
import { Router, json, type NextFunction, type Request, type Response } from 'express';
import crypto from 'node:crypto';
import { promisify } from 'node:util';
import { storage, type KV } from './store.js';

const scrypt = promisify(crypto.scrypt) as (pw: string, salt: Buffer, len: number, opts: crypto.ScryptOptions) => Promise<Buffer>;
const COOKIE = 'tv_sid';
const SESSION_DAYS = 60;
const MAX_LIBRARY = 1_500_000; // characters of JSON

interface UserRecord {
  username: string;
  hash: string;
  createdAt: number;
}

const userKey = (name: string) => `user:${name.toLowerCase()}`;
const sessKey = (token: string) => `sess:${crypto.createHash('sha256').update(token).digest('hex')}`;
const libKey = (name: string) => `lib:${name.toLowerCase()}`;

async function hashPassword(pw: string): Promise<string> {
  const salt = crypto.randomBytes(16);
  const key = await scrypt(pw, salt, 64, { N: 16384, r: 8, p: 1, maxmem: 64 * 1024 * 1024 });
  return `scrypt$16384$8$1$${salt.toString('base64')}$${key.toString('base64')}`;
}

async function checkPassword(pw: string, stored: string): Promise<boolean> {
  const [alg, N, r, p, salt, hash] = stored.split('$');
  if (alg !== 'scrypt') return false;
  const want = Buffer.from(hash, 'base64');
  const got = await scrypt(pw, Buffer.from(salt, 'base64'), want.length, {
    N: +N,
    r: +r,
    p: +p,
    maxmem: 64 * 1024 * 1024,
  });
  return got.length === want.length && crypto.timingSafeEqual(got, want);
}

export function readCookie(req: Request, name: string): string | undefined {
  for (const part of (req.headers.cookie || '').split(';')) {
    const [k, ...v] = part.trim().split('=');
    if (k === name) return decodeURIComponent(v.join('='));
  }
  return undefined;
}

function setSessionCookie(req: Request, res: Response, token: string | null) {
  const secure = req.secure || req.headers['x-forwarded-proto'] === 'https';
  const parts = [
    `${COOKIE}=${token ? encodeURIComponent(token) : ''}`,
    'Path=/',
    'HttpOnly',
    'SameSite=Lax',
    `Max-Age=${token ? SESSION_DAYS * 86400 : 0}`,
  ];
  if (secure) parts.push('Secure');
  res.setHeader('Set-Cookie', parts.join('; '));
}

const clientIp = (req: Request) =>
  String(req.headers['x-forwarded-for'] || req.socket.remoteAddress || 'unknown')
    .split(',')[0]
    .trim();

class HttpError extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message);
  }
}

async function limit(kv: KV, req: Request, action: string, max: number, windowSec: number) {
  const n = await kv.incr(`rl:${action}:${clientIp(req)}`, windowSec);
  if (n > max) throw new HttpError(429, 'Too many attempts. Try again in a few minutes');
}

async function currentUser(kv: KV, req: Request): Promise<string | null> {
  const token = readCookie(req, COOKIE);
  if (!token) return null;
  return kv.get(sessKey(token));
}

async function startSession(kv: KV, req: Request, res: Response, username: string) {
  const token = crypto.randomBytes(32).toString('base64url');
  await kv.set(sessKey(token), username, SESSION_DAYS * 86400);
  setSessionCookie(req, res, token);
}

function validate(body: unknown): { username: string; password: string } {
  const b = (body || {}) as Record<string, unknown>;
  const username = String(b.username ?? '').trim();
  const password = String(b.password ?? '');
  if (!/^[a-zA-Z0-9_.-]{3,24}$/.test(username))
    throw new HttpError(400, 'Use 3 to 24 letters, numbers, dots, dashes or underscores for the username');
  if (password.length < 8) throw new HttpError(400, 'Use at least 8 characters for the password');
  if (password.length > 200) throw new HttpError(400, 'That password is too long');
  return { username, password };
}

type Handler = (kv: KV, req: Request, res: Response) => Promise<unknown>;
const handle =
  (fn: Handler) =>
  async (req: Request, res: Response) => {
    res.set('Cache-Control', 'no-store');
    const kv = storage();
    if (!kv) return res.status(503).json({ error: 'Accounts are not set up on this server' });
    try {
      const out = await fn(kv, req, res);
      if (!res.headersSent) res.json(out ?? { ok: true });
    } catch (e) {
      const status = e instanceof HttpError ? e.status : 500;
      if (status === 500) console.error('account', e);
      res.status(status).json({ error: status === 500 ? 'Something went wrong. Try again' : (e as Error).message });
    }
  };

/** Mutations must be same-origin JSON requests (blocks cross-site form posts) */
export function sameOrigin(req: Request, res: Response, next: NextFunction) {
  if (req.method === 'GET') return next();
  if (!String(req.headers['content-type'] || '').startsWith('application/json')) return res.status(415).json({ error: 'Expected JSON' });
  const origin = req.headers.origin;
  if (origin) {
    const host = req.headers['x-forwarded-host'] || req.headers.host;
    try {
      if (new URL(origin).host !== host) return res.status(403).json({ error: 'Cross-site request refused' });
    } catch {
      return res.status(403).json({ error: 'Cross-site request refused' });
    }
  }
  next();
}

export const account = Router();
account.use(json({ limit: '2mb' }), sameOrigin);

account.get('/', async (req, res) => {
  res.set('Cache-Control', 'no-store');
  const kv = storage();
  if (!kv) return res.json({ enabled: false, user: null });
  try {
    const username = await currentUser(kv, req);
    res.json({ enabled: true, storage: kv.kind, user: username ? { username } : null });
  } catch (e) {
    console.error('account', e);
    res.json({ enabled: false, user: null, error: 'Storage is not reachable' });
  }
});

account.post(
  '/signup',
  handle(async (kv, req, res) => {
    await limit(kv, req, 'signup', 10, 3600);
    const { username, password } = validate(req.body);
    const rec: UserRecord = { username, hash: await hashPassword(password), createdAt: Date.now() };
    if (!(await kv.create(userKey(username), JSON.stringify(rec)))) throw new HttpError(409, 'That username is taken');
    await startSession(kv, req, res, username);
    return { user: { username } };
  }),
);

account.post(
  '/login',
  handle(async (kv, req, res) => {
    await limit(kv, req, 'login', 20, 900);
    const { username, password } = validate(req.body);
    const raw = await kv.get(userKey(username));
    const rec: UserRecord | null = raw ? JSON.parse(raw) : null;
    // Same work and same answer whether or not the user exists
    const ok = rec ? await checkPassword(password, rec.hash) : (await hashPassword(password), false);
    if (!rec || !ok) throw new HttpError(401, 'Wrong username or password');
    await startSession(kv, req, res, rec.username);
    return { user: { username: rec.username } };
  }),
);

account.post(
  '/logout',
  handle(async (kv, req, res) => {
    const token = readCookie(req, COOKIE);
    if (token) await kv.del(sessKey(token));
    setSessionCookie(req, res, null);
    return { ok: true };
  }),
);

account.post(
  '/delete',
  handle(async (kv, req, res) => {
    const username = await currentUser(kv, req);
    if (!username) throw new HttpError(401, 'Sign in first');
    const raw = await kv.get(userKey(username));
    const rec: UserRecord | null = raw ? JSON.parse(raw) : null;
    const password = String((req.body || {}).password ?? '');
    if (!rec || !(await checkPassword(password, rec.hash))) throw new HttpError(401, 'Wrong password');
    await kv.del(libKey(username));
    await kv.del(userKey(username));
    const token = readCookie(req, COOKIE);
    if (token) await kv.del(sessKey(token));
    setSessionCookie(req, res, null);
    return { ok: true };
  }),
);

account.get(
  '/library',
  handle(async (kv, req) => {
    const username = await currentUser(kv, req);
    if (!username) throw new HttpError(401, 'Sign in first');
    const raw = await kv.get(libKey(username));
    return raw ? JSON.parse(raw) : { data: null, updatedAt: 0 };
  }),
);

account.put(
  '/library',
  handle(async (kv, req) => {
    const username = await currentUser(kv, req);
    if (!username) throw new HttpError(401, 'Sign in first');
    const { data, updatedAt } = (req.body || {}) as { data?: unknown; updatedAt?: number };
    if (!data || typeof data !== 'object') throw new HttpError(400, 'Nothing to save');
    const body = JSON.stringify({ data, updatedAt: Number(updatedAt) || Date.now() });
    if (body.length > MAX_LIBRARY) throw new HttpError(413, 'Your library is too large to sync');
    await kv.set(libKey(username), body);
    return { ok: true, updatedAt: Number(updatedAt) || Date.now() };
  }),
);
