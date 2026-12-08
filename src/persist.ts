// Saving: the library lives on the server; when the server cannot be reached it is kept in this browser instead.
import { validateLib } from '../shared/schema.ts';
import { api } from './api.ts';
import { state } from './library.ts';
import { LSS, S, t } from './settings.ts';
import { toast } from './util.ts';

export const LSK = 'the-library.v2', LSK_OLD = 'the-library.v1';

export const store = {
  mode: 'local' as 'server' | 'local',
  /** the JSON of each record as the server last confirmed it: 'shelves', 'b:<id>', 'a:<id>' */
  saved: new Map<string, string>(),
  flushing: false,
  again: false
};

export const dbStatus = () => store.mode === 'server'
  ? t('Everything is saved to the library’s database as you work.')
  : t('The database could not be reached — changes are kept in this browser for now.');

function snapshot() {
  const m = new Map<string, string>();
  m.set('shelves', JSON.stringify(state.categories));
  for (const b of state.books) m.set('b:' + b.id, JSON.stringify(b));
  for (const a of state.articles) m.set('a:' + a.id, JSON.stringify(a));
  return m;
}

/** Sends everything that changed since the last save as one atomic batch. */
export async function flush() {
  if (store.mode !== 'server') return;
  if (store.flushing) { store.again = true; return; }
  store.flushing = true;
  try {
    do {
      store.again = false;
      const cur = snapshot(), body: any = { books: { put: [], del: [] }, articles: { put: [], del: [] } };
      let n = 0;
      for (const [k, j] of cur) {
        if (store.saved.get(k) === j) continue;
        n++;
        if (k === 'shelves') body.shelves = JSON.parse(j);
        else body[k[0] === 'b' ? 'books' : 'articles'].put.push(JSON.parse(j));
      }
      for (const k of store.saved.keys()) if (!cur.has(k)) { n++; body[k[0] === 'b' ? 'books' : 'articles'].del.push(k.slice(2)); }
      if (!n) break;
      await api('/changes', { method: 'POST', body, timeout: 60_000 });
      store.saved = cur;
    } while (store.again);
  } catch (e: any) {
    saveLocal();
    toast(e.code === 'unauthorized' ? t('You have been signed out, so the last change was not saved. Sign in again.')
      : e.code === 'too_large' ? t('That change is too large to save — try a smaller cover image.')
      : e.code === 'invalid' ? t('The server refused this change: {e}', { e: e.message })
      : t('A change could not be saved. It will be retried with your next edit.'));
    if (e.code === 'unavailable') { store.flushing = false; setTimeout(flush, 3000 + Math.random() * 2000); return; }
  }
  store.flushing = false;
}

let storageWarned = false;
export function saveLocal() {
  try { localStorage.setItem(LSK, JSON.stringify(state)); }
  catch { if (!storageWarned) { storageWarned = true; toast(t('Browser storage is full — export the library to keep a copy.')); } }
}

export async function loadStore() {
  try {
    const lib = await api('/library', { timeout: 10_000 });
    Object.assign(state, validateLib(lib, t));
    store.mode = 'server';
    store.saved = snapshot();
    try { const r = await api('/settings'); if (r.settings) Object.assign(S, r.settings); } catch { /* keep local settings */ }
    return;
  } catch {
    toast(t('The database could not be reached — changes are kept in this browser for now.'));
  }
  try { const l = JSON.parse(localStorage.getItem(LSK)); if (l) Object.assign(state, validateLib(l, t)); } catch { /* nothing saved here yet */ }
}

let settingsTimer: any;
export function saveSettings() {
  clearTimeout(settingsTimer);
  settingsTimer = setTimeout(async () => {
    try { localStorage.setItem(LSS, JSON.stringify(S)); } catch { /* storage full or blocked */ }
    if (store.mode === 'server') { try { await api('/settings', { method: 'PUT', body: S }); } catch { /* kept locally */ } }
  }, 500);
}
