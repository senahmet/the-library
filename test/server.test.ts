// End-to-end tests against a real server process with a throwaway data folder: npm test
import { spawn, spawnSync, type ChildProcess } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { after, before, describe, test } from 'node:test';
import assert from 'node:assert/strict';

const ROOT = path.resolve(import.meta.dirname, '..');
const DATA = mkdtempSync(path.join(tmpdir(), 'library-test-'));
const PORT = 3400 + Math.floor(Math.random() * 500);
const BASE = `http://127.0.0.1:${PORT}`;
const env = { ...process.env, LIBRARY_DATA_DIR: DATA, PORT: String(PORT), HOST: '127.0.0.1', NODE_ENV: 'test' };
const NODE = [process.execPath, '--disable-warning=ExperimentalWarning'];

function passwd(args: string[], input = '') {
  const r = spawnSync(NODE[0], [NODE[1], 'server/passwd.ts', ...args], { cwd: ROOT, env, input, encoding: 'utf8' });
  return { code: r.status, out: (r.stdout + r.stderr).trim() };
}

async function call(p: string, init: { method?: string; body?: unknown; cookie?: string; type?: string } = {}) {
  const headers: Record<string, string> = {};
  if (init.body !== undefined) headers['Content-Type'] = init.type || 'application/json';
  if (init.cookie) headers.Cookie = init.cookie;
  const res = await fetch(BASE + p, { method: init.method || 'GET', headers, body: init.body === undefined ? undefined : typeof init.body === 'string' ? init.body : JSON.stringify(init.body) });
  const text = await res.text();
  let json: any = null; try { json = JSON.parse(text); } catch { /* not JSON */ }
  return { status: res.status, json, cookie: (res.headers.get('set-cookie') || '').split(';')[0] };
}
const login = (user: string, password: string) => call('/api/login', { method: 'POST', body: { user, password } });

let server: ChildProcess;
before(async () => {
  server = spawn(NODE[0], [NODE[1], 'server/index.ts'], { cwd: ROOT, env, stdio: 'ignore' });
  for (let i = 0; i < 100; i++) {
    try { if ((await fetch(BASE + '/api/health')).ok) return; } catch { /* not up yet */ }
    await new Promise(r => setTimeout(r, 100));
  }
  throw new Error('server did not start');
});
after(() => { server?.kill(); rmSync(DATA, { recursive: true, force: true }); });

describe('accounts', () => {
  test('nobody can sign in before an account exists', async () => {
    const r = await call('/api/me');
    assert.equal(r.status, 401);
    assert.equal(r.json.noUsers, true);
  });
  test('at most two accounts, passwords of 8+ characters', () => {
    assert.equal(passwd(['Alice'], 'alice-password\n').code, 0);
    assert.equal(passwd(['bob'], 'bob-password\n').code, 0);
    const third = passwd(['carol'], 'carol-password\n');
    assert.equal(third.code, 1);
    assert.match(third.out, /only 2 accounts/);
    assert.equal(passwd(['alice'], 'short\n').code, 1);
    assert.match(passwd(['--list']).out, /alice[\s\S]*bob/);
  });
});

describe('sessions', () => {
  test('data needs a session', async () => {
    assert.equal((await call('/api/library')).status, 401);
    assert.equal((await call('/api/settings')).status, 401);
    assert.equal((await call('/api/covers/9780000000000.jpg')).status, 401);
    assert.equal((await call('/api/health')).status, 200);
  });
  test('wrong password is refused, name is case-insensitive', async () => {
    assert.equal((await login('alice', 'nope-nope')).status, 401);
    assert.equal((await login('nobody', 'alice-password')).status, 401);
    const ok = await login('ALICE', 'alice-password');
    assert.equal(ok.status, 200);
    assert.equal(ok.json.user, 'alice');
    assert.match(ok.cookie, /^library_session=/);
    assert.equal((await call('/api/me', { cookie: ok.cookie })).json.user, 'alice');
  });
  test('changing a password signs that person out', async () => {
    const s = (await login('bob', 'bob-password')).cookie;
    assert.equal((await call('/api/me', { cookie: s })).status, 200);
    assert.equal(passwd(['bob'], 'bob-password-2\n').code, 0);
    assert.equal((await call('/api/me', { cookie: s })).status, 401);
    assert.equal((await login('bob', 'bob-password-2')).status, 200);
  });
  test('sign out ends the session', async () => {
    const s = (await login('alice', 'alice-password')).cookie;
    await call('/api/logout', { method: 'POST', body: {}, cookie: s });
    assert.equal((await call('/api/me', { cookie: s })).status, 401);
  });
});

describe('library', () => {
  let cookie = '';
  before(async () => { cookie = (await login('alice', 'alice-password')).cookie; });

  test('a batch is saved and read back', async () => {
    const r = await call('/api/changes', { method: 'POST', cookie, body: {
      shelves: [{ id: 's1', name: 'Fiction', wall: 'auto' }],
      books: { put: [{ id: 'b1', title: 'Middlemarch', author: 'George Eliot', categoryId: 's1' }] },
      articles: { put: [{ id: 'a1', title: 'On Reading' }] }
    } });
    assert.equal(r.status, 200, JSON.stringify(r.json));
    const lib = (await call('/api/library', { cookie })).json;
    assert.deepEqual(lib.categories.map((c: any) => c.name), ['Fiction']);
    assert.equal(lib.books[0].title, 'Middlemarch');
    assert.equal(lib.articles[0].title, 'On Reading');
  });
  test('a book on a missing shelf rolls back the whole batch', async () => {
    const r = await call('/api/changes', { method: 'POST', cookie, body: {
      articles: { put: [{ id: 'a2', title: 'Should not be saved' }] },
      books: { put: [{ id: 'b2', title: 'Orphan', categoryId: 'nope' }] }
    } });
    assert.equal(r.status, 400);
    assert.equal(r.json.code, 'invalid');
    const lib = (await call('/api/library', { cookie })).json;
    assert.equal(lib.articles.length, 1);
    assert.equal(lib.books.length, 1);
  });
  test('a shelf that still holds books cannot be removed', async () => {
    assert.equal((await call('/api/changes', { method: 'POST', cookie, body: { shelves: [] } })).status, 400);
  });
  test('deletes work', async () => {
    assert.equal((await call('/api/changes', { method: 'POST', cookie, body: { articles: { del: ['a1'] } } })).status, 200);
    assert.equal((await call('/api/library', { cookie })).json.articles.length, 0);
  });
  test('only JSON may change data', async () => {
    const r = await call('/api/changes', { method: 'POST', cookie, type: 'text/plain', body: '{"shelves":[]}' });
    assert.equal(r.status, 415);
  });
  test('settings round-trip', async () => {
    assert.equal((await call('/api/settings', { method: 'PUT', cookie, body: { lang: 'tr', fov: 70 } })).status, 200);
    assert.deepEqual((await call('/api/settings', { cookie })).json.settings, { lang: 'tr', fov: 70 });
  });
  test('an invalid ISBN is refused without asking Open Library', async () => {
    assert.equal((await call('/api/isbn/12345', { cookie })).status, 400);
  });
  test('unknown API paths are 404', async () => {
    assert.equal((await call('/api/nope', { cookie })).status, 404);
  });
});

describe('sign-in throttle', () => {
  test('ten wrong passwords from one address lock it out for a while', async () => {
    let last = 0;
    for (let i = 0; i < 11; i++) last = (await login('alice', 'wrong-' + i)).status;
    assert.equal(last, 429);
  });
});
