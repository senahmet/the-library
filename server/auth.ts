// Sign-in for at most two people. Accounts are created and changed only from the command line (server/passwd.ts);
// the browser can sign in and out, nothing more. Sessions are random tokens kept (hashed) in the database.
import { createHash, randomBytes, scrypt as scryptCb, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';
import type express from 'express';
import { db } from './db.ts';

export const MAX_USERS = 2;
const COOKIE = 'library_session';
const SESSION_DAYS = Math.min(365, Math.max(1, Number(process.env.SESSION_DAYS) || 30));
const scrypt = promisify(scryptCb) as (pw: string, salt: Buffer, len: number, opts: object) => Promise<Buffer>;
const KDF = { N: 32768, r: 8, p: 1, maxmem: 64 * 1024 * 1024 };

db.exec(`
  CREATE TABLE IF NOT EXISTS users (
    name TEXT PRIMARY KEY,
    hash TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );
  CREATE TABLE IF NOT EXISTS sessions (
    token_hash TEXT PRIMARY KEY,
    user TEXT NOT NULL REFERENCES users (name) ON DELETE CASCADE,
    expires_at INTEGER NOT NULL
  );
`);

export class AuthError extends Error {}

export const normName = (n: unknown) => String(n ?? '').trim().toLowerCase();
const okName = (n: string) => /^[a-z0-9][a-z0-9._-]{0,31}$/.test(n);
const sha = (s: string) => createHash('sha256').update(s).digest('hex');

async function hashPassword(pw: string): Promise<string> {
  const salt = randomBytes(16);
  const key = await scrypt(pw, salt, 32, KDF);
  return `scrypt$${KDF.N}$${KDF.r}$${KDF.p}$${salt.toString('base64')}$${key.toString('base64')}`;
}

async function checkPassword(pw: string, stored: string): Promise<boolean> {
  const [kind, N, r, p, salt, key] = stored.split('$');
  if (kind !== 'scrypt') return false;
  const want = Buffer.from(key, 'base64');
  const got = await scrypt(pw, Buffer.from(salt, 'base64'), want.length, { N: +N, r: +r, p: +p, maxmem: KDF.maxmem });
  return timingSafeEqual(got, want);
}
// compared against when the name is unknown, so a wrong name takes as long as a wrong password
const DUMMY = hashPassword(randomBytes(12).toString('hex'));

export const listUsers = () => db.prepare('SELECT name, updated_at FROM users ORDER BY name').all() as { name: string; updated_at: string }[];

/** Creates the account, or changes its password. Signs that person out everywhere. */
export async function setPassword(rawName: string, pw: string): Promise<'created' | 'changed'> {
  const name = normName(rawName);
  if (!okName(name)) throw new AuthError('A name is 1–32 characters: letters, digits, dot, dash or underscore.');
  if (pw.length < 8) throw new AuthError('The password must be at least 8 characters.');
  if (pw.length > 200) throw new AuthError('The password is too long.');
  const exists = !!db.prepare('SELECT 1 FROM users WHERE name = ?').get(name);
  if (!exists && listUsers().length >= MAX_USERS) {
    throw new AuthError(`The library allows only ${MAX_USERS} accounts (${listUsers().map(u => u.name).join(', ')}). Remove one first.`);
  }
  const hash = await hashPassword(pw);
  db.exec('BEGIN');
  try {
    db.prepare('INSERT INTO users (name, hash, updated_at) VALUES (?, ?, ?) ON CONFLICT (name) DO UPDATE SET hash = excluded.hash, updated_at = excluded.updated_at')
      .run(name, hash, new Date().toISOString());
    db.prepare('DELETE FROM sessions WHERE user = ?').run(name);
    db.exec('COMMIT');
  } catch (e) { db.exec('ROLLBACK'); throw e; }
  return exists ? 'changed' : 'created';
}

export function deleteUser(rawName: string): boolean {
  const name = normName(rawName);
  db.prepare('DELETE FROM sessions WHERE user = ?').run(name);
  return db.prepare('DELETE FROM users WHERE name = ?').run(name).changes > 0;
}

/* ---------------- sign-in attempts: 10 wrong passwords per address per 15 minutes ---------------- */
const WINDOW = 15 * 60_000, MAX_FAILS = 10;
const fails = new Map<string, { n: number; until: number }>();
function throttled(ip: string) { const f = fails.get(ip); return !!f && f.until > Date.now() && f.n >= MAX_FAILS; }
function failed(ip: string) {
  const f = fails.get(ip);
  if (!f || f.until < Date.now()) fails.set(ip, { n: 1, until: Date.now() + WINDOW }); else f.n++;
  if (fails.size > 5000) for (const [k, v] of fails) if (v.until < Date.now()) fails.delete(k);
}

/* ---------------- cookies ---------------- */
function readCookie(req: express.Request): string {
  for (const part of String(req.headers.cookie || '').split(';')) {
    const i = part.indexOf('=');
    if (i > 0 && part.slice(0, i).trim() === COOKIE) return decodeURIComponent(part.slice(i + 1).trim());
  }
  return '';
}
const secure = (req: express.Request) => process.env.COOKIE_SECURE === 'true' || (process.env.COOKIE_SECURE !== 'false' && req.secure);
function setCookie(req: express.Request, res: express.Response, token: string, maxAge: number) {
  res.setHeader('Set-Cookie', `${COOKIE}=${token}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAge}${secure(req) ? '; Secure' : ''}`);
}

function sessionUser(req: express.Request): string | null {
  const token = readCookie(req);
  if (!/^[A-Za-z0-9_-]{43}$/.test(token)) return null;
  const row: any = db.prepare('SELECT user, expires_at FROM sessions WHERE token_hash = ?').get(sha(token));
  if (!row) return null;
  if (row.expires_at < Date.now()) { db.prepare('DELETE FROM sessions WHERE token_hash = ?').run(sha(token)); return null; }
  return String(row.user);
}

/* ---------------- routes and middleware ---------------- */
export function authRoutes(app: express.Express) {
  app.post('/api/login', async (req, res) => {
    const ip = req.ip || '';
    if (throttled(ip)) { res.status(429).json({ error: 'Too many attempts. Wait a few minutes.', code: 'rate_limited' }); return; }
    const name = normName(req.body?.user), pw = typeof req.body?.password === 'string' ? req.body.password : '';
    const row: any = okName(name) ? db.prepare('SELECT hash FROM users WHERE name = ?').get(name) : null;
    const ok = row ? await checkPassword(pw, String(row.hash)) : (await checkPassword(pw, await DUMMY), false);
    if (!ok) { failed(ip); res.status(401).json({ error: 'Wrong name or password.', code: 'bad_login' }); return; }
    fails.delete(ip);
    const token = randomBytes(32).toString('base64url');
    db.prepare('DELETE FROM sessions WHERE expires_at < ?').run(Date.now());
    db.prepare('INSERT INTO sessions (token_hash, user, expires_at) VALUES (?, ?, ?)').run(sha(token), name, Date.now() + SESSION_DAYS * 864e5);
    setCookie(req, res, token, SESSION_DAYS * 86400);
    res.json({ user: name });
  });

  app.post('/api/logout', (req, res) => {
    const token = readCookie(req);
    if (token) db.prepare('DELETE FROM sessions WHERE token_hash = ?').run(sha(token));
    setCookie(req, res, '', 0);
    res.json({ ok: true });
  });

  app.get('/api/me', (req, res) => {
    const user = sessionUser(req);
    if (user) { res.json({ user }); return; }
    res.status(401).json({ error: 'not signed in', code: 'unauthorized', noUsers: listUsers().length === 0 });
  });
}

/** Everything under /api after this needs a signed-in session. */
export function requireAuth(req: express.Request, res: express.Response, next: express.NextFunction) {
  // a cross-site form can post text/plain without a preflight; insist on JSON for anything that changes data
  if (req.method !== 'GET' && req.method !== 'HEAD' && !req.is('application/json')) {
    res.status(415).json({ error: 'expected application/json', code: 'invalid' }); return;
  }
  const user = sessionUser(req);
  if (!user) { res.status(401).json({ error: 'not signed in', code: 'unauthorized' }); return; }
  (req as any).user = user;
  next();
}
