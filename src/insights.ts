// "The Almanac": a yearly reading summary painted onto a canvas, hung on the back wall and shown full size.
import { state } from './library.ts';
import { locale, S, t } from './settings.ts';
import { cvs, spaced, wrapLines } from './textures.ts';

const ROMAN = ['I', 'II', 'III', 'IV', 'V', 'VI'];

export function computeInsights() {
  const now = new Date(), yr = now.getFullYear(), B = state.books;
  const readThis = B.filter(b => b.status === 'Read' && b.ended.startsWith(yr + '-'));
  const months = Array(12).fill(0); readThis.forEach(b => months[+b.ended.slice(5, 7) - 1]++);
  const pages = readThis.reduce((s, b) => s + (b.pages || 200), 0);
  const read = B.filter(b => b.status === 'Read');
  const gm = new Map<string, number>(); read.forEach(b => { const g = (b.genre || t('Unclassified')).trim(); gm.set(g, (gm.get(g) || 0) + 1); });
  const genres = [...gm].sort((a, b) => b[1] - a[1]).slice(0, 5);
  const am = new Map<string, number>(); B.forEach(b => { if (b.author) am.set(b.author, (am.get(b.author) || 0) + 1); });
  const authors = [...am].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).slice(0, 6);
  const durs = read.filter(b => b.begun && b.ended).map(b => (Date.parse(b.ended) - Date.parse(b.begun)) / 864e5).filter(d => d >= 0);
  const avg = durs.length ? Math.round(durs.reduce((a, b) => a + b, 0) / durs.length) : null;
  const fm = new Map<string, number>(); B.filter(b => b.favorite).forEach(b => b.genre && fm.set(b.genre, (fm.get(b.genre) || 0) + 1));
  const favGenre = [...(fm.size ? fm : gm)].sort((a, b) => b[1] - a[1])[0];
  const end = new Date(yr, 11, 31), daysLeft = Math.max(1, Math.round((+end - +now) / 864e5) + 1);
  return {
    yr, now, owned: B.filter(b => b.ownership === 'Owned').length, completed: read.length, thisYear: readThis.length, unread: B.filter(b => b.status === 'Unread').length,
    inHand: B.filter(b => b.status === 'Reading').length, pages, months, genres, readN: read.length, authors, avg, favGenre: favGenre ? favGenre[0] : '—',
    favs: B.filter(b => b.favorite).length, daysLeft, total: B.length,
    waiting: B.filter(b => b.status === 'Unread' && b.ownership !== 'Wishlist').length, articles: state.articles.filter(a => a.status === 'Read').length
  };
}

export const insCanvas = cvs(1200, 1600)[0];

export function drawInsights() {
  const D = computeInsights(), g = insCanvas.getContext('2d'), W = 1200, H = 1600, nf = (n: number) => n.toLocaleString(locale());
  const INK = '#2a2019', MUT = '#8a7a63', BR = '#a8834a', GR = '#4f5e3c', OX = '#6e2a28', TAN = '#d9c9a6';
  const serif = (w: number, s: number, it = '') => `${it} ${w} ${s}px "Cormorant Garamond", Georgia, serif`;
  const caps = (s: number) => `600 ${s}px "Cormorant SC", Georgia, serif`;
  g.fillStyle = '#efe5cf'; g.fillRect(0, 0, W, H);
  const gr = g.createRadialGradient(600, 500, 100, 600, 800, 1000); gr.addColorStop(0, 'rgba(255,250,235,.5)'); gr.addColorStop(1, 'rgba(160,120,60,.12)'); g.fillStyle = gr; g.fillRect(0, 0, W, H);
  g.strokeStyle = BR; g.lineWidth = 2; g.strokeRect(28, 28, W - 56, H - 56); g.lineWidth = 1; g.strokeRect(40, 40, W - 80, H - 80);
  g.textAlign = 'center'; g.textBaseline = 'alphabetic'; g.fillStyle = MUT; g.font = caps(17); spaced(g, t("Being a true account of the year's reading").toUpperCase(), 600, 112, 4);
  g.fillStyle = INK; g.font = serif(500, 86); g.fillText(t('The Almanac of {y}', { y: D.yr }), 600, 196);
  g.strokeStyle = BR; g.beginPath(); g.moveTo(480, 232); g.lineTo(720, 232); g.stroke();
  g.fillStyle = BR; g.save(); g.translate(600, 232); g.rotate(Math.PI / 4); g.fillRect(-6, -6, 12, 12); g.restore();
  g.fillStyle = '#efe5cf'; g.save(); g.translate(600, 232); g.rotate(Math.PI / 4); g.fillRect(-3, -3, 6, 6); g.restore();
  g.fillStyle = INK; g.font = serif(400, 25, 'italic'); g.fillText(t('Kept from the first of January to {d}', { d: D.now.toLocaleDateString(locale(), { day: 'numeric', month: 'long' }) }), 600, 278);
  // stats band
  g.strokeStyle = INK; g.lineWidth = 2; g.beginPath(); g.moveTo(70, 330); g.lineTo(1130, 330); g.stroke(); g.lineWidth = 1; g.strokeStyle = BR; g.beginPath(); g.moveTo(70, 500); g.lineTo(1130, 500); g.stroke();
  const cells = [[t('Volumes owned'), nf(D.owned), t('across {n} shelves', { n: state.categories.length })], [t('Completed'), nf(D.completed), t('of which {n} this year', { n: D.thisYear })],
    [t('Unread'), nf(D.unread), t('and {n} in hand', { n: D.inHand })], [t('Pages read'), nf(D.pages), t('in the year to date')]];
  cells.forEach(([l, v, s], i) => {
    const cx = 70 + 132.5 + i * 265; if (i) { g.strokeStyle = TAN; g.beginPath(); g.moveTo(70 + i * 265, 345); g.lineTo(70 + i * 265, 485); g.stroke(); }
    g.fillStyle = MUT; g.font = caps(16); spaced(g, l.toUpperCase(), cx, 378, 2.5); g.fillStyle = INK; g.font = serif(500, 72); g.fillText(v, cx, 448); g.font = serif(400, 20, 'italic'); g.fillText(s, cx, 482);
  });
  const head = (txt: string, x: number, y: number, w: number) => { g.textAlign = 'left'; g.fillStyle = INK; g.font = serif(500, 34); g.fillText(txt, x, y); g.strokeStyle = TAN; g.beginPath(); g.moveTo(x, y + 18); g.lineTo(x + w, y + 18); g.stroke(); };
  // resolution
  head(t("The Year's Resolution"), 70, 584, 340);
  const goal = Math.max(1, S.goal | 0), done = D.thisYear, cx = 240, cy = 760, r = 118;
  g.lineWidth = 18; g.strokeStyle = TAN; g.beginPath(); g.arc(cx, cy, r, 0, 7); g.stroke();
  g.strokeStyle = GR; g.beginPath(); g.arc(cx, cy, r, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * Math.min(1, done / goal)); g.stroke();
  g.lineWidth = 1; g.setLineDash([2, 5]); g.strokeStyle = BR; g.beginPath(); g.arc(cx, cy, r - 26, 0, 7); g.stroke(); g.setLineDash([]);
  g.textAlign = 'center'; g.fillStyle = INK; g.font = serif(500, 70); g.fillText(String(done), cx, cy + 14); g.font = caps(15); g.fillStyle = MUT; spaced(g, t('of {n} volumes', { n: goal }).toUpperCase(), cx, cy + 46, 2);
  g.fillStyle = INK; g.font = serif(400, 22);
  const rem = goal - done;
  const cap = rem > 0 ? t('{r} volumes remain — about one every {k} days.', { r: rem, k: Math.max(1, Math.round(D.daysLeft / rem)) }) : t('The resolution is kept — {n} beyond it.', { n: -rem });
  wrapLines(g, cap, 330).forEach((l, i) => g.fillText(l, cx, 930 + i * 28));
  // months
  head(t('Volumes Finished, by Month'), 470, 584, 660);
  const mx = Math.max(3, ...D.months), bx = 470, bw = 660 / 12, base = 880, bh = 210;
  D.months.forEach((n, i) => {
    const x = bx + i * bw + 8, w = bw - 16, h = n / mx * bh; g.fillStyle = n ? '#2a2019' : TAN; g.fillRect(x, base - Math.max(h, 2), w, Math.max(h, 2));
    g.fillStyle = INK; g.font = serif(600, 20); g.textAlign = 'center'; if (n) g.fillText(String(n), x + w / 2, base - h - 10);
    g.fillStyle = MUT; g.font = caps(14); g.fillText(new Date(D.yr, i, 1).toLocaleDateString(locale(), { month: 'short' }).replace('.', '').toUpperCase(), x + w / 2, base + 28);
  });
  g.strokeStyle = BR; g.beginPath(); g.moveTo(470, base + .5); g.lineTo(1130, base + .5); g.stroke();
  const best = Math.max(...D.months), bm = D.months.map((n, i) => (n === best && n ? new Date(D.yr, i, 1).toLocaleDateString(locale(), { month: 'long' }) : null)).filter(Boolean);
  g.textAlign = 'left'; g.fillStyle = INK; g.font = serif(400, 21, 'italic');
  g.fillText(t('Pages turned this year: {p}', { p: nf(D.pages) }) + (bm.length ? ' · ' + t('busiest: {m}, {n} each', { m: bm.slice(0, 3).join(', '), n: best }) : ''), 470, 950);
  // genres
  head(t('Of Genres Read'), 70, 1050, 480);
  if (!D.genres.length) { g.font = serif(400, 22, 'italic'); g.fillStyle = MUT; g.fillText(t('Nothing finished yet.'), 70, 1110); }
  D.genres.forEach(([name, n], i) => {
    const y = 1104 + i * 52; g.textAlign = 'left'; g.fillStyle = INK; g.font = serif(500, 23); g.fillText(name.length > 30 ? name.slice(0, 29) + '…' : name, 70, y);
    g.textAlign = 'right'; g.font = serif(400, 19); g.fillStyle = MUT; g.fillText(`${n} · ${Math.round(n / D.readN * 100)}%`, 550, y);
    g.fillStyle = TAN; g.fillRect(70, y + 10, 480, 8); g.fillStyle = i === 0 ? OX : GR; g.fillRect(70, y + 10, 480 * n / D.genres[0][1], 8);
  });
  head(t('Most Kept Company With'), 620, 1050, 510);
  D.authors.forEach(([name, n], i) => {
    const y = 1104 + i * 44; g.textAlign = 'left'; g.fillStyle = MUT; g.font = serif(500, 19); g.fillText(ROMAN[i], 620, y);
    g.fillStyle = INK; g.font = serif(500, 23); const nm = name.length > 24 ? name.slice(0, 23) + '…' : name; g.fillText(nm, 668, y); const w = g.measureText(nm).width;
    g.textAlign = 'right'; g.font = serif(400, 18); g.fillStyle = MUT; const vol = n === 1 ? t('1 volume') : t('{n} volumes', { n }); g.fillText(vol, 1130, y); const vw = g.measureText(vol).width;
    g.strokeStyle = TAN; g.setLineDash([1, 5]); g.beginPath(); g.moveTo(678 + w, y - 6); g.lineTo(1118 - vw, y - 6); g.stroke(); g.setLineDash([]);
  });
  // small stats
  g.strokeStyle = TAN; g.beginPath(); g.moveTo(70, 1385); g.lineTo(1130, 1385); g.stroke();
  const small = [[t('Average reading time'), D.avg == null ? '—' : (D.avg === 1 ? t('1 day') : t('{n} days', { n: D.avg }))], [t('Favorite genre'), D.favGenre], [t('Favorites'), String(D.favs)], [t('Articles read'), String(D.articles)]];
  small.forEach(([l, v], i) => {
    const cx2 = 70 + 132.5 + i * 265; g.textAlign = 'center'; g.fillStyle = MUT; g.font = caps(15); spaced(g, l.toUpperCase(), cx2, 1424, 2);
    g.fillStyle = INK; let fs = 34; g.font = serif(500, fs); while (g.measureText(v).width > 240 && fs > 18) { fs -= 2; g.font = serif(500, fs); } g.fillText(v, cx2, 1470);
  });
  g.strokeStyle = TAN; g.beginPath(); g.moveTo(70, 1500); g.lineTo(1130, 1500); g.stroke();
  g.textAlign = 'center'; g.fillStyle = MUT; g.font = serif(400, 21, 'italic'); g.fillText(t('{n} volumes on the shelves · {w} still waiting their turn', { n: D.total, w: D.waiting }), 600, 1540);
}
