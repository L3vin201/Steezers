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
 * sky: Verlauf (bottom → horizon → mid → top), Sonnenhof (glow), Sterne (0..1),
 *      moon (0..1): statt Sonne steht ein Mond am Himmel (Licht kommt von dort)
 * sun: Richtung (relativ zum Fahrer), Farbe, Stärke
 * ui: Farben für Karten, Parkkarte und Ladebildschirm (CSS)
 */
export const MOODS = {
  golden: {
    label: 'Golden Hour',
    sky: { top: 0x3c64a6, mid: 0x93a6cc, horizon: 0xffc492, bottom: 0xf2dccb, glow: 0xffb878, stars: 0, moon: 0 },
    sun: { dir: [-62, 15, 34], color: 0xffb072, intensity: 3.1 },
    hemi: { sky: 0x9db3dc, ground: 0xffd8b6, intensity: 0.68 },
    fog: { color: 0xefcbb0, near: 110, far: 560 },
    exposure: 1.12,
    ui: { a: '#FF8A3D', b: '#7A5BC7', c: '#FFD2A1', ink: '#2A1A3A' },
  },
  dusk: {
    label: 'Blue Hour',
    sky: { top: 0x141a44, mid: 0x4a4996, horizon: 0xf29a98, bottom: 0x4f4d80, glow: 0xff9c8a, stars: 1, moon: 0 },
    sun: { dir: [-70, 5, 48], color: 0xff8676, intensity: 1.15 },
    hemi: { sky: 0x7d82dc, ground: 0x3c3f76, intensity: 1.2 },
    fog: { color: 0x6c68a6, near: 80, far: 470 },
    exposure: 1.28,
    lamps: true,
    ui: { a: '#4B3FB0', b: '#F07FA0', c: '#B9B6FF', ink: '#120E33' },
  },
  bluebird: {
    label: 'Bluebird',
    sky: { top: 0x1c5bb5, mid: 0x5b98de, horizon: 0xd3e7f3, bottom: 0xeef3f4, glow: 0xfff3dc, stars: 0, moon: 0 },
    sun: { dir: [-40, 62, 28], color: 0xfff3e0, intensity: 3.2 },
    hemi: { sky: 0x8fc0ff, ground: 0xf2efe8, intensity: 0.72 },
    fog: { color: 0xc9def0, near: 120, far: 600 },
    exposure: 1.14,
    ui: { a: '#1E7BE0', b: '#3FD0C9', c: '#BFE3FF', ink: '#0B2244' },
  },
  night: {
    label: 'Night',
    // Dunkler Himmel, viele Sterne, grosser Mond vor dem Fahrer; kaltes Mondlicht,
    // die Piste ist mit Flutlicht-Laternen beleuchtet
    sky: { top: 0x04071a, mid: 0x0f1840, horizon: 0x2c3c74, bottom: 0x161d3c, glow: 0xdde6ff, stars: 2, moon: 1 },
    sun: { dir: [-20, 13, -80], color: 0xa9b8ff, intensity: 1.05 }, // tief über dem Tal: beim Fahren im Bild
    hemi: { sky: 0x5b70c4, ground: 0x1d2448, intensity: 1.3 },
    fog: { color: 0x131b3a, near: 70, far: 430 },
    exposure: 1.38,
    lamps: true,
    ui: { a: '#4C6BFF', b: '#0E1636', c: '#E6ECFF', ink: '#05081A' },
  },
};

/**
 * Die Lines. d = Meter ab Start (bergab), x = seitlicher Versatz zur
 * Pistenmitte (für Lanes nebeneinander). Jede Line hat ihren eigenen
 * Charakter: Breite, Grundneigung, Kurven und Ränder.
 *   width  Pistenbreite (m)
 *   slope  Grundgefälle (m pro m)
 *   curve  Kurven der Pistenmitte: [Amplitude m, Wellenlänge m, Phase]
 *   sides  'trees' (Wald dicht am Rand), 'bowl' (Schneewände), 'open' (weit, wenig Bäume)
 *   lift   Seite des Sessellifts (-1 links, 1 rechts)
 */
const K = {
  S: { height: 1.3, length: 4.5, width: 7, landing: 32, speed: 10 },
  M: { height: 2.1, length: 6.5, width: 9, landing: 44, speed: 12 },
  L: { height: 3.2, length: 9, width: 11, landing: 52, speed: 13 },
  XL: { height: 3.8, length: 10, width: 12, landing: 60, speed: 14 },
  XXL: { height: 4.6, length: 12, width: 14, landing: 70, speed: 15 },
  MEGA: { height: 5.4, length: 14, width: 16, landing: 82, speed: 16 },
};
const kicker = (id, num, name, size, lip, x = 0, extra = {}) => ({ id, type: 'kicker', num, name, lip, x, ...K[size], ...extra });
const rail = (id, num, name, start, length, x = 0, extra = {}) => ({ id, type: 'rail', num, name, start, length, height: 0.85, x, ...extra });
const box = (id, num, name, start, length, x = 0, extra = {}) => ({ id, type: 'box', num, name, start, length, height: 0.55, width: 0.7, x, ...extra });

export const LINES = [
  {
    id: 'grauhorn',
    num: '01',
    name: 'Grauhorn',
    mood: 'golden',
    style: 'Slopestyle',
    level: 'Medium',
    alt: 2412,
    desc: 'A full slopestyle course: a rail section with choices up top, then five jumps that keep growing.',
    width: 40,
    slope: 0.22,
    curve: [[26, 760, 0.4], [8, 260, 1.7]],
    sides: 'trees',
    lift: -1,
    finish: 1010,
    end: 1100,
    features: [
      box('b1', '01', 'Box', 70, 12, -8),
      rail('r1', '02', 'Flat Rail', 70, 14, 8),
      rail('r2', '03', 'Down Rail', 160, 16, 0, { height: 1.15, drop: 0.6 }),
      box('b2', '04', 'Down Box', 245, 18, -9, { height: 0.9, drop: 0.4 }),
      rail('r3', '05', 'Long Rail', 245, 18, 9),
      kicker('k1', '06', 'Kicker S', 'S', 365),
      kicker('k2', '07', 'Kicker M', 'M', 475),
      kicker('k3', '08', 'Kicker L', 'L', 600),
      kicker('k4', '09', 'Kicker L Left', 'L', 740, -10),
      kicker('k4b', '10', 'Kicker L Right', 'L', 740, 10),
      kicker('k5', '11', 'Kicker XL', 'XL', 885),
    ],
  },
  {
    id: 'eisbach',
    num: '02',
    name: 'Eisbach',
    mood: 'dusk',
    style: 'Jib street',
    level: 'Easy',
    alt: 2150,
    desc: 'A narrow jib street through the forest under the lights. Rail after rail, two small kickers.',
    width: 24,
    slope: 0.17,
    curve: [[30, 430, 0], [10, 170, 2.1]],
    sides: 'trees',
    lift: 1,
    finish: 930,
    end: 1020,
    features: [
      box('b1', '01', 'Box', 60, 12),
      rail('r1', '02', 'Flat Rail', 125, 16),
      box('b2', '03', 'Box Left', 192, 14, -5),
      rail('r2', '04', 'Rail Right', 192, 14, 5),
      rail('r3', '05', 'Down Rail', 265, 16, 0, { height: 1.25, drop: 0.7 }),
      kicker('k1', '06', 'Kicker S', 'S', 355),
      box('b3', '07', 'Down Box', 430, 18, 0, { height: 0.9, drop: 0.4 }),
      rail('r4', '08', 'Long Rail', 500, 22, 0, { height: 0.9 }),
      box('b4', '09', 'Box Right', 578, 12, 5),
      rail('r5', '10', 'Down Rail Left', 578, 14, -5, { height: 1.15, drop: 0.6 }),
      kicker('k2', '11', 'Kicker M', 'M', 675),
      rail('r6', '12', 'Down Rail', 770, 18, 0, { height: 1.1, drop: 0.5 }),
      box('b5', '13', 'Long Box', 840, 20, 0),
    ],
  },
  {
    id: 'bigsky',
    num: '03',
    name: 'Big Sky',
    mood: 'bluebird',
    style: 'Open lanes',
    level: 'Hard',
    alt: 2690,
    desc: 'A wide open bowl in full sun. Pick your lane: jumps side by side, rails between them.',
    width: 64,
    slope: 0.24,
    curve: [[40, 980, 1.1]],
    sides: 'bowl',
    lift: 1,
    finish: 1000,
    end: 1090,
    features: [
      kicker('k1', '01', 'Kicker M Left', 'M', 110, -15),
      kicker('k1b', '02', 'Kicker M Right', 'M', 110, 15),
      box('b1', '03', 'Box', 210, 14, -16),
      rail('r1', '04', 'Flat Rail', 210, 16, 0),
      kicker('k2', '05', 'Kicker L', 'L', 335),
      kicker('k3', '06', 'Kicker L Left', 'L', 470, -15),
      kicker('k3b', '07', 'Kicker L Right', 'L', 470, 15),
      rail('r2', '08', 'Down Rail', 575, 16, -10, { height: 1.15, drop: 0.6 }),
      box('b2', '09', 'Box', 575, 16, 10),
      kicker('k4', '10', 'Kicker XL', 'XL', 705),
      kicker('k5', '11', 'Kicker XL Left', 'XL', 860, -15),
      kicker('k5b', '12', 'Kicker XL Right', 'XL', 860, 15),
    ],
  },
  {
    id: 'mondhorn',
    num: '04',
    name: 'Mondhorn',
    mood: 'night',
    style: 'Big mountain',
    level: 'Expert',
    alt: 2840,
    desc: 'A steep night run under the moon. Giant kickers, a rail break, and the Mega Kicker at the end.',
    width: 46,
    slope: 0.27,
    curve: [[22, 620, 2.4]],
    sides: 'bowl',
    lift: -1,
    finish: 1085,
    end: 1175,
    features: [
      kicker('k1', '01', 'Kicker L', 'L', 125),
      kicker('k2', '02', 'Kicker XL', 'XL', 265),
      rail('r1', '03', 'Rail', 380, 18, 0, { height: 1.0 }),
      kicker('k3', '04', 'Kicker XXL', 'XXL', 490),
      box('b1', '05', 'Box Left', 620, 16, -10),
      rail('r2', '06', 'Down Rail Right', 620, 16, 10, { height: 1.15, drop: 0.6 }),
      kicker('k4', '07', 'Kicker XXL', 'XXL', 750),
      kicker('k5', '08', 'Mega Kicker', 'MEGA', 920),
    ],
  },
];

export function lineById(id) {
  return LINES.find((l) => l.id === id) || LINES[0];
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
