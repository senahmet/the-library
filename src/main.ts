import * as THREE from 'three';
import './styles.css';
import { hash, normArticle, normBook, OWN, PALETTE, STAT, uid, validateLib, WALLS } from '../shared/schema.ts';
import { drawInsights, insCanvas } from './insights.ts';
import { api } from './api.ts';
import { lookupISBN, scanISBN } from './isbn.ts';
import { booksOf, cmpBy, getArt, getBook, getCat, renumber, state } from './library.ts';
import { dbStatus, flush, LSK, LSK_OLD, loadStore, saveLocal, saveSettings, store } from './persist.ts';
import { applyI18n, DEFAULTS, locale, S, t } from './settings.ts';
import {
  articleTex, clearArticleTextures, coverCanvas, coverURL, cvs, glowTex, panelCanvas, setAniso, signTex, skyCanvas, spaced, spineTex, stoneCanvas, tex, woodCanvas
} from './textures.ts';
import { $, $$, clamp, ease, easeS, esc, toast } from './util.ts';

const ICON = {
  x: '<svg width="18" height="18" viewBox="0 0 24 24"><path d="M6 6l12 12M18 6L6 18" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/></svg>',
  pen: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"><path d="M4 20h4L19 9l-4-4L4 16v4z"/><path d="M13.5 6.5l4 4"/></svg>',
  chev: '<svg class="chev" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M9 6l6 6-6 6"/></svg>',
  trash: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"><path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13M10 11v6M14 11v6"/></svg>',
  star: (on: boolean) => `<svg width="26" height="26" viewBox="0 0 24 24" fill="${on ? 'currentColor' : 'none'}" stroke="currentColor" stroke-width="1.4" stroke-linejoin="round"><path d="M12 3.2l2.6 5.6 6.1.7-4.5 4.2 1.2 6L12 16.8 6.6 19.7l1.2-6L3.3 9.5l6.1-.7z"/></svg>`
};

/* ---------------- three setup ---------------- */
const V3 = THREE.Vector3, UP = new V3(0, 1, 0);
const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
renderer.setPixelRatio(Math.min(devicePixelRatio, 1.75));
renderer.setSize(innerWidth, innerHeight);
renderer.outputEncoding = THREE.sRGBEncoding;
renderer.toneMapping = THREE.ACESFilmicToneMapping; renderer.toneMappingExposure = 1.1;
$('#stage').appendChild(renderer.domElement);
const scene = new THREE.Scene();
scene.background = new THREE.Color(0x090503); scene.fog = new THREE.Fog(0x090503, 6, 24);
const fog = scene.fog as THREE.Fog;
const camera = new THREE.PerspectiveCamera(S.fov, innerWidth / innerHeight, 0.03, 80);
camera.rotation.order = 'YXZ';
setAniso(Math.min(8, renderer.capabilities.getMaxAnisotropy()));
// corridor half-width, case depth, section width, inner width, rows, row height, first shelf height, gap between cases, first case z, back wall z, ceiling, case height, eye height
const HW = 2.2, CD = 0.36, SW = 1.2, IW = 1.08, ROWS = 5, ROWH = 0.45, Y0 = 0.135, GAP = 0.12, Z0 = 1.5, BACKZ = 1.55, CEIL = 3.6, CASEH = 2.4, EYE = 1.65;
const WIN_W = .72, WIN_B = .55, WIN_R = 1.9;
const UNIT = new THREE.BoxGeometry(1, 1, 1);
const SHARED = new Set<any>([UNIT]);
const TX: Record<string, THREE.Texture> = {
  wood: tex(woodCanvas('#3d2416', 1), true, true), woodLight: tex(woodCanvas('#5a3520', 2), true, true), panel: tex(panelCanvas(), true, true),
  stone: tex(stoneCanvas(), true, true), glow: glowTex(), night: tex(skyCanvas(false)), day: tex(skyCanvas(true))
};
TX.panelEnd = TX.panel.clone(); TX.panelEnd.needsUpdate = true;
for (const k of ['night', 'day']) { TX[k].repeat.set(1 / (2 * WIN_W), 1 / (WIN_R + WIN_W)); TX[k].offset.set(.5, -WIN_B / (WIN_R + WIN_W)); }
const std = (o: any) => { if (typeof o.color === 'number') o.color = new THREE.Color(o.color).convertSRGBToLinear(); return new THREE.MeshStandardMaterial(o); };
const M = {
  wood: std({ map: TX.wood, roughness: .58 }), woodLight: std({ map: TX.woodLight, roughness: .55 }), woodDark: std({ map: TX.wood, color: 0x7a6252, roughness: .7 }),
  panel: std({ map: TX.panel, roughness: .62 }), panelEnd: std({ map: TX.panelEnd, roughness: .62 }), stone: std({ map: TX.stone, roughness: .82 }), ceil: std({ map: TX.wood, color: 0x40302a, roughness: .95 }),
  brass: std({ color: 0xa07c48, metalness: .7, roughness: .38, emissive: 0x1c1206 }), page: std({ color: 0xe8dcc0, roughness: .95 }),
  leather: std({ color: 0x1f3a2a, roughness: .5 }), ox: std({ color: 0x4e1a17, roughness: .55 }), bulb: new THREE.MeshBasicMaterial({ color: 0xffdca8 }),
  green: std({ color: 0x1f5a36, roughness: .25, emissive: 0x0b2d18, emissiveIntensity: .3, transparent: true, opacity: .92 }),
  felt: std({ color: 0x2a1416, roughness: .95 }), glass: new THREE.MeshPhysicalMaterial({ color: 0xffffff, metalness: 0, roughness: .05, transparent: true, opacity: .12, depthWrite: false }),
  window: new THREE.MeshBasicMaterial({ map: TX.night, fog: false })
};
function box(parent: THREE.Object3D, mat: any, w: number, h: number, d: number, x: number, y: number, z: number): any {
  const m = new THREE.Mesh(UNIT, mat); m.scale.set(w, h, d); m.position.set(x, y, z); parent.add(m); return m;
}
const sideMats = new Map<string, THREE.MeshStandardMaterial>();
const sideMat = (col: string) => { if (!sideMats.has(col)) sideMats.set(col, std({ color: new THREE.Color(col).convertSRGBToLinear(), roughness: .72 })); return sideMats.get(col); };

/* ---------------- layout ---------------- */
function bookDims(b: any) { const p = b.pages > 0 ? b.pages : 200; return { t: clamp(0.011 + p * 0.000058, 0.012, 0.075), h: 0.205 + hash(b.id) * 0.065, d: 0.148 + hash(b.id + 'd') * 0.042 }; }
let layout: any = null;
function computeLayout() {
  let zL = Z0, zR = Z0; const runs: any[] = [], slots = new Map<string, any>(), ends = new Map<string, any>(), catInfo = new Map<string, any>(); const front: any[] = [];
  const placeIn = (c: any) => {
    let sec = 0, row = 0, x = 0; const place: any[] = [];
    for (const b of booksOf(c.id)) { const d = bookDims(b); if (x + d.t > IW && x > 0) { row++; x = 0; if (row >= ROWS) { row = 0; sec++; } } place.push({ b, d, sec, row, x }); x += d.t + 0.0018; }
    return { place, nSec: sec + 1 };
  };
  const sideRun = (c: any, P: any, sideW: string) => {
    const span = P.nSec * SW, side = sideW === 'left' ? -1 : sideW === 'right' ? 1 : (zL >= zR ? -1 : 1); let origin: THREE.Vector3, theta: number;
    if (side > 0) { origin = new V3(HW, 0, zR - span); theta = -Math.PI / 2; zR -= span + GAP; } else { origin = new V3(-HW, 0, zL); theta = Math.PI / 2; zL -= span + GAP; }
    return [{ c, secs: [0, P.nSec], span, side, wall: side < 0 ? 'left' : 'right', origin, theta }];
  };
  const placed = state.categories.map(c => ({ c, P: placeIn(c) }));
  // the front wall holds at most two sections, one each side of the window
  const frontWant = placed.filter(x => x.c.wall === 'front'); let freeSlots = 2; const frontOk = new Set<string>();
  for (const x of frontWant) if (x.P.nSec <= freeSlots) { frontOk.add(x.c.id); freeSlots -= x.P.nSec; }
  for (const { c, P } of placed) {
    if (frontOk.has(c.id)) { for (let s = 0; s < P.nSec; s++) front.push({ c, s }); }
    else sideRun(c, P, c.wall === 'front' ? 'auto' : c.wall).forEach(r => runs.push(r));
    catInfo.set(c.id, { P, overflow: c.wall === 'front' && !frontOk.has(c.id), nSec: P.nSec, wall: frontOk.has(c.id) ? 'front' : null });
  }
  const farZ = Math.min(Math.min(zL, zR) + GAP - 0.5 - (front.length ? CD : 0), -8);
  front.forEach((f, i) => { const left = i === 0; runs.push({ c: f.c, secs: [f.s, f.s + 1], span: SW, side: 0, wall: 'front', origin: new V3(left ? -HW + .02 : HW - .02 - SW, 0, farZ + CD), theta: 0, offset: f.s * SW }); });
  for (const r of runs) {
    const q = new THREE.Quaternion().setFromAxisAngle(UP, r.theta), m = new THREE.Matrix4().makeRotationY(r.theta).setPosition(r.origin); r.q = q; r.m = m;
    const info = catInfo.get(r.c.id); if (!info.wall) info.wall = r.wall; info.side = info.wall;
    const off = r.offset || 0, last = info.P.place[info.P.place.length - 1];
    for (const p of info.P.place) {
      if (p.sec < r.secs[0] || p.sec >= r.secs[1]) continue;
      const lp = new V3(p.sec * SW - off + 0.06 + p.x + p.d.t / 2, Y0 + (ROWS - 1 - p.row) * ROWH + p.d.h / 2, -0.014 - p.d.d / 2).applyMatrix4(m);
      slots.set(p.b.id, { pos: lp, q, n: new V3(0, 0, 1).applyQuaternion(q), dims: p.d });
    }
    if (last && last.sec >= r.secs[0] && last.sec < r.secs[1] && last.x + last.d.t + 0.02 < IW)
      ends.set(r.c.id, { pos: new V3(last.sec * SW - off + 0.06 + last.x + last.d.t + 0.009, Y0 + (ROWS - 1 - last.row) * ROWH + 0.08, -0.084).applyMatrix4(m), q });
  }
  const vz = (-1.76 + farZ + (front.length ? CD : 0)) / 2;
  return { runs, slots, ends, catInfo, zL, zR, farZ, vz, front: runs.filter(r => r.wall === 'front') };
}

/* ---------------- corridor ---------------- */
let corridor: THREE.Group = null, lamps: THREE.Vector3[] = [], cases: THREE.Group = null, lastSig = '', lastFar: number = null;
function disposeGroup(g: THREE.Group) { scene.remove(g); g.traverse((o: any) => { if (o.geometry && !SHARED.has(o.geometry)) o.geometry.dispose(); if (o.userData.ownMat) o.material.dispose(); }); }
const G = {
  shade: new THREE.CylinderGeometry(.07, .2, .17, 24, 1, true), bulb: new THREE.SphereGeometry(.045, 12, 8), rose: new THREE.CylinderGeometry(.03, .03, .012, 16),
  crest: new THREE.CircleGeometry(.16, 24, 0, Math.PI), arch: new THREE.TorusGeometry(WIN_W, .045, 8, 32, Math.PI), leg: new THREE.CylinderGeometry(.035, .025, 1, 12)
};
Object.values(G).forEach(g => SHARED.add(g));
const glowMat = new THREE.SpriteMaterial({ map: TX.glow, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, fog: false, opacity: .7 });
const shadeMat = M.brass.clone(); shadeMat.side = THREE.DoubleSide;
let skyGlow: THREE.Sprite = null;
function addLamp(parent: THREE.Object3D, x: number, y: number, z: number) {
  box(parent, M.brass, .01, CEIL - y - .08, .01, x, (CEIL + y) / 2 + .04, z);
  const s = new THREE.Mesh(G.shade, shadeMat); s.position.set(x, y, z); parent.add(s);
  const b = new THREE.Mesh(G.bulb, M.bulb); b.position.set(x, y - .07, z); parent.add(b);
  const sp = new THREE.Sprite(glowMat); sp.scale.set(.8, .8, 1); sp.position.set(x, y - .08, z); parent.add(sp);
  lamps.push(new V3(x, y - .12, z));
}
function buildCorridor(lay: any) {
  if (corridor) disposeGroup(corridor);
  corridor = new THREE.Group(); scene.add(corridor); lamps = [];
  const far = lay.farZ, len = BACKZ - far, mid = (BACKZ + far) / 2, fw = 2 * (HW + CD) + .2;
  const fg = new THREE.PlaneGeometry(fw, len, Math.ceil(fw * 5), Math.ceil(len * 5)); const pa = fg.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < pa.count; i++) pa.setZ(i, (Math.random() - .5) * .006);
  fg.rotateX(-Math.PI / 2); fg.computeVertexNormals(); TX.stone.repeat.set(fw / 4, len / 4);
  const fl = new THREE.Mesh(fg, M.stone); fl.position.set(0, 0, mid); corridor.add(fl);
  const cg = new THREE.PlaneGeometry(fw, len); cg.rotateX(Math.PI / 2); const ce = new THREE.Mesh(cg, M.ceil); ce.position.set(0, CEIL, mid); corridor.add(ce);
  const beamsZ = Math.ceil(len / 1.3) + 1, beamX = [-(HW + .15), -.75, .75, HW + .15];
  const im = new THREE.InstancedMesh(UNIT, M.ceil, beamsZ + beamX.length); const mt = new THREE.Matrix4(); let k = 0;
  for (const x of beamX) im.setMatrixAt(k++, mt.compose(new V3(x, CEIL - .08, mid), new THREE.Quaternion(), new V3(.14, .16, len)));
  for (let i = 0; i < beamsZ; i++) im.setMatrixAt(k++, mt.compose(new V3(0, CEIL - .08, BACKZ - i * 1.3), new THREE.Quaternion(), new V3(fw, .16, .14)));
  corridor.add(im);
  for (const s of [-1, 1]) {
    const w = new THREE.Mesh(new THREE.PlaneGeometry(len, CEIL), M.panel); w.rotation.y = -s * Math.PI / 2; w.position.set(s * (HW + CD + .01), CEIL / 2, mid); corridor.add(w);
    box(corridor, M.woodDark, .06, .14, len, s * (HW + CD - .02), CEIL - .25, mid);
  }
  TX.panel.repeat.set(len / 1.3, CEIL / 1.3); TX.panelEnd.repeat.set(fw / 1.3, CEIL / 1.3);
  // back wall with the almanac frame
  const bw = new THREE.Mesh(new THREE.PlaneGeometry(fw, CEIL), M.panelEnd); bw.rotation.y = Math.PI; bw.position.set(0, CEIL / 2, BACKZ); corridor.add(bw);
  box(corridor, M.woodDark, fw, .16, .06, 0, .08, BACKZ - .03); box(corridor, M.wood, fw, .06, .07, 0, 1.0, BACKZ - .035); box(corridor, M.woodDark, fw, .12, .09, 0, 2.9, BACKZ - .045);
  // far wall + arched window
  const fwm = new THREE.Mesh(new THREE.PlaneGeometry(fw, CEIL), M.panelEnd); fwm.position.set(0, CEIL / 2, far); corridor.add(fwm);
  const sh = new THREE.Shape(); sh.moveTo(-WIN_W, WIN_B); sh.lineTo(WIN_W, WIN_B); sh.lineTo(WIN_W, WIN_B + WIN_R); sh.absarc(0, WIN_B + WIN_R, WIN_W, 0, Math.PI, false); sh.lineTo(-WIN_W, WIN_B);
  const glass = new THREE.Mesh(new THREE.ShapeGeometry(sh, 24), M.window); glass.position.z = far + .01; corridor.add(glass);
  const fz = far + .04;
  box(corridor, M.woodDark, .09, WIN_R, .08, -WIN_W, WIN_B + WIN_R / 2, fz); box(corridor, M.woodDark, .09, WIN_R, .08, WIN_W, WIN_B + WIN_R / 2, fz);
  const ar = new THREE.Mesh(G.arch, M.woodDark); ar.position.set(0, WIN_B + WIN_R, fz); corridor.add(ar);
  box(corridor, M.woodDark, .035, WIN_R + WIN_W, .04, 0, WIN_B + (WIN_R + WIN_W) / 2, fz); for (const y of [WIN_B + .65, WIN_B + 1.3, WIN_B + 1.9]) box(corridor, M.woodDark, 2 * WIN_W, .03, .04, 0, y, fz);
  box(corridor, M.woodLight, 2 * WIN_W + .4, .07, .22, 0, WIN_B - .02, far + .1);
  skyGlow = new THREE.Sprite(glowMat.clone()); skyGlow.scale.set(2.6, 3.2, 1); skyGlow.position.set(0, WIN_B + 1.4, far + .3); corridor.add(skyGlow);
  for (let z = BACKZ - 1.1; z > far + .9; z -= 3.0) addLamp(corridor, 0, 2.72, z);
  lastFar = far; applySky();
}
function buildCases(lay: any) {
  if (cases) disposeGroup(cases);
  cases = new THREE.Group(); scene.add(cases);
  for (const r of lay.runs) {
    const g = new THREE.Group(); g.position.copy(r.origin); g.rotation.y = r.theta; cases.add(g);
    const sp = r.span, H = CASEH, n = Math.round(sp / SW);
    box(g, M.woodDark, sp, H, .02, sp / 2, H / 2, -CD + .01);
    box(g, M.woodDark, sp + .02, .12, CD + .03, sp / 2, .06, -CD / 2 + .015);
    for (let s = 0; s < n; s++) {
      const x0 = s * SW;
      if (s === 0) box(g, M.wood, .05, H, CD, x0 + .025, H / 2, -CD / 2);
      box(g, M.wood, .05, H, CD, x0 + SW - .025, H / 2, -CD / 2);
      for (let k = 0; k <= ROWS; k++) box(g, M.wood, SW - .08, .025, CD - .02, x0 + SW / 2, Y0 + k * ROWH - .0125, -CD / 2 - .005);
    }
    for (let s = 0; s <= n; s++) {
      const xp = s * SW;
      box(g, M.wood, .085, H - .2, .035, xp, .12 + (H - .2) / 2, .0175); box(g, M.woodDark, .1, .12, .05, xp, .18, .02);
      box(g, M.brass, .1, .028, .046, xp, H - .07, .02); box(g, M.wood, .11, .05, .055, xp, H - .03, .022);
    }
    box(g, M.woodDark, sp + .04, .09, CD + .05, sp / 2, H + .045, -CD / 2 + .02);
    box(g, M.brass, sp + .05, .015, CD + .07, sp / 2, H + .095, -CD / 2 + .03);
    box(g, M.wood, sp + .1, .06, CD + .1, sp / 2, H + .13, -CD / 2 + .045);
    box(g, M.woodDark, sp + .14, .035, CD + .14, sp / 2, H + .178, -CD / 2 + .065);
    if (r.wall !== 'front') { const gx = r.side > 0 ? -GAP / 2 : sp + GAP / 2; box(g, M.woodDark, GAP + .02, H + .1, CD, gx, (H + .1) / 2, -CD / 2); box(g, M.wood, GAP, .06, CD + .1, gx, H + .13, -CD / 2 + .045); }
    const sw = Math.min(sp - .25, 1.5), sy = H + .38;
    box(g, M.woodDark, sw + .08, .36, .035, sp / 2, sy, -.02);
    const sm = new THREE.Mesh(new THREE.PlaneGeometry(sw, sw / 4), std({ map: signTex(r.c.name), roughness: .45, metalness: .15 })); sm.userData.ownMat = true; sm.position.set(sp / 2, sy, .0); g.add(sm);
    const cr = new THREE.Mesh(G.crest, M.woodDark); cr.position.set(sp / 2, sy + .18, -.02); g.add(cr);
    const cr2 = new THREE.Mesh(G.rose, M.brass); cr2.rotation.x = Math.PI / 2; cr2.position.set(sp / 2, sy + .24, 0); g.add(cr2);
    for (const xx of [sp / 2 - sw / 2 - .02, sp / 2 + sw / 2 + .02]) { const ro = new THREE.Mesh(G.rose, M.brass); ro.rotation.x = Math.PI / 2; ro.position.set(xx, sy, 0); g.add(ro); }
  }
  lastSig = sigOf(lay);
}
const sigOf = (lay: any) => JSON.stringify([lay.farZ.toFixed(3), lay.runs.map((r: any) => [r.c.id, r.c.name, r.span, r.wall, +r.origin.x.toFixed(3), +r.origin.z.toFixed(3)])]);
function isDay() { if (S.sky === 'day') return true; if (S.sky === 'night') return false; const h = new Date().getHours(); return h >= 7 && h < 19; }
function applySky() {
  const d = isDay(); M.window.map = d ? TX.day : TX.night; M.window.needsUpdate = true;
  if (skyGlow) { skyGlow.material.color.set(d ? 0xfff2d8 : 0x9fb6d8); skyGlow.material.opacity = d ? .35 : .22; }
}

/* ---------------- desk, chair, laptop, vitrine, almanac ---------------- */
const DESKZ = -1.37, SEAT_EYE = new V3(0, 1.2, -.58), SCREEN = new V3(0, .93, -1.48), CLOSE = new V3(0, 1.0, -1.08), STAND = new V3(0, EYE, -.04);
const BASE_BOXES = [{ x0: -.72, x1: .72, z0: -1.76, z1: -.98 }, { x0: -.28, x1: .28, z0: -.96, z1: -.42 }]; let boxes = [...BASE_BOXES];
const desk = new THREE.Group(); scene.add(desk);
let laptopParts: THREE.Object3D[] = [], screenMat: THREE.MeshBasicMaterial, paintScreen: () => void, deskLight: THREE.PointLight, sglow: THREE.Sprite, glowBase = .8, seatK = 0;
{
  const z = DESKZ;
  box(desk, M.woodLight, 1.44, .05, .78, 0, .745, z); box(desk, M.wood, 1.36, .12, .7, 0, .66, z);
  for (const [x, zz] of [[-.64, -.32], [.64, -.32], [-.64, .32], [.64, .32]]) { const l = new THREE.Mesh(G.leg, M.wood); l.scale.y = .6; l.position.set(x, .3, z + zz); desk.add(l); const f = new THREE.Mesh(G.rose, M.brass); f.position.set(x, .006, z + zz); desk.add(f); }
  box(desk, M.leather, .96, .006, .5, 0, .773, z + .02);
  for (const x of [-.34, .34]) box(desk, M.brass, .1, .02, .01, x, .66, z + .356);
  // banker's lamp, turned a quarter and dimmed
  const bl = new THREE.Group(); bl.position.set(-.5, .77, z - .12); bl.rotation.y = Math.PI / 2; desk.add(bl);
  const bb = new THREE.Mesh(new THREE.CylinderGeometry(.08, .09, .03, 24), M.brass); bb.position.y = .015; bl.add(bb);
  box(bl, M.brass, .015, .3, .015, 0, .17, 0);
  const shd = new THREE.Mesh(new THREE.CylinderGeometry(.09, .09, .3, 24, 1, true, 0, Math.PI), M.green); shd.material.side = THREE.DoubleSide; shd.rotation.z = Math.PI / 2; shd.rotation.y = Math.PI / 2; shd.position.set(0, .32, .04); bl.add(shd);
  const lb = new THREE.Mesh(G.bulb, new THREE.MeshBasicMaterial({ color: 0x8a7458 })); lb.position.set(0, .3, .04); bl.add(lb);
  const ls = new THREE.Sprite(glowMat.clone()); ls.material.opacity = .22; ls.scale.set(.4, .4, 1); ls.position.set(0, .28, .06); bl.add(ls);
  deskLight = new THREE.PointLight(0xffd29a, .39, 3.5, 2); deskLight.position.set(-.46, 1.04, z - .12); scene.add(deskLight);
  const ink = new THREE.Mesh(new THREE.CylinderGeometry(.035, .04, .05, 16), std({ color: 0x0d0b0a, roughness: .15 })); ink.position.set(.42, .795, z + .2); desk.add(ink);
  // laptop, brushed metal
  const lp = new THREE.Group(); lp.position.set(0, .776, z - .02); desk.add(lp);
  const lcase = std({ color: 0x9a9ea3, metalness: .6, roughness: .5 });
  const base = box(lp, lcase, .36, .016, .25, 0, .008, 0);
  box(lp, std({ color: 0x2b2d30, roughness: .7 }), .3, .002, .12, 0, .017, -.03);
  box(lp, std({ color: 0x8e9297, metalness: .6, roughness: .5 }), .12, .001, .075, 0, .0165, .07);
  const hinge = new THREE.Group(); hinge.position.set(0, .016, -.125); hinge.rotation.x = -.26; lp.add(hinge);
  const lid = box(hinge, lcase, .36, .245, .01, 0, .1225, -.005); const bezel = std({ color: 0x0c0d0e, roughness: .55 }); lid.material = [lcase, lcase, lcase, lcase, bezel, lcase];
  box(hinge, std({ color: 0x111214, roughness: .3 }), .345, .232, .002, 0, .1225, .001);
  const [sc, sg] = cvs(512, 340);
  paintScreen = () => {
    const gr = sg.createRadialGradient(256, 150, 20, 256, 170, 320); gr.addColorStop(0, '#fbf1da'); gr.addColorStop(1, '#d9c49a'); sg.fillStyle = gr; sg.fillRect(0, 0, 512, 340);
    sg.strokeStyle = '#a8834a'; sg.lineWidth = 3; sg.strokeRect(18, 18, 476, 304); sg.lineWidth = 1; sg.strokeRect(28, 28, 456, 284);
    sg.fillStyle = '#2a1a10'; sg.textAlign = 'center'; sg.textBaseline = 'middle'; sg.font = '600 54px "Cormorant Garamond", serif'; sg.fillText(t('The Library'), 256, 140);
    sg.fillStyle = '#7a2b26'; sg.font = '600 22px "Cormorant SC", serif'; spaced(sg, t('Catalogue').toUpperCase(), 256, 196, 6);
    sg.fillStyle = '#a8834a'; sg.font = '16px serif'; sg.fillText('◆   ◆   ◆', 256, 236); if (screenMat) screenMat.map.needsUpdate = true;
  };
  paintScreen();
  screenMat = new THREE.MeshBasicMaterial({ map: tex(sc), color: 0xcfc4b0 });
  const scr = new THREE.Mesh(new THREE.PlaneGeometry(.32, .205), screenMat); scr.position.set(0, .1225, .0025); hinge.add(scr);
  sglow = new THREE.Sprite(glowMat.clone()); sglow.material.opacity = .14; sglow.scale.set(.8, .6, 1); sglow.position.set(0, .12, .06); hinge.add(sglow);
  laptopParts = [base, lid, scr]; laptopParts.forEach(p => p.userData.hit = 'laptop');
  // chair
  const ch = new THREE.Group(); ch.position.set(0, 0, -.68); desk.add(ch);
  box(ch, M.ox, .48, .06, .46, 0, .47, 0); box(ch, M.wood, .5, .04, .48, 0, .43, 0);
  for (const [x, zz] of [[-.21, -.2], [.21, -.2], [-.21, .2], [.21, .2]]) box(ch, M.wood, .04, .43, .04, x, .215, zz);
  for (const x of [-.21, .21]) box(ch, M.wood, .045, .55, .045, x, .72, .21);
  box(ch, M.wood, .5, .07, .05, 0, 1.0, .21); box(ch, M.ox, .38, .34, .035, 0, .72, .215);
}
// almanac frame on the back wall, with a picture light
const almanac = new THREE.Group(); scene.add(almanac);
const insTex = tex(insCanvas);
let insPlane: THREE.Mesh, barMat: THREE.MeshBasicMaterial, spot: THREE.SpotLight;
{
  almanac.position.set(0, 1.66, BACKZ - .02); almanac.rotation.y = Math.PI;
  const FW = 1.2, FH = 1.6;
  box(almanac, M.woodDark, FW + .16, FH + .16, .05, 0, 0, .025);
  box(almanac, M.brass, FW + .05, FH + .05, .056, 0, 0, .028);
  insPlane = new THREE.Mesh(new THREE.PlaneGeometry(FW, FH), std({ map: insTex, roughness: .9, emissive: 0xffffff, emissiveMap: insTex, emissiveIntensity: .06 }));
  insPlane.position.z = .058; insPlane.userData.hit = 'insights'; almanac.add(insPlane);
  // bar light
  box(almanac, M.brass, .03, .03, .2, 0, FH / 2 + .14, .1); box(almanac, M.brass, .06, .05, .02, 0, FH / 2 + .14, .01);
  box(almanac, M.brass, .66, .05, .06, 0, FH / 2 + .14, .22);
  barMat = new THREE.MeshBasicMaterial({ color: 0xffe2b0 }); box(almanac, barMat, .6, .008, .03, 0, FH / 2 + .113, .22);
  spot = new THREE.SpotLight(0xffdcae, 2.2, 3.2, .62, .55, 1.6); spot.position.set(0, 1.66 + FH / 2 + .1, BACKZ - .26); spot.target.position.set(0, 1.5, BACKZ); scene.add(spot); scene.add(spot.target);
}
function redrawInsights() { drawInsights(); insTex.needsUpdate = true; }
// article showcase
const vitrine = new THREE.Group(); scene.add(vitrine); const VTW = 1.6, VTD = .86, VTY = .86;
{
  box(vitrine, M.woodLight, VTW, .05, VTD, 0, VTY - .025, 0); box(vitrine, M.wood, VTW - .08, .12, VTD - .08, 0, VTY - .11, 0);
  for (const [x, z] of [[-.72, -.36], [.72, -.36], [-.72, .36], [.72, .36]]) { const l = new THREE.Mesh(G.leg, M.wood); l.scale.y = VTY - .1; l.position.set(x, (VTY - .1) / 2, z); vitrine.add(l); const f = new THREE.Mesh(G.rose, M.brass); f.position.set(x, .006, z); vitrine.add(f); }
  box(vitrine, M.felt, VTW - .08, .006, VTD - .08, 0, VTY + .003, 0);
  const gH = .2; const gl = box(vitrine, M.glass, VTW - .06, gH, VTD - .06, 0, VTY + gH / 2 + .004, 0); gl.renderOrder = 2;
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) box(vitrine, M.brass, .016, gH, .016, sx * (VTW / 2 - .03), VTY + gH / 2, sz * (VTD / 2 - .03));
  for (const sz of [-1, 1]) box(vitrine, M.brass, VTW - .04, .014, .016, 0, VTY + gH, sz * (VTD / 2 - .03));
  for (const sx of [-1, 1]) box(vitrine, M.brass, .016, .014, VTD - .04, sx * (VTW / 2 - .03), VTY + gH, 0);
  const plaque = new THREE.Mesh(new THREE.PlaneGeometry(.3, .06), std({ color: 0xa07c48, metalness: .7, roughness: .35 })); plaque.position.set(0, VTY - .1, VTD / 2 - .039); vitrine.add(plaque);
}

/* ---------------- lights ---------------- */
const hemi = new THREE.HemisphereLight(0x8a6446, 0x170d07, .3); scene.add(hemi);
const amb = new THREE.AmbientLight(0x2a1a10, .25); scene.add(amb);
// a few point lights follow the lamps nearest the camera
const pool: THREE.PointLight[] = []; for (let i = 0; i < 6; i++) { const l = new THREE.PointLight(0xffc27e, 1, 8.5, 2); scene.add(l); pool.push(l); }
function applyLights() { const b = S.bright; hemi.intensity = .3 * b; amb.intensity = .25 * b; deskLight.intensity = .39 * b; spot.intensity = 2.2 * b; glowBase = .55 + .25 * Math.min(1, b); }

/* ---------------- books, articles, desk favourites ---------------- */
const bookMeshes = new Map<string, any>(); const booksRoot = new THREE.Group(); scene.add(booksRoot);
const bkey = (b: any, d: any) => [b.title, b.author, b.color, b.favorite ? 1 : 0, d.t.toFixed(4), d.h.toFixed(4), d.d.toFixed(4)].join('|');
function makeBookMesh(b: any, d: any) {
  const spine = std({ map: spineTex(b, d), roughness: .6, emissive: 0x6a3a12, emissiveIntensity: 0 }), side = sideMat(b.color);
  const m: any = new THREE.Mesh(UNIT, [side, side, M.page, M.page, spine, M.page]); m.scale.set(d.t, d.h, d.d);
  m.userData = { hit: 'book', id: b.id, key: bkey(b, d), spine, base: new V3(), target: new V3(), tq: new THREE.Quaternion(), n: new V3(), hover: 0, ht: 0, lift: .027 };
  booksRoot.add(m); bookMeshes.set(b.id, m); return m;
}
function syncBooks(animate: boolean) {
  const seen = new Set<string>();
  for (const b of state.books) {
    const slot = layout.slots.get(b.id); if (!slot) continue; seen.add(b.id);
    let m = bookMeshes.get(b.id); const isNew = !m, d = slot.dims;
    if (isNew) m = makeBookMesh(b, d);
    else { const k = bkey(b, d); if (k !== m.userData.key) { m.userData.spine.map = spineTex(b, d); m.userData.spine.needsUpdate = true; m.material[0] = m.material[1] = sideMat(b.color); m.scale.set(d.t, d.h, d.d); m.userData.key = k; } }
    const u = m.userData; u.target.copy(slot.pos); u.tq.copy(slot.q); u.n.copy(slot.n);
    if (isNew) { u.base.copy(slot.pos); if (animate) u.base.addScaledVector(slot.n, .7).y += .35; m.quaternion.copy(slot.q); m.position.copy(u.base); }
  }
  for (const [id, m] of bookMeshes) if (!seen.has(id) && !m.userData.dying) {
    if (!m.visible) { booksRoot.remove(m); bookMeshes.delete(id); continue; }
    m.userData.dying = 1; m.material = m.material.map((x: any) => { const c = x.clone(); c.transparent = true; return c; });
  }
}
const artMeshes = new Map<string, any>(); const artRoot = new THREE.Group(); scene.add(artRoot);
const paperMat = std({ color: 0xe9dfc6, roughness: .95 });
const artKey = (a: any) => [a.title, a.authors, a.publication, a.year, a.color, a.favorite ? 1 : 0].join('|');
function syncArticles() {
  const list = [...state.articles].sort((a, b) => a.order - b.order), seen = new Set<string>();
  const cols = 5, rows = 2, cw = (VTW - .14) / cols, chh = (VTD - .14) / rows;
  list.forEach((a, i) => {
    seen.add(a.id); let m = artMeshes.get(a.id); const key = artKey(a);
    if (!m) {
      const top = std({ map: articleTex(a), roughness: .9, emissive: 0x6a3a12, emissiveIntensity: 0 }); m = new THREE.Mesh(UNIT, [paperMat, paperMat, top, paperMat, paperMat, paperMat]); m.scale.set(.2, .002, .283);
      m.userData = { hit: 'article', id: a.id, key, top, base: new V3(), target: new V3(), tq: new THREE.Quaternion(), n: new V3(0, 1, 0), hover: 0, ht: 0, lift: .02 }; artRoot.add(m); artMeshes.set(a.id, m);
    } else if (m.userData.key !== key) { m.userData.top.map = articleTex(a); m.userData.top.needsUpdate = true; m.userData.key = key; }
    // ten papers per layer in a 5×2 grid; more are stacked slightly offset on top
    const cell = i % (cols * rows), layer = Math.floor(i / (cols * rows)), c = cell % cols, r = Math.floor(cell / cols);
    const x = -VTW / 2 + .07 + cw * (c + .5) + layer * .012, z = -VTD / 2 + .07 + chh * (r + .5) + layer * .01;
    const u = m.userData; u.target.set(x, VTY + .008 + layer * .003, z).add(vitrine.position);
    u.tq.setFromAxisAngle(UP, (hash(a.id) - .5) * .12); if (!u.placed) { u.base.copy(u.target); m.quaternion.copy(u.tq); u.placed = true; }
  });
  for (const [id, m] of artMeshes) if (!seen.has(id)) { artRoot.remove(m); m.userData.top.dispose(); artMeshes.delete(id); }
}
const deskBooks = new THREE.Group(); desk.add(deskBooks); let deskPick: string[] = [];
let deskArtId: string = null, deskArt: any = null;
function syncDeskArticle() {
  if (!state.articles.some(a => a.id === deskArtId)) deskArtId = state.articles.length ? state.articles[Math.floor(Math.random() * state.articles.length)].id : null;
  const a = deskArtId && getArt(deskArtId), key = a ? a.id + '|' + artKey(a) : '';
  if (deskArt && deskArt.userData.key === key) return;
  if (deskArt) { desk.remove(deskArt); deskArt.userData.top.dispose(); deskArt = null; }
  if (!a) return;
  const top = std({ map: articleTex(a), roughness: .9, emissive: 0x6a3a12, emissiveIntensity: 0 });
  deskArt = new THREE.Mesh(UNIT, [paperMat, paperMat, top, paperMat, paperMat, paperMat]); deskArt.scale.set(.15, .002, .212);
  deskArt.position.set(-.3, .777, DESKZ + .1); deskArt.rotation.y = .12;
  deskArt.userData = { hit: 'deskarticle', id: a.id, key, top, hover: 0, ht: 0, baseY: .777 }; desk.add(deskArt);
}
function syncDeskBooks() {
  const favs = state.books.filter(b => b.favorite).map(b => b.id);
  deskPick = deskPick.filter(id => favs.includes(id));
  const pool2 = favs.filter(id => !deskPick.includes(id));
  while (deskPick.length < Math.min(3, favs.length)) deskPick.push(pool2.splice(Math.floor(Math.random() * pool2.length), 1)[0]);
  while (deskBooks.children.length) { const c: any = deskBooks.children.pop(); c.material[4].dispose(); }
  let y = .772;
  deskPick.forEach((id, i) => {
    const b = getBook(id), d = bookDims(b), side = sideMat(b.color);
    const spine = std({ map: spineTex(b, d), roughness: .6, emissive: 0x6a3a12, emissiveIntensity: 0 });
    const m = new THREE.Mesh(UNIT, [side, side, M.page, M.page, spine, M.page]); m.scale.set(d.t, d.h, d.d * 1.2);
    m.rotation.set(0, (i - 1) * .14 - .08, Math.PI / 2); m.position.set(.46, y + d.t / 2, DESKZ - .08); y += d.t;
    m.userData = { hit: 'deskbook', id, spine, hover: 0, ht: 0 }; deskBooks.add(m);
  });
}
const bookends = new Map<string, THREE.Group>();
function syncEnds() {
  for (const [id, e] of layout.ends) {
    let m = bookends.get(id);
    if (!m) { m = new THREE.Group(); box(m, M.brass, .012, .16, .13, 0, 0, 0); box(m, M.brass, .05, .006, .13, .025, -.077, 0); scene.add(m); bookends.set(id, m); m.position.copy(e.pos); }
    m.userData.t = e.pos.clone(); m.quaternion.copy(e.q); m.visible = true;
  }
  for (const [id, m] of bookends) if (!layout.ends.has(id)) m.visible = false;
}
function relayout(animate = true) {
  layout = computeLayout();
  if (layout.farZ !== lastFar) buildCorridor(layout);
  if (sigOf(layout) !== lastSig) buildCases(layout);
  vitrine.position.set(0, 0, layout.vz);
  boxes = [...BASE_BOXES, { x0: -VTW / 2 - .02, x1: VTW / 2 + .02, z0: layout.vz - VTD / 2 - .02, z1: layout.vz + VTD / 2 + .02 },
    ...layout.front.map((r: any) => ({ x0: r.origin.x, x1: r.origin.x + SW, z0: layout.farZ, z1: layout.farZ + CD }))];
  syncBooks(animate); syncEnds(); syncArticles(); syncDeskBooks(); syncDeskArticle(); scheduleInsights();
  if (player.z < layout.farZ + .4) player.z = layout.farZ + .4;
}
let insightsTimer: any;
function scheduleInsights() { clearTimeout(insightsTimer); insightsTimer = setTimeout(redrawInsights, 120); }

/* ---------------- player, modes, input ---------------- */
const player = { x: 0, z: .95, yaw: 0, pitch: -.06, vx: 0, vz: 0, bob: 0 };
let mode = 'cursor', started = false, busy = false, camCtl = true;
const keys = new Set<string>(); const mouse = new THREE.Vector2(-9, -9); let mouseIn = false, mx = 0, my = 0;
const modalOpen = () => !$('#details').hidden || !$('#laptop').hidden || !$('#insights').hidden;
function setMode(m: string) {
  const changed = m !== mode; mode = m; document.body.classList.toggle('view', m === 'view');
  $('#mode').innerHTML = m === 'view' ? `<b>${esc(t('View mode'))}</b> <i>· ${esc(t('right-click for cursor'))}</i>` : `<b>${esc(t('Cursor mode'))}</b> <i>· ${esc(t('right-click to look around'))}</i>`;
  if (changed) { const el = $('#mode'); el.classList.remove('flash'); void el.offsetWidth; el.classList.add('flash'); }
  if (m === 'view') setHover(null);
}
function enterView() {
  if (!started || modalOpen() || busy) return; setMode('view');
  try { const r: any = renderer.domElement.requestPointerLock(); if (r && r.catch) r.catch(() => {}); } catch { /* pointer lock refused */ }
}
function enterCursor() { if (document.pointerLockElement) document.exitPointerLock(); setMode('cursor'); }
document.addEventListener('pointerlockchange', () => { if (document.pointerLockElement === renderer.domElement) setMode('view'); else if (mode === 'view') setMode('cursor'); });
addEventListener('contextmenu', (e: any) => { if (!(e.target.closest && e.target.closest('.ov input, .ov textarea'))) e.preventDefault(); });
document.addEventListener('submit', e => e.preventDefault());
const look = (dx: number, dy: number, drag?: boolean) => {
  if (drag && S.invertDrag) { dx = -dx; dy = -dy; }
  const k = .0022 * S.sens; player.yaw -= dx * k; player.pitch = clamp(player.pitch - dy * k * (S.invertY ? -1 : 1), -1.35, 1.35);
};
let drag0: any = null;
addEventListener('mousedown', e => {
  if (!started || modalOpen() || busy) return;
  if (e.button === 2) { e.preventDefault(); if (mode === 'view') enterCursor(); else enterView(); return; }
  if (e.button === 0 && mode === 'cursor' && e.target === renderer.domElement) drag0 = { x: e.clientX, y: e.clientY, moved: false };
});
addEventListener('mousemove', e => {
  mx = e.clientX; my = e.clientY; mouse.set(e.clientX / innerWidth * 2 - 1, -(e.clientY / innerHeight) * 2 + 1); mouseIn = true;
  if (!started || modalOpen() || busy || !camCtl) return;
  if (mode === 'view') look(e.movementX, e.movementY);
  else if (drag0 && (e.buttons & 1)) {
    if (!drag0.moved && Math.hypot(e.clientX - drag0.x, e.clientY - drag0.y) > 4) { drag0.moved = true; document.body.classList.add('dragging'); setHover(null); }
    if (drag0.moved) look(e.movementX, e.movementY, true);
  }
});
addEventListener('mouseup', e => {
  if (e.button !== 0 || !drag0) return; const d = drag0; drag0 = null; document.body.classList.remove('dragging');
  if (d.moved || mode !== 'cursor' || busy || modalOpen() || !hovered) return;
  activate(hovered);
});
renderer.domElement.addEventListener('mouseleave', () => { mouseIn = false; });
function activate(h: any) {
  if (h.kind === 'laptop') sit(); else if (h.kind === 'book') pickUp('book', h.id); else if (h.kind === 'article') pickUp('article', h.id);
  else if (h.kind === 'deskbook') openDetails('book', h.id); else if (h.kind === 'deskarticle') openDetails('article', h.id); else if (h.kind === 'insights') openInsights();
}
const typing = (e: any) => /INPUT|TEXTAREA|SELECT/.test(e.target.tagName);
addEventListener('keydown', e => {
  if (e.key === 'Escape') {
    if (!$('#insights').hidden) { closeInsights(); return; } if (!$('#details').hidden) { closeDetails(); return; }
    if (!$('#laptop').hidden) { if (settingsOpen) closeSettings(); else standUp(); return; } if (mode === 'view') enterCursor(); return;
  }
  if (typing(e) || modalOpen()) return;
  if (/^(Key[WASD]|Arrow(Up|Down|Left|Right)|Shift(Left|Right))$/.test(e.code)) { keys.add(e.code); if (e.code.startsWith('Arrow')) e.preventDefault(); }
});
addEventListener('keyup', e => keys.delete(e.code));
addEventListener('blur', () => keys.clear());
addEventListener('resize', () => { renderer.setSize(innerWidth, innerHeight); camera.aspect = innerWidth / innerHeight; camera.updateProjectionMatrix(); });
function blocked(x: number, z: number) {
  const r = .28; if (x < -HW + r || x > HW - r || z > BACKZ - r || z < layout.farZ + r) return true;
  for (const b of boxes) if (x > b.x0 - r && x < b.x1 + r && z > b.z0 - r && z < b.z1 + r) return true;
  return false;
}
function movePlayer(dt: number) {
  let fx = 0, fz = 0;
  if (started && !busy && !modalOpen() && camCtl) {
    if (keys.has('KeyW') || keys.has('ArrowUp')) fz += 1; if (keys.has('KeyS') || keys.has('ArrowDown')) fz -= 1;
    if (keys.has('KeyD') || keys.has('ArrowRight')) fx += 1; if (keys.has('KeyA') || keys.has('ArrowLeft')) fx -= 1;
  }
  const sp = ((keys.has('ShiftLeft') || keys.has('ShiftRight')) ? 2.9 : 1.85) * S.speed;
  const s = Math.sin(player.yaw), c = Math.cos(player.yaw);
  let dx = -s * fz + c * fx, dz = -c * fz - s * fx; const L = Math.hypot(dx, dz); if (L) { dx = dx / L * sp; dz = dz / L * sp; }
  const k = 1 - Math.exp(-dt * (L ? 6 : 8)); player.vx += (dx - player.vx) * k; player.vz += (dz - player.vz) * k;
  const nx = player.x + player.vx * dt; if (!blocked(nx, player.z)) player.x = nx; else player.vx *= .2;
  const nz = player.z + player.vz * dt; if (!blocked(player.x, nz)) player.z = nz; else player.vz *= .2;
  const v = Math.hypot(player.vx, player.vz); player.bob += v * dt * 5.2;
  if (camCtl) { camera.position.set(player.x, EYE + (S.bob ? Math.sin(player.bob) * .016 * Math.min(1, v / 1.8) : 0), player.z); camera.rotation.set(player.pitch, player.yaw, 0); }
}

/* ---------------- hover ---------------- */
const ray = new THREE.Raycaster(); let hovered: any = null;
const meshFor = (h: any): any => h && (h.kind === 'book' ? bookMeshes.get(h.id) : h.kind === 'article' ? artMeshes.get(h.id) : h.kind === 'deskbook' ? deskBooks.children.find(m => m.userData.id === h.id) : h.kind === 'deskarticle' ? deskArt : null);
function setHover(h: any) {
  if ((h && hovered && h.kind === hovered.kind && h.id === hovered.id) || (!h && !hovered)) return;
  const old = meshFor(hovered); if (old) old.userData.ht = 0;
  hovered = h; const tip = $('#tip');
  screenMat.color.set(h && h.kind === 'laptop' ? 0xffffff : 0xcfc4b0); barMat.color.set(h && h.kind === 'insights' ? 0xfff2d6 : 0xffe2b0);
  if (!h) { tip.classList.remove('on'); renderer.domElement.style.cursor = ''; return; }
  renderer.domElement.style.cursor = 'pointer';
  const set = (a: string, b: string) => { tip.querySelector('.t').textContent = a; tip.querySelector('.a').textContent = b; };
  if (h.kind === 'laptop') set(t('Open catalogue'), '');
  else if (h.kind === 'insights') set(t('View insights'), t('The Almanac of {y}', { y: new Date().getFullYear() }));
  else if (h.kind === 'article' || h.kind === 'deskarticle') { const a = getArt(h.id); set(a ? a.title : '', a ? a.authors : ''); }
  else { const b = getBook(h.id); set(b ? (b.favorite ? '★ ' : '') + b.title : '', b ? b.author : ''); }
  const m = meshFor(h); if (m) m.userData.ht = 1;
  tip.classList.add('on');
}
function updateHover() {
  if (mode !== 'cursor' || !started || busy || modalOpen() || !mouseIn || (drag0 && drag0.moved)) { setHover(null); return; }
  ray.setFromCamera(mouse, camera); ray.far = 6;
  const targets = [...booksRoot.children.filter((m: any) => m.visible && !m.userData.dying), ...artRoot.children.filter(m => m.visible), ...deskBooks.children, ...(deskArt ? [deskArt] : []), ...laptopParts, insPlane];
  const hit = ray.intersectObjects(targets, false)[0];
  if (!hit) setHover(null);
  else { const u = hit.object.userData; if ((u.hit === 'laptop' || u.hit === 'deskbook' || u.hit === 'deskarticle') && hit.distance > 3.6) setHover(null); else setHover({ kind: u.hit, id: u.id }); }
  const tip = $('#tip'); tip.style.left = mx / S.font + 'px'; tip.style.top = my / S.font + 'px';
}

/* ---------------- tweens & grab ---------------- */
const tweens: any[] = [];
const tween = (dur: number, fn: (p: number) => void) => new Promise<void>(res => tweens.push({ t: 0, dur: dur / S.anim, fn, res }));
function lookQ(from: THREE.Vector3, at: THREE.Vector3) { return new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().lookAt(from, at, UP)); }
function tweenCam(pos: THREE.Vector3, q: THREE.Quaternion, dur: number) {
  const p0 = camera.position.clone(), q0 = camera.quaternion.clone();
  return tween(dur, p => { const k = ease(p); camera.position.lerpVectors(p0, pos, k); camera.quaternion.copy(q0).slerp(q, k); });
}
let grab: any = null;
const cloneMat = (m: THREE.Material) => { const c = m.clone(); c.transparent = true; return c; };
// a stand-in for the book while it is in hand: separate cover board on a hinge so it can swing open
function makeBookProxy(b: any) {
  const d = bookDims(b), g = new THREE.Group(), col = cloneMat(sideMat(b.color)), page = cloneMat(M.page);
  const spineM = cloneMat(std({ map: spineTex(b, d), roughness: .6 }));
  const ctex = b.cover ? new THREE.TextureLoader().load(b.cover) : tex(coverCanvas(b)); ctex.encoding = THREE.sRGBEncoding;
  const coverM = cloneMat(std({ map: ctex, roughness: .6 })), endM = cloneMat(std({ color: 0xd9c9a3, roughness: .9 }));
  box(g, page, d.t * .86, d.h * .965, d.d * .96, 0, 0, -d.d * .02);
  box(g, col, .004, d.h, d.d, -d.t / 2 + .002, 0, 0);
  const sp = new THREE.Mesh(UNIT, [col, col, col, col, spineM, col]); sp.scale.set(d.t, d.h, .004); sp.position.z = d.d / 2 - .002; g.add(sp);
  const piv = new THREE.Group(); piv.position.set(d.t / 2, 0, d.d / 2); g.add(piv);
  const cv = new THREE.Mesh(UNIT, [coverM, endM, col, col, col, col]); cv.scale.set(.004, d.h, d.d); cv.position.set(-.002, 0, -d.d / 2); piv.add(cv);
  return { g, piv, w: d.d, mats: [col, page, spineM, coverM, endM], ownTex: [ctex] };
}
function makeArticleProxy(a: any) {
  const g = new THREE.Group(), top = cloneMat(std({ map: articleTex(a), roughness: .9 })), p = cloneMat(paperMat);
  const m = new THREE.Mesh(UNIT, [p, p, top, p, p, p]); m.scale.set(.2, .002, .283); g.add(m);
  return { g, piv: null, w: 0, mats: [top, p], ownTex: [] };
}
function disposeProxy(px: any) { scene.remove(px.g); px.mats.forEach((m: any) => m.dispose()); px.ownTex.forEach((x: any) => x.dispose()); }
function setHome() { const u = grab.m.userData; grab.home = u.target.clone(); grab.hq = u.tq.clone(); grab.out = u.target.clone().addScaledVector(u.n, grab.kind === 'book' ? .24 : .16); }
function setTarget() {
  const q = camera.quaternion, f = new V3(0, 0, -1).applyQuaternion(q), r = new V3(1, 0, 0).applyQuaternion(q), up = new V3(0, 1, 0).applyQuaternion(q);
  grab.R = r; grab.tp = camera.position.clone().addScaledVector(f, grab.kind === 'book' ? .5 : .42).addScaledVector(up, -.01);
  const mtx = grab.kind === 'book' ? new THREE.Matrix4().makeBasis(f.clone().negate(), up, r.clone().negate()) : new THREE.Matrix4().makeBasis(r, f.clone().negate(), up.clone().negate());
  grab.tq = new THREE.Quaternion().setFromRotationMatrix(mtx);
}
// p 0→1: slide out of the shelf, fly to the reader, then swing the cover open
function applyGrab(p: number) {
  const px = grab.px, a = ease(clamp(p / .2, 0, 1)), b = ease(clamp((p - .18) / .55, 0, 1)), c = ease(clamp((p - .74) / .26, 0, 1));
  const pos = grab.home.clone().lerp(grab.out, a); if (b > 0) pos.lerp(grab.tp, b); pos.y += Math.sin(b * Math.PI) * .06;
  if (px.piv) { pos.addScaledVector(grab.R, -px.w / 2 * c); px.piv.rotation.y = -.86 * Math.PI * c; }
  px.g.position.copy(pos); px.g.quaternion.copy(grab.hq).slerp(grab.tq, b);
}
const itemOf = (kind: string, id: string): any => (kind === 'book' ? getBook(id) : getArt(id));
async function pickUp(kind: string, id: string) {
  const m = (kind === 'book' ? bookMeshes : artMeshes).get(id), it = itemOf(kind, id); if (!m || !it || busy) return;
  busy = true; setHover(null); m.userData.hover = 0;
  grab = { kind, id, m, px: kind === 'book' ? makeBookProxy(it) : makeArticleProxy(it) }; scene.add(grab.px.g);
  setHome(); setTarget(); applyGrab(0); m.visible = false;
  await tween(kind === 'book' ? 2.3 : 1.7, p => applyGrab(p));
  busy = false; openDetails(kind, id, true);
}
async function putBack() {
  const g = grab; if (!g) return; busy = true;
  const it = itemOf(g.kind, g.id), m = (g.kind === 'book' ? bookMeshes : artMeshes).get(g.id);
  if (!it || !m) {
    await tween(.9, p => { g.px.mats.forEach((x: any) => x.opacity = 1 - p); g.px.g.scale.setScalar(1 - p * .15); g.px.g.position.y -= .0015; });
    disposeProxy(g.px); grab = null; busy = false; return;
  }
  if (g.dirty) { disposeProxy(g.px); g.px = g.kind === 'book' ? makeBookProxy(it) : makeArticleProxy(it); scene.add(g.px.g); }
  setHome(); applyGrab(1);
  await tween(g.kind === 'book' ? 2.0 : 1.5, p => applyGrab(1 - p));
  disposeProxy(g.px); m.visible = true; m.userData.base.copy(m.userData.target); m.quaternion.copy(m.userData.tq); grab = null; busy = false;
}
async function sit() {
  busy = true; camCtl = false; setHover(null);
  await tweenCam(SEAT_EYE, lookQ(SEAT_EYE, SCREEN), 1.7);
  await tweenCam(CLOSE, lookQ(CLOSE, SCREEN), .95);
  busy = false; openLaptop();
}
let lapDirect = false;
function openQ() { $('#qList').hidden = false; $('#qBtn').setAttribute('aria-expanded', 'true'); }
function closeQ() { $('#qList').hidden = true; $('#qBtn').setAttribute('aria-expanded', 'false'); }
$('#qBtn').addEventListener('click', (e: any) => { e.stopPropagation(); if ($('#qList').hidden) openQ(); else closeQ(); });
document.addEventListener('mousedown', (e: any) => { if (!e.target.closest('#qmenu')) closeQ(); });
$('#qList').addEventListener('click', (e: any) => {
  const b = e.target.closest('[data-q]'); if (!b || busy || modalOpen()) return; closeQ();
  const q = b.dataset.q; setHover(null);
  if (q === 'ins') { openInsights(); return; }
  if (q === 'out') { signOut(); return; }
  lapDirect = true; openLaptop(); if (q === 'settings') openSettings(); else setTab(q);
});
async function standUp() {
  if (lapDirect && !$('#laptop').hidden && $('#details').hidden) { lapDirect = false; hideOv($('#laptop')); return; }
  if (busy || $('#laptop').hidden || !$('#details').hidden) return;
  hideOv($('#laptop')); busy = true;
  await tweenCam(SEAT_EYE, lookQ(SEAT_EYE, SCREEN), .85);
  await tweenCam(STAND, lookQ(STAND, new V3(0, EYE - .2, -4)), 1.5);
  const e = new THREE.Euler().setFromQuaternion(camera.quaternion, 'YXZ');
  Object.assign(player, { x: STAND.x, z: STAND.z, yaw: e.y, pitch: e.x, vx: 0, vz: 0 }); camCtl = true; busy = false;
}

/* ---------------- overlays ---------------- */
function showOv(el: any) { document.body.classList.add('modal'); closeQ(); el.hidden = false; requestAnimationFrame(() => requestAnimationFrame(() => el.classList.add('on'))); $('#mode').classList.add('dim'); }
function hideOv(el: any) {
  el.classList.remove('on');
  setTimeout(() => { if (!el.classList.contains('on')) { el.hidden = true; if (!modalOpen()) { $('#mode').classList.remove('dim'); document.body.classList.remove('modal'); } } }, 450);
}
for (const ov of $$('.ov')) {
  let downOnOv = false;
  ov.addEventListener('mousedown', (e: any) => downOnOv = e.target === ov);
  ov.addEventListener('click', (e: any) => { if (e.target === ov && downOnOv) { if (ov.id === 'details') closeDetails(); else if (ov.id === 'insights') closeInsights(); else standUp(); } });
}
function openInsights() { redrawInsights(); $('#insImg').src = insCanvas.toDataURL('image/png'); enterCursor(); showOv($('#insights')); }
function closeInsights() { hideOv($('#insights')); }
$('#insClose').addEventListener('click', closeInsights);

/* ---------------- details modal (books & articles) ---------------- */
let det: any = { id: null };
const starsHTML = (n: number) => `<span class="stars" aria-label="${n} / 5">${'★'.repeat(n)}<span class="o">${'☆'.repeat(5 - n)}</span></span>`;
function fmtDate(s: string) { if (!s) return ''; const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d).toLocaleDateString(locale(), { day: 'numeric', month: 'long', year: 'numeric' }); }
function fmtPrice(b: any) { if (b.price == null) return ''; try { return new Intl.NumberFormat(locale(), { style: 'currency', currency: b.currency || 'EUR' }).format(b.price); } catch { return `${b.price} ${b.currency}`; } }
const dd = (label: string, val: unknown) => `<div><dt>${esc(t(label))}</dt><dd>${val || '<span class="muted">—</span>'}</dd></div>`;
function openDetails(kind: string, id: string, fromGrab = false, isNew: any = null) { det = { kind, id, editing: !!isNew, fromGrab, confirm: false, isNew }; renderDetails(); enterCursor(); showOv($('#details')); $('#card').scrollTop = 0; }
function closeDetails() { if (!det.id || $('#details').hidden) return; const was = det; det = { id: null }; hideOv($('#details')); if (was.fromGrab) putBack(); }
const favBtn = (on: boolean) => `<button class="favb${on ? ' on' : ''}" data-x="fav" title="${esc(t(on ? 'Remove from favorites' : 'Mark as favorite'))}" aria-label="${esc(t(on ? 'Remove from favorites' : 'Mark as favorite'))}" aria-pressed="${on}">${ICON.star(on)}</button>`;
function quoteBlock(q: string) { return q ? `<div class="quote" role="figure" aria-label="${esc(t('Favorite quote'))}"><p>${esc(q)}</p></div>` : ''; }
function removeArea(it: any) {
  return det.confirm ? `<div class="confirm">${esc(t('Remove “{x}” for good?', { x: it.title }))} <button class="btn sm dangerSolid" data-x="rmyes">${esc(t('Remove'))}</button><button class="btn sm" data-x="rmno">${esc(t('Keep it'))}</button></div>`
    : `<button class="btn danger" data-x="remove">${esc(t(det.kind === 'book' ? 'Remove book' : 'Remove article'))}</button>`;
}
function renderDetails() {
  const card = $('#card'), isB = det.kind === 'book', it = det.isNew || itemOf(det.kind, det.id); if (!it) return;
  const close = `<button class="ic" data-x="close" aria-label="${esc(t('Close'))}" title="${esc(t('Close'))}">${ICON.x}</button>`;
  if (det.editing) {
    card.innerHTML = `<header class="dh"><div><div class="tline"><h2>${esc(t(det.isNew ? (isB ? 'New book' : 'New article') : 'Editing'))}</h2>${favBtn(it.favorite)}</div><p class="by">${esc(it.title)}</p></div><div class="acts">${close}</div></header>
      <form id="edForm">${isB ? formBook(it) : formArticle(it)}</form>
      <div class="foot">${det.isNew ? '<span></span>' : removeArea(it)}<div class="row2"><span class="err" id="edErr"></span><button class="btn" data-x="cancel">${esc(t('Cancel'))}</button><button class="btn solid" data-x="save">${esc(t('Save'))}</button></div></div>`;
    return;
  }
  const head = `<header class="dh"><div><div class="tline"><h2>${esc(it.title)}</h2>${favBtn(it.favorite)}</div><p class="by">${esc(isB ? it.author : it.authors) || `<span class="muted">${esc(t('Author unknown'))}</span>`}</p></div>
    <div class="acts"><button class="btn" data-x="edit">${esc(t('Edit'))}</button>${close}</div></header>`;
  const reading = `<section class="sec"><h3>${esc(t('Reading'))}</h3><dl class="f four">${dd('Status', esc(t(it.status)))}${dd('Rating', it.rating ? starsHTML(it.rating) : '')}${isB ? dd('Begun', fmtDate(it.begun)) + dd('Ended', fmtDate(it.ended)) : dd('Read on', fmtDate(it.read))}</dl></section>`;
  const refl = `<section class="sec"><h3>${esc(t('Notes & Reflections'))}</h3>${it.notes ? `<div class="notes">${esc(it.notes)}</div>` : (it.quote ? '' : `<p class="muted">${esc(t('Nothing written yet.'))}</p>`)}${quoteBlock(it.quote)}</section>`;
  if (isB) {
    const cat = getCat(it.categoryId);
    card.innerHTML = head + `<section class="sec"><h3>${esc(t('The Book'))}</h3><div class="bookg"><img class="cover" alt="" src="${esc(coverURL(it))}">
      <dl class="f">${dd('Title', esc(it.title))}${dd('Author', esc(it.author))}${dd('ISBN', esc(it.isbn))}${dd('Genre', esc(it.genre))}${dd('Shelf', esc(cat ? cat.name : ''))}${dd('Publisher', esc(it.publisher))}
      ${dd('Published', esc(it.year ?? ''))}${dd('Language', esc(it.language))}${dd('Pages', it.pages ? esc(it.pages) : `<span class="muted">${esc(t('not recorded · shelved as 200'))}</span>`)}</dl></div></section>
      <section class="sec"><h3>${esc(t('Details'))}</h3>${it.description ? `<p class="desc">${esc(it.description)}</p>` : `<p class="desc muted">${esc(t('No description yet.'))}</p>`}</section>
      <section class="sec"><h3>${esc(t('Acquisition'))}</h3><dl class="f">${dd('Ownership', esc(t(it.ownership)))}${dd('Price', esc(fmtPrice(it)))}${dd('Purchase / borrow date', fmtDate(it.acquired))}</dl></section>
      ${reading}${refl}<div class="foot"><span></span><span class="small">${esc(cat ? cat.name : '')} · ${esc(t('shelf position {n}', { n: it.order }))}</span></div>`;
  } else {
    card.innerHTML = head + `<section class="sec"><h3>${esc(t('The Article'))}</h3><dl class="f">${dd('Publication', esc(it.publication))}${dd('Year', esc(it.year ?? ''))}${dd('Pages', esc(it.pages ?? ''))}
      ${dd('Link', it.url ? `<a class="lnk" href="${esc(it.url)}" target="_blank" rel="noopener">${esc(it.url.replace(/^https:\/\//, '').slice(0, 60))}</a>` : '')}</dl></section>
      <section class="sec"><h3>${esc(t('Summary'))}</h3>${it.summary ? `<p class="desc">${esc(it.summary)}</p>` : `<p class="desc muted">${esc(t('No summary yet.'))}</p>`}</section>
      ${reading}${refl}`;
  }
}
const optionList = (arr: string[], sel: string) => arr.map(v => `<option value="${esc(v)}"${v === sel ? ' selected' : ''}>${esc(t(v))}</option>`).join('');
const starPick = (f: string, v: number) => `<div class="stars" data-f="${f}" data-v="${v}">${[1, 2, 3, 4, 5].map(i => `<button type="button" data-i="${i}" class="${i <= v ? 'on' : ''}" aria-label="${i}">★</button>`).join('')}</div>`;
const L = (label: string, inner: string, cls = '') => `<label class="fl ${cls}"><span>${esc(t(label))}</span>${inner}</label>`;
const I = (name: string, val: unknown, type = 'text', extra = '') => `<input class="in" name="${name}" type="${type}" value="${esc(val ?? '')}" ${extra}>`;
function formBook(b: any) {
  const catOpts = state.categories.map(c => `<option value="${esc(c.id)}"${c.id === b.categoryId ? ' selected' : ''}>${esc(c.name)}</option>`).join('');
  const cover = b.cover || '', isData = cover.startsWith('data:'), isCached = cover.startsWith('/api/');
  return `<section class="sec"><h3>${esc(t('The Book'))}</h3><div class="fg">
    <div class="isbnBox"><div class="row2 wrap">${L('ISBN', I('isbn', b.isbn, 'text', 'inputmode="numeric" placeholder="978…" style="max-width:240px"'))}
      <button type="button" class="btn sm" data-x="isbnLookup" style="align-self:flex-end">${esc(t('Look up'))}</button>
      <label class="btn sm" style="align-self:flex-end">${esc(t('Scan barcode'))}<input type="file" accept="image/*" capture="environment" class="isbnFile" hidden></label></div>
      <span class="small isbnMsg">${esc(t('Type an ISBN, or scan a photo of the barcode, to fill in the details.'))}</span></div>
    <div class="coverEd"><img alt="" class="cvPrev" src="${esc(coverURL(b))}"><div class="fg" style="grid-template-columns:minmax(0,1fr)">
      <input type="hidden" name="cover" value="${esc(cover)}">
      ${L('Cover image URL', `<input class="in cvUrl" type="url" placeholder="${isData ? esc(t('Uploaded image')) : isCached ? esc(t('Cover from Open Library')) : 'https://…'}" value="${isData || isCached ? '' : esc(cover)}">`)}
      <div class="row2 wrap"><label class="btn sm">${esc(t('Upload image'))}<input type="file" accept="image/*" class="cvFile" hidden></label><button type="button" class="btn sm" data-x="cvClear">${esc(t('Use generated cover'))}</button></div>
      <span class="small">${esc(t('Uploaded images are stored with the book. Pictures from other websites may not display inside this page.'))}</span></div></div>
    ${L('Title', I('title', b.title, 'text', 'required'), 'wide')}${L('Author', I('author', b.author))}${L('Shelf', `<select class="in" name="categoryId">${catOpts}</select>`)}
    ${L('Genre', I('genre', b.genre))}${L('Publisher', I('publisher', b.publisher))}${L('Publication year', I('year', b.year, 'number', 'step="1"'))}
    ${L('Language', I('language', b.language))}${L('Page count', I('pages', b.pages, 'number', 'min="1" step="1" placeholder="200"'))}
    ${L('Spine colour', `<div class="row2"><input class="in" type="color" name="color" value="${esc(b.color)}"><button type="button" class="btn sm" data-x="shuffle">${esc(t('Shuffle'))}</button></div>`)}
  </div></section>
  <section class="sec"><h3>${esc(t('Details'))}</h3><div class="fg">${L('Description', `<textarea class="in" name="description">${esc(b.description)}</textarea>`, 'wide')}</div></section>
  <section class="sec"><h3>${esc(t('Acquisition'))}</h3><div class="fg">${L('Ownership', `<select class="in" name="ownership">${optionList(OWN, b.ownership)}</select>`)}
    ${L('Price', `<div class="row2">${I('price', b.price, 'number', 'step="0.01" min="0"')}<input class="in" name="currency" value="${esc(b.currency)}" maxlength="4" style="max-width:76px" placeholder="EUR"></div>`)}
    ${L('Purchase / borrow date', I('acquired', b.acquired, 'date'))}</div></section>
  <section class="sec"><h3>${esc(t('Reading'))}</h3><div class="fg">${L('Status', `<select class="in" name="status">${optionList(STAT, b.status)}</select>`)}
    <div class="fl"><span>${esc(t('Rating'))}</span>${starPick('rating', b.rating)}</div><div class="pair">${L('Begun', I('begun', b.begun, 'date'))}${L('Ended', I('ended', b.ended, 'date'))}</div></div></section>
  <section class="sec"><h3>${esc(t('Notes & Reflections'))}</h3><div class="fg">${L('Notes', `<textarea class="in tall" name="notes">${esc(b.notes)}</textarea>`, 'wide')}${L('Favorite quote (optional)', `<textarea class="in" name="quote">${esc(b.quote)}</textarea>`, 'wide')}</div></section>`;
}
function formArticle(a: any) {
  return `<section class="sec"><h3>${esc(t('The Article'))}</h3><div class="fg">
    ${L('Title', I('title', a.title, 'text', 'required'), 'wide')}${L('Authors', I('authors', a.authors))}${L('Publication', I('publication', a.publication))}
    ${L('Year', I('year', a.year, 'number', 'step="1"'))}${L('Pages', I('pages', a.pages, 'number', 'min="1"'))}${L('Link', I('url', a.url, 'url', 'placeholder="https://…"'))}
    ${L('Colour', `<div class="row2"><input class="in" type="color" name="color" value="${esc(a.color)}"><button type="button" class="btn sm" data-x="shuffle">${esc(t('Shuffle'))}</button></div>`)}</div></section>
  <section class="sec"><h3>${esc(t('Summary'))}</h3><div class="fg">${L('Summary', `<textarea class="in" name="summary">${esc(a.summary)}</textarea>`, 'wide')}</div></section>
  <section class="sec"><h3>${esc(t('Reading'))}</h3><div class="fg">${L('Status', `<select class="in" name="status">${optionList(STAT, a.status)}</select>`)}
    <div class="fl"><span>${esc(t('Rating'))}</span>${starPick('rating', a.rating)}</div>${L('Read on', I('read', a.read, 'date'))}</div></section>
  <section class="sec"><h3>${esc(t('Notes & Reflections'))}</h3><div class="fg">${L('Notes', `<textarea class="in tall" name="notes">${esc(a.notes)}</textarea>`, 'wide')}${L('Favorite quote (optional)', `<textarea class="in" name="quote">${esc(a.quote)}</textarea>`, 'wide')}</div></section>`;
}
function readForm(root: any) {
  const v: any = {}; root.querySelectorAll('[name]').forEach((el: any) => v[el.name] = el.value);
  root.querySelectorAll('.stars[data-f]').forEach((s: any) => v[s.dataset.f] = +s.dataset.v || 0);
  return v;
}
const bookFromForm = (v: any, base: any) => normBook({ ...base, ...v, favorite: base.favorite }, null, t);
const randomColor = () => PALETTE[Math.floor(Math.random() * PALETTE.length)];
document.addEventListener('click', (e: any) => {
  const sb = e.target.closest('.stars[data-f] button');
  if (sb) { const s = sb.parentElement, i = +sb.dataset.i, v = +s.dataset.v === i ? 0 : i; s.dataset.v = v; s.querySelectorAll('button').forEach((x: any) => x.classList.toggle('on', +x.dataset.i <= v)); return; }
  const sh = e.target.closest('[data-x=shuffle]');
  if (sh) { const inp = sh.parentElement.querySelector('input[type=color]'); let c: string; do c = randomColor(); while (c === inp.value); inp.value = c; refreshPreview(sh.closest('form')); return; }
  const cc = e.target.closest('[data-x=cvClear]');
  if (cc) { const f = cc.closest('form'); f.querySelector('[name=cover]').value = ''; f.querySelector('.cvUrl').value = ''; f.querySelector('.cvUrl').placeholder = 'https://…'; refreshPreview(f); return; }
  const il = e.target.closest('[data-x=isbnLookup]');
  if (il) { const f = il.closest('form'); lookupISBN(f, f.querySelector('[name=isbn]').value, () => refreshPreview(f)); }
});
let previewTimer: any;
function refreshPreview(f: any) {
  if (!f || !f.querySelector('.cvPrev')) return; const v = readForm(f), img = f.querySelector('.cvPrev');
  delete img.dataset.fb;
  img.src = v.cover || coverCanvas({ title: v.title || 'Untitled', author: v.author, color: v.color }).toDataURL('image/jpeg', .85);
}
document.addEventListener('input', (e: any) => {
  const f = e.target.closest('form'); if (!f || !f.querySelector('.cvPrev')) return;
  if (e.target.classList.contains('cvUrl')) f.querySelector('[name=cover]').value = /^https:\/\//.test(e.target.value.trim()) ? e.target.value.trim() : '';
  if (/^(title|author|color)$/.test(e.target.name) || e.target.classList.contains('cvUrl')) { clearTimeout(previewTimer); previewTimer = setTimeout(() => refreshPreview(f), 250); }
});
// a cover link that fails to load falls back to the generated cover
document.addEventListener('error', (e: any) => {
  const tg = e.target;
  if (tg && tg.tagName === 'IMG' && (tg.classList.contains('cover') || tg.classList.contains('cvPrev')) && !tg.dataset.fb) {
    tg.dataset.fb = 1; const b = det.kind === 'book' && (det.isNew || getBook(det.id));
    tg.src = coverCanvas(b || { title: 'Untitled', author: '', color: PALETTE[0] }).toDataURL('image/jpeg', .85);
  }
}, true);
document.addEventListener('change', (e: any) => {
  if (e.target.classList.contains('cvFile')) {
    const file = e.target.files[0], f = e.target.closest('form'); if (!file) return;
    const img = new Image();
    img.onload = () => {
      // stored inside the record, so keep it small: at most 420px wide
      const s = Math.min(1, 420 / img.width), [c, g] = cvs(Math.round(img.width * s), Math.round(img.height * s)); g.drawImage(img, 0, 0, c.width, c.height);
      f.querySelector('[name=cover]').value = c.toDataURL('image/jpeg', .82); f.querySelector('.cvUrl').value = ''; f.querySelector('.cvUrl').placeholder = t('Uploaded image'); refreshPreview(f); URL.revokeObjectURL(img.src);
    };
    img.onerror = () => toast(t('That file could not be read as an image.')); img.src = URL.createObjectURL(file);
  }
  if (e.target.classList.contains('isbnFile')) { const file = e.target.files[0], f = e.target.closest('form'); if (file) scanISBN(f, file, () => refreshPreview(f)); e.target.value = ''; }
});
$('#details').addEventListener('click', (e: any) => {
  const x = e.target.closest('[data-x]'); if (!x) return; const isB = det.kind === 'book', it = det.isNew || itemOf(det.kind, det.id); if (!it) return;
  switch (x.dataset.x) {
    case 'close': closeDetails(); break;
    case 'fav': {
      it.favorite = !it.favorite; x.classList.toggle('on', it.favorite); x.innerHTML = ICON.star(it.favorite); x.setAttribute('aria-pressed', it.favorite);
      x.title = t(it.favorite ? 'Remove from favorites' : 'Mark as favorite');
      if (!det.isNew) { if (grab && grab.id === it.id) grab.dirty = true; commit(); toast(t(it.favorite ? 'Added to favorites.' : 'Removed from favorites.')); }
      break;
    }
    case 'edit': det.editing = true; det.confirm = false; renderDetails(); $('#card').scrollTop = 0; break;
    case 'cancel': if (det.isNew) { closeDetails(); break; } det.editing = false; det.confirm = false; renderDetails(); break;
    case 'save': {
      const v = readForm($('#edForm')); if (!(v.title || '').trim()) { $('#edErr').textContent = t('A title is needed.'); return; }
      if (isB && det.isNew) {
        const nb = bookFromForm(v, it); nb.order = booksOf(nb.categoryId).length + 1; state.books.push(nb);
        det = { kind: 'book', id: nb.id, editing: false, fromGrab: false }; commit(); renderDetails(); toast(t('“{x}” has been shelved in {c}.', { x: nb.title, c: getCat(nb.categoryId).name }));
      } else if (isB) {
        const nb = bookFromForm(v, it), moved = nb.categoryId !== it.categoryId, oldCat = it.categoryId;
        Object.assign(it, nb); if (moved) { it.order = booksOf(it.categoryId).filter(b => b.id !== it.id).length + 1; renumber(oldCat); }
        if (grab && grab.id === it.id) grab.dirty = true; det.editing = false; commit(); renderDetails(); toast(moved ? t('Moved to {x}.', { x: getCat(it.categoryId).name }) : t('Changes saved.'));
      } else {
        const na = normArticle({ ...it, ...v, favorite: it.favorite });
        if (det.isNew) { na.order = state.articles.length + 1; state.articles.push(na); det = { kind: 'article', id: na.id, editing: false, fromGrab: false }; commit(); renderDetails(); toast(t('“{x}” is now in the showcase.', { x: na.title })); }
        else { Object.assign(it, na); if (grab && grab.id === it.id) grab.dirty = true; det.editing = false; commit(); renderDetails(); toast(t('Changes saved.')); }
      }
      break;
    }
    case 'remove': det.confirm = true; renderDetails(); break;
    case 'rmno': det.confirm = false; renderDetails(); break;
    case 'rmyes': {
      const ttl = it.title;
      if (isB) { const cid = it.categoryId; state.books = state.books.filter(b => b.id !== it.id); renumber(cid); }
      else { state.articles = state.articles.filter(a => a.id !== it.id); state.articles.sort((a, b) => a.order - b.order).forEach((a, i) => a.order = i + 1); }
      commit(); closeDetails(); toast(t('“{x}” has been removed.', { x: ttl })); break;
    }
  }
});

/* ---------------- laptop ---------------- */
let tab = 'cat', settingsOpen = false;
const view: Record<string, { sort: string; dir: number; page: number }> = { cat: { sort: 'title', dir: 1, page: 1 }, fav: { sort: 'title', dir: 1, page: 1 }, art: { sort: 'title', dir: 1, page: 1 } };
const PER = 15;
function openLaptop() { enterCursor(); showOv($('#laptop')); settingsOpen = false; $('#mainHead').hidden = false; $('#setHead').hidden = true; setTab(tab === 'fav' && !state.books.some(b => b.favorite) ? 'cat' : tab); }
$$('.lapClose').forEach(b => b.addEventListener('click', standUp));
$$('.tabs button').forEach(bt => bt.addEventListener('click', () => setTab(bt.dataset.tab)));
function setTab(tb: string) {
  tab = tb; settingsOpen = false; updateFavTab();
  $$('.tabs button').forEach(b => b.setAttribute('aria-selected', b.dataset.tab === tb)); $$('.pane').forEach(p => p.hidden = p.id !== 'pane-' + tb); renderPane(tb);
}
function updateFavTab() { const has = state.books.some(b => b.favorite); $('[data-tab=fav]').hidden = !has; if (!has && tab === 'fav' && !settingsOpen) setTab('cat'); }
function renderPane(tb: string) { if (tb === 'cat') renderBookTable('cat'); if (tb === 'fav') renderBookTable('fav'); if (tb === 'art') renderArtTable(); if (tb === 'shelves') renderShelves(); if (tb === 'settings') renderSettings(); }
$('#gearBtn').addEventListener('click', openSettings);
$('#setBack').addEventListener('click', closeSettings);
function openSettings() { settingsOpen = true; $('#mainHead').hidden = true; $('#setHead').hidden = false; $$('.pane').forEach(p => p.hidden = p.id !== 'pane-settings'); renderSettings(); }
function closeSettings() { settingsOpen = false; $('#mainHead').hidden = false; $('#setHead').hidden = true; setTab(tab); }
function pagerHTML(total: number, page: number, key: string) {
  const pages = Math.max(1, Math.ceil(total / PER)); if (total <= PER) return '';
  let btns = ''; for (let i = 1; i <= pages; i++) btns += `<button data-pg="${i}" data-k="${key}"${i === page ? ' aria-current="page"' : ''}>${i}</button>`;
  return `<div class="pager"><span class="small">${esc(t('Showing {a}–{b} of {n}', { a: (page - 1) * PER + 1, b: Math.min(total, page * PER), n: total }))}</span>
    <div class="pages"><button data-pg="${page - 1}" data-k="${key}" ${page <= 1 ? 'disabled' : ''} aria-label="${esc(t('Previous page'))}">‹</button>${btns}<button data-pg="${page + 1}" data-k="${key}" ${page >= pages ? 'disabled' : ''} aria-label="${esc(t('Next page'))}">›</button></div></div>`;
}
function th(key: string, label: string, v: any, cls = '') { return `<th data-s="${key}" class="${cls}" aria-sort="${v.sort === key ? (v.dir > 0 ? 'ascending' : 'descending') : 'none'}">${esc(t(label))}${v.sort === key ? `<span class="ar">${v.dir > 0 ? '↑' : '↓'}</span>` : ''}</th>`; }
const chip = (s: string) => `<span class="chip ${esc(s.split(' ')[0])}">${esc(t(s))}</span>`;
function renderCatFilters() {
  const fc = $('#fCat'), cur = fc.value; fc.innerHTML = `<option value="">${esc(t('All shelves'))}</option>` + state.categories.map(c => `<option value="${esc(c.id)}">${esc(c.name)}</option>`).join(''); fc.value = state.categories.some(c => c.id === cur) ? cur : '';
  for (const sel of [$('#fStat'), $('#aStat')]) { const cv = sel.value; sel.innerHTML = `<option value="">${esc(t('Any status'))}</option>` + optionList(STAT, ''); sel.value = cv; }
}
function renderBookTable(kind: string) {
  const v = view[kind]; let rows;
  if (kind === 'cat') {
    renderCatFilters(); const q = $('#q').value.trim().toLowerCase(), fc = $('#fCat').value, fs = $('#fStat').value;
    rows = state.books.filter(b => (!fc || b.categoryId === fc) && (!fs || b.status === fs) && (!q || [b.title, b.author, b.genre, b.publisher, b.notes, b.isbn].some(f => String(f || '').toLowerCase().includes(q))));
  } else rows = state.books.filter(b => b.favorite);
  rows.sort(cmpBy(v.sort, v.dir));
  const pages = Math.max(1, Math.ceil(rows.length / PER)); v.page = clamp(v.page, 1, pages);
  const slice = rows.slice((v.page - 1) * PER, v.page * PER);
  $(kind === 'cat' ? '#catCount' : '#favCount').textContent = kind === 'cat' ? t('{n} of {m} volumes', { n: rows.length, m: state.books.length }) : t('{n} favorite volumes', { n: rows.length });
  $(kind === 'cat' ? '#catTable' : '#favTable').innerHTML = `<table class="cat" data-k="${kind}"><thead><tr>${th('title', 'Title', v)}${th('author', 'Author', v)}${th('category', 'Shelf', v)}${th('status', 'Status', v)}${th('rating', 'Rating', v)}${th('pages', 'Pages', v, 'num')}${th('year', 'Year', v, 'num')}</tr></thead><tbody>
    ${slice.length ? slice.map(b => {
      const c = getCat(b.categoryId);
      return `<tr data-id="${esc(b.id)}" data-kind="book"><td><div class="row2"><span class="sw" style="background:${esc(b.color)}"></span><span class="tt">${esc(b.title)}</span>${b.favorite ? '<span class="fs" aria-label="favorite">★</span>' : ''}</div></td><td class="au">${esc(b.author)}</td><td>${esc(c ? c.name : '')}</td>
        <td>${chip(b.status)}</td><td>${b.rating ? starsHTML(b.rating) : ''}</td><td class="num">${b.pages ?? '<span class="muted">—</span>'}</td><td class="num">${esc(b.year ?? '')}</td></tr>`;
    }).join('')
      : `<tr><td colspan="7" class="empty">${esc(t(state.books.length ? 'No books match. Try a shorter search or clear the filters.' : 'The library is empty. Add your first book in “Add Book”.'))}</td></tr>`}</tbody></table>${pagerHTML(rows.length, v.page, kind)}`;
}
function renderArtTable() {
  renderCatFilters(); const v = view.art, q = $('#aq').value.trim().toLowerCase(), fs = $('#aStat').value;
  const rows = state.articles.filter(a => (!fs || a.status === fs) && (!q || [a.title, a.authors, a.publication, a.notes, a.summary].some(f => String(f || '').toLowerCase().includes(q)))).sort(cmpBy(v.sort, v.dir));
  const pages = Math.max(1, Math.ceil(rows.length / PER)); v.page = clamp(v.page, 1, pages); const slice = rows.slice((v.page - 1) * PER, v.page * PER);
  $('#artCount').textContent = t('{n} of {m} articles', { n: rows.length, m: state.articles.length });
  $('#artTable').innerHTML = `<table class="cat" data-k="art"><thead><tr>${th('title', 'Title', v)}${th('authors', 'Authors', v)}${th('publication', 'Publication', v)}${th('status', 'Status', v)}${th('rating', 'Rating', v)}${th('year', 'Year', v, 'num')}</tr></thead><tbody>
    ${slice.length ? slice.map(a => `<tr data-id="${esc(a.id)}" data-kind="article"><td><div class="row2"><span class="sw" style="background:${esc(a.color)}"></span><span class="tt">${esc(a.title)}</span>${a.favorite ? '<span class="fs">★</span>' : ''}</div></td>
      <td class="au">${esc(a.authors)}</td><td>${esc(a.publication)}</td><td>${chip(a.status)}</td><td>${a.rating ? starsHTML(a.rating) : ''}</td><td class="num">${esc(a.year ?? '')}</td></tr>`).join('')
      : `<tr><td colspan="6" class="empty">${esc(t(state.articles.length ? 'No articles match.' : 'No articles yet. Add one and it will appear in the showcase.'))}</td></tr>`}</tbody></table>${pagerHTML(rows.length, v.page, 'art')}`;
}
$('#laptop').addEventListener('click', (e: any) => {
  const thEl = e.target.closest('table.cat th');
  if (thEl) { const k = thEl.closest('table').dataset.k, v = view[k]; if (v.sort === thEl.dataset.s) v.dir *= -1; else { v.sort = thEl.dataset.s; v.dir = 1; } v.page = 1; renderPane(k); return; }
  const pg = e.target.closest('[data-pg]'); if (pg && !pg.disabled) { view[pg.dataset.k].page = +pg.dataset.pg; renderPane(pg.dataset.k); return; }
  const tr = e.target.closest('tr[data-id]'); if (tr) openDetails(tr.dataset.kind, tr.dataset.id);
});
$('#q').addEventListener('input', () => { view.cat.page = 1; renderBookTable('cat'); });
$('#fCat').addEventListener('change', () => { view.cat.page = 1; renderBookTable('cat'); });
$('#fStat').addEventListener('change', () => { view.cat.page = 1; renderBookTable('cat'); });
$('#aq').addEventListener('input', () => { view.art.page = 1; renderArtTable(); });
$('#aStat').addEventListener('change', () => { view.art.page = 1; renderArtTable(); });
$('#addArt').addEventListener('click', () => openDetails('article', 'new', false, normArticle({ title: '', color: randomColor(), status: 'Unread' })));

function blankBook() {
  const fc = $('#fCat').value;
  return normBook({ id: uid(), categoryId: (getCat(fc) || state.categories[0] || ({} as any)).id, color: randomColor(), title: '', language: 'English', currency: 'EUR', ownership: 'Owned', status: 'Unread' }, null, t);
}
$('#addBook').addEventListener('click', () => {
  if (!state.categories.length) { toast(t('Add a shelf in “Shelves” first — every book needs a bookcase.')); return; }
  openDetails('book', 'new', false, blankBook());
});

/* shelves */
const sh = { open: new Set<string>(), renaming: null as string, deleting: null as string };
let drag: any = null;
const SORT_OPTS = () => [['title', 'Title'], ['author', 'Author'], ['year', 'Publication year'], ['pages', 'Page count'], ['color', 'Colour']].map(([v, l]) => `<option value="${v}">${esc(t(l))}</option>`).join('');
const DIR_OPTS = () => `<option value="1">${esc(t('Ascending'))}</option><option value="-1">${esc(t('Descending'))}</option>`;
function renderShelves() {
  const info = layout ? layout.catInfo : new Map();
  $('#pane-shelves').innerHTML = `<div class="tool">
      <label class="fl grow"><span>${esc(t('New shelf'))}</span><input class="in" id="newCat" placeholder="${esc(t('e.g. Theology'))}" maxlength="60"></label><button class="btn solid" id="addCat">${esc(t('Add shelf'))}</button>
      <label class="fl"><span>${esc(t('Sort every shelf by'))}</span><select class="in" id="sortAllKey">${SORT_OPTS()}</select></label>
      <label class="fl" style="min-width:130px"><span>${esc(t('Order'))}</span><select class="in" id="sortAllDir">${DIR_OPTS()}</select></label><button class="btn" id="sortAll">${esc(t('Sort all'))}</button></div>
    <p class="small" style="margin:0 0 10px">${esc(t('Drag shelves to change their order along the corridor. Open a shelf to reorder its books, or drag a book onto another shelf to move it there (its genre follows the shelf).'))}</p>
    <ol class="cl" id="cl">${state.categories.map(c => {
      const I2 = info.get(c.id), n = booksOf(c.id).length, open = sh.open.has(c.id);
      const where = I2 ? `${n === 1 ? t('1 volume') : t('{n} volumes', { n })} · ${I2.nSec === 1 ? t('1 section') : t('{n} sections', { n: I2.nSec })}${I2.overflow ? ' · ' + t('front wall is full, placed on a side wall') : ''}` : '';
      let extra = '';
      if (sh.deleting === c.id) {
        const others = state.categories.filter(o => o.id !== c.id);
        extra = `<div class="panel"><span>${esc(n ? t('What should happen to its {n} books?', { n }) : t('Delete this empty shelf?'))}</span>
          ${n && others.length ? `<select class="in" id="delTo" style="max-width:280px">${others.map(o => `<option value="${esc(o.id)}">${esc(t('Move them to {x}', { x: o.name }))}</option>`).join('')}<option value="__del">${esc(t('Remove them from the library'))}</option></select>` : n ? `<em>${esc(t('Its books will be removed from the library.'))}</em>` : ''}
          <button class="btn sm dangerSolid" data-a="delYes">${esc(t('Delete shelf'))}</button><button class="btn sm" data-a="delNo">${esc(t('Cancel'))}</button></div>`;
      }
      const title = sh.renaming === c.id ? `<input class="in cn-in" id="renIn" value="${esc(c.name)}" maxlength="60" aria-label="${esc(t('Shelf name'))}">`
        : `<span class="cn">${esc(c.name)}</span><button class="ic sm" data-a="rename" title="${esc(t('Rename shelf'))}" aria-label="${esc(t('Rename shelf'))}">${ICON.pen}</button>`;
      const books = open ? `<div class="cb"><div class="row2 wrap"><span class="small">${esc(t('Sort this shelf by'))}</span><select class="in" data-sk style="max-width:190px">${SORT_OPTS()}</select><select class="in" data-sd style="max-width:150px">${DIR_OPTS()}</select><button class="btn sm" data-a="sortOne">${esc(t('Sort'))}</button></div>
        <ol class="bl" data-cid="${esc(c.id)}">${booksOf(c.id).map(b => `<li class="bi" draggable="true" data-bid="${esc(b.id)}"><span class="grip">⋮⋮</span><span class="sw" style="background:${esc(b.color)}"></span><span>${esc(b.title)}</span><em>${esc(b.author)}</em></li>`).join('') || `<li class="small">${esc(t('No books on this shelf yet.'))}</li>`}</ol></div>` : '';
      return `<li class="ci${open ? ' open' : ''}" draggable="${sh.renaming === c.id ? 'false' : 'true'}" data-cid="${esc(c.id)}"><div class="cr"><span class="grip" title="${esc(t('Drag to reorder'))}">⋮⋮</span>
        <button class="ic sm" data-a="toggle" aria-expanded="${open}" title="${esc(t(open ? 'Collapse' : 'Expand'))}" aria-label="${esc(t(open ? 'Collapse' : 'Expand'))}">${ICON.chev}</button>${title}<span class="cc">${where}</span>
        <select class="in wallSel" data-a="wall" aria-label="${esc(t('Wall'))}">${WALLS.map(w => `<option value="${w}"${c.wall === w ? ' selected' : ''}>${esc(t({ auto: 'Automatic', left: 'Left wall', right: 'Right wall', front: 'Front wall' }[w]))}</option>`).join('')}</select>
        <button class="ic sm" data-a="del" title="${esc(t('Delete shelf'))}" aria-label="${esc(t('Delete shelf'))}" style="color:var(--ox)">${ICON.trash}</button></div>${extra}${books}</li>`;
    }).join('')}</ol>`;
  const ri = $('#renIn');
  if (ri) {
    ri.focus(); ri.select();
    const save = () => { const nm = ri.value.trim(), c = getCat(sh.renaming); sh.renaming = null; if (nm && c && nm !== c.name) { c.name = nm; commit(); } else renderShelves(); };
    ri.onkeydown = (e: any) => { if (e.key === 'Enter') save(); if (e.key === 'Escape') { e.stopPropagation(); sh.renaming = null; renderShelves(); } };
    ri.onblur = () => { if (sh.renaming) save(); };
  }
  $('#newCat').onkeydown = (e: any) => { if (e.key === 'Enter') $('#addCat').click(); };
  $('#addCat').onclick = () => {
    const nm = $('#newCat').value.trim(); if (!nm) return;
    if (state.categories.some(c => c.name.toLowerCase() === nm.toLowerCase())) { toast(t('A shelf with that name already exists.')); return; }
    state.categories.push({ id: 'c' + uid(), name: nm, wall: 'auto' }); commit(); toast(t('A new bookcase for {x}.', { x: nm }));
  };
  $('#sortAll').onclick = () => {
    const k = $('#sortAllKey').value, dir = +$('#sortAllDir').value;
    state.categories.forEach(c => booksOf(c.id).sort(cmpBy(k, dir)).forEach((b, i) => b.order = i + 1)); commit(); toast(t('Every shelf has been re-sorted.'));
  };
}
$('#pane-shelves').addEventListener('change', (e: any) => {
  if (e.target.dataset.a !== 'wall') return;
  const c = getCat(e.target.closest('.ci').dataset.cid); c.wall = e.target.value; commit();
  const I2 = layout.catInfo.get(c.id); if (c.wall === 'front' && I2 && I2.overflow) toast(t('The front wall has room for two sections beside the window; this shelf stays on a side wall.'));
});
$('#pane-shelves').addEventListener('click', (e: any) => {
  const a = e.target.closest('[data-a]'); if (!a || a.tagName === 'SELECT') return; const li = a.closest('.ci'), cid = li && li.dataset.cid, c = getCat(cid);
  switch (a.dataset.a) {
    case 'toggle': if (sh.open.has(cid)) sh.open.delete(cid); else sh.open.add(cid); renderShelves(); break;
    case 'rename': sh.renaming = cid; sh.deleting = null; renderShelves(); break;
    case 'del': if (state.categories.length < 2 && booksOf(cid).length) { toast(t('The last shelf cannot be deleted while it holds books.')); return; } sh.deleting = cid; sh.renaming = null; renderShelves(); break;
    case 'delNo': sh.deleting = null; renderShelves(); break;
    case 'delYes': {
      const to = $('#delTo') ? $('#delTo').value : '__del';
      if (to === '__del') state.books = state.books.filter(b => b.categoryId !== cid);
      else { let o = booksOf(to).length; const tc = getCat(to); booksOf(cid).forEach(b => { b.categoryId = to; b.order = ++o; b.genre = tc.name; }); }
      state.categories = state.categories.filter(x => x.id !== cid); sh.deleting = null; commit(); toast(t('{x} has been taken down.', { x: c.name })); break;
    }
    case 'sortOne': { const k = li.querySelector('[data-sk]').value, dir = +li.querySelector('[data-sd]').value; booksOf(cid).sort(cmpBy(k, dir)).forEach((b, i) => b.order = i + 1); commit(); break; }
  }
});
const clearDrop = () => $$('.db,.da,.din').forEach(x => x.classList.remove('db', 'da', 'din'));
$('#pane-shelves').addEventListener('dragstart', (e: any) => {
  if (e.target.closest('input,select,button')) return;
  const bi = e.target.closest('.bi'), ci = e.target.closest('.ci');
  if (bi) drag = { kind: 'book', id: bi.dataset.bid, el: bi, cid: ci.dataset.cid }; else if (ci) drag = { kind: 'cat', id: ci.dataset.cid, el: ci }; else return;
  e.dataTransfer.effectAllowed = 'move'; try { e.dataTransfer.setData('text/plain', drag.id); } catch { /* some browsers refuse */ }
  setTimeout(() => drag && drag.el.classList.add('dragging'), 0);
});
function dropTarget(e: any) {
  if (!drag) return null;
  if (drag.kind === 'cat') { const el = e.target.closest('.ci'); if (!el || el === drag.el) return null; const r = el.querySelector('.cr').getBoundingClientRect(); return { el, after: e.clientY > r.top + r.height / 2 }; }
  const bi = e.target.closest('.bi');
  if (bi && bi !== drag.el) { const r = bi.getBoundingClientRect(); return { el: bi, after: e.clientY > r.top + r.height / 2, cid: bi.closest('.ci').dataset.cid }; }
  const ci = e.target.closest('.ci'); if (ci && (ci.dataset.cid !== drag.cid)) return { el: ci, into: true, cid: ci.dataset.cid };
  return null;
}
$('#pane-shelves').addEventListener('dragover', (e: any) => { const tg: any = dropTarget(e); clearDrop(); if (!tg) return; e.preventDefault(); tg.el.classList.add(tg.into ? 'din' : tg.after ? 'da' : 'db'); });
$('#pane-shelves').addEventListener('dragleave', (e: any) => { if (!e.relatedTarget || !$('#pane-shelves').contains(e.relatedTarget)) clearDrop(); });
$('#pane-shelves').addEventListener('drop', (e: any) => {
  const tg: any = dropTarget(e); clearDrop(); if (!tg) return; e.preventDefault();
  if (drag.kind === 'cat') {
    const arr = state.categories, from = arr.findIndex(c => c.id === drag.id), item = arr.splice(from, 1)[0];
    let to = arr.findIndex(c => c.id === tg.el.dataset.cid); if (tg.after) to++; arr.splice(to, 0, item);
  } else {
    const b = getBook(drag.id), from = drag.cid, toC = tg.cid, moved = from !== toC;
    const list = booksOf(toC).filter(x => x.id !== b.id);
    const idx = tg.into ? list.length : list.findIndex(x => x.id === tg.el.dataset.bid) + (tg.after ? 1 : 0);
    list.splice(idx, 0, b); if (moved) { b.categoryId = toC; b.genre = getCat(toC).name; sh.open.add(toC); }
    list.forEach((x, i) => x.order = i + 1); if (moved) renumber(from);
    if (moved) toast(t('“{x}” moved to {c}.', { x: b.title, c: getCat(toC).name }));
  }
  drag = null; commit();
});
$('#pane-shelves').addEventListener('dragend', () => { if (drag) drag.el.classList.remove('dragging'); drag = null; clearDrop(); });

/* settings */
const RANGES: [string, string, number, number, number, (v: number) => string][] = [
  ['sens', 'Mouse sensitivity', .3, 2.5, .1, v => v.toFixed(1) + '×'], ['speed', 'Walking speed', .5, 2, .1, v => v.toFixed(1) + '×'], ['anim', 'Animation speed', .5, 2, .1, v => v.toFixed(1) + '×'],
  ['fov', 'Field of view', 50, 80, 1, v => v + '°'], ['bright', 'Light brightness', .3, 1.6, .05, v => Math.round(v * 100) + '%'], ['font', 'Text size', .85, 1.3, .05, v => Math.round(v * 100) + '%'],
  ['goal', 'Yearly reading goal', 1, 150, 1, v => String(v)]];
const CHECKS = [['bob', 'Head bob while walking'], ['invertY', 'Invert vertical look'], ['invertDrag', 'Invert look when dragging'], ['crosshair', 'Show the centre dot in view mode'], ['indicator', 'Show the mode indicator']];
const localCopy = () => { try { return localStorage.getItem(LSK_OLD) || localStorage.getItem(LSK); } catch { return null; } };
function renderSettings() {
  const ls = store.mode === 'server' ? localCopy() : null;
  $('#pane-settings').innerHTML = `<section class="sec" style="padding-top:4px"><h3>${esc(t('General'))}</h3><div class="setg">
    ${RANGES.map(([k, l, mn, mx2, st, f]) => `<div class="srow"><label for="s_${k}">${esc(t(l))}</label><input type="range" id="s_${k}" data-s="${k}" min="${mn}" max="${mx2}" step="${st}" value="${S[k]}"><output id="o_${k}">${f(+S[k])}</output></div>`).join('')}
    <div class="srow sel"><label for="s_lang">${esc(t('Language'))}</label><select class="in" id="s_lang" data-s="lang"><option value="en"${S.lang === 'en' ? ' selected' : ''}>English</option><option value="tr"${S.lang === 'tr' ? ' selected' : ''}>Türkçe</option></select></div>
    <div class="srow sel"><label for="s_sky">${esc(t('Window'))}</label><select class="in" id="s_sky" data-s="sky">${[['auto', 'Follow the clock'], ['day', 'Always day'], ['night', 'Always night']].map(([v, l]) => `<option value="${v}"${S.sky === v ? ' selected' : ''}>${esc(t(l))}</option>`).join('')}</select></div>
    ${CHECKS.map(([k, l]) => `<div class="srow chk"><label for="s_${k}">${esc(t(l))}</label><input type="checkbox" id="s_${k}" data-s="${k}"${S[k] ? ' checked' : ''}></div>`).join('')}
    </div><p><button class="btn sm" id="sReset">${esc(t('Restore defaults'))}</button></p></section>
    <section class="sec"><h3>${esc(t('Data'))}</h3><p class="small" style="margin-top:0">${esc(dbStatus())}</p><div class="datag">
      <div class="box"><h4>${esc(t('Export'))}</h4><p>${esc(t('The whole library — shelves, their order, every book and article — as one JSON file.'))}</p>
        <div class="row2 wrap"><button class="btn solid" id="dlBtn">${esc(t('Download JSON'))}</button><button class="btn" id="cpBtn">${esc(t('Copy JSON'))}</button></div>
        <textarea class="in" id="expTxt" readonly hidden style="margin-top:12px;min-height:140px;font-size:13px"></textarea></div>
      <div class="box"><h4>${esc(t('Import'))}</h4><p>${esc(t('Choose a JSON file exported from this library, or paste one below.'))}</p>
        <input class="in" type="file" id="impFile" accept=".json,application/json" style="margin-bottom:10px">
        <textarea class="in" id="impTxt" placeholder='{"categories":[…],"books":[…]}' style="font-size:13px"></textarea>
        <div style="margin:12px 0"><label class="lbl"><input type="radio" name="impMode" value="merge" checked> ${esc(t('Merge into the library'))}</label><label class="lbl"><input type="radio" name="impMode" value="replace"> ${esc(t('Replace the whole library'))}</label></div>
        <div class="row2 wrap"><button class="btn solid" id="impBtn">${esc(t('Import'))}</button>${ls ? `<button class="btn" id="impLocal">${esc(t('Use the copy saved in this browser'))}</button>` : ''}</div><p id="impMsg" class="err"></p></div>
    </div></section>`;
}
$('#pane-settings').addEventListener('input', (e: any) => {
  const k = e.target.dataset.s; if (!k) return;
  if (e.target.type === 'range') { S[k] = +e.target.value; const r = RANGES.find(x => x[0] === k); $('#o_' + k).textContent = r[5](S[k]); }
  else if (e.target.type === 'checkbox') S[k] = e.target.checked; else S[k] = e.target.value;
  applySettings(k); saveSettings();
});
function download(name: string, text: string) {
  const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([text], { type: 'application/json' })); a.download = name;
  document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}
$('#pane-settings').addEventListener('click', async (e: any) => {
  const id = e.target.closest('button') && e.target.closest('button').id;
  if (id === 'sReset') { Object.assign(S, DEFAULTS); applySettings('lang'); saveSettings(); renderSettings(); }
  if (id === 'dlBtn') {
    const d = new Date(), name = `library-${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}.json`;
    download(name, exportJSON()); toast(t('The library has been exported.'));
  }
  if (id === 'cpBtn') {
    const json = exportJSON(), ta = $('#expTxt');
    try { await navigator.clipboard.writeText(json); toast(t('Library JSON copied to the clipboard.')); }
    catch { ta.hidden = false; ta.value = json; ta.select(); toast(t('Select the text below and copy it.')); }
  }
  if (id === 'impBtn') doImport($('#impTxt').value, $('[name=impMode]:checked').value);
  if (id === 'impLocal') { const s2 = localCopy(); if (s2) doImport(s2, $('[name=impMode]:checked').value); }
});
$('#pane-settings').addEventListener('change', (e: any) => {
  if (e.target.id === 'impFile') { const f = e.target.files[0]; if (f) f.text().then((tx: string) => { $('#impTxt').value = tx; $('#impMsg').textContent = ''; }); }
});
const exportJSON = () => JSON.stringify({ app: 'The Library', exportedAt: new Date().toString(), version: 2, categories: state.categories, books: [...state.books].sort(cmpBy('category')), articles: state.articles }, null, 2);
function doImport(txt: string, modeV: string) {
  const msg = $('#impMsg'); msg.className = 'err';
  let data; try { data = JSON.parse(txt); } catch (e: any) { msg.textContent = t('This is not valid JSON: {e}', { e: e.message }); return; }
  let lib; try { lib = validateLib(data, t); } catch (e: any) { msg.textContent = e.message; return; }
  if (grab) { msg.textContent = t('Close the open book first.'); return; }
  if (modeV === 'replace') { state.categories = lib.categories; state.books = lib.books; state.articles = lib.articles; }
  else {
    // shelves merge by name; books and articles by id
    const map = new Map<string, string>();
    for (const c of lib.categories) {
      const ex = state.categories.find(x => x.name.toLowerCase() === c.name.toLowerCase());
      if (ex) map.set(c.id, ex.id); else { const nc = { id: getCat(c.id) ? 'c' + uid() : c.id, name: c.name, wall: c.wall }; state.categories.push(nc); map.set(c.id, nc.id); }
    }
    for (const b of lib.books) { b.categoryId = map.get(b.categoryId); const ex = getBook(b.id); if (ex) Object.assign(ex, b); else { b.order = 1e6 + b.order; state.books.push(b); } }
    for (const a of lib.articles) { const ex = getArt(a.id); if (ex) Object.assign(ex, a); else { a.order = 1e6 + a.order; state.articles.push(a); } }
    state.categories.forEach(c => renumber(c.id)); state.articles.sort((a, b) => a.order - b.order).forEach((a, i) => a.order = i + 1);
  }
  commit(); msg.className = 'ok';
  msg.textContent = t('Imported {b} books, {a} articles and {c} shelves ({m}).', { b: lib.books.length, a: lib.articles.length, c: lib.categories.length, m: t(modeV === 'merge' ? 'merged' : 'replaced') });
}
function applySettings(k?: string) {
  document.documentElement.style.setProperty('--ui', String(S.font));
  camera.fov = S.fov; camera.updateProjectionMatrix(); applyLights(); applySky();
  document.body.classList.toggle('nocross', !S.crosshair); document.body.classList.toggle('noind', !S.indicator);
  if (k === 'lang' || k === 'goal' || !k) {
    applyI18n(); setMode(mode); paintScreen(); scheduleInsights(); clearArticleTextures(); for (const m of artMeshes.values()) m.userData.key = '';
    if (layout) { syncArticles(); if (deskArt) deskArt.userData.key = ''; syncDeskArticle(); }
    if (k === 'lang' && !$('#laptop').hidden) { if (settingsOpen) renderSettings(); else renderPane(tab); }
  }
}

/* ---------------- saving ---------------- */
let commitTimer: any;
/** Call after every change to state: saves it, then updates the room and any open view. */
function commit(animate = true) {
  if (store.mode === 'server') { clearTimeout(commitTimer); commitTimer = setTimeout(flush, 350); } else saveLocal();
  relayout(animate); updateFavTab();
  if (!$('#laptop').hidden && !settingsOpen) renderPane(tab);
  if (!$('#details').hidden && det.id && !det.editing) renderDetails();
}

/* ---------------- loop ---------------- */
const clock = new THREE.Clock();
function frame() {
  requestAnimationFrame(frame);
  const dt = Math.min(clock.getDelta(), .05);
  for (let i = tweens.length - 1; i >= 0; i--) { const tw = tweens[i]; tw.t += dt; const p = Math.min(1, tw.t / tw.dur); tw.fn(p); if (p >= 1) { tweens.splice(i, 1); tw.res(); } }
  movePlayer(dt);
  const kk = 1 - Math.exp(-dt * 4.2), kh = 1 - Math.exp(-dt * 10);
  for (const [id, m] of bookMeshes) {
    const u = m.userData;
    if (u.dying) { u.dying -= dt * 1.4 * S.anim; m.material.forEach((x: any) => x.opacity = Math.max(0, u.dying)); m.position.y -= dt * .05; if (u.dying <= 0) { booksRoot.remove(m); bookMeshes.delete(id); } continue; }
    u.base.lerp(u.target, kk); m.quaternion.slerp(u.tq, kk);
    u.hover += (u.ht - u.hover) * kh; m.position.copy(u.base).addScaledVector(u.n, u.lift * easeS(u.hover)); u.spine.emissiveIntensity = .5 * u.hover;
  }
  for (const m of artMeshes.values()) { const u = m.userData; u.base.lerp(u.target, kk); m.quaternion.slerp(u.tq, kk); u.hover += (u.ht - u.hover) * kh; m.position.copy(u.base).addScaledVector(u.n, u.lift * easeS(u.hover)); u.top.emissiveIntensity = .35 * u.hover; }
  if (deskArt) { const u = deskArt.userData; u.hover += (u.ht - u.hover) * kh; deskArt.position.y = u.baseY + .015 * easeS(u.hover); u.top.emissiveIntensity = .35 * u.hover; }
  for (const m of deskBooks.children) { const u = m.userData; u.hover += (u.ht - u.hover) * kh; u.spine.emissiveIntensity = .5 * u.hover; }
  for (const m of bookends.values()) if (m.userData.t) m.position.lerp(m.userData.t, kk);
  // while seated, pull the fog in so the laptop stands out
  seatK += ((camCtl ? 0 : 1) - seatK) * (1 - Math.exp(-dt * 5));
  fog.near = 6 - 5 * seatK; fog.far = 24 - 20.5 * seatK;
  glowMat.opacity = glowBase * (1 - seatK); sglow.material.opacity = .14 * (1 - seatK); sglow.visible = seatK < .98;
  updateHover();
  const cp = camera.position; lamps.sort((a, b) => a.distanceToSquared(cp) - b.distanceToSquared(cp));
  pool.forEach((l, i) => { if (lamps[i]) { l.position.copy(lamps[i]); l.intensity = 1.0 * S.bright; } else l.intensity = 0; });
  renderer.render(scene, camera);
}
setInterval(() => { if (S.sky === 'auto') applySky(); }, 60000);

/* ---------------- sign-in ---------------- */
// Resolves once there is a session. If the server cannot be reached at all, carry on: loadStore falls back to this browser.
async function signIn() {
  let noUsers = false;
  try { await api('/me'); return; }
  catch (e: any) { if (e.status !== 401) return; noUsers = !!(e as any).noUsers; }
  const intro = $('#intro'), form = $('#login'), load = $('#load');
  const say = (msg: string, err = false) => { load.textContent = msg; load.classList.toggle('err', err); };
  intro.classList.add('signin'); form.hidden = false;
  say(noUsers ? t('No one can sign in yet. Create an account on the server first: library-passwd <name>') : t('Sign in to enter the library.'), noUsers);
  form.user.focus();
  await new Promise<void>(resolve => {
    form.addEventListener('submit', async (ev: Event) => {
      ev.preventDefault();
      const btn = form.querySelector('button'); btn.disabled = true; say(t('Signing in…'));
      try {
        await api('/login', { method: 'POST', body: { user: form.user.value, password: form.password.value } });
        form.password.value = ''; form.hidden = true; intro.classList.remove('signin'); say('');
        resolve();
      } catch (e: any) {
        say(e.code === 'rate_limited' ? t('Too many attempts. Wait a few minutes.') : e.code === 'bad_login' ? t('Wrong name or password.')
          : t('The library server could not be reached.'), true);
        form.password.select();
      } finally { btn.disabled = false; }
    });
  });
}
async function signOut() {
  await flush();
  try { await api('/logout', { method: 'POST', body: {} }); } catch { /* the cookie is cleared or already gone */ }
  location.reload();
}

/* ---------------- boot ---------------- */
(async () => {
  applyI18n(); $('#load').textContent = t('Lighting the lamps…');
  try {
    const faces = ['600 40px "Cormorant Garamond"', 'italic 500 20px "Cormorant Garamond"', '600 40px "Cormorant SC"', '16px "EB Garamond"'];
    await Promise.race([Promise.all(faces.map(f => document.fonts.load(f))), new Promise(r => setTimeout(r, 4000))]);
  } catch { /* draw with fallback fonts */ }
  await signIn();
  $('#load').textContent = t('Opening the catalogue…');
  await loadStore();
  applySettings(); camera.fov = S.fov;
  relayout(false); setMode('cursor'); redrawInsights();
  camera.position.set(player.x, EYE, player.z); camera.rotation.set(player.pitch, player.yaw, 0);
  frame();
  $('#load').textContent = state.books.length ? t('{n} volumes on {m} shelves.', { n: state.books.length, m: state.categories.length }) : t('The shelves are empty — sit at the laptop to add your first book.');
  const btn = $('#enter'); btn.disabled = false; btn.focus();
  btn.addEventListener('click', () => {
    started = true; $('#intro').classList.add('gone'); $('#mode').hidden = false; $('#qmenu').hidden = false; setMode('cursor'); enterView();
    setTimeout(() => $('#intro').remove(), 1200);
  });
})();
