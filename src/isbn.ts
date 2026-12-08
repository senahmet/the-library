// ISBN lookup (Open Library, then Google Books if configured, through the server) and barcode reading from a photo (the browser's BarcodeDetector).
import { isbnValid } from '../shared/schema.ts';
import { api } from './api.ts';
import { t } from './settings.ts';

const say = (f: HTMLFormElement, cls: string, text: string) => { const msg: any = f.querySelector('.isbnMsg'); msg.className = 'small isbnMsg ' + cls; msg.textContent = text; };

export async function lookupISBN(f: HTMLFormElement, raw: string, onFilled: () => void) {
  const isbn = isbnValid(raw || '');
  if (!isbn) { say(f, 'err', t('That does not look like a valid ISBN-10 or ISBN-13.')); return; }
  (f.querySelector('[name=isbn]') as HTMLInputElement).value = isbn;
  say(f, '', t('Looking up {i}…', { i: isbn }));
  try {
    const r = await api('/isbn/' + isbn, { timeout: 40_000 });
    const triedGoogle = (r.searched || ['openlibrary']).includes('googlebooks');
    if (!r.found) {
      say(f, 'err', triedGoogle ? t('Neither Open Library nor Google Books has a record of this ISBN. Fill in the details by hand.')
        : t('Open Library has no record of this ISBN. Fill in the details by hand.'));
      return;
    }
    // A field the previous lookup filled is replaced, or emptied if this book has nothing for it;
    // a field typed by hand is only replaced when the lookup has a value for it.
    const prev = new Set((f.dataset.lookupFilled || '').split(',').filter(Boolean)), filled: string[] = [];
    const setF = (n: string, v: unknown) => {
      const el: any = f.querySelector(`[name=${n}]`); if (!el) return;
      if (v) { el.value = v; filled.push(n); } else if (prev.has(n)) el.value = '';
    };
    setF('title', r.title); setF('author', r.author); setF('publisher', r.publisher); setF('year', r.year); setF('pages', r.pages);
    setF('language', r.language); setF('genre', r.genre); setF('description', r.description);
    const cover = f.querySelector('[name=cover]') as HTMLInputElement, url = f.querySelector('.cvUrl') as HTMLInputElement;
    const lookupCover = !cover.value || cover.value.startsWith('/api/covers/'); // empty, or from an earlier lookup
    if (lookupCover) {
      cover.value = r.cover || '';
      url.value = ''; url.placeholder = r.cover ? t('Cover from ISBN lookup') : 'https://…';
    }
    f.dataset.lookupFilled = filled.join(',');
    onFilled();
    say(f, 'ok', r.source === 'googlebooks' ? t('Found on Google Books — please check the details before saving.')
      : t('Found on Open Library — please check the details before saving.'));
  } catch (e: any) {
    say(f, 'err', e.status === 0 ? t('ISBN lookup needs the library server, which could not be reached.')
      : e.code === 'rate_limited' ? t('Too many lookups just now — try again in a minute.')
      : t('The lookup did not work this time. Try again, or fill in the details by hand.'));
  }
}

export async function scanISBN(f: HTMLFormElement, file: File, onFilled: () => void) {
  const BD = (window as any).BarcodeDetector;
  if (!BD) { say(f, 'err', t('This browser cannot read barcodes from photos. Type the ISBN instead.')); return; }
  say(f, '', t('Reading the barcode…'));
  let code: string | null = null;
  try {
    const formats = await BD.getSupportedFormats?.() ?? ['ean_13'];
    const bd = new BD({ formats: ['ean_13', 'isbn', 'upc_a'].filter(x => formats.includes(x)) });
    const res = await bd.detect(await createImageBitmap(file));
    code = res.map((r: any) => r.rawValue).find((v: string) => isbnValid(v)) || null;
  } catch { /* unreadable image */ }
  if (!code) { say(f, 'err', t('No ISBN barcode could be found in that photo. Try a sharper, closer picture, or type it.')); return; }
  lookupISBN(f, code, onFilled);
}
