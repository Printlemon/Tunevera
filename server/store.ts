// Key-value storage for accounts.
//  - Upstash Redis (free tier), connected from the Vercel dashboard: Storage -> Upstash -> Redis.
//    Vercel then sets KV_REST_API_URL / KV_REST_API_TOKEN (or UPSTASH_REDIS_REST_URL / _TOKEN).
//  - A JSON file in ./data when the app runs on your own computer or server.
//  - Nothing on Vercel without Redis: serverless functions have no lasting disk, so accounts are off.

import fs from 'node:fs';
import path from 'node:path';

export interface KV {
  kind: 'redis' | 'file';
  get(key: string): Promise<string | null>;
  set(key: string, value: string, ttlSec?: number): Promise<void>;
  /** Set only if the key does not exist yet; true when it was set */
  create(key: string, value: string): Promise<boolean>;
  del(key: string): Promise<void>;
  /** Increment a counter that expires ttlSec after it was first created */
  incr(key: string, ttlSec: number): Promise<number>;
}

function redis(url: string, token: string): KV {
  const cmd = async (...args: (string | number)[]) => {
    const r = await fetch(url, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify(args),
      signal: AbortSignal.timeout(8000),
    });
    const j = (await r.json().catch(() => ({}))) as { result?: unknown; error?: string };
    if (!r.ok || j.error) throw new Error(`Storage error: ${j.error || r.status}`);
    return j.result;
  };
  return {
    kind: 'redis',
    get: async (k) => ((await cmd('GET', k)) as string | null) ?? null,
    set: async (k, v, ttl) => void (ttl ? await cmd('SET', k, v, 'EX', ttl) : await cmd('SET', k, v)),
    create: async (k, v) => (await cmd('SET', k, v, 'NX')) === 'OK',
    del: async (k) => void (await cmd('DEL', k)),
    incr: async (k, ttl) => {
      const n = Number(await cmd('INCR', k));
      if (n === 1) await cmd('EXPIRE', k, ttl);
      return n;
    },
  };
}

function fileStore(dir: string): KV {
  const file = path.join(dir, 'tunevera-db.json');
  let data: Record<string, { v: string; exp?: number }> = {};
  try {
    data = JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch {
    /* first run */
  }
  let timer: NodeJS.Timeout | null = null;
  const save = () => {
    if (timer) return;
    timer = setTimeout(() => {
      timer = null;
      fs.mkdirSync(dir, { recursive: true });
      const tmp = file + '.tmp';
      fs.writeFileSync(tmp, JSON.stringify(data));
      fs.renameSync(tmp, file);
    }, 200);
  };
  const live = (k: string) => {
    const e = data[k];
    if (e?.exp && e.exp < Date.now()) {
      delete data[k];
      return undefined;
    }
    return e;
  };
  return {
    kind: 'file',
    get: async (k) => live(k)?.v ?? null,
    set: async (k, v, ttl) => {
      data[k] = { v, exp: ttl ? Date.now() + ttl * 1000 : undefined };
      save();
    },
    create: async (k, v) => {
      if (live(k)) return false;
      data[k] = { v };
      save();
      return true;
    },
    del: async (k) => {
      delete data[k];
      save();
    },
    incr: async (k, ttl) => {
      const e = live(k);
      const n = (e ? Number(e.v) : 0) + 1;
      data[k] = { v: String(n), exp: e?.exp ?? Date.now() + ttl * 1000 };
      save();
      return n;
    },
  };
}

let kv: KV | null | undefined;
export function storage(): KV | null {
  if (kv !== undefined) return kv;
  const env = process.env;
  const url = env.KV_REST_API_URL || env.UPSTASH_REDIS_REST_URL;
  const token = env.KV_REST_API_TOKEN || env.UPSTASH_REDIS_REST_TOKEN;
  if (url && token) kv = redis(url, token);
  else if (!env.VERCEL) kv = fileStore(path.resolve(env.DATA_DIR || 'data'));
  else kv = null;
  return kv;
}
