// Fills in book details from an ISBN using the free Open Library API (https://openlibrary.org/developers/api).
import { existsSync } from 'node:fs';
import { writeFile } from 'node:fs/promises';
import path from 'node:path';
import { COVERS_DIR } from './db.ts';

const UA = 'TheLibrary/1.0 (self-hosted personal book catalogue)';
const OL = 'https://openlibrary.org';

export class LookupError extends Error { code = 'upstream'; }

async function fetchOL(url: string): Promise<Response | null> {
  const res = await fetch(url, { headers: { 'User-Agent': UA }, signal: AbortSignal.timeout(12_000) });
  if (res.status === 404) return null;
  if (res.status === 429) { const e = new LookupError('Open Library is rate limiting requests'); e.code = 'rate_limited'; throw e; }
  if (!res.ok) throw new LookupError(`Open Library answered ${res.status}`);
  return res;
}
const getJSON = async (url: string): Promise<any> => { const r = await fetchOL(url); return r ? r.json() : null; };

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

async function cacheCover(isbn: string): Promise<string> {
  const file = path.join(COVERS_DIR, `${isbn}.jpg`), url = `/api/covers/${isbn}.jpg`;
  if (existsSync(file)) return url;
  try {
    const res = await fetchOL(`https://covers.openlibrary.org/b/isbn/${isbn}-L.jpg?default=false`);
    if (!res || !(res.headers.get('content-type') || '').startsWith('image/')) return '';
    const buf = Buffer.from(await res.arrayBuffer());
    if (buf.length < 1000 || buf.length > 5_000_000) return '';
    await writeFile(file, buf);
    return url;
  } catch {
    return '';
  }
}

export interface IsbnResult {
  found: boolean; title?: string; author?: string; publisher?: string; year?: number | null; pages?: number | null;
  language?: string; genre?: string; description?: string; cover?: string;
}

/** isbn must already be validated (digits, possibly a trailing X). */
export async function lookupIsbn(isbn: string): Promise<IsbnResult> {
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
    title: d.subtitle ? `${d.title}: ${d.subtitle}` : d.title,
    author: (d.authors || []).map((a: any) => a.name).filter(Boolean).join(', '),
    publisher: d.publishers?.[0]?.name || '',
    year: year ? +year[0] : null,
    pages: +(d.number_of_pages || edition?.number_of_pages) || null,
    language: LANGS[lang] || '',
    genre: pickGenre(subjects),
    description,
    cover: d.cover ? await cacheCover(isbn) : ''
  };
}
