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
  K, kicker, rail, box, tube, KINK_DOWN, A_FRAME, RAINBOW, ROUND, LAUNCH, THIN, FAT, WIDE, MOODS, registerLine,
} from './lines.js';

/** Hänge zur Auswahl: Form, Breite, Gefälle, Länge */
export const SHAPES = {
  gentle: { label: 'Gentle', desc: 'Easy, flowing and calm. Great for jib lines and first parks.', width: 40, slope: 0.17, curve: [[18, 600, 0.3]], sides: 'trees', length: 700 },
  classic: { label: 'Classic', desc: 'A real slopestyle run with soft turns and room for everything.', width: 44, slope: 0.21, curve: [[24, 760, 0.4], [8, 260, 1.7]], sides: 'trees', length: 900 },
  wide: { label: 'Wide Open', desc: 'A huge open bowl. Build side by side lanes.', width: 64, slope: 0.23, curve: [[36, 980, 1.1]], sides: 'open', length: 950 },
  steep: { label: 'Steep', desc: 'Fast and steep between snow walls. Made for big jumps.', width: 46, slope: 0.27, curve: [[20, 620, 2.4]], sides: 'bowl', length: 1000 },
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

/** Platz, den ein Feature braucht: [d0, d1] entlang, [x0, x1] quer */
export function footprint(spec, item) {
  const x = laneX(spec.shape, item.lane);
  if (isKicker(item.k)) {
    const s = K[item.k.split('-')[1]];
    const gap = Math.round((s.height * 1.45 + 2) * 2) / 2;
    return {
      d0: item.d - s.length - 30,                // Anlauf frei halten
      d1: item.d + gap + s.landing * 0.8,         // Tisch und Landung
      x0: x - s.width / 2 - 1.5,
      x1: x + s.width / 2 + 1.5,
      lip: item.d,
    };
  }
  const f = CATALOG[item.k].make(item.d, x, item.len);
  const ramp = f.launch ? f.launch.gap + f.launch.len : 6;
  const half = 1.8 + (f.bend || 0) + (f.width || 0) / 2;
  return { d0: item.d - ramp - 10, d1: item.d + item.len + 12, x0: x - half, x1: x + half };
}

/**
 * Prüft, ob ein Feature an diese Stelle passt. Rückgabe: '' = ok, sonst
 * ein kurzer Grund für die Anzeige.
 */
export function fit(spec, item, ignore = null) {
  const shape = SHAPES[spec.shape];
  const fp = footprint(spec, item);
  const half = shape.width / 2;
  if (fp.x0 < -half + 0.5 || fp.x1 > half - 0.5) return 'Too wide for this lane';
  if (fp.d0 < 25) return 'Too close to the start';
  if (fp.d1 > shape.length - 25) return 'Too close to the finish';
  for (const other of spec.features) {
    if (other === ignore || other === item) continue;
    const o = footprint(spec, other);
    if (fp.d0 < o.d1 && o.d0 < fp.d1 && fp.x0 < o.x1 && o.x0 < fp.x1) return `Too close to ${CATALOG[other.k].label}`;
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
    author: spec.author || '',
    num: 'C',
    name: spec.name || 'My Park',
    mood: MOODS[spec.mood] ? spec.mood : 'golden',
    style: kickers && jibs ? 'Slopestyle' : kickers ? 'Jumps' : 'Jib park',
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
  });
}

/** Neue, leere Spec */
export function newSpec(name = '') {
  return {
    id: `c-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`,
    name,
    mood: 'golden',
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
    mood: MOODS[raw.mood] ? raw.mood : 'golden',
    shape: SHAPES[raw.shape] ? raw.shape : 'classic',
    author: String(raw.author || '').slice(0, 24),
    features: [],
    v: 1,
  };
  for (const f of Array.isArray(raw.features) ? raw.features.slice(0, 60) : []) {
    if (!f || !CATALOG[f.k]) continue;
    const item = { k: f.k, d: snap(Number(f.d) || 0), lane: [-1, 0, 1].includes(f.lane) ? f.lane : 0 };
    const c = CATALOG[f.k];
    if (!isKicker(f.k)) item.len = Math.max(c.min, Math.min(c.max, Math.round(Number(f.len) || c.len)));
    if (!fit(spec, item)) spec.features.push(item);
  }
  return spec;
}

// --------------------------------------------------------------------------
// Eigene Parks lokal speichern
// --------------------------------------------------------------------------

const MY_KEY = 'steezers.myparks.v1';
const SEL_KEY = 'steezers.customline.v1';

export function loadMyParks() {
  try {
    const list = JSON.parse(localStorage.getItem(MY_KEY) || '[]');
    return Array.isArray(list) ? list.map(cleanSpec).filter(Boolean) : [];
  } catch (err) {
    return [];
  }
}

export function saveMyPark(spec) {
  const list = loadMyParks().filter((p) => p.id !== spec.id);
  list.unshift(spec);
  try { localStorage.setItem(MY_KEY, JSON.stringify(list.slice(0, 30))); } catch (err) { /* nur diese Sitzung */ }
}

export function deleteMyPark(id) {
  const list = loadMyParks().filter((p) => p.id !== id);
  try { localStorage.setItem(MY_KEY, JSON.stringify(list)); } catch (err) { /* */ }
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
export function drawPreview(canvas, spec, mood) {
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
  const sy = Math.min(1.6, (H - 16) / (2 * (maxX + shape.width / 2)));
  const P = (d, x) => [12 + d * sx, H / 2 + (centerOf(shape, d) + x) * sy];
  const g = ctx.createLinearGradient(0, 0, 0, H);
  g.addColorStop(0, mood.ui.b);
  g.addColorStop(1, mood.ui.a);
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, W, H);
  // Piste
  ctx.beginPath();
  for (let d = 0; d <= shape.length; d += 10) ctx.lineTo(...P(d, -shape.width / 2));
  for (let d = shape.length; d >= 0; d -= 10) ctx.lineTo(...P(d, shape.width / 2));
  ctx.closePath();
  ctx.fillStyle = '#f7f8fb';
  ctx.fill();
  ctx.strokeStyle = 'rgba(17,17,17,.6)';
  ctx.lineWidth = 1.2;
  ctx.stroke();
  // Features
  for (const f of spec.features) {
    const x = laneX(spec.shape, f.lane);
    if (f.k.startsWith('kicker')) {
      const s = K[f.k.split('-')[1]];
      const [a, b] = P(f.d - s.length, x);
      const [c, e] = P(f.d + s.landing * 0.55, x);
      ctx.fillStyle = 'rgba(43,95,217,.22)';
      ctx.fillRect(a, b - (s.width / 2) * sy, c - a, s.width * sy);
      const [lx, ly] = P(f.d, x);
      ctx.fillStyle = '#111';
      ctx.fillRect(lx - 1.5, ly - (s.width / 2) * sy, 3, s.width * sy);
      ctx.fillStyle = '#2b5fd9';
      ctx.fillRect(a, b - (s.width / 2) * sy, lx - a, s.width * sy);
    } else {
      const [a, b] = P(f.d, x);
      const [c, e] = P(f.d + f.len, x);
      ctx.strokeStyle = f.k.startsWith('tube') ? '#e8572a' : f.k.startsWith('box') ? '#2b8a4b' : '#1b2233';
      ctx.lineWidth = f.k.startsWith('tube') ? 4 : 3;
      ctx.lineCap = 'round';
      ctx.beginPath(); ctx.moveTo(a, b); ctx.lineTo(c, e); ctx.stroke();
    }
  }
  // Start / Ziel
  ctx.fillStyle = '#111';
  for (const d of [0, shape.length]) {
    const [a, b] = P(d, -shape.width / 2);
    const [, e] = P(d, shape.width / 2);
    ctx.fillRect(a - 1.5, b, 3, e - b);
  }
}
