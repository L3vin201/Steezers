// ==========================================================================
// menubg.js – Hintergrundbild der Menüs (statt 3D-Szene)
//
// Bilder liegen unter assets/bg/<Satz>/<Tageszeit>.jpg, z. B.
//   assets/bg/default/day.jpg, sunrise.jpg, sunset.jpg, night.jpg
// Für eine Saison (z. B. Weihnachten) einen neuen Ordner anlegen und unten
// BG_SET umstellen. Fehlt das Bild einer Tageszeit, wird day.jpg genommen;
// fehlt auch das, bleibt das 3D-Dorf im Hintergrund.
// ==========================================================================

import { canonicalMood } from './lines.js';

export const BG_SET = 'default';

let el = null;
let current = null;     // URL des gezeigten Bildes
let wanted = null;      // zuletzt angefragte Tageszeit
let shown = false;
const cache = new Map(); // URL → Promise<boolean> (geladen?)

function load(url) {
  if (!cache.has(url)) {
    cache.set(url, new Promise((resolve) => {
      const img = new Image();
      img.onload = () => resolve(true);
      img.onerror = () => resolve(false);
      img.src = url;
    }));
  }
  return cache.get(url);
}

function ensureEl() {
  if (el) return el;
  el = document.createElement('div');
  el.className = 'menu-bg';
  el.setAttribute('aria-hidden', 'true');
  const scene = document.getElementById('scene');
  scene.insertAdjacentElement('afterend', el);
  return el;
}

/** Bild zur Tageszeit des gewählten Parks setzen */
export async function setMenuBg(mood) {
  const key = canonicalMood(mood);
  wanted = key;
  const base = `assets/bg/${BG_SET}/`;
  let url = `${base}${key}.jpg`;
  if (!(await load(url))) {
    url = `${base}day.jpg`;
    if (!(await load(url))) url = null;
  }
  if (wanted !== key) return;           // inzwischen andere Tageszeit gewählt
  ensureEl();
  current = url;
  if (url) el.style.backgroundImage = `url("${url}")`;
  apply();
}

/** Im Menü zeigen, im Spiel ausblenden */
export function showMenuBg(on) {
  shown = on;
  apply();
}

/** Deckt das Bild gerade die 3D-Szene ab? (dann muss sie nicht gerendert werden) */
export function menuBgCovers() {
  return shown && !!current;
}

function apply() {
  if (!el) return;
  const on = shown && !!current;
  el.classList.toggle('is-on', on);
  document.body.classList.toggle('has-menu-bg', !!current);
}
