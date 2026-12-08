import { STAT, type Library } from '../shared/schema.ts';
import { locale } from './settings.ts';

/** The whole library in memory; mutate in place (other modules hold this reference). */
export const state: Library = { categories: [], books: [], articles: [] };

export const getBook = (id: string) => state.books.find(b => b.id === id);
export const getArt = (id: string) => state.articles.find(a => a.id === id);
export const getCat = (id: string) => state.categories.find(c => c.id === id);
export const booksOf = (cid: string) => state.books.filter(b => b.categoryId === cid).sort((a, b) => a.order - b.order);
export const renumber = (cid: string) => booksOf(cid).forEach((b, i) => b.order = i + 1);

const stripArt = (s: unknown) => String(s).replace(/^(the|a|an)\s+/i, '').toLowerCase();
const lastName = (a: unknown) => { const p = String(a).replace(/,.*$/, '').trim().split(/\s+/); return (p[p.length - 1] || '').toLowerCase(); };
export function hexHsl(h: string) {
  const r = parseInt(h.slice(1, 3), 16) / 255, g = parseInt(h.slice(3, 5), 16) / 255, b = parseInt(h.slice(5, 7), 16) / 255;
  const mx = Math.max(r, g, b), mn = Math.min(r, g, b); let hu = 0; const l = (mx + mn) / 2, d = mx - mn;
  if (d) { hu = mx === r ? ((g - b) / d) % 6 : mx === g ? (b - r) / d + 2 : (r - g) / d + 4; hu *= 60; if (hu < 0) hu += 360; }
  return { h: hu, s: d ? d / (1 - Math.abs(2 * l - 1)) : 0, l };
}
const SORTS: Record<string, (x: any) => string | number> = {
  title: b => stripArt(b.title), author: b => lastName(b.author) + ' ' + stripArt(b.title), authors: a => lastName(a.authors) + ' ' + stripArt(a.title), publication: a => stripArt(a.publication),
  year: b => b.year ?? -1e9, pages: b => b.pages || 200, rating: b => b.rating, status: b => STAT.indexOf(b.status),
  color: b => { const c = hexHsl(b.color); return (c.s < .12 ? 1000 : Math.round(c.h / 30) * 10) + c.l; },
  category: b => state.categories.findIndex(c => c.id === b.categoryId) * 1e5 + b.order
};
export const cmpBy = (key: string, dir = 1) => (a: any, b: any) => {
  const x = SORTS[key](a), y = SORTS[key](b);
  const r = typeof x === 'string' ? x.localeCompare(y as string, locale()) : x - (y as number);
  return dir * (r || stripArt(a.title).localeCompare(stripArt(b.title)));
};
