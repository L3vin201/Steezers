// ==========================================================================
// lines.js – die Parks (Lines) und ihre Stimmung (Tageszeit, Licht, Farben)
//
// Jede Line hat eigene Features und eine eigene Stimmung. park.js baut
// Gelände und Features aus der gewählten Line, main.js setzt Himmel,
// Sonne, Nebel und Umgebungslicht aus der Stimmung.
// Die Auswahl wird in localStorage gespeichert.
// ==========================================================================

import { hillstreet } from './maps/hillstreet.js';
import { gapyard } from './maps/gapyard.js';

const STORAGE_KEY = 'steezers.line.v1';

/**
 * Stimmungen. Farben als Hex-Zahl.
 * sky: Verlauf (bottom → horizon → mid → top), Sonnenhof (glow), Sterne (0..1), Wolken (0..1),
 *      moon (0..1): statt Sonne steht ein Mond am Himmel (Licht kommt von dort)
 * sun: Richtung (relativ zum Fahrer), Farbe, Stärke
 * ui: Farben für Karten, Parkkarte und Ladebildschirm (CSS)
 */
export const MOODS = {
  // Skate-Spiel: sonniger Nachmittag in der Stadt, kein Schneefall
  // Kerbside: warmer, goldener Spätnachmittag am Meer (wie das Kartenbild des Besitzers)
  skate: {
    label: 'Golden afternoon',
    sky: { top: 0x3f7cc4, mid: 0x8bb6dc, horizon: 0xf3d6a6, bottom: 0xf1dcb8, glow: 0xffd49a, stars: 0, moon: 0, clouds: 0.45 },
    sun: { dir: [-52, 30, 30], color: 0xffd7a0, intensity: 3.6 },
    hemi: { sky: 0x9cc3e6, ground: 0xc9a77a, intensity: 0.75 },
    fog: { color: 0xe6cfa8, near: 160, far: 820 },
    exposure: 1.02,
    ui: { a: '#E0641E', b: '#F2B53C', c: '#FFE3BF', ink: '#2B1A0B' },
  },
  day: {
    label: 'Day',
    // klarer Wintertag: Sonne ~38° hoch und seitlich, kräftige Schatten,
    // tiefblauer Himmel, neutral weisses Licht
    sky: { top: 0x3f6fae, mid: 0x7fa6d0, horizon: 0xd2dee9, bottom: 0xeef1f4, glow: 0xfff4e2, stars: 0, moon: 0, clouds: 0.25 },   // sanftes Blau, heller Horizont (Dunst)
    sun: { dir: [-40, 38, 28], color: 0xfff6ea, intensity: 3.1 },
    hemi: { sky: 0x9cc3ea, ground: 0xd9dde1, intensity: 0.85 },
    fog: { color: 0xc4d5e5, near: 160, far: 750 },
    exposure: 0.98,
    ui: { a: '#1E7BE0', b: '#3FD0C9', c: '#BFE3FF', ink: '#0B2244' },
  },
  sunrise: {
    label: 'Sunrise',
    // kurz nach Sonnenaufgang: Sonne ~9° vorne rechts, klares gold-rosa Licht,
    // sehr lange blaue Schatten, Himmel noch kühl, Gipfel leuchten an
    sky: { top: 0x1d3f80, mid: 0x7894c8, horizon: 0xffc58c, bottom: 0xe6d6cc, glow: 0xffb46a, stars: 0, moon: 0, clouds: 0.3 },
    // weniger Füll-Licht und Belichtung, Sonne etwas höher: Gelände bekommt
    // Licht und Schatten statt überall gleich hell (Wunsch des Besitzers)
    sun: { dir: [48, 15, -40], color: 0xffcf9c, intensity: 3.3 },
    hemi: { sky: 0x8aa3d6, ground: 0xb9aea8, intensity: 0.5 },
    fog: { color: 0xd9bfae, near: 150, far: 720 },
    exposure: 0.94,
    lamps: false,
    ui: { a: '#E8505B', b: '#2E3A8C', c: '#FFD3C4', ink: '#1A1430' },
  },
  sunset: {
    label: 'Sunset',
    // Sonnenuntergang: Sonne knapp über dem Horizont vorne links, tiefes
    // Orange, Himmel oben schon violett-blau, erste Lichter gehen an
    sky: { top: 0x1a2a5c, mid: 0x6a679f, horizon: 0xf3965a, bottom: 0x4a4466, glow: 0xff8a45, stars: 0.2, moon: 0, clouds: 0.38 },
    sun: { dir: [-62, 6, -66], color: 0xff9e62, intensity: 2.3 },
    hemi: { sky: 0x7a80b4, ground: 0x9a8086, intensity: 0.58 },
    fog: { color: 0xa98e98, near: 120, far: 640 },
    exposure: 0.86,
    lamps: true,
    ui: { a: '#FF8A3D', b: '#7A5BC7', c: '#FFD2A1', ink: '#2A1A3A' },
  },
  night: {
    label: 'Night',
    // Dunkler Himmel, viele Sterne, grosser Mond vor dem Fahrer; kaltes Mondlicht,
    // die Piste ist mit Flutlicht-Laternen beleuchtet
    sky: { top: 0x02050f, mid: 0x081430, horizon: 0x1c2c4c, bottom: 0x10182c, glow: 0xdde6ff, stars: 2, moon: 1, clouds: 0 },
    sun: { dir: [-20, 30, -80], color: 0xb4c4ff, intensity: 0.32 }, // über dem Tal: beim Fahren im Bild, nicht zu flach
    hemi: { sky: 0x3f5490, ground: 0x1a2238, intensity: 1.4 },
    fog: { color: 0x101a30, near: 70, far: 430 },
    exposure: 1.6,
    lamps: true,
    ui: { a: '#4C6BFF', b: '#0E1636', c: '#E6ECFF', ink: '#05081A' },
  },
};

Object.defineProperty(MOODS, 'goldenhour', {
  enumerable: false,
  value: {
    label: 'Golden hour',
    sky: { top: 0x22408a, mid: 0x7486c2, horizon: 0xffae62, bottom: 0xe9c6a2, glow: 0xffa040, stars: 0, moon: 0, clouds: 0.32 },
    sun: { dir: [-52, 13, -46], color: 0xffb468, intensity: 3.3 },
    hemi: { sky: 0x8796cc, ground: 0xc8a48a, intensity: 0.55 },
    fog: { color: 0xe3b48f, near: 190, far: 860 },
    exposure: 0.96,
    lamps: false,
    ui: { a: '#F2A33A', b: '#3A2E6E', c: '#FFE0B0', ink: '#24170F' },
  },
});

Object.defineProperty(MOODS, 'mega', {
  enumerable: false,
  value: {
    label: 'Late afternoon',
    sky: { top: 0x3d71a7, mid: 0x89b4d5, horizon: 0xe9c6a0, bottom: 0xe3caaa, glow: 0xffd295, stars: 0, moon: 0, clouds: 0.27 },
    sun: { dir: [-47, 26, -18], color: 0xffe0b4, intensity: 3.45 },
    hemi: { sky: 0xa9c9f0, ground: 0xb3a578, intensity: 1.06 },
    fog: { color: 0xc4c9bd, near: 210, far: 880 },
    exposure: 0.98,
    ui: { a: '#D95E35', b: '#263B4F', c: '#F7DEC0', ink: '#1C252D' },
  },
});

// City Air: Nacht über der Stadt – warmer Lichtschein am Horizont, weite Sicht
// (wenig Nebel), Flutlicht auf der Rampe. Nicht aufzählbar (nur für City Air).
Object.defineProperty(MOODS, 'city', {
  enumerable: false,
  value: {
    label: 'City night',
    sky: { top: 0x03060f, mid: 0x0c1428, horizon: 0x3a3442, bottom: 0x141622, glow: 0xffc7a0, stars: 0.5, moon: 1, clouds: 0 },
    sun: { dir: [-35, 22, -80], color: 0xc4d0ff, intensity: 0.75 },   // Mondlicht von schräg vorne: Rillen gut sichtbar
    hemi: { sky: 0x3f5490, ground: 0x2a2630, intensity: 0.95 },
    fog: { color: 0x1a1c28, near: 160, far: 1100 },
    exposure: 1.36,
    lamps: true,
    ui: { a: '#4C6BFF', b: '#0E1636', c: '#E6ECFF', ink: '#05081A' },
  },
});

// Alte Stimmungen (gespeicherte und geteilte Parks) → nächste Tageszeit.
// Nicht aufzählbar: Auswahl und Listen zeigen nur die vier neuen.
// Hill Street (enge Stadtstrasse): Sonne höher und von hinten die Strasse entlang,
// Schatten warm statt blau (sonst liegt die halbe Strasse im blauen Schatten)
Object.defineProperty(MOODS, 'street', {
  enumerable: false,
  value: {
    label: 'Golden afternoon',
    sky: { top: 0x3f7cc4, mid: 0x8bb6dc, horizon: 0xf3d6a6, bottom: 0xf1dcb8, glow: 0xffd49a, stars: 0, moon: 0, clouds: 0.45 },
    sun: { dir: [-22, 50, 34], color: 0xffdcaa, intensity: 3.5 },
    hemi: { sky: 0xc4cdd6, ground: 0xc9a77a, intensity: 0.95 },
    fog: { color: 0xe6cfa8, near: 140, far: 620 },
    exposure: 1.0,
    ui: { a: '#E0641E', b: '#F2B53C', c: '#FFE3BF', ink: '#2B1A0B' },
  },
});

// Gap Yard (Wunsch des Besitzers, Dez 2026): pinker Abendhimmel – Sonne tief vor
// dem Fahrer (die Line hinunter), Himmel oben violett, Horizont rosa, Schatten lila,
// eigene Strassenlampen der Map leuchten (keine Flutlichtmasten).
Object.defineProperty(MOODS, 'pinkdusk', {
  enumerable: false,
  value: {
    label: 'Pink dusk',
    sky: { top: 0x2a1f66, mid: 0x9a5aa8, horizon: 0xff8fb4, bottom: 0xf3b2c6, glow: 0xff9fc0, stars: 0.12, moon: 0, clouds: 0.5 },
    sun: { dir: [-30, 12, -80], color: 0xffb0c0, intensity: 3.1 },
    hemi: { sky: 0xb4a6e6, ground: 0xa87a8a, intensity: 0.8 },
    fog: { color: 0xe69ab6, near: 170, far: 900 },
    exposure: 0.95,
    lamps: false,
    ui: { a: '#FF5FA2', b: '#5B3FB8', c: '#FFD1E4', ink: '#2A0F2E' },
  },
});

export const MOOD_ALIAS = { golden: 'sunset', dusk: 'sunset', bluebird: 'day' };
for (const [old, key] of Object.entries(MOOD_ALIAS)) {
  Object.defineProperty(MOODS, old, { value: MOODS[key], enumerable: false });
}
/** Gültiger Stimmungs-Schlüssel (alte Namen werden umgeschrieben) */
export function canonicalMood(key) {
  if (MOOD_ALIAS[key]) return MOOD_ALIAS[key];
  return Object.prototype.hasOwnProperty.call(MOODS, key) && Object.keys(MOODS).includes(key) ? key : 'day';
}

/**
 * Die Lines. d = Meter ab Start (bergab), x = seitlicher Versatz zur
 * Pistenmitte (für Lanes nebeneinander). Jede Line hat ihren eigenen
 * Charakter: Breite, Grundneigung, Kurven und Ränder.
 *   width  Pistenbreite (m)
 *   slope  Grundgefälle (m pro m)
 *   curve  Kurven der Pistenmitte: [Amplitude m, Wellenlänge m, Phase]
 *   sides  'trees' (Wald dicht am Rand), 'bowl' (Schneewände), 'open' (weit, wenig Bäume)
 *   lift   Seite des Lifts (-1 links, 1 rechts)
 *   liftType 'chair' (Sessellift, Standard) oder 'tbar' (Schlepplift)
 *   inrun  [von, bis, Gefälle]: langer, steiler Anlauf (Schanze)
 */
export * from './maps/parts.js';

// Eingebaute Maps: jede Map hat ihre eigene Datei in js/maps/ (Regel des
// Besitzers) – Features, Gelände, Umgebung und Stimmung, so wie die Map sein
// muss. Kein gemeinsames Schema (keine erzwungenen Lines/Breiten/Bäume).
// Community- und eigene Parks (Park Builder) sind davon nicht betroffen.
// Kerbside (Stadt des Spiels): Spots einzeln, keine Open World (Entscheid des Besitzers)
export const LINES = [hillstreet, gapyard];

// Schnelleres Gameplay (Wunsch des Besitzers): das Tempo ist ~13 % höher,
// darum sind alle offiziellen Maps deutlich länger gezogen – Abstände,
// Jib-Längen, Abschnitte, Halle und Ziel. Kicker-Grössen (Tisch, Landung),
// Absprünge vor Rails, Lücken und Rampen bleiben gleich.
const MAP_STRETCH = 1.35;   // deutlich länger (Wunsch des Besitzers: 1.15 war kaum zu merken)
function stretchLine(L, k) {
  const s = (v) => Math.round(v * k * 10) / 10;
  L.finish = Math.round(L.finish * k);   // ganze Meter (wird auf der Karte angezeigt)
  L.end = s(L.end);
  if (L.inrun) L.inrun = [s(L.inrun[0]), s(L.inrun[1]), ...L.inrun.slice(2)];
  if (L.curve) L.curve = L.curve.map(([amp, wl, ph]) => [amp, s(wl), ph]);
  for (const f of L.features) {
    if (f.type === 'kicker') { f.lip = s(f.lip); continue; }
    if (f.d != null) f.d = s(f.d);
    if (f.start != null) f.start = s(f.start);
    if (f.length != null && f.type !== 'ball') f.length = s(f.length);
  }
}
for (const L of LINES) if (!L.noStretch) stretchLine(L, MAP_STRETCH);

// Neue Maps mit testOnly: nur auf dem Test-Link (Vercel-Vorschau) und lokal
// sichtbar, im Live-Spiel noch versteckt
// (auf der Park-Karte trotzdem zu sehen, aber gesperrt: "Coming soon")
export const LOCKED_LINES = [];
{
  const host = typeof location !== 'undefined' ? location.hostname : '';
  // Test-Link = jede Vercel-Vorschau (z. B. steezers-174jeq3a8-l3vin201.vercel.app),
  // aber nicht steezers.app und nicht die alte Live-Adresse steezersdev.vercel.app
  const test = !host || host === 'localhost' || host === '127.0.0.1'
    || (host.endsWith('.vercel.app') && host !== 'steezersdev.vercel.app');
  if (!test) for (let i = LINES.length - 1; i >= 0; i--) if (LINES[i].testOnly) LOCKED_LINES.unshift(...LINES.splice(i, 1));
}

// Eigene Parks (Park Builder, Community): zur Laufzeit registriert
const CUSTOM = new Map();
export function registerLine(def) {
  CUSTOM.set(def.id, def);
  return def;
}
export function lineById(id) {
  return CUSTOM.get(id) || LINES.find((l) => l.id === id) || LINES[0];
}

/** Gespeicherte Auswahl */
export function loadLineId() {
  try {
    return lineById(localStorage.getItem(STORAGE_KEY)).id;
  } catch (err) {
    return LINES[0].id;
  }
}

export function saveLineId(id) {
  try {
    localStorage.setItem(STORAGE_KEY, id);
  } catch (err) {
    // Speicher nicht verfügbar – Auswahl gilt nur für diese Sitzung
  }
}
