// ==========================================================================
// menubg.js – Hintergrundbild der Menüs (statt 3D-Szene)
//
// Ein Bild (Abendstimmung), unabhängig vom gewählten Park:
//   assets/bg/<Satz>/home.jpg   (z. B. assets/bg/default/home.jpg)
// Für eine Saison (z. B. Weihnachten) einen neuen Ordner anlegen und unten
// BG_SET umstellen. Fehlt das Bild, bleibt das 3D-Dorf im Hintergrund.
// ==========================================================================

export const BG_SET = 'default';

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

/** Hintergrundbild laden (einmal beim Start) */
export async function setMenuBg() {
  const url = `assets/bg/${BG_SET}/home.jpg`;
  const ok = await load(url);
  ensureEl();
  current = ok ? url : null;
  if (ok) el.style.backgroundImage = `url("${url}")`;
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

/**
 * Bild für den Ladebildschirm (assets/bg/<Satz>/loading.jpg). Ist es da,
 * ersetzt es die gezeichnete Szene samt 3D-Fahrer.
 */
export async function setLoaderBg() {
  const url = `assets/bg/${BG_SET}/loading.jpg`;
  if (!(await load(url))) return false;
  const loader = document.querySelector('.loader');
  if (!loader) return false;
  loader.style.backgroundImage = `url("${url}")`;
  loader.classList.add('has-img');
  return true;
}

/** Hat der Ladebildschirm ein Bild? (dann muss der 3D-Fahrer nicht rendern) */
export function loaderHasImage() {
  const loader = document.querySelector('.loader');
  return !!(loader && loader.classList.contains('has-img'));
}
