// HTTP server for the office PC: serves the built app and the JSON API over the shared database.
// Used by the desktop window (Electron main) and by `npm run server`.

import http from 'node:http';
import { readFile, stat } from 'node:fs/promises';
import { networkInterfaces } from 'node:os';
import { extname, join, normalize, resolve, sep } from 'node:path';
import { ApiError } from './store.mjs';
import { deviceName } from './audit.mjs';

const COOKIE = 'nc_session';
const MAX_JSON = 300 * 1024 * 1024; // a restore carries every attached file, so it can be large
const MAX_FILE = 5 * 1024 * 1024;
/** File types that can be attached as proof. SVG and other types that can carry script are refused. */
export const ATTACHMENT_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp', 'image/gif', 'application/pdf']);
const MIME = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml', '.png': 'image/png', '.ico': 'image/x-icon', '.json': 'application/json',
  '.webmanifest': 'application/manifest+json', '.woff2': 'font/woff2', '.woff': 'font/woff', '.txt': 'text/plain; charset=utf-8',
};

/** Only this PC and private (office Wi-Fi / LAN) addresses may connect. */
export function isPrivateAddress(addr = '') {
  const a = addr.replace(/^::ffff:/, '');
  if (a === '::1' || a === '127.0.0.1' || a.startsWith('127.')) return true;
  if (/^10\./.test(a) || /^192\.168\./.test(a) || /^169\.254\./.test(a)) return true;
  const m = a.match(/^172\.(\d+)\./);
  if (m && Number(m[1]) >= 16 && Number(m[1]) <= 31) return true;
  // Tailscale (remote access for the owner's own signed-in devices): 100.64.0.0/10
  const t = a.match(/^100\.(\d+)\./);
  if (t && Number(t[1]) >= 64 && Number(t[1]) <= 127) return true;
  return /^(fe80|fc|fd)/i.test(a);
}
const isLoopback = (addr = '') => ['::1', '127.0.0.1'].includes(addr.replace(/^::ffff:/, '')) || addr.replace(/^::ffff:/, '').startsWith('127.');

/** LAN addresses other devices can open. */
export function lanUrls(port) {
  const out = [];
  for (const list of Object.values(networkInterfaces())) {
    for (const n of list ?? []) if (n.family === 'IPv4' && !n.internal) out.push(`http://${n.address}:${port}/`);
  }
  return out;
}

const cookieValue = (req, name) => {
  for (const part of (req.headers.cookie ?? '').split(';')) {
    const [k, ...v] = part.trim().split('=');
    if (k === name) return decodeURIComponent(v.join('='));
  }
  return undefined;
};

const sessionCookie = (token, maxAge) => `${COOKIE}=${encodeURIComponent(token)}; HttpOnly; SameSite=Strict; Path=/; Max-Age=${maxAge}`;
const clearCookie = `${COOKIE}=; HttpOnly; SameSite=Strict; Path=/; Max-Age=0`;

function send(res, status, body, headers = {}) {
  const data = typeof body === 'string' || Buffer.isBuffer(body) ? body : JSON.stringify(body);
  res.writeHead(status, { 'Content-Type': typeof body === 'string' || Buffer.isBuffer(body) ? headers['Content-Type'] ?? 'text/plain; charset=utf-8' : 'application/json; charset=utf-8', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', ...headers });
  res.end(data);
}

function readBody(req, limit) {
  return new Promise((resolveBody, reject) => {
    const chunks = [];
    let size = 0;
    req.on('data', (c) => {
      size += c.length;
      if (size > limit) {
        reject(new ApiError(413, 'This is too large to send.'));
        req.destroy();
      } else chunks.push(c);
    });
    req.on('end', () => resolveBody(Buffer.concat(chunks)));
    req.on('error', reject);
  });
}

async function readJson(req) {
  const buf = await readBody(req, MAX_JSON);
  try {
    return buf.length ? JSON.parse(buf.toString('utf8')) : {};
  } catch {
    throw new ApiError(400, 'Bad request');
  }
}


/**
 * The real device address. Requests through Tailscale's HTTPS address (https://<pc>.ts.net) reach this
 * server from Tailscale on this same PC, which passes the phone's address in X-Forwarded-For. That header is
 * trusted only from this PC, so a phone on the HTTPS address is never mistaken for the office PC itself.
 */
export function clientAddress(req) {
  const sock = req.socket?.remoteAddress ?? '';
  if (!isLoopback(sock)) return sock;
  const fwd = String(req.headers?.['x-forwarded-for'] ?? '').split(',')[0].trim();
  return fwd || sock;
}

const shortIp = (ip) => String(ip).replace(/^::ffff:/, '');
/** Who did it, for the history log: "admin · Chrome on Android (10.75.182.40)". */
const actor = (user, ip) => {
  const device = deviceName(user?.label ?? '');
  const where = ['::1', '127.0.0.1'].includes(shortIp(ip)) ? 'this PC' : shortIp(ip);
  return `${user?.name ?? 'admin'}${device ? ` · ${device}` : ''} (${where})`;
};

export function createAppServer({ store, distDir, port = 4173, host = '0.0.0.0', dbPath = '', backups = undefined }) {
  const failures = new Map(); // ip -> { count, until }
  const streams = new Set();

  // Live updates to every open screen.
  store.subscribe((event) => {
    const msg = `id: ${event.seq}\ndata: ${JSON.stringify(event)}\n\n`;
    for (const res of streams) res.write(msg);
  });
  const heartbeat = setInterval(() => {
    for (const res of streams) res.write(': ping\n\n');
  }, 25000);

  const server = http.createServer(async (req, res) => {
    const ip = clientAddress(req);
    try {
      if (!isPrivateAddress(ip)) return send(res, 403, 'Only devices on the office network can use Nila Chit.');
      const url = new URL(req.url ?? '/', 'http://local');
      const path = url.pathname;

      if (!path.startsWith('/api/')) return serveStatic(path, res);

      // Requests that change data must come from this app (not another web page).
      if (req.method !== 'GET' && req.method !== 'HEAD') {
        const origin = req.headers.origin;
        if (origin && new URL(origin).host !== req.headers.host) throw new ApiError(403, 'Request from another site refused.');
        if (req.headers['x-nila-chit'] !== '1') throw new ApiError(403, 'Request refused.');
      }

      const token = cookieValue(req, COOKIE);
      const user = store.sessionUser(token);

      // ---- no login needed ----
      if (path === '/api/status' && req.method === 'GET') {
        return send(res, 200, { needsSetup: !store.hasAdmin(), authed: !!user, user: user?.name ?? null, local: isLoopback(ip) });
      }
      if (path === '/api/setup' && req.method === 'POST') {
        if (!isLoopback(ip)) throw new ApiError(403, 'Set the admin password on the office PC itself.');
        const { password } = await readJson(req);
        const admin = store.setupAdmin(password);
        const s = store.createSession(admin.id, 'setup');
        store.logEvent({ module: 'login', action: 'admin.setup', description: 'Admin password set (first-time setup)' }, actor({ name: 'admin', label: 'setup' }, ip));
        return send(res, 200, { ok: true }, { 'Set-Cookie': sessionCookie(s.token, s.maxAge) });
      }
      if (path === '/api/login' && req.method === 'POST') {
        const f = failures.get(ip);
        if (f && f.until > Date.now()) throw new ApiError(429, `Too many wrong passwords. Try again in ${Math.ceil((f.until - Date.now()) / 1000)} seconds.`);
        const { password } = await readJson(req);
        const u = store.checkPassword(password);
        if (!u) {
          const count = (f?.count ?? 0) + 1;
          failures.set(ip, { count, until: count >= 5 ? Date.now() + 60000 : 0 });
          const who = actor({ name: 'someone', label: req.headers['user-agent'] ?? '' }, ip);
          store.logEvent(count >= 5
            ? { module: 'login', action: 'login.locked', description: `Login locked for 1 minute after ${count} wrong passwords`, detail: { attempts: count } }
            : { module: 'login', action: 'login.failed', description: `Wrong password entered (attempt ${count} of 5)`, detail: { attempts: count } }, who);
          throw new ApiError(401, 'Wrong password.');
        }
        failures.delete(ip);
        const s = store.createSession(u.id, req.headers['user-agent'] ?? '');
        store.logEvent({ module: 'login', action: 'login.success', description: 'Logged in' }, actor({ name: u.name, label: req.headers['user-agent'] ?? '' }, ip));
        return send(res, 200, { ok: true }, { 'Set-Cookie': sessionCookie(s.token, s.maxAge) });
      }

      // ---- everything else needs a login ----
      if (!user) throw new ApiError(401, 'Please log in.');

      if (path === '/api/logout' && req.method === 'POST') {
        store.logEvent({ module: 'login', action: 'logout', description: 'Logged out' }, actor(user, ip));
        store.endSession(token);
        return send(res, 200, { ok: true }, { 'Set-Cookie': clearCookie });
      }
      if (path === '/api/password' && req.method === 'POST') {
        const { current, next } = await readJson(req);
        store.changePassword(user.id, current, next);
        store.endOtherSessions(user.id, token);
        store.logEvent({ module: 'settings', action: 'password.changed', description: 'Admin password changed (other devices were logged out)' }, actor(user, ip));
        return send(res, 200, { ok: true });
      }
      if (path === '/api/info' && req.method === 'GET') {
        return send(res, 200, { urls: lanUrls(port), local: `http://localhost:${port}/`, dbPath, backupDir: backups?.dir ?? null, backups: backups?.list() ?? [] });
      }
      if (path === '/api/snapshot' && req.method === 'GET') return send(res, 200, store.snapshot());
      if (path === '/api/changes' && req.method === 'GET') return send(res, 200, store.changesSince(url.searchParams.get('since')));
      if (path === '/api/backup' && req.method === 'GET') {
        store.logEvent({ module: 'backup', action: 'backup.downloaded', description: 'Backup downloaded' }, actor(user, ip));
        return send(res, 200, store.backup());
      }
      if (path === '/api/audit' && req.method === 'GET') {
        const p = (k) => url.searchParams.get(k) ?? undefined;
        return send(res, 200, { entries: store.auditList({ module: p('module'), from: p('from'), to: p('to'), q: p('q'), before: p('before'), limit: p('limit') }) });
      }
      if (path === '/api/ops' && req.method === 'POST') {
        const { ops } = await readJson(req);
        if (backups && Array.isArray(ops) && ops.some((o) => o?.op === 'restore')) {
          // A restore replaces everything: keep a copy of the current data first, or do not restore.
          try {
            backups.now('before-restore');
          } catch (e) {
            console.error(e);
            throw new ApiError(500, 'Could not make a safety copy of the current data, so nothing was restored.');
          }
        }
        const { result, changes } = store.runOps(ops, actor(user, ip));
        return send(res, 200, { results: result, changes });
      }
      if (path === '/api/events' && req.method === 'GET') {
        res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-store', Connection: 'keep-alive', 'X-Accel-Buffering': 'no' });
        res.write(`retry: 3000\nevent: hello\ndata: ${JSON.stringify({ seq: store.lastSeq() })}\n\n`);
        streams.add(res);
        req.on('close', () => streams.delete(res));
        return;
      }
      if (path === '/api/attachments' && req.method === 'POST') {
        const type = String(req.headers['content-type'] ?? '');
        const name = decodeURIComponent(String(req.headers['x-file-name'] ?? 'file'));
        if (!ATTACHMENT_TYPES.has(type)) throw new ApiError(400, 'Only photos (JPG, PNG, WebP, GIF) and PDF files can be attached.');
        const bytes = await readBody(req, MAX_FILE);
        if (!bytes.length) throw new ApiError(400, 'The file is empty.');
        const num = (k) => (url.searchParams.get(k) ? Number(url.searchParams.get(k)) : undefined);
        const { result } = store.addAttachment({ paymentId: num('paymentId'), payoutId: num('payoutId'), name, type }, bytes, actor(user, ip));
        return send(res, 200, result);
      }
      const m = path.match(/^\/api\/attachments\/(\d+)$/);
      if (m && req.method === 'GET') {
        const b = store.getBlob(m[1]);
        if (!b) throw new ApiError(404, 'File not found');
        // Files people attach are served so a browser never runs them (an older SVG upload included).
        const safeType = ATTACHMENT_TYPES.has(b.type) ? b.type : 'application/octet-stream';
        return send(res, 200, b.data, {
          'Content-Type': safeType,
          'Content-Disposition': `attachment; filename="file-${Number(m[1])}"`,
          'Content-Security-Policy': "default-src 'none'; sandbox",
          'Cache-Control': 'private, max-age=31536000, immutable',
        });
      }
      throw new ApiError(404, 'Not found');
    } catch (e) {
      const status = e instanceof ApiError ? e.status : 500;
      if (status === 500) console.error(e);
      if (!res.headersSent) send(res, status, { error: status === 500 ? 'Something went wrong on the office PC.' : e.message });
      else res.end();
    }
  });

  const root = resolve(distDir);
  async function serveStatic(path, res) {
    let file = normalize(join(root, decodeURIComponent(path)));
    if (!file.startsWith(root + sep) && file !== root) return send(res, 403, 'Forbidden');
    let info = await stat(file).catch(() => null);
    if (!info || info.isDirectory()) {
      if (extname(path)) return send(res, 404, 'Not found');
      file = join(root, 'index.html'); // the app handles its own pages
      info = await stat(file).catch(() => null);
      if (!info) return send(res, 503, 'The app is not built yet. Run "npm run build" first.');
    }
    const body = await readFile(file);
    const immutable = /[\\/]assets[\\/]/.test(file);
    send(res, 200, body, { 'Content-Type': MIME[extname(file).toLowerCase()] ?? 'application/octet-stream', 'Cache-Control': immutable ? 'public, max-age=31536000, immutable' : 'no-cache' });
  }

  return {
    server,
    listen: () => new Promise((ok, fail) => {
      server.once('error', fail);
      server.listen(port, host, () => ok(server.address()));
    }),
    close: () => {
      clearInterval(heartbeat);
      backups?.stop();
      for (const r of streams) r.end();
      return new Promise((ok) => server.close(() => ok()));
    },
    /** For the desktop window on this PC: a session for the admin, without typing the password. */
    desktopSession: () => {
      const admin = store.adminUser();
      if (!admin) return undefined;
      return store.createSession(admin.id, 'desktop app');
    },
    cookieName: COOKIE,
  };
}
