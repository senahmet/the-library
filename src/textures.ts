// Everything in the room is painted on canvases at runtime: wood, stone, sky, shelf signs, spines, covers and articles.
import * as THREE from 'three';
import { hash } from '../shared/schema.ts';
import { hexHsl } from './library.ts';
import { clamp, rnd } from './util.ts';

let ANISO = 1;
export const setAniso = (n: number) => { ANISO = n; };

export function cvs(w: number, h: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const c = document.createElement('canvas'); c.width = w; c.height = h; return [c, c.getContext('2d')];
}
export function tex(c: HTMLCanvasElement, srgb = true, rep = false) {
  const tx = new THREE.CanvasTexture(c); if (srgb) tx.encoding = THREE.sRGBEncoding; tx.anisotropy = ANISO;
  if (rep) tx.wrapS = tx.wrapT = THREE.RepeatWrapping; return tx;
}

export function woodCanvas(base: string, seed: number) {
  const [c, g] = cvs(512, 512), R = rnd(seed);
  g.fillStyle = base; g.fillRect(0, 0, 512, 512);
  for (let i = 0; i < 160; i++) {
    const y = R() * 512, a = R() * .22 + .04, amp = R() * 6 + 1, f = R() * .02 + .004, ph = R() * 9;
    g.strokeStyle = R() < .7 ? `rgba(15,7,3,${a})` : `rgba(150,100,60,${a * .45})`; g.lineWidth = R() * 2 + .4;
    g.beginPath(); for (let x = -4; x <= 516; x += 8) { const yy = y + Math.sin(x * f + ph) * amp + Math.sin(x * f * 3.1 + ph) * amp * .3; if (x < 0) g.moveTo(x, yy); else g.lineTo(x, yy); } g.stroke();
  }
  return c;
}
export function panelCanvas() {
  const c = woodCanvas('#2e1b11', 7), g = c.getContext('2d');
  const bev = (x: number, y: number, w: number, h: number, d: number) => { g.lineWidth = d; g.strokeStyle = 'rgba(0,0,0,.55)'; g.strokeRect(x, y, w, h); g.strokeStyle = 'rgba(190,140,90,.16)'; g.beginPath(); g.moveTo(x + d, y + h - d); g.lineTo(x + d, y + d); g.lineTo(x + w - d, y + d); g.stroke(); };
  bev(36, 40, 440, 432, 6); bev(70, 76, 372, 360, 3); g.fillStyle = 'rgba(0,0,0,.12)'; g.fillRect(70, 76, 372, 360);
  return c;
}
export function stoneCanvas() {
  const SZ = 1024, [c, g] = cvs(SZ, SZ), R = rnd(42), ppm = SZ / 4;
  g.fillStyle = '#161210'; g.fillRect(0, 0, SZ, SZ);
  let y = 0; const rows: [number, number][] = [];
  while (y < SZ) { let h = Math.round((R() * .4 + .6) * ppm); if (SZ - y - h < .5 * ppm) h = SZ - y; rows.push([y, h]); y += h; }
  for (const [ry, rh] of rows) {
    let x = R() * SZ, used = 0;
    while (used < SZ) {
      let w = Math.round((R() * .6 + .7) * ppm); if (SZ - used - w < .5 * ppm) w = SZ - used;
      const l = 22 + R() * 9, hue = 25 + R() * 12, sat = 6 + R() * 7;
      for (const ox of [0, -SZ]) {
        const sx = x + ox; if (sx > SZ || sx + w < 0) continue;
        g.fillStyle = `hsl(${hue},${sat}%,${l}%)`; g.fillRect(sx + 2, ry + 2, w - 4, rh - 4);
        const gr = g.createRadialGradient(sx + w * R(), ry + rh * R(), 4, sx + w / 2, ry + rh / 2, w); gr.addColorStop(0, `rgba(255,240,220,${R() * .06})`); gr.addColorStop(1, 'rgba(0,0,0,.12)');
        g.fillStyle = gr; g.fillRect(sx + 2, ry + 2, w - 4, rh - 4);
      }
      x = (x + w) % SZ; used += w;
    }
  }
  const img = g.getImageData(0, 0, SZ, SZ), d = img.data;
  for (let i = 0; i < d.length; i += 4) { const n = (R() - .5) * 16; d[i] += n; d[i + 1] += n; d[i + 2] += n; }
  g.putImageData(img, 0, 0); return c;
}
export function glowTex() {
  const [c, g] = cvs(128, 128); const gr = g.createRadialGradient(64, 64, 0, 64, 64, 64);
  gr.addColorStop(0, 'rgba(255,220,160,.9)'); gr.addColorStop(.25, 'rgba(255,180,100,.35)'); gr.addColorStop(1, 'rgba(255,150,60,0)');
  g.fillStyle = gr; g.fillRect(0, 0, 128, 128); return tex(c);
}
export function skyCanvas(day: boolean) {
  const [c, g] = cvs(256, 512), R = rnd(day ? 5 : 3); const gr = g.createLinearGradient(0, 0, 0, 512);
  if (day) { gr.addColorStop(0, '#6f9cc8'); gr.addColorStop(.6, '#a9c6de'); gr.addColorStop(1, '#e8dcc0'); } else { gr.addColorStop(0, '#0d1626'); gr.addColorStop(.6, '#1c2a3a'); gr.addColorStop(1, '#2b3442'); }
  g.fillStyle = gr; g.fillRect(0, 0, 256, 512);
  const m = g.createRadialGradient(170, 120, 4, 170, 120, 120);
  if (day) { m.addColorStop(0, 'rgba(255,250,225,.95)'); m.addColorStop(.15, 'rgba(255,240,200,.45)'); m.addColorStop(1, 'rgba(255,240,200,0)'); }
  else { m.addColorStop(0, 'rgba(230,235,245,.9)'); m.addColorStop(.12, 'rgba(200,215,235,.35)'); m.addColorStop(1, 'rgba(120,140,170,0)'); }
  g.fillStyle = m; g.fillRect(0, 0, 256, 512);
  if (day) { g.fillStyle = 'rgba(255,255,255,.55)'; for (let i = 0; i < 7; i++) { const x = R() * 256, y = 170 + R() * 120; for (let k = 0; k < 5; k++) { g.beginPath(); g.ellipse(x + k * 14 - 28, y + Math.sin(k) * 4, 22, 10, 0, 0, 7); g.fill(); } } }
  else { g.fillStyle = 'rgba(230,235,255,.7)'; for (let i = 0; i < 60; i++) g.fillRect(R() * 256, R() * 300, 1, 1); }
  g.fillStyle = day ? '#5d6e4a' : '#0a0f17'; g.beginPath(); g.moveTo(0, 512); for (let x = 0; x <= 256; x += 16) g.lineTo(x, 430 - Math.sin(x * .05) * 20 - R() * 25); g.lineTo(256, 512); g.fill();
  if (day) { g.fillStyle = '#4a5a3a'; g.beginPath(); g.moveTo(0, 512); for (let x = 0; x <= 256; x += 12) g.lineTo(x, 470 - Math.cos(x * .04) * 12 - R() * 10); g.lineTo(256, 512); g.fill(); }
  return c;
}

/* ---------------- text ---------------- */
export function spaced(g: CanvasRenderingContext2D, text: string, cx: number, cy: number, sp: number) {
  const ws = [...text].map(ch => g.measureText(ch).width); const tot = ws.reduce((a, b) => a + b, 0) + sp * (ws.length - 1);
  let x = cx - tot / 2; const al = g.textAlign; g.textAlign = 'center';
  [...text].forEach((ch, i) => { g.fillText(ch, x + ws[i] / 2, cy); x += ws[i] + sp; });
  g.textAlign = al; return tot;
}
export function wrapLines(g: CanvasRenderingContext2D, text: string, max: number) {
  const out: string[] = []; let line = '';
  for (const w of String(text).split(/\s+/)) { const tt = line ? line + ' ' + w : w; if (g.measureText(tt).width > max && line) { out.push(line); line = w; } else line = tt; }
  if (line) out.push(line); return out;
}
export const inkFor = (color: string) => (hexHsl(color).l > .62 ? '#4a2a1a' : '#dcbb72');
export function drawStar(g: CanvasRenderingContext2D, cx: number, cy: number, r: number) {
  g.beginPath(); for (let i = 0; i < 10; i++) { const a = -Math.PI / 2 + i * Math.PI / 5, rr = i % 2 ? r * .42 : r; g.lineTo(cx + Math.cos(a) * rr, cy + Math.sin(a) * rr); } g.closePath(); g.fill();
}

const signCache = new Map<string, THREE.Texture>();
export function signTex(name: string) {
  if (signCache.has(name)) return signCache.get(name);
  const [c, g] = cvs(1024, 256);
  const gr = g.createLinearGradient(0, 0, 0, 256); gr.addColorStop(0, '#2a170e'); gr.addColorStop(.5, '#3a2215'); gr.addColorStop(1, '#22130b'); g.fillStyle = gr; g.fillRect(0, 0, 1024, 256);
  g.globalAlpha = .35; g.drawImage(woodCanvas('#3a2215', 9), 0, 0, 1024, 256); g.globalAlpha = 1;
  g.strokeStyle = '#c9a565'; g.lineWidth = 4; g.strokeRect(14, 14, 996, 228); g.lineWidth = 1.5; g.strokeRect(26, 26, 972, 204);
  g.textAlign = 'center'; g.textBaseline = 'middle';
  let fs = 104; g.font = `600 ${fs}px "Cormorant SC", "Cormorant Garamond", serif`;
  while (fs > 40 && (g.measureText(name).width + name.length * fs * .14) > 860) { fs -= 4; g.font = `600 ${fs}px "Cormorant SC", "Cormorant Garamond", serif`; }
  g.fillStyle = 'rgba(0,0,0,.75)'; spaced(g, name, 514, 137, fs * .14);
  const tg = g.createLinearGradient(0, 80, 0, 180); tg.addColorStop(0, '#f2d998'); tg.addColorStop(.5, '#c99a4e'); tg.addColorStop(1, '#8f6a2e'); g.fillStyle = tg;
  const w = spaced(g, name, 512, 132, fs * .14);
  g.fillStyle = '#c9a565'; g.font = '22px serif'; g.fillText('◆', 512 - w / 2 - 34, 132); g.fillText('◆', 512 + w / 2 + 34, 132);
  const tx = tex(c); signCache.set(name, tx); return tx;
}

const spineCache = new Map<string, THREE.Texture>();
export function spineTex(b: any, d: { t: number; h: number }) {
  const key = [b.title, b.author, b.color, b.favorite ? 1 : 0, d.t.toFixed(3), d.h.toFixed(3)].join('|');
  if (spineCache.has(key)) return spineCache.get(key);
  const W = 96, H = Math.round(clamp(W * d.h / d.t, 256, 1400)); const [c, g] = cvs(W, H);
  g.fillStyle = b.color; g.fillRect(0, 0, W, H);
  const sh = g.createLinearGradient(0, 0, W, 0); sh.addColorStop(0, 'rgba(0,0,0,.42)'); sh.addColorStop(.22, 'rgba(255,255,255,.07)'); sh.addColorStop(.55, 'rgba(0,0,0,0)'); sh.addColorStop(1, 'rgba(0,0,0,.45)');
  g.fillStyle = sh; g.fillRect(0, 0, W, H);
  const R = rnd(Math.floor(hash(b.id || b.title) * 1e9)); g.fillStyle = 'rgba(0,0,0,.06)'; for (let i = 0; i < H / 2; i++) g.fillRect(R() * W, R() * H, 1, 1);
  const ink = inkFor(b.color); g.fillStyle = ink; g.globalAlpha = .9;
  for (const yy of [H * .055, H * .945]) { g.fillRect(6, yy - 5, W - 12, 2); g.fillRect(6, yy + 3, W - 12, 2); }
  g.globalAlpha = 1;
  const fav = !!b.favorite; if (fav) { g.fillStyle = '#e8c46e'; drawStar(g, W / 2, H * .055 + 26, Math.min(W * .2, 18)); g.fillStyle = ink; }
  g.save(); g.translate(W / 2, H / 2); g.rotate(Math.PI / 2); g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillStyle = ink;
  const hasA = b.author && H > 330, top = fav ? -H * .34 : -H * .38;
  const tA = top, tB = hasA ? H * .2 : H * .38, maxL = tB - tA, mid = (tA + tB) / 2;
  const fit = (txt: string, max: number, cap: number, style: string) => { let fs = cap; g.font = `${style} ${fs}px "Cormorant Garamond", serif`; while (fs > 9 && g.measureText(txt).width > max) { fs -= 1; g.font = `${style} ${fs}px "Cormorant Garamond", serif`; } return fs; };
  const title = b.title || 'Untitled';
  let fs1 = fit(title, maxL, W * .46, '600'); const words = title.split(' ');
  if (fs1 < W * .3 && words.length > 1) {
    let best = null; for (let i = 1; i < words.length; i++) { const l1 = words.slice(0, i).join(' '), l2 = words.slice(i).join(' '); const f = Math.min(fit(l1, maxL, W * .3, '600'), fit(l2, maxL, W * .3, '600')); if (!best || f > best.f) best = { f, l1, l2 }; }
    if (best.f > fs1) { g.font = `600 ${best.f}px "Cormorant Garamond", serif`; g.fillText(best.l1, mid, -best.f * .55); g.fillText(best.l2, mid, best.f * .55); fs1 = -1; }
  }
  if (fs1 > 0) { g.font = `600 ${fs1}px "Cormorant Garamond", serif`; g.fillText(title, mid, 2); }
  if (hasA) { const fa = fit(b.author, H * .2, W * .26, 'italic 500'); if (fa > 9) { g.font = `italic 500 ${fa}px "Cormorant Garamond", serif`; g.fillText(b.author, H * .31, 2); } }
  g.restore();
  const tx = tex(c); spineCache.set(key, tx); return tx;
}

const coverCache = new Map<string, HTMLCanvasElement>(), coverUrls = new Map<HTMLCanvasElement, string>();
export function coverCanvas(b: { title: string; author?: string; color: string }) {
  const key = [b.title, b.author, b.color].join('|'); if (coverCache.has(key)) return coverCache.get(key);
  const [c, g] = cvs(360, 540); g.fillStyle = b.color; g.fillRect(0, 0, 360, 540);
  const sh = g.createLinearGradient(0, 0, 360, 0); sh.addColorStop(0, 'rgba(0,0,0,.35)'); sh.addColorStop(.08, 'rgba(255,255,255,.06)'); sh.addColorStop(.12, 'rgba(0,0,0,.1)'); sh.addColorStop(1, 'rgba(0,0,0,.18)'); g.fillStyle = sh; g.fillRect(0, 0, 360, 540);
  const ink = inkFor(b.color); g.strokeStyle = ink; g.lineWidth = 2.5; g.strokeRect(34, 30, 300, 480); g.lineWidth = 1; g.strokeRect(42, 38, 284, 464);
  g.fillStyle = ink; g.textAlign = 'center'; g.textBaseline = 'middle';
  let tfs = 38; g.font = `600 ${tfs}px "Cormorant Garamond", serif`; let lines = wrapLines(g, b.title || 'Untitled', 240);
  if (lines.length > 4) { tfs = 30; g.font = `600 ${tfs}px "Cormorant Garamond", serif`; lines = wrapLines(g, b.title, 240).slice(0, 5); }
  const lh = tfs * 1.12, y0 = 210 - (lines.length - 1) * lh / 2; lines.forEach((l, i) => g.fillText(l, 184, y0 + i * lh));
  g.font = '18px serif'; g.fillText('◆', 184, y0 + lines.length * lh + 14);
  g.font = 'italic 24px "Cormorant Garamond", serif'; wrapLines(g, b.author || '', 240).slice(0, 2).forEach((l, i) => g.fillText(l, 184, 420 + i * 28));
  coverCache.set(key, c); return c;
}
/** The book's own cover if it has one, else a generated cloth cover. */
export function coverURL(b: any): string {
  if (b.cover) return b.cover;
  const c = coverCanvas(b);
  if (!coverUrls.has(c)) coverUrls.set(c, c.toDataURL('image/jpeg', .88));
  return coverUrls.get(c);
}

const artCache = new Map<string, THREE.Texture>();
export const clearArticleTextures = () => artCache.clear();
export function articleTex(a: any) {
  const key = [a.title, a.authors, a.publication, a.year, a.color, a.favorite ? 1 : 0].join('|'); if (artCache.has(key)) return artCache.get(key);
  const [c, g] = cvs(420, 594); g.fillStyle = '#f1e8d2'; g.fillRect(0, 0, 420, 594);
  const R = rnd(Math.floor(hash(a.id) * 1e9)); g.fillStyle = 'rgba(120,90,50,.05)'; for (let i = 0; i < 900; i++) g.fillRect(R() * 420, R() * 594, 2, 2);
  g.fillStyle = a.color; g.fillRect(0, 0, 420, 64); g.fillStyle = inkFor(a.color); g.textAlign = 'center'; g.textBaseline = 'middle';
  g.font = '600 19px "Cormorant SC", serif'; spaced(g, (a.publication || 'Article').slice(0, 34), 210, 32, 3);
  g.fillStyle = '#2a1d14'; let fs = 36; g.font = `600 ${fs}px "Cormorant Garamond", serif`; let lines = wrapLines(g, a.title, 340);
  while (lines.length > 4 && fs > 24) { fs -= 3; g.font = `600 ${fs}px "Cormorant Garamond", serif`; lines = wrapLines(g, a.title, 340); }
  lines.slice(0, 5).forEach((l, i) => g.fillText(l, 210, 120 + i * fs * 1.1));
  const yA = 120 + Math.min(5, lines.length) * fs * 1.1 + 14;
  g.font = 'italic 22px "Cormorant Garamond", serif'; g.fillStyle = '#5a4630'; g.fillText((a.authors || '') + (a.year ? ' · ' + a.year : ''), 210, yA);
  g.fillStyle = '#a8834a'; g.fillRect(150, yA + 24, 120, 1.5);
  g.fillStyle = 'rgba(60,45,30,.2)'; for (let y = yA + 52; y < 560; y += 15) { const w = 300 - R() * 40 * (y % 75 === 0 ? 3 : 1); g.fillRect(60, y, w, 5); }
  if (a.favorite) { g.fillStyle = '#b8892e'; drawStar(g, 388, 96, 16); }
  const tx = tex(c); artCache.set(key, tx); return tx;
}
