// ==========================================================================
// menubg.js – Hintergrundbild der Menüs (statt 3D-Szene)
//
// Ein Bild (Abendstimmung), unabhängig vom gewählten Park:
//   assets/bg/<Satz>/home.jpg   (z. B. assets/bg/default/home.jpg)
// Zurzeit immer home.jpg (sonniger Tag im Skigebiet, Wunsch des Besitzers).
// BG_MODE: 'day' = immer home.jpg, 'night' = immer night.jpg, 'time' = 19–6 Uhr Nacht.
// Für eine Saison (z. B. Weihnachten) einen neuen Ordner anlegen und unten
// BG_SET umstellen. Fehlt das Bild, bleibt das 3D-Dorf im Hintergrund.
// ==========================================================================

export const BG_SET = 'default';
// beim Austausch eines Bildes hochzählen (sonst zeigt der Browser das alte aus dem Cache)
const BG_VER = '20261128-painted';

let el = null;
let current = null;     // URL des gezeigten Bildes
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

/** Ist es beim Spieler dunkel? (Ortszeit 19:00–5:59) */
let bgNight = null;
let bgTimer = 0;
// Wunsch des Besitzers (Nov 2026): neues Tagbild immer zeigen
const BG_MODE = 'day';
const isNight = () => {
  if (BG_MODE === 'day') return false;
  if (BG_MODE === 'night') return true;
  const h = new Date().getHours();
  return h >= 19 || h < 6;
};

/** Hintergrundbild laden (beim Start, danach jede Minute prüfen: Tag ↔ Nacht) */
export async function setMenuBg() {
  const night = isNight();
  let url = `assets/bg/${BG_SET}/${night ? 'night' : 'home'}.jpg?v=${BG_VER}`;
  let ok = await load(url);
  if (!ok && night) { url = `assets/bg/${BG_SET}/home.jpg?v=${BG_VER}`; ok = await load(url); }
  ensureEl();
  current = ok ? url : null;
  if (ok) el.style.backgroundImage = `url("${url}")`;
  document.body.classList.toggle('is-night', ok && url.includes('/night.jpg'));
  apply();
  bgNight = night;
  if (!bgTimer) bgTimer = setInterval(() => { if (isNight() !== bgNight) setMenuBg(); }, 60000);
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

/**
 * Ladebildschirm im eigenen Stil (dunkel, Logo statt KI-Bild). Die Klasse
 * has-img bleibt: dann rendert der 3D-Fahrer nicht (spart Leistung beim Laden).
 */
export async function setLoaderBg() {
  const loader = document.querySelector('.loader');
  if (!loader) return false;
  loader.classList.add('has-img', 'is-brand');
  return true;
}

/** Hat der Ladebildschirm ein Bild? (dann muss der 3D-Fahrer nicht rendern) */
export function loaderHasImage() {
  const loader = document.querySelector('.loader');
  return !!(loader && loader.classList.contains('has-img'));
}
