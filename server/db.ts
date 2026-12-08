import { DatabaseSync } from 'node:sqlite';
import { mkdirSync } from 'node:fs';
import path from 'node:path';
import { normArticle, normBook, normShelves, okId, type Library } from '../shared/schema.ts';

export const DATA_DIR = path.resolve(process.env.LIBRARY_DATA_DIR || path.join(import.meta.dirname, '..', 'data'));
export const COVERS_DIR = path.join(DATA_DIR, 'covers');
mkdirSync(COVERS_DIR, { recursive: true });

export const db = new DatabaseSync(path.join(DATA_DIR, 'library.db'));
db.exec(`
  PRAGMA journal_mode = WAL;
  CREATE TABLE IF NOT EXISTS shelves (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    wall TEXT NOT NULL DEFAULT 'auto',
    position INTEGER NOT NULL
  );
  CREATE TABLE IF NOT EXISTS books (
    id TEXT PRIMARY KEY,
    shelf_id TEXT NOT NULL,
    data TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );
  CREATE INDEX IF NOT EXISTS books_shelf ON books (shelf_id);
  CREATE TABLE IF NOT EXISTS articles (
    id TEXT PRIMARY KEY,
    data TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );
  CREATE TABLE IF NOT EXISTS settings (
    id INTEGER PRIMARY KEY CHECK (id = 1),
    data TEXT NOT NULL
  );
`);

/** A change the client sent that cannot be applied; reported back as HTTP 400. */
export class ChangeError extends Error {}

export function loadLibrary(): Library {
  const categories = db.prepare('SELECT id, name, wall FROM shelves ORDER BY position').all().map(r => ({ id: String(r.id), name: String(r.name), wall: String(r.wall) }));
  const books = db.prepare('SELECT data FROM books').all().map(r => JSON.parse(String(r.data)));
  const articles = db.prepare('SELECT data FROM articles').all().map(r => JSON.parse(String(r.data)));
  return { categories, books, articles };
}

const list = (v: unknown): any[] => (v == null ? [] : Array.isArray(v) ? v : (() => { throw new ChangeError('put and del must be arrays'); })());

/**
 * Applies one batch of edits atomically:
 * { shelves?: Category[] (the whole ordered list), books?: { put?: Book[], del?: id[] }, articles?: { put?: Article[], del?: id[] } }
 */
export function applyChanges(body: any): void {
  if (!body || typeof body !== 'object') throw new ChangeError('expected a JSON object');
  let shelves = null, putB: any[], delB: string[], putA: any[], delA: string[];
  try {
    if (body.shelves !== undefined) shelves = normShelves(body.shelves);
    putB = list(body.books?.put).map(b => {
      if (!b || typeof b.title !== 'string' || !b.title.trim()) throw new ChangeError('every book needs a title');
      if (!okId(b.id)) throw new ChangeError('every book needs a valid id');
      return normBook(b, null);
    });
    putA = list(body.articles?.put).map(a => {
      if (!a || typeof a.title !== 'string' || !a.title.trim()) throw new ChangeError('every article needs a title');
      if (!okId(a.id)) throw new ChangeError('every article needs a valid id');
      return normArticle(a);
    });
    delB = list(body.books?.del).filter(okId);
    delA = list(body.articles?.del).filter(okId);
  } catch (e) {
    throw e instanceof ChangeError ? e : new ChangeError((e as Error).message);
  }

  const now = new Date().toISOString();
  db.exec('BEGIN');
  try {
    if (shelves) {
      db.exec('DELETE FROM shelves');
      const ins = db.prepare('INSERT INTO shelves (id, name, wall, position) VALUES (?, ?, ?, ?)');
      shelves.forEach((c, i) => ins.run(c.id, c.name, c.wall, i));
    }
    const upB = db.prepare(`INSERT INTO books (id, shelf_id, data, updated_at) VALUES (?, ?, ?, ?)
      ON CONFLICT (id) DO UPDATE SET shelf_id = excluded.shelf_id, data = excluded.data, updated_at = excluded.updated_at`);
    for (const b of putB) upB.run(b.id, b.categoryId, JSON.stringify(b), now);
    const delBook = db.prepare('DELETE FROM books WHERE id = ?');
    for (const id of delB) delBook.run(id);
    const upA = db.prepare(`INSERT INTO articles (id, data, updated_at) VALUES (?, ?, ?)
      ON CONFLICT (id) DO UPDATE SET data = excluded.data, updated_at = excluded.updated_at`);
    for (const a of putA) upA.run(a.id, JSON.stringify(a), now);
    const delArt = db.prepare('DELETE FROM articles WHERE id = ?');
    for (const id of delA) delArt.run(id);
    const orphans = db.prepare('SELECT COUNT(*) AS n FROM books WHERE shelf_id NOT IN (SELECT id FROM shelves)').get();
    if (Number(orphans.n)) throw new ChangeError('a book points to a shelf that does not exist');
    db.exec('COMMIT');
  } catch (e) {
    db.exec('ROLLBACK');
    throw e;
  }
}

export function getSettings(): Record<string, unknown> | null {
  const row = db.prepare('SELECT data FROM settings WHERE id = 1').get();
  return row ? JSON.parse(String(row.data)) : null;
}

export function putSettings(s: unknown): void {
  if (!s || typeof s !== 'object' || Array.isArray(s)) throw new ChangeError('settings must be an object');
  const json = JSON.stringify(s);
  if (json.length > 10_000) throw new ChangeError('settings are too large');
  db.prepare('INSERT INTO settings (id, data) VALUES (1, ?) ON CONFLICT (id) DO UPDATE SET data = excluded.data').run(json);
}
