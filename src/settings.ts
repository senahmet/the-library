import { TR } from './tr.ts';
import { $$ } from './util.ts';

export const LSS = 'the-library.settings';
export const DEFAULTS = { sens: 1, speed: 1, anim: 1, fov: 62, bright: 1, font: 1, lang: 'en', sky: 'auto', bob: true, invertY: false, invertDrag: false, crosshair: true, indicator: true, goal: 30 };
export type Settings = typeof DEFAULTS;

/** The live settings; mutate in place (other modules hold this reference). */
export const S: Settings = { ...DEFAULTS };
try { Object.assign(S, JSON.parse(localStorage.getItem(LSS)) || {}); } catch { /* first visit */ }

export const t = (s: string, v?: Record<string, unknown>) => {
  let r = (S.lang === 'tr' && TR[s]) || s;
  if (v) r = r.replace(/\{(\w+)\}/g, (m, k) => (v[k] != null ? String(v[k]) : m));
  return r;
};
export const locale = () => (S.lang === 'tr' ? 'tr-TR' : 'en-GB');

export function applyI18n() {
  document.documentElement.lang = S.lang;
  $$('[data-t]').forEach(el => el.textContent = t(el.dataset.t));
  $$('[data-tp]').forEach(el => el.placeholder = t(el.dataset.tp));
  $$('[data-tt]').forEach(el => { el.title = t(el.dataset.tt); el.setAttribute('aria-label', t(el.dataset.tt)); });
}
