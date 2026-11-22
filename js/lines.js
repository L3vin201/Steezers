// ==========================================================================
// lines.js – die Parks (Lines) und ihre Stimmung (Tageszeit, Licht, Farben)
//
// Jede Line hat eigene Features und eine eigene Stimmung. park.js baut
// Gelände und Features aus der gewählten Line, main.js setzt Himmel,
// Sonne, Nebel und Umgebungslicht aus der Stimmung.
// Die Auswahl wird in localStorage gespeichert.
// ==========================================================================

const STORAGE_KEY = 'steezers.line.v1';

/**
 * Stimmungen. Farben als Hex-Zahl.
 * sky: Verlauf (bottom → horizon → mid → top), Sonnenhof (glow), Sterne (0..1), Wolken (0..1),
 *      moon (0..1): statt Sonne steht ein Mond am Himmel (Licht kommt von dort)
 * sun: Richtung (relativ zum Fahrer), Farbe, Stärke
 * ui: Farben für Karten, Parkkarte und Ladebildschirm (CSS)
 */
export const MOODS = {
  day: {
    label: 'Day',
    // klarer Wintertag: Sonne ~38° hoch und seitlich, kräftige Schatten,
    // tiefblauer Himmel, neutral weisses Licht
    sky: { top: 0x0f3f8f, mid: 0x3d78c8, horizon: 0xc6d8e8, bottom: 0xeef1f4, glow: 0xfff4e2, stars: 0, moon: 0, clouds: 0.15 },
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

// Skihalle: Tageslicht fällt durch das Glasdach (hoch, weich), helles Innenlicht,
// leichter Hallendunst statt Bergnebel. Nicht aufzählbar (nur für die Halle).
Object.defineProperty(MOODS, 'hall', {
  enumerable: false,
  value: {
    label: 'Hall',
    // Abenddämmerung draussen (durchs Glasdach), drinnen gedämpft und warm –
    // wie der erste Stand, nur ganz wenig heller (Wunsch des Besitzers)
    sky: { top: 0x16203d, mid: 0x3d3f63, horizon: 0xd88a5e, bottom: 0x24242e, glow: 0xffb27a, stars: 0.3, moon: 0, clouds: 0.25 },
    sun: { dir: [-55, 16, 35], color: 0xffa868, intensity: 1.35 },
    hemi: { sky: 0x5c6582, ground: 0x2e2f37, intensity: 0.9 },
    fog: { color: 0x3c3a46, near: 110, far: 520 },
    exposure: 1.16,
    noSnow: true,
    ui: { a: '#E39A5E', b: '#2A2F45', c: '#F3E3D3', ink: '#14161F' },
  },
});

// Timberline (Wunsch des Besitzers: goldener Abend): tiefe warme Sonne von
// schräg vorne, goldenes Licht auf dem Schnee, lange blaue Schatten, oben
// tiefblauer Himmel, goldener Horizont. Nicht aufzählbar (nur für Timberline).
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
export const K = {
  XS: { height: 0.9, length: 3.5, width: 6, landing: 24, speed: 9 },
  S: { height: 1.3, length: 4.5, width: 7, landing: 32, speed: 11.5 },
  M: { height: 2.1, length: 6.5, width: 9, landing: 44, speed: 13.8 },
  L: { height: 3.2, length: 9, width: 11, landing: 52, speed: 15 },
  XL: { height: 3.8, length: 10, width: 12, landing: 60, speed: 16 },
  XXL: { height: 4.6, length: 12, width: 14, landing: 70, speed: 17 },
  MEGA: { height: 5.4, length: 14, width: 16, landing: 82, speed: 18.2 },
  GIANT: { height: 8, length: 20, width: 20, landing: 150, speed: 21, landSlope: 0.72, knuckle: 7, curve: 1.45, maxSpeed: 23 },
  // Big Air (Park 04): XXXXXL – gleiche Kicker-Form, nur grösser (Absprung ~10.5 m)
  // City Air: kein Tempolimit, langer Table (gap 40 m) – man fliegt weit (Wunsch des Besitzers)
  TITAN: { height: 10.5, length: 26, width: 24, landing: 160, speed: 30, landSlope: 0.76, knuckle: 9, curve: 1.45, gap: 40 },
};
export const kicker = (id, num, name, size, lip, x = 0, extra = {}) => ({ id, type: 'kicker', num, name, lip, x, ...K[size], ...extra });
export const rail = (id, num, name, start, length, x = 0, extra = {}) => ({ id, type: 'rail', num, name, start, length, height: 0.85, x, ...extra });
export const box = (id, num, name, start, length, x = 0, extra = {}) => ({ id, type: 'box', num, name, start, length, height: 0.55, width: 0.7, x, ...extra });
export const tube = (id, num, name, start, length, x = 0, extra = {}) => ({ id, type: 'tube', num, name, start, length, height: 0.78, radius: 0.32, x, ...extra });
// Baumstamm: liegt flach im Schnee (Rail aus Holz, ohne Böcke und Rampe)
export const log = (id, num, name, start, length, x = 0, extra = {}) => rail(id, num, name, start, length, x, { log: true, height: 0.42, radius: 0.17, ...extra });
// Bank: Steilkurve, Wand auf der Seite side (-1 links, 1 rechts), Höhe am Rand
export const bank = (id, start, length, side = 'auto', height = 3) => ({ id, type: 'bank', num: '', name: 'Bank', start, length, side, height, x: 0 });
// Deck: erhöhte Schneeplattform mit Geländern (Rampe hoch, flach, Kante hinten)
export const deck = (id, start, length, x = 0, extra = {}) => ({ id, type: 'deck', num: '', name: 'Deck', start, length, height: 1.3, width: 5, x, ...extra });
// Rail auf einem Deck: startet auf der Plattform (Höhe über dem Hang inkl. Deck)
// und führt über die Kante nach unten
export const deckRail = (id, num, name, start, length, x, deckH = 1.3, extra = {}) => rail(id, num, name, start, length, x, {
  onDeck: true, profile: [[0, deckH + 0.5], [0.42, deckH + 0.5], [1, 0.7]], ...extra,
});

// Jib-Formen (Höhe der Oberkante über dem Hang an Anteil t der Länge)
export const KINK_DOWN = [[0, 1.0], [0.45, 1.0], [1, 0.35]];                 // flach, dann runter
export const DOWN_FLAT_DOWN = [[0, 1.2], [0.3, 0.8], [0.65, 0.8], [1, 0.3]];  // runter, flach, runter
export const A_FRAME = [[0, 0.5], [0.5, 1.1], [1, 0.45]];                     // rauf und runter
export const RAINBOW = [[0, 0.55], [0.22, 0.95], [0.5, 1.08], [0.78, 0.95], [1, 0.55]];
// Kicker-to-Rail: eigener kleiner Kicker mit Lücke vor einer hohen Rail
export const LAUNCH = (h = 1.5) => ({ launch: { h, len: 3.2 + h * 1.4, gap: 1.6 + h * 0.6 } });
// Runde Rail (Regenbogen) mit vielen Stützpunkten
export const ROUND = [[0, 0.62], [0.15, 0.9], [0.3, 1.08], [0.5, 1.16], [0.7, 1.08], [0.85, 0.9], [1, 0.62]];
export const THIN = { radius: 0.032 };
export const FAT = { radius: 0.09, height: 0.9 };
export const MEGA_FAT = { radius: 0.17, height: 0.95, friction: 0.9 };   // richtig dicke Rohre (Mega-Rails), bremsen mehr (Tempo bleibt in der Line konstant)
// Erhöhung für Jibs (Timberline): gekantet, ohne Geländer
const PAD_H = 2.0;   // breite Erhöhungen in Timberline (Abschnitt 3)
const PAD = { height: PAD_H, width: 6, sharp: true, noFence: true, ramp: 15, backLand: true };   // breit, gekantet; jeder Jib hat seinen eigenen Step oben
// Erhöhung für Jibs (Skyline): wie in Timberline gekantet, Höhe je Reihe
// Glasshouse: kleine Hügel mit Rail (gekantet, ohne Geländer)
const GH_HILL = { width: 4.4, sharp: true, noFence: true, ramp: 12, backLand: true };
const SKY_PAD = { width: 4.6, sharp: true, noFence: true, ramp: 15, backLand: true };
export const WIDE = { width: 1.4 };
export const NARROW = { width: 0.4 };

// Eingebaute Maps: werden komplett neu gebaut (Entscheid des Besitzers, Nov 2026).
// Timberline, Skyline, Glasshouse und Shape Lab sind gelöscht, bis zum Release
// kommen neue Maps (jede zuerst mit dem Besitzer planen). Bis dahin nur City Air.
// Community- und eigene Parks (Park Builder) sind davon nicht betroffen.
export const LINES = [
  {
    // City Air (Plan des Besitzers): City Big Air in einer modernen Schweizer
    // Stadt, nachts mit hohen Flutlichtmasten. Nur ein XXXXXL-Kicker auf einem
    // Stahlgerüst, Start vom Turm, lange Landung, Tribünen, Lift wieder hoch.
    id: 'bigair',
    num: '01',
    name: 'City Air',
    mood: 'city',
    style: 'City big air',
    level: 'Pro',
    alt: 1600,
    desc: 'A big air in the middle of the city: drop in from the scaffold tower under the floodlights, hit the biggest kicker in Steezers and stomp it in front of the crowd. Go big.',
    width: 40,
    slope: 0.2,
    curve: [],
    sides: 'open',
    treeDensity: 0,
    lift: -1,
    inrun: [12, 215, 0.55],   // Anlauf etwas kürzer (Wunsch des Besitzers)
    finish: 428,          // ×1.35 → 578 m: direkt am Ende der Landung (Kicker wird nicht gestreckt)
    end: 468,
    city: { from: -160, to: 1000, keep: 0.85 },
    liftType: 'elevator',  // statt Sessellift: Aufzug seitlich am Gerüst beim Start
    noArch: true,          // kein Zielbogen, dafür Zuschauer
    lampStrength: 0.42,    // Flutlicht auf der Rampe (nicht überbelichtet)
    features: [
      kicker('k1', '01', 'Big Air Kicker', 'TITAN', 275, 0),
    ],
  },
];

// Schnelleres Gameplay (Wunsch des Besitzers): das Tempo ist ~13 % höher,
// darum sind alle offiziellen Maps deutlich länger gezogen – Abstände,
// Jib-Längen, Abschnitte, Halle und Ziel. Kicker-Grössen (Tisch, Landung),
// Absprünge vor Rails, Lücken und Rampen bleiben gleich.
const MAP_STRETCH = 1.35;   // deutlich länger (Wunsch des Besitzers: 1.15 war kaum zu merken)
function stretchLine(L, k) {
  const s = (v) => Math.round(v * k * 10) / 10;
  L.treeScale = k;   // gleich dichter Wald auf der längeren Strecke
  L.finish = Math.round(L.finish * k);   // ganze Meter (wird auf der Karte angezeigt)
  L.end = s(L.end);
  for (const key of ['steeps', 'wide']) if (L[key]) L[key] = L[key].map(([a, b, ...r]) => [s(a), s(b), ...r]);
  if (L.inrun) L.inrun = [s(L.inrun[0]), s(L.inrun[1]), ...L.inrun.slice(2)];
  if (L.curve) L.curve = L.curve.map(([amp, wl, ph]) => [amp, s(wl), ph]);
  if (L.islands) L.islands = L.islands.map((i) => ({ ...i, d: s(i.d) }));
  if (L.hall) L.hall = { ...L.hall, from: s(L.hall.from), to: s(L.hall.to), bridges: (L.hall.bridges || []).map(s) };
  for (const f of L.features) {
    if (f.type === 'kicker') { f.lip = s(f.lip); continue; }
    if (f.d != null) f.d = s(f.d);
    if (f.start != null) f.start = s(f.start);
    if (f.length != null && f.type !== 'ball') f.length = s(f.length);
  }
}
for (const L of LINES) stretchLine(L, MAP_STRETCH);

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
export function customLines() {
  return [...CUSTOM.values()];
}

export function lineById(id) {
  return CUSTOM.get(id) || LINES.find((l) => l.id === id) || LINES[0];
}

export function moodOf(line) {
  return MOODS[line.mood];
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
