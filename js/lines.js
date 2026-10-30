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

/** Die Lines. Feature-Werte wie bisher in park.js (d = Meter ab Start). */
export const LINES = [
  {
    id: 'grauhorn',
    num: '01',
    name: 'Grauhorn',
    mood: 'golden',
    style: 'Mixed',
    level: 'Medium',
    alt: 2412,
    desc: 'The classic. Three kickers that grow, a box and a rail in between.',
    finish: 440,
    end: 470,
    features: [
      { id: 'k1', type: 'kicker', num: '01', name: 'Kicker S', lip: 72, length: 4.5, height: 1.3, width: 7, landing: 32, speed: 10 },
      { id: 'box', type: 'box', num: '02', name: 'Box', start: 138, length: 12, height: 0.5, width: 0.7 },
      { id: 'k2', type: 'kicker', num: '03', name: 'Kicker M', lip: 205, length: 6.5, height: 2.1, width: 9, landing: 44, speed: 12 },
      { id: 'rail', type: 'rail', num: '04', name: 'Rail', start: 272, length: 14, height: 0.8 },
      { id: 'k3', type: 'kicker', num: '05', name: 'Kicker L', lip: 350, length: 9, height: 3.2, width: 11, landing: 52, speed: 13 },
    ],
  },
  {
    id: 'eisbach',
    num: '02',
    name: 'Eisbach',
    mood: 'dusk',
    style: 'Jib line',
    level: 'Easy',
    alt: 2150,
    desc: 'Rails and boxes under the lights, one kicker in the middle.',
    finish: 405,
    end: 435,
    features: [
      { id: 'b1', type: 'box', num: '01', name: 'Box', start: 62, length: 12, height: 0.5, width: 0.7 },
      { id: 'r1', type: 'rail', num: '02', name: 'Flat Rail', start: 124, length: 16, height: 0.8 },
      { id: 'k1', type: 'kicker', num: '03', name: 'Kicker M', lip: 200, length: 6.5, height: 2.1, width: 9, landing: 44, speed: 12 },
      { id: 'b2', type: 'box', num: '04', name: 'Down Box', start: 268, length: 18, height: 0.9, width: 0.7, drop: 0.4 },
      { id: 'r2', type: 'rail', num: '05', name: 'Down Rail', start: 334, length: 16, height: 1.25, drop: 0.7 },
    ],
  },
  {
    id: 'bigsky',
    num: '03',
    name: 'Big Sky',
    mood: 'bluebird',
    style: 'Big air',
    level: 'Hard',
    alt: 2690,
    desc: 'Big kickers in full sun. Bring speed and land clean.',
    finish: 470,
    end: 500,
    features: [
      { id: 'k1', type: 'kicker', num: '01', name: 'Kicker M', lip: 78, length: 6.5, height: 2.1, width: 9, landing: 44, speed: 12 },
      { id: 'k2', type: 'kicker', num: '02', name: 'Kicker L', lip: 170, length: 9, height: 3.2, width: 11, landing: 52, speed: 13 },
      { id: 'r1', type: 'rail', num: '03', name: 'Down Rail', start: 262, length: 14, height: 1.15, drop: 0.6 },
      { id: 'k3', type: 'kicker', num: '04', name: 'Kicker XL', lip: 345, length: 10, height: 3.8, width: 12, landing: 60, speed: 14 },
    ],
  },
  {
    id: 'mondhorn',
    num: '04',
    name: 'Mondhorn',
    mood: 'night',
    style: 'Mega air',
    level: 'Expert',
    alt: 2840,
    desc: 'Night session under the moon. Three giant kickers – the last one is huge.',
    finish: 560,
    end: 590,
    features: [
      { id: 'k1', type: 'kicker', num: '01', name: 'Kicker XL', lip: 90, length: 10, height: 3.8, width: 12, landing: 60, speed: 14 },
      { id: 'k2', type: 'kicker', num: '02', name: 'Kicker XXL', lip: 210, length: 12, height: 4.6, width: 14, landing: 70, speed: 15 },
      { id: 'r1', type: 'rail', num: '03', name: 'Rail', start: 320, length: 16, height: 0.9 },
      { id: 'k3', type: 'kicker', num: '04', name: 'Mega Kicker', lip: 430, length: 14, height: 5.4, width: 16, landing: 82, speed: 16 },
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
