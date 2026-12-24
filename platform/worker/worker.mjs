// Cloudflare Worker entry for نَسَب بندپی (full-stack, single Worker):
//   • static SPA (dist/)          → env.ASSETS
//   • /api/*                      → one Durable Object (NasabDO) whose SQLite storage is the database
//                                   and whose key/value storage keeps the generated JWT secret + master key.
// The existing Node server (platform/server/server.mjs) is reused unchanged through a tiny
// Web Request/Response adapter + the synchronous SQLite shim.
import { makeSqliteShim } from './sqlite-shim.mjs';

function randomHex(bytes = 32) {
  const arr = new Uint8Array(bytes);
  crypto.getRandomValues(arr);
  return [...arr].map((b) => b.toString(16).padStart(2, '0')).join('');
}

function toBuf(chunk) {
  if (Buffer.isBuffer(chunk)) return chunk;
  if (chunk instanceof Uint8Array) return Buffer.from(chunk);
  return Buffer.from(String(chunk), 'utf8');
}

function makeReqShim(request, url, headers, bodyBuf) {
  const listeners = {};
  const fired = {};
  const fire = (ev) => {
    if (fired[ev]) return;
    fired[ev] = true;
    if (ev === 'data' && (!bodyBuf || bodyBuf.length === 0)) return;
    for (const cb of listeners[ev] || []) {
      try {
        cb(ev === 'data' ? bodyBuf : undefined);
      } catch {
        /* listener errors are surfaced through the promise in readBody */
      }
    }
  };
  return {
    method: request.method,
    url: url.pathname + url.search,
    headers,
    socket: { remoteAddress: headers['cf-connecting-ip'] || headers['x-forwarded-for'] || '127.0.0.1' },
    on(ev, cb) {
      (listeners[ev] = listeners[ev] || []).push(cb);
      if (ev === 'data' || ev === 'end') queueMicrotask(() => fire(ev));
      return this;
    },
    once(ev, cb) {
      return this.on(ev, cb);
    },
    off() {
      return this;
    },
    resume() {},
    destroy() {},
  };
}

function makeResShim() {
  const headers = new Headers();
  let status = 200;
  const chunks = [];
  let resolveDone;
  const done = new Promise((r) => {
    resolveDone = r;
  });
  const res = {
    writableEnded: false,
    statusCode: 200,
    writeHead(code, hdrs) {
      status = code;
      this.statusCode = code;
      if (hdrs) for (const [k, v] of Object.entries(hdrs)) this.setHeader(k, v);
      return this;
    },
    setHeader(k, v) {
      const key = String(k);
      if (Array.isArray(v)) {
        headers.delete(key);
        for (const item of v) headers.append(key, String(item));
      } else {
        headers.set(key, String(v));
      }
    },
    getHeader(k) {
      return headers.get(String(k));
    },
    write(chunk) {
      if (chunk !== undefined && chunk !== null) chunks.push(toBuf(chunk));
      return true;
    },
    end(chunk) {
      if (this.writableEnded) return this;
      if (chunk !== undefined && chunk !== null) chunks.push(toBuf(chunk));
      this.writableEnded = true;
      resolveDone();
      return this;
    },
  };
  return {
    res,
    done,
    finish() {
      const buf = chunks.length ? Buffer.concat(chunks) : null;
      if (status === 204 || status === 304) {
        headers.delete('content-length');
        return new Response(null, { status, headers });
      }
      return new Response(buf, { status, headers });
    },
  };
}

async function handleWithShims(handle, request) {
  const url = new URL(request.url);
  const headers = {};
  request.headers.forEach((value, key) => {
    headers[key.toLowerCase()] = value;
  });
  // the DO stub request may not carry the original Host / scheme headers; restore them
  if (!headers.host) headers.host = url.host;
  if (!headers['x-forwarded-proto']) headers['x-forwarded-proto'] = url.protocol.replace(':', '');
  let bodyBuf = Buffer.alloc(0);
  if (request.method !== 'GET' && request.method !== 'HEAD') {
    const ab = await request.arrayBuffer();
    if (ab.byteLength) bodyBuf = Buffer.from(ab);
  }
  const reqShim = makeReqShim(request, url, headers, bodyBuf);
  const { res, done, finish } = makeResShim();
  try {
    await handle(reqShim, res);
  } catch (err) {
    console.error('[worker-api-error]', request.method, url.pathname, err && err.stack ? err.stack : err);
    if (!res.writableEnded) {
      res.writeHead(500, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify({ error: { code: 'internal_error', message: 'خطای داخلی سرور رخ داد.' } }));
    }
  }
  await done;
  return finish();
}

export class NasabDO {
  constructor(ctx, env) {
    this.ctx = ctx;
    this.env = env;
    this.sql = ctx.storage.sql;
    this.ready = ctx.blockConcurrencyWhile(async () => {
      // persistent per-deployment secrets (generated once, never committed to the repo)
      // read both in parallel to shave a round-trip off the cold-start path
      const [storedJwt, storedMaster] = await Promise.all([ctx.storage.get('jwt_secret'), ctx.storage.get('master_key')]);
      let jwt = storedJwt;
      if (!jwt) {
        jwt = randomHex(32);
        await ctx.storage.put('jwt_secret', jwt);
      }
      let master = storedMaster;
      if (!master) {
        master = randomHex(32);
        await ctx.storage.put('master_key', master);
      }

      // uploaded images (About page logo/photo) are stored in DO SQL instead of the filesystem
      this.sql.exec("CREATE TABLE IF NOT EXISTS uploads (name TEXT PRIMARY KEY, size INTEGER, data BLOB, created_at TEXT DEFAULT (datetime('now')))");

      globalThis.__NASAB_WORKER_RUNTIME__ = true;
      globalThis.__NASAB_SQLITE_SHIM__ = makeSqliteShim(ctx.storage);
      globalThis.__NASAB_ENV__ = {
        NASAB_JWT_SECRET: env.NASAB_JWT_SECRET || jwt,
        NASAB_MASTER_KEY: env.NASAB_MASTER_KEY || master,
        NASAB_SECURE_COOKIES: env.NASAB_SECURE_COOKIES !== undefined ? String(env.NASAB_SECURE_COOKIES) : '1',
        NASAB_ALLOWED_ORIGINS: env.NASAB_ALLOWED_ORIGINS || '',
        // OTP debug is OFF by default (production). Only pass it through when explicitly set;
        // otherwise the admin «تنظیمات پیامک و ورود» setting decides.
        ...(env.NASAB_OTP_DEBUG !== undefined ? { NASAB_OTP_DEBUG: String(env.NASAB_OTP_DEBUG) } : {}),
        ...(env.NASAB_OTP_TTL !== undefined ? { NASAB_OTP_TTL: String(env.NASAB_OTP_TTL) } : {}),
        NASAB_SMS_WEBHOOK_URL: env.NASAB_SMS_WEBHOOK_URL || '',
        GOOGLE_CLIENT_ID: env.GOOGLE_CLIENT_ID || '',
        GOOGLE_CLIENT_SECRET: env.GOOGLE_CLIENT_SECRET || '',
        GOOGLE_REDIRECT_URI: env.GOOGLE_REDIRECT_URI || '',
        GOOGLE_AUTH_URL: env.GOOGLE_AUTH_URL || '',
        GOOGLE_TOKEN_URL: env.GOOGLE_TOKEN_URL || '',
        GOOGLE_USERINFO_URL: env.GOOGLE_USERINFO_URL || '',
      };
      globalThis.__NASAB_STORAGE__ = {
        has: (name) => this.sql.exec('SELECT 1 AS x FROM uploads WHERE name = ?', name).toArray().length > 0,
        write: (name, buf) => {
          const bytes = buf instanceof Uint8Array ? buf : new Uint8Array(buf);
          this.sql.exec('INSERT INTO uploads (name, size, data) VALUES (?, ?, ?) ON CONFLICT(name) DO UPDATE SET size = excluded.size, data = excluded.data', name, bytes.byteLength, bytes);
        },
        read: (name) => {
          const row = this.sql.exec('SELECT data FROM uploads WHERE name = ?', name).toArray()[0];
          if (!row || row.data === null || row.data === undefined) return null;
          const d = row.data;
          return d instanceof Uint8Array ? d : new Uint8Array(d);
        },
      };

      const mod = await import('../server/server.mjs');
      this.handle = mod.handleRequest;
      if (!this.booted) {
        mod.bootstrapDatabase();
        this.booted = true;
      }
    });
  }

  async fetch(request) {
    await this.ready;
    return handleWithShims(this.handle, request);
  }
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.pathname.startsWith('/api/')) {
      const id = env.NASAB.idFromName('main');
      return env.NASAB.get(id).fetch(request);
    }
    return env.ASSETS.fetch(request);
  },
};
