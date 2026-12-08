// ISBN lookup (Open Library, through the server) and barcode reading from a photo (the browser's BarcodeDetector).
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
    if (!r.found) { say(f, 'err', t('Open Library has no record of this ISBN. Fill in the details by hand.')); return; }
    const setF = (n: string, v: unknown) => { const el: any = f.querySelector(`[name=${n}]`); if (el && v) el.value = v; };
    setF('title', r.title); setF('author', r.author); setF('publisher', r.publisher); setF('year', r.year); setF('pages', r.pages);
    setF('language', r.language); setF('genre', r.genre); setF('description', r.description);
    const cover = f.querySelector('[name=cover]') as HTMLInputElement;
    if (r.cover && !cover.value) {
      cover.value = r.cover;
      const url = f.querySelector('.cvUrl') as HTMLInputElement; url.value = ''; url.placeholder = t('Cover from Open Library');
    }
    onFilled();
    say(f, 'ok', t('Found on Open Library — please check the details before saving.'));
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
