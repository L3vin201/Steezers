// ==========================================================================
// parkbuilder.js – Kern des Park Builders (ohne Oberfläche)
//
// Ein eigener Park wird kompakt gespeichert (Spec): Name, Stimmung, Hang und
// eine Liste von Features mit Spur (links/mitte/rechts) und Position d.
// Daraus entsteht dieselbe Park-Definition wie bei den festen Parks
// (lines.js). Absprünge, Rampen und Landungen gehören fest zum Feature –
// man setzt nur "Kicker L" oder "Kicker to Rail", der Rest ist dabei.
// Platzregeln (Abstände, Spurbreite, Start/Ziel) prüft fit() – so kann
// jeder nur Parks bauen, die auch gut fahrbar sind.
// ==========================================================================

import {
  K, kicker, rail, box, tube, KINK_DOWN, A_FRAME, RAINBOW, ROUND, LAUNCH, THIN, FAT, WIDE, MOODS, canonicalMood, registerLine,
} from './lines.js';

/** Hänge zur Auswahl: Form, Breite, Gefälle, Länge */
export const SHAPES = {
  gentle: { label: 'Gentle', desc: 'Easy, flowing and calm. Great for jib lines and first parks.', width: 40, slope: 0.17, curve: [[18, 600, 0.3]], sides: 'trees', length: 700 },
  classic: { label: 'Classic', desc: 'A flowing skate line with soft turns and room for ramps and rails.', width: 44, slope: 0.21, curve: [[24, 760, 0.4], [8, 260, 1.7]], sides: 'trees', length: 900 },
  wide: { label: 'Wide Open', desc: 'A huge open bowl. Build side by side lanes.', width: 64, slope: 0.23, curve: [[36, 980, 1.1]], sides: 'open', length: 950 },
  steep: { label: 'Steep', desc: 'Fast and steep between banks. Made for big jumps.', width: 46, slope: 0.27, curve: [[20, 620, 2.4]], sides: 'bowl', length: 1000 },
  winding: { label: 'Winding', desc: 'A narrow run that snakes through the forest.', width: 36, slope: 0.2, curve: [[30, 420, 0], [8, 200, 1]], sides: 'trees', length: 850 },
};
export const SHAPE_KEYS = Object.keys(SHAPES);

/** Pistenmitte wie im Spiel (park.js: rawCenter), ohne Glättung */
export function centerOf(shape, d) {
  let x = 0;
  for (const [amp, len, phase] of shape.curve) x += amp * (Math.sin((d / len) * Math.PI * 2 + phase) - Math.sin(phase));
  return x;
}

/** Seitlicher Abstand der Spuren (links / Mitte / rechts) */
export const laneX = (shape, lane) => lane * Math.round(SHAPES[shape].width * 0.3);

/**
 * Features zur Auswahl. group: Reiter in der Palette. len: Standardlänge
 * (Jibs), [min, max]: verstellbar. make(d, x, len) → Feature wie in lines.js.
 */
const J = (o) => ({ len: 14, min: 8, max: 30, ...o });
export const CATALOG = {
  // Kicker (d = Kante)
  'kicker-XS': { group: 'Kickers', label: 'Kicker XS', make: (d, x) => kicker('', '', 'Kicker XS', 'XS', d, x) },
  'kicker-S': { group: 'Kickers', label: 'Kicker S', make: (d, x) => kicker('', '', 'Kicker S', 'S', d, x) },
  'kicker-M': { group: 'Kickers', label: 'Kicker M', make: (d, x) => kicker('', '', 'Kicker M', 'M', d, x) },
  'kicker-L': { group: 'Kickers', label: 'Kicker L', make: (d, x) => kicker('', '', 'Kicker L', 'L', d, x) },
  'kicker-XL': { group: 'Kickers', label: 'Kicker XL', make: (d, x) => kicker('', '', 'Kicker XL', 'XL', d, x) },
  'kicker-XXL': { group: 'Kickers', label: 'Kicker XXL', make: (d, x) => kicker('', '', 'Kicker XXL', 'XXL', d, x) },
  'kicker-MEGA': { group: 'Kickers', label: 'Mega Kicker', make: (d, x) => kicker('', '', 'Mega Kicker', 'MEGA', d, x) },
  // Rails (d = Anfang)
  'rail-flat': J({ group: 'Rails', label: 'Flat Rail', make: (d, x, l) => rail('', '', 'Flat Rail', d, l, x) }),
  'rail-thin': J({ group: 'Rails', label: 'Thin Rail', make: (d, x, l) => rail('', '', 'Thin Rail', d, l, x, THIN) }),
  'rail-fat': J({ group: 'Rails', label: 'Fat Rail', make: (d, x, l) => rail('', '', 'Fat Rail', d, l, x, FAT) }),
  'rail-down': J({ group: 'Rails', label: 'Down Rail', len: 16, make: (d, x, l) => rail('', '', 'Down Rail', d, l, x, { height: 1.15, drop: 0.6 }) }),
  'rail-kink': J({ group: 'Rails', label: 'Kinked Rail', len: 20, min: 12, make: (d, x, l) => rail('', '', 'Kinked Rail', d, l, x, { profile: KINK_DOWN }) }),
  'rail-round': J({ group: 'Rails', label: 'Round Rail', len: 16, min: 10, max: 24, make: (d, x, l) => rail('', '', 'Round Rail', d, l, x, { profile: ROUND, ...LAUNCH(1.0) }) }),
  'rail-c': J({ group: 'Rails', label: 'C-Rail', len: 18, min: 12, max: 26, make: (d, x, l) => rail('', '', 'C-Rail', d, l, x, { height: 0.9, bend: 2.2 }) }),
  'rail-gap': J({ group: 'Rails', label: 'Gap Rail', len: 18, min: 12, make: (d, x, l) => rail('', '', 'Gap Rail', d, l, x, { parts: 3, gap: 1.6 }) }),
  'rail-launch': J({ group: 'Rails', label: 'Kicker to Rail', len: 16, min: 10, max: 30, make: (d, x, l) => rail('', '', 'Kicker to Rail', d, l, x, { height: 1.7, ...LAUNCH(1.4) }) }),
  'rail-mega': J({ group: 'Rails', label: 'Kicker to Mega Rail', len: 24, min: 14, max: 40, make: (d, x, l) => rail('', '', 'Kicker to Mega Rail', d, l, x, { ...FAT, height: 2.2, ...LAUNCH(1.9) }) }),
  // Boxen
  'box-flat': J({ group: 'Boxes', label: 'Box', len: 12, make: (d, x, l) => box('', '', 'Box', d, l, x) }),
  'box-wide': J({ group: 'Boxes', label: 'Wide Box', len: 14, make: (d, x, l) => box('', '', 'Wide Box', d, l, x, WIDE) }),
  'box-rainbow': J({ group: 'Boxes', label: 'Rainbow Box', len: 18, min: 12, make: (d, x, l) => box('', '', 'Rainbow Box', d, l, x, { profile: RAINBOW, ...WIDE }) }),
  'box-aframe': J({ group: 'Boxes', label: 'A-Frame Box', len: 16, min: 12, make: (d, x, l) => box('', '', 'A-Frame Box', d, l, x, { profile: A_FRAME }) }),
  'box-gap': J({ group: 'Boxes', label: 'Gap Box', len: 17, min: 12, make: (d, x, l) => box('', '', 'Gap Box', d, l, x, { parts: 2, gap: 2.2, ...WIDE }) }),
  // Tubes
  'tube': J({ group: 'Tubes', label: 'Tube', len: 14, make: (d, x, l) => tube('', '', 'Tube', d, l, x) }),
  'tube-long': J({ group: 'Tubes', label: 'Long Tube', len: 22, min: 14, max: 34, make: (d, x, l) => tube('', '', 'Long Tube', d, l, x) }),
};
export const GROUPS = ['Kickers', 'Rails', 'Boxes', 'Tubes'];

const isKicker = (key) => key.startsWith('kicker');

/**
 * Hügel unter den Kickern (gemessen im Spiel, auf allen Hängen gleich):
 * [beginnt vor der Lip, endet nach der Lip (Ende der Landung), halbe Breite]
 * in m. Der Hügel ist viel breiter als der Absprung – daneben hat kein
 * anderes Feature Platz (es würde im Hügel verschwinden).
 */
const HILL = {
  XS: [0.5, 36.5, 11], S: [1.5, 43, 13], M: [3, 53.5, 16.5], L: [5.5, 63, 21.5],
  XL: [7, 70, 24.25], XXL: [9, 79.5, 27.75], MEGA: [11, 90, 31.5],
};

/**
 * Platz, den ein Feature braucht: [d0, d1] entlang, [x0, x1] quer (ganzer
 * Freiraum, für die Anzeige). body: das Feature selbst (Anlauf, Absprung,
 * Tisch, Landung); zone: Freiraum, in dem kein anderes Feature stehen darf
 * (beim Kicker zusätzlich der ganze Hügel).
 */
export function footprint(spec, item) {
  const x = laneX(spec.shape, item.lane);
  const half = SHAPES[spec.shape].width / 2;
  if (isKicker(item.k)) {
    const size = item.k.split('-')[1];
    const s = K[size];
    const [back, end, hw] = HILL[size];
    const body = { d0: item.d - s.length - 30, d1: item.d + end, x0: x - s.width / 2 - 1.5, x1: x + s.width / 2 + 1.5 };
    const hill = { d0: item.d - back, d1: item.d + end, x0: Math.max(-half, x - hw), x1: Math.min(half, x + hw) };
    return {
      d0: body.d0, d1: body.d1, x0: Math.min(body.x0, hill.x0), x1: Math.max(body.x1, hill.x1),
      lip: item.d, body: [body], zone: [body, hill],
    };
  }
  const f = CATALOG[item.k].make(item.d, x, item.len);
  const ramp = f.launch ? f.launch.gap + f.launch.len : 6;
  const hw = 1.8 + (f.bend || 0) + (f.width || 0) / 2;
  const r = { d0: item.d - ramp - 10, d1: item.d + item.len + 12, x0: x - hw, x1: x + hw };
  return { ...r, body: [r], zone: [r] };
}

const hits = (a, b) => a.d0 < b.d1 && b.d0 < a.d1 && a.x0 < b.x1 && b.x0 < a.x1;
/** Stehen sich zwei Features im Weg? (eines steht im Freiraum des anderen) */
const clash = (a, b) => a.body.some((r) => b.zone.some((z) => hits(r, z))) || b.body.some((r) => a.zone.some((z) => hits(r, z)));

/**
 * Prüft, ob ein Feature an diese Stelle passt. Rückgabe: '' = ok, sonst
 * ein kurzer Grund für die Anzeige.
 */
export function fit(spec, item, ignore = null) {
  const shape = SHAPES[spec.shape];
  const fp = footprint(spec, item);
  const half = shape.width / 2;
  const b = fp.body[0];
  if (b.x0 < -half + 0.5 || b.x1 > half - 0.5) return 'Too wide for this lane';
  if (fp.d0 < 25) return 'Too close to the start';
  if (fp.d1 > shape.length - 25) return 'Too close to the finish';
  for (const other of spec.features) {
    if (other === ignore || other === item) continue;
    if (clash(fp, footprint(spec, other))) return `Too close to ${CATALOG[other.k].label}`;
  }
  return '';
}

/**
 * Nächste freie Stelle in derselben Spur (für das Absetzen): sucht von d
 * aus abwechselnd nach unten und oben. null = nirgends Platz.
 */
export function nearestFree(spec, item, ignore = null) {
  const step = 5;
  for (let k = 0; k < 200; k++) {
    const off = Math.ceil(k / 2) * step * (k % 2 ? 1 : -1);
    const trial = { ...item, d: snap(item.d + off) };
    if (!fit(spec, trial, ignore)) return trial;
  }
  return null;
}

export const snap = (d) => Math.round(d / 5) * 5;

/** Schwierigkeit aus dem grössten Kicker */
function levelOf(spec) {
  const order = ['XS', 'S', 'M', 'L', 'XL', 'XXL', 'MEGA'];
  let top = -1;
  for (const f of spec.features) if (isKicker(f.k)) top = Math.max(top, order.indexOf(f.k.split('-')[1]));
  return top >= 5 ? 'Expert' : top >= 3 ? 'Hard' : top >= 1 ? 'Medium' : 'Easy';
}

/** Spec → Park-Definition wie in lines.js (registriert, damit lineById sie findet) */
export function toLine(spec) {
  const shape = SHAPES[spec.shape] || SHAPES.classic;
  const sorted = [...spec.features].sort((a, b) => a.d - b.d);
  const features = sorted.map((it, i) => {
    const f = CATALOG[it.k].make(it.d, laneX(spec.shape, it.lane), it.len);
    f.id = `f${i + 1}`;
    f.num = String(i + 1).padStart(2, '0');
    return f;
  });
  const kickers = features.filter((f) => f.type === 'kicker').length;
  const jibs = features.length - kickers;
  return registerLine({
    id: spec.id,
    custom: true,
    skate: true,
    author: spec.author || '',
    num: 'C',
    name: spec.name || 'My Park',
    mood: canonicalMood(spec.mood),
    style: kickers && jibs ? 'Ramps & rails' : kickers ? 'Jumps' : 'Jib park',
    level: levelOf(spec),
    alt: 2300,
    desc: `${spec.author ? `Built by ${spec.author}. ` : ''}${shape.label} slope with ${kickers} jump${kickers === 1 ? '' : 's'} and ${jibs} jib${jibs === 1 ? '' : 's'}.`,
    width: shape.width,
    slope: shape.slope,
    curve: shape.curve,
    sides: shape.sides,
    lift: 1,
    finish: shape.length,
    end: shape.length + 90,
    features,
    _spec: spec,
  });
}

/** Neue, leere Spec */
export function newSpec(name = '') {
  return {
    id: `c-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`,
    name,
    mood: 'day',
    shape: 'classic',
    features: [],
    v: 1,
  };
}

/** Spec aus fremden Daten (Community) säubern: nur gültige Einträge */
export function cleanSpec(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const spec = {
    id: String(raw.id || '').slice(0, 64) || newSpec().id,
    name: String(raw.name || 'Park').slice(0, 28),
    mood: canonicalMood(raw.mood),
    shape: SHAPES[raw.shape] ? raw.shape : 'classic',
    author: String(raw.author || '').slice(0, 24),
    features: [],
    at: Number(raw.at) || 0,          // zuletzt geändert (ms) – neuere Fassung gewinnt beim Abgleich
    shared: !!raw.shared,
    v: 1,
  };
  const list = (Array.isArray(raw.features) ? raw.features.slice(0, 60) : []).filter((f) => f && CATALOG[f.k]);
  // Kicker zuerst (gross, bleiben wo sie sind); was nicht mehr passt (z. B.
  // ältere Parks: Rail neben einem Kicker, heute im Hügel), rutscht an die
  // nächste freie Stelle in seiner Spur statt wegzufallen
  list.sort((a, b) => isKicker(b.k) - isKicker(a.k));
  for (const f of list) {
    const item = { k: f.k, d: snap(Number(f.d) || 0), lane: [-1, 0, 1].includes(f.lane) ? f.lane : 0 };
    const c = CATALOG[f.k];
    if (!isKicker(f.k)) item.len = Math.max(c.min, Math.min(c.max, Math.round(Number(f.len) || c.len)));
    const ok = fit(spec, item) ? nearestFree(spec, item) : item;
    if (ok) spec.features.push(ok);
  }
  return spec;
}

// --------------------------------------------------------------------------
// Eigene Parks lokal speichern
// --------------------------------------------------------------------------

// Eigene Parks pro Konto im Browser (mehrere Konten auf einem Gerät mischen
// sich nicht). Ohne Konto bzw. alte Einträge: Schlüssel ohne Konto-ID.
const MY_BASE = 'steezers.myparks.v1';
let owner = null;
const myKey = () => (owner ? `${MY_BASE}.${owner}` : MY_BASE);

/**
 * Konto für die eigenen Parks setzen (beim Öffnen des Builders). Parks unter
 * dem alten Schlüssel ohne Konto (vor diesem Update gebaut) übernimmt das
 * erste Konto, das den Builder öffnet.
 */
export function setParksOwner(uid) {
  owner = uid || null;
  if (!owner) return;
  try {
    const legacy = localStorage.getItem(MY_BASE);
    if (legacy) {
      const mineNow = JSON.parse(localStorage.getItem(myKey()) || '[]');
      const old = JSON.parse(legacy);
      const ids = new Set(mineNow.map((p) => p.id));
      localStorage.setItem(myKey(), JSON.stringify([...mineNow, ...(Array.isArray(old) ? old : []).filter((p) => p && !ids.has(p.id))].slice(0, 30)));
      localStorage.removeItem(MY_BASE);
    }
  } catch (err) { /* privat / voll */ }
}
const SEL_KEY = 'steezers.customline.v1';

export function loadMyParks() {
  try {
    const list = JSON.parse(localStorage.getItem(myKey()) || '[]');
    return Array.isArray(list) ? list.map(cleanSpec).filter(Boolean) : [];
  } catch (err) {
    return [];
  }
}

export const MY_MAX = 30;

export function saveMyPark(spec, { touch = true } = {}) {
  if (touch) spec.at = Date.now();
  const list = loadMyParks().filter((p) => p.id !== spec.id);
  list.unshift(spec);
  list.sort((a, b) => (b.at || 0) - (a.at || 0));
  try { localStorage.setItem(myKey(), JSON.stringify(list.slice(0, MY_MAX))); } catch (err) { /* nur diese Sitzung */ }
}

/** Liste aus dem Backend mit der lokalen zusammenführen (neuere Fassung gewinnt) */
export function mergeMyParks(remote) {
  const map = new Map(loadMyParks().map((p) => [p.id, p]));
  for (const r of remote) {
    const c = cleanSpec(r);
    if (!c) continue;
    const l = map.get(c.id);
    if (!l || (c.at || 0) > (l.at || 0)) map.set(c.id, c);
  }
  const list = [...map.values()].sort((a, b) => (b.at || 0) - (a.at || 0)).slice(0, MY_MAX);
  try { localStorage.setItem(myKey(), JSON.stringify(list)); } catch (err) { /* */ }
  return list;
}

export function deleteMyPark(id) {
  const list = loadMyParks().filter((p) => p.id !== id);
  try { localStorage.setItem(myKey(), JSON.stringify(list)); } catch (err) { /* */ }
}

/** Gewählten eigenen / Community-Park merken (damit er nach dem Neuladen noch da ist) */
export function rememberSelected(spec) {
  try { localStorage.setItem(SEL_KEY, JSON.stringify(spec)); } catch (err) { /* */ }
}

/** Beim Start: eigene Parks und den zuletzt gewählten Community-Park registrieren */
export function registerStoredParks() {
  for (const spec of loadMyParks()) toLine(spec);
  try {
    const sel = cleanSpec(JSON.parse(localStorage.getItem(SEL_KEY) || 'null'));
    if (sel) toLine(sel);
  } catch (err) { /* */ }
}

/**
 * Kleine Vorschau eines Parks (Draufsicht, Start links, Ziel rechts) in ein
 * Canvas zeichnen – für die Community-Karten.
 */
export async function drawPreview(canvas, spec, mood) {
  const { drawRun, drawFeature, mapper } = await import('./featuredraw.js');
  const shape = SHAPES[spec.shape] || SHAPES.classic;
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  const W = canvas.clientWidth || 300;
  const H = canvas.clientHeight || 120;
  canvas.width = Math.round(W * dpr);
  canvas.height = Math.round(H * dpr);
  const ctx = canvas.getContext('2d');
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  let maxX = 0;
  for (let d = 0; d <= shape.length; d += 20) maxX = Math.max(maxX, Math.abs(centerOf(shape, d)));
  const sx = (W - 24) / shape.length;
  const sy = Math.min(2.2, (H - 14) / (2 * (maxX + shape.width / 2 + 10)));
  const P = mapper(spec, { w: W, h: H, sx, sy, horizontal: true, pad: 12 });
  // Himmel/Gelände in der Stimmung
  const g = ctx.createLinearGradient(0, 0, 0, H);
  g.addColorStop(0, mood.ui.b);
  g.addColorStop(1, mood.ui.a);
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, W, H);
  ctx.fillStyle = 'rgba(255,255,255,.35)';
  ctx.fillRect(0, 0, W, H);
  drawRun(ctx, P, spec, mood, { labels: false, trees: 70, treeSize: 2.6, markerSize: 1.2 });
  const opts = { symbolic: true, accent: mood.ui.a };
  for (const f of spec.features) drawFeature(ctx, P, spec, f, 'ok', opts);
}
