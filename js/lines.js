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
    sun: { dir: [48, 9, -40], color: 0xffd0a2, intensity: 2.9 },
    hemi: { sky: 0x9cb4e0, ground: 0xd8d0ca, intensity: 0.75 },
    fog: { color: 0xe1c9b8, near: 150, far: 720 },
    exposure: 1.12,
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
  S: { height: 1.3, length: 4.5, width: 7, landing: 32, speed: 10 },
  M: { height: 2.1, length: 6.5, width: 9, landing: 44, speed: 12 },
  L: { height: 3.2, length: 9, width: 11, landing: 52, speed: 13 },
  XL: { height: 3.8, length: 10, width: 12, landing: 60, speed: 14 },
  XXL: { height: 4.6, length: 12, width: 14, landing: 70, speed: 15 },
  MEGA: { height: 5.4, length: 14, width: 16, landing: 82, speed: 16 },
  GIANT: { height: 8, length: 20, width: 20, landing: 150, speed: 21, landSlope: 0.72, knuckle: 7, curve: 1.45, maxSpeed: 23 },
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
export const MEGA_FAT = { radius: 0.17, height: 0.95, friction: 1.9 };   // richtig dicke Rohre (Mega-Rails), bremsen mehr (Tempo bleibt in der Line konstant)
// Erhöhung für Jibs (Timberline): gekantet, ohne Geländer
const PAD_D = 762;   // genug Abstand zur Landung des XXL-Kickers
const PAD_H = 3.0;
const PAD = { height: PAD_H, width: 4.6, sharp: true, noFence: true, ramp: 15, kick: 3.0, lipUp: 0.3, backLand: true };   // Kante tiefer als die Jibs
export const WIDE = { width: 1.4 };
export const NARROW = { width: 0.4 };

// Eingebaute Maps: werden gerade komplett neu gebaut (Wald-Run, Halfpipe,
// Big Mountain …). Bis dahin nur ein leerer Übungshang, damit das Spiel startet.
// Community- und eigene Parks (Park Builder) sind davon nicht betroffen.
// Eingebaute Maps (werden nach und nach neu gebaut). Community- und eigene
// Parks (Park Builder) sind davon nicht betroffen.
export const LINES = [
  {
    // Wald-Run: flowiger Weg durch einen grossen Tannenwald bei Sonnenaufgang.
    // Bauminseln mitten im Weg, Banks in den Kurven, steile Abschnitte,
    // Baumstämme, verschiedene Rails (auch Rail-zu-Rail), Kicker, Deck-Finale.
    // Spuren: links x ≈ -5, Mitte 0, rechts x ≈ 5
    id: 'timberline',
    photo: 'assets/parks/timberline.jpg',   // Foto für die Park-Wand
    num: '01',
    name: 'Timberline',
    mood: 'sunrise',
    style: 'Forest run',
    level: 'Medium',
    alt: 2050,
    desc: 'Forest run at sunrise: long tube and a big kicker, then a tree line splits the run into a fat-rail line and a kicker line, a triple kicker onto a mega box, a drop gap and three huge kickers to the finish.',
    width: 20,
    slope: 0.2,
    curve: [[30, 620, 0.6], [8, 260, 2.2]],
    sides: 'forest',
    lift: -1,
    finish: 1375,
    end: 1465,
    // Gefälle: flacher Start, steil für Tempo, steil nach dem ersten Kicker,
    // langer flacherer Mittelteil (zwei Wege), Drop hinter den Doppel-Kickern
    steeps: [[6, 16, 0.08, 4], [20, 62, 0.42, 8], [118, 152, 0.36, 8], [246, 270, 0.42, 6], [282, 590, 0.12, 12],
      [590, 618, 0.62, 3], [620, 650, 0.42, 6], [853, 935, 0.62, 2], [1048, 1082, 0.42, 6], [1188, 1222, 0.42, 6]],
    // breit, wo zwei Wege nebeneinander liegen
    wide: [[290, 600, 21, 18], [740, 822, 15, 12], [818, 880, 15, 12]],
    // Baumreihe in der Mitte: links Rail-Line, rechts Kicker-Line
    islands: Array.from({ length: 38 }, (_, i) => ({ d: 316 + i * 7, x: 0, r: i === 0 || i === 37 ? 4.6 : 4 })),
    features: [
      // --- 1: Start, steil, lange Tube, grosser Kicker
      tube('t1', '01', 'Long Tube', 70, 42, 0, { radius: 0.42, height: 0.85 }),
      kicker('k1', '02', 'Big Kicker', 'L', 180),
      // --- 2: links fette Rails in einer Linie; Transfers: von A (höher) über 3 m Lücke auf B (tiefer, ohne Absprung)
      rail('r1', '03', 'Mega Rail', 310, 24, -11, MEGA_FAT),
      rail('r2', '04', 'Transfer A', 360, 12, -11, { ...MEGA_FAT, height: 1.1 }),
      rail('r3', '05', 'Transfer B', 375, 14, -11, { ...MEGA_FAT, height: 0.75, noStep: true }),
      rail('r6', '06', 'Kinked Mega Rail', 420, 20, -11, { ...MEGA_FAT, profile: KINK_DOWN }),
      rail('r7', '07', 'Transfer A', 470, 12, -11, { ...MEGA_FAT, height: 1.1 }),
      rail('r8', '08', 'Transfer B', 485, 14, -11, { ...MEGA_FAT, height: 0.75, noStep: true }),
      rail('r9', '09', 'Down Rail', 530, 18, -11, { ...MEGA_FAT, height: 1.2, drop: 0.6 }),
      // --- 2: rechts Kicker-Line
      kicker('k2', '10', 'Kicker M', 'M', 330, 12.5),
      kicker('k3', '11', 'Kicker L', 'L', 410, 12.5),
      kicker('k4', '12', 'Kicker L', 'L', 490, 12.5),
      // Absprung auf eine fette Rail, die nach oben geht; dahinter steil runter (vom Rail-Ende abspringen)
      rail('r10', '13', 'Up Rail Drop', 565, 22, 12.5, { ...MEGA_FAT, friction: 0.5, ...LAUNCH(0.8), profile: [[0, 0.75], [1, 2.6]] }),
      // --- 3: zusammen: XXL, dann drei grosse Jibs, jeder auf einer eigenen
      // gekanteten Erhöhung, dazwischen Gassen zum Durchfahren (Plan des Besitzers)
      kicker('k6', '14', 'XXL Kicker', 'XXL', 670),
      // Die Auffahrt jeder Erhöhung ist der Absprung (kein extra Kicker), die Jibs beginnen nach einer kleinen Lücke (4.5 m)
      // links: Tube: flach, Knick mit Lücke, dann runter (bleibt über der Erhöhung)
      deck('p1', PAD_D, 34, -8.5, PAD),
      tube('t2', '15', 'Kink Gap Tube', PAD_D + 4.5, 27, -8.5, { radius: 0.45, parts: 2, gap: 3, padH: PAD_H, noStep: true,
        profile: [[0, PAD_H + 1.25], [0.448, PAD_H + 1.25], [0.552, PAD_H + 0.95], [1, PAD_H + 0.55]] }),
      // Mitte: Regenbogen-Rail, ganz auf der Erhöhung
      deck('p2', PAD_D, 31, 0, PAD),
      rail('r11', '16', 'Rainbow Rail', PAD_D + 4.5, 24, 0, { ...MEGA_FAT, padH: PAD_H, noStep: true,
        profile: [[0, PAD_H + 1.0], [0.15, PAD_H + 1.45], [0.3, PAD_H + 1.78], [0.5, PAD_H + 1.92], [0.7, PAD_H + 1.78], [0.85, PAD_H + 1.45], [1, PAD_H + 1.0]] }),
      // rechts: Rail mit Lücke, das zweite Stück liegt tiefer (beide auf der Erhöhung)
      deck('p3', PAD_D, 34, 8.5, PAD),
      rail('r12', '17', 'Gap Rail', PAD_D + 4.5, 27, 8.5, { ...MEGA_FAT, parts: 2, gap: 3.5, padH: PAD_H, noStep: true,
        profile: [[0, PAD_H + 1.3], [0.44, PAD_H + 1.3], [0.56, PAD_H + 0.65], [1, PAD_H + 0.65]] }),
      // --- 4: zwei Kicker, Mitte frei über den Drop, dann drei riesige Kicker
      kicker('k7', '18', 'Drop Kicker', 'M', 850, -7),
      kicker('k8', '19', 'Drop Kicker', 'M', 850, 7),
      kicker('k9', '20', 'Mega Kicker', 'MEGA', 960),
      kicker('k10', '21', 'Mega Kicker', 'MEGA', 1100),
      kicker('k11', '22', 'Mega Kicker', 'MEGA', 1240),
    ],
  },
  {
    // Big-Air-Park über der Baumgrenze bei Sonnenuntergang: Start vom Turm,
    // Warm-up, drei Lines nach Schwierigkeit (blau/rot/schwarz), Step-down,
    // zwei Mega-Kicker und der Giant als Big Air vor dem Ziel
    id: 'skyline',
    photo: 'assets/parks/skyline.jpg',   // Foto für die Park-Wand
    num: '02',
    name: 'Skyline',
    mood: 'sunset',
    style: 'Big air park',
    level: 'Hard',
    alt: 2680,
    desc: 'Open big air park above the tree line at sunset: drop in from the start tower, pick your line – blue, red or black – then a step-down, two mega kickers and the giant big air to the finish.',
    width: 30,
    slope: 0.22,
    curve: [[18, 760, 0.3]],
    sides: 'open',
    lift: -1,
    finish: 1150,
    end: 1240,
    // steiler Drop-in vom Startturm, flacher Warm-up, Step-down (Gelände bricht ab)
    steeps: [[8, 55, 0.45, 8], [60, 95, 0.2, 8], [586, 628, 0.58, 4]],
    // die drei Lines brauchen Platz
    wide: [[175, 505, 31, 25]],
    // Schneewälle zwischen den Lines
    dividers: [-10.5, 8.5],
    // farbige Tore über dem Eingang jeder Line
    laneSigns: [
      { x: -19, d: 205, w: 13, color: 0x2463d6 },
      { x: -2, d: 205, w: 15, color: 0xd6342b },
      { x: 19, d: 205, w: 16, color: 0x16181c },
    ],
    features: [
      // --- Warm-up
      kicker('s1', '01', 'Warm-up S', 'S', 120, -8),
      kicker('s2', '02', 'Warm-up S', 'S', 120, 8),
      // --- Blaue Line (links)
      kicker('b1', '03', 'Blue S', 'S', 250, -19),
      kicker('b2', '04', 'Blue M', 'M', 345, -19),
      kicker('b3', '05', 'Blue M', 'M', 440, -19),
      // --- Rote Line (Mitte)
      kicker('r1', '06', 'Red M', 'M', 250, -2),
      kicker('r2', '07', 'Red L', 'L', 345, -2),
      kicker('r3', '08', 'Red L', 'L', 440, -2),
      // --- Schwarze Line (rechts)
      kicker('k1', '09', 'Black XL', 'XL', 250, 19),
      kicker('k2', '10', 'Black XL', 'XL', 345, 19),
      kicker('k3', '11', 'Black XXL', 'XXL', 440, 19),
      // --- zusammen: Step-down (hinter dem Kicker bricht das Gelände ab)
      kicker('sd', '12', 'Step-down', 'L', 580),
      // --- Finale: zwei Mega-Kicker, dann der Giant
      kicker('m1', '13', 'Mega Kicker', 'MEGA', 720),
      kicker('m2', '14', 'Mega Kicker', 'MEGA', 830),
      kicker('g1', '15', 'Giant Big Air', 'GIANT', 990),
    ],
  },
];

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
