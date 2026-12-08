// The library's data model, shared by the browser and the server so both normalise records the same way.

export const OWN = ['Owned', 'Rented', 'Borrowed', 'Lent', 'Library', 'Wishlist'];
export const STAT = ['Unread', 'Reading', 'Read', 'Set Aside'];
export const WALLS = ['auto', 'left', 'right', 'front'];
export const PALETTE = ['#5e1f22', '#2f4a36', '#22304a', '#a3782f', '#b0807a', '#7d8b6e', '#4b2d45', '#34302d', '#9c7a55', '#e2d6ba', '#6b3a2a', '#3d5560', '#7a2f3a', '#41513a'];

export interface Category { id: string; name: string; wall: string }
export interface Book {
  id: string; categoryId: string; order: number; color: string;
  title: string; author: string; isbn: string; genre: string; publisher: string; year: number | null; language: string;
  pages: number | null; description: string;
  ownership: string; price: number | null; currency: string; acquired: string;
  status: string; rating: number; begun: string; ended: string;
  notes: string; quote: string; favorite: boolean; cover: string;
}
export interface Article {
  id: string; order: number; color: string; title: string; authors: string; publication: string; year: number | null; pages: number | null;
  url: string; status: string; rating: number; read: string; favorite: boolean; summary: string; notes: string; quote: string;
}
export interface Library { categories: Category[]; books: Book[]; articles: Article[] }

export type Translate = (s: string, v?: Record<string, unknown>) => string;
const plain: Translate = (s, v) => (v ? s.replace(/\{(\w+)\}/g, (m, k) => (v[k] != null ? String(v[k]) : m)) : s);

export function hash(str: unknown): number {
  let h = 2166136261;
  for (const c of String(str)) { h ^= c.charCodeAt(0); h = Math.imul(h, 16777619); }
  return (h >>> 0) / 4294967295;
}
export const uid = () => 'b' + Math.random().toString(36).slice(2, 10);
export const okId = (s: unknown): s is string => typeof s === 'string' && /^[A-Za-z0-9_\-~:@+][A-Za-z0-9_\-.~:@+]{0,90}$/.test(s);
const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));
const MAX_COVER = 2_000_000;
// a cover is an uploaded image, an https link, or a cover the server cached from Open Library
export const isCover = (s: unknown): s is string =>
  typeof s === 'string' && s.length <= MAX_COVER && (/^data:image\//.test(s) || /^https:\/\//.test(s) || /^\/api\/covers\/[0-9X]{10,13}\.jpg$/.test(s));

export function isbnValid(s: string): string | false {
  const d = String(s).replace(/[^0-9X]/gi, '').toUpperCase();
  if (d.length === 10) { let sum = 0; for (let i = 0; i < 10; i++) { const v = d[i] === 'X' ? 10 : +d[i]; if (isNaN(v) || (d[i] === 'X' && i !== 9)) return false; sum += v * (10 - i); } return sum % 11 === 0 ? d : false; }
  if (d.length === 13 && /^\d+$/.test(d)) { let sum = 0; for (let i = 0; i < 13; i++) sum += +d[i] * (i % 2 ? 3 : 1); return sum % 10 === 0 ? d : false; }
  return false;
}

export function normBook(b: any, catIds: Set<string> | null, t: Translate = plain): Book {
  const s = (v: any) => (v == null ? '' : String(v)), n = (v: any) => (v === '' || v == null || isNaN(+v) ? null : +v), d = (v: any) => (/^\d{4}-\d{2}-\d{2}$/.test(v) ? v : '');
  const out: Book = {
    id: okId(b.id) ? b.id : uid(), categoryId: s(b.categoryId), order: +b.order || 0,
    color: /^#[0-9a-f]{6}$/i.test(b.color) ? b.color : PALETTE[Math.floor(hash(s(b.title)) * PALETTE.length)],
    title: s(b.title).trim(), author: s(b.author), isbn: s(b.isbn).replace(/[^0-9Xx-]/g, ''), genre: s(b.genre), publisher: s(b.publisher), year: n(b.year), language: s(b.language),
    pages: n(b.pages) > 0 ? Math.round(n(b.pages)) : null, description: s(b.description),
    ownership: OWN.includes(b.ownership) ? b.ownership : 'Owned', price: n(b.price), currency: s(b.currency).toUpperCase().slice(0, 4), acquired: d(b.acquired),
    status: STAT.includes(b.status) ? b.status : 'Unread', rating: clamp(Math.round(+(b.rating ?? b.actualRating) || 0), 0, 5), begun: d(b.begun), ended: d(b.ended),
    notes: s(b.notes), quote: s(b.quote), favorite: !!b.favorite,
    cover: isCover(b.cover) ? b.cover : ''
  };
  if (catIds && !catIds.has(out.categoryId)) throw new Error(t('“{x}” points to a shelf that is not in the file.', { x: out.title || '?' }));
  return out;
}

export function normArticle(a: any): Article {
  const s = (v: any) => (v == null ? '' : String(v)), n = (v: any) => (v === '' || v == null || isNaN(+v) ? null : +v);
  return {
    id: okId(a.id) ? a.id : 'a' + uid().slice(1), order: +a.order || 0, color: /^#[0-9a-f]{6}$/i.test(a.color) ? a.color : PALETTE[Math.floor(hash(s(a.title)) * PALETTE.length)],
    title: s(a.title).trim(), authors: s(a.authors), publication: s(a.publication), year: n(a.year), pages: n(a.pages) > 0 ? Math.round(n(a.pages)) : null,
    url: /^https:\/\//.test(s(a.url)) ? s(a.url) : '', status: STAT.includes(a.status) ? a.status : 'Unread', rating: clamp(Math.round(+a.rating || 0), 0, 5),
    read: /^\d{4}-\d{2}-\d{2}$/.test(a.read) ? a.read : '', favorite: !!a.favorite, summary: s(a.summary), notes: s(a.notes), quote: s(a.quote)
  };
}

export function normShelves(list: unknown, t: Translate = plain): Category[] {
  if (!Array.isArray(list)) throw new Error(t('Expected a JSON object with “categories” and “books” arrays.'));
  const cats = list.map((c: any, i) => {
    if (!c || typeof c.name !== 'string' || !c.name.trim()) throw new Error(t('Shelf {n} has no name.', { n: i + 1 }));
    return { id: okId(c.id) ? c.id : 'c' + uid(), name: c.name.trim().slice(0, 60), wall: WALLS.includes(c.wall) ? c.wall : 'auto' };
  });
  if (new Set(cats.map(c => c.id)).size !== cats.length) throw new Error(t('Two shelves share the same id.'));
  return cats;
}

export function validateLib(o: any, t: Translate = plain): Library {
  if (!o || typeof o !== 'object') throw new Error(t('The file is not a library object.'));
  if (!Array.isArray(o.categories) || !Array.isArray(o.books)) throw new Error(t('Expected a JSON object with “categories” and “books” arrays.'));
  const categories = normShelves(o.categories, t);
  const ids = new Set(categories.map(c => c.id));
  const books = o.books.map((b: any, i: number) => {
    if (!b || typeof b.title !== 'string' || !b.title.trim()) throw new Error(t('Book {n} has no title.', { n: i + 1 }));
    return normBook(b, ids, t);
  });
  const articles = Array.isArray(o.articles) ? o.articles.filter((a: any) => a && typeof a.title === 'string' && a.title.trim()).map(normArticle) : [];
  return { categories, books, articles };
}
