// Fills in book details from an ISBN using the free Open Library API (https://openlibrary.org/developers/api),
// falling back to Google Books (https://developers.google.com/books) when GOOGLE_BOOKS_API_KEY is set.
import { existsSync } from 'node:fs';
import { writeFile } from 'node:fs/promises';
import path from 'node:path';
import { COVERS_DIR } from './db.ts';

const UA = 'TheLibrary/1.0 (self-hosted personal book catalogue)';
const OL = 'https://openlibrary.org';
const GB = 'https://www.googleapis.com/books/v1';
const googleKey = () => (process.env.GOOGLE_BOOKS_API_KEY || '').trim();

export class LookupError extends Error { code = 'upstream'; }

async function fetchFrom(service: string, url: string): Promise<Response | null> {
  const res = await fetch(url, { headers: { 'User-Agent': UA }, signal: AbortSignal.timeout(12_000) });
  if (res.status === 404) return null;
  if (res.status === 429) { const e = new LookupError(`${service} is rate limiting requests`); e.code = 'rate_limited'; throw e; }
  if (!res.ok) throw new LookupError(`${service} answered ${res.status}`);
  return res;
}
const getJSON = async (url: string): Promise<any> => { const r = await fetchFrom('Open Library', url); return r ? r.json() : null; };

const LANGS: Record<string, string> = {
  eng: 'English', tur: 'Turkish', fre: 'French', ger: 'German', spa: 'Spanish', ita: 'Italian', por: 'Portuguese', rus: 'Russian', jpn: 'Japanese',
  chi: 'Chinese', ara: 'Arabic', dut: 'Dutch', gre: 'Greek', lat: 'Latin', per: 'Persian', swe: 'Swedish', pol: 'Polish', dan: 'Danish', nor: 'Norwegian',
  fin: 'Finnish', heb: 'Hebrew', kor: 'Korean', hin: 'Hindi', cze: 'Czech', hun: 'Hungarian', rum: 'Romanian', ukr: 'Ukrainian'
};

// Open Library subjects are long and noisy ("Young women", "Accessible book"); prefer a well-known genre,
// else the first short, plain subject.
const GENRES = ['science fiction', 'historical fiction', 'literary fiction', 'fantasy', 'mystery', 'detective', 'thriller', 'horror', 'romance',
  'poetry', 'drama', 'essays', 'short stories', 'classics', 'biography', 'autobiography', 'memoir', 'history', 'philosophy', 'theology', 'religion',
  'psychology', 'sociology', 'economics', 'politics', 'political science', 'science', 'mathematics', 'physics', 'biology', 'medicine', 'art',
  'music', 'travel', 'cooking', 'law', 'education', 'linguistics', 'children', 'fiction'];
const NOISE = /^(accessible book|protected daisy|in library|lending library|large type books|open library staff picks|nyt:.*|reading level.*)$/i;
function pickGenre(subjects: string[]): string {
  const clean = subjects.map(s => String(s).trim()).filter(s => s && !NOISE.test(s));
  const lower = clean.map(s => s.toLowerCase());
  for (const g of GENRES) if (lower.some(s => s === g || s === g + ' fiction' || s.startsWith(g + ' ') || s.endsWith(' ' + g))) return g.replace(/\b\w/g, c => c.toUpperCase());
  const ok = clean.find(s => s.length <= 30 && s.split(/\s+/).length <= 3 && !/[:=,()]/.test(s));
  return ok ? ok.replace(/\b\w/g, c => c.toUpperCase()) : '';
}

// Descriptions often carry markdown links and a "----" source footer; keep the plain prose.
function cleanDescription(d: unknown): string {
  let s = typeof d === 'string' ? d : d && typeof (d as any).value === 'string' ? (d as any).value : '';
  s = s.split(/\n-{3,}/)[0].replace(/\[([^\]]+)\]\([^)]*\)/g, '$1').replace(/\r/g, '').replace(/\n{3,}/g, '\n\n').trim();
  return s.length > 1200 ? s.slice(0, 1200).replace(/\s+\S*$/, '') + '…' : s;
}

async function cacheCover(isbn: string, from: string): Promise<string> {
  const file = path.join(COVERS_DIR, `${isbn}.jpg`), url = `/api/covers/${isbn}.jpg`;
  if (existsSync(file)) return url;
  try {
    const res = await fetchFrom('cover host', from);
    if (!res || !(res.headers.get('content-type') || '').startsWith('image/')) return '';
    const buf = Buffer.from(await res.arrayBuffer());
    if (buf.length < 1000 || buf.length > 5_000_000) return '';
    await writeFile(file, buf);
    return url;
  } catch {
    return '';
  }
}

export type Source = 'openlibrary' | 'googlebooks';
export interface IsbnResult {
  found: boolean; source?: Source; searched?: Source[]; title?: string; author?: string; publisher?: string; year?: number | null; pages?: number | null;
  language?: string; genre?: string; description?: string; cover?: string;
}

/** isbn must already be validated (digits, possibly a trailing X). */
export async function lookupIsbn(isbn: string): Promise<IsbnResult> {
  if (!googleKey()) return { ...(await lookupOpenLibrary(isbn)), searched: ['openlibrary'] };
  const searched: Source[] = ['openlibrary', 'googlebooks'];

  // Open Library first; if it fails or has nothing, Google Books.
  let ol: IsbnResult | null = null, olError: unknown = null;
  try { ol = await lookupOpenLibrary(isbn); } catch (e) { olError = e; }
  if (ol?.found && ol.cover && ol.description) return { ...ol, searched };

  let gb: IsbnResult | null = null, gbError: unknown = null;
  try { gb = await lookupGoogleBooks(isbn); } catch (e) { gbError = e; }

  if (ol?.found) {
    // Open Library knew the book but had no cover or description: borrow those from Google Books.
    return { ...ol, cover: ol.cover || gb?.cover || '', description: ol.description || gb?.description || '', searched };
  }
  if (gb?.found) return { ...gb, searched };
  if (olError || gbError) throw olError || gbError; // one of them may have known it, so don't claim "not found"
  return { found: false, searched };
}

async function lookupOpenLibrary(isbn: string): Promise<IsbnResult> {
  const data = await getJSON(`${OL}/api/books?bibkeys=ISBN:${isbn}&format=json&jscmd=data`);
  const d = data && data[`ISBN:${isbn}`];
  if (!d || !d.title) return { found: false };

  const edition = await getJSON(`${OL}/isbn/${isbn}.json`).catch(() => null);
  let subjects: string[] = (d.subjects || []).map((s: any) => s.name);
  let description = cleanDescription(edition?.description);
  const workKey = edition?.works?.[0]?.key;
  if (typeof workKey === 'string' && /^\/works\/OL\d+W$/.test(workKey)) {
    const work = await getJSON(`${OL}${workKey}.json`).catch(() => null);
    if (work) {
      if (!description) description = cleanDescription(work.description);
      if (!subjects.length && Array.isArray(work.subjects)) subjects = work.subjects;
    }
  }
  const lang = String(edition?.languages?.[0]?.key || '').split('/').pop();
  const year = String(d.publish_date || '').match(/\d{4}/);
  return {
    found: true,
    source: 'openlibrary',
    title: d.subtitle ? `${d.title}: ${d.subtitle}` : d.title,
    author: (d.authors || []).map((a: any) => a.name).filter(Boolean).join(', '),
    publisher: d.publishers?.[0]?.name || '',
    year: year ? +year[0] : null,
    pages: +(d.number_of_pages || edition?.number_of_pages) || null,
    language: LANGS[lang] || '',
    genre: pickGenre(subjects),
    description,
    cover: d.cover ? await cacheCover(isbn, `https://covers.openlibrary.org/b/isbn/${isbn}-L.jpg?default=false`) : ''
  };
}

const languageName = (code: string) => {
  try { return code ? new Intl.DisplayNames(['en'], { type: 'language' }).of(code) || '' : ''; } catch { return ''; }
};
const stripHtml = (s: unknown) => typeof s === 'string'
  ? s.replace(/<br\s*\/?>|<\/p>/gi, '\n').replace(/<[^>]+>/g, '')
    .replace(/&nbsp;/g, ' ').replace(/&quot;/g, '"').replace(/&#39;|&apos;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&')
  : '';

async function lookupGoogleBooks(isbn: string): Promise<IsbnResult> {
  const key = encodeURIComponent(googleKey());
  const res = await fetchFrom('Google Books', `${GB}/volumes?q=isbn:${isbn}&maxResults=1&key=${key}`);
  const item = res ? (await res.json())?.items?.[0] : null;
  const v = item?.volumeInfo;
  if (!v || !v.title) return { found: false };

  // The search result only links a thumbnail; the volume itself may list larger images.
  let links = v.imageLinks || {};
  if (typeof item.id === 'string' && /^[\w-]+$/.test(item.id)) {
    const full = await fetchFrom('Google Books', `${GB}/volumes/${item.id}?key=${key}`).then(r => r?.json()).catch(() => null);
    if (full?.volumeInfo?.imageLinks) links = { ...links, ...full.volumeInfo.imageLinks };
  }
  const img = [links.large, links.medium, links.small, links.thumbnail, links.smallThumbnail].find(u => typeof u === 'string' && /^https?:\/\//.test(u));
  const year = String(v.publishedDate || '').match(/\d{4}/);
  return {
    found: true,
    source: 'googlebooks',
    title: v.subtitle ? `${v.title}: ${v.subtitle}` : v.title,
    author: (v.authors || []).filter(Boolean).join(', '),
    publisher: v.publisher || '',
    year: year ? +year[0] : null,
    pages: +v.pageCount || null,
    language: languageName(String(v.language || '')),
    genre: pickGenre((v.categories || []).flatMap((c: string) => String(c).split(/\s*\/\s*/)).filter((c: string) => !/^general$/i.test(c))),
    description: cleanDescription(stripHtml(v.description)),
    cover: img ? await cacheCover(isbn, img.replace(/^http:/, 'https:').replace(/&edge=curl/, '')) : ''
  };
}
