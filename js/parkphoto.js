// ==========================================================================
// parkphoto.js – Foto für eigene und Community-Parks (Park-Wand)
//
// Beim ersten Fahren eines Parks ohne eigenes Foto macht das Spiel ein Bild,
// sobald der Fahrer richtig in der Luft ist (Kamera wie im Spiel, ohne HUD).
// Gespeichert im Browser (klein, JPEG), höchstens die letzten 24 Parks.
// ==========================================================================

const KEY = 'steezers.parkphoto.v2';
const MAX = 24;

// einmal lesen und im Speicher halten (vorher bei jeder Park-Karte den ganzen
// Foto-Speicher neu eingelesen – bei vielen Fotos ein spürbarer Hänger)
let _all = null;
function load() {
  if (!_all) {
    try { _all = JSON.parse(localStorage.getItem(KEY) || '{}') || {}; } catch (e) { _all = {}; }
  }
  return _all;
}

/** Foto eines Parks (data-URL) oder null */
export function parkPhoto(id) {
  const all = load();
  return all[id] ? all[id].src : null;
}

export function hasParkPhoto(id) { return !!parkPhoto(id); }

/** Bild aus dem gerade gezeichneten Canvas schneiden (4:3, Mitte) und speichern */
export function captureParkPhoto(id, canvas) {
  try {
    const W = 400;
    const H = 300;
    const c = document.createElement('canvas');
    c.width = W;
    c.height = H;
    const sw = canvas.width;
    const sh = canvas.height;
    // grösster 4:3-Ausschnitt in der Mitte
    let cw = sw;
    let ch = cw * 0.75;
    if (ch > sh) { ch = sh; cw = ch / 0.75; }
    c.getContext('2d').drawImage(canvas, (sw - cw) / 2, (sh - ch) / 2, cw, ch, 0, 0, W, H);
    const src = c.toDataURL('image/jpeg', 0.78);
    if (src.length < 2000) return false;   // leer (Canvas schon gelöscht)
    const all = load();
    all[id] = { src, at: Date.now() };
    const ids = Object.keys(all).sort((a, b) => all[b].at - all[a].at);
    for (const old of ids.slice(MAX)) delete all[old];
    localStorage.setItem(KEY, JSON.stringify(all));
    return true;
  } catch (e) {
    return false;
  }
}
