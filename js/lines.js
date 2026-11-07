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
    hemi: { sky: 0x9cc3ea, ground: 0xd9dde1, intensity: 0.36 },
    fog: { color: 0xc4d5e5, near: 160, far: 750 },
    exposure: 0.8,
    ui: { a: '#1E7BE0', b: '#3FD0C9', c: '#BFE3FF', ink: '#0B2244' },
  },
  sunrise: {
    label: 'Sunrise',
    // kurz nach Sonnenaufgang: Sonne ~9° vorne rechts, klares gold-rosa Licht,
    // sehr lange blaue Schatten, Himmel noch kühl, Gipfel leuchten an
    sky: { top: 0x1d3f80, mid: 0x7894c8, horizon: 0xffc58c, bottom: 0xe6d6cc, glow: 0xffb46a, stars: 0, moon: 0, clouds: 0.3 },
    sun: { dir: [48, 9, -40], color: 0xffba80, intensity: 2.9 },
    hemi: { sky: 0x8aa2d6, ground: 0xcfc2bb, intensity: 0.3 },
    fog: { color: 0xe1c9b8, near: 150, far: 720 },
    exposure: 0.92,
    lamps: false,
    ui: { a: '#E8505B', b: '#2E3A8C', c: '#FFD3C4', ink: '#1A1430' },
  },
  sunset: {
    label: 'Sunset',
    // Sonnenuntergang: Sonne knapp über dem Horizont vorne links, tiefes
    // Orange, Himmel oben schon violett-blau, erste Lichter gehen an
    sky: { top: 0x1a2a5c, mid: 0x6a679f, horizon: 0xf3965a, bottom: 0x4a4466, glow: 0xff8a45, stars: 0.2, moon: 0, clouds: 0.38 },
    sun: { dir: [-62, 6, -66], color: 0xff9656, intensity: 2.1 },
    hemi: { sky: 0x6f7cb6, ground: 0x8f7a7e, intensity: 0.42 },
    fog: { color: 0xa98e98, near: 120, far: 640 },
    exposure: 1.0,
    lamps: true,
    ui: { a: '#FF8A3D', b: '#7A5BC7', c: '#FFD2A1', ink: '#2A1A3A' },
  },
  night: {
    label: 'Night',
    // Dunkler Himmel, viele Sterne, grosser Mond vor dem Fahrer; kaltes Mondlicht,
    // die Piste ist mit Flutlicht-Laternen beleuchtet
    sky: { top: 0x02050f, mid: 0x081430, horizon: 0x1c2c4c, bottom: 0x10182c, glow: 0xdde6ff, stars: 2, moon: 1, clouds: 0 },
    sun: { dir: [-20, 30, -80], color: 0xb4c4ff, intensity: 0.32 }, // über dem Tal: beim Fahren im Bild, nicht zu flach
    hemi: { sky: 0x3f5490, ground: 0x1a2238, intensity: 1.0 },
    fog: { color: 0x101a30, near: 70, far: 430 },
    exposure: 1.38,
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
export const WIDE = { width: 1.4 };
export const NARROW = { width: 0.4 };

export const LINES = [
  {
    id: 'grauhorn',
    num: '01',
    name: 'Ridgeline',
    mood: 'day',
    style: 'Slopestyle',
    level: 'Medium',
    alt: 2412,
    desc: 'A wide slopestyle course with three lines side by side: jibs on the left, a kicker line that grows to XXL in the middle, a mix on the right. A feature every few seconds.',
    width: 64,
    dividers: [-9.5, 9.5],       // Schneewälle zwischen den Lines
    slope: 0.22,
    curve: [[22, 820, 0.4], [6, 280, 1.7]],
    sides: 'trees',
    lift: -1,
    finish: 1075,
    end: 1165,
    // Drei feste Spuren (Flow: alle ~3–4 s ein Feature, Abstände nach jeder
    // Landung passend zum nächsten Anlauf):
    //   links  x = -19  Jib-Line (Rails, Boxen, Tubes, später zwei Kicker)
    //   Mitte  x =   0  Kicker-Line (wächst von S bis XXL)
    //   rechts x =  19  gemischt (Boxen und Kicker abwechselnd)
    features: [
      // --- links: Jib-Line
      box('b1', '01', 'Box', 48, 12, -19),
      rail('r1', '02', 'Flat Rail', 98, 16, -19, THIN),
      rail('r2', '03', 'Kinked Rail', 150, 20, -19, { profile: KINK_DOWN }),
      rail('r3', '04', 'Gap Rail', 208, 18, -19, { parts: 3, gap: 1.6 }),
      deck('d1', 258, 10, -19),
      deckRail('r5', '05', 'Deck Rail', 259, 22, -19),
      tube('t1', '06', 'Tube', 318, 14, -19),
      box('b4', '07', 'A-Frame Box', 370, 16, -19, { profile: A_FRAME }),
      kicker('k2', '08', 'Kicker M Left', 'M', 435, -19),
      rail('r6', '09', 'C-Rail', 520, 16, -19, { height: 0.95, bend: 2.2 }),
      rail('r8', '10', 'Gap Rail', 575, 18, -19, { parts: 2, gap: 2.2 }),
      kicker('k5', '11', 'Kicker L Left', 'L', 640, -19),
      rail('r9', '12', 'Mega Rail', 735, 30, -19),
      tube('t4', '13', 'Long Tube', 805, 20, -19),
      box('b8', '14', 'Rainbow Box', 865, 18, -19, { profile: RAINBOW, ...WIDE }),
      // --- Mitte: Kicker-Line
      rail('r4', '15', 'Kicker to Rail', 52, 14, 0, { height: 1.7, ...LAUNCH(1.4) }),
      kicker('k1', '16', 'Kicker S', 'S', 120),
      kicker('k3', '17', 'Kicker M', 'M', 190),
      kicker('k4', '18', 'Kicker L', 'L', 275),
      box('b5', '19', 'Box', 370, 14, 0, WIDE),
      kicker('k6', '20', 'Kicker L', 'L', 410),
      kicker('k7', '21', 'Kicker XL', 'XL', 510),
      tube('t3', '22', 'Tube', 612, 18, 0),
      kicker('k8', '23', 'Kicker XL', 'XL', 665),
      kicker('k9', '24', 'Kicker XXL', 'XXL', 770),
      deck('d2', 872, 12, 0),
      deckRail('r10', '25', 'Deck Rail', 873, 28, 0),
      // --- rechts: gemischt
      tube('t2', '26', 'Tube', 48, 12, 19),
      box('b2', '27', 'Wide Box', 98, 16, 19, WIDE),
      kicker('k10', '28', 'Kicker S Right', 'S', 165, 19),
      box('b3', '29', 'Rainbow Box', 230, 18, 19, { profile: RAINBOW, ...WIDE }),
      kicker('k11', '30', 'Kicker M Right', 'M', 300, 19),
      rail('r7', '31', 'Down-Flat-Down', 385, 22, 19, { profile: DOWN_FLAT_DOWN }),
      kicker('k12', '32', 'Kicker L Right', 'L', 450, 19),
      box('b6', '33', 'Long Box', 545, 20, 19, WIDE),
      kicker('k13', '34', 'Kicker M Right', 'M', 610, 19),
      rail('r11', '35', 'Round Rail', 695, 16, 19, { profile: ROUND, ...LAUNCH(1.1) }),
      kicker('k14', '36', 'Kicker XL Right', 'XL', 755, 19),
      box('b7', '37', 'Box', 860, 16, 19),
    ],
  },
  {
    id: 'eisbach',
    num: '02',
    name: 'Lantern Lane',
    mood: 'sunset',
    style: 'Jib street',
    level: 'Easy',
    alt: 2150,
    desc: 'A jib street through the forest under the lights: two jib lanes side by side, small kickers across the whole street in between.',
    width: 34,
    dividers: [0],       // Schneewälle zwischen den Lines
    slope: 0.17,
    curve: [[26, 470, 0], [6, 230, 2.1]],
    sides: 'trees',
    lift: 1,
    finish: 930,
    end: 1020,
    features: [
      // Zwei Jib-Spuren (x = -7 / 7), dazwischen Kicker über die ganze Strasse (x = 0)
      box('b1', '01', 'Box', 45, 12, -7),
      tube('t1', '02', 'Tube', 45, 12, 7),
      rail('r1', '03', 'Thin Rail', 95, 16, -7, THIN),
      box('b2', '04', 'Wide Box', 95, 16, 7, WIDE),
      rail('r2', '05', 'Kinked Rail', 148, 20, -7, { profile: KINK_DOWN }),
      box('b3', '06', 'A-Frame Box', 148, 18, 7, { profile: A_FRAME }),
      kicker('k1', '07', 'Kicker S Left', 'S', 210, -7),
      kicker('k1b', '07b', 'Kicker S Right', 'S', 210, 7),
      rail('r3', '08', 'Gap Rail', 278, 18, -7, { parts: 3, gap: 1.6 }),
      rail('r4', '09', 'Down-Flat-Down', 278, 22, 7, { profile: DOWN_FLAT_DOWN }),
      rail('r5', '10', 'C-Rail', 335, 18, -7, { height: 0.9, bend: 2.2 }),
      box('b4', '11', 'Rainbow Box', 335, 18, 7, { profile: RAINBOW, ...WIDE }),
      tube('t2', '12', 'Fat Tube', 390, 14, -7),
      rail('r6', '13', 'Rail', 390, 16, 7),
      kicker('k2', '14', 'Kicker M Left', 'M', 450, -8),
      kicker('k2b', '14b', 'Kicker S Right', 'S', 450, 8),
      rail('r7', '15', 'Kicker to Mega Rail', 535, 38, -7, { height: 1.45, ...LAUNCH(1.2) }),
      box('b7', '15b', 'Long Box', 538, 26, 7, WIDE),
      box('b5', '16', 'Gap Box', 610, 17, -7, { parts: 2, gap: 2.2, ...WIDE }),
      rail('r8', '17', 'Short Rail', 610, 8, 7, FAT),
      kicker('k3', '18', 'Kicker S Left', 'S', 668, -7),
      kicker('k3b', '18b', 'Kicker S Right', 'S', 668, 7),
      rail('r9', '19', 'Gap Rails', 730, 21, -7, { parts: 3, gap: 1.8 }),
      tube('t3', '20', 'Tube', 730, 16, 7),
      rail('r10', '21', 'Round Rail', 790, 16, -7, { profile: ROUND, ...LAUNCH(1.0) }),
      tube('t5', '21b', 'Tube', 792, 14, 7),
      tube('t4', '22', 'Long Tube', 845, 22, -7),
      box('b6', '23', 'Long Box', 845, 22, 7, WIDE),
    ],
  },
  {
    id: 'bigsky',
    num: '03',
    name: 'Bluebird Bowl',
    mood: 'day',
    style: 'Open lanes',
    level: 'Hard',
    alt: 2690,
    desc: 'A wide open bowl in full sun with three lanes: kickers left, a long jib line in the middle, mixed sizes on the right.',
    width: 64,
    dividers: [-9.5, 9.5],       // Schneewälle zwischen den Lines
    slope: 0.24,
    curve: [[40, 980, 1.1]],
    sides: 'bowl',
    lift: 1,
    finish: 1000,
    end: 1090,
    features: [
      // links x = -19 Kicker, Mitte x = 0 Jibs, rechts x = 19 gemischt
      kicker('k1', '01', 'Kicker M', 'M', 90, -19),
      kicker('k2', '02', 'Kicker L', 'L', 175, -19),
      kicker('k3', '03', 'Kicker XL', 'XL', 275, -19),
      rail('r1', '04', 'Rail', 380, 16, -19),
      kicker('k4', '05', 'Kicker XL', 'XL', 430, -19),
      kicker('k5', '06', 'Kicker L', 'L', 545, -19),
      kicker('k6', '07', 'Kicker XL', 'XL', 645, -19),
      kicker('k7', '08', 'Kicker XXL', 'XXL', 755, -19),
      box('b1', '09', 'Box', 60, 12, 0),
      rail('r2', '10', 'Kicker to High Rail', 112, 16, 0, { ...FAT, height: 2.0, ...LAUNCH(1.7) }),
      tube('t1', '11', 'Tube', 170, 12, 0),
      rail('r3', '12', 'Gap Rail', 222, 18, 0, { parts: 2, gap: 2.4 }),
      box('b2', '13', 'A-Frame Box', 278, 16, 0, { profile: A_FRAME, ...WIDE }),
      rail('r4', '14', 'C-Rail', 332, 18, 0, { height: 1.0, bend: 2.6 }),
      rail('r5', '15', 'Kinked Rail', 388, 20, 0, { profile: KINK_DOWN }),
      rail('r6', '16', 'Mega Rail', 445, 32, 0),
      rail('r7', '17', 'Down Rail', 525, 16, 0, { height: 1.15, drop: 0.6 }),
      rail('r8', '18', 'Round Rail', 582, 16, 0, { profile: ROUND, ...LAUNCH(1.1) }),
      rail('r9', '19', 'Gap Rail', 638, 18, 0, { parts: 3, gap: 1.6 }),
      box('b3', '20', 'Rainbow Box', 692, 18, 0, { profile: RAINBOW, ...WIDE }),
      tube('t2', '21', 'Long Tube', 748, 20, 0),
      box('b4', '22', 'Wide Box', 805, 16, 0, WIDE),
      rail('r10', '23', 'Mega Rail', 860, 32, 0),
      kicker('k8', '24', 'Kicker S', 'S', 90, 19),
      kicker('k9', '25', 'Kicker M', 'M', 160, 19),
      box('b5', '26', 'Box', 245, 14, 19),
      kicker('k10', '27', 'Kicker L', 'L', 290, 19),
      rail('r11', '28', 'Rail', 380, 16, 19),
      kicker('k11', '29', 'Kicker M', 'M', 425, 19),
      kicker('k12', '30', 'Kicker XL', 'XL', 505, 19),
      tube('t3', '31', 'Tube', 612, 14, 19),
      kicker('k13', '32', 'Kicker L', 'L', 655, 19),
      kicker('k14', '33', 'Kicker XL', 'XL', 750, 19),
      rail('r12', '34', 'Rail', 865, 16, 19),
    ],
  },
  {
    id: 'mondhorn',
    num: '04',
    name: 'Moonshot',
    mood: 'night',
    style: 'Big mountain',
    level: 'Expert',
    alt: 2840,
    desc: 'A steep night run under the moon: a big kicker line in the middle up to the Mega Kicker, jibs on the left, mixed jumps on the right.',
    width: 60,
    dividers: [-10.5, 10.5],       // Schneewälle zwischen den Lines
    slope: 0.27,
    curve: [[22, 620, 2.4]],
    sides: 'bowl',
    lift: -1,
    finish: 1085,
    end: 1175,
    features: [
      // Mitte x = 0 grosse Kicker, links x = -21 Jibs, rechts x = 21 gemischt
      kicker('k1', '01', 'Kicker L', 'L', 110),
      kicker('k2', '02', 'Kicker XL', 'XL', 215),
      kicker('k3', '03', 'Kicker XXL', 'XXL', 335),
      kicker('k4', '04', 'Kicker XL', 'XL', 465),
      kicker('k5', '05', 'Kicker XXL', 'XXL', 590),
      kicker('k6', '06', 'Mega Kicker', 'MEGA', 730),
      kicker('k7', '07', 'Kicker XXL', 'XXL', 880),
      rail('r1', '08', 'Night Rail', 1000, 28, 0),
      rail('r2', '09', 'Kinked Rail', 120, 22, -21, { profile: KINK_DOWN }),
      tube('t1', '10', 'Tube', 178, 16, -21),
      box('b1', '11', 'Box', 232, 16, -21),
      rail('r3', '12', 'Kicker to Mega Rail', 295, 24, -21, { ...FAT, height: 2.2, ...LAUNCH(1.9) }),
      deck('d3', 366, 10, -21),
      deckRail('r4', '13', 'Deck Rail', 367, 22, -21),
      rail('r5', '14', 'Rail', 425, 16, -21),
      rail('r6', '15', 'Gap Rail', 480, 18, -21, { parts: 2, gap: 2.2 }),
      rail('r7', '16', 'C-Rail', 545, 18, -21, { height: 1.0, bend: 2.4 }),
      rail('r8', '17', 'Round Rail', 610, 16, -21, { profile: ROUND, ...LAUNCH(1.1) }),
      box('b2', '18', 'Wide Box', 680, 16, -21, WIDE),
      rail('r9', '19', 'Rail', 750, 16, -21),
      tube('t2', '20', 'Long Tube', 820, 20, -21),
      rail('r10', '21', 'Rail', 890, 16, -21),
      box('b3', '22', 'Long Box', 950, 22, -21, WIDE),
      kicker('k8', '23', 'Kicker M', 'M', 120, 21),
      rail('r11', '24', 'Rail', 205, 16, 21),
      kicker('k9', '25', 'Kicker L', 'L', 250, 21),
      box('b4', '26', 'Box', 350, 14, 21),
      kicker('k10', '27', 'Kicker XL', 'XL', 400, 21),
      tube('t3', '28', 'Tube', 505, 14, 21),
      kicker('k11', '29', 'Kicker L', 'L', 560, 21),
      rail('r12', '30', 'Rail', 655, 16, 21),
      kicker('k12', '31', 'Kicker XL', 'XL', 700, 21),
      box('b5', '32', 'Box', 805, 16, 21),
      kicker('k13', '33', 'Kicker XL', 'XL', 860, 21),
      rail('r13', '34', 'Rail', 975, 16, 21),
    ],
  },
  {
    id: 'bigair',
    num: '05',
    name: 'Launchpad',
    mood: 'sunrise',
    style: 'Big air',
    level: 'Pro',
    alt: 2560,
    desc: 'One steep in-run from the start tower, one giant jump. Go big, stomp it, take the T-bar back up.',
    width: 34,
    slope: 0.18,
    curve: [],
    sides: 'open',
    lift: -1,
    liftType: 'tbar',
    inrun: [12, 210, 0.46],
    finish: 500,
    end: 590,
    features: [
      kicker('k1', '01', 'Giant Kicker', 'GIANT', 262),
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
